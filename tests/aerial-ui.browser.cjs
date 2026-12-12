// Optional browser regression suite. Run with node tests/aerial-ui.browser.cjs.
// Dev dependencies: playwright, handlebars and @fortawesome/fontawesome-free.
// No Foundry installation, active server, account or game data needed.
const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const {chromium} = require("playwright");
const root = path.resolve(__dirname,"..");
const fonts = process.env.FP_FONT_ROOT || path.dirname(path.dirname(require.resolve("@fortawesome/fontawesome-free/css/all.min.css")));
const documentHTML = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/font/css/all.min.css">
<link rel="stylesheet" href="/styles/flight.css">
<link rel="stylesheet" href="/styles/settings.css">
<link rel="stylesheet" href="/styles/aerial.css">
<style>*{box-sizing:border-box}.application{display:flex;flex-direction:column;position:fixed;top:10px;right:12px}</style>
<canvas id="board" width="1500" height="950"></canvas>`;

async function boot(template) {
  const {installAerialUI}=await import("/scripts/aerial-ui.mjs");
  const {installPlanner}=await import("/scripts/planner.mjs");
  const {registerSettingsMenu}=await import("/scripts/settings.mjs");
  const {normalizeAppearance,WING_STYLES}=await import("/scripts/appearance.mjs");
  const handlers=new Map();
  globalThis.Hooks={
    on(key,fn){if(!handlers.has(key))handlers.set(key,[]); handlers.get(key).push(fn);},
    call(key){for(const fn of handlers.get(key)??[])fn();}
  };
  const A={document:{id:"A",name:"赤龙",elevation:25,x:70,y:340,getCenterPoint:p=>p},visible:true};
  const B={document:{id:"B",name:"银龙",elevation:30},visible:true,center:{x:210,y:340}};
  const hidden={document:{id:"C",name:"Secret",elevation:25},visible:false};
  const config={enabled:true,auto:true,source:"auto",minGap:3000,maxGap:7000,minLag:120,maxLag:280,cooldown:20000,cinematic:false,impact:true};
  const prefs={mode:"full",strength:.7,sound:false,camera:false,shake:false,shadow:true,turn:true,intensity:.35};
  const data={appearanceLibrary:[],wingMotion:"animate",distanceMode:"euclidean",motionMode:"rhythm",groundElevation:0};
  globalThis.game={i18n:{lang:"zh"},user:{isGM:true,targets:new Set([B,hidden])},settings:{
    settings:new Map(),get:(_,k)=>data[k]??(k.startsWith("motion")?1:false),register(){},registerMenu(){}
  }};
  globalThis.canvas={tokens:{controlled:[A]},scene:{grid:{size:80,distance:5,units:"ft"},getFlag(){}},clientCoordinatesFromCanvas:p=>p};
  globalThis.ui={notifications:{warn(message){throw Error(message);}}};
  class Application {
    tabGroups={};
    async render(){
      const context=await this._prepareContext();
      this.element=document.createElement("form");
      this.element.className="application flight-paths-settings";
      this.element.innerHTML='<div class="window-content">'+Handlebars.compile(template)(context)+'</div>';
      document.body.append(this.element);
      this._onRender();
      globalThis.app=this;
    }
    changeTab(){}
    _onRender(){}
  }
  globalThis.foundry={applications:{api:{ApplicationV2:Application,HandlebarsApplicationMixin:x=>x}},utils:{deepClone:v=>structuredClone(v)}};
  const calls=[];
  let linked=false, primary=false, focused=false;
  const api={
    getPrefs:()=>({...config,...prefs}),getConfig:()=>({...config}),source:()=>"system",
    stats:()=>({pairs:1,cues:0,requests:0,renderers:1}),visible:t=>t.visible,
    relations:()=>linked?[{other:B,pair:{a:"A",b:"B",primary,rev:1},focused}]:[],
    inspect(a,b){if(!b.visible)throw Error("Inspected hidden token");return {ok:true,delta:5,distance:7.1,canPropose:true};},
    engage(){linked=true;calls.push("engage");},end(a,b,{ban}){linked=false;calls.push("end:"+ban);},
    play:(a,b,kind,opts)=>calls.push(["play",kind,opts.force]),
    pin:()=>primary=!primary,focus:()=>focused=!focused,skip:()=>calls.push("skip"),
    reset(){linked=false;calls.push("reset");},
    savePrefs(opts){calls.push(opts); Object.assign(prefs,opts);},
    saveConfig(opts){calls.push(opts);Object.assign(config,opts);}
  };
  installAerialUI(api);
  registerSettingsMenu({moduleId:"flight-paths",styles:WING_STYLES,normalizeAppearance,aerial:api});
  const planner=installPlanner({aerial:api,canOpen:()=>true,isAirborne:()=>true,
    preview:()=>({spent:0,cost:0,remaining:60,available:60,speed:60}),commit(){throw Error("Unexpected flight");}});
  function openPlan(gm,lang,width,font) {
    game.i18n.lang=lang;
    game.user.isGM=gm;
    document.documentElement.style.fontSize=font+"px";
    planner.openPlanner(A);
    document.querySelector(".flight-paths-planner").style.width=width+"px";
  }
  Object.assign(globalThis,{B,api,calls,openPlan});
  openPlan(true,"zh",414,16);
}

async function verify(page) {
  const action=k=>page.locator("[data-aerial-action="+k+"]");
  const drawer=page.locator("[data-flight-action=aerial]");
  assert.ok((await page.locator(".flight-paths-planner").boundingBox()).x>250);
  assert.equal(await drawer.getAttribute("aria-expanded"),"false");
  await drawer.click();
  assert.equal(await page.locator("[data-aerial-target] option").count(),1);
  assert.equal(await page.locator("[data-aerial-target]").textContent(),"银龙");
  assert.match(await drawer.textContent(),/高差 \+5 ft/);
  await page.selectOption("[data-aerial-outcome]","crit");
  await action("play").click();
  assert.deepEqual(await page.evaluate(()=>calls),[["play","crit",false]]);
  assert.equal(await action("end").isHidden(),true);
  await action("engage").click();
  for(const k of ["focus","pin"]) {
    await action(k).click();
    assert.equal(await action(k).getAttribute("aria-pressed"),"true");
  }
  await page.check("[data-air=ban]");
  await action("end").click();
  assert.deepEqual(await page.evaluate(()=>calls.slice(-2)),["engage","end:true"]);
  await page.evaluate(()=>{B.visible=false;Hooks.call("refreshTokenVisibility");});
  assert.equal(await page.locator("[data-aerial-target] option").count(),0);
  assert.equal((await page.locator("[data-aerial]").textContent()).includes("银龙"),false);
  await page.evaluate(()=>{B.visible=true;Hooks.call("targetToken");});
  await page.click("[data-air=diagnostics] summary");
  await action("reset").click();
  assert.equal(await action("confirm").isVisible(),true);
  await page.keyboard.press("Escape");
  assert.equal(await action("confirm").isVisible(),false);
  await page.keyboard.press("Escape");
  assert.equal(await drawer.getAttribute("aria-expanded"),"false");
  await drawer.click();
  await action("static").click();
  await action("static").click();
  await action("skip").click();
  assert.deepEqual(await page.evaluate(()=>calls.slice(-3)),[{mode:"static"},{mode:"full"},"skip"]);
  await action("settings").click();
  await page.click("[data-air-preview]");
  assert.equal(await page.locator("[data-air-preview] span").textContent(),"停止");
  await page.click("[data-air-preview]");
  assert.equal(await page.locator("[data-air-preview] span").textContent(),"本机试播");
  await page.evaluate(()=>app._aerial.prepareSave()());
  assert.equal(await page.evaluate(()=>calls.length),6);
  await page.click("[data-aerial-settings] details summary");
  await page.fill("[data-pref=minGap]","10");
  await assert.rejects(page.evaluate(()=>app._aerial.prepareSave()),/下限不得高于上限/);
  await page.fill("[data-pref=minGap]","2");
  await page.fill("[data-pref=strength]","99");
  await page.evaluate(()=>app._aerial.prepareSave()());
  assert.deepEqual(await page.evaluate(()=>calls.slice(-2)),[{minGap:2000},{strength:.99}]);
  await page.evaluate(()=>{app._dispose();app.element.remove();});
  for(const lang of ["zh","en"]) {
    await page.evaluate(lang=>openPlan(false,lang,320,24),lang);
    await drawer.click();
    assert.equal(await action("play").count(),0);
    await action("engage").click();
    await action("focus").click();
    await page.evaluate(()=>document.fonts.ready);
    const defects=await page.evaluate(()=>[...document.querySelectorAll(".fp-aerial button,.flight-paths-tools button,.flight-paths-primary")]
      .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.textContent));
    assert.deepEqual(defects,[]);
    await action("end").click();
  }
  await action("settings").click();
  await page.waitForSelector("[data-pref=mode]");
  assert.equal(await page.locator("[data-pref=enabled]").count(),0);
  await page.evaluate(()=>{
    app._dispose();app.element.remove();
    api.inspect=()=>({ok:false,canForce:true});
    openPlan(true,"zh",414,16);
  });
  await drawer.click();
  assert.equal(await action("engage").isDisabled(),true);
  assert.equal(await action("play").isDisabled(),true);
  await page.check("[data-air=force]");
  await action("play").click();
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),["play","clash",true]);
}

async function main() {
  const executablePath=process.env.CHROMIUM_EXECUTABLE_PATH || process.env.CHROME_PATH;
  const browser=executablePath?await chromium.launch({executablePath}):
    await chromium.launch({channel:"chrome"}).catch(()=>chromium.launch());
  try {
    const page=await browser.newPage({viewport:{width:1520,height:960}});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",async route=>{
      const {pathname}=new URL(route.request().url());
      if(pathname==="/")return route.fulfill({contentType:"text/html",body:documentHTML});
      const font=pathname.startsWith("/font/");
      if(!font && !/^\/(scripts|styles|assets)\//.test(pathname))return route.abort();
      const file=path.join(font?fonts:root,font?pathname.slice(6):pathname);
      await route.fulfill({path:file,contentType:file.endsWith(".mjs")?"text/javascript":undefined});
    });
    await page.goto("http://fixture.invalid/");
    await page.addScriptTag({path:require.resolve("handlebars/dist/handlebars.min.js")});
    await page.evaluate(boot,readFileSync(path.join(root,"templates/settings.hbs"),"utf8"));
    await verify(page);
    assert.deepEqual(errors,[]);
    console.log("Aerial HUD and settings browser checks passed.");
  } finally {await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
