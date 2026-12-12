import test from "node:test";
import assert from "node:assert/strict";
import {buildMotionProfile, buildRouteProfile, getMotionSettings, installFlightAnimation, registerMotionSettings}
  from "../scripts/motion.mjs";

const rhythm = {mode: "rhythm", shares: [20, 60, 20], cruiseSpeed: 5};
const force = {mode: "force", cruiseSpeed: 4, acceleration: 8, deceleration: 8};
const near = (x, y, epsilon = 1e-7) => assert.ok(Math.abs(x - y) < epsilon, `${x} != ${y}`);

test("8 spaces in two seconds, including 0.4s acceleration and braking", () => {
  const p = buildMotionProfile({...rhythm, length: 8, acceleration: 1, deceleration: 1});
  near(p.duration, 2);
  near(p.acceleration, 12.5);
  near(p.deceleration, 12.5);
  [0.4, 1.2, 0.4].forEach((s, index) => near(p.phaseTimes[index], s));
  near(p.speedAt(0.2), 2.5);
  near(p.distanceAt(0.4), 1);
  near(p.distanceAt(1.6), 7);
});

test("short force-mode flight is triangular and cannot change the next flight's cap", () => {
  const p = buildMotionProfile({...force, length: 1});
  near(p.duration, Math.SQRT1_2);
  near(p.peakSpeed, Math.sqrt(8));
  near(p.phaseTimes[1], 0);
  near(buildMotionProfile({...force, length: 8}).peakSpeed, 4);
  const asymmetric = buildMotionProfile({...force, length: 8, deceleration: 4});
  [0.5, 1.25, 1].forEach((s, index) => near(asymmetric.phaseTimes[index], s));
});

test("zero-duration phases, empty plans and repeated points stay valid", () => {
  near(buildRouteProfile([[0,0,0],[0,0,0]], rhythm).duration, 0);
  const coast = buildMotionProfile({...rhythm, shares: [0,100,0], length: 10});
  near(coast.duration, 2);
  near(coast.speedAt(0.1), 5);
  near(coast.timeAt(8), 1.6);
  assert.ok(buildMotionProfile({...rhythm, shares: [0,0,0], length: 3}).duration > 0);
});

test("10 collinear pass-through markers add no stops or time at 30, 60 or 120 FPS", () => {
  const line = Array.from({length: 12}, (_, i) => [3*i/11, 0, 4*i/11]);
  for (const options of [rhythm, force, {...rhythm, mode: "classic"}]) {
    const direct = buildRouteProfile([line[0],line.at(-1)], options);
    const split = buildRouteProfile(line, options);
    near(split.duration, direct.duration);
    near(split.length, 5);
    for (const fps of [30,60,120]) {
      for (let i = 0; i < direct.duration * fps; ++i) {
        near(direct.distanceAt(i/fps), split.distanceAt(i/fps));
        near(direct.speedAt(i/fps), split.speedAt(i/fps));
      }
    }
  }
});

test("corner speed is continuous, a 180 degree reversal has no dwell", () => {
  const turn = buildRouteProfile([[0,0,0],[4,0,0],[4,4,0]], rhythm);
  near(turn.speedAt(turn.timeAt(4)), 5 * Math.SQRT1_2);
  const reverse = buildRouteProfile([[0,0,0],[4,0,0],[0,0,0]], rhythm);
  const t = reverse.timeAt(4);
  near(reverse.speedAt(t), 0);
  assert.ok(reverse.distanceAt(t-0.001) < 4 && reverse.distanceAt(t+0.001) > 4);
});

test("distance/time stay reciprocal through tight bends and vertical reversals", () => {
  const points = [[0,0,0],[0,0,0.001],[0,0,0],[4,0,0],[4,3,0],[4,3,0],[4,3,9],[4,3,1]];
  for (const mode of ["rhythm", "force", "classic"]) {
    const p = buildRouteProfile(points, {...force, mode});
    near(p.phaseTimes.reduce((s, n) => s+n, 0), p.duration);
    let previous = 0;
    for (let i = 0; i <= 1000; i++) {
      const t = p.duration * i / 1000;
      const distance = p.distanceAt(t);
      assert.ok(distance >= previous);
      near(p.timeAt(distance), t);
      assert.ok(p.speedAt(t) <= force.cruiseSpeed + 1e-7);
      previous = distance;
    }
  }
});

test("native animation keeps its callbacks, phase boundaries, and local reduction choice", async () => {
  const settings = new Map(), phases = [], durations = [];
  globalThis.game = {i18n: {lang: "cn"}, user: {isGM: true}, settings: {
    register: (_, key, spec) => settings.set(key, spec.default), get: (_, key) => settings.get(key)
  }};
  globalThis.Hooks = {callAll() {}};
  const id = "flight-paths";
  registerMotionSettings(id);
  assert.equal(getMotionSettings(id).mode, "rhythm");
  const pos = (x, y) => ({x, y, elevation: 0});
  const waypoints = [pos(400,0),pos(400,400)];
  const marker = {flightPaths: true, flightPathsAirborne: false};
  class Token {
    scene = {dimensions: {size: 100, distancePixels: 20}};
    movementAnimationName = "token-test";
    document = {movement: {id: "1", updateOptions: {animation: marker}, origin: pos(0,0),
      passed: {waypoints}, pending: {waypoints: []}, chain: []}};
    animate(target, opts) {
      durations.push(opts.duration);
      let last = 0;
      for (let i = 0; i <= 20; ++i) {
        const f = opts.easing(i/20);
        assert.ok(f >= last && f <= 1);
        opts.ontick();
        last = f;
      }
      near(last, 1);
      return Promise.resolve(true);
    }
  }
  globalThis.CONFIG = {Token: {objectClass: Token}};
  try {
    const install = () => installFlightAnimation({moduleId: id, onPhase: (_, phase) => phases.push(phase)});
    assert.equal(install(), true);
    assert.equal(install(), false);
    const token = new Token();
    let ticks = 0;
    const opts = {name: token.movementAnimationName, action: "fly", chain: true, ontick: () => ticks++};
    // Native region subdivision inside the first segment.
    for (const p of [pos(170,0), ...waypoints]) await token.animate(p, opts);
    assert.equal(ticks, 63);
    assert.deepEqual(phases, ["takeoff","cruise","bankRight","brake","hover"]);
    near(durations.reduce((s, n) => s + n, 0),
      1000 * buildRouteProfile([[0,0,0],[4,0,0],[4,4,0]],getMotionSettings(id)).duration);
    phases.length = 0;
    const other = new Token();
    marker.flightPathsAirborne = marker.flightPathsLand = true;
    for (const p of waypoints) await other.animate(p, opts);
    assert.equal(phases[0], "depart");
    assert.equal(phases.at(-1), "land");
    phases.length = 0;
    settings.set("reduceMotion", true);
    await new Token().animate(waypoints[0], opts);
    assert.equal(durations.at(-1), 1);
    assert.equal(phases.length, 0);
  } finally {
    delete globalThis.CONFIG;
    delete globalThis.game;
    delete globalThis.Hooks;
  }
});
