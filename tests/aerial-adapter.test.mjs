import assert from "node:assert/strict";
import test from "node:test";
import {installAerialAdapter, verifyMidi} from "../scripts/aerial-adapter.mjs";

class D20Roll {
  options = {target: 15};
  isSuccess = true;
  isCritical = false;
  isFumble = false;
  total = 18;
}

function table(t, midi = false) {
  const events = new Map();
  const results = [];
  const gm = {id: "gm", isGM: true};
  const player = {id: "player", isGM: false, active: true};
  const scene = {id: "battle", grid: {units: "ft"}};
  const token = id => ({
    id, visible: true,
    document: {id, uuid: `Scene.battle.Token.${id}`, parent: scene, hidden: false},
    actor: {id, uuid: `Actor.${id}`, statuses: new Set(), testUserPermission: (user, role) =>
      user === player && role === "OWNER"}
  });
  const [a, b, c] = ["a", "b", "c"].map(token);
  const placeables = [a, b, c];
  const activity = {type: "attack", actionType: "mwak", actor: a.actor, attack: {type: {value: "melee"}},
    item: {type: "weapon", system: {range: {reach: 10, value: 80, units: "ft"}}}};
  const roll = new D20Roll();
  const flags = {messageType: "roll", roll: {type: "attack"}, targets: [{uuid: b.actor.uuid, ac: 15}]};
  const card = {
    id: "msg", uuid: "ChatMessage.msg", author: player,
    speaker: {actor: "a", token: "a", scene: scene.id}, isContentVisible: true, whisper: [], blind: false,
    rolls: [roll], flags: {dnd5e: flags}, getAssociatedActivity: () => activity
  };
  const workflow = {
    token: a, targets: new Set([b, c]), activity, attackRoll: roll, attackRollCount: 1,
    hitTargets: new Set([b]), hitTargetsEC: new Set(), whisperAttackCard: false,
    hitDisplayData: {[b.document.uuid]: {isHit: true, hitClass: "success"},
      [c.document.uuid]: {isHit: false, hitClass: "failure"}},
    itemCardId: card.id, itemCardUuid: card.uuid
  };
  const settings = {attackRollVisibility: "hideAC", rollMode: "publicroll", source: "auto",
    autoCheckHit: "all", gmAttackDisplay: "full"};
  const module = {active: midi, api: {configSettings: () => settings}};
  const game = {system: {id: "dnd5e"}, time: {serverTime: 100000}, modules: new Map([["midi-qol", module]]),
    dnd5e: {utils: {convertLength: (value, from, to) => {
      if (from === "ft" && to === "m") return value * 0.3;
      throw new Error("Custom units");
    }}},
    users: {activeGM: gm}, user: midi ? player : gm, messages: new Map([[card.id, card]]),
    settings: {get: (_namespace, key) => settings[key]}};
  const globals = {
    game, CONFIG: {Dice: {D20Roll}},
    canvas: {ready: true, scene, tokens: {placeables, get: id => placeables.find(token => token.id === id)}},
    Hooks: {
      on(name, fn) {events.set(name, fn); return fn;},
      off(name, fn) {if (events.get(name) === fn) events.delete(name);}
    }
  };
  const previousGlobals = Object.keys(globals).map(key => [key, globalThis[key]]);
  Object.assign(globalThis, globals);
  const adapter = installAerialAdapter({getSource: () => settings.source, onResult: result => results.push(result)});
  t.after(() => {
    adapter.destroy();
    for (const [key, previous] of previousGlobals) {
      if (previous === undefined) delete globalThis[key];
      else globalThis[key] = previous;
    }
  });
  return {a, b, c, card, flags, activity, workflow, roll, settings, game, gm, player, scene, adapter, events,
    results, placeables, midi: () => events.get("midi-qol.RollComplete")(workflow),
    system: (userId = card.author.id) => events.get("createChatMessage")(card, {}, userId)};
}

test("one public native attack, one designated GM, one token-scoped cue with no AC or roll payload", async t => {
  const f = table(t);
  assert.equal(f.adapter.source(), "system");
  f.game.user = f.player;
  await f.system();
  f.game.user = {id: "otherGM", isGM: true};
  await f.system();
  f.game.user = f.gm;
  await f.system("wrongAuthor");
  await f.midi();
  assert.deepEqual(f.results, []);
  await f.system();
  await f.system();
  assert.deepEqual(f.results, [{source: "system", id: "system:msg:1:b", messageId: "msg",
    attackIndex: 1, authorId: "player", a: "a", b: "b", rev: 0, reach: 10, kind: "hit"}]);
});

for (const [kind, changes] of [["crit", {isSuccess: false, isCritical: true}],
  ["miss", {isFumble: true}], ["miss", {isSuccess: false}]]) {
  test(`native ${kind} from evaluated D20 fields ${JSON.stringify(changes)}`, async t => {
    const f = table(t);
    Object.assign(f.roll, changes);
    f.scene.grid.units = "m";
    await f.system();
    assert.equal(f.results[0].kind, kind);
    assert.equal(f.results[0].reach, 3);
  });
}

test("no guessed native results for ambiguous actor, modified target, unopposed or unrelated roll", async t => {
  const f = table(t);
  f.placeables.push({...f.b, id: "clone"});
  await f.system();
  f.placeables.pop();
  f.flags.targets.push({uuid: "Actor.c", ac: 15});
  await f.system();
  f.flags.targets.pop();
  f.roll.options.target = 16;
  await f.system();
  f.flags.targets[0].ac = f.roll.options.target = null;
  await f.system();
  f.flags.targets[0].ac = f.roll.options.target = 15;
  f.flags.roll.type = "damage";
  await f.system();
  f.flags.roll.type = "attack";
  f.card.rolls = [{...f.roll}];
  await f.system();
  assert.deepEqual(f.results, []);
});

test("Midi only at RollComplete, per target and per attack, including final GM override", async t => {
  const f = table(t, true);
  assert.equal(f.adapter.source(), "midi");
  f.game.user = f.gm;
  await f.system();
  assert.deepEqual(f.results, []);
  f.game.user = f.player;
  f.workflow.isCritical = true;
  await f.midi();
  await f.midi();
  f.workflow.attackRollCount++;
  f.workflow.isCritical = false;
  f.workflow.hitTargets = new Set([f.c]);
  await f.midi();
  assert.deepEqual(f.results.map(({id, kind}) => [id, kind]), [
    ["midi:msg:1:b", "crit"], ["midi:msg:1:c", "miss"],
    ["midi:msg:2:b", "miss"], ["midi:msg:2:c", "hit"]
  ]);
});

test("Midi skips aborts, unchecked targets, challenge armor and hidden GM criticals", async t => {
  const f = table(t, true);
  f.workflow.aborted = true;
  await f.midi();
  f.workflow.aborted = false;
  f.workflow.whisperAttackCard = true;
  await f.midi();
  f.workflow.whisperAttackCard = false;
  f.workflow.chatCard = {flags: {"midi-qol": {GMOnlyAttackRoll: true}}};
  await f.midi();
  f.workflow.chatCard = f.card;
  f.settings.autoCheckHit = "none";
  await f.midi();
  f.settings.autoCheckHit = "whisper";
  await f.midi();
  f.settings.autoCheckHit = "all";
  f.card.author = f.gm;
  await f.midi();
  f.game.user = f.gm;
  f.settings.gmAttackDisplay = "hidden";
  await f.midi();
  f.settings.gmAttackDisplay = "hitMiss";
  f.workflow.hitTargetsEC.add(f.b);
  f.workflow.hitDisplayData[f.c.document.uuid].hitClass = "";
  await f.midi();
  assert.deepEqual(f.results, []);
  f.workflow.hitTargetsEC.clear();
  f.workflow.isCritical = true;
  await f.midi();
  assert.deepEqual(f.results.map(r => r.kind), ["hit"]);
});

test("GM rebuilds a remote Midi cue from its public card and discards untrusted fields", async t => {
  const f = table(t, true);
  await f.midi();
  const [hit, miss] = f.results;
  assert.equal(verifyMidi(f.player, hit), null);
  f.game.user = f.gm;
  assert.equal(verifyMidi(f.player, hit), null);
  f.card._stats = {modifiedTime: 99000};
  f.roll.options["midi-qol"] = {rollType: "attack"};
  const flags = f.card.flags["midi-qol"] = {
    messageType: "attack", GMOnlyAttackRoll: false, isCritical: false,
    targets: [{uuid: f.b.document.uuid}, {uuid: f.c.document.uuid}],
    hitTargetUuids: [f.b.document.uuid], hitECTargetUuids: []
  };
  assert.deepEqual(verifyMidi(f.player, {...hit, reach: 999, body: "ignored"}), hit);
  assert.deepEqual(verifyMidi(f.player, miss), miss);
  f.card._stats.modifiedTime = Date.now();
  assert.deepEqual(verifyMidi(f.player, hit), hit, "uptime clock and Unix card stamp");
  f.game.time.serverTime = Date.now();
  assert.deepEqual(verifyMidi(f.player, hit), hit, "Unix clock and Unix card stamp");
  f.card._stats.modifiedTime = 99000;
  f.game.time.serverTime = 100000;
  for (const change of [{id: "other"}, {source: "system"}, {authorId: "gm"}, {rev: 2}, {messageId: "other"},
    {a: "c"}, {kind: "miss"}, {kind: "crit"}, {attackIndex: 2, id: "midi:msg:2:b"}]) {
    assert.equal(verifyMidi(f.player, {...hit, ...change}), null);
  }
  assert.equal(verifyMidi({...f.player, id: "other"}, hit), null);
  for (const [object, key, invalid] of [
    [f.a.actor, "testUserPermission", () => false], [f.card, "whisper", ["gm"]],
    [f.activity, "actionType", "rsak"], [f.roll.options, "attackMode", "thrown"],
    [f.b.document, "hidden", true], [flags, "targets", []], [flags, "hitECTargetUuids", [f.b.document.uuid]],
    [flags, "hitTargetUuids", []], [flags, "GMOnlyAttackRoll", true], [flags, "attackRollCount", 2],
    [f.card._stats, "modifiedTime", 65000], [f.settings, "autoCheckHit", "gmOnly"]
  ]) {
    const previous = object[key];
    object[key] = invalid;
    assert.equal(verifyMidi(f.player, hit), null, key);
    object[key] = previous;
  }
  flags.attackRollCount = 2;
  const second = {...hit, attackIndex: 2, id: "midi:msg:2:b"};
  assert.deepEqual(verifyMidi(f.player, second), second);
});

for (const midi of [false, true]) {
  test(`${midi ? "Midi" : "native"} filters private, stale, hidden, ranged, thrown and unauthorized attacks`, async t => {
    const f = table(t, midi);
    f.workflow.targets.delete(f.c);
    const run = midi ? f.midi : f.system;
    for (const [object, key, bad] of [
      [f.settings, "source", "manual"], [f.settings, "source", midi ? "system" : "midi"],
      [f.settings, "attackRollVisibility", "none"], [f.game.system, "id", "unknown"],
      [f.card, "blind", true], [f.card, "whisper", ["gm"]], [f.card, "isContentVisible", false],
      [f.card.speaker, "scene", "otherScene"], [f.card.speaker, "actor", "b"],
      [f.activity, "type", "save"], [f.activity, "actionType", "rwak"],
      [f.roll.options, "attackMode", "thrownOneHanded"], [f.roll.options, "rollMode", "selfroll"],
      [f.a.actor, "testUserPermission", () => false], [f.a.document, "hidden", true],
      [f.b, "visible", false], [f.b.document, "isSecret", true], [f.b, "detectionFilter", {}],
      [f.b.actor, "statuses", new Set(["invisible"])]
    ]) {
      const previous = object[key];
      object[key] = bad;
      await run();
      assert.equal(f.results.length, 0, key);
      object[key] = previous;
    }
    f.activity.actionType = "msak";
    await run();
    assert.equal(f.results.length, 1);
    f.adapter.destroy();
    assert.equal(f.events.size, 0);
    assert.equal(f.adapter.source(), "manual");
  });
}
