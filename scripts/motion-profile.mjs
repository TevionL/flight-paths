export const DEFAULT_MOTION = Object.freeze({
  shares: Object.freeze([15, 70, 15]),
  cruiseSpeed: 6,
  acceleration: 60,
  deceleration: 70
});

const EPSILON = 1e-8;
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const smoothstep = value => value * value * (3 - 2 * value);
const integrateSmoothstep = value => value ** 3 * (1 - value / 2);

function positiveOr(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function motionParameters(options) {
  const shares = options.shares ?? DEFAULT_MOTION.shares;
  return {
    shares: [
      positiveOr(shares[0], DEFAULT_MOTION.shares[0]),
      Number.isFinite(shares[1]) ? Math.max(0, shares[1]) : DEFAULT_MOTION.shares[1],
      positiveOr(shares[2], DEFAULT_MOTION.shares[2])
    ],
    cruiseSpeed: positiveOr(options.cruiseSpeed, DEFAULT_MOTION.cruiseSpeed),
    acceleration: positiveOr(options.acceleration, DEFAULT_MOTION.acceleration),
    deceleration: positiveOr(options.deceleration, DEFAULT_MOTION.deceleration)
  };
}

/** Build a smooth distance/time curve in grid spaces and seconds. */
export function buildMotionProfile(options = {}) {
  const {length} = options;
  if (!Number.isFinite(length) || length <= 0) {
    return {length: 0, duration: 0, peakSpeed: 0, speedAt: () => 0, distanceAt: () => 0, timeAt: () => 0};
  }

  const {shares, cruiseSpeed, acceleration, deceleration} = motionParameters(options);
  // With smoothstep velocity, each ramp averages half of peak speed and its highest acceleration is 1.5*v/t.
  const minimumRampLength = 0.75 * cruiseSpeed ** 2 * (1 / acceleration + 1 / deceleration);
  if (length <= Math.max(1, minimumRampLength)) shares[1] = 0;
  const totalShares = shares.reduce((sum, share) => sum + share, 0);
  const [rampInShare, cruiseShare, rampOutShare] = shares.map(share => share / totalShares);
  const averageFraction = cruiseShare + (rampInShare + rampOutShare) / 2;
  const duration = Math.max(
    length / (averageFraction * cruiseSpeed),
    Math.sqrt(1.5 * length / (averageFraction * rampInShare * acceleration)),
    Math.sqrt(1.5 * length / (averageFraction * rampOutShare * deceleration))
  );
  const peakSpeed = length / (averageFraction * duration);
  const rampInTime = duration * rampInShare;
  const cruiseEnd = rampInTime + duration * cruiseShare;
  const rampOutTime = duration * rampOutShare;
  const rampInDistance = peakSpeed * rampInTime / 2;
  const cruiseEndDistance = rampInDistance + peakSpeed * (cruiseEnd - rampInTime);

  function speedAt(seconds) {
    if (seconds <= 0 || seconds >= duration) return 0;
    if (seconds < rampInTime) return peakSpeed * smoothstep(seconds / rampInTime);
    if (seconds <= cruiseEnd) return peakSpeed;
    return peakSpeed * (1 - smoothstep((seconds - cruiseEnd) / rampOutTime));
  }

  function distanceAt(seconds) {
    if (seconds <= 0) return 0;
    if (seconds >= duration) return length;
    if (seconds < rampInTime) return peakSpeed * rampInTime * integrateSmoothstep(seconds / rampInTime);
    if (seconds <= cruiseEnd) return rampInDistance + peakSpeed * (seconds - rampInTime);
    const progress = (seconds - cruiseEnd) / rampOutTime;
    return cruiseEndDistance + peakSpeed * rampOutTime * (progress - integrateSmoothstep(progress));
  }

  function timeAt(distance) {
    if (distance <= 0) return 0;
    if (distance >= length) return duration;
    if (distance >= rampInDistance && distance <= cruiseEndDistance) {
      return rampInTime + (distance - rampInDistance) / peakSpeed;
    }

    let low = distance < rampInDistance ? 0 : cruiseEnd;
    let high = distance < rampInDistance ? rampInTime : duration;
    for (let pass = 0; pass < 40; pass += 1) {
      const midpoint = (low + high) / 2;
      if (distanceAt(midpoint) < distance) low = midpoint;
      else high = midpoint;
    }
    return (low + high) / 2;
  }

  return {length, duration, peakSpeed, speedAt, distanceAt, timeAt};
}

function findInterval(samples, target, property) {
  let low = 0;
  let high = samples.length - 1;
  while (high - low > 1) {
    const middle = Math.floor((high + low) / 2);
    if (samples[middle][property] <= target) low = middle;
    else high = middle;
  }
  return [samples[low], samples[high]];
}

/** Add speed control at sharp route corners. Points use grid spaces on all three axes. */
export function buildRouteProfile(points, options = {}) {
  const segments = [];
  let length = 0;
  for (let index = 1; index < points.length; index += 1) {
    const delta = points[index].map((value, axis) => value - points[index - 1][axis]);
    const size = Math.hypot(...delta);
    if (size <= EPSILON) continue;
    length += size;
    segments.push({direction: delta.map(value => value / size), distance: length});
  }

  const settings = motionParameters(options);
  const base = buildMotionProfile({...settings, length});
  const corners = [];
  for (let index = 1; index < segments.length; index += 1) {
    const previous = segments[index - 1];
    const next = segments[index];
    const cosine = previous.direction.reduce((sum, value, axis) => sum + value * next.direction[axis], 0);
    if (cosine >= Math.SQRT1_2) continue;
    // A tight turn reduces speed without inserting a dwell or cutting through the corner.
    const fraction = clamp(Math.sqrt(Math.max(0, (1 + cosine) / 2)), 0.12, 1);
    const speed = base.speedAt(base.timeAt(previous.distance)) * fraction;
    corners.push({distance: previous.distance, speed});
  }
  if (!corners.length) return base;

  const subdivisions = clamp(Math.ceil(base.duration * 100), 40, 500);
  const distances = Array.from({length: subdivisions + 1}, (_, i) => (i / subdivisions) * length);
  distances.push(...corners.map(corner => corner.distance));
  distances.sort((a, b) => a - b);
  const samples = distances.filter((distance, i) => i === 0 || distance - distances[i - 1] > EPSILON)
    .map(distance => {
      const baseTime = base.timeAt(distance);
      const baseSpeed = base.speedAt(baseTime);
      return {distance, speed: baseSpeed, baseSpeed, baseTime, time: 0};
    });
  Object.assign(samples.at(-1), {distance: length, speed: 0, baseSpeed: 0, baseTime: base.duration});

  for (const corner of corners) {
    const cornerSpeedSquared = corner.speed ** 2;
    const peakDifference = base.peakSpeed ** 2 - cornerSpeedSquared;
    for (const sample of samples) {
      const distance = sample.distance - corner.distance;
      const limit = distance < 0 ? settings.deceleration : settings.acceleration;
      const margin = 1.5 * peakDifference / (2 * limit);
      const fraction = margin > 0 ? clamp(Math.abs(distance) / margin, 0, 1) : 1;
      const cap = Math.sqrt(cornerSpeedSquared + peakDifference * smoothstep(fraction));
      sample.speed = Math.min(sample.speed, cap);
    }
  }

  // Keep every pair of samples reachable within the configured acceleration and braking rates.
  for (let index = 1; index < samples.length; index += 1) {
    const from = samples[index - 1];
    const to = samples[index];
    to.speed = Math.min(to.speed, Math.sqrt(from.speed ** 2 + 2 * settings.acceleration * (to.distance - from.distance)));
  }
  for (let index = samples.length - 2; index >= 0; index -= 1) {
    const from = samples[index];
    const to = samples[index + 1];
    from.speed = Math.min(from.speed, Math.sqrt(to.speed ** 2 + 2 * settings.deceleration * (to.distance - from.distance)));
  }
  for (let index = 1; index < samples.length; index += 1) {
    const from = samples[index - 1];
    const to = samples[index];
    // Retain the analytic profile wherever corner constraints did not change either endpoint.
    to.useBase = from.speed === from.baseSpeed && to.speed === to.baseSpeed;
    const elapsed = to.useBase ? to.baseTime - from.baseTime : 2 * (to.distance - from.distance) / (from.speed + to.speed);
    to.time = from.time + elapsed;
  }

  const duration = samples.at(-1).time;
  if (!Number.isFinite(duration)) return base;

  function speedAt(seconds) {
    if (seconds <= 0 || seconds >= duration) return 0;
    const [from, to] = findInterval(samples, seconds, "time");
    if (to.useBase) return base.speedAt(from.baseTime + seconds - from.time);
    return from.speed + (to.speed - from.speed) * (seconds - from.time) / (to.time - from.time);
  }

  function distanceAt(seconds) {
    if (seconds <= 0) return 0;
    if (seconds >= duration) return length;
    const [from, to] = findInterval(samples, seconds, "time");
    const elapsed = seconds - from.time;
    if (to.useBase) return base.distanceAt(from.baseTime + elapsed);
    const speed = from.speed + (to.speed - from.speed) * elapsed / (to.time - from.time);
    return from.distance + elapsed * (from.speed + speed) / 2;
  }

  function timeAt(distance) {
    if (distance <= 0) return 0;
    if (distance >= length) return duration;
    const [from, to] = findInterval(samples, distance, "distance");
    if (to.useBase) return from.time + base.timeAt(distance) - from.baseTime;
    const travel = distance - from.distance;
    if (travel <= EPSILON) return from.time;
    const acceleration = (to.speed ** 2 - from.speed ** 2) / (2 * (to.distance - from.distance));
    const speed = Math.sqrt(Math.max(0, from.speed ** 2 + 2 * acceleration * travel));
    return from.time + 2 * travel / (from.speed + speed);
  }

  const peakSpeed = Math.max(...samples.map(sample => sample.speed));
  return {length, duration, peakSpeed, speedAt, distanceAt, timeAt};
}
