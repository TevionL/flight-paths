const MODULE_ID = "flight-paths";
const EPSILON = 1e-6;
const tr = key => game.i18n.localize("FLIGHTPATHS." + key);
const local = (cn, en) => /^(?:cn|zh|tw)(?:$|[-_])/iu.test(game.i18n.lang) ? cn : en;

function gmOnly() {
  if (!game.user.isGM) throw new Error(tr("GMOnly"));
}

export function getGroundElevation(token) {
  const scene = token?.document?.parent ?? canvas.scene;
  const configured = scene?.getFlag(MODULE_ID, "groundElevation");
  return Number.isFinite(configured) ? configured : game.settings.get(MODULE_ID, "groundElevation");
}

export function getSceneSurfaces(scene = canvas.scene) {
  const saved = scene?.getFlag(MODULE_ID, "landingSurfaces");
  if (!Array.isArray(saved)) return [];
  return saved.filter(s => s && typeof s.name === "string" && Number.isFinite(s.elevation))
    .map(({name, elevation}) => ({name, elevation}));
}

/** These are public, scene-wide reference levels. They are not inferred terrain geometry. */
export function getLandingSurfaces(token, _point) {
  const ground = getGroundElevation(token);
  const levels = getSceneSurfaces(token?.document?.parent);
  return [
    {name: local("场景地面", "Scene ground"), elevation: ground},
    ...levels.filter(s => Math.abs(s.elevation - ground) >= EPSILON)
  ];
}

export function canLand(token, point) {
  return getLandingSurfaces(token, point).some(s => Math.abs(s.elevation - point.elevation) < EPSILON);
}

export async function setLandingSurfaces(surfaces, scene = canvas.scene) {
  gmOnly();
  if (!scene || !Array.isArray(surfaces) || surfaces.length > 32) {
    throw new Error(local("请选择场景，最多可设 32 个额外标高。", "Choose a scene and up to 32 additional levels."));
  }
  const levels = [];
  for (const s of surfaces) {
    const name = typeof s?.name === "string" ? s.name.trim() : "";
    if (!name || !Number.isFinite(s.elevation) || levels.some(l => Math.abs(l.elevation - s.elevation) < EPSILON)) {
      throw new Error(local("请为每个降落面填写名称和不重复的有效高度。", "Each landing surface needs a name and a distinct, finite elevation."));
    }
    levels.push({name, elevation: s.elevation});
  }
  return scene.setFlag(MODULE_ID, "landingSurfaces", levels);
}

export function getFlightGrant(token) {
  const document = token?.document ?? token;
  const grant = document?.getFlag?.(MODULE_ID, "flightGrant");
  if (!Number.isFinite(grant?.speed) || grant.speed <= 0) return null;
  if (grant.expiresAt != null && !(game.time.worldTime < grant.expiresAt)) return null;
  if (grant.combatId != null) {
    const combat = document.combatant?.parent;
    if (!combat?.started || combat.id !== grant.combatId || !(combat.round < grant.expiresRound)) return null;
  }
  return {...grant};
}

/** Speed is in scene units. Optional durations end at whichever boundary is reached first. */
export async function setFlightGrant(token, speed = null, {rounds = 0, minutes = 0} = {}) {
  gmOnly();
  const doc = token.document;
  if (speed === null) return doc.unsetFlag(MODULE_ID, "flightGrant");
  if (!Number.isFinite(speed) || speed <= 0 || !Number.isSafeInteger(rounds) || rounds < 0 ||
    !Number.isFinite(minutes) || minutes < 0) throw new Error(tr("InvalidAmount"));
  const combat = doc.combatant?.parent;
  if (rounds && !combat?.started) throw new Error(tr("NoCombatTurn"));
  const expiresAt = minutes ? game.time.worldTime + minutes * 60 : null;
  const expiresRound = rounds ? combat.round + rounds : null;
  if ((minutes && !Number.isFinite(expiresAt)) || (rounds && !Number.isSafeInteger(expiresRound))) {
    throw new Error(tr("InvalidAmount"));
  }
  return doc.setFlag(MODULE_ID, "flightGrant", {speed, expiresAt, combatId: rounds ? combat.id : null, expiresRound});
}
