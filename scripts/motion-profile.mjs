export const DEFAULT_MOTION = Object.freeze({
  mode: "rhythm",
  shares: Object.freeze([15, 70, 15]),
  cruiseSpeed: 6,
  acceleration: 60,
  deceleration: 70
});

const EPSILON = 1e-9;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const positiveOr = (value, fallback) => Number.isFinite(value) && value > 0 ? value : fallback;
const smoothstep = value => value * value * (3 - 2 * value);
const smoothIntegral = value => value ** 3 * (1 - value / 2);

// Grid spaces and seconds only. No part of the following curve affects movement cost.
function straightLimits(length, options) {
  const {mode = DEFAULT_MOTION.mode} = options;
  const cruiseSpeed = positiveOr(options.cruiseSpeed, DEFAULT_MOTION.cruiseSpeed);
  const acceleration = positiveOr(options.acceleration, DEFAULT_MOTION.acceleration);
  const deceleration = positiveOr(options.deceleration, DEFAULT_MOTION.deceleration);
  if (mode === "force") {
    return {peak: Math.min(cruiseSpeed, Math.sqrt(2 * length / (1 / acceleration + 1 / deceleration))),
      acceleration, deceleration, smooth: false, instantIn: false, instantOut: false};
  }

  const smooth = mode === "classic";
  let weights = DEFAULT_MOTION.shares.map((fallback, i) => {
    const value = options.shares?.[i];
    if (smooth && i !== 1) return positiveOr(value, fallback);
    return Number.isFinite(value) ? Math.max(0, value) : fallback;
  });
  if (weights.every(weight => weight === 0)) weights = DEFAULT_MOTION.shares;
  // This compatibility profile keeps the previous release's smoothstep and ramp limits.
  if (smooth && length <= Math.max(1, 0.75 * cruiseSpeed ** 2 * (1 / acceleration + 1 / deceleration))) {
    weights[1] = 0;
  }
  const total = weights.reduce((sum, x) => sum + x, 0);
  const [p, q, r] = weights.map(value => value / total);
  const weightedDuration = length / (q + (p + r) / 2);
  let duration = weightedDuration / cruiseSpeed;
  if (smooth) {
    duration = Math.max(duration, Math.sqrt(1.5 * weightedDuration / (p * acceleration)),
      Math.sqrt(1.5 * weightedDuration / (r * deceleration)));
  }
  const peak = weightedDuration / duration;
  // Instantaneous starts/ends still permit continuous, bounded braking for a hairpin.
  const cornerRate = peak * 8;
  return {peak, acceleration: p ? peak / (duration * p) : cornerRate,
    deceleration: r ? peak / (duration * r) : cornerRate, smooth, instantIn: !p, instantOut: !r};
}

function emptyProfile() {
  const zero = () => 0;
  return {length: 0, duration: 0, peakSpeed: 0, phaseTimes: [0, 0, 0], brakeStart: 0, cruiseStart: 0,
    acceleration: 0, deceleration: 0, speedAt: zero, distanceAt: zero, timeAt: zero};
}

// A knot is a speed ceiling at one exact position along the flight, never a wait.
// Solve in both directions so nearby turns cannot require an impossible recovery.
function solveProfile(length, limits, corners = []) {
  const {peak, acceleration: a, deceleration: b, smooth, instantIn, instantOut} = limits;
  const knots = [{distance: 0, speed: instantIn ? peak : 0}, ...corners,
    {distance: length, speed: instantOut ? peak : 0}];
  for (let i = 1; i < knots.length; ++i) {
    const u = knots[i - 1], v = knots[i];
    v.speed = Math.min(v.speed, Math.sqrt(u.speed ** 2 + 2 * a * (v.distance - u.distance)));
  }
  for (let i = knots.length - 1; i > 0; --i) {
    const u = knots[i - 1], v = knots[i];
    u.speed = Math.min(u.speed, Math.sqrt(v.speed ** 2 + 2 * b * (v.distance - u.distance)));
  }

  const sections = [], phaseTimes = [0, 0, 0];
  let duration = 0, position = 0, peakSpeed = 0;
  function add(seconds, from, to, phase) {
    if (!(seconds > 0)) return;
    sections.push({time: duration, position, seconds, from, to, phase});
    phaseTimes[phase] += seconds;
    peakSpeed = Math.max(peakSpeed, from, to);
    position += seconds * (from + to) / 2;
    duration += seconds;
  }
  for (let i = 1; i < knots.length; ++i) {
    const u = knots[i - 1], v = knots[i];
    const size = v.distance - u.distance;
    // A triangle if we cannot reach peak, otherwise a trapezoid with a cruise interval.
    const reachable = Math.sqrt((2 * size + u.speed ** 2 / a + v.speed ** 2 / b) / (1 / a + 1 / b));
    const top = Math.max(u.speed, v.speed, Math.min(peak, reachable));
    const up = (top - u.speed) / a;
    const down = (top - v.speed) / b;
    const cruise = size - (u.speed + top) * up / 2 - (v.speed + top) * down / 2;
    add(up, u.speed, top, 0);
    if (cruise > size * 1e-12) add(cruise / top, top, top, 1);
    add(down, top, v.speed, 2);
  }

  function sectionAt(key, value) {
    let low = 0, high = sections.length;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (sections[mid][key] <= value) low = mid;
      else high = mid;
    }
    return sections[low];
  }
  function speedAt(t) {
    if (t <= 0 || t >= duration) return 0;
    const s = sectionAt("time", t);
    const fraction = clamp((t - s.time) / s.seconds, 0, 1);
    return s.from + (s.to - s.from) * (smooth ? smoothstep(fraction) : fraction);
  }
  function integrated(s, fraction) {
    const area = smooth ? smoothIntegral(fraction) : fraction ** 2 / 2;
    return s.seconds * (s.from * fraction + (s.to - s.from) * area);
  }
  function distanceAt(t) {
    if (t <= 0) return 0;
    if (t >= duration) return length;
    const s = sectionAt("time", t);
    return s.position + integrated(s, clamp((t - s.time) / s.seconds, 0, 1));
  }
  function timeAt(d) {
    if (d <= 0) return 0;
    if (d >= length) return duration;
    const s = sectionAt("position", d);
    const travel = d - s.position;
    if (!travel) return s.time;
    if (s.phase === 1) return s.time + travel / s.from;
    if (!smooth) {
      const speed = Math.sqrt(Math.max(0, s.from ** 2 + 2 * (s.to - s.from) * travel / s.seconds));
      return s.time + Math.min(s.seconds, 2 * travel / (s.from + speed));
    }
    let lo = 0, hi = 1;
    for (let pass = 0; pass < 44; ++pass) {
      const mid = (lo + hi) / 2;
      if (integrated(s, mid) < travel) lo = mid;
      else hi = mid;
    }
    return s.time + s.seconds * (lo + hi) / 2;
  }

  return {length, duration, peakSpeed, phaseTimes,
    acceleration: phaseTimes[0] ? a * (smooth ? 1.5 : 1) : 0,
    deceleration: phaseTimes[2] ? b * (smooth ? 1.5 : 1) : 0,
    cruiseStart: sections[0].phase === 0 ? sections[0].seconds : 0,
    brakeStart: sections.at(-1).phase === 2 ? sections.at(-1).time : duration,
    speedAt, distanceAt, timeAt};
}

export function buildMotionProfile(options = {}) {
  const {length} = options;
  if (!Number.isFinite(length) || length <= 0) return emptyProfile();
  return solveProfile(length, straightLimits(length, options));
}

/** Points are XYZ in grid spaces. Collinear markers never reset the velocity. */
export function buildRouteProfile(points, options = {}) {
  let previous, length = 0;
  const turns = [];
  for (let i = 1; i < points.length; ++i) {
    const delta = points[i].map((value, axis) => value - points[i - 1][axis]);
    const size = Math.hypot(...delta);
    if (!Number.isFinite(size)) return emptyProfile();
    if (size <= EPSILON) continue;
    const direction = delta.map(value => value / size);
    if (previous) {
      const dot = previous.reduce((sum, value, axis) => sum + value * direction[axis], 0);
      if (dot < Math.SQRT1_2) {
        turns.push({distance: length, ratio: dot <= -1 + EPSILON ? 0 : Math.sqrt((1 + dot) / 2)});
      }
    }
    length += size;
    previous = direction;
  }
  if (!length) return emptyProfile();
  const limits = straightLimits(length, options);
  const base = solveProfile(length, limits);
  if (!turns.length) return base;
  const caps = turns.map(({distance, ratio}) => ({distance, speed: base.speedAt(base.timeAt(distance)) * ratio}));
  return solveProfile(length, limits, caps);
}
