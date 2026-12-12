import {samplePair} from "./aerial-choreography.mjs";

const messages = {
  title:["空中交战","Aerial combat"], choose:["先选中一个可见的空中目标。","Target a visible airborne creature first."],
  idle:["未接敌","No engagement"], ready:["可以接敌","In reach"], check:["待核实","Check contact"],
  engaged:["缠斗中","Engaged"], press:["我方施压","Pressing"], evade:["对方施压","Defending"],
  target:["对手","Opponent"], height:["对手高度","Their height"], delta:["高差","Δ height"], distance:["距离","Distance"],
  engage:["建立缠斗","Engage"], end:["结束缠斗","Disengage"], ask:["申请缠斗","Request engagement"],
  release:["申请结束","Request release"], paused:["游戏暂停中","Game paused"],
  force:["我已核实敌对、距离和接触条件","I verified hostility, range and contact"],
  ban:["本场不再自动配对","Block automatic pairing for this combat"],
  pin:["设为主配对","Pin this pair"], unpin:["取消主配对","Unpin pair"],
  focus:["设为主对手","Focus opponent"], unfocus:["取消聚焦","Clear focus"],
  skip:["跳过演出","Skip cue"], freeze:["本机静止","Stay still"], resume:["恢复动态","Resume motion"],
  options:["空中交战设置","Aerial combat settings"], local:["本机","Local"],
  action:["演出类型","Cue"], play:["仅演出一次","Play once"],
  cueHint:["只播放动作，不建立关系或结算伤害。","Visual cue only. No new engagement or damage."],
  diagnostics:["交战诊断","Diagnostics"], pairs:["配对","Pairs"], cues:["演出","Cues"], requests:["申请","Requests"],
  renderers:["绘制中","Rendered"], reset:["清空本场交战","Reset combat"], confirm:["确认清空","Confirm reset"], cancel:["取消","Cancel"],
  warning:["将结束本场全部缠斗，同时清除禁配。","This ends all engagements and clears all pairing blocks in this combat."],
  unavailable:["GM 已关闭空中交战。","Aerial combat is disabled by the GM."],
  failed:["操作未完成，请重新确认目标。","Action failed. Check the target."],
  missed:["当前目标已改变。","Your target has changed."],
  clash:["正面交锋","Clash"], miss:["未中 · 侧让","Miss · evade"], hit:["命中 · 卸力","Hit · recoil"],
  crit:["暴击 · 重击","Critical hit"], absorb:["零伤害 · 抵消","No damage · absorb"],
  flyby:["高速交错","Flyby"], dive:["俯冲与爬升","Dive and climb"], grapple:["擒抱","Grapple"],
  intercept:["拦截","Intercept"], stagger:["目标失衡","Stagger target"], fall:["目标坠落","Target falls"],
  recover:["目标复稳","Target recovers"], auto:["自动选择","Automatic"], manual:["仅手动","Manual only"],
  system:["D&D 5e","D&D 5e"], midi:["Midi-QOL","Midi-QOL"], off:["关闭","Off"], static:["静态","Static"],
  full:["标准","Standard"], reduced:["减弱","Reduced"], automatic:["有效近战后自动建立","After verified melee"],
  rules:["世界规则","World rules"], enabled:["交战方式","Engagements"], source:["判定来源","Result source"],
  current:["当前生效","Active now"], fallback:["没有可用的公开结果，当前仅支持手动演出。","No public result source is available. Use manual cues."],
  automaticHint:["自动模式只接受已确认的公开近战结果。选中目标不会触发交战。","Automatic pairing requires a confirmed public melee result. Targeting alone has no effect."],
  timing:["动作节奏","Choreography"], minGap:["最短间隔（秒）","Min gap (s)"], maxGap:["最长间隔（秒）","Max gap (s)"],
  minLag:["最短回应（毫秒）","Min response (ms)"], maxLag:["最长回应（毫秒）","Max response (ms)"],
  cooldown:["强动作冷却（秒）","Cooldown (s)"], invalid:["请填写范围内的数值。","Enter a value in range."],
  order:["下限不得高于上限。","Minimum must not exceed maximum."],
  cinematic:["使用长版交锋演出","Use extended clash cues"], impact:["启用接触特效","Show impact effects"],
  personal:["本机观看","On this device"], mode:["观看模式","Display"], strength:["动态强度（%）","Motion (%)"],
  turn:["身体转向","Body rotation"], shadow:["地面投影","Ground shadows"], sound:["接触音效","Impact sounds"],
  intensity:["接触音量（%）","Volume (%)"], camera:["自动推镜","Zoom in"], shake:["镜头震动","Camera shake"],
  cameraHint:["镜头效果仅用于标准模式的长版演出。静态与关闭保留基础飞行。","Camera effects require Standard mode and extended cues. Static and Off preserve ordinary flight."],
  preview:["本机试播","Local preview"], loop:["持续缠斗 · 30 秒","Duel · 30 s"], stop:["停止","Stop"],
  feint:["试探逼近","Feint"], rise:["争夺高度","Climb"], flank:["侧翼争位","Flank"], rest:["对峙","Standoff"],
  push:["压迫与反推","Counterpressure"], still:["当前模式不播放动态。","Motion is disabled in this mode."]
};
const labels = () => {
  const i = /^(zh|cn|tw)(?:$|[-_])/i.test(game.i18n.lang) ? 0 : 1;
  return Object.fromEntries(Object.entries(messages).map(([key,pair])=>[key,pair[i]]));
};
const kinds = ["clash","miss","hit","crit","absorb","flyby","dive","grapple","intercept","stagger","fall","recover"];
const options = (keys,t) => keys.map(key=>`<option value="${key}">${t[key]}</option>`).join("");
const icon = name => `<i class="fa-solid fa-${name}" aria-hidden="true"></i>`;
const button = (key,label,name) =>
  `<button type="button" data-aerial-action="${key}">${name?icon(name):""}<span>${label}</span></button>`;
const idOf = token => token?.document?.id;
const actualSource = api => {
  const config=api.getConfig();
  return !config.enabled ? "off" : config.auto ? api.source() : "manual";
};

function plannerHTML(t,gm) {
  return `
  <button type="button" data-flight-action="aerial" aria-controls="fp-aerial-drawer" aria-expanded="false">
    ${icon("dragon")}<strong>${t.title}</strong><span data-air="summary"></span>${icon("chevron-down")}
  </button>
  <div id="fp-aerial-drawer" hidden>
    <p data-air="hint"></p>
    <div data-air="pair">
      <div class="fp-air-line">
        <label><span>${t.target}</span><select data-aerial-target></select></label>
        <b data-air="state" role="status"></b>
      </div>
      <dl class="flight-paths-summary">
        ${["height","delta","distance"].map(key=>`<div><dt>${t[key]}</dt><dd data-air="${key}"></dd></div>`).join("")}
      </dl>
      <p data-air="reason"></p>
      ${gm?`
        <label class="fp-air-check"><input type="checkbox" data-air="force">${t.force}</label>
        <label class="fp-air-check"><input type="checkbox" data-air="ban">${t.ban}</label>`:""}
      <div class="fp-air-actions">
        ${button("engage",gm?t.engage:t.ask,"link")}${button("end",gm?t.end:t.release,"link-slash")}
        ${button("focus",t.focus,"crosshairs")}${gm?button("pin",t.pin,"thumbtack"):""}
      </div>
      ${gm?`
      <div class="fp-air-actions fp-air-cue">
        <select data-aerial-outcome aria-label="${t.action}">${options(kinds,t)}</select>
        ${button("play",t.play,"play")}
      </div>
      <p>${t.cueHint}</p>`:""}
    </div>
    <div class="fp-air-actions fp-air-local">
      ${button("static",t.freeze,"pause")}${button("skip",t.skip,"forward-step")}
      <button type="button" data-aerial-action="settings" aria-label="${t.options}" title="${t.options}">${icon("gear")}<span hidden>${t.options}</span></button>
    </div>
    ${gm?`
    <details data-air="diagnostics">
      <summary>${t.diagnostics}</summary>
      <p data-air="stats"></p>
      ${button("reset",t.reset)}
      <div data-air="confirm" hidden>
        <p>${t.warning}</p>
        <div class="fp-air-actions">${button("cancel",t.cancel)}${button("confirm",t.confirm)}</div>
      </div>
    </details>`:""}
  </div>`;
}

function mountPlanner(api,root,token,{signal,measure,onOpen},session) {
  const t=labels(), gm=game.user.isGM && game.user.isActiveGM!==false;
  root.innerHTML=plannerHTML(t,gm);
  const get=key=>root.querySelector(`[data-air="${key}"]`);
  const act=key=>root.querySelector(`[data-aerial-action="${key}"]`);
  const disclosure=root.querySelector("[data-flight-action=aerial]");
  const drawer=root.querySelector("#fp-aerial-drawer"), target=root.querySelector("[data-aerial-target]");
  const listen=(node,type,fn)=>node?.addEventListener(type,fn,{signal});
  const write=(key,text)=>{
    const node=get(key);
    if(node.textContent!==text) node.textContent=text;
    node.hidden=!text;
  };
  const toggle=(key,active,off,on)=>{
    const b=act(key);
    const label=b.querySelector("span"), next=active?on:off;
    if(label.textContent!==next)label.textContent=next;
    b.setAttribute("aria-pressed",String(active));
  };
  let selected, lastTargets, lastOptions, lastPair, pending=false, busy=false;
  const visible=other=>other && other!==token && !other.isPreview && idOf(other) && api.visible(other);
  function candidates() {
    if(!api.visible(token)) return {items:new Map(), targets:[], relations:[]};
    const targets=[...(game.user.targets??[])].filter(visible);
    const relations=api.relations(token).filter(r=>visible(r.other));
    const items=new Map([...targets,...relations.map(r=>r.other)].map(o=>[idOf(o),o]));
    return {items,targets,relations};
  }

  function resetConfirm(show=false) {
    if(!gm) return;
    get("confirm").hidden=!show;
    act("reset").hidden=show;
  }
  function render() {
    if(signal.aborted) return;
    const config=api.getConfig(), prefs=api.getPrefs();
    root.hidden=!game.user.isGM && !config.enabled;
    const {items,targets,relations}=config.enabled?candidates():{items:new Map(),targets:[],relations:[]};
    const ids=targets.map(idOf);
    if(!items.has(selected) || ids.some(id=>!lastTargets?.includes(id))) {
      selected=ids.find(id=>!lastTargets?.includes(id)) ?? ids[0] ??
        idOf(relations.find(r=>r.focused)?.other) ?? idOf(relations.find(r=>r.pair.primary)?.other) ??
        items.keys().next().value;
    }
    lastTargets=ids;
    const other=items.get(selected), relation=relations.find(r=>idOf(r.other)===selected);
    const pair=relation?.pair;
    const signature=JSON.stringify([selected,pair?.rev]);
    if(lastPair!==signature) {
      lastPair=signature;
      if(gm) {get("force").checked=false;get("ban").checked=false;}
      resetConfirm();
    }
    const choices=[...items].map(([id,o],i)=>{
      // Tokens whose nameplates are private still need distinguishable choices.
      const permitted=gm || o.document.isOwner || o.nameplate?.visible;
      const name=permitted && (o.name ?? o.document.name) || t.target+" "+(i+1);
      return [id,name];
    });
    const key=JSON.stringify(choices);
    if(key!==lastOptions) {
      target.replaceChildren(...choices.map(([id,name])=>new Option(name,id)));
      lastOptions=key;
    }
    if(selected && target.value!==selected)target.value=selected;
    const name=target.selectedOptions[0]?.textContent;
    const signed=n=>(n>0?"+":"")+measure(n);
    const z=other?.document.elevation, delta=z-token.document.elevation;
    root.classList.toggle("fp-air-linked",!!pair);
    const state=pair ? pair.oneWay ? pair.oneWay===idOf(token)?t.press:t.evade : t.engaged : t.idle;
    const summary=!config.enabled?t.off:other?[pair?state:"",name,Number.isFinite(delta)?t.delta+" "+signed(delta):""].filter(Boolean).join(" · "):state;
    write("summary",summary);
    disclosure.title=summary;
    if(drawer.hidden && other) return;

    const info=other?api.inspect(token,other):null;
    write("hint",!config.enabled?t.unavailable:!other?t.choose:"");
    get("pair").hidden=!other;
    const pressure=info?.oneWay && (info.oneWay===idOf(token)?t.press:t.evade);
    write("state",pair?state:info?.ok?pressure||t.ready:t.check);
    write("height",measure(z));
    write("delta",signed(delta));
    write("distance",measure(info?.distance));
    write("reason",game.paused?t.paused:info?.ok?"":info?.reason ?? "");
    for(const control of drawer.querySelectorAll("button,select,input")) control.disabled=pending || busy;
    disclosure.disabled=busy;
    const force=gm && !pair && !info?.ok && !!info?.canForce;
    if(gm) {
      get("force").parentElement.hidden=!force;
      if(!force)get("force").checked=false;
      get("ban").parentElement.hidden=!pair;
      act("pin").hidden=!pair;
      act("play").disabled ||= game.paused || (!info?.ok && !(force && get("force").checked));
      toggle("pin",pair?.primary,t.pin,t.unpin);
      get("diagnostics").hidden=!config.enabled;
      if(get("diagnostics").open) {
        const stats=api.stats();
        write("stats",[t[actualSource(api)],t[stats.quality],...["pairs","cues","renderers","requests"].map(k=>t[k]+" "+(stats[k]??0))].filter(Boolean).join(" · "));
      }
    }
    act("engage").hidden=!!pair;
    act("engage").disabled ||= game.paused || (gm ? !info?.ok && !(force && get("force").checked) : !info?.canPropose);
    act("end").hidden=act("focus").hidden=!pair;
    toggle("focus",relation?.focused,t.focus,t.unfocus);
    act("static").hidden=act("skip").hidden=!config.enabled;
    act("static").disabled ||= prefs.mode==="off";
    toggle("static",prefs.mode==="static",prefs.mode==="off"?t.local+" · "+t.off:t.freeze,t.resume);
    act("static").title=t.local+" · "+t[prefs.mode];
    act("settings").hidden=!api.openSettings;
    act("settings").querySelector("span").hidden=config.enabled;
  }
  function collapse() {
    if(drawer.hidden) return false;
    if(gm && !get("confirm").hidden) {resetConfirm();act("reset").focus();return true;}
    drawer.hidden=true;
    disclosure.setAttribute("aria-expanded","false");
    disclosure.focus({preventScroll:true});
    return true;
  }
  listen(disclosure,"click",()=>{
    if(!drawer.hidden) return collapse();
    onOpen();
    drawer.hidden=false;
    disclosure.setAttribute("aria-expanded","true");
    render();
    drawer.scrollIntoView({block:"nearest"});
  });
  listen(target,"change",()=>{selected=target.value;render();});
  listen(get("force"),"change",render);
  listen(get("diagnostics"),"toggle",()=>{resetConfirm();render();});
  listen(root,"click",async event=>{
    const b=event.target.closest("[data-aerial-action]");
    if(!b || b.disabled || pending || busy)return;
    const action=b.dataset.aerialAction;
    if(action==="reset" || action==="cancel")return resetConfirm(action==="reset");
    const other=candidates().items.get(selected);
    if(["engage","end","play","pin","focus"].includes(action) && !other) {
      render();return ui.notifications.warn(t.missed);
    }
    pending=true;
    try {
      render();
      switch(action) {
        case "settings": await api.openSettings();break;
        case "engage": await api.engage(token,other,{force:gm && get("force").checked});break;
        case "end": await api.end(token,other,{ban:gm && get("ban").checked});break;
        case "pin": if(gm)await api.pin(token,other);break;
        case "play": if(gm)await api.play(token,other,root.querySelector("[data-aerial-outcome]").value,{
          cinematic:api.getConfig().cinematic,force:get("force").checked
        });break;
        case "focus": await api.focus(token,other);break;
        case "skip": api.skip();break;
        case "confirm": if(gm && !get("confirm").hidden){resetConfirm();await api.reset();}break;
        case "static": {
          const mode=api.getPrefs().mode;
          if(mode!=="static")session.previousMode=mode;
          await api.savePrefs({mode:mode==="static"?session.previousMode:"static"});
          break;
        }
      }
    } catch(error) {
      ui.notifications.warn(error.message || t.failed);
    } finally {
      pending=false;
      render();
    }
  });
  const refresh=()=>{
    try {render();}
    catch(err) {
      // A missing canvas or interrupted scene transition must not prevent flight planning.
      root.hidden=true;
      console.warn("flight-paths | aerial HUD",err);
    }
  };
  refresh();
  return {collapse,refresh,opponent:()=>selected && candidates().items.get(selected),setBusy(value){
    if(busy===value)return;
    busy=disclosure.disabled=value;
    refresh();
  }};
}

const bounds={minGap:[2,15,1000],maxGap:[2,15,1000],minLag:[80,450,1],maxLag:[80,450,1],
  cooldown:[5,120,1000],strength:[0,100,.01],intensity:[0,100,.01]};

function settingsHTML(t,gm) {
  const select=(key,values)=>`<label class="flight-settings-single"><span>${t[key]}</span>
    <select data-pref="${key}">${options(values,t)}</select></label>`;
  const input=key=>{
    const [min,max,scale]=bounds[key];
    return `<label><span>${t[key]}</span><input type="number" data-pref="${key}"
      min="${min}" max="${max}" step="${scale===1000 ? .1 : 1}" required></label>`;
  };
  const flags=keys=>`<div class="fp-air-flags">${keys.map(key=>`<label class="flight-settings-flag">
    <input type="checkbox" data-pref="${key}"><span>${t[key]}</span></label>`).join("")}</div>`;
  const emblem=type=>`<div class="fp-air-emblem fp-air-${type}" data-emblem>
    <span class="fp-air-wing"></span><span class="fp-air-wing"></span>
    <span class="fp-air-seal">${icon("dragon")}</span></div>`;
  return `
    <div class="flight-settings-showcase fp-air-showcase">
      <div class="fp-air-stage" aria-hidden="true">
        ${emblem("red")}<span class="fp-air-spark"></span>${emblem("silver")}
      </div>
      <small data-air-label>${t.rest}</small>
    </div>
    <div class="flight-settings-line">
      <select aria-label="${t.action}" data-air-demo>${options(["loop",...kinds],t)}</select>
      <button type="button" data-air-preview>${icon("play")}<span>${t.preview}</span></button>
    </div>
    ${gm?`
      <h3>${icon("scale-balanced")}${t.rules}<small data-air-source></small></h3>
      ${select("enabled",["off","manual","automatic"])}
      ${select("source",["auto","system","midi","manual"])}
      <p class="hint" data-air-fallback></p>
      ${flags(["cinematic","impact"])}
      <details>
        <summary>${t.timing}</summary>
        <div class="flight-settings-grid">
          ${["minGap","maxGap","cooldown","minLag","maxLag"].map(input).join("")}
        </div>
      </details>`:""}
    <h3>${icon("eye")}${t.personal}</h3>
    ${select("mode",["full","reduced","static","off"])}
    <div class="flight-settings-pair">${input("strength")}${input("intensity")}</div>
    ${flags(["turn","shadow","sound","camera","shake"])}
    <p class="hint">${t.cameraHint}</p>`;
}

// A pair of heraldic seals, independent from the canvas, game clock and event stream.
// The shared sampler drives the same wing hinges, displacement and timing as the board.
function previewStage(root,t,read,signal) {
  const stage=root.querySelector(".fp-air-stage");
  const emblems=[...stage.querySelectorAll("[data-emblem]")];
  const spark=stage.querySelector(".fp-air-spark"), label=root.querySelector("[data-air-label]");
  const demo=root.querySelector("[data-air-demo]"), control=root.querySelector("[data-air-preview]");
  const pair={a:"A",b:"B",since:0,seed:43};
  const looks={a:{style:"demon",preset:"heavy",size:2},b:{style:"bird",preset:"light",size:1}};
  let frame;
  function stop() {
    cancelAnimationFrame(frame);
    frame=null;
    for(const emblem of emblems) emblem.removeAttribute("style");
    spark.style.opacity=0;
    label.textContent=t.rest;
    control.querySelector("span").textContent=t.preview;
    control.querySelector("i").className="fa-solid fa-play";
  }
  function play() {
    if(frame)return stop();
    const prefs=read(), start=performance.now();
    if(!prefs.strength || ["off","static"].includes(prefs.mode)) {
      label.textContent=t.still;
      return;
    }
    const reduced=prefs.mode==="reduced" || game.settings?.get("flight-paths","reduceMotion")
      || globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const strength=prefs.strength*(reduced ? .3 : 1);
    const duration=demo.value==="loop"?30000:prefs.cinematic?2200:kinds.indexOf(demo.value)<5?780:1400;
    const cue=demo.value==="loop"?null:{...pair,kind:demo.value,duration,at:0};
    control.querySelector("span").textContent=t.stop;
    control.querySelector("i").className="fa-solid fa-stop";
    function tick(now) {
      const elapsed=now-start;
      if(elapsed>=duration || !root.classList.contains("active") || !stage.isConnected || document.hidden)return stop();
      const {a,b,phase,fx}=samplePair(pair,cue,elapsed,prefs,looks);
      [a,b].forEach((pose,i)=>{
        const style=emblems[i].style;
        const tilt=prefs.turn?pose.tilt*strength:0;
        style.transform=`translate(${pose.x*strength*12}%,${pose.y*strength*12}%) rotate(${tilt}rad) scale(${1+(pose.scale-1)*strength})`;
        const beat=.04*Math.sin(elapsed/(i?195:304)+i);
        style.setProperty("--flap",(pose.flap+beat)*strength+"rad");
        style.setProperty("--spread",1+(pose.spread-1)*strength);
      });
      spark.style.opacity=fx && !reduced?(1-fx.t)**2:0;
      spark.style.transform=fx?`scale(${(.5+fx.t*1.8)*(fx.critical?1.3:1)})`:"";
      const caption=phase==="idle"?t.rest:phase==="press"?t.push:t[phase];
      if(label.textContent!==caption)label.textContent=caption;
      frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
  }
  control.addEventListener("click",play,{signal});
  root.addEventListener("input",stop,{signal});
  signal.addEventListener("abort",stop,{once:true});
}

function mountSettings(api,root,invalid) {
  const gm=game.user.isGM,t=labels(), controller=new AbortController();
  const config=api.getConfig(), prefs=api.getPrefs();
  const initial={...config,...prefs,enabled:!config.enabled?"off":config.auto?"automatic":"manual"};
  root.innerHTML=settingsHTML(t,gm);
  const fields=Object.fromEntries([...root.querySelectorAll("[data-pref]")].map(node=>[node.dataset.pref,node]));
  for(const [key,input] of Object.entries(fields)) {
    if(input.type==="checkbox")input.checked=initial[key];
    else if(bounds[key])input.value=Number((initial[key]/bounds[key][2]).toFixed(3));
    else input.value=initial[key];
  }
  function read(strict=false) {
    const values={...initial};
    for(const [key,input] of Object.entries(fields)) {
      if(bounds[key]) {
        const [min,max,scale]=bounds[key], value=input.valueAsNumber;
        if(!Number.isFinite(value) || value<min || value>max) {
          if(strict)invalid(input,`${t.invalid} ${min} – ${max}`);
          continue;
        }
        values[key]=Math.round(value*scale*1000)/1000;
      } else values[key]=input.type==="checkbox"?input.checked:input.value;
    }
    if(gm && strict) {
      if(values.minGap>values.maxGap)invalid(fields.minGap,t.order);
      if(values.minLag>values.maxLag)invalid(fields.minLag,t.order);
    }
    return values;
  }
  if(gm) {
    const updateSource=()=>{
      const resolved=actualSource(api);
      root.querySelector("[data-air-source]").textContent=t.current+" · "+t[resolved];
      fields.source.closest("label").hidden=fields.enabled.value!=="automatic";
      const hint=root.querySelector("[data-air-fallback]");
      hint.hidden=fields.enabled.value!=="automatic";
      hint.textContent=config.enabled && config.auto && resolved==="manual" && fields.source.value===config.source?t.fallback:t.automaticHint;
    };
    updateSource();
    root.addEventListener("change",updateSource,{signal:controller.signal});
  }
  previewStage(root,t,read,controller.signal);
  return {
    destroy(){controller.abort();},
    prepareSave() {
      const values=read(true), world={}, client={};
      for(const key of Object.keys(fields)) {
        if(initial[key]===values[key])continue;
        if(key==="enabled") {
          world.enabled=values.enabled!=="off";
          world.auto=values.enabled==="automatic";
        } else if(Object.hasOwn(config,key))world[key]=values[key];
        else client[key]=values[key];
      }
      return async ()=>{
        if(game.user.isGM && Object.keys(world).length)await api.saveConfig(world);
        if(Object.keys(client).length)await api.savePrefs(client);
      };
    }
  };
}

export function installAerialUI(api) {
  let active;
  const session={previousMode:"full"};
  api.mountPlanner=(root,token,opts)=>{
    const ui=mountPlanner(api,root,token,opts,session);
    active=ui;
    opts.signal.addEventListener("abort",()=>{if(active===ui)active=null;},{once:true});
    return ui;
  };
  api.mountSettings=(root,invalid)=>mountSettings(api,root,invalid);
  const refresh=()=>active?.refresh();
  const hooks=["flightPathsAerialChanged","targetToken","updateToken","deleteToken","refreshTokenVisibility",
    "updateCombat","deleteCombat","updateSetting","updateActor","pauseGame"];
  const ids=hooks.map(name=>[name,Hooks.on(name,refresh)]);
  return {refresh,destroy(){active=null;for(const [name,id] of ids)Hooks.off(name,id);}};
}
