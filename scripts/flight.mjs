import {canonicalWingStyle, normalizeAppearance} from "./appearance.mjs";

import {distanceMode, installDistancePricing, lineDistance, pixelScale} from "./flight-cost.mjs";
import {canLand, getGroundElevation, getFlightGrant} from "./flight-levels.mjs";
export {getGroundElevation, getFlightGrant, getLandingSurfaces, getSceneSurfaces,
  setFlightGrant, setLandingSurfaces} from "./flight-levels.mjs";

export const MODULE_ID = "flight-paths";

const FLY = "fly";
const MAX_POINTS = 64;
const EPSILON = 1e-6;

const tr = key => game.i18n.localize(`FLIGHTPATHS.${key}`);

/** Read the authoritative position while the canvas is animating its rendered position. */
export function positionOf(document) {
  const {x, y, elevation} = document._source ?? document;
  return {x, y, elevation};
}

export function samePosition(a, b) {
  return !!a && !!b && a.x === b.x && a.y === b.y
    && Math.abs(a.elevation - b.elevation) < EPSILON;
}

function unitInFeet(unit) {
  switch (String(unit).trim().toLowerCase().replace(/\.$/u, "")) {
    case "ft": case "feet": case "foot": case "尺": case "英尺": return 1;
    case "m": case "metre": case "metres": case "meter": case "meters": case "米": return 1 / 0.3;
    default: return null;
  }
}

export function modeSpeed(document, action) {
  const actor = document.actor;
  const movement = actor?.system?.attributes?.movement;
  const speed = Number(movement?.[action]);
  const grant = action === FLY ? getFlightGrant(document)?.speed ?? 0 : 0;
  if (!Number.isFinite(speed) || speed <= 0) return grant;
  const actorUnit = unitInFeet(movement.units);
  const mapUnit = unitInFeet(document.parent?.grid?.units);
  return Math.max(grant, actorUnit && mapUnit ? speed * actorUnit / mapUnit : speed);
}

function countsTowardsBudget(waypoint) {
  const action = CONFIG.Token.movement.actions[waypoint.action];
  return action?.teleport !== true && action?.measure !== false;
}

function spentMovement(history) {
  return history.reduce((sum, point) => sum + (countsTowardsBudget(point) ? point.cost ?? 0 : 0), 0);
}

function liveCombat(document) {
  const combatant = document.combatant;
  return combatant?.parent?.started && combatant.token?.uuid === document.uuid ? combatant.parent : null;
}

function turnKey(combat, document) {
  return combat ? `${combat.id}:${combat.round}:${combat.turn}:${document.combatant.id}` : null;
}

function turnBonus(combat, document) {
  const stored = document.getFlag(MODULE_ID, "movementBonus");
  return combat && stored?.turn === turnKey(combat, document) ? stored.amount : 0;
}

export function isAirborne(token) {
  return token?.document?.getFlag(MODULE_ID, "airborne") === true;
}

export function getTokenAppearance(token) {
  const baseline = normalizeAppearance(game.settings.get(MODULE_ID, "wingDefaults"));
  const saved = token.document.getFlag(MODULE_ID, "appearance");
  const legacy = canonicalWingStyle(token.document.getFlag(MODULE_ID, "wings"));
  const result = normalizeAppearance({...baseline, ...(saved ?? (legacy ? {style: legacy} : {}))});
  if (result.style === "auto") {
    const nativeSpeed = token.actor?._source?.system?.attributes?.movement?.fly;
    result.style = Number(nativeSpeed) > 0 ? "bird" : "none";
  }
  return result;
}

export function canConfigureWings(token) {
  if (!token?.document) return false;
  return game.user.isGM || (game.settings.get(MODULE_ID, "allowOwnerWings") && canMove(token) && token.document.isOwner);
}

export async function setTokenAppearance(token, appearance) {
  if (!canConfigureWings(token)) throw new Error(tr("NoControl"));
  const removal = `flags.${MODULE_ID}.-=wings`;
  if (appearance === null) {
    return token.document.update({[removal]: null, [`flags.${MODULE_ID}.-=appearance`]: null});
  }
  const normalized = normalizeAppearance(appearance);
  if (normalized.style === "image" && !normalized.imageLeft) throw new Error(tr("WingImageRequired"));
  return token.document.update({[removal]: null, [`flags.${MODULE_ID}.appearance`]: normalized});
}

/** Preserve the original macro API and accept the new style identifiers. */
export function getWings(token) {
  const {style} = getTokenAppearance(token);
  if (style === "bird") return "feather";
  if (style === "demon") return "bat";
  return style;
}

export function setWings(token, style) {
  if (!canonicalWingStyle(style)) throw new RangeError("Unknown wing style");
  return setTokenAppearance(token, {...getTokenAppearance(token), style});
}

export async function setSceneGround(elevation, scene = canvas.scene) {
  if (!game.user.isGM) throw new Error(tr("GMOnly"));
  if (!Number.isFinite(elevation)) throw new RangeError(tr("InvalidAmount"));
  return scene.setFlag(MODULE_ID, "groundElevation", elevation);
}

export async function setTurnBonus(token, amount) {
  if (!game.user.isGM) throw new Error(tr("GMOnly"));
  if (!Number.isFinite(amount)) throw new RangeError(tr("InvalidAmount"));
  const document = token.document;
  const combat = liveCombat(document);
  if (!combat || combat.combatant?.id !== document.combatant.id) throw new Error(tr("NoCombatTurn"));
  return document.setFlag(MODULE_ID, "movementBonus", {turn: turnKey(combat, document), amount});
}

function canMove(token, user = game.user) {
  const document = token?.document;
  if (!document || document.parent !== canvas.scene || token.isPreview) return false;
  return !document.locked && (user.isGM || (!document.hidden && document.canUserModify(user, "update")));
}

export function canOpen(token) {
  return canMove(token) && (modeSpeed(token.document, FLY) > 0 || isAirborne(token) || game.user.isGM);
}

function eligibility(token, combat) {
  if (!canMove(token)) return "NoControl";
  if (game.paused && !game.user.isGM) return "Paused";
  if (modeSpeed(token.document, FLY) <= 0) return "NoSpeed";
  if (combat && !game.user.isGM && combat.combatant?.id !== token.document.combatant.id) return "NotYourTurn";
  return null;
}

function prepareRoute(document, start, proposed) {
  if (!Array.isArray(proposed) || proposed.length > MAX_POINTS) return null;
  const waypoints = [];
  let previous = start;
  for (const point of proposed) {
    if (![point?.x, point?.y, point?.elevation].every(Number.isFinite)) return null;
    const sameSquare = Math.round(point.x) === previous.x && Math.round(point.y) === previous.y;
    const snapped = sameSquare ? previous : document.getSnappedPosition(point);
    const next = {
      x: Math.round(snapped.x), y: Math.round(snapped.y), elevation: point.elevation,
      action: FLY, snapped: !sameSquare, explicit: true
    };
    if (samePosition(previous, next)) continue;
    waypoints.push(next);
    previous = next;
  }
  return waypoints;
}

function nativePreview(token, start, waypoints, history) {
  const terrainPath = token.createTerrainMovementPath([start, ...waypoints], {preview: true});
  const [allowed, constrained] = token.constrainMovementPath(terrainPath, {preview: true, history: true});
  const complete = token.document.getCompleteMovementPath(allowed).slice(1);
  // Feed prior steps into the same measurement so alternating diagonals retain their parity.
  const combined = [...history];
  if (!samePosition(combined.at(-1), allowed[0])) {
    combined.push(combined.length ? {...allowed[0], action: "displace", cost: 0} : allowed[0]);
  }
  const offset = combined.length;
  combined.push(...complete);
  const {waypoints: measured} = token.measureMovementPath(combined, {preview: true});
  const cost = measured.slice(offset).reduce((sum, point) => sum + point.backward.cost, 0);
  const distance = measured.slice(offset).reduce((sum, point) => sum + point.backward.distance, 0);
  if (distanceMode() === "native") return {cost, distance, constrained};
  const scale = pixelScale(token.document);
  let origin = start;
  let direct = 0;
  for (const point of allowed.slice(1)) {
    if (point.intermediate && !point.explicit && !point.checkpoint) continue;
    direct += lineDistance(origin, point, scale);
    origin = point;
  }
  return {cost, distance: direct, constrained};
}

export function preview(token, proposed, {start, land = false} = {}) {
  const document = token.document;
  const current = positionOf(document);
  const combat = liveCombat(document);
  const history = combat ? document.movementHistory : [];
  const speed = modeSpeed(document, FLY);
  // During another turn plan against a fresh budget, never expose an executable plan.
  const issue = eligibility(token, combat);
  const forecast = issue === "NotYourTurn";
  const spent = forecast ? 0 : spentMovement(history);
  const available = Math.max(0, speed + turnBonus(combat, document) - spent);
  const result = {speed, spent, available, mode: distanceMode(), forecast, remaining: available, cost: 0, distance: 0,
    blocked: false, budgetExceeded: false, reason: null, waypoints: [], landingInPlace: false};
  const reject = key => ({...result, blocked: true, reason: tr(key)});
  if (start && !samePosition(current, start)) return reject("Stale");
  if (issue === "NoControl") return reject(issue);
  const route = prepareRoute(document, current, proposed);
  if (land && route?.length === 0 && isAirborne(token)
    && canLand(token, current) && (!issue || issue === "NoSpeed")) {
    return {...result, landingInPlace: true};
  }
  if (issue && !forecast) return reject(issue);
  if (!route?.length) return reject("NoPath");
  if (land && !canLand(token, route.at(-1))) {
    return reject("WrongLanding");
  }

  const measurement = nativePreview(token, current, route, forecast ? [] : history);
  Object.assign(result, {cost: measurement.cost, distance: measurement.distance, waypoints: route});
  result.remaining = available - measurement.cost;
  if (measurement.constrained || !Number.isFinite(measurement.cost)) return reject("Blocked");
  if (measurement.cost > available + EPSILON) {
    result.budgetExceeded = true;
    return reject("Budget");
  }
  return forecast ? reject(issue) : result;
}

const submitting = new Set();
const inProgress = movement => ["pending", "paused"].includes(movement?.state);

// In v13 a move can return after its first Region checkpoint. Let Foundry own
// continuation, including deliberate pauses. Only follow this specific chain.
export function awaitFlightEnd(document, target) {
  const first = document.movement;
  const reached = () => !document.movement?.constrained && document.movement?.state !== "stopped"
    && samePosition(positionOf(document), target);
  if (!inProgress(first)) return Promise.resolve(reached());
  return new Promise(resolve => {
    const subscriptions = [];
    function finish(ok) {
      for (const [name, id] of subscriptions) Hooks.off(name, id);
      resolve(ok);
    }
    function onMovement(doc) {
      if (doc !== document) return;
      const next = doc.movement;
      if (next?.id !== first.id && !next?.chain?.includes(first.id)) return finish(false);
      if (!inProgress(next)) finish(reached());
    }
    const on = (event, callback) => subscriptions.push([event, Hooks.on(event, callback)]);
    on("moveToken", onMovement);
    on("stopToken", doc => { if (doc === document) finish(false); });
    on("deleteToken", doc => { if (doc === document) finish(false); });
    on("canvasTearDown", () => finish(false));
  });
}

export async function commit(token, proposed, {start, land = false} = {}) {
  const document = token.document;
  const reject = key => ({ok: false, reason: tr(key)});
  if (submitting.has(document.uuid) || inProgress(document.movement)) {
    return reject("Busy");
  }
  const plan = preview(token, proposed, {start, land});
  if (plan.blocked) return {ok: false, reason: plan.reason};
  submitting.add(document.uuid);
  try {
    if (plan.landingInPlace) {
      await document.setFlag(MODULE_ID, "airborne", false);
      return {ok: true};
    }
    const moved = await document.move(plan.waypoints, {
      method: "api", autoRotate: false, showRuler: false,
      animation: {
        flightPaths: true, flightPathsAirborne: isAirborne(token), flightPathsLand: land,
        flightPathsStart: positionOf(document), flightPathsEnd: plan.waypoints.at(-1)
      }
    });
    if (!moved) return reject("MoveRejected");
    if (await awaitFlightEnd(document, plan.waypoints.at(-1))) return {ok: true};
    return {ok: false, interrupted: true, position: positionOf(document), reason: tr("Interrupted")};
  } finally {
    submitting.delete(document.uuid);
  }
}

/** Recheck final native costs on the initiating client after collision and region constraints. */
function gateMovement(document, movement, options) {
  if (options.isUndo) return;
  const token = document.object;
  if (!token) return;
  const animation = options.animation;
  const moduleFlight = animation?.flightPaths === true;
  const combat = liveCombat(document);
  const history = movement.history.recorded.waypoints ?? movement.history.recorded;
  const unrecorded = movement.history.unrecorded.waypoints ?? movement.history.unrecorded;
  const newPoints = [...movement.passed.waypoints, ...movement.pending.waypoints];
  const flies = newPoints.some(point => point.action === FLY);
  if (!moduleFlight && game.user.isGM) return;
  if (!flies && !moduleFlight && !(combat && history.some(point => point.action === FLY))) return;

  const deny = key => {
    ui.notifications.warn(tr(key));
    return false;
  };
  if (flies) {
    const issue = eligibility(token, combat);
    if (issue) return deny(issue);
  }
  const continued = movement.chain?.length > 0 && movement.chain.at(-1) === document.movement?.id;
  if (moduleFlight && !continued && !samePosition(positionOf(document), animation.flightPathsStart)) {
    return deny("Stale");
  }
  if (moduleFlight && animation.flightPathsLand && !movement.pending.waypoints.length
    && samePosition(movement.destination, animation.flightPathsEnd) && !canLand(token, movement.destination)) {
    return deny("WrongLanding");
  }
  const previous = combat ? spentMovement(history) : 0;
  let spent = previous + spentMovement(unrecorded);
  const bonus = turnBonus(combat, document);
  for (const point of newPoints) {
    if (!countsTowardsBudget(point)) continue;
    spent += point.cost ?? 0;
    // Leave other D&D movement types to the system. After flight, ordinary walking shares the budget.
    if (point.action !== FLY && !(combat && point.action === "walk")) continue;
    if (spent > Math.max(previous, modeSpeed(document, point.action) + bonus) + EPSILON) {
      return deny("Budget");
    }
  }
}

function recordAirborne(document, change, options) {
  const movement = options._movement?.[document.id];
  if (!movement) return;
  const animation = options.animation;
  const last = movement.passed.waypoints.at(-1);
  if (!last) return;
  const current = document.getFlag(MODULE_ID, "airborne") === true;
  const states = document.getFlag(MODULE_ID, "flightUndo") ?? [];
  let airborne = current;
  if (options.isUndo) {
    // A full turn undo can include a walk before take-off. The earliest undone
    // state transition determines the pose, even if several visits share a tile.
    const retained = change._movementHistory;
    const removed = Array.isArray(retained)
      ? new Set((document._source._movementHistory ?? []).slice(retained.length).map(w => w.movementId)) : null;
    const undo = (removed && states.find(state => state.id && removed.has(state.id)))
      ?? states.findLast(state => !state.id && samePosition(state.origin, movement.destination));
    if (!undo) return;
    airborne = undo.airborne;
    foundry.utils.setProperty(change, `flags.${MODULE_ID}.flightUndo`, states.slice(0, states.lastIndexOf(undo)));
  } else if (last.action === FLY) {
    const landed = animation?.flightPathsLand === true
      && movement.pending.waypoints.length === 0 && samePosition(last, animation.flightPathsEnd);
    airborne = !landed;
    if (airborne !== current) {
      const state = {id: movement.id, origin: positionOf(document), airborne: current};
      foundry.utils.setProperty(change, `flags.${MODULE_ID}.flightUndo`, [...states.slice(-19), state]);
    }
  } else return;
  if (airborne !== current) foundry.utils.setProperty(change, `flags.${MODULE_ID}.airborne`, airborne);
}

export function installFlightRules() {
  game.settings.register(MODULE_ID, "distanceMode", {
    scope: "world", config: false, type: String, default: "euclidean",
    choices: {euclidean: "3D", native: "Foundry"}
  });
  Hooks.once("setup", installDistancePricing);
  Hooks.on("preMoveToken", gateMovement);
  Hooks.on("preUpdateToken", recordAirborne);

  const warned = new Set();
  const checkFlightLoss = () => {
    if (!game.user.isGM || !canvas.ready) return;
    for (const token of canvas.tokens.placeables) {
      if (!isAirborne(token) || modeSpeed(token.document, FLY) > 0) {
        warned.delete(token.id);
        continue;
      }
      if (warned.has(token.id)) continue;
      warned.add(token.id);
      const {elevation} = positionOf(token.document);
      ui.notifications.warn(game.i18n.format("FLIGHTPATHS.FlightLost", {name: token.name, elevation}));
    }
  };
  Hooks.on("canvasReady", () => { warned.clear(); checkFlightLoss(); });
  Hooks.on("updateToken", (_document, changes) => {
    if (changes.flags?.[MODULE_ID]) queueMicrotask(checkFlightLoss);
  });
  for (const hook of ["updateActor", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect",
    "updateCombat", "deleteCombat", "updateWorldTime"]) {
    Hooks.on(hook, () => queueMicrotask(checkFlightLoss));
  }
}
