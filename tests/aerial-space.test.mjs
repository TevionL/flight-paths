import {test} from "node:test";
import assert from "node:assert/strict";
import {contactDirection,contactDistance,reachOf,visibleHere,blocked} from "../scripts/aerial-space.mjs";

const grid={size:100,distance:5,type:1,units:"ft"};
const a={x:0,y:0,width:1,height:1,elevation:20};
test("R04: signed elevation, Pythagorean range, only the longer reach threatens",()=>{
  const b={...a,x:100,elevation:32};
  const hit=contactDistance(a,b,grid);
  assert.deepEqual(hit,{distance:13,delta:12});
  assert.deepEqual(contactDistance(b,a,grid),{distance:13,delta:-12});
  assert.deepEqual(contactDirection("a","b",hit.distance,15,5),{inReach:true,oneWay:"a",fromA:true,fromB:false});
  assert.equal(contactDirection("b","a",hit.distance,5,15).oneWay,"a");
  assert.equal(contactDirection("a","b",hit.distance,5,5).inReach,false);
  assert.equal(contactDirection("a","b",hit.distance,13,13).oneWay,null);
});
test("use occupied cells for large squares and actual centres on gridless maps",()=>{
  const huge={...a,width:3,height:3},large={...a,x:300,y:100,width:2,height:2};
  assert.equal(contactDistance(huge,large,grid).distance,5);
  assert.ok(contactDistance(huge,large,{...grid,type:0}).distance>12);
  assert.equal(contactDistance(a,{...a,elevation:80},grid).distance,60);
  assert.equal(contactDistance(a,{...a,x:NaN},grid),null);
});
test("read reach in scene units, exclude stowed items and ranged attacks",()=>{
  const item=(reach,actionType,equipped=true)=>({type:"weapon",system:{range:{reach,units:"ft"},equipped,activities:[{actionType}]}});
  const t={document:{parent:{grid:{units:"m"}}},actor:{type:"character",items:[item(30,"rwak"),item(20,"mwak",false),item(15,"mwak")]}};
  assert.equal(reachOf(t),4.5);
});
test("visibility rejects hidden documents, silhouettes and other scenes without rerunning perception",()=>{
  const scene={};globalThis.canvas={scene};
  const t={visible:true,document:{parent:scene},actor:{statuses:new Set()},get isVisible(){throw Error("expensive detection getter");}};
  assert.equal(visibleHere(t),true);
  for (const extra of [{document:{parent:scene,hidden:true}},{detectionFilter:{}},{document:{parent:{}}},{document:{parent:scene,isSecret:true}},{mesh:{visible:false}}]) {
    assert.equal(visibleHere(Object.assign(Object.create(t),extra)),false);
  }
  t.actor.statuses.add("invisible");assert.equal(visibleHere(t),false);
});
test("a one-way wall blocks mutual contact and indeterminate collisions fail closed",()=>{
  const a={center:{x:1,y:0}},b={center:{x:2,y:0}};
  globalThis.CONFIG={Canvas:{polygonBackends:{move:{testCollision:p=>p.x===2}}}};
  assert.equal(blocked(a,b),true);
  assert.equal(blocked(a,a),false);
  globalThis.CONFIG={};
  assert.equal(blocked(a,b),true);
});

