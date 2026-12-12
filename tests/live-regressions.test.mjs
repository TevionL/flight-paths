import assert from "node:assert/strict";
import test from "node:test";
import {priceFlights} from "../scripts/flight-cost.mjs";
import {awaitFlightEnd, installFlightRules} from "../scripts/flight.mjs";
import {wingFrame, wingParts} from "../scripts/wing-art.mjs";

const at = elevation => ({x: 0, y: 0, elevation});
const measure = (distance, cost) => ({
  cost, waypoints: [{cost: 0}, {cost, backward: {distance, cost}}]
});
test("fractional ascents use a grid cost baseline and preserve real terrain premiums", () => {
  for (const [from, to, price, multiplier] of [[0,1,0,1],[0,2.5,0,1],[4,5,5,1],[5,4,5,2],[4,0,0,2],[0,7,5,2]]) {
    const expected = Math.abs(to - from);
    const path = [at(from), {...at(to), action: "fly", terrain: {difficulty:multiplier}}];
    const result = priceFlights(path, measure(expected, price*multiplier), 20, measure(expected, price));
    assert.equal(result.cost, expected * multiplier);
    assert.equal(result.waypoints[1].backward.cost, result.cost);
  }
});

test("asymmetric single-image wing crops preserve shared scale", () => {
  for (const split of [.25,.35,.5,.75]) {
    const parts = wingParts({style:"image", imageLeft:"pair.webp", split});
    const [left, right] = parts.map(p => wingFrame(p, 1000, 180));
    assert.equal(left.scale, right.scale);
    assert.equal(left.w + right.w, 1000);
    assert.ok(Math.abs(left.scale * (left.w + right.w) - 1.84) < 1e-8);
  }
});

function hooks(t) {
  const events = new Map();
  const prior = globalThis.Hooks;
  t.after(() => {globalThis.Hooks=prior;});
  globalThis.Hooks = {
    on(name, fn) {events.set(name,fn); return name;},
    off(name) {events.delete(name);}, once() {}
  };
  return events;
}

test("regional checkpoints keep waiting through their own movement chain", async t => {
  const events=hooks(t);
  const doc={_source:at(4), movement:{id:"a",state:"pending"}};
  const result=awaitFlightEnd(doc,at(15));
  events.get("stopToken")({});
  doc.movement={id:"b",state:"paused",chain:["a"]};
  events.get("moveToken")(doc);
  doc._source=at(15);
  doc.movement={id:"c",state:"completed",chain:["a","b"]};
  events.get("moveToken")(doc);
  assert.equal(await result,true);
  assert.equal(events.size,0);
});

test("region stop, scene exit and unrelated movement cannot report success", async t => {
  const events=hooks(t);
  for (const name of ["stopToken","deleteToken","canvasTearDown","moveToken"]) {
    const doc={_source:at(4),movement:{id:"a",state:"pending"}};
    const result=awaitFlightEnd(doc,at(15));
    doc._source=at(15);
    doc.movement={id:"external",state:"completed",chain:[]};
    events.get(name)(doc);
    assert.equal(await result,false);
    assert.equal(events.size,0);
  }
  assert.equal(await awaitFlightEnd({_source:at(4),movement:{state:"stopped"}},at(4)), false);
});

test("native turn undo restores the pose preceding the earliest removed flight", t => {
  const events=hooks(t);
  const {game,foundry}=globalThis;
  t.after(()=>{Object.assign(globalThis,{game,foundry});});
  globalThis.game={settings:{register(){}}};
  globalThis.foundry={utils:{setProperty(obj,key,value){obj[key]=value;}}};
  installFlightRules();
  const states=[{id:"old",airborne:true},{id:"takeoff",airborne:false},{id:"land",airborne:true}];
  const flags={airborne:false,flightUndo:states};
  const history=["walk","takeoff","land"].map(movementId=>({movementId}));
  const doc={id:"t",_source:{_movementHistory:history},getFlag:(_,key)=>flags[key]};
  const options={isUndo:true,_movement:{t:{destination:at(0),passed:{waypoints:[at(0)]}}}};
  const run=n=>{
    const change={_movementHistory:history.slice(0,n)};
    events.get("preUpdateToken")(doc,change,options);
    return change;
  };
  const partial=run(2);
  assert.equal(partial["flags.flight-paths.airborne"],true);
  assert.deepEqual(partial["flags.flight-paths.flightUndo"],states.slice(0,2));
  flags.airborne=true;
  const all=run(0);
  assert.equal(all["flags.flight-paths.airborne"],false);
  assert.deepEqual(all["flags.flight-paths.flightUndo"],states.slice(0,1));
});
