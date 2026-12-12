import assert from "node:assert/strict";
import test from "node:test";
import {AerialModel} from "../scripts/aerial-model.mjs";

const cue = (id, options={}) => ({id, a:"A", b:"B", kind:"hit", at:0, duration:700, ...options});
const publicOnly = id => id !== "B";
const pairs = frames => frames.map(({pair}) => pair.key);
const current = frames => frames.map(({cue}) => cue?.id).filter(Boolean);

test("R02–04: a miss, a reversed attack and later turns share one pair and phase", () => {
  const model = new AerialModel();
  assert.equal(model.play(cue("first",{kind:"miss"})),true);
  const initial = {...model.link("B","A",{now:0,primary:true})};
  assert.deepEqual([initial.a,initial.b],["A","B"]);
  for (let turn=1; turn<=8; turn++) {
    const [{pair,cue}] = model.select(turn*8000);
    assert.equal(cue,null);
    assert.deepEqual(pair,initial);
  }
  model.play(cue("reverse",{a:"B",b:"A",at:66000}));
  const updated = model.link("A","B",{now:66000});
  assert.deepEqual(updated,{...initial,last:66000});
  assert.equal(model.select(66100)[0].cue.a,"B");
  const distance = Math.hypot(5,12);
  assert.equal(distance,13);
  assert.equal(model.setReach("B","A",distance>5 && distance<=15 ? "A" : null),true);
  assert.equal(model.setReach("B","A","C"),false);
  assert.deepEqual(model.dump(67000).pairs,[{...updated,oneWay:"A",last:66000}]);
  assert.equal(model.get("A","B").oneWay,"A");
});

test("R06: manual one-shot creates a temporary pair only, with correct source", () => {
  const model = new AerialModel();
  model.play(cue("gm",{a:"Z",b:"A",kind:"clash",at:100}));
  assert.deepEqual(model.select(99),[]);
  const [{pair,cue:action}] = model.select(100);
  assert.deepEqual([pair.a,pair.b,action.a],["A","Z","Z"]);
  assert.equal(model.get("Z","A"),null);
  assert.deepEqual(model.dump(699).pairs,[]);
  assert.deepEqual(model.select(800),[]);
});

test("R08–09: removal cancels both directions; bans and deduplication end at combat reset", () => {
  const model = new AerialModel();
  const old = model.link("A","B",{now:0});
  model.play(cue("first"));
  model.play(cue("second",{a:"B",b:"A"}));
  assert.equal(model.unlink("B","A",{ban:true}),true);
  assert.equal(model.hasBan("A","B"),true);
  assert.equal(model.link("A","B",{now:100}),null);
  assert.deepEqual(model.dump(150),{pairs:[],cues:[],bans:["A:B"]});
  const recreated = model.link("B","A",{now:200,manual:true});
  assert.equal(recreated.key,old.key);
  assert.ok(recreated.rev>old.rev);
  assert.notEqual(recreated.seed,old.seed);
  assert.equal(model.play(cue("first",{at:201,rev:2})),false);
  model.unlink("B","A",{ban:true});
  model.clear();
  assert.equal(model.hasBan("B","A"),false);
  assert.equal(model.play(cue("first")),true);
  assert.equal(model.link("A","B",{now:0}).rev,1);
});

test("E03: three distinct attacks retain order; duplicates and expired actions never replay", () => {
  const model = new AerialModel();
  for (const id of ["one","two","three"]) {
    assert.equal(model.play(cue(id)),true);
    for (let i=0;i<3;i++) assert.equal(model.play(cue(id)),false);
  }
  const slots = model.dump(0).cues;
  assert.deepEqual(slots.map(c => [c.id,c.at,c.duration]),
    [["one",0,700],["two",700,360],["three",1060,360]]);
  for (const c of slots) {
    assert.deepEqual(current(model.select(c.at)),[c.id]);
    assert.deepEqual(current(model.select(c.at+c.duration-1)),[c.id]);
  }
  assert.equal(model.prune(1420),1);
  assert.deepEqual(model.dump(1420).cues,[]);
  assert.equal(model.play(cue("three",{at:2000,rev:2})),false);
  assert.equal(model.play(cue("late",{at:300})),false);
});

test("E04: revised misses replace hits inside the same slot without retiming later attacks", () => {
  const model = new AerialModel();
  model.play(cue("resolve"));
  model.play(cue("another"));
  assert.equal(model.play(cue("resolve",{b:"C",rev:1})),false);
  assert.equal(model.play(cue("resolve",{at:180,duration:2200,kind:"miss",rev:2})),true);
  assert.equal(model.play(cue("resolve",{rev:1})),false);
  assert.equal(model.play(cue("resolve",{rev:2})),false);
  const [first,second] = model.dump(180).cues;
  assert.deepEqual(first,cue("resolve",{kind:"miss",rev:2}));
  assert.equal(second.at,700);
  model.prune(700);
  assert.equal(model.play(cue("resolve",{at:700,rev:3})),false);
});

test("N01: two attackers briefly interrupt an established duel, disjoint pairs continue", () => {
  const model = new AerialModel();
  const initial = model.link("A","B",{now:0});
  model.link("D","E",{now:0});
  assert.deepEqual(pairs(model.select(9000)),["A:B","D:E"]);
  model.link("C","A",{now:10000});
  model.play(cue("ca",{a:"C",b:"A",at:10000}));
  model.play(cue("fa",{a:"F",b:"A",at:10000}));
  model.play(cue("de",{a:"D",b:"E",at:10000}));
  assert.deepEqual(current(model.select(10000)),["ca","de"]);
  assert.deepEqual(current(model.select(10700)),["fa"]);
  assert.equal(model.get("B","A").seed,initial.seed);
  assert.ok(pairs(model.select(11060)).includes("A:B"));
  assert.equal(model.dump(11060).pairs.length,3);
});

test("pin, local preference, three-second retention, recency and stable key are ordered", () => {
  const model = new AerialModel();
  model.link("C","A",{now:0});
  model.link("A","B",{now:0});
  assert.deepEqual(pairs(model.select(0)),["A:B"]);
  model.link("C","A",{now:100});
  assert.deepEqual(pairs(model.select(2999)),["A:B"]);
  assert.deepEqual(pairs(model.select(3000)),["A:C"]);
  const focus = {a:"B",b:"A"};
  assert.deepEqual(pairs(model.select(3001,undefined,focus)),["A:B"]);
  model.pin("C","A");
  assert.deepEqual(pairs(model.select(3002,undefined,focus)),["A:C"]);
  model.pin("A","B");
  assert.equal(model.get("A","C").primary,false);
  assert.equal(model.get("A","B").primary,true);
  model.pin("A","B");
  assert.equal(model.get("A","B").primary,false);
});

test("N02–03: filter BEFORE allocating attack time or applying pin, focus, ban and holds", () => {
  const model = new AerialModel();
  model.link("A","C",{now:0});
  model.link("A","B",{now:0,primary:true});
  model.unlink("B","D",{ban:true});
  model.play(cue("hidden",{duration:100}));
  model.play(cue("visible",{b:"C",duration:1500}));
  const filtered = model.dump(0,publicOnly);
  assert.deepEqual(filtered.bans,[]);
  assert.deepEqual(filtered.pairs.map(p => p.key),["A:C"]);
  assert.deepEqual(filtered.cues.map(c => [c.id,c.at,c.duration]),[["visible",0,1500]]);
  assert.deepEqual(current(model.select(10,publicOnly,{a:"A",b:"B"})),["visible"]);
  assert.deepEqual(current(model.select(60)),["visible"]);
  assert.equal(model.dump(70).cues.length,2,"local suppression must not erase the GM's events");
  assert.deepEqual(current(model.select(1499,publicOnly)),["visible"]);
  assert.deepEqual(pairs(model.select(1500,publicOnly)),["A:C"]);
});

test("N02: disappearance from a snapshot cancels pending cues through re-acquisition", () => {
  const gm = new AerialModel(), viewer = new AerialModel();
  gm.link("A","B",{now:0});
  gm.play(cue("current"));
  gm.play(cue("pending"));
  viewer.load(gm.dump(0));
  assert.deepEqual(current(viewer.select(10)),["current"]);
  viewer.load(gm.dump(50,publicOnly));
  assert.deepEqual(viewer.select(60),[]);
  viewer.load(gm.dump(100));
  assert.deepEqual(current(viewer.select(110)),[]);
  assert.deepEqual(current(viewer.select(740)),[]);
  assert.deepEqual(pairs(viewer.select(740)),["A:B"]);
});

test("N04: reconnect samples current time; snapshots are independent, public-field clones", () => {
  const gm = new AerialModel();
  gm.link("B","A",{now:0,oneWay:"B"});
  gm.play(cue("later",{a:"B",b:"A",at:100}));
  gm.unlink("C","D",{ban:true});
  const state = gm.dump(300);
  state.pairs[0].privateText = "gm";
  state.cues[0].privateText = "gm";
  const viewer = new AerialModel().load(state);
  state.pairs[0].a = "bogus";
  state.cues[0].kind = "crit";
  state.bans.length = 0;
  assert.deepEqual(viewer.dump(320),gm.dump(320));
  assert.deepEqual(current(viewer.select(799)),["later"]);
  assert.deepEqual(current(viewer.select(800)),[]);
  viewer.load(gm.dump(400));
  assert.deepEqual(current(viewer.select(810)),[]);
});

test("N08–09: ten 1/5/15-duel cycles preserve exclusive assignments and release the whole scope", () => {
  const gm = new AerialModel(), viewer = new AerialModel();
  for (let cycle=0; cycle<30; cycle++) {
    const count = [1,5,15][cycle%3];
    const allowed = id => id !== "B1";
    for (let n=0;n<count;n++) {
      gm.link("A"+n,"B"+n,{now:0});
      gm.link("A"+n,"C"+n,{now:0});
      gm.play(cue("B"+n,{a:"B"+n,b:"A"+n}));
      gm.play(cue("C"+n,{a:"C"+n,b:"A"+n}));
    }
    for (const now of [0,699,700,1059,1060,3000]) {
      viewer.load(JSON.parse(JSON.stringify(gm.dump(now,allowed))));
      const frames = viewer.select(now,allowed);
      assert.deepEqual(frames,gm.select(now,allowed));
      assert.equal(frames.length,count);
      const subjects = frames.flatMap(({pair}) => [pair.a,pair.b]);
      assert.equal(subjects.every(allowed),true);
      assert.equal(new Set(subjects).size,count*2);
    }
    for (const model of [gm,viewer]) {
      model.clear();
      assert.deepEqual(model.dump(0),{pairs:[],cues:[],bans:[]});
    }
  }
});

test("reject malformed requests and private transport metadata", () => {
  const model = new AerialModel();
  assert.equal(model.link("A","A",{now:0}),null);
  assert.equal(model.link("A","B",{now:0,oneWay:"C"}),null);
  assert.equal(model.link("A","B",{now:NaN}),null);
  for (const options of [{a:""},{a:"B"},{a:"B:C"},{id:""},{rev:-1},{kind:"damage"},{duration:Infinity},{at:NaN}]) {
    assert.equal(model.play(cue("bad",options)),false);
  }
  model.load({pairs:[null,{}],cues:[{},null],bans:[null,"A:A","bogus"]});
  assert.deepEqual(model.dump(0),{pairs:[],cues:[],bans:[]});
});
