// Shared by PIXI on the board and the private canvas in the appearance editor.
// A "period" here is milliseconds per radian. This preserves existing idle rates.
export const WING_ART_MOTION = Object.freeze({
  fey:       {period: 98,  amplitude: 0.055, stroke: .29, duration: 285, glide: .66, sweep: .08, pulse: .045},
  angel:     {period: 280, amplitude: 0.026, stroke: .16, duration: 500, glide: .76, sweep: .22, pulse: .12, flow: .13},
  demon:     {period: 238, amplitude: 0.031, stroke: .40, duration: 535, glide: .28, sweep: .14},
  dragonfly: {period: 38,  amplitude: 0.057, stroke: .14, duration: 162, glide: .84, sweep: .10, pulse: .075},
  bird:      {period: 175, amplitude: 0.034, stroke: .34, duration: 395, glide: .20, sweep: .12},
  flame:     {period: 80,  amplitude: 0.030, stroke: .22, duration: 270, glide: .95, sweep: .26, pulse: .20, flow: .16},
  airflow:   {period: 148, amplitude: 0.029, stroke: .18, duration: 360, glide: .81, sweep: .24, pulse: .14, flow: .14},
  image:     {period: 180, amplitude: 0.035, stroke: .30, duration: 365, glide: .46, sweep: .09}
});

const PRESETS = {
  natural: {pace: 1,      stroke: 1,    twitch: 1},
  light:   {pace: 1.35,   stroke: .88,  twitch: 1.42},
  heavy:   {pace: .70,    stroke: 1.26, twitch: .56},
  float:   {pace: .60,    stroke: .29,  twitch: .73}
};
const DEG = Math.PI / 180;
const BUILTIN = "modules/flight-paths/assets/wings/";
const clamp = v => Math.max(0, Math.min(1, v));
const easing = v => v * v * (3 - 2 * v);
const beatShape = v => Math.sin(Math.PI * clamp(v)) ** 2;

/** A split pair shares the same source. A single left-facing image is mirrored. */
export function wingParts(style, animate = true) {
  if (style.style === "none" || style.style === "auto") return [];
  const builtIn = style.style !== "image";
  const split = !builtIn && style.split;
  const insect = animate && style.style === "dragonfly";
  const pair = [-1, 1].map(side => {
    const ownRight = side === 1 && !!style.imageRight && !split;
    return {
      side, split, insect,
      path: builtIn ? BUILTIN + style.style + ".webp" : ownRight ? style.imageRight : style.imageLeft,
      direction: builtIn || ownRight || (split && side === 1) ? 1 : -1
    };
  });
  if (insect) return [...pair, ...pair.map(part => ({...part, rear: true}))];
  if (animate && WING_ART_MOTION[style.style]?.flow) {
    return [...pair, ...pair.map(part => ({...part, halo: true}))];
  }
  return pair;
}

export function wingFrame(part, width, height) {
  let x = 0, y = 0, w = width, h = height;
  if (part.split) {
    const cut = Math.round(width * part.split);
    if (part.side < 0) w = cut;
    else { x = cut; w = width - cut; }
  }
  // Splitting one image changes the hinge position, never the scale of either half.
  const scale = Math.min(.92 / (part.split ? width / 2 : w), 1.10 / h);
  if (part.insect) {
    // Narrow translucent gap between the two wings in dragonfly.webp.
    const cut = Math.round(height * .514);
    if (part.rear) { y = cut; h = height - cut; }
    else h = cut;
  }
  return {x, y, w, h, scale, height};
}

export function wingAnchor(style, part, frame) {
  return {
    x: part.direction === 1 ? style.rootX : 1 - style.rootX,
    y: (style.rootY * frame.height - frame.y) / frame.h
  };
}

export function makeClock(now, style, seed = Math.random()) {
  return {last: now, angle: seed * 2 * Math.PI, drive: 0, brake: 0, bank: 0,
    scheduled: now + style.beatInterval * (750 + seed * 500), strokeAt: -Infinity, strength: 0};
}

export function cueClock(clock, phase, now, style) {
  if (phase === "bankLeft" || phase === "bankRight") {
    clock.bankAt = now;
    clock.turn = phase === "bankLeft" ? -1 : 1;
    return;
  }
  if (phase === "brake") { clock.brakeAt = now; return; }
  const strength = {takeoff: 1, depart: .71, climb: .74, hover: .42, land: .62, settle: .46}[phase];
  if (!strength) return;
  clock.strokeAt = now;
  clock.strength = strength;
  clock.scheduled = now + style.beatInterval * (750 + Math.random() * 500);
}

export function advanceClock(clock, style, now, moving) {
  const art = WING_ART_MOTION[style.style];
  const preset = PRESETS[style.preset];
  const dt = Math.max(0, Math.min(120, now - clock.last));
  clock.last = now;
  clock.angle += dt * Math.min(.084, preset.pace * style.frequency / art.period);
  clock.drive += (Number(moving) - clock.drive) * (1 - Math.exp(-dt / 150));
  clock.bank = clock.turn ? clock.turn * beatShape((now - clock.bankAt) / 340) : 0;
  clock.brake = clock.brakeAt == null ? 0 : beatShape((now - clock.brakeAt) / 400);
  if (now >= clock.scheduled) {
    clock.strength = moving ? .38 : .59;
    clock.strokeAt = now;
    clock.scheduled = now + style.beatInterval * (750 + Math.random() * 500);
  }
}

/** Rotation is relative to Token rotation. The root stays fixed through the entire stroke. */
export function wingPose(style, part, clock, opening = 1) {
  const art = WING_ART_MOTION[style.style];
  const preset = PRESETS[style.preset];
  const side = part.side;
  const phase = side > 0 ? style.phase * DEG : 0;
  const drive = clock?.drive ?? 0;
  const brake = clock?.brake ?? 0;
  const bank = (clock?.bank ?? 0) * side;
  const wave = (clock?.angle ?? 0) + phase + (part.rear ? 2.2 : 0) + (part.halo ? 1.55 : 0);
  const swing = clock ? Math.sin(wave) : 0;
  const rate = clock ? (clock.last - clock.strokeAt) * preset.pace / art.duration - phase * .095 : 0;
  const stroke = clock ? clock.strength * style.beat * preset.stroke * beatShape(rate) : 0;
  const twitch = art.amplitude * style.flutter * preset.twitch * (1 - drive * (1 - art.glide));
  let tilt = art.sweep * (drive - 1.55 * brake) + bank * .13 - stroke * art.stroke + swing * twitch;
  let compression = 1 - stroke * .17 + brake * .06 - bank * .075;
  let lift = 1;
  let alpha = 1;
  if (clock && art.pulse) alpha -= art.pulse * (.5 + .5 * Math.sin(wave * 1.35)) * style.flutter;
  if (art.flow && clock) {
    const flow = Math.sin(wave * .74 + Math.sin(wave * .39));
    compression += art.flow * (drive - brake + flow * style.flutter * .31);
    lift += style.flutter * (style.style === "flame" ? .052 : .026) * Math.sin(wave * 1.79);
    if (part.halo) {
      tilt += .045 * style.flutter * flow;
      compression += .075;
      alpha *= .21 + .095 * flow;
    }
  } else if (style.style === "demon") {
    // The membrane lags the heavy downstroke.
    lift += (clock ? beatShape(rate - .12) * clock.strength * style.beat : 0) * .106;
  } else if (style.style === "fey") {
    tilt += clock ? twitch * .3 * Math.sin(wave * 2.7) : 0;
  } else if (style.style === "dragonfly" && part.insect) {
    tilt += (part.rear ? 1 : -1) * (.026 * drive + brake * .06);
  }
  const fold = (1 - easing(opening)) * style.fold;
  return {
    x: side * .18 + style.offsetX, y: -.08 + style.offsetY,
    rotation: side * (style.angle * DEG + fold * 1.33 + tilt),
    scaleX: side * part.direction * style.scale * Math.max(.04, (1 - fold) * compression),
    scaleY: style.scale * lift,
    alpha: clamp(alpha * opening)
  };
}
