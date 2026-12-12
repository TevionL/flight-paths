'use strict';
// Playwright fixture for the real settings controller, template, profile and canvas preview.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function reviewSettings({browser,url,output,startFixture}){
 const page=await browser.newPage({viewport:{width:900,height:960},deviceScaleFactor:1.5});
 page.setDefaultTimeout(5000);
 const errors=[];
 page.on('pageerror',error=>{console.error(error);errors.push(error.message);});
 const template=fs.readFileSync(path.resolve(__dirname,'../templates/settings.hbs'),'utf8');
 try {
  await page.goto(url);
  await page.evaluate(startFixture,'cn');
  await page.addScriptTag({path:require.resolve('handlebars/dist/handlebars.min.js')});
  await page.addStyleTag({content:'.application{position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column}.window-header{display:flex;align-items:center;gap:10px}.window-title{flex:1;margin:0}.window-content{display:flex}#avatar,#hud{display:none}'});
  await page.evaluate(async source=>{
    const {registerMotionSettings}=await import('/scripts/motion.mjs');
    const {registerSettingsMenu}=await import('/scripts/settings.mjs');
    const {WING_STYLES,DEFAULT_APPEARANCE,normalizeAppearance}=await import('/scripts/appearance.mjs');
    const {getTokenAppearance}=await import('/scripts/flight.mjs');
    const markup=Handlebars.compile(source);
    const moduleId='flight-paths';
    const values={groundElevation:0,distanceMode:'euclidean',wingMotion:'animate',wingDefaults:DEFAULT_APPEARANCE};
    let Editor;
    canvas.scene.name='暮色庭院';
    canvas.scene.tokens=new Map([[example.token.id,example.token.document]]);
    game.settings={
      settings:new Map(),
      register(id,key,config){values[key]=config.default;this.settings.set(id+'.'+key,config);},
      registerMenu(id,key,config){Editor=config.type;},
      get:(id,key)=>values[key],set:async(id,key,value)=>{values[key]=value;}
    };
    class ApplicationV2 {
      constructor(options){this.id=options.id||this.constructor.DEFAULT_OPTIONS.id;this.tabGroups={};}
      _onRender(){}
      _onClose(){}
      async close(){await this._onClose({});this.element.remove();this.rendered=false;}
      changeTab(tab,group){
        this.tabGroups[group]=tab;
        for(const el of this.element.querySelectorAll('[data-tab]')){
          const active=el.dataset.tab===tab;
          el.classList.toggle('active',active);
          if (el.tagName==='BUTTON') el.setAttribute('aria-pressed',String(active));
        }
      }
      async render(){
        const config=this.constructor.DEFAULT_OPTIONS;
        const ctx=await this._prepareContext();
        const form=this.element=document.createElement(config.tag);
        form.id=this.id;
        form.classList.add('application',...config.classes);
        form.innerHTML='<header class="window-header"><i class="fa-solid fa-feather"></i><h2 class="window-title"></h2><i class="fa-solid fa-xmark"></i></header><section class="window-content standard-form">'+markup(ctx)+'</section>';
        form.querySelector('.window-title').textContent=this.title;
        form.addEventListener('click',e=>{
           const button=e.target.closest('[data-action]');
           if(!button)return;
           const {action,tab,group}=button.dataset;
           if(action==='tab')this.changeTab(tab,group);
           else config.actions[action]?.call(this,e,button);
        });
        form.addEventListener('submit',e=>{e.preventDefault();config.form.handler.call(this,e,form);});
        document.body.append(form);
        this.rendered=true;
        this._onRender(ctx,{});
        window.editor=this;
      }
    }
    foundry.applications={api:{ApplicationV2,HandlebarsApplicationMixin:Base=>Base}};
    registerMotionSettings(moduleId);
    const menu=registerSettingsMenu({moduleId,styles:WING_STYLES,getTokenAppearance,normalizeAppearance,
      setTokenAppearance:async (token,a)=>{window.savedAppearance=a;}});
    window.settingsFixture={menu,values,open:()=>new Editor().render()};
    await settingsFixture.open();
  },template);
  const q=selector=>page.locator(selector);
  const tab=id=>q('button[data-tab="'+id+'"]').click();
  const field=key=>q('[name="'+key+'"]');
  const snapshot=async name=>{
    await page.mouse.move(7,7);
    await page.evaluate(async()=>{document.activeElement.blur();await document.fonts.ready;});
    await page.waitForTimeout(350);
    const box=await q('.application').boundingBox();
    const clip={x:box.x-24,y:box.y-24,width:box.width+48,height:box.height+48};
    await page.screenshot({path:path.join(output,name+'.png'),clip});
  };
  assert.equal(await q('button[data-action=tab]').count(),4);
  await q('[data-action=addSurface]').click();
  assert.equal(await q('[data-surface]').count(),1);
  await q('[data-action=removeSurface]').click();
  await tab('motion');
  await field('motionMode').selectOption('force');
  await q('[data-sample]').selectOption('short');
  for(const [k,v] of Object.entries({motionCruiseSpeed:4,motionAcceleration:8,motionDeceleration:8}))await field(k).fill(String(v));
  assert.match(await q('[data-duration]').textContent(),/0\.707/);
  assert.ok(await q('[data-shares]').isHidden());
  await field('motionMode').selectOption('rhythm');
  await q('[data-sample]').selectOption('straight');
  for(const [k,v] of Object.entries({motionCruiseSpeed:5,motionAccelerationShare:20,motionCruiseShare:60,motionDecelerationShare:20}))await field(k).fill(String(v));
  assert.equal(parseFloat(await q('[data-duration]').textContent()),2);
  await q('[data-action=playCurve]').click();
  await snapshot('motion');
  await tab('wings');
  const preview=q('[data-wing-stage] canvas');
  await preview.waitFor();
  await field('wingStyle').selectOption('image');
  await q('[data-pair]').check();
  assert.ok(await q('[data-split]').isVisible());
  await q('[data-pair]').uncheck();
  await field('wingStyle').selectOption('angel');
  await field('preset').selectOption('float');
  await field('scale').fill('1.25');
  await q('.flight-settings-scroll').evaluate(el=>{el.scrollTop=0;});
  await snapshot('wings');
  assert.ok(await preview.evaluate(el=>el.width>0&&el.height>0&&el.getContext('2d').getImageData(0,0,el.width,el.height).data.some(x=>x)));
  await tab('display');
  await preview.waitFor({state:'detached'});
  await page.evaluate(async()=>{await editor.close();game.user.isGM=false;await settingsFixture.open();});
  assert.equal(await field('motionMode').count(),0);
  assert.equal(await field('wingStyle').count(),0);
  await field('quickFly').check();
  await q('.flight-settings-save').click();
  await q('.application').waitFor({state:'detached'});
  assert.ok(await page.evaluate(()=>settingsFixture.values.quickFly));
  await page.evaluate(async()=>{
    game.user.isGM=true;
    await settingsFixture.menu.configureWings(example.token);
  });
  await preview.waitFor();
  await field('wingStyle').selectOption('demon');
  await q('.flight-settings-save').click();
  await q('.application').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>savedAppearance.style),'demon');
  assert.deepEqual(errors,[]);
  console.log('GM controls, motion calculations, wing canvas, player preferences and token editor passed.');
 } catch(error) {
  await page.screenshot({path:path.join(output,'failure-settings.png')}).catch(()=>{});
  throw error;
 } finally { await page.close(); }
};
