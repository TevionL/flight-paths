import {drawImpact, impactAt, samplePair} from "./aerial-choreography.mjs";
import {getGroundElevation} from "./flight-levels.mjs";
import {setAerialWingPose} from "./wings.mjs";

const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const angleLimit = Math.PI / 18;
const size = t => Math.min(t.w, t.h);

// Recheck local display eligibility in the render pass. In particular, a
// detection silhouette is not permission to reveal the direction of a foe.
function visible(t) {
  const mesh = t?.mesh;
  return t?.visible && t.renderable !== false && !t.destroyed && !t.isPreview
    && !t.detectionFilter && t.document && (game.user.isGM || !(t.document.hidden || t.document.isSecret))
    && (!t.document.parent || t.document.parent === canvas.scene)
    && mesh && mesh.parent === canvas.primary && !mesh.destroyed && mesh.visible && mesh.renderable && mesh.alpha > 0;
}

function moving(t) {
  const state = t.document.movement?.state;
  return t.movementAnimationPromise || state === "pending" || state === "paused";
}

function pointing() {
  return canvas.controls?.ruler?.active || canvas.controls?.select?.active
    || canvas.templates?.preview?.children?.length > 0 || game.activeTool === "target";
}

function dragging(t) {
  return t.showRuler || canvas.tokens?._draggedToken === t;
}

function crowded(t, other, margin) {
  const {x,y} = t.mesh.position;
  const r = new PIXI.Rectangle(x - t.w / 2 - margin, y - t.h / 2 - margin,
    t.w + 2 * margin, t.h + 2 * margin);
  const map = canvas.dimensions.sceneRect;
  if (map && (!map.contains(r.x, r.y) || !map.contains(r.right, r.bottom))) return true;
  // Query a conservative envelope. Never infer an unseen token's presence
  // from the distance a visible creature is able to sway.
  for (const wall of canvas.walls?.quadtree?.getObjects(r) ?? []) {
    if (!wall.isOpen && wall.document.move !== 0) return true;
  }
  for (const nearby of canvas.tokens?.quadtree?.getObjects(r) ?? []) {
    if (nearby !== t && nearby !== other && visible(nearby)) return true;
  }
  return false;
}

/** All measurements live in the primary group's coordinates except the pixel caps. */
function geometry(A, B) {
  const a = A.mesh.position, b = B.mesh.position;
  const dx = b.x - a.x, dy = b.y - a.y, distance = Math.hypot(dx, dy);
  const zoom = canvas.stage.scale.x;
  const grid = canvas.dimensions.size;
  const limit = t => Math.min(.12 * size(t), .25 * grid, 24 / zoom);
  const radius = Math.min(size(A), size(B)) / 2;
  const far = radius * zoom < 20;
  const gap = distance - (size(A) + size(B)) / 2;
  const dz = Math.abs(A.document.elevation - B.document.elevation) * canvas.dimensions.distancePixels;
  const overlap = distance < radius || gap < -radius * .65;
  const restricted = overlap || far || crowded(A, B, limit(A)) || crowded(B, A, limit(B));
  const contact = !restricted && gap <= .48 * grid && dz <= Math.max(grid, radius);
  return {
    ax:a.x, ay:a.y, bx:b.x, by:b.y, radius, radiusA:size(A)/2, radiusB:size(B)/2,
    grid, zoom, far, overlap, restricted, contact,
    ux:dx / (distance || 1), uy:dy / (distance || 1),
    maxA:restricted ? 0 : limit(A), maxB:restricted ? 0 : limit(B)
  };
}

// Only touch the primary sprite for PIXI's draw. The primary quadtree and
// perception have already run. Restore before any subsequent Foundry update,
// preserving independent changes made by another renderer in between.
function restore({mesh, token, x, y, sx, sy, angle, ox, oy, osx, osy, oa}) {
  setAerialWingPose(token, null);
  if (mesh.destroyed) return;
  if (mesh.position.x === ox) mesh.position.x = x;
  if (mesh.position.y === oy) mesh.position.y = y;
  if (mesh.rotation === oa) mesh.rotation = angle;
  if (mesh.scale.x === osx) mesh.scale.x = sx;
  if (mesh.scale.y === osy) mesh.scale.y = sy;
}

function poseToken(token, pose, layout, limit, prefs, input, phase, changed) {
  const mesh = token.mesh;
  const {ux,uy,far,overlap,restricted} = layout;
  const ring = token.hasDynamicRing || token.document.ring?.enabled;
  const power = prefs.strength * (prefs.mode === "reduced" ? .3 : 1);
  const weight = input || overlap ? 0 : power;
  const wingWeight = input ? .18 * power : power;
  const move = ring || prefs.mode === "reduced" ? 0 : weight * limit;
  const turn = prefs.turn ? clamp(pose.tilt, -angleLimit, angleLimit) * weight : 0;
  const lock = ring || token.document.lockRotation;
  const scale = 1 + (restricted || ring ? 0 : clamp(pose.scale - 1 + .0025 * Math.sin(phase), -.02, .02) * weight);
  const {x,y} = mesh.position, {x:sx, y:sy} = mesh.scale, angle = mesh.rotation;
  const ox = x + move * (ux * pose.x - uy * pose.y);
  const oy = y + move * (uy * pose.x + ux * pose.y);
  const osx = sx * scale, osy = sy * scale, oa = angle + (lock ? 0 : turn);
  changed.push({mesh, token, x, y, sx, sy, angle, ox, oy, osx, osy, oa});
  mesh.position.set(ox, oy);
  mesh.scale.set(osx, osy);
  mesh.rotation = oa;
  setAerialWingPose(token, {
    scale, turn:lock ? turn : 0,
    flap:pose.flap * wingWeight,
    spread:1 + (far ? 0 : (pose.spread - 1) * wingWeight)
  });
}

function graphic(state, key, mesh, elevation, offset) {
  let g = state[key];
  if (!g || g.destroyed) {
    g = state[key] = new foundry.canvas.primary.PrimaryGraphics({name:"flight-paths-aerial-" + key});
    g.eventMode = "none";
    g.interactiveChildren = false;
    canvas.primary.addChild(g);
  }
  g.visible = true;
  g.elevation = elevation;
  g.sortLayer = mesh.sortLayer;
  g.sort = mesh.sort;
  g.zIndex = mesh.zIndex + offset;
  return g.clear();
}

function shadow(state, t, key, power) {
  const {x,y} = t.mesh.position;
  const ground = getGroundElevation(t);
  const height = t.document.elevation - ground;
  // A scene-wide reference plane is insufficient on a multilevel map.
  if (!(height > 0) || canvas.scene.getFlag?.("flight-paths", "landingSurfaces")?.length
    || (canvas.scene.tokenVision && !canvas.visibility?.testVisibility({x,y,elevation:ground}, {tolerance:0}))) return;
  const r = size(t) * .47;
  const fade = clamp(1 - height * canvas.dimensions.distancePixels / (canvas.dimensions.size * 25));
  if (!fade) return;
  // Keep one reusable shadow geometry. A changing pose only moves the graphic.
  let g = state[key];
  if (!g || g.destroyed || g.elevation !== ground) {
    g = graphic(state, key, t.mesh, ground, -.1);
    for (const k of [1.16, 1, .84]) {
      g.beginFill(0x100e19, .13);
      g.drawEllipse(0, 0, 50 * k, 28.5 * k);
      g.endFill();
    }
  }
  g.visible = true;
  g.position.set(x, y + .56 * r);
  g.scale.set(r / 50, r / 50);
  g.alpha = fade * power * t.mesh.alpha;
}

function marker(g, t, angle, zoom, color, alpha) {
  const {x,y} = t.mesh.position, r = .47 * size(t);
  const p = Math.min(r * .2, 7 / zoom);
  const c = Math.cos(angle), s = Math.sin(angle);
  const ix = x + c * r, iy = y + s * r;
  g.lineStyle(1.7 / zoom, color, alpha);
  g.moveTo(ix - p * (s + .55 * c), iy + p * (c - .55 * s));
  g.lineTo(ix, iy);
  g.lineTo(ix + p * (s - .55 * c), iy - p * (c + .55 * s));
}

// A short, locally synthesized low transient routed through Foundry's own
// interface volume. No network call, audio file, positional pan or queue.
function pulse(kind, intensity) {
  const ctx = game.audio?.interface;
  if (!ctx?.gainNode || ctx.state !== "running" || !intensity) return;
  const gain = ctx.createGain(), osc = ctx.createOscillator();
  const t = ctx.currentTime;
  osc.type = "triangle";
  osc.frequency.setValueAtTime(kind === "absorb" ? 260 : 158, t);
  osc.frequency.exponentialRampToValueAtTime(kind === "crit" ? 36 : 60, t + .13);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(clamp(intensity) * .26, t + .006);
  gain.gain.exponentialRampToValueAtTime(.0001, t + .18);
  osc.connect(gain);
  gain.connect(ctx.gainNode);
  osc.onended = () => { osc.disconnect(); gain.disconnect(); };
  osc.start(t);
  osc.stop(t + .19);
  return () => { gain.disconnect(); osc.stop(); };
}

// Opt-in cinematic zoom is confined to the canvas element. Never persist a
// camera position, adjust the scene's pan, or fight a user's navigation.
function safeCamera(layout) {
  const view = canvas.app.view;
  const {pivot} = canvas.stage;
  if (!view?.animate || !pivot || canvas.app.view.getAnimations?.().length) return false;
  const {ax,ay,bx,by,radiusA,radiusB,zoom} = layout;
  return Math.max(Math.abs(ax-pivot.x)+radiusA, Math.abs(bx-pivot.x)+radiusB) * zoom < .4 * view.clientWidth
    && Math.max(Math.abs(ay-pivot.y)+radiusA, Math.abs(by-pivot.y)+radiusB) * zoom < .4 * view.clientHeight;
}

function cancelView(state) {
  state.zoom?.cancel();
  state.shake?.cancel();
  state.zoom = state.shake = null;
}

function stopMedia(state) {
  cancelView(state);
  state.stopSound?.();
  state.stopSound = null;
}

function media(state, cue, layout, prefs, time, input, main) {
  const id = cue && cue.id + ":" + cue.rev;
  if (state.event !== id) {
    stopMedia(state);
    state.event = id;
    // A revised outcome can cancel a sound, but never trigger it twice.
    state.start = state.cueId !== cue?.id;
    state.cueId = cue?.id;
    if (state.start) state.heard = state.cancelled = false;
  }
  if (!cue) return;
  const elapsed = time - cue.at;
  const impact = time - impactAt(cue);
  const present = !game.paused && !input && layout.contact && prefs.mode === "full" && prefs.strength > 0;
  const cinematic = present && main && cue.duration >= 1500
    && !(state.A.controlled || state.B.controlled || state.A.hover || state.B.hover);
  if (!cinematic || !prefs.camera) state.zoom?.cancel();
  if (!cinematic || !prefs.shake) state.shake?.cancel();
  if (!present || !prefs.sound) {
    state.stopSound?.();
    state.stopSound = null;
  }
  if (state.start && cinematic && prefs.camera && elapsed < 120 && safeCamera(layout)) {
    const d = cue.duration - elapsed;
    state.zoom = canvas.app.view.animate([
      {scale:"1"}, {scale:"1.055", offset:250/d}, {scale:"1.055", offset:1-350/d}, {scale:"1"}
    ], {duration:d,easing:"ease-in-out"});
  }
  state.start = false;
  if (state.heard || impact < 0) return;
  state.heard = true;
  if (!present || impact >= 120 || prefs.impact === false) return;
  if (prefs.sound && main) state.stopSound = pulse(cue.kind, prefs.intensity);
  if (cinematic && prefs.shake && cue.kind !== "absorb" && !state.cancelled
    && (state.zoom?.playState === "running" || safeCamera(layout))) {
    state.shake = canvas.app.view.animate([
      {translate:"0"}, {translate:"1.5px -1px"}, {translate:"-1px .5px"}, {translate:"0"}
    ], 110);
  }
}

function crossfade(state, sample, cue, time) {
  const id = cue && cue.id + ":" + cue.rev;
  if (state.lastId !== id) {
    state.lastId = id;
    state.from = state.last;
    state.since = time;
  }
  const p = clamp((time - state.since) / 95);
  if (p >= 1) state.from = null;
  if (state.from) {
    for (const side of ["a","b"]) {
      for (const k of ["x","y","tilt","scale","spread","flap"]) {
        const start = state.from[side][k];
        sample[side][k] = start + (sample[side][k] - start) * p;
      }
    }
  }
  state.last = sample;
}

const layers = ["fx", "shadowA", "shadowB"];
function dispose(state) {
  stopMedia(state);
  for (const key of layers) {
    const g = state[key];
    if (g && !g.destroyed) g.destroy();
  }
}

/** Render only the already-authorized, non-overlapping set supplied by the bridge. */
export function installAerialRenderer({getFrames, getPrefs, now, getAppearance}) {
  const states = new Map(), changed = [];
  const listeners = [];
  let ticker, destroyed = false, slowSince;
  let stats = {quality:"off", elapsed:0};
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");

  function afterDraw() {
    while (changed.length) restore(changed.pop());
  }

  function cancelCamera() {
    for (const state of states.values()) {
      state.cancelled = true;
      cancelView(state);
    }
  }

  function reset() {
    if (ticker) {
      ticker.remove(tick);
      ticker.remove(afterDraw);
      ticker = null;
    }
    afterDraw();
    for (const state of states.values()) dispose(state);
    states.clear();
    slowSince = undefined;
    stats = {quality:"off", elapsed:0};
  }

  function wake() {
    const board = globalThis.canvas;
    if (destroyed || ticker || !board?.ready || !board.app?.ticker || globalThis.document?.hidden) return;
    ticker = board.app.ticker;
    const p = PIXI.UPDATE_PRIORITY;
    ticker.add(tick, undefined, (p.PERCEPTION ?? p.OBJECTS) - .5);
    ticker.add(afterDraw, undefined, p.LOW - 1);
  }

  function render(frame, prefs, time, focus, main) {
    const {pair, cue, A, B} = frame;
    let state = states.get(pair.key);
    if (state && (state.A !== A || state.B !== B || state.rev !== pair.rev)) {
      dispose(state);
      state = null;
    }
    if (!state) {
      state = {A,B,rev:pair.rev};
      states.set(pair.key, state);
    }
    for (const key of layers) if (state[key]) state[key].visible = false;
    const layout = geometry(A,B);
    const input = focus || dragging(A) || dragging(B);
    const fixedA = input || A.controlled || A.hover;
    const fixedB = input || B.controlled || B.hover;
    const top = A.mesh.elevation >= B.mesh.elevation ? A.mesh : B.mesh;
    const alpha = Math.min(A.mesh.alpha, B.mesh.alpha);
    const effect = () => graphic(state,"fx",top,top.elevation,.1);
    const simple = prefs.mode === "static" || prefs.strength === 0;
    let sample;
    if (!simple) {
      // Leave appearance resolution lazy while the two creatures are resting.
      const look = t => ({...getAppearance(t),size:size(t) / layout.grid});
      let a, b;
      sample = samplePair(pair, cue, time, prefs, {
        get a() { return a ??= look(A); },
        get b() { return b ??= look(B); }
      });
      crossfade(state, sample, cue, time);
      const phase = (time - pair.since) / 1000 + (pair.seed % 17);
      poseToken(A, sample.a, layout, layout.maxA, prefs, fixedA, phase * 1.59, changed);
      poseToken(B, sample.b, layout, layout.maxB, prefs, fixedB, phase * 1.31 + 2, changed);
    } else state.last = state.from = null;

    // Optional effects can fail independently of the bodies and wing clocks.
    try {
      media(state, cue, layout, prefs, time, input, main);
    } catch {
      stopMedia(state);
    }
    if (input || layout.overlap) return;
    try {
      if ((simple || (prefs.mode === "reduced" && cue)) && !layout.far) {
        const g = effect(), angle = Math.atan2(layout.uy, layout.ux);
        const color = cue && ["hit","crit"].includes(cue.kind) ? 0xf3be85 : 0xaed2d8;
        if (pair.oneWay !== B.id) marker(g, A, angle, layout.zoom, color, alpha * .75);
        if (pair.oneWay !== A.id) marker(g, B, angle + Math.PI, layout.zoom, color, alpha * .75);
      } else if (sample?.fx && layout.contact && prefs.mode === "full") {
        drawImpact(effect(), sample.fx, {...layout, alpha:alpha * prefs.strength});
      }
      if (!simple && prefs.mode === "full" && prefs.shadow && !layout.restricted) {
        shadow(state, A, "shadowA", prefs.strength);
        shadow(state, B, "shadowB", prefs.strength);
      }
    } catch {
      for (const key of layers) if (state[key]) state[key].visible = false;
    }
  }

  function tick() {
    // Also recover from a frame aborted before the application rendered.
    afterDraw();
    if (!canvas.ready || globalThis.document?.hidden) return reset();
    try {
      const start = performance.now();
      const prefs = {...getPrefs()};
      if (prefs.mode === "off") return reset();
      const time = now(), frames = getFrames();
      if (!frames.length) return reset();
      if (frames.length >= 3 && ticker.FPS < 26 && !game.paused) slowSince ??= start;
      else slowSince = undefined;
      const slow = slowSince == null ? 0 : start - slowSince;
      if (prefs.mode === "full" && (reduced?.matches || game.settings.get("flight-paths", "reduceMotion")
        || slow > 2500)) prefs.mode = "reduced";
      if (slow > 900 || frames.length > 10) prefs.shadow = prefs.impact = false;
      if (slow > 6000 && ticker.FPS < 15) prefs.mode = "static";
      prefs.strength = clamp(prefs.strength ?? .7);
      const active = new Set(), used = new Set();
      let cues = 0;
      const focus = pointing();
      for (const frame of frames) {
        const {pair, A, B, cue} = frame;
        if (!visible(A) || !visible(B) || A === B || pair.a !== A.id || pair.b !== B.id
          || used.has(A) || used.has(B) || moving(A) || moving(B)) continue;
        render(frame, prefs, time, focus, cues === 0);
        active.add(pair.key);
        used.add(A);
        used.add(B);
        if (cue) cues++;
      }
      for (const [key, state] of states) {
        if (active.has(key)) continue;
        dispose(state);
        states.delete(key);
      }
      stats = {quality:prefs.mode,elapsed:performance.now()-start};
    } catch (error) {
      reset();
      console.warn("flight-paths | Stopped local aerial effects", error);
    }
  }

  function watch(name, listener) {
    listeners.push([name, Hooks.on(name, listener)]);
  }
  function onVisibility() {
    if (globalThis.document?.hidden) reset();
    else wake();
  }
  function removeToken(token) {
    for (const [key, state] of states) {
      if (state.A !== token && state.B !== token) continue;
      dispose(state);
      states.delete(key);
    }
  }
  watch("canvasTearDown", reset);
  watch("canvasReady", wake);
  watch("flightPathsAerialChanged", wake);
  watch("destroyToken", removeToken);
  watch("canvasPan", cancelCamera);
  globalThis.document?.addEventListener("visibilitychange", onVisibility);
  for (const name of ["pointerdown","wheel"]) globalThis.document?.addEventListener(name, cancelCamera, true);
  wake();
  return {
    wake, reset,
    stats() {
      // A diagnostic read may come between a visibility hook and the draw.
      const shown = [...states.values()].filter(s => visible(s.A) && visible(s.B));
      return {...stats, pairs:shown.length, renderers:shown.length * 2, cues:shown.filter(s => s.event).length};
    },
    destroy() {
      destroyed = true;
      reset();
      for (const [name, id] of listeners) Hooks.off(name, id);
      globalThis.document?.removeEventListener("visibilitychange", onVisibility);
      for (const name of ["pointerdown","wheel"]) globalThis.document?.removeEventListener(name, cancelCamera, true);
    }
  };
}
