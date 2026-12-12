import {RouteDraft, equal, copyPosition, closestSegment, pointAt, reachablePrefix, radiusAt} from "./route-model.mjs";
import {renderProfile} from "./height-profile.mjs";
import {plannerLabels, markup} from "./planner-view.mjs";
import {createRouteOverlay} from "./route-overlay.mjs";

const format=new Intl.NumberFormat(undefined,{maximumFractionDigits:2});
const readPosition=token=>copyPosition(token.document._source ?? token.document);
const preference=key=>game.settings.get("flight-paths",key);
const clamp=(value,lo,hi)=>Math.max(lo,Math.min(value,hi));
const endEvent=e=>{e.preventDefault();e.stopImmediatePropagation();};
const rectOf=p=>p.getBoundingClientRect();
const canEditHere=target=>target instanceof Element && target.closest("input,select,textarea,[contenteditable=true],.application,dialog");
const msg=(s,n)=>s.replace("#",String(n));

export function installPlanner({canOpen,preview,commit,getGroundElevation=()=>0,configureWings,
  getLandingSurfaces,canConfigureWings=()=>game.user.isGM,isAirborne=()=>false,
  getFlightGrant,setFlightGrant,setTurnBonus,aerial}) {
  let active;
  // Private, short-lived drafts. Never stored in world flags or sent to other clients.
  const continuations=new Map();
  const keyOf=token=>token.document.uuid ?? token.document.id;
  function close(){
    const s=active;
    if(!s) return;
    active=null;
    s.abort.abort();
    if(s.frame) cancelAnimationFrame(s.frame);
    s.resizer?.disconnect();
    s.overlay.destroy();
    s.panel.remove();
    s.board?.classList.remove("flight-paths-picking");
  }

  function open(token){
    if(!token?.document || !canOpen(token) || canvas.tokens.controlled.length>1 || active?.busy) return false;
    close();
    const t=plannerLabels(), panel=document.createElement("section"), board=document.getElementById("board");
    const key=keyOf(token), start=readPosition(token), saved=continuations.get(key);
    const resumable=saved && equal(start,saved.start);
    if(!resumable) continuations.delete(key);
    let draft=new RouteDraft(start,resumable ? saved.points : []);
    panel.className="flight-paths-planner";
    panel.setAttribute("role","region");
    panel.setAttribute("aria-labelledby","flight-paths-planner-title");
    panel.innerHTML=markup(t,{isGM:game.user.isGM,canEdit:canConfigureWings(token) && !!configureWings,aerial:!!aerial?.mountPlanner});
    document.body.append(panel);
    const s=active={token,panel,board,abort:new AbortController(),overlay:createRouteOverlay(token),
      busy:false,mode:null,drag:null,pin:null,resumed:!!resumable,notice:resumable?t.continued:""};
    const {signal}=s.abort, unit=canvas.scene.grid.units || "", step=Number(canvas.scene.grid.distance)||1;
    const find=k=>panel.querySelector(k);
    const field=k=>find("[data-"+k+"]");
    const act=k=>find('[data-flight-action="'+k+'"]');
    const write=(k,v)=>{const el=field(k); if(el && el.textContent!==String(v)) el.textContent=v;};
    const show=(el,on)=>{if(el)el.hidden=!on;};
    const press=(id,yes)=>act(id)?.setAttribute("aria-pressed",String(!!yes));
    function rename(k,v){
      const b=act(k),label=b?.querySelector("span");
      if(!b || label?.textContent===v) return;
      if(label) label.textContent=v;
      b.setAttribute("aria-label",v);b.title=v;
    }
    const height=find("#flight-paths-elevation"), agl=field("agl"), surface=field("surface");
    const measure=n=>Number.isFinite(n)?(format.format(n)+" "+unit).trim():"—";
    const center=p=>canvas.clientCoordinatesFromCanvas(token.document.getCenterPoint(p));
    const currentLevel=()=>Number(surface.value);
    const inPreview=()=>draft.current && draft.index===draft.points.length-1;
    const check=(points,land=false)=>preview(token,points.map(copyPosition),{start:draft.start,land});
    const on=(host,type,fn,options={})=>host.addEventListener(type,fn,{...options,signal});

    function fillSurfaces(){
      const before=surface.value;
      const levels=getLandingSurfaces?.(token,draft.current) ?? [{name:t.ground,elevation:getGroundElevation(token)}];
      surface.replaceChildren(...levels.map(l=>new Option(l.name+"　"+measure(l.elevation),String(l.elevation))));
      const previous=draft.current.land ? String(draft.current.elevation):before;
      if([...surface.options].some(o=>o.value===previous)) surface.value=previous;
      agl.value=Number((draft.current.elevation-currentLevel()).toFixed(4));
    }
    function syncInputs(){
      height.value=draft.current.elevation;
      agl.value=Number((draft.current.elevation-currentLevel()).toFixed(4));
      s.typing=null;
    }
    function setMode(mode) {
      s.mode=mode;
      board?.classList.toggle("flight-paths-picking",!!mode);
      press("pick",mode==="adjust");press("waypoint",mode==="next");
    }
    function queue(){
      if(active===s && !s.frame) s.frame=requestAnimationFrame(()=>{s.frame=null;refresh();});
    }
    function changed({sync=true,finish=true}={}){
      s.notice="";
      if(finish) setMode(null);
      if(sync) syncInputs();
      queue();
    }
    function movePanel(){
      if(active!==s) return;
      const {x,y}=center(draft.start), {width,height:h}=rectOf(panel), margin=10;
      const offset=Math.min(155,Math.max(66,(token.w||canvas.scene.grid.size||80)*(canvas.stage?.scale?.x||1)*.94));
      const edge=document.getElementById("sidebar")?.getBoundingClientRect().left || innerWidth;
      let left=s.pin?.left ?? (x+width+offset<edge || x-width-offset<0?x+offset:x-width-offset);
      // Pick an unobstructed side once. Never chase a moving opponent with the window.
      const other=!s.pin && !s.anchor && s.aerial?.opponent?.();
      if(other?.center) {
        const target=canvas.clientCoordinatesFromCanvas(other.center);
        const radius=t=>Math.max(36,(t.w||canvas.scene.grid.size||80)*(canvas.stage?.scale?.x||1)/2+9);
        const pad=radius(other);
        if(target.x+pad>left && target.x-pad<left+width) {
          const before=Math.min(x-radius(token),target.x-pad)-width;
          const after=Math.max(x+radius(token),target.x+pad);
          left=[before,after].find(pos=>pos>=margin && pos+width<=edge-margin) ?? left;
        }
      }
      const anchor=s.anchor??={left,top:y-h*.39};
      if(!s.pin) left=anchor.left;
      let top=s.pin?.top ?? anchor.top;
      panel.style.left=Math.round(clamp(left,margin,innerWidth-width-margin))+"px";
      panel.style.top=Math.round(clamp(top,margin,innerHeight-h-margin))+"px";
    }
    // Keep a dropped marker visible. Respect a panel the user positioned manually.
    function revealDestination(){
      if(s.pin || !s.anchor) return;
      const {width,height:h}=rectOf(panel), pad=36;
      const edge=document.getElementById("sidebar")?.getBoundingClientRect().left || innerWidth;
      const focus=center(draft.current), start=center(draft.start);
      const covers=(left,top,p)=>p.x>=left-pad && p.x<=left+width+pad && p.y>=top-pad && p.y<=top+h+pad;
      const {left,top}=rectOf(panel);
      if(!covers(left,top,focus)) return;
      const options=[Math.min(start.x,focus.x)-width-66,Math.max(start.x,focus.x)+66,10,edge-width-10];
      const next=options.find(x=>x>=10 && x+width<=edge && !covers(x,top,focus) && !covers(x,top,start));
      if(next!=null) s.anchor.left=next;
    }
    function renderStops(){
      const list=field("waypoints"), count=draft.points.length;
      show(field("route"),!draft.empty || s.mode==="next");
      const signature=draft.points.map(p=>p.stop?'p':p.land?'l':'.').join('')+'-'+draft.index;
      if (list.dataset.last!==signature){
        list.dataset.last=signature;
        list.replaceChildren(...draft.points.map((p,i)=>{
          const b=document.createElement("button");
          b.type="button"; b.dataset.pointIndex=i;
          b.setAttribute("aria-pressed",String(i===draft.index));
          b.textContent=String(i+1)+(p.stop?" Ⅱ":"");
          return b;
        }));
        const selected=list.children[draft.index];
        if(selected) list.scrollLeft=selected.offsetLeft-list.offsetLeft-(list.clientWidth-selected.offsetWidth)/2;
      }
      [...list.children].forEach((b,i)=>{
        const p=draft.points[i];
        b.title=t.point+" "+(i+1)+" · "+measure(p.elevation)+" · "+(p.stop?t.stop:i<count-1?t.flyby:p.land?t.land:t.end);
        b.setAttribute("aria-label",b.title);
      });
      write("focus",t.route);
      show(act("stop"),!inPreview());
      press("stop",draft.current.stop);
      rename("stop",draft.current.stop?t.stopped:t.stop);
      press("land",draft.current.land);
      rename("land",draft.current.land?t.landed:t.land);
    }
    function refresh(){
      if(active!==s) return;
      const p=draft.current, stale=!equal(readPosition(token),draft.start);
      const bad=!Number.isFinite(height.valueAsNumber) || (!field("levels").hidden && !Number.isFinite(agl.valueAsNumber));
      const eligible=canOpen(token);
      const stop=draft.stopAt, leg=draft.leg;
      let all={},r={},radius=null,limit=null;
      const origin=draft.points[draft.index-1] ?? draft.start;
      const delta=p.elevation-origin.elevation;
      const ratio=(canvas.scene.dimensions?.distancePixels || canvas.scene.grid.size/step);
      const flat=Math.hypot(p.x-origin.x,p.y-origin.y)/ratio;
      const single=draft.points.length===1;
      const distance=t.flat+" "+measure(flat)+" · "+t.change+" "+(delta>0?"+":"")+measure(delta);
      write("segment",distance);
      show(field("segment"),single && !draft.empty);
      field("waypoints").classList.toggle("fp-single",single);
      if(draft.empty){show(field("section"),false);press("section",false);}
      if(!field("section").hidden){
        write("height-label",distance);
        renderProfile(field("plot"),draft,ratio,currentLevel(),measure);
      }
      let error=stale?t.stale:bad?t.invalid:!eligible?t.failed:"";
      if (!error && !s.busy) {
        try{
          all=check(draft.points,!!draft.final.land);
          r=stop<0?all:check(leg.path,leg.land);
          if(!draft.empty && draft.hasDuplicate) error=t.duplicate;
          if((all.mode ?? preference("distanceMode"))!=="native" && Number.isFinite(all.available)){
            const before=draft.index ? check(draft.points.slice(0,draft.index)).cost : 0;
            radius=radiusAt(all.available-before,delta);
          }
          if(!error && r.budgetExceeded && !r.forecast && !s.drag && !s.mode) {
            limit=reachablePrefix(draft.start,draft.points.slice(0,leg.path.length),q=>check(q));
          }
          s.last={r,all};
        } catch(err){console.warn("flight-paths | preview",err);error=t.failed;}
      } else if (s.busy && s.last) ({r,all}=s.last);
      s.limit=limit;
      const over=r.budgetExceeded;
      const pending=["pending","paused"].includes(token.document.movement?.state);
      const blocked=!!(error || r.blocked || draft.empty || s.busy || s.mode || s.drag || pending);
      write("token-name",token.document.name ?? token.name);
      write("state-name",isAirborne(token)?t.air:t.ground);
      write("current",measure(readPosition(token).elevation));
      write("delta",delta ? (delta>0?"+":"")+measure(delta) : "");
      write("spent",measure(r.spent));write("cost",measure(r.cost));write("remaining",measure(over?Math.abs(r.remaining):r.remaining));
      write("cost-title",stop<0 ? t.cost:t.nextCost);
      write("rem-title",over?t.shortage:stop<0?t.remaining:t.nextRemaining);
      panel.classList.toggle("fp-over",!!over);
      const total=(r.available??0)+(r.spent??0);
      field("out").style.width=clamp(total?100*r.spent/total:0,0,100)+"%";
      field("use").style.width=clamp(total?100*r.cost/total:0,0,100)+"%";
      write("policy",((r.mode??preference("distanceMode"))==="native"?t.native:t.euclidean)+" · "+measure(r.speed));
      write("range",stop>=0?t.total+" "+measure(all.cost):radius!=null && preference("rangeOverlay") ? t.estimate+" "+measure(radius):"");
      const planned=!!(s.mode||s.drag);
      const instruction=s.mode==="next"?msg(t.adding,draft.points.length+(s.drag?0:1)):msg(t.edit,draft.index+1);
      let status=error || (over?t.blocked+" "+measure(-r.remaining):!draft.empty && r.blocked && !r.forecast?r.reason:"");
      if(!status && r.forecast) status=t.turn;
      const problem=!!status && !r.forecast;
      status=status || s.notice || (planned?instruction+" · "+t.place:
        draft.empty?t.ready:stop>=0?msg(t.pauseHint,stop+1):
          draft.current.land?surface.selectedOptions[0]?.textContent+" · "+t.land:
            draft.points.length>1?msg(t.segment,draft.index+1)+" · "+t.drag:t.drag);
      write("status",pending?t.waiting:s.busy?t.moving:status);
      field("status").dataset.state=problem?"blocked":"";
      show(field("trim"),!!limit);
      renderStops();
      const frozen=!!s.busy;
      for(const c of panel.querySelectorAll(":is(button,input,select):not([data-aerial] *)")) c.disabled=frozen;
      s.aerial?.setBusy(frozen);
      act("close").disabled=false;
      act("pick").disabled ||= !board;
      act("waypoint").disabled ||= !board || bad || draft.empty || draft.hasDuplicate || draft.points.length>=64;
      act("land").disabled ||= !inPreview() || s.mode==="next";
      act("confirm").disabled=blocked;
      act("undo").disabled ||= !draft.past.length;
      rename("confirm",frozen?t.moving:stop>=0?t.toStop:s.resumed?t.resume:t.flight);
      panel.setAttribute("aria-busy",String(frozen));
      if (field("gm")){
        const granted=getFlightGrant?.(token);
        write("grant-note",granted?t.active+" · "+measure(granted.speed):"");
        act("revoke").disabled ||= !granted;
      }
      const visible=eligible && !stale && !s.busy;
      s.overlay.update({start:draft.start, points:visible && !draft.empty ? draft.points : [],
        index:draft.index, blocked:!!(problem || all.budgetExceeded), origin, unit, stopAt:stop,
        radius:visible && preference("rangeOverlay")?radius:null, limit:limit?.at(-1)??null});
      movePanel();
    }

    function editHeight(z, {input,land=false}={}){
      if(!Number.isFinite(z)) return queue();
      if(!input || s.typing!==input) draft.remember();
      if(s.mode==="next") draft.insert(draft.points.length,draft.final);
      draft.current.elevation=z;
      draft.current.land=land;
      s.typing=input;
      if(input!==height) height.value=z;
      if(input!==agl) agl.value=Number((z-currentLevel()).toFixed(4));
      changed({sync:false,finish:s.mode!=="adjust"});
    }
    function select(index){
      if(!draft.points[index]) return;
      draft.index=index;fillSurfaces();changed();
    }
    function previewAt(e){
      const pos=canvas.canvasCoordinatesFromClient({x:e.clientX+s.drag.dx,y:e.clientY+s.drag.dy});
      const c=token.document.getCenterPoint(draft.start);
      const snapped=token.document.getSnappedPosition({
        x:pos.x-c.x+draft.start.x, y:pos.y-c.y+draft.start.y, elevation:draft.current.elevation
      });
      draft.current.x=Math.round(snapped.x);draft.current.y=Math.round(snapped.y);
      const r=rectOf(panel);
      panel.classList.toggle("fp-over-target",e.clientX>=r.left && e.clientX<=r.right && e.clientY>=r.top && e.clientY<=r.bottom);
      s.notice="";queue();
    }
    function beginDrag(e){
      if (s.busy || s.drag || e.button!==0 || !e.isPrimary || e.target!==board) return;
      const pointer={x:e.clientX,y:e.clientY},origin=center(draft.start);
      const marks=draft.points.map(center);
      const hit=(m,size=18)=>Math.hypot(m.x-pointer.x,m.y-pointer.y)<=size;
      const idx=hit(marks[draft.index])?draft.index:marks.findIndex(m=>hit(m));
      const segment=!s.mode && idx<0 ? closestSegment([origin,...marks],pointer):null;
      const fromToken=hit(origin,Math.max(22,((token.w??60)*canvas.stage.scale.x)/2));
      if(!s.mode && idx<0 && !segment && (!fromToken || !draft.empty)) return;
      endEvent(e);
      const before=draft.snapshot();
      let dx=0,dy=0;
      if (s.mode==="next") {
        if(!draft.insert(draft.points.length,draft.final)) return;
      } else if(!s.mode && idx>=0) {
        draft.index=idx;dx=marks[idx].x-e.clientX;dy=marks[idx].y-e.clientY;
      } else if(!s.mode && segment && !fromToken){
        const {index,t:fraction}=segment;
        const p=pointAt(draft.points[index-1]??draft.start,draft.points[index],fraction);
        p.elevation=Number(p.elevation.toFixed(2));
        if(!draft.insert(index,p)) {s.notice=t.cap;queue();return;}
      } else if(!s.mode && fromToken) {
        dx=origin.x-e.clientX;dy=origin.y-e.clientY;
      }
      s.drag={before,id:e.pointerId,dx,dy,fromToken:!s.mode&&fromToken&&idx<0,
        x:e.clientX,y:e.clientY,quick:draft.points.length===1 && !draft.current.land};
      panel.classList.add("fp-dragging-route");
      fillSurfaces();syncInputs();
      if(s.mode || segment) previewAt(e);
      queue();
    }
    function moving(e){
      if(!s.drag || e.pointerId!==s.drag.id) return;
      endEvent(e);
      if(e.target===board) previewAt(e);
    }
    function abortGesture(){
      if(s.drag) draft.restore(s.drag.before);
      panel.classList.remove("fp-dragging-route","fp-over-target");
      s.drag=null; changed();
    }
    function drop(e){
      if(!s.drag || e.pointerId!==s.drag.id) return;
      endEvent(e);
      if(e.type==="pointercancel" || e.target!==board) return abortGesture();
      const drag=s.drag;
      const dragged=Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>3;
      if(drag.fromToken && !dragged) return abortGesture();
      if(dragged || s.mode) previewAt(e);
      panel.classList.remove("fp-dragging-route","fp-over-target");
      s.drag=null;
      const edited=JSON.stringify(draft.points)!==JSON.stringify(drag.before.points);
      if(edited) draft.remember(drag.before);
      changed();
      if(edited) revealDestination();
      // Re-enable confirmation at pointerup, including in throttled tabs.
      if(s.frame){cancelAnimationFrame(s.frame);s.frame=null;}
      refresh();
      if(edited && dragged && drag.quick && preference("quickFly")) {
        if(!act("confirm").disabled && !s.resumed) void confirm();
      }
    }
    function continuation(points,notice){
      const pos=readPosition(token);
      draft=new RouteDraft(pos,points);
      s.resumed=true;
      continuations.set(key,{start:pos,points:draft.snapshot().points});
      fillSurfaces();changed();s.notice=notice;
    }
    async function confirm(){
      if(s.busy || s.drag || s.mode || active!==s) return;
      refresh();
      if(act("confirm").disabled) return;
      const {path,land,rest}=draft.leg;
      const initial=draft.start;
      s.busy=true;s.notice="";refresh();
      try{
        const result=await commit(token,path,{start:copyPosition(initial),land});
        if(active!==s) return;
        const now=readPosition(token);
        if(equal(now,path.at(-1)) && (result===true || result?.ok)){
          continuations.delete(key);
          if(rest.length) continuation(rest,t.continued);
          else close();
        } else if(!equal(now,initial) && !equal(now,path.at(-1))){
          // Rebase only on this route. A teleport or other unrelated movement invalidates the draft.
          let prev=initial;
          for(let i=0;i<path.length;i++){
            const next=path[i], scale=canvas.scene.grid.size/step;
            const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,(a.elevation-b.elevation)*scale);
            if(dist(prev,now)+dist(now,next)-dist(prev,next)<.8){
              const left=draft.points.slice(i+(equal(now,next)?1:0));
              if(left.length) continuation(left,t.partial);
              return;
            }
            prev=next;
          }
          s.notice=t.stale;
        } else s.notice=result?.reason || t.failed;
      }catch(error){
        console.warn("flight-paths | submit",error);s.notice=error.message || t.failed;
      }finally{s.busy=false;queue();}
    }
    const toggle=(node,id)=>{
      node.hidden=!node.hidden;press(id,!node.hidden);queue();
    };
    const actions={
      close, confirm,
      pick(){s.notice="";setMode(s.mode==="adjust"?null:"adjust");queue();},
      waypoint(){s.notice="";setMode(s.mode==="next"?null:"next");queue();},
      rise(){editHeight((s.mode==="next"?draft.final:draft.current).elevation+step);},
      lower(){editHeight((s.mode==="next"?draft.final:draft.current).elevation-step);},
      remove(){draft.remember();draft.remove();changed();},
      stop(){if(!inPreview()){draft.remember();draft.current.stop=!draft.current.stop;changed();}},
      undo(){draft.undo();fillSurfaces();changed();},
      replan(){draft=new RouteDraft(readPosition(token));s.resumed=false;continuations.delete(key);fillSurfaces();changed();},
      trim(){
        if(!s.limit) return;
        draft.remember();draft.points=s.limit.map(p=>({...p}));draft.index=draft.points.length-1;
        changed();s.notice=t.trimHint;
      },
      land(){
        if(!inPreview()) return;
        if(draft.current.land){draft.remember();draft.current.land=false;changed();return;}
        if(surface.options.length>1 && field("levels").hidden) return actions.levels();
        setMode(null);editHeight(currentLevel(),{land:true});
      },
      section(){toggle(field("section"),"section");},
      levels(){toggle(field("levels"),"levels");syncInputs();},
      align(){
        const visible=[...(game.user.targets??[])].filter(a=>a!==token && a.visible && !a.isPreview && (!a.document.hidden || game.user.isGM));
        if(visible.length!==1) {s.notice=t.aligned;queue();return;}
        editHeight(readPosition(visible[0]).elevation);
      },
      wings(){setMode(null);queue();return configureWings(token);},
      gm(){toggle(field("gm"),"gm");if(!field("gm").hidden)field("grant").value=getFlightGrant?.(token)?.speed ?? s.last?.r?.speed ?? 0;},
      grant:()=>setFlightGrant(token,field("grant").valueAsNumber,{rounds:field("rounds").valueAsNumber}),
      revoke:()=>setFlightGrant(token,null),
      apply:()=>setTurnBonus(token,field("bonus").valueAsNumber)
    };
    on(panel,"click",async e=>{
      const b=e.target.closest("button");
      if(!b || b.disabled || s.drag) return;
      if(b.hasAttribute("data-point-index")) return select(Number(b.dataset.pointIndex));
      const id=b.dataset.flightAction;
      try {
        await actions[id]?.();
        if(["grant","revoke","apply"].includes(id)) {s.notice=t.saved;queue();}
      }catch(err){s.notice=err.message||t.failed;queue();}
    });
    for(const input of [height,agl]){
      on(input,"input",()=>editHeight(input.valueAsNumber+(input===agl?currentLevel():0),{input}));
      on(input,"blur",()=>{syncInputs();queue();});
    }
    on(surface,"change",()=>{
      if(draft.current.land) editHeight(currentLevel(),{land:true});
      else syncInputs();
      queue();
    });
    const heading=find(".flight-paths-heading");
    on(heading,"pointerdown",e=>{
      if(e.button!==0 || e.target.closest("button")) return;
      const r=rectOf(panel);
      s.handle={id:e.pointerId,dx:e.clientX-r.left,dy:e.clientY-r.top};
      heading.setPointerCapture(e.pointerId);endEvent(e);
    });
    on(heading,"pointermove",e=>{
      if(e.pointerId!==s.handle?.id)return;
      s.pin={left:e.clientX-s.handle.dx,top:e.clientY-s.handle.dy};
      movePanel();
    });
    on(heading,"lostpointercapture",()=>{s.handle=null;});
    on(heading,"dblclick",()=>{s.pin=null;s.anchor=null;movePanel();});
    on(document,"pointerdown",beginDrag,{capture:true});
    on(document,"pointermove",moving,{capture:true});
    on(document,"pointerup",drop,{capture:true});
    on(document,"pointercancel",drop,{capture:true});
    on(window,"blur",()=>{if(s.drag) abortGesture();});
    on(document,"wheel",e=>{
      if(s.busy || !e.altKey || (e.target!==board && !panel.contains(e.target))) return;
      endEvent(e);
      if(s.drag){draft.current.elevation-=Math.sign(e.deltaY)*step;draft.current.land=false;syncInputs();queue();}
      else (e.deltaY<0?actions.rise:actions.lower)();
    },{passive:false,capture:true});
    on(document,"keydown",e=>{
      if(s.busy || e.isComposing || (canEditHere(e.target) && !panel.contains(e.target)))return;
      if(e.key==="Escape"){
        endEvent(e);
        if(s.mode || s.drag)abortGesture();
        else if(!s.aerial?.collapse())close();
      }else if(e.target.closest?.("[data-aerial]")){
        return;
      }else if(!s.drag && e.key==="Enter" && !e.target.closest?.("button,select") &&
        (![...panel.querySelectorAll("input")].includes(e.target)||e.target===height||e.target===agl)){
        endEvent(e);void confirm();
      }else if(!s.drag && !canEditHere(e.target) && (e.ctrlKey||e.metaKey) && e.key.toLowerCase()==="z"){
        endEvent(e);actions.undo();
      }else if(!s.drag && !canEditHere(e.target) && e.key==="Delete" && panel.contains(e.target)){
        endEvent(e);actions.remove();
      }
    },{capture:true});
    on(window,"resize",()=>{s.anchor=null;queue();});
    s.resizer=new ResizeObserver(movePanel);s.resizer.observe(panel);
    Object.assign(s,{queue,fillSurfaces,beginDrag});
    if(aerial?.mountPlanner) {
      s.aerial=aerial.mountPlanner(field("aerial"),token,{signal,measure,onOpen(){
        if(s.mode || s.drag)abortGesture();
      }});
    }
    fillSurfaces();syncInputs();setMode(null);refresh();
    return true;
  }

  Hooks.on("renderTokenHUD",(hud,host)=>{
    const token=hud.object, html=host instanceof HTMLElement?host:host?.[0];
    if(!token?.document || !html || canvas.tokens.controlled.length>1 || !canOpen(token))return;
    const column=html.querySelector(".col.right") ?? html.querySelector(".col.left");
    if(!column || column.querySelector(".flight-paths-hud-button")) return;
    const b=document.createElement("button");
    b.type="button";b.className="control-icon flight-paths-hud-button";
    b.dataset.tooltip=plannerLabels().hud;b.setAttribute("aria-label",b.dataset.tooltip);
    b.innerHTML='<i class="fa-solid fa-feather-pointed" aria-hidden="true"></i>';
    b.addEventListener("click",e=>{e.stopPropagation();if(open(token))void hud.close?.();});
    column.append(b);
  });
  // Deliberate shortcut only. Never intercept ordinary Foundry movement or clicks on other tokens.
  document.addEventListener("pointerdown",e=>{
    if(active || !e.altKey || !e.isPrimary || e.button!==0 || e.target?.id!=="board" || !canvas.ready) return;
    const [token,...rest]=canvas.tokens.controlled;
    if(!token || rest.length || !canOpen(token) || !token.visible || (canvas.activeLayer && canvas.activeLayer!==canvas.tokens))return;
    const c=canvas.clientCoordinatesFromCanvas(token.document.getCenterPoint(readPosition(token)));
    if(Math.hypot(c.x-e.clientX,c.y-e.clientY)>Math.max(18,(token.w||60)*canvas.stage.scale.x*.47))return;
    if(open(token))active.beginDrag(e);
  },true);
  for(const name of ["canvasPan","updateToken","moveToken","pauseToken","stopToken","updateCombat","deleteCombat","updateActor","pauseGame",
    "createActiveEffect","updateActiveEffect","deleteActiveEffect","updateWorldTime","updateSetting","refreshTokenVisibility"]){
    Hooks.on(name,()=>active?.queue());
  }
  Hooks.on("updateScene",()=>{active?.fillSurfaces();active?.queue();});
  Hooks.on("canvasTearDown",()=>{close();continuations.clear();});
  Hooks.on("controlToken",(token,on)=>{
    if(active && !active.busy && ((!on && active.token===token)||(on && active.token!==token)))close();
  });
  Hooks.on("deleteToken",doc=>{
    if(active?.token.document===doc)close();
    continuations.delete(doc.uuid??doc.id);
  });
  return {openPlanner:open,close};
}
