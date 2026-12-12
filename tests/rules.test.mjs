import {test} from "node:test";
import assert from "node:assert/strict";
import {priceFlights} from "../scripts/flight-cost.mjs";
import {
  preview, commit, installFlightRules, getFlightGrant, setFlightGrant, setLandingSurfaces,
  getLandingSurfaces, getSceneSurfaces, setTurnBonus, canConfigureWings, modeSpeed
} from "../scripts/flight.mjs";

const at = (x, elevation = 0, extra = {}) => ({x, y: 0, elevation, action: "fly", ...extra});
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, actual + " != " + expected);

// Mimic an equal-cost square grid. Preserve any cost already stored by Foundry.
function native(path) {
  const waypoints = [{cost: 0}];
  let cost = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const distance = Math.max(Math.abs(a.x - b.x) / 20, Math.abs(a.elevation - b.elevation));
    const fee = b.cost ?? distance * (b.factor ?? 1);
    cost += fee;
    waypoints.push({cost, backward: {cost: fee, distance}});
  }
  return {cost, waypoints};
}

function flags() {
  const values = new Map();
  return {
    getFlag: (_, key) => values.get(key),
    setFlag: (_, key, value) => values.set(key, value),
    unsetFlag: (_, key) => values.delete(key)
  };
}

function setup() {
  const hooks = {};
  const settings = {groundElevation: 0, distanceMode: "euclidean", allowOwnerWings: false};
  const scene = {...flags(), grid: {size: 100, distance: 5, units: "ft"}};
  const combat = {id: "c", round: 1, turn: 0, combatant: {id: "1"}, started: true};
  const doc = {
    ...flags(), parent: scene, _source: at(0), uuid: "t", isOwner: true,
    canUserModify: () => true, getSnappedPosition: p => p, getCompleteMovementPath: p => p,
    actor: {system: {attributes: {movement: {fly: 40, walk: 30, units: "ft"}}}},
    movementHistory: [{...at(0), cost: 10, action: "walk"}],
    move: async () => { throw new Error("Rejected plans must not move"); }
  };
  doc.combatant = {id: "1", parent: combat, token: doc};
  class Token {
    document = doc;
    createTerrainMovementPath(path) { return path; }
    constrainMovementPath(path) { return [path, false]; }
    measureMovementPath(path) { return native(path); }
  }
  const token = doc.object = new Token();
  globalThis.Hooks = {on: (key, fn) => hooks[key] = fn, once: (key, fn) => hooks[key] = fn};
  globalThis.ui = {notifications: {warn() {}}};
  globalThis.game = {
    user: {isGM: false}, time: {worldTime: 0}, settings: {get: (_, k) => settings[k], register() {}},
    i18n: {lang: "cn", localize: s => s}
  };
  globalThis.CONFIG = {Token: {objectClass: Token, movement: {actions: {fly: {}, walk: {}, displace: {teleport: true}}}}};
  globalThis.canvas = {scene};
  installFlightRules();
  hooks.setup();
  return {doc, token, settings, combat, hooks};
}

test("direct flight preserves measured history and ignores the staircase of snapped samples", () => {
  const path = [at(-100), at(0, 0, {cost: 7}), at(100, 5, {intermediate: true}),
    at(200, 10, {intermediate: true}), at(300, 10, {intermediate: true}), at(400, 15)];
  const result = priceFlights(path, native(path), 20);
  assert.equal(result.waypoints[1].backward.cost, 7);
  close(result.cost, 32);
  close(result.waypoints.at(-1).cost, result.cost);
  const straight = Array.from({length: 11}, (_, i) => at(40 * i, 1.5 * i));
  close(priceFlights(straight, native(straight), 20).cost, 25);
});

test("terrain multipliers, infinite costs, and walking remain effective", () => {
  const path = [at(0), at(200), at(300, 0, {factor: 2}), at(400, 0, {action: "walk"})];
  close(priceFlights(path, native(path), 20).cost, 25);
  const raw = native(path);
  raw.waypoints[2].backward.cost = Infinity;
  assert.equal(priceFlights(path, raw, 20).cost, Infinity);
});

test("a sub-grid ascent is charged even when the native grid reports zero", () => {
  const path = [at(0), at(0, 0.5)];
  const raw = native(path);
  raw.waypoints[1].backward = {cost: 0, distance: 0};
  close(priceFlights(path, raw, 20).cost, 0.5);
});

test("flight plans share walking expenses, retain over-budget routes, and support native mode", () => {
  const {token, settings} = setup();
  const direct = preview(token, [at(400, 15)]);
  close(direct.cost, 25);
  close(direct.distance, 25);
  close(direct.remaining, 5);
  const dogleg = preview(token, [at(0, 15), at(400, 15)]);
  close(dogleg.cost, 35);
  close(dogleg.remaining, -5);
  assert.ok(dogleg.blocked && dogleg.budgetExceeded && dogleg.waypoints.length === 2);
  settings.distanceMode = "native";
  close(preview(token, [at(400, 15)]).cost, 20);
});

test("private out-of-turn plans forecast a fresh allowance and cannot execute", async () => {
  const {token, combat} = setup();
  combat.combatant.id = "2";
  const route = [at(0, 15), at(400, 15)];
  const plan = preview(token, route);
  assert.ok(plan.forecast && plan.blocked && !plan.budgetExceeded);
  close(plan.remaining, 5);
  assert.equal((await commit(token, route)).ok, false);
});

test("GM-managed levels validate height, names and permissions", async () => {
  const {token} = setup();
  const bridge = [{name: "桥面", elevation: 15}];
  await assert.rejects(setLandingSurfaces(bridge));
  game.user.isGM = true;
  await assert.rejects(setLandingSurfaces([...bridge, ...bridge]));
  await setLandingSurfaces(bridge);
  assert.deepEqual(getSceneSurfaces(), bridge);
  assert.deepEqual(getLandingSurfaces(token, at(0)).map(s => s.elevation), [0, 15]);
  game.user.isGM = false;
  assert.equal(preview(token, [at(400, 15)], {land: true}).blocked, false);
  assert.equal(preview(token, [at(400, 10)], {land: true}).blocked, true);
});

test("grants use scene units, cannot stack with native speed and expire on time or round", async () => {
  const {doc, token, combat, settings} = setup();
  await assert.rejects(setFlightGrant(token, 55));
  assert.equal(canConfigureWings(token), false);
  settings.allowOwnerWings = true;
  assert.equal(canConfigureWings(token), true);
  game.user.isGM = true;
  await setFlightGrant(token, 55, {rounds: 1, minutes: 2});
  close(modeSpeed(doc, "fly"), 55);
  game.time.worldTime = 120;
  assert.equal(getFlightGrant(token), null);
  await setFlightGrant(token, 55, {rounds: 1});
  combat.round++;
  close(modeSpeed(doc, "fly"), 40);
  await setFlightGrant(token, 50);
  await setFlightGrant(token, null);
  assert.equal(getFlightGrant(token), null);
  await setTurnBonus(token, 5);
  close(preview(token, [at(0, 15), at(400, 15)]).remaining, 0);
});

test("preMove validates both history shapes, including normal walking after flight", () => {
  const {doc, hooks} = setup();
  const gate = hooks.preMoveToken;
  const movement = {passed: {waypoints: [at(300, 0, {action: "walk", cost: 15})]}, pending: {waypoints: []}};
  for (const format of [a => a, a => ({waypoints: a})]) {
    movement.history = {recorded: format([at(0, 0, {cost: 20})]), unrecorded: format([])};
    assert.equal(gate(doc, movement, {}), false);
    movement.passed.waypoints[0].cost = 10;
    assert.equal(gate(doc, movement, {}), undefined);
    movement.passed.waypoints[0].cost = 15;
  }
});
