import {test} from "node:test";
import assert from "node:assert/strict";
import {createChannel} from "../scripts/aerial-network.mjs";
const tick=()=>new Promise(r=>setImmediate(r));
function setup(chief) {
  const gm={id:"gm",isActiveGM:true,active:true};
  const pl={id:"pl",isActiveGM:false,active:true,hasPermission:()=>true};
  globalThis.foundry={utils:{randomID:()=>"n".repeat(32)}};
  const users=new Map([["gm",gm],["pl",pl]]);users.activeGM=gm;
  globalThis.game={user:chief?gm:pl,users};
  globalThis.CONFIG={queries:{}};
  return {gm,pl};
}
test("directed GM channel challenges the addressed user before sending or accepting anything",async()=>{
  const {pl}=setup(true),frames=[],requests=[];
  let visible=["a"],live="scene/combat";
  const key="n".repeat(32);
  pl.query=async(_channel,m)=>{
    if (m.type==="challenge") return m.key===key;
    if (m.type==="view") return visible;
    if (m.type==="state") frames.push(m.data);
    return true;
  };
  const channel=createChannel({scope:()=>live,exportView:(ids,user,initial)=>({
    pairs:ids.has("a")&&ids.has("b")?[["a","b"]]:[],initial,id:user.id
  }),receive:(user,data)=>{requests.push([user.id,data]);return true;}});
  const call=CONFIG.queries["flight-paths.aerial"];
  const msg={id:"pl",scope:live,type:"join",key};
  assert.equal(await call({...msg,key:"x".repeat(32)}),false);
  assert.equal(frames.length,0);
  assert.equal(await call(msg),true);
  await tick();
  assert.deepEqual(frames[0].pairs,[]);
  const request={...msg,type:"request",data:{a:"a",b:"b"}};
  assert.equal(await call(request),false);
  visible=["a","b"];channel.notify();await tick();
  assert.deepEqual(frames.at(-1).pairs,[["a","b"]]);
  assert.equal(await call({...request,key:"x".repeat(32)}),false);
  assert.equal(await call(request),true);
  assert.equal(requests.length,1);
  live="new/combat";assert.equal(await call(request),false);
  channel.reset();
});
test("a mirror ignores foreign scope, forged nonce and backwards snapshots",async()=>{
  const {gm}=setup(false),got=[];
  gm.query=async()=>true;
  const channel=createChannel({scope:()=>"s/c",view:()=>["A"],applyView:d=>got.push(d.seq)});
  await channel.refresh();
  const call=CONFIG.queries["flight-paths.aerial"];
  const state={id:"pl",type:"state",key:"n".repeat(32),scope:"s/c",data:{seq:7}};
  assert.equal(await call({...state,key:"f".repeat(32)}),false);
  assert.equal(await call({...state,scope:"s/d"}),false);
  assert.equal(await call(state),true);
  await call({...state,data:{seq:6}});await call(state);
  assert.deepEqual(got,[7]);
  channel.reset();assert.equal(await call({...state,data:{seq:8}}),false);
});
