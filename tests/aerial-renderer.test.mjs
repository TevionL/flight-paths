import assert from "node:assert/strict";
import test from "node:test";
import {installAerialRenderer} from "../scripts/aerial-renderer.mjs";
import {installWings} from "../scripts/wings.mjs";

function point(x, y) {
  return {x,y,set(a,b) { this.x=a; this.y=b; }};
}

function sandbox(t) {
  const prior = new Map(["PIXI","canvas","Hooks","game","foundry"].map(k => [k,globalThis[k]]));
  const listeners = new Map(), updates = new Map(), sprites = new Set(), animations = [];
  const ticker = {
    FPS:60, add(fn,ctx,p) { updates.set(fn,p); }, remove(fn) { updates.delete(fn); }
  };
  globalThis.Hooks = {
    on(key,fn) { listeners.set(fn,key); return fn; },
    off(key,id) { listeners.delete(id); },
    call(key,...args) { for (const [fn,event] of listeners) if (key===event) fn(...args); }
  };
  class Visual {
    constructor({name,texture}={}) {
      Object.assign(this,{name,texture,scale:point(1,1),position:point(0,0),anchor:point(.5,.5),rotation:0,visible:true});
    }
    clear() { this.lines=0; return this; }
    lineStyle() {}
    moveTo() {}
    lineTo() { this.lines++; }
    beginFill() {}
    endFill() {}
    drawEllipse() {}
    destroy() { this.destroyed = true; sprites.delete(this); }
  }
  class Texture { width=100; height=100; }
  class Rectangle {
    constructor(x,y,w,h) { Object.assign(this,{x,y,right:x+w,bottom:y+h}); }
  }
  globalThis.foundry={canvas:{primary:{PrimaryGraphics:Visual,PrimarySpriteMesh:Visual},loadTexture:async () => new Texture()}};
  globalThis.PIXI={Texture,Rectangle,UPDATE_PRIORITY:{OBJECTS:23,PERCEPTION:2,LOW:-25}};
  globalThis.game={user:{isGM:false},paused:false,settings:{get:() => false}};
  const view = {
    clientWidth:900, clientHeight:800,
    animate() {
      const a = {playState:"running",cancel() { this.playState="idle"; }};
      animations.push(a);
      return a;
    }
  };
  globalThis.canvas={
    scene:{getFlag:(_,key) => key === "groundElevation" ? 0 : []},
    ready:true,app:{ticker,view},dimensions:{size:80,distancePixels:16},
    controls:{ruler:{active:false}},stage:{pivot:point(160,120),scale:point(1,1)},
    primary:{addChild(g){ sprites.add(g); g.parent=this; }},tokens:{}
  };
  function token(id,x) {
    const mesh=new Visual();
    Object.assign(mesh,{parent:canvas.primary,position:point(x,120),scale:point(-1.7,1.4),
      alpha:1,rotation:.3,visible:true,renderable:true,elevation:20,zIndex:2,sort:0,sortLayer:0});
    return {id,mesh,visible:true,w:100,h:100,
      document:Object.freeze({id,elevation:20,parent:canvas.scene,x:x-50,y:70})};
  }
  const A=token("a",110), B=token("b",210);
  canvas.tokens.placeables=[A,B];
  const frame = {pair:{key:"a:b",a:"a",b:"b",rev:1,since:0,seed:8},
    cue:{id:"1",kind:"hit",at:0,duration:1000,a:"a",b:"b",rev:0},A,B};
  const frames=[frame], prefs={strength:1,mode:"full",turn:true,impact:true,shadow:true};
  const getAppearance = () => ({style:"bird",preset:"natural"});
  let time = 0;
  const api=installAerialRenderer({getFrames:()=>frames,getPrefs:()=>prefs,now:()=>time,getAppearance});
  t.after(() => {
    api.destroy();
    Hooks.call("canvasTearDown");
    for (const [k,v] of prior) globalThis[k]=v;
  });
  const read = t => {
    const {position,scale,rotation} = t.mesh;
    return [position.x,position.y,scale.x,scale.y,rotation];
  };
  const initial=() => [read(A),read(B)];
  const step=(ms,during=()=>{}) => {
    time=ms;
    const list = Array.from(updates).sort((a,b) => b[1]-a[1]);
    for (const [fn,p] of list) if (p>-25 && updates.has(fn)) fn();
    const pose=initial();
    during();
    for (const [fn,p] of list) if (p<-25 && updates.has(fn)) fn();
    return pose;
  };
  return {A,B,frame,frames,sprites,prefs,step,initial,api,updates,listeners,animations,getAppearance};
}

test("one pose per token, hard pixel caps, and a clean native mesh outside the draw pass", t => {
  const {A,B,frame,frames,step,api,initial}=sandbox(t);
  const base=initial();
  frames.push(frame);
  let moved=0;
  for (const zoom of [1,4,.32]) {
    canvas.stage.scale.x=zoom;
    for (let tick=0;tick<1000;tick+=10) {
      const pose=step(tick);
      assert.equal(api.stats().renderers,2);
      for (const [i,[x,y,sx,sy,angle]] of pose.entries()) {
        const d=Math.hypot(x-base[i][0],y-base[i][1]);
        if (zoom===.32) assert.equal(d,0);
        if (d>1) moved++;
        assert.ok(d<=Math.min(12,24/zoom)+1e-7);
        assert.ok(Math.abs(angle-.3)<=Math.PI/18);
        assert.ok(sx<0 && sy>0);
      }
      assert.deepEqual(initial(),base);
    }
  }
  assert.ok(moved>20);
  step(325,() => { A.mesh.position.x=497; B.mesh.rotation=1; });
  assert.equal(A.mesh.position.x,497);
  assert.equal(B.mesh.rotation,1);
  assert.equal(A.document.x,60);
});

test("selection, measuring, rings, obstacles and native movement take precedence", t => {
  const {A,B,step,api,initial}=sandbox(t);
  const base=initial();
  assert.notDeepEqual(step(310),base);
  A.controlled=true;
  assert.deepEqual(step(310)[0],base[0]);
  assert.notDeepEqual(step(310)[1],base[1]);
  A.controlled=false;
  canvas.controls.ruler.active=true;
  assert.deepEqual(step(310),base);
  canvas.controls.ruler.active=false;
  A.hasDynamicRing=true;
  assert.deepEqual(step(310)[0],base[0]);
  A.hasDynamicRing=false;
  canvas.walls={quadtree:{getObjects:()=>[{document:{move:1}}]}};
  assert.deepEqual(step(310)[0].slice(0,2),base[0].slice(0,2));
  B.movementAnimationPromise=Promise.resolve();
  assert.deepEqual(step(310),base);
  assert.equal(api.stats().renderers,0);
});

test("no residual contact or directional effect after concealment, disabling or scene teardown", t => {
  const {B,prefs,api,sprites,step,initial,updates,listeners}=sandbox(t);
  const base=initial();
  for (let i=0;i<30;i++) {
    api.wake();
    step(340);
    assert.ok([...sprites].some(g=>g.lines>0 && g.eventMode==="none"));
    B.detectionFilter={};
    assert.deepEqual(step(350),base);
    assert.equal(sprites.size,0);
    B.detectionFilter=null;
    Hooks.call("canvasTearDown");
    assert.equal(updates.size,0);
  }
  prefs.mode="static";
  api.wake();
  assert.deepEqual(step(340),base);
  assert.equal(sprites.size,1);
  prefs.mode="off";
  step(350);
  assert.equal(sprites.size+updates.size,0);
  api.destroy();
  assert.equal(listeners.size,0);
});

test("camera yields to navigation, reduced motion and consent; sound never queues on pause", t => {
  const {step,frame,prefs,animations}=sandbox(t);
  Object.assign(prefs,{camera:true,shake:true,sound:true,intensity:.3});
  frame.cue.duration=2200;
  let starts=0;
  const param={setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}};
  game.audio={interface:{state:"running",currentTime:0,gainNode:{},
    createGain:()=>({gain:param,connect(){},disconnect(){}}),
    createOscillator:()=>({frequency:param,connect(){},disconnect(){},start(){starts++;},stop(){}})}};
  step(10);
  assert.equal(animations.length,1);
  Hooks.call("canvasPan");
  assert.equal(animations[0].playState,"idle");
  step(1010);
  step(1020);
  frame.cue.rev++;
  frame.cue.kind="crit";
  step(1040);
  assert.equal(animations.length,1);
  assert.equal(starts,1);
  frame.cue.id="2";
  game.paused=true;
  step(1010);
  game.paused=false;
  step(1020);
  assert.equal(starts,1);
  prefs.mode="reduced";
  frame.cue.id="3";
  step(10);
  step(1010);
  assert.equal(animations.length,1);
  assert.equal(starts,1);
});

test("consent and exact contact are local, without animation across levels or stale shapes", t => {
  const {B,step,prefs,sprites,initial}=sandbox(t);
  const native=initial();
  const impact=() => [...sprites].some(g => g.visible && g.lines>5);
  step(325);
  assert.ok(impact());
  B.document={...B.document,elevation:80};
  step(345);
  assert.equal(impact(),false);
  B.mesh.position.x=110;
  step(370);
  assert.equal(impact(),false);
  B.mesh.position.x=210;
  B.document={...B.document,elevation:20,hidden:true};
  assert.deepEqual(step(390),native);
  assert.equal(sprites.size,0);
  B.document.hidden=false;
  prefs.strength=0;
  assert.deepEqual(step(395),native);
  assert.equal(sprites.size,1);
  prefs.strength=.8;
  prefs.mode="reduced";
  const [a,b]=step(415);
  assert.deepEqual([a[0],a[1],b[0],b[1]],[110,120,210,120]);
  assert.equal(impact(),false);
});

test("wings follow the displayed, rotated mesh during the draw and return to native movement", async t => {
  const {A,sprites,step,getAppearance}=sandbox(t);
  installWings({isAirborne:()=>true,getAppearance});
  await new Promise(resolve => setImmediate(resolve));
  const wing=[...sprites].find(g=>g.name==="flight-paths-wing-a-1");
  assert.ok(wing);
  game.paused=true;
  const check=() => {
    const m=A.mesh;
    assert.equal(wing.visible,true);
    const body=100 * m.scale.x / -1.7;
    assert.ok(Math.abs(wing.position.x - m.position.x - body*(.18*Math.cos(m.rotation)+.08*Math.sin(m.rotation)))<1e-6);
    assert.ok(Math.abs(wing.position.y - m.position.y - body*(.18*Math.sin(m.rotation)-.08*Math.cos(m.rotation)))<1e-6);
  };
  step(315,check);
  A.movementAnimationPromise=Promise.resolve();
  A.mesh.position.set(395,412);
  step(330,check);
  Hooks.call("canvasTearDown");
  assert.equal(sprites.size,0);
});
