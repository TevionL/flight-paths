import {normalizeAppearance} from "./appearance.mjs";
import {advanceClock, cueClock, makeClock, wingAnchor, wingFrame, wingParts, wingPose} from "./wing-art.mjs";

const wings = new Map();
const pendingTextures = new Map();
const settled = new WeakMap();
let configuration;
let ticker;
let pausedAt;
let pausedTime = 0;

// Keep the independent beats and scheduled strokes on the same local clock.
// A pause must not turn every creature's next stroke into a simultaneous one.
function wingNow() {
  const now = performance.now();
  if (globalThis.game?.paused) pausedAt ??= now;
  else if (pausedAt != null) {
    pausedTime += now - pausedAt;
    pausedAt = undefined;
  }
  return (pausedAt ?? now) - pausedTime;
}

/** A transient display offset, never a change to the Token's saved appearance. */
export function setAerialWingPose(token, pose) {
  const entry = wings.get(token);
  if (entry) entry.aerial = pose;
}

export function installWings({
  isAirborne = () => false,
  getAppearance = () => ({style: "none"}),
  getMotionMode = () => "animate",
} = {}) {
  if (configuration) return;
  configuration = {isAirborne, getAppearance, getMotionMode};
  Hooks.on("canvasReady", refreshWings);
  Hooks.on("canvasTearDown", clearWings);
  for (const hook of ["drawToken", "refreshToken"]) Hooks.on(hook, token => synchronizeWings(token));
  Hooks.on("destroyToken", removeWings);
  Hooks.on("updateToken", document => synchronizeWings(document.object));
  Hooks.on("deleteToken", document => {
    for (const token of wings.keys()) {
      if (token.document === document) removeWings(token);
    }
  });
  if (globalThis.canvas?.ready) refreshWings();
}

export function refreshWings() {
  for (const token of globalThis.canvas?.tokens?.placeables ?? []) synchronizeWings(token);
}

/** Local visual cues never change the committed position or flight state. */
export function noteWingMotion(token, phase) {
  if (!configuration || !token) return;
  const now = wingNow();
  const arriving = phase === "hover" || phase === "settle" || phase === "land";
  if (arriving) settled.set(token, token.document.movement?.id);
  else settled.delete(token);
  const entry = synchronizeWings(token, phase, now);
  if (!entry || entry.mode !== "animate") return;
  cueClock(entry.clock, phase, now, entry.style);
}

function getEffectiveMotionMode() {
  const mode = configuration.getMotionMode();
  if (mode === "off") return mode;
  const reduced = game.settings.get("flight-paths", "reduceMotion")
    || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  return mode === "static" || reduced ? "static" : "animate";
}

function tokenCanDisplayWings(token) {
  const mesh = token.mesh;
  return token.visible && token.renderable !== false && mesh?.visible && mesh.renderable && mesh.alpha > 0
    && (!(token.document.hidden || token.document.isSecret) || game.user.isGM) && !token.detectionFilter;
}

function isFlying(token) {
  const movement = token.document.movement;
  return !!token.movementAnimationPromise && !!movement
    && movement.updateOptions?.animation?.flightPaths === true
    && (!settled.has(token) || settled.get(token) !== movement.id);
}

function synchronizeWings(token, phase, now = wingNow()) {
  if (!token || !configuration) return;
  let entry = wings.get(token);
  const airborne = Boolean(configuration.isAirborne(token));
  const launching = phase === "takeoff" || phase === "climb" || phase === "depart";
  if (!entry && !airborne && !launching && !isFlying(token)) return;
  const primary = globalThis.canvas?.primary;
  const mode = getEffectiveMotionMode();
  if (mode === "off" || !primary || token.destroyed || token.mesh?.parent !== primary || token.isPreview) {
    removeWings(token);
    return;
  }
  const style = normalizeAppearance(configuration.getAppearance(token));
  if (style.style === "none" || style.style === "auto") {
    removeWings(token);
    return;
  }

  const signature = style.style === "image"
    ? JSON.stringify([style.style, style.imageLeft, style.imageRight, style.split]) : style.style;
  if (entry && (entry.parent !== primary || entry.signature !== signature || entry.mode !== mode)) {
    removeWings(token);
    entry = undefined;
  }
  if (!entry) {
    if (!tokenCanDisplayWings(token) || !(airborne || launching || isFlying(token))) return;
    entry = createWings(token, primary, style, signature, mode, now);
  }
  entry.airborne = airborne;
  const previous = entry.style;
  entry.style = entry.fallback ? fallbackStyle(style) : style;
  if (entry.style.beatInterval !== previous.beatInterval) entry.clock.scheduled = now + style.beatInterval * 1000;
  if (launching) entry.launchUntil = now + 470;
  if (phase === "settle" || phase === "land" || phase === "hover") entry.launchUntil = 0;
  updateWings(entry, now);
  return wings.get(token);
}

function createWings(token, parent, style, signature, mode, now) {
  const entry = {
    token, style, parent, signature, mode, visuals: [], airborne: false, launchUntil: 0,
    opening: 0, fromOpening: 0, targetOpening: 0, openingStartedAt: now,
    clock: makeClock(now, style)
  };
  wings.set(token, entry);
  void loadPair(entry);
  if (!ticker) {
    ticker = globalThis.canvas.app.ticker;
    // Read the final visible mesh, after the optional aerial pose and perception.
    const priority = PIXI.UPDATE_PRIORITY.PERCEPTION ?? PIXI.UPDATE_PRIORITY.OBJECTS;
    ticker.add(tickWings, undefined, priority - 1);
  }
  return entry;
}

function fallbackStyle(style) {
  return {...style, style: "bird", rootX: 0, rootY: .5, split: 0};
}

// Keep a pair atomic. If either half cannot be loaded both revert to the same local asset.
async function loadPair(entry) {
  const active = () => wings.get(entry.token) === entry && !entry.parent.destroyed;
  try {
    let specs = wingParts(entry.style, entry.mode === "animate");
    let textures;
    try {
      textures = await Promise.all(specs.map(spec => loadWingTexture(spec.path)));
      if (entry.style.split && textures[0].width < 20) throw new Error("Pair image is too narrow");
    } catch (error) {
      if (!active()) return;
      if (entry.style.style !== "image") throw error;
      entry.fallback = true;
      entry.style = fallbackStyle(entry.style);
      specs = wingParts(entry.style, entry.mode === "animate");
      textures = await Promise.all(specs.map(spec => loadWingTexture(spec.path)));
    }
    if (!active()) return;
    for (let i = 0; i < specs.length; i++) {
      const source = textures[i];
      const part = specs[i];
      const frame = wingFrame(part, source.width, source.height);
      const cropped = !!(part.insect || part.split);
      const texture = cropped ? new PIXI.Texture(source.baseTexture,
        new PIXI.Rectangle(source.frame.x + frame.x, source.frame.y + frame.y, frame.w, frame.h)) : source;
      const suffix = part.rear ? "-rear" : part.halo ? "-flow" : "";
      const name = "flight-paths-wing-" + entry.token.id + "-" + part.side + suffix;
      const wing = new foundry.canvas.primary.PrimarySpriteMesh({name, texture});
      wing.eventMode = "none";
      wing.visible = false;
      entry.visuals.push({wing, frame, part, crop: cropped ? texture : null});
      entry.parent.addChild(wing);
    }
    updateWings(entry, wingNow());
  } catch (error) {
    if (!active()) return;
    releaseVisuals(entry);
    console.warn("flight-paths | Could not display wings", error);
  }
}

function loadWingTexture(path) {
  if (!path) return Promise.reject(new Error("Missing wing image"));
  let pending = pendingTextures.get(path);
  if (!pending) {
    pending = Promise.resolve().then(() => foundry.canvas.loadTexture(path)).then(image => {
      if (!(image instanceof PIXI.Texture) || image.width <= 0 || image.height <= 0 || image === PIXI.Texture.EMPTY) {
        throw new Error("Unavailable wing image");
      }
      return image;
    }).finally(() => pendingTextures.delete(path));
    pendingTextures.set(path, pending);
  }
  return pending;
}

function tickWings() {
  const now = wingNow();
  const mode = getEffectiveMotionMode();
  for (const entry of wings.values()) {
    if (entry.mode !== mode) synchronizeWings(entry.token, undefined, now);
    else updateWings(entry, now);
  }
}

function updateWings(entry, now) {
  const {token, visuals, style, mode} = entry;
  const mesh = token.mesh;
  if (token.destroyed || !mesh?.parent || entry.parent !== mesh.parent || entry.parent.destroyed) {
    removeWings(token);
    return;
  }
  const flying = isFlying(token);
  const open = entry.airborne || now < entry.launchUntil || flying;
  if (entry.targetOpening !== Number(open)) {
    entry.fromOpening = entry.opening;
    entry.targetOpening = Number(open);
    entry.openingStartedAt = now;
  }
  const duration = style.preset === "heavy" ? 295 : style.preset === "light" ? 145 : 210;
  const time = Math.max(0, Math.min(1, (now - entry.openingStartedAt) / duration));
  const eased = time * time * (3 - 2 * time);
  entry.opening = mode === "static" || (game.paused && !entry.opening) ? entry.targetOpening
    : entry.fromOpening + (entry.targetOpening - entry.fromOpening) * eased;
  if (!open && entry.opening <= 0) {
    removeWings(token);
    return;
  }

  const visible = entry.opening > 0 && tokenCanDisplayWings(token);
  if (!visible) {
    for (const {wing} of visuals) wing.visible = false;
    return;
  }
  const clock = mode === "animate" ? entry.clock : null;
  if (clock) advanceClock(clock, style, now, flying);
  const aerial = clock && !flying ? entry.aerial : null;
  const body = Math.min(token.w, token.h) * (aerial?.scale ?? 1);
  const rotation = mesh.rotation + (aerial?.turn ?? 0);
  const sine = Math.sin(rotation);
  const cosine = Math.cos(rotation);

  for (const {wing, frame, part} of visuals) {
    if (wing.destroyed) continue;
    wing.visible = true;
    const pose = wingPose(style, part, clock, entry.opening);
    const root = wingAnchor(style, part, frame);
    wing.anchor.set(root.x, root.y);
    wing.position.set(mesh.position.x + body * (pose.x * cosine - pose.y * sine),
      mesh.position.y + body * (pose.x * sine + pose.y * cosine));
    wing.rotation = rotation + pose.rotation + part.side * (aerial?.flap ?? 0);
    const scale = body * frame.scale;
    wing.scale.set(scale * pose.scaleX * (aerial?.spread ?? 1), scale * pose.scaleY);
    wing.alpha = mesh.alpha * pose.alpha;
    wing.elevation = mesh.elevation;
    wing.sortLayer = mesh.sortLayer;
    wing.sort = mesh.sort;
    wing.zIndex = mesh.zIndex - (part.rear || part.halo ? .02 : .01);
  }
}

function releaseVisuals(entry) {
  for (const {wing, crop} of entry.visuals) {
    if (!wing.destroyed) wing.destroy({children: true, texture: false, baseTexture: false});
    // Only the generated view belongs to us. The source texture is shared by Foundry.
    if (crop && !crop.destroyed) crop.destroy(false);
  }
  entry.visuals.length = 0;
}

function removeWings(token) {
  const entry = wings.get(token);
  if (!entry) return;
  wings.delete(token);
  releaseVisuals(entry);
  if (!wings.size && ticker) {
    ticker.remove(tickWings);
    ticker = undefined;
  }
}

function clearWings() {
  for (const token of wings.keys()) removeWings(token);
}
