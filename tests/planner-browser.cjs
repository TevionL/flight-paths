'use strict';
// Smoke the actual planner, HUD hook and overlay on a controlled flat board.
// Native collision, remote clients and D&D 5e documents need a separate Foundry run.
// npm install --no-save playwright @fortawesome/fontawesome-free@6
// node tests/planner-browser.cjs
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const output = path.join(root, '.review');
const files = require('../module.json');
const types = {'.css':'text/css', '.mjs':'text/javascript', '.js':'text/javascript', '.svg':'image/svg+xml',
  '.webp':'image/webp', '.png':'image/png', '.woff2':'font/woff2', '.json':'application/json'};
const font = path.join(root,'node_modules','@fortawesome','fontawesome-free');
const readFont = fs.existsSync(path.join(font,'css','all.min.css'));
const scene = `
<!doctype html><html><head><meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  body { margin:0; color:#efeee9; background:#101015; font:14px "Noto Sans CJK SC",sans-serif; }
  body,button,input,select { font-family:"Noto Sans CJK SC",sans-serif; }
  #board,#room,#floor { position:fixed; inset:0; width:100%; height:100%; }
  #room,#floor,#avatar { pointer-events:none; }
  #room { background:
    radial-gradient(ellipse at 28% 54%,transparent 10%,#06080c70 73%,#08070ce8 100%),
    linear-gradient(121deg,transparent 13%,#bda99916 20%,transparent 26%,#786f6717 31%,transparent 53%),
    linear-gradient(#14141b99,#13131ac2),url(/stone.svg),
    radial-gradient(ellipse at 24% 63%,#5c5653,#322931 35%,#11141c 70%); }
  #floor { background-size:80px 80px; background-image:
    linear-gradient(to right,#080a106e 1px,#b4ada71a 1px,transparent 2px),
    linear-gradient(to bottom,#080a106e 1px,#b4ada71a 1px,transparent 2px); }
  #avatar { width:80px;height:80px;position:fixed;left:320px;top:480px;
    box-shadow:inset 0 0 0 1.5px #dc9857,0 0 3px #140d0b,0 0 0 1px #301e17; }
  #avatar img { position:absolute; max-width:none; border:0; filter:drop-shadow(0 5px 5px #040409b0); }
  #avatar .r { width:124px; top:-16px; left:43px; }
  #avatar .l { width:124px; top:-16px; right:43px; transform:scaleX(-1); }
  #avatar .face { width:80px;height:80px;inset:0 }
  #avatar .z { position:absolute; top:-30px; text-align:center; color:#f4e8d4; width:100%;
    font:700 17px Georgia,serif; letter-spacing:.3px; text-shadow:0 2px 3px #000,0 0 6px #000; }
  #sidebar { position:fixed;right:0;top:0;width:0;height:100%; }
  #hud { position:fixed; left:408px; top:482px; }
</style>
${readFont ? '<link rel="stylesheet" href="/fonts/css/all.min.css">' : ''}
${files.styles.map(src=>'<link rel="stylesheet" href="/'+src+'">').join('')}
<link rel="icon" href="data:,"></head>
<body>
 <div id="room"></div><div id="floor"></div><canvas id="board" width="1160" height="880"></canvas>
 <div id="avatar"><img class="l" src="/assets/wings/demon.webp"><img class="r" src="/assets/wings/demon.webp">
  <img class="face" src="/portrait.svg"><span class="z">+10 ft</span></div>
 <div id="sidebar"></div><div id="hud"><div class="col right"></div></div>
</body></html>`;
const stone = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="420">
  <filter id="stone" color-interpolation-filters="sRGB">
   <feTurbulence type="fractalNoise" baseFrequency=".018 .023" numOctaves="6" stitchTiles="stitch"/>
   <feColorMatrix values=".68 0 0 0 -.02  .65 0 0 0 -.015  .65 0 0 0 .02  0 0 0 .75 .13"/>
  </filter><rect width="100%" height="100%" filter="url(#stone)"/></svg>`;
// Self-contained heraldic portrait for this synthetic scene.
const portrait = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
 <defs>
  <radialGradient id="wine"><stop stop-color="#b7352b"/><stop offset=".7" stop-color="#4c181b"/><stop offset="1" stop-color="#100d12"/></radialGradient>
  <linearGradient id="gold" x2="0" y2="100%"><stop stop-color="#fde2a2"/><stop offset=".45" stop-color="#88623d"/><stop offset=".7" stop-color="#caa76e"/><stop offset="1" stop-color="#56432f"/></linearGradient>
  <linearGradient id="helm" x2="75%" y2="90%"><stop stop-color="#afafb5"/><stop offset=".36" stop-color="#4b4a52"/><stop offset=".64" stop-color="#201c22"/><stop offset="1" stop-color="#69544a"/></linearGradient>
  <clipPath id="frame"><circle cx="50" cy="50" r="44"/></clipPath>
  <g id="half">
   <path d="M50 4 L40 25 18 9 28 31 34 37 19 28 32 46 36 70 50 91" fill="url(#helm)" stroke="url(#gold)" stroke-width="1.5"/>
   <path d="M50 5 44 33 49 63 50 77 39 49 26 32 41 39 28 22 42 29Z" fill="#161116" stroke="#bc915b"/>
   <path d="M50 7 45 36 50 50Z" fill="url(#gold)"/>
   <path d="M28 44 45 51 49 57 38 56Z" fill="#070609"/>
   <path d="M34 48 46 53 39 53Z" fill="#ff4728"/>
   <path d="M29 49 40 62 50 56 50 80 35 69Z" fill="url(#helm)" stroke="#967449"/>
   <path d="M8 96 4 59 28 67 24 53 50 84 50 100Z" fill="url(#helm)" stroke="url(#gold)" stroke-width="2"/>
   <path d="M10 68 33 74 50 94 27 83Z" fill="#151218" stroke="#bc915b"/>
  </g>
 </defs>
 <circle cx="50" cy="50" r="47" fill="url(#wine)" stroke="url(#gold)" stroke-width="3.5"/>
 <circle cx="50" cy="50" r="43" fill="none" stroke="#a98558"/>
 <g clip-path="url(#frame)"><use href="#half"/><use href="#half" transform="translate(100 0) scale(-1 1)"/></g>
 <path d="M50 24 54 35 50 43 46 35Z" fill="#b72427" stroke="url(#gold)"/>
</svg>`;

function serve(req,res) {
  const url = new URL(req.url,'http://localhost').pathname;
  const fixture = new Map([['/',scene],['/stone.svg',stone],['/portrait.svg',portrait]]);
  if (fixture.has(url)) {
    res.setHeader('Content-Type', (url==='/' ? 'text/html' : 'image/svg+xml')+'; charset=utf-8');
    return res.end(fixture.get(url));
  }
  const rel = url.replace(/^\/(?:modules\/flight-paths\/)?/,'');
  const fonts = rel.startsWith('fonts/');
  const base = fonts ? font : root;
  const file = path.resolve(base,fonts ? rel.slice(6) : rel);
  const mime = types[path.extname(file)];
  if (!mime || !file.startsWith(base+path.sep) || !/^(?:styles|scripts|assets|lang|fonts)\//.test(rel)) {
    res.writeHead(404);return res.end();
  }
  fs.readFile(file,(err,data)=>{
    if (err) { res.writeHead(404);return res.end(); }
    res.setHeader('Content-Type',mime);res.end(data);
  });
}

async function startFixture(lang) {
  document.documentElement.lang=lang==='cn'?'zh-CN':'en';
  const hooks = new Map();
  window.Hooks = {
    on(key,fn){ if (!hooks.has(key)) hooks.set(key,new Set()); hooks.get(key).add(fn);return fn; },
    off(key,fn){ hooks.get(key)?.delete(fn); },
    callAll(key,...args){ for (const fn of hooks.get(key) || []) fn(...args); }
  };
  const messages = (await (await fetch('/lang/'+lang+'.json')).json()).FLIGHTPATHS;
  const localize = key=>messages[key.split('.').at(-1)]??key;
  const grid = {size:80,distance:5, units:'ft',type:1,isGridless:false,isSquare:true};
  const dimensions={width:1160,height:880,size:80,distance:5,distancePixels:16,sceneX:0,sceneY:0,
    sceneRect:{x:0,y:0,width:1160,height:880,contains:(x,y)=>x>=0&&y>=0&&x<=1160&&y<=880}};
  const scene = {grid,dimensions,id:'courtyard',getFlag:()=>undefined};
  const actor = {id:'night',system:{attributes:{movement:{fly:75,walk:30,units:'ft'}}}};
  actor._source={system:actor.system};
  const start={x:320,y:480,elevation:10};
  const doc = {
    id:'lunar',uuid:'Scene.courtyard.Token.lunar',name:lang==='cn'?'夜翼伯爵':'The Raven Count',
    ...start,_source:{...start},texture:{src:'/portrait.svg'},width:1,height:1,isOwner:true,hidden:false,locked:false,
    parent:scene,actor,movementHistory:[],movement:{state:'completed'},getFlag:(_,key)=>key==='airborne'?true:undefined,
    canUserModify:()=>true, getCenterPoint:({x,y})=>({x:x+40,y:y+40}),
    getSnappedPosition:({x,y,elevation})=>({x:Math.round(x/80)*80,y:Math.round(y/80)*80,elevation})
  };
  const token = {id:doc.id,name:doc.name,document:doc,actor,scene,center:doc.getCenterPoint(start),controlled:true,
    visible:true,isOwner:true, w:80,h:80, width:80,height:80,...start};
  doc.object=token;
  const board=document.getElementById('board');
  const user={id:'reviewer',isGM:true,targets:new Set()};
  window.canvas = {ready:true,grid,dimensions,scene,stage:{scale:{x:1,y:1}},app:{view:board,canvas:board},
    tokens:{controlled:[token],placeables:[token],get:id=>id===token.id?token:null},
    clientCoordinatesFromCanvas:p=>({...p}),canvasCoordinatesFromClient:p=>({...p})};
  window.game = {user,paused:false,time:{worldTime:1},i18n:{lang,localize,format:localize},
    settings:{get(_,key){return key==='rangeOverlay'?true:key==='distanceMode'?'euclidean':false;}},
    modules:new Map()};
  window.ui = {notifications:{info:console.log,warn:console.warn,error:console.error}};
  window.foundry = {utils:{deepClone:value=>structuredClone(value),randomID:()=>crypto.randomUUID(),getRoute:p=>p}};
  window.CONFIG = {Token:{movement:{actions:{fly:{},walk:{}}}}};
  const {installPlanner}=await import('/scripts/planner.mjs');
  const commits=[];
  const preview=(_,points,{land=false}={})=>{
    let length=0, prev=doc._source;
    for (const p of points) {
      length+=Math.hypot((p.x-prev.x)/16,(p.y-prev.y)/16,p.elevation-prev.elevation);
      prev=p;
    }
    const noPath=!length && !land;
    const budgetExceeded=length>65+1e-6;
    const blocked=noPath||budgetExceeded;
    return {speed:75,spent:10,available:65,remaining:65-length,cost:length,distance:length,forecast:false,
      waypoints:points,mode:'euclidean',blocked,budgetExceeded,reason:blocked?messages[noPath?'NoPath':'Budget']:null};
  };
  const api=installPlanner({
    canOpen:()=>true,preview,commit:async(_,points,options)=>{
      commits.push({points:structuredClone(points),land:options.land});
      Object.assign(doc._source,points.at(-1));
      Object.assign(doc,points.at(-1));
      Object.assign(token,points.at(-1));
      token.center=doc.getCenterPoint(doc._source);
      return {ok:true};
    },
    configureWings:()=>true,canConfigureWings:()=>true,isAirborne:()=>true,getFlightGrant:()=>null,
    getLandingSurfaces:()=>[{name:lang==='cn'?'庭院':'Courtyard',elevation:0}],
    getGroundElevation:()=>0,modeSpeed:()=>75,positionOf:doc=>({...doc._source})
  });
  window.example={api,token,commits};
  const host=document.querySelector('#hud');
  Hooks.callAll('renderTokenHUD',{object:token,close:()=>host.remove()},host);
  await Promise.all([...document.images].map(el=>el.decode()));
  await document.fonts.ready;
}

const panel='.flight-paths-planner';
const action=id=>'[data-flight-action="'+id+'"]';
const index=i=>'[data-point-index="'+i+'"]';
async function settle(page) {
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
  });
}
async function reposition(page) {
  const rect=await page.locator(panel).boundingBox();
  if (!rect) throw new Error('HUD did not open planner');
  const heading=page.locator('.flight-paths-heading');
  const handle=await heading.boundingBox();
  const pos={x:handle.x+Math.min(65,handle.width*.35), y:handle.y+handle.height*.54};
  await page.mouse.move(pos.x,pos.y);
  await page.mouse.down();
  await page.mouse.move(pos.x+550-rect.x,pos.y+Math.max(24,(880-rect.height)/2)-rect.y,{steps:10});
  await page.mouse.up();
  await settle(page);
}
async function layout(page,lang,label) {
  await settle(page);
  const report=await page.locator(panel).evaluate(box=>{
    const r=box.getBoundingClientRect();
    const inside=r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;
    const buttons=['pick','waypoint'].map(id=>{
      const button=box.querySelector('[data-flight-action="'+id+'"]');
      const walker=document.createTreeWalker(button,NodeFilter.SHOW_TEXT);
      const tops=[];
      let field;
      while((field=walker.nextNode())){
        if(!field.textContent.trim()) continue;
        const range=document.createRange();
        range.selectNodeContents(field);
        for(const line of range.getClientRects()) {
          if(line.width>1&&line.height>1) tops.push(Math.round(line.top));
        }
      }
      return {id,text:button.textContent.trim(),displayed:button.offsetWidth>0,rows:new Set(tops).size,
        overflow:button.scrollWidth-button.clientWidth};
    });
    return {viewport:innerWidth,width:r.width,height:r.height,inside,overflow:box.scrollWidth-box.clientWidth,buttons};
  });
  console.log(lang,label,JSON.stringify(report));
  assert.ok(report.inside && report.overflow<=1,'Panel must fit viewport without horizontal scrolling');
  for(const entry of report.buttons){
    assert.ok(entry.displayed&&entry.overflow<=1&&entry.rows===1,'Single-line button: '+entry.text);
  }
  if(lang==='cn'){
    assert.match(report.buttons[0].text,/设置\/调整目标地点/);
    assert.match(report.buttons[1].text,/添加下一个目的地/);
  }
}
async function capture(page,id) {
  await reposition(page);
  await page.mouse.move(10,10);
  await page.evaluate(()=>document.activeElement?.blur());
  await page.waitForTimeout(280);
  const rect=await page.locator(panel).boundingBox();
  const left=Math.max(0,Math.floor(Math.min(id==='route'?30:160,rect.x-36)));
  const top=Math.max(0,Math.floor(Math.min(87,rect.y-32)));
  const right=Math.min(1160,Math.ceil(Math.max(540,rect.x+rect.width+36)));
  const bottom=Math.min(880,Math.ceil(Math.max(725,rect.y+rect.height+32)));
  await page.screenshot({path:path.join(output,id+'.png'),clip:{x:left,y:top,width:right-left,height:bottom-top},
    animations:'disabled'});
}

async function review(browser,url,lang){
  const page=await browser.newPage({viewport:{width:1160,height:880},deviceScaleFactor:1.5});
  page.setDefaultTimeout(4500);
  const errors=[];
  page.on('pageerror',e=>{console.error(e);errors.push(e.message);});
  page.on('response',r=>{if(r.status()>=400) console.warn('Asset not loaded:',r.url());});
  const click=async id=>{await page.locator(action(id)).click();await settle(page);};
  const select=async i=>{await page.locator(index(i)).first().click();await settle(page);};
  const place=async(id,x,y,z)=>{
    await click(id);
    assert.equal(await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.id,[x,y]),'board');
    await page.mouse.click(x,y);
    await settle(page);
    const elevation=page.locator('#flight-paths-elevation');
    await elevation.fill(String(z));
    await elevation.blur();
    await settle(page);
  };
  try {
    await page.goto(url);
    await page.evaluate(startFixture,lang);
    await page.locator('.flight-paths-hud-button').click();
    await settle(page);
    await page.waitForTimeout(200);
    await layout(page,lang,'desktop');
    await reposition(page);
    await place('pick',360,200,25);
    assert.match(await page.locator('[data-cost]').textContent(),/25\b/);
    assert.match(await page.locator('[data-remaining]').textContent(),/40\b/);
    assert.ok(await page.locator(action('confirm')).isEnabled());
    if(lang==='cn') {
      await capture(page,'planner');
      await click('section');
      assert.ok(await page.locator('[data-plot] circle').count()>=2);
      assert.match(await page.locator('[data-height-label]').textContent(),/20 ft.*15 ft/);
      await capture(page,'profile');
      await click('section');
    }
    await place('waypoint',120,360,30);
    await place('waypoint',120,600,25);
    await select(1);
    await click('stop');
    if(lang==='cn') await capture(page,'route');
    await click('stop');
    await select(1);
    const original=await page.locator('[data-cost]').textContent();
    await click('pick');
    await page.mouse.click(200,360);
    await settle(page);
    assert.notEqual(await page.locator('[data-cost]').textContent(),original,'Moving the second point must recalculate the route');
    assert.ok(await page.locator(action('undo')).isEnabled());
    await click('undo');
    assert.equal(await page.locator('[data-cost]').textContent(),original,'Undo restores the route cost');
    assert.equal(await page.evaluate(()=>example.commits.length),0,'Editing never submits a movement');
    await click('confirm');
    const commits=await page.evaluate(()=>example.commits.map(c=>c.points.map(p=>[p.x,p.y,p.elevation])));
    assert.deepEqual(commits,[[[320,160,25],[80,320,30],[80,560,25]]]);
    await page.evaluate(()=>{example.api.close();example.api.openPlanner(example.token);});
    await click('rise');
    assert.match(await page.locator('[data-cost]').textContent(),/\b5\b/);
    await page.setViewportSize({width:320,height:720});
    await page.waitForTimeout(200);
    await layout(page,lang,'narrow');
    await page.screenshot({path:path.join(output,'narrow-'+lang+'.png'),animations:'disabled'});
    await page.evaluate(()=>document.documentElement.style.fontSize='24px');
    await layout(page,lang,'font150');
    await page.evaluate(()=>document.documentElement.style.fontSize='');
    await page.evaluate(()=>example.api.close());
    assert.equal(await page.locator(panel).count(),0);
    if (lang==='cn') {
      await page.setViewportSize({width:1160,height:880});
      await page.reload();
      await page.evaluate(startFixture,lang);
      await page.locator('.flight-paths-hud-button').click();
      await settle(page);
      await reposition(page);
      await place('pick',360,200,25);
      await place('waypoint',120,360,30);
      await select(0);
      await click('stop');
      await click('confirm');
      const flown=()=>page.evaluate(()=>example.commits.map(c=>c.points.map(p=>[p.x,p.y,p.elevation])));
      assert.deepEqual(await flown(),[[[320,160,25]]],'Stop at the selected point');
      await click('confirm');
      assert.deepEqual(await flown(),[[[320,160,25]],[[80,320,30]]],'Resume only the remaining route');
    }
    if(lang==='cn'){
      await page.evaluate(()=>{example.api.openPlanner(example.token);});
      await page.locator('#flight-paths-elevation').fill('130');
      await page.locator('#flight-paths-elevation').blur();
      await settle(page);
      assert.ok(await page.locator(action('confirm')).isDisabled());
      await click('trim');
      assert.ok(await page.locator(action('confirm')).isEnabled());
      await click('undo');
      assert.equal(await page.locator('#flight-paths-elevation').inputValue(),'130');
      await click('land');
      assert.equal(await page.locator('#flight-paths-elevation').inputValue(),'0');
      await click('confirm');
      assert.equal(await page.evaluate(()=>example.commits.at(-1).land),true);
      await page.evaluate(()=>{example.api.openPlanner(example.token);});
      await click('pick');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator(panel).count(),1);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator(panel).count(),0);
      assert.equal(await page.locator('.flight-paths-route-overlay').count(),0);
    }
    assert.deepEqual(errors,[]);
  } catch (e) {
    await page.screenshot({path:path.join(output,'failure-'+lang+'.png')}).catch(()=>{});
    console.error(await page.locator(panel).allTextContents());
    throw e;
  } finally { await page.close(); }
}

async function main() {
  fs.mkdirSync(output,{recursive:true});
  const server=http.createServer(serve);
  let browser;
  try {
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
    const url='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch({channel:'chrome',headless:true,args:['--no-sandbox']});
    for(const lang of ['cn','en']) await review(browser,url,lang);
    await require('./settings-review.cjs')({browser,url,output,startFixture});
    console.log('Planner fixture passed for Chinese and English.');
  } finally {
    await browser?.close();
    server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
