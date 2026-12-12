import assert from "node:assert/strict";
import test from "node:test";
import {drawImpact, impactAt, samplePair} from "../scripts/aerial-choreography.mjs";

const pair = Object.freeze({a: "red", b: "silver", since: 0, seed: 43, oneWay: null});
const looks = Object.freeze({
  a: Object.freeze({style: "demon", preset: "heavy", size: 3}),
  b: Object.freeze({style: "bird", preset: "light", size: 1})
});
const cue = (kind, duration = 720) => ({a: pair.a, b: pair.b, at: 100, duration, kind});
const neutral = {x: 0, y: 0, tilt: 0, scale: 1, spread: 1, flap: 0};
const duration = {feint: 1600, rise: 2400, flank: 2800, press: 2100};
const kinds = ["miss", "hit", "crit", "absorb", "clash", "flyby", "dive", "grapple", "intercept", "stagger", "fall", "recover"];
const styles = ["angel", "demon", "fey", "dragonfly", "bird", "flame", "airflow", "image", "none"];

function bounded(p) {
  assert.ok(Math.hypot(p.x, p.y) <= 1.00000001);
  assert.ok(Math.abs(p.tilt) <= Math.PI / 18);
  assert.ok(p.scale >= .98 && p.scale <= 1.02);
  assert.ok(Math.abs(p.flap) <= .44 && p.spread >= .58 && p.spread <= 1.24);
}

function timeline(prefs, relation = pair, end = 125000) {
  const rows = [];
  for (let t = 0; t < end; t += 10) {
    const p = samplePair(relation, null, t, prefs, looks);
    assert.equal(p.fx, null);
    bounded(p.a);
    bounded(p.b);
    if (p.phase === "idle") continue;
    if (rows.at(-1)?.end > t) continue;
    const {phase} = p;
    const first = samplePair(relation, null, t + 50, prefs, looks);
    const leader = first.a.flap || first.a.tilt ? "a" : "b";
    const other = leader === "a" ? "b" : "a";
    assert.notDeepEqual(first[leader], neutral);
    assert.deepEqual(first[other], neutral);
    assert.notDeepEqual(samplePair(relation, null, t + (prefs.maxLag ?? 280) + 20, prefs, looks)[other], neutral);
    rows.push({t, phase, leader, end: t + duration[phase]});
    assert.equal(samplePair(relation, null, rows.at(-1).end, prefs, looks).phase, "idle");
  }
  return rows;
}

test("shared timeline contains four phrases, valid lags, rest intervals and alternating initiative", () => {
  for (const prefs of [{}, {minGap: 2000, maxGap: 2000, cooldown: 45000, minLag: 80, maxLag: 80}]) {
    const rows = timeline(prefs);
    assert.deepEqual(new Set(rows.map(r => r.phase)), new Set(Object.keys(duration)));
    assert.ok(rows[0].t >= 1500 && rows[0].t <= 3000);
    let lastPress = -Infinity;
    rows.forEach(({t, phase, leader}, i) => {
      if (phase === "press") {
        assert.ok(t - lastPress >= (prefs.cooldown ?? 20000) - 10);
        lastPress = t;
      }
      if (!i) return;
      assert.notEqual(phase, rows[i - 1].phase);
      assert.ok(t - rows[i - 1].end >= (prefs.minGap ?? 3000) - 10);
      assert.ok(t - rows[i - 1].end <= (prefs.maxGap ?? 7000) + 10);
      if (i > 1 && rows[i - 1].leader === leader) assert.notEqual(rows[i - 2].leader, leader);
    });
  }
});

test("one-way reach suppresses the defender's counter pressure and preserves its reaction delay", () => {
  for (const leader of ["a", "b"]) {
    const relation = {...pair, oneWay: pair[leader]};
    const prefs = {minLag: 450, maxLag: 450};
    const rows = timeline(prefs, relation, 40000);
    assert.ok(rows.every(r => r.leader === leader));
    const other = leader === "a" ? "b" : "a";
    const press = rows.find(r => r.phase === "press");
    assert.deepEqual(samplePair(relation, null, press.t + 430, prefs)[other], neutral);
    for (let t = press.t; t < press.end; t += 10) {
      const p = samplePair(relation, null, t, prefs)[other];
      assert.ok((leader === "a" ? p.x : -p.x) >= 0);
    }
  }
});

test("time sampling is independent of turn, frame count, pause, late join and art settings", () => {
  for (const now of [3010, 8800, 26000, 8640025600, 1795146093000]) {
    const prior = samplePair(pair, null, now, {}, looks);
    samplePair(pair, cue("crit"), 450, {}, looks);
    const same = samplePair({...pair, last: now, rev: 19, primary: true}, null, now, {impact: false}, looks);
    assert.deepEqual(same, prior);
    assert.deepEqual(samplePair({...pair, since: 5000}, null, now + 5000, {}, looks), prior);
  }
});

test("different presets and wing materials keep shared timing but change weight and wing response", () => {
  const c = cue("crit");
  const paint = (preset, style = "bird") => samplePair(pair, c, 507, {}, {b: {preset, style}}).b;
  assert.notDeepEqual(paint("light"), paint("heavy"));
  assert.ok(Math.abs(paint("float").flap) < Math.abs(paint("natural").flap));
  assert.equal(new Set(styles.slice(0, 7).map(style => paint("natural", style).flap)).size, 7);
  const frame = samplePair(pair, c, 507, {}, {b: {style: "angel", beat: 0}});
  assert.equal(Math.abs(frame.b.flap), 0);
});

test("all results are finite, anchored and transient at combo, normal and cinematic tempos", () => {
  for (const kind of kinds) for (const length of [280, 780, 2200]) {
    const c = Object.freeze(cue(kind, length));
    const untouched = {a: neutral, b: neutral, phase: "idle", fx: null};
    assert.deepEqual(samplePair(pair, c, c.at - 1), untouched);
    assert.deepEqual(samplePair(pair, c, c.at + length), untouched);
    for (let i = 0; i < length; i += 7) {
      const p = samplePair(pair, c, c.at + i, {}, looks);
      assert.equal(p.phase, kind);
      bounded(p.a);
      bounded(p.b);
      if (!["hit", "crit"].includes(kind) || c.at + i < impactAt(c)) assert.equal(p.fx, null);
    }
    const middle = samplePair(pair, c, c.at + length / 2);
    assert.notDeepEqual(middle.a, neutral);
    assert.notDeepEqual(middle.b, neutral);
  }
});

test("confirmed hit freezes both poses but not the local pressure wave", () => {
  for (const kind of ["hit", "crit"]) {
    const c = cue(kind, 2200);
    const at = impactAt(c);
    assert.equal(at, c.at + 1000);
    const a = samplePair(pair, c, at);
    const b = samplePair(pair, c, at + 45);
    assert.deepEqual(a.a, b.a);
    assert.deepEqual(a.b, b.b);
    assert.notDeepEqual(a.fx, b.fx);
    assert.notDeepEqual(samplePair(pair, c, at + 89).b, b.b);
    assert.equal(samplePair(pair, c, at + 30, {impact: false}).fx, null);
  }
  assert.equal(impactAt(cue("miss")), Infinity);
  assert.ok(samplePair(pair, cue("crit"), 517).b.x > samplePair(pair, cue("hit"), 517).b.x);
});

test("cue orientation follows the attacker even with a reversed relation", () => {
  for (const kind of kinds) {
    const normal = samplePair(pair, cue(kind), 458, {}, looks);
    const reversed = samplePair({...pair, a: pair.b, b: pair.a}, cue(kind), 458, {}, {a: looks.b, b: looks.a});
    for (const [a, b] of [[normal.a, reversed.b], [normal.b, reversed.a]]) {
      assert.ok(a.x === -b.x && a.y === -b.y);
      assert.equal(a.tilt, b.tilt);
      assert.equal(a.scale, b.scale);
      assert.equal(a.flap, b.flap);
    }
  }
});

test("impact is reproducible and bounded using only PIXI line commands, including overlapping anchors", () => {
  const layout = {ax: 40, ay: 80, bx: 200, by: 215, radius: 65, alpha: .42};
  function record(fx, options = layout) {
    const calls = [];
    const point = (x, y) => {
      assert.ok(Math.hypot(x - 120, y - 147.5) < layout.radius * 1.25);
      calls.push([x,y]);
    };
    drawImpact({lineStyle(w, color, alpha) {
      assert.ok(w > 0 && Number.isInteger(color) && alpha <= layout.alpha && alpha >= 0);
      calls.push([w, color, alpha]);
    }, moveTo: point, lineTo: point}, fx, options);
    return calls;
  }
  for (const style of styles) {
    const p = samplePair(pair, cue("crit"), 390, {}, {a: {style}, b: {style}});
    const commands = record(p.fx);
    assert.ok(commands.length > 20 && commands.length < 180);
    assert.deepEqual(commands, record(p.fx));
    assert.deepEqual(record(p.fx, {...layout, ax: 200, ay: 215}), []);
    assert.deepEqual(record(p.fx, {...layout, alpha: 0}), []);
  }
  assert.deepEqual(record(null), []);
});

test("unequal combatants meet at their shared rim, in either attack direction", () => {
  const layout = {ax: 15, ay: 40, bx: 215, by: 40, radius: 50, radiusA: 150, radiusB: 50};
  for (const reverse of [true, false]) {
    const commands = [];
    const fx = {...samplePair(pair, cue("crit"), 316).fx, reverse};
    drawImpact({lineStyle() {}, moveTo(x, y) { commands.push([x, y]); }, lineTo() {}}, fx, layout);
    assert.equal(commands[0][0], 165);
  }
});
