// Foundry v13's directed queries keep scene data off the public module socket.
// Query handlers receive no authenticated sender argument. Verify possession
// of a client nonce by a second, GM-initiated query to the actual User.
const CHANNEL="flight-paths.aerial";
const query=(user,data)=>user.query(CHANNEL,data,{timeout:3500});
const nonce=()=>foundry.utils.randomID(32);
export function createChannel({scope,view,exportView,applyView,receive,forget}) {
  const peers=new Map();
  let local=null,serial=0,accepted=0,retry,joining=false;
  const gm=()=>game.users.activeGM;
  const chief=()=>!!game.user?.isActiveGM;
  const ok=state=>!!state && state.scope===scope() && state.gm===gm()?.id;
  const valid=peer=>chief() && ok(peer) && peers.get(peer.id)===peer;
  const packet=(peer,type,data)=>({type,scope:peer.scope,key:peer.key,id:peer.id,data});
  const later=(delay=1800)=>{
    clearTimeout(retry);
    if (!chief() && scope()) retry=setTimeout(()=>refresh(true),delay);
  };
  async function publish(peer,initial=false) {
    if (!valid(peer)) return;
    const target=game.users.get(peer.id);
    if (!target?.active) { peers.delete(peer.id); return; }
    const seq=++serial;
    try {
      const ids=await query(target,packet(peer,"view"));
      if (!valid(peer) || seq<peer.last || !Array.isArray(ids)) return;
      peer.last=seq;
      const data=exportView(new Set(ids),target,initial);
      if (!valid(peer)) return;
      await query(target,packet(peer,"state",{...data,seq}));
    } catch { /* A closed tab re-subscribes with a fresh nonce. */ }
  }
  function notify() { if (chief()) for (const peer of peers.values()) void publish(peer); }

  async function refresh(force=false) {
    if (chief() || !scope() || !gm()?.active || !game.user.hasPermission("QUERY_USER")) return;
    if (!ok(local)) {
      local={id:game.user.id,scope:scope(),gm:gm().id,key:nonce(),ready:false};
      accepted=0;
    }
    if (joining) { local.dirty=true; return; }
    const current=local, previous=accepted;
    joining=true;current.dirty=false;
    try {
      const success=await query(gm(),packet(current,(!current.ready || force)?"join":"refresh"));
      if (local!==current) return;
      if (success!==true) { current.ready=false; later(); }
      else {
        current.ready=true;clearTimeout(retry);
        // The canvas can finish loading between a join and its first sight
        // check. Acknowledging a join does not guarantee a snapshot arrived.
        if (accepted===previous) later(1800);
      }
    } catch { if (current===local) later(3000); }
    finally {
      if (current===local) {
        joining=false;
        if (current.dirty && current.ready) void refresh();
      }
    }
  }

  CONFIG.queries[CHANNEL]=async msg=>{
    if (!msg || !scope() || scope()!==msg.scope || typeof msg.key!=="string" || msg.key.length!==32) return false;
    if (!chief()) {
      if (!ok(local) || local.key!==msg.key || msg.id!==game.user.id) return false;
      if (msg.type==="revoke") {
        forget();
        local=null;joining=false;accepted=0;
        later(2500);
        return true;
      }
      if (msg.type==="challenge") return true;
      if (msg.type==="view") return view();
      if (msg.type==="state" && Number.isSafeInteger(msg.data?.seq) && msg.data.seq>accepted) {
        accepted=msg.data.seq;clearTimeout(retry);
        applyView(msg.data);
        return true;
      }
      return false;
    }
    const user=game.users.get(msg.id);
    if (!user?.active || user===game.user) return false;
    if (msg.type==="join") {
      const peer={id:user.id,gm:game.user.id,key:msg.key,scope:msg.scope,last:0};
      try {
        if (await query(user,packet(peer,"challenge"))!==true || !ok(peer) || !chief()) return false;
      } catch { return false; }
      peers.set(user.id,peer);
      void publish(peer,true);
      return true;
    }
    const peer=peers.get(msg.id);
    if (!valid(peer) || msg.key!==peer.key) return false;
    if (msg.type==="refresh") { void publish(peer,true); return true; }
    if (msg.type==="request") {
      const ids=await query(user,packet(peer,"view"));
      if (!valid(peer) || !Array.isArray(ids) || !ids.includes(msg.data?.a) || !ids.includes(msg.data?.b)) return false;
      return receive(user,msg.data);
    }
    return false;
  };
  return {
    notify,refresh,
    reset(){
      clearTimeout(retry);
      if (chief()) for (const p of peers.values()) {
        const target=game.users.get(p.id);
        if (target?.active) void query(target,packet(p,"revoke")).catch(()=>{});
      }
      peers.clear(); local=null; joining=false; accepted=0;
    },
    async send(data) {
      if (!ok(local) || !local.ready) await refresh();
      if (!ok(local) || !local.ready) return false;
      try { return await query(gm(),packet(local,"request",data))===true; }
      catch { return false; }
    }
  };
}

