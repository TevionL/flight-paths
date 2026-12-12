import {test} from "node:test";
import assert from "node:assert/strict";
import {RouteDraft,reachablePrefix,radiusAt,closestSegment,equal} from "../scripts/route-model.mjs";

const A={x:0,y:0,elevation:0},B={x:0,y:0,elevation:15},C={x:20,y:0,elevation:15};
test("distance preview is altitude-dependent",()=>{
  assert.deepEqual([0,15,20,25,26].map(z=>radiusAt(25,z)),[25,20,15,0,0]);
});
test("settled leg ends at an intentional stop, not a flyby",()=>{
  const d=new RouteDraft(A,[B,{...C,land:true}]);
  assert.equal(d.leg.path.length,2);
  d.remember();d.current.stop=true;
  assert.deepEqual(d.leg.path,[B]);assert.equal(d.leg.land,false);
  const next=new RouteDraft(B,d.leg.rest);
  assert.deepEqual(next.leg.path,[C]);assert.equal(next.leg.land,true);
  d.undo(); assert.equal(d.leg.path.length,2);
});
test("duplicated projection does not mean the same altitude",()=>{
  const d=new RouteDraft(A,[B,C]);
  assert.equal(d.hasDuplicate,false);
  d.remember();d.insert(1,B);assert.equal(d.hasDuplicate,true);
  d.undo();assert.deepEqual(d.points,[B,C]);assert.equal(d.past.length,0);
});
test("affordable prefix preserves turn, strips landing and leaves input alone",()=>{
  const dest={...C,land:true};
  const measure=points=>{
    let p=A, cost=0;
    for(const q of points){cost+=Math.hypot(q.x-p.x,q.y-p.y,q.elevation-p.elevation);p=q;}
    return {cost,waypoints:points,budgetExceeded:cost>30,blocked:cost>30};
  };
  const path=reachablePrefix(A,[B,dest],measure);
  assert.ok(equal(path[0],B));assert.equal(path.length,2);
  assert.ok(path[1].x<=15 && path[1].x>14.998);assert.equal(path[1].land,false);
  assert.equal(dest.land,true);assert.equal(dest.x,20);
  assert.equal(reachablePrefix(A,[B,C],()=>({blocked:true})),null);
});
test("a line hit inserts the matching segment",()=>{
  assert.deepEqual(closestSegment([A,B,C],{x:10,y:2}),{index:1,t:.5});
  assert.equal(closestSegment([A,B,C],{x:10,y:12}),null);
});
