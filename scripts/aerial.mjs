import {AerialModel} from "./aerial-model.mjs";
import {installAerialAdapter,verifyMidi} from "./aerial-adapter.mjs";
import {installAerialUI} from "./aerial-ui.mjs";
import {installAerialRenderer} from "./aerial-renderer.mjs";
import {createChannel} from "./aerial-network.mjs";
import {contactDistance,contactDirection,reachOf,inMotion,blocked,visibleHere,concealed} from "./aerial-space.mjs";

const ID="flight-paths";
const WORLD={enabled:true,auto:true,source:"auto",minGap:3000,maxGap:7000,minLag:120,maxLag:280,cooldown:20000,cinematic:false,impact:true};
const LOCAL={mode:"full",strength:.7,shadow:true,turn:true,sound:false,camera:false,shake:false,intensity:.35};
const bounds={minGap:[2000,15000],maxGap:[2000,15000],minLag:[80,450],maxLag:[80,450],cooldown:[5000,120000],strength:[0,1],intensity:[0,1]};
const options={mode:["full","reduced","static","off"],source:["auto","manual","midi","system"]};
function normalize(input,defaults) {
  const out={...defaults};
  for (const key in out) {
    const v=input?.[key];
    if (bounds[key] && Number.isFinite(v)) out[key]=Math.max(bounds[key][0],Math.min(bounds[key][1],v));
    else if (options[key]?.includes(v) || (typeof out[key]==="boolean" && typeof v==="boolean")) out[key]=v;
  }
  if (defaults===WORLD) {
    out.maxGap=Math.max(out.minGap,out.maxGap);
    out.maxLag=Math.max(out.minLag,out.maxLag);
  }
  return out;
}
const keyOf=(a,b)=>a<b?a+":"+b:b+":"+a;
const tr=(cn,en)=>/^(zh|cn)/iu.test(game.i18n.lang)?cn:en;
const error=()=>new Error(tr("当前无法进行此操作，请检查战斗状态、可见性和活动 GM。","Check combat, visibility and active GM."));
const get=id=>canvas.tokens?.get?.(id);
const server=()=>game.time.serverTime;
const chief=()=>game.user?.isActiveGM;
const owner=(t,user=game.user)=>user.isGM || !!t?.actor?.testUserPermission(user,"OWNER");
const same=(x,a,b)=>x && (x.a===a && x.b===b || x.a===b && x.b===a);
function living(t) {
  return t?.actor && !["dead","unconscious","incapacitated","petrified"].some(s=>t.actor.statuses?.has(s));
}
function context() {
  const c=game.combat;
  return canvas?.ready && c?.started && (!c.scene || c.scene.id===canvas.scene?.id) ? canvas.scene.id+"/"+c.id : null;
}
const escape=s=>String(s).replace(/[&<>"']/gu,x=>"&#"+x.codePointAt(0)+";");

export function installAerial({isAirborne,modeSpeed,getTokenAppearance}) {
  const model=new AerialModel(), pending=new Set(), overrides=new Map(), silent=new Set();
  let timer,renderer,session=null,authority=null,focus=null,offset=0,frozen=null,accepted=0,previousView="",ready=false;
  let world=WORLD,local=LOCAL;
  const now=()=> (frozen??server())-offset;
  const scope=()=>ready && world.enabled && session===context() && authority===game.users.activeGM?.id ? session:null;
  const prefs=()=>({...world,...local,mode:world.enabled?local.mode:"off"});
  const changed=()=>{renderer?.wake?.();Hooks.callAll("flightPathsAerialChanged");};
  const sync=()=>{changed();net.notify();};
  const visible=t=>visibleHere(t) && (game.user.isGM || !game.combat?.combatants.some(c=>c.tokenId===t.id && c.hidden));
  const view=()=>canvas.tokens.placeables.filter(t=>visible(t)&&isAirborne(t)).map(t=>t.id);
  function publicTo(t,user) {
    return !!t && !concealed(t) && isAirborne(t) && (user.isGM || t.document.disposition!==CONST.TOKEN_DISPOSITIONS.SECRET)
      && !game.combat?.combatants.some(c=>c.tokenId===t.id && c.hidden && !user.isGM);
  }
  const net=createChannel({scope,view,receive,
    exportView(ids,user,initial) {
      const state=model.dump(now(),id=>ids.has(id)&&publicTo(get(id),user));
      if (!user.isGM) state.bans=[];
      if (initial) state.cues=[];
      return {state,offset,frozen};
    },
    forget(){model.clear();focus=null;renderer?.reset();changed();},
    applyView(data) {
      if (!Number.isFinite(data.offset)) return;
      offset=data.offset;frozen=data.frozen;
      model.load(data.state);
      changed();
    }
  });

  function inspect(a,b,{reach,force=false}={}) {
    const base={ok:false,canPropose:false,canForce:false,oneWay:null,delta:null,distance:null};
    const fail=(cn,en)=>({...base,reason:tr(cn,en)});
    if (!world.enabled) return fail("请先在飞行设置中启用空中交战","Enable aerial combat in Flight settings");
    if (!visible(a)||!visible(b)||a===b||get(a.id)!==a||get(b.id)!==b) return fail("请选择两个可见的生物","Select two visible creatures");
    if (!scope() || !context() || ![a,b].every(t=>game.combat.combatants.some(c=>c.tokenId===t.id && !c.defeated && (game.user.isGM || !c.hidden)))) {
      return fail("双方须在同一场进行中的战斗内","Both must be in the active combat");
    }
    if (![a,b].every(t=>isAirborne(t)&&living(t)&&modeSpeed(t.document,"fly")>0)) return fail("双方须已起飞且能行动","Both must be airborne and able to act");
    if (inMotion(a)||inMotion(b)) return fail("等待实际移动结束","Wait for movement to settle");
    const coords=t=>({...t.document._source,width:t.document.width,height:t.document.height});
    const grid=canvas.scene.grid;
    const measured=contactDistance(coords(a),coords(b),grid);
    if (!measured) return fail("无法确认接敌距离","Unknown contact distance");
    Object.assign(base,measured);
    if (blocked(a,b)) return fail("两者之间存在阻挡","Contact is obstructed");
    const pair=model.get(a.id,b.id);
    const verified=overrides.get(pair?.key??keyOf(a.id,b.id));
    const stays=verified && (!verified.until || now()<verified.until) && measured.distance<=verified.distance+1e-6
      && verified.team===a.document.disposition*b.document.disposition;
    const can=contactDirection(a.id,b.id,measured.distance,reach??reachOf(a),reachOf(b));
    Object.assign(base,can);
    base.canPropose=owner(a) && !!game.users.activeGM && (chief() || game.user.hasPermission("QUERY_USER"));
    base.canForce=!!chief();
    if (!force && !stays) {
      if (a.document.disposition*b.document.disposition!==-1) return fail("需 GM 确认敌对关系","GM must confirm hostility");
      if (![0,1].includes(grid.type)) return fail("此网格需 GM 确认距离","GM must verify distance on this grid");
      if (!can.inReach) return fail("超出触及范围","Out of reach");
    }
    return {...base,ok:true,reason:can.oneWay?tr("单向压迫","One-way pressure"):tr("可交战","In reach")};
  }

  function reconcile() {
    if (!chief() || !scope()) return;
    for (const [key,v] of overrides) if (v.until && now()>=v.until) overrides.delete(key);
    const {pairs,cues}=model.dump(now());
    let dirty=false;
    for (const p of [...pairs,...cues]) {
      const a=get(p.a), b=get(p.b);
      if (inMotion(a)||inMotion(b)) {dirty=model.cancel(p.a,p.b)||dirty;continue;}
      const status=inspect(a,b);
      if (!status.ok) {
        overrides.delete(p.key);
        dirty=model.unlink(p.a,p.b)||dirty;
      } else if (p.key && status.oneWay!==p.oneWay) {
        model.setReach(p.a,p.b,status.oneWay);dirty=true;
      }
    }
    if (dirty) sync();
  }
  function drop() {
    model.clear();silent.clear();pending.clear();overrides.clear();net.reset();renderer?.reset();
    session=null;authority=null;focus=null;previousView="";accepted=0;offset=0;frozen=null;
  }
  function update() {
    clearTimeout(timer);timer=null;
    if (!ready) return;
    const contextId=world.enabled?context():null;
    const gm=game.users.activeGM?.id;
    if (session!==contextId || authority!==gm) {
      // Only another GM's authenticated mirror may be promoted. Never promote
      // a player's filtered view, never resume in-progress impact animations.
      const takeover=session && session===contextId && chief() && !!authority;
      const saved=takeover ? {...model.dump(now()),cues:[]} : null;
      const elapsed=offset;
      drop();session=contextId;authority=gm;frozen=game.paused?server():null;
      if (saved) {model.load(saved);offset=elapsed;}
      changed();
    }
    if (!scope()) return;
    if (chief()) reconcile();
    else {
      const next=view().sort().join(",") || "-";
      if (previousView!==next) {
        previousView=next;
        void net.refresh();
      }
    }
    renderer?.wake?.();
  }
  function queue() {
    if (timer) return;
    timer=setTimeout(update,40);
  }
  function settings() {
    world=normalize(game.settings.get(ID,"aerialConfig"),WORLD);
    local=normalize(game.settings.get(ID,"aerialPrefs"),LOCAL);
    if (!ready) return;
    update();changed();
  }
  game.settings.register(ID,"aerialConfig",{scope:"world",config:false,type:Object,default:WORLD,onChange:settings});
  game.settings.register(ID,"aerialPrefs",{scope:"client",config:false,type:Object,default:LOCAL,onChange:settings});

  const source=()=>world.enabled && world.auto ? adapter.source() : "manual";
  const adapter=installAerialAdapter({getSource:()=>world.auto&&world.enabled?world.source:"manual",onResult:async e=>{
    if (!scope() || game.paused) return;
    if (chief()) commitResult(e);
    else if (e.source==="midi") await net.send({...e,action:"midi"});
  }});
  function commitResult(e) {
    if (!e || !scope() || !chief() || source()!==e.source || game.paused || model.hasBan(e.a,e.b)) return false;
    const a=get(e.a),b=get(e.b),info=inspect(a,b,{reach:e.reach});
    if (!info.ok || !info.fromA) return false;
    const at=now();
    if (!model.play({...e,at,duration:e.kind==="crit"?800:650})) return false;
    const pair=model.link(a.id,b.id,{now:at,oneWay:info.oneWay});
    if (pair && e.reach && e.reach>reachOf(a)) {
      overrides.set(pair.key,{distance:info.distance,team:a.document.disposition*b.document.disposition});
    }
    accepted++;sync();return true;
  }
  function assertGM() {if (!scope() || !chief()) throw error();}
  function verify(a,b,force) {
    assertGM();
    const info=inspect(a,b,{force});
    if (!info.ok || game.paused) throw new Error(game.paused?tr("游戏已暂停","Game paused"):info.reason);
    return info;
  }
  async function receive(user,data) {
    if (!scope() || !chief() || !data) return false;
    const a=get(data.a),b=get(data.b);
    if (!a || !b || !owner(a,user) || !publicTo(a,user) || !publicTo(b,user)) return false;
    if (data.action==="midi") {
      if (source()!=="midi") return false;
      const before=session;
      let event=verifyMidi(user,data);
      if (!event) {
        // A chat-card update can trail the resolving player's workflow by a frame.
        await new Promise(resolve=>setTimeout(resolve,260));
        if (!chief() || !scope() || session!==before) return false;
        event=verifyMidi(user,data);
      }
      return commitResult(event);
    }
    if (!["engage","end"].includes(data.action) || pending.has(user.id)) return false;
    const ending=data.action==="end", start=session;
    const info=inspect(a,b);
    if ((!info.ok && !info.canForce) || !!model.get(a.id,b.id)!==ending) return false;
    pending.add(user.id);
    const label=ending?tr("结束缠斗","Disengage"):tr("建立缠斗","Engage");
    void foundry.applications.api.DialogV2.confirm({
      window:{title:tr("空中交战申请","Aerial request")},
      content:"<p>"+escape(user.name)+" · "+label+"</p><p>"+escape(a.name)+" ↔ "+escape(b.name)+"</p><p>"+escape(info.reason)+"</p>",
      defaultYes:false,rejectClose:false
    }).then(async yes=>{
      if (!yes || start!==scope() || !chief() || !owner(a,user) || !!model.get(a.id,b.id)!==ending) return;
      if (ending) await api.end(a,b);
      else await api.engage(a,b,{force:!info.ok});
    }).catch(()=>{}).finally(()=>pending.delete(user.id));
    return true;
  }
  async function request(action,a,b) {
    if (!scope() || !owner(a) || !visible(a) || !visible(b) || !await net.send({action,a:a.id,b:b.id})) throw error();
    ui.notifications.info(tr("已提交给活动 GM。","Request sent to the active GM."));
  }
  function getFrames() {
    if (!scope() || local.mode==="off") return [];
    const allowed=id=>{const t=get(id);return visible(t)&&!inMotion(t)&&living(t)&&isAirborne(t);};
    return model.select(now(),allowed,focus).reduce((out,{pair,cue})=>{
      if (cue && silent.has(cue.id)) {
        if (!model.get(pair.a,pair.b)) return out;
        cue=null;
      }
      out.push({A:get(pair.a),B:get(pair.b),pair,cue});
      return out;
    },[]);
  }
  const api={
    getConfig:()=>({...world}),getPrefs:()=>({...world,...local}),source,visible,inspect:(a,b)=>inspect(a,b),
    async saveConfig(input) {
      if (!game.user.isGM) throw error();
      await game.settings.set(ID,"aerialConfig",normalize({...world,...input},WORLD));settings();
    },
    async savePrefs(input) {
      await game.settings.set(ID,"aerialPrefs",normalize({...local,...input},LOCAL));settings();
    },
    relations(t) {
      if (!scope() || !visible(t)) return [];
      return model.dump(now(),id=>visible(get(id))).pairs.filter(p=>p.a===t.id||p.b===t.id)
        .map(pair=>({pair,other:get(pair.a===t.id?pair.b:pair.a),focused:!!same(focus,pair.a,pair.b)}));
    },
    async engage(a,b,{force=false}={}) {
      if (!chief()) return request("engage",a,b);
      const info=verify(a,b,force);
      const p=model.link(a.id,b.id,{now:now(),manual:true,oneWay:info.oneWay});
      if (!p) throw error();
      if (force) overrides.set(p.key,{distance:info.distance,team:a.document.disposition*b.document.disposition});
      sync();
    },
    async end(a,b,{ban=false}={}) {
      if (!chief()) return request("end",a,b);
      assertGM();
      overrides.delete(model.get(a.id,b.id)?.key);
      model.unlink(a.id,b.id,{ban});sync();
    },
    async play(a,b,kind="clash",{cinematic=false,force=false}={}) {
      const info=verify(a,b,force);
      if (!force && !info.fromA && !overrides.has(model.get(a.id,b.id)?.key)) throw error();
      const duration=cinematic?2200:["clash","hit","miss","crit","absorb"].includes(kind)?780:1400;
      if (!model.play({a:a.id,b:b.id,id:foundry.utils.randomID(),kind,at:now(),duration})) throw error();
      if (force && !model.get(a.id,b.id)) overrides.set(keyOf(a.id,b.id),{distance:info.distance,team:a.document.disposition*b.document.disposition,until:now()+duration});
      sync();
    },
    async pin(a,b) {
      assertGM();
      if (!model.get(a.id,b.id)) throw error();
      model.pin(a.id,b.id);sync();
    },
    async focus(a,b) {
      if (!visible(a) || !visible(b) || !model.get(a.id,b.id)) throw error();
      focus=same(focus,a.id,b.id)?null:{a:a.id,b:b.id};changed();
    },
    skip() {
      for (const {cue} of getFrames()) if (cue) silent.add(cue.id);
      renderer?.reset();changed();
    },
    async reset() {
      assertGM();model.clear();silent.clear();overrides.clear();focus=null;renderer?.reset();sync();
    },
    stats() {
      const state=scope()?model.dump(now(),id=>visible(get(id))):{pairs:[],cues:[]};
      return {...renderer?.stats(),pairs:state.pairs.length,cues:state.cues.length,source:source(),requests:pending.size,accepted};
    }
  };
  game.keybindings.register(ID,"skipAerial",{
    name:tr("跳过当前空中交锋","Skip current aerial clash"),editable:[],
    onDown:()=>{if (!scope() || !getFrames().some(f=>f.cue)) return false;api.skip();return true;}
  });
  installAerialUI(api);
  Hooks.once("ready",async()=>{
    settings();
    // Existing module flags/settings identify a pre-aerial world. Never turn on
    // automation there until its GM opts in. Fresh worlds start in auto mode.
    if (chief() && !game.settings.storage.get("world").some(s=>s.key===ID+".aerialConfig")) {
      const older=game.settings.storage.get("world").some(s=>s.key?.startsWith(ID+"."))
        || game.scenes.some(s=>s.flags?.[ID] || s.tokens.some(t=>t.flags?.[ID]));
      await game.settings.set(ID,"aerialConfig",{...WORLD,enabled:!older});
    }
    settings();
    ready=true;
    renderer=installAerialRenderer({getFrames,getPrefs:prefs,now,getAppearance:getTokenAppearance});
    update();
  });
  Hooks.on("canvasTearDown",()=>{clearTimeout(timer);timer=null;drop();});
  for (const hook of ["canvasReady","userConnected","updateUser","updateCombat","createCombat","deleteCombat",
    "createCombatant","updateCombatant","deleteCombatant","updateActor","createActiveEffect","updateActiveEffect","deleteActiveEffect",
    "createItem","updateItem","deleteItem","updateToken","createToken","deleteToken","moveToken","stopToken","createWall","updateWall","deleteWall","sightRefresh"]) Hooks.on(hook,queue);
  Hooks.on("pauseGame",paused=>{
    const t=server();
    if (paused) frozen??=t;
    else if (frozen!=null) {offset+=t-frozen;frozen=null;}
    sync();
  });
  return api;
}

