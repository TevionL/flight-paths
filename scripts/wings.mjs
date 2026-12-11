import {normalizeAppearance} from "./appearance.mjs";
import {WING_ART_MOTION} from "./wing-art.mjs";

const TAU = Math.PI * 2;
const FOLD_DURATION = 210;
const BUILTIN_WINGS = "modules/flight-paths/assets/wings";
const DEFAULT_MOTION = Object.freeze({period: 180, amplitude: 0.035, stroke: 0.30, beatDuration: 360});
const PHASE_BEATS = {
  takeoff: { strength: 1, duration: 360 },
  climb: { strength: 0.7, duration: 310 },
  settle: { strength: 0.52, duration: 290 },
};

const wings = new Map();
const pendingTextures = new Map();
let configuration;
let ticker;

/** Install client-side wing rendering. Rules and movement remain on the Token document. */
export function installWings({
  isAirborne = () => false,
  getAppearance = () => ({style: "none"}),
  getMotionMode = () => "animate",
} = {}) {
  if (configuration) return;
  configuration = { isAirborne, getAppearance, getMotionMode };
  Hooks.on("canvasReady", refreshWings);
  Hooks.on("canvasTearDown", clearWings);
  Hooks.on("drawToken", synchronizeWings);
  Hooks.on("refreshToken", synchronizeWings);
  Hooks.on("destroyToken", removeWings);
  Hooks.on("updateToken", document => synchronizeWings(document.object));
  Hooks.on("deleteToken", document => {
    for (const token of wings.keys()) {
      if (token.document === document) removeWings(token);
    }
  });
  if (globalThis.canvas?.ready) refreshWings();
}

/** Apply world or client settings while the current scene is open. */
export function refreshWings() {
  for (const token of globalThis.canvas?.tokens?.placeables ?? []) synchronizeWings(token);
}

/** Accent the native takeoff, climb or arrival without updating any Token data. */
export function noteWingMotion(token, phase) {
  const beat = PHASE_BEATS[phase];
  if (!beat || !configuration) return;
  const now = performance.now();
  const entry = synchronizeWings(token, {}, phase, now);
  if (!entry || getEffectiveMotionMode() !== "animate") return;
  const duration = beat.duration * entry.style.motion.beatDuration / DEFAULT_MOTION.beatDuration;
  entry.beat = {...beat, duration, startedAt: now};
  entry.nextBeatAt = nextWingbeat(now + duration);
}

function synchronizeWings(token, _flags, phase, now = performance.now()) {
  if (!token || !configuration) return;
  const mode = getEffectiveMotionMode();
  const style = getWingAppearance(token);
  const mesh = token.mesh;
  const primary = globalThis.canvas?.primary;
  if (mode === "off" || !style || !primary || mesh?.parent !== primary || token.isPreview) {
    removeWings(token);
    return;
  }

  let entry = wings.get(token);
  if (entry && (entry.visuals[0].parent !== primary || entry.style.signature !== style.signature)) {
    removeWings(token);
    entry = undefined;
  }
  const airborne = Boolean(configuration.isAirborne(token));
  const launching = phase === "takeoff" || phase === "climb";
  if (!entry && (airborne || launching || isPlayingLanding(token)) && tokenCanDisplayWings(token)) {
    entry = createWings(token, primary, style, now);
  }
  if (!entry) return;

  entry.style = style;
  entry.airborne = airborne;
  if (launching) entry.launchUntil = now + 650;
  if (phase === "settle") entry.launchUntil = 0;
  updateWings(entry, now, mode);
  return wings.get(token);
}

function getWingAppearance(token) {
  const appearance = normalizeAppearance(configuration.getAppearance(token));
  const {style, imageLeft, imageRight} = appearance;
  if (style === "none" || style === "auto" || (style === "image" && !imageLeft)) return null;
  return {
    ...appearance,
    signature: style === "image" ? JSON.stringify([style, imageLeft, imageRight]) : style,
    motion: WING_ART_MOTION[style] ?? DEFAULT_MOTION
  };
}

function getEffectiveMotionMode() {
  const mode = configuration.getMotionMode();
  if (mode === "off") return mode;
  const reduceMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  return mode === "static" || reduceMotion ? "static" : "animate";
}

function tokenCanDisplayWings(token) {
  const mesh = token.mesh;
  return token.visible && mesh?.visible && mesh.renderable && mesh.alpha > 0
    && (!token.document.hidden || game.user.isGM)
    && !token.detectionFilter;
}

function isPlayingLanding(token) {
  if (!token.movementAnimationPromise) return false;
  const animation = token.document.movement?.updateOptions?.animation;
  return animation?.flightPaths === true && animation.flightPathsLand;
}

function createWings(token, primary, style, now) {
  const {PrimarySpriteMesh} = foundry.canvas.primary;
  const visuals = [-1, 1].map(side => {
    const name = `flight-paths-wing-${token.id}-${side}`;
    const wing = new PrimarySpriteMesh({name, texture: PIXI.Texture.EMPTY});
    wing.eventMode = "none";
    wing.visible = false;
    return primary.addChild(wing);
  });
  const entry = {
    token, style, visuals, imageMetrics: [null, null], airborne: false, launchUntil: 0,
    opening: 0, fromOpening: 0, targetOpening: 0, openingStartedAt: now,
    phase: Math.random() * TAU, nextBeatAt: nextWingbeat(now), beat: null,
  };
  wings.set(token, entry);
  if (style.style === "image") {
    // Left images point left; the renderer's shared coordinate system points right.
    void loadWingImage(entry, 0, style.imageLeft, -1);
    void loadWingImage(entry, 1, style.imageRight || style.imageLeft, style.imageRight ? 1 : -1);
  } else {
    const path = `${BUILTIN_WINGS}/${style.style}.webp`;
    void loadWingImage(entry, 0, path, 1);
    void loadWingImage(entry, 1, path, 1);
  }
  if (!ticker) {
    ticker = globalThis.canvas.app.ticker;
    ticker.add(tickWings, undefined, PIXI.UPDATE_PRIORITY.OBJECTS - 1);
  }
  return entry;
}

async function loadWingImage(entry, index, path, direction) {
  try {
    const image = await loadWingTexture(path);
    const wing = entry.visuals[index];
    if (wings.get(entry.token) !== entry || wing.destroyed || !(image instanceof PIXI.Texture)
      || image.width <= 0 || image.height <= 0) return;
    wing.texture = image;
    wing.anchor.set(direction === -1 ? 1 : 0, 0.5);
    const baseScale = Math.min(92 / image.width, 110 / image.height);
    entry.imageMetrics[index] = {direction, baseScale};
    updateWings(entry, performance.now(), getEffectiveMotionMode());
  } catch (error) {
    console.warn("flight-paths | Could not display a wing image", error);
  }
}

// Foundry retains loaded textures. Sharing in-flight requests also avoids loading each pair twice.
function loadWingTexture(path) {
  let pending = pendingTextures.get(path);
  if (!pending) {
    pending = foundry.canvas.loadTexture(path).finally(() => pendingTextures.delete(path));
    pendingTextures.set(path, pending);
  }
  return pending;
}

function nextWingbeat(now) {
  return now + 2400 + Math.random() * 3900;
}

function tickWings() {
  const now = performance.now();
  const mode = getEffectiveMotionMode();
  for (const entry of wings.values()) updateWings(entry, now, mode);
}

function updateWings(entry, now, mode) {
  const { token, visuals, style } = entry;
  const mesh = token.mesh;
  if (mode === "off" || token.destroyed || !mesh?.parent || visuals[0].parent !== mesh.parent) {
    removeWings(token);
    return;
  }

  const open = entry.airborne || now < entry.launchUntil || isPlayingLanding(token);
  if (entry.targetOpening !== Number(open)) {
    entry.fromOpening = entry.opening;
    entry.targetOpening = Number(open);
    entry.openingStartedAt = now;
  }
  const time = Math.min(1, (now - entry.openingStartedAt) / FOLD_DURATION);
  const eased = time * time * (3 - 2 * time);
  entry.opening = mode === "static" ? entry.targetOpening
    : entry.fromOpening + (entry.targetOpening - entry.fromOpening) * eased;
  if (!open && entry.opening <= 0) {
    removeWings(token);
    return;
  }

  const visible = entry.opening > 0 && tokenCanDisplayWings(token);
  const angularMotion = visible && mode === "animate";
  if (angularMotion && open && now >= entry.nextBeatAt) {
    entry.beat = {strength: 0.54, duration: style.motion.beatDuration, startedAt: now};
    entry.nextBeatAt = nextWingbeat(now + style.motion.beatDuration);
  }
  const bodySize = Math.min(token.w, token.h);
  const graphicScale = bodySize * style.scale / 100;
  const rotation = mesh.rotation;
  const sine = Math.sin(rotation);
  const cosine = Math.cos(rotation);

  for (const [index, wing] of visuals.entries()) {
    const image = entry.imageMetrics[index];
    wing.visible = visible && !!image;
    if (!wing.visible) continue;
    const side = index === 0 ? -1 : 1;
    const phaseOffset = index * 0.42;
    const flutter = angularMotion ? style.motion.amplitude * style.flutter
      * Math.sin(now / style.motion.period + entry.phase + phaseOffset) : 0;
    const beatTime = entry.beat ? (now - entry.beat.startedAt - index * 24) / entry.beat.duration : 0;
    const beating = angularMotion && entry.beat && beatTime > 0 && beatTime < 1;
    const stroke = beating ? Math.sin(Math.PI * beatTime) ** 2 * entry.beat.strength * style.flutter : 0;
    const localX = (side * 0.18 + style.offsetX) * bodySize;
    const localY = (-0.08 + style.offsetY) * bodySize;
    wing.position.set(mesh.position.x + localX * cosine - localY * sine,
      mesh.position.y + localX * sine + localY * cosine);
    wing.rotation = rotation + side * (style.angle * Math.PI / 180
      + (1 - entry.opening) * 0.55 - stroke * style.motion.stroke + flutter);
    const scale = graphicScale * image.baseScale;
    const compression = Math.max(0.55, 1 - stroke * 0.18);
    wing.scale.set(side * image.direction * scale * (0.58 + 0.42 * entry.opening) * compression, scale);
    const shimmer = angularMotion && style.motion.pulse ? 1 - style.motion.pulse * style.flutter
      * (1 + Math.sin(now / (style.motion.period * 1.4) + entry.phase + phaseOffset)) / 2 : 1;
    wing.alpha = mesh.alpha * entry.opening * Math.max(0.25, shimmer);
    wing.elevation = mesh.elevation;
    wing.sortLayer = mesh.sortLayer;
    wing.sort = mesh.sort;
    wing.zIndex = mesh.zIndex - 0.01;
  }
}

function removeWings(token) {
  const entry = wings.get(token);
  if (!entry) return;
  wings.delete(token);
  for (const wing of entry.visuals) {
    if (!wing.destroyed) wing.destroy({children: true, texture: false, baseTexture: false});
  }
  if (!wings.size && ticker) {
    ticker.remove(tickWings);
    ticker = undefined;
  }
}

function clearWings() {
  for (const token of wings.keys()) removeWings(token);
}
