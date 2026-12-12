import {buildRouteProfile, DEFAULT_MOTION} from "./motion-profile.mjs";

export {buildMotionProfile, buildRouteProfile, DEFAULT_MOTION} from "./motion-profile.mjs";

const EPSILON = 1e-6;
const MOTION_WRAPPER = Symbol.for("flight-paths.motion-wrapper");
const settingKeys = Object.freeze({
  accelerationShare: "motionAccelerationShare",
  cruiseShare: "motionCruiseShare",
  decelerationShare: "motionDecelerationShare",
  cruiseSpeed: "motionCruiseSpeed",
  acceleration: "motionAcceleration",
  deceleration: "motionDeceleration"
});

export function registerMotionSettings(moduleId) {
  const language = String(game.i18n.lang).toLowerCase();
  const chinese = language.startsWith("zh") || language === "cn";
  const labels = chinese ? {
    accelerationShare: "飞行加速时间权重", cruiseShare: "飞行巡航时间权重", decelerationShare: "飞行减速时间权重",
    cruiseSpeed: "动画巡航速度上限（格/秒）", acceleration: "动画加速度上限（格/秒²）", deceleration: "动画减速度上限（格/秒²）"
  } : {
    accelerationShare: "Flight acceleration time weight", cruiseShare: "Flight cruise time weight",
    decelerationShare: "Flight braking time weight", cruiseSpeed: "Cruise speed cap (spaces/s)",
    acceleration: "Acceleration cap (spaces/s²)", deceleration: "Braking cap (spaces/s²)"
  };
  const shareHint = chinese ? "三阶段的权重按比例转换成 100% 的时间分配。"
    : "The three weights are normalized to a 100% time allocation.";

  game.settings.register(moduleId, "motionMode", {
    name: chinese ? "飞行动画主控参数" : "Flight timing mode",
    scope: "world", config: false, type: String, default: DEFAULT_MOTION.mode,
    choices: chinese ? {rhythm: "节奏优先", force: "力度优先", classic: "旧版平滑"}
      : {rhythm: "Timing", force: "Acceleration", classic: "Classic"}
  });
  game.settings.register(moduleId, "reduceMotion", {
    name: chinese ? "减少飞行动画" : "Reduce flight motion",
    scope: "client", config: false, type: Boolean, default: false
  });
  for (const [property, fallback, min, max, step, hint] of [
    ["accelerationShare", DEFAULT_MOTION.shares[0], 0, 100, 1, shareHint],
    ["cruiseShare", DEFAULT_MOTION.shares[1], 0, 100, 1, shareHint],
    ["decelerationShare", DEFAULT_MOTION.shares[2], 0, 100, 1, shareHint],
    ["cruiseSpeed", DEFAULT_MOTION.cruiseSpeed, 0.5, 24, 0.5],
    ["acceleration", DEFAULT_MOTION.acceleration, 1, 240, 1],
    ["deceleration", DEFAULT_MOTION.deceleration, 1, 240, 1]
  ]) {
    game.settings.register(moduleId, settingKeys[property], {
      name: labels[property], hint, scope: "world", config: false, type: Number,
      default: fallback, range: {min, max, step}
    });
  }
}

export function getMotionSettings(moduleId) {
  const value = property => game.settings.get(moduleId, settingKeys[property]);
  return {
    mode: game.settings.get(moduleId, "motionMode"),
    shares: [value("accelerationShare"), value("cruiseShare"), value("decelerationShare")],
    cruiseSpeed: value("cruiseSpeed"), acceleration: value("acceleration"), deceleration: value("deceleration")
  };
}

function gridPoint({x, y, elevation}, {size, distancePixels}) {
  return [x / size, y / size, elevation * distancePixels / size];
}

function buildRouteState(token, movement, settings) {
  const dimensions = token.scene?.dimensions ?? canvas.dimensions;
  if (!dimensions?.size || !dimensions.distancePixels) return null;

  const points = [gridPoint(movement.origin, dimensions)];
  const distances = [0];
  for (const waypoint of movement.passed.waypoints) {
    // Match Foundry's movement animation. It inserts its own additional region boundary points later.
    if (waypoint.intermediate && !waypoint.explicit) continue;
    const point = gridPoint(waypoint, dimensions);
    const previous = points.at(-1);
    const length = Math.hypot(...point.map((value, axis) => value - previous[axis]));
    if (!Number.isFinite(length)) return null;
    if (length <= EPSILON) continue;
    distances.push(distances.at(-1) + length);
    points.push(point);
  }
  if (points.length < 2) return null;

  const profile = buildRouteProfile(points, settings);
  const cues = [];
  if (profile.phaseTimes[1] > 0 && profile.cruiseStart > 0 && profile.cruiseStart < profile.brakeStart) {
    cues.push({time: profile.cruiseStart, phase: "cruise"});
  }
  for (let i = 1; i < points.length - 1; ++i) {
    const [x, y, z] = points[i];
    const [prevX, prevY, prevZ] = points[i - 1];
    const [nextX, nextY, nextZ] = points[i + 1];
    const time = profile.timeAt(distances[i]);
    if (z <= prevZ && nextZ > z) cues.push({time, phase: "climb"});
    const ax = x - prevX, ay = y - prevY, bx = nextX - x, by = nextY - y;
    const dot = ax * bx + ay * by;
    const cross = ax * by - ay * bx;
    if (Math.abs(Math.atan2(cross, dot)) < Math.PI / 8 || Math.hypot(ax, ay) < EPSILON
      || Math.hypot(bx, by) < EPSILON) continue;
    // Canvas Y grows downwards, so a positive planar cross product means a right bank.
    cues.push({time: Math.max(time * 0.5, time - 0.09), phase: cross < 0 ? "bankLeft" : "bankRight"});
  }
  if (profile.brakeStart < profile.duration) cues.push({time: profile.brakeStart, phase: "brake"});
  cues.sort((a, b) => a.time - b.time);
  return {movement, dimensions, points, distances, profile, cues, nextCue: 0, segment: 0, distance: 0};
}

function advanceRoute(state, target) {
  const point = gridPoint(target, state.dimensions);
  if (point.some(value => !Number.isFinite(value))) return null;
  const a = state.points[state.segment];
  const b = state.points[state.segment + 1];
  if (!b) return null;

  const before = state.distance;
  const isWaypoint = Math.hypot(...point.map((value, axis) => value - b[axis])) <= EPSILON;
  if (isWaypoint) {
    state.segment += 1;
    state.distance = state.distances[state.segment];
  } else {
    const delta = b.map((value, axis) => value - a[axis]);
    const length = state.distances[state.segment + 1] - state.distances[state.segment];
    const projection = point.reduce((sum, value, axis) => sum + (value - a[axis]) * delta[axis], 0) / length;
    // Region boundaries can be rounded to whole pixels by the scene. Project onto the original segment for timing.
    const projectedDistance = state.distances[state.segment] + Math.min(length, Math.max(0, projection));
    state.distance = Math.max(before, projectedDistance);
  }
  if (state.distance - before <= EPSILON) return null;

  const endsRoute = state.segment === state.points.length - 1;
  return {before, after: state.distance, endsRoute};
}

/** Add an opt-in timing curve while Foundry still executes its native validated movement and region events. */
export function installFlightAnimation({moduleId, action = "fly", onPhase = () => {},
  getGroundElevation = () => 0, isAirborne = () => false} = {}) {
  const prototype = CONFIG.Token.objectClass?.prototype ?? foundry.canvas.placeables.Token.prototype;
  const nativeAnimate = prototype.animate;
  if (typeof nativeAnimate !== "function" || nativeAnimate[MOTION_WRAPPER]) return false;

  const activeRoutes = new WeakMap();

  function emit(token, phase) {
    try {
      onPhase(token, phase);
      if (token.visible !== false && (game.user.isGM || (!token.document.hidden && !token.detectionFilter))) {
        Hooks.callAll("flightPathsMotion", token, phase);
      }
    } catch (error) {
      console.warn(`${moduleId} | Flight animation visual cue failed`, error);
    }
  }

  function animateFlightPath(target, options = {}) {
    const movement = this.document?.movement;
    const marker = movement?.updateOptions?.animation;
    if (marker?.flightPaths !== true || options.action !== action || !options.chain
      || options.name !== this.movementAnimationName || target.elevation === undefined || !movement.id) {
      return nativeAnimate.call(this, target, options);
    }

    if (game.settings.get(moduleId, "reduceMotion") || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) {
      // Keep native region boundaries, final coordinates and callbacks, with no visible tween.
      return nativeAnimate.call(this, target, {...options, duration: 1, easing: t => t});
    }
    let state = activeRoutes.get(this);
    if (state?.movement !== movement) {
      state = buildRouteState(this, movement, getMotionSettings(moduleId));
      activeRoutes.set(this, state);
    }
    if (!state) return nativeAnimate.call(this, target, options);

    const step = advanceRoute(state, target);
    if (!step) return nativeAnimate.call(this, target, options);

    const {profile} = state;
    const startTime = profile.timeAt(step.before);
    const stepTime = profile.timeAt(step.after) - startTime;
    if (stepTime <= 0) return nativeAnimate.call(this, target, options);

    const initialAirborne = marker.flightPathsAirborne ?? (isAirborne(this)
      || movement.origin.elevation > getGroundElevation(this));
    const priorOnTick = options.ontick;
    const token = this;
    let entering = step.before === 0;
    let currentTime = startTime;

    function playCues() {
      if (token.document?.movement?.id !== movement.id || token.destroyed) return;
      if (entering) {
        entering = false;
        emit(token, !movement.chain?.length && !initialAirborne ? "takeoff" : "depart");
      }
      while (state.nextCue < state.cues.length && state.cues[state.nextCue].time <= currentTime) {
        emit(token, state.cues[state.nextCue++].phase);
      }
    }

    const animation = nativeAnimate.call(this, target, {
      ...options,
      duration: stepTime * 1000,
      // Reuse this whole-route curve for every native segment, including extra region boundaries.
      easing(progress) {
        currentTime = startTime + progress * stepTime;
        if (progress <= 0) return 0;
        if (progress >= 1) return 1;
        const distance = profile.distanceAt(currentTime);
        return Math.min(1, Math.max(0, (distance - step.before) / (step.after - step.before)));
      },
      ontick(...args) {
        playCues();
        return priorOnTick?.apply(this, args);
      }
    });

    if (step.endsRoute && !movement.pending.waypoints.length) {
      Promise.resolve(animation).then(completed => {
        if (completed === false || this.destroyed || this.document?.movement?.id !== movement.id) return;
        currentTime = profile.duration;
        playCues();
        emit(this, marker.flightPathsLand ? "land" : "hover");
      }).catch(error => console.warn(`${moduleId} | Flight animation did not finish`, error));
    }
    return animation;
  }

  Object.defineProperty(animateFlightPath, MOTION_WRAPPER, {value: true});
  prototype.animate = animateFlightPath;
  return true;
}
