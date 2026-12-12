// One instance per scene/combat. The bridge owns eligibility, event authorization and time.
// Neither the current turn nor the current viewer forms part of a relationship's identity.
const KINDS = new Set(["miss","hit","crit","absorb","clash","flyby","dive","grapple","intercept","stagger","fall","recover"]);
const HOLD_MS = 3000;
const FOLLOW_UP_MS = 360;
const everyone = () => true;
const validId = id => typeof id === "string" && id.length > 0 && !id.includes(":");
const keyOf = (a,b) => !validId(a) || !validId(b) || a === b ? null : a < b ? a+":"+b : b+":"+a;
const validDirection = (a,b,oneWay) => oneWay === null || oneWay === a || oneWay === b;
const end = cue => cue.at + cue.duration;
const touches = (set, pair) => set.has(pair.a) || set.has(pair.b);
const visible = (allowed, pair) => allowed(pair.a) && allowed(pair.b);

function newPair(key, since, rev) {
  const [a,b] = key.split(":");
  let hash = 2166136261;
  for (const char of key+":"+since+":"+rev) hash = Math.imul(hash ^ char.charCodeAt(0),16777619);
  return {key,a,b,since,seed:hash >>> 0,oneWay:null,primary:false,rev,last:since};
}

function validCue(c) {
  return c && typeof c.id === "string" && c.id.length && keyOf(c.a,c.b) && KINDS.has(c.kind)
    && Number.isFinite(c.at) && Number.isFinite(c.duration) && c.duration > 0 && Number.isFinite(end(c))
    && Number.isSafeInteger(c.rev) && c.rev >= 0;
}

// Serialize only shared subjects. Disjoint duels continue concurrently. Build this AFTER
// filtering: an invisible attacker must not delay another player's visible attack.
function schedule(cues) {
  const free = new Map();
  return cues.map(cue => {
    const at = Math.max(cue.at, free.get(cue.a) ?? -Infinity, free.get(cue.b) ?? -Infinity);
    const duration = at === cue.at ? cue.duration : Math.min(FOLLOW_UP_MS, cue.duration);
    free.set(cue.a,at + duration);
    free.set(cue.b,at + duration);
    return {...cue,at,duration};
  });
}

// A hidden predecessor can turn a compressed follow-up back into a full-length
// action. Bound the finish of every possible visible subsequence in one pass.
function latestFinish(cues) {
  const free = new Map();
  let finish = -Infinity;
  for (const c of cues) {
    const after = Math.max(free.get(c.a) ?? -Infinity,free.get(c.b) ?? -Infinity);
    const until = Math.max(end(c),after + Math.min(c.duration,FOLLOW_UP_MS));
    free.set(c.a,until);
    free.set(c.b,until);
    finish = Math.max(finish,until);
  }
  return finish;
}

export class AerialModel {
  #pairs = new Map();
  #generations = new Map();
  #bans = new Set();
  #cues = new Map();
  #seen = new Map();
  #clock = -Infinity;
  // Local arbitration state never appears in a snapshot.
  #holds = new Map();
  #skipped = new Set();

  clear() {
    this.#pairs.clear();
    this.#generations.clear();
    this.#bans.clear();
    this.#cues.clear();
    this.#seen.clear();
    this.#holds.clear();
    this.#skipped.clear();
    this.#clock = -Infinity;
  }

  get(a,b) { return this.#pairs.get(keyOf(a,b)) ?? null; }
  hasBan(a,b) { return this.#bans.has(keyOf(a,b)); }

  link(a,b,{now,oneWay=null,primary=false,manual=false}={}) {
    const key = keyOf(a,b);
    if (!key || !Number.isFinite(now) || !validDirection(a,b,oneWay)) return null;
    if (this.#bans.has(key) && !manual) return null;
    this.#bans.delete(key);
    const pair = this.#pairs.get(key) ?? newPair(key,now,(this.#generations.get(key) ?? 0) + 1);
    this.#generations.set(key,pair.rev);
    pair.oneWay = oneWay;
    pair.last = Math.max(pair.last,now);
    this.#pairs.set(key,pair);
    if (primary && !pair.primary) this.pin(a,b);
    return pair;
  }

  setReach(a,b,oneWay) {
    const pair = this.get(a,b);
    if (!pair || !validDirection(a,b,oneWay) || oneWay === pair.oneWay) return false;
    pair.oneWay = oneWay;
    return true;
  }

  pin(a,b) {
    const pair = this.get(a,b);
    if (!pair) return false;
    pair.primary = !pair.primary;
    if (pair.primary) {
      const participants = new Set([a,b]);
      for (const other of this.#pairs.values()) {
        if (other !== pair && touches(participants,other)) other.primary = false;
      }
    }
    return true;
  }

  cancel(a,b) {
    const key = keyOf(a,b);
    let changed = false;
    for (const [id,cue] of this.#cues) {
      if (keyOf(cue.a,cue.b) !== key) continue;
      this.#cues.delete(id);
      changed = true;
    }
    return changed;
  }

  unlink(a,b,{ban=false}={}) {
    const key = keyOf(a,b);
    if (!key) return false;
    const newBan = ban && !this.#bans.has(key);
    if (ban) this.#bans.add(key);
    this.#holds.delete(key);
    const canceled = this.cancel(a,b);
    return this.#pairs.delete(key) || canceled || newBan;
  }

  // The adapter supplies a stable id per source/workflow/attack/target/stage.
  // A correction replaces the result in its original time slot, never a second impact.
  play({id,a,b,kind,at,duration,rev=0}={}) {
    const cue = {id,a,b,kind,at,duration,rev};
    if (!validCue(cue)) return false;
    if (this.#seen.has(id)) {
      const previous = this.#cues.get(id);
      if (!previous || previous.a !== a || previous.b !== b || rev <= this.#seen.get(id)) return false;
      const slot = schedule([...this.#cues.values()]).find(c => c.id === id);
      if (end(slot) <= this.#clock) return false;
      previous.kind = kind;
      previous.rev = rev;
    } else {
      if (end(cue) <= this.#clock) return false;
      this.#cues.set(id,cue);
    }
    this.#seen.set(id,rev);
    return true;
  }

  prune(now) {
    if (!Number.isFinite(now) || now <= this.#clock) return 0;
    const before = this.#clock;
    this.#clock = now;
    if (!this.#cues.size) return 0;
    const slots = schedule([...this.#cues.values()]);
    // Retain the original requests until the chain ends. Dropping its head early
    // would pull the next cue back in time, or replay it for a different viewer.
    if (slots.every(c => end(c) <= now) && latestFinish(this.#cues.values()) <= now) this.#cues.clear();
    return slots.filter(c => end(c) > before && end(c) <= now).length;
  }

  dump(now,allowed=everyone) {
    this.prune(now);
    const pairs = [...this.#pairs.values()].filter(p => visible(allowed,p)).map(p => ({...p}));
    const cues = schedule([...this.#cues.values()].filter(c => visible(allowed,c))).filter(c => end(c) > now);
    const bans = [...this.#bans].filter(key => key.split(":").every(id => allowed(id)));
    return {pairs,cues,bans};
  }

  // Replace the shared view as a unit. Only copy public fields, never retain references
  // to a transport object. The bridge rejects out-of-order snapshots and resets scopes.
  load(snapshot={}) {
    const {pairs=[],cues=[],bans=[]} = snapshot ?? {};
    const previous = this.#pairs, priorCues = this.#cues;
    this.#pairs = new Map();
    this.#cues = new Map();
    this.#bans.clear();
    for (const p of Array.isArray(pairs) ? pairs : []) {
      if (!p || !keyOf(p.a,p.b) || p.key !== keyOf(p.a,p.b) || p.a > p.b) continue;
      const {key,a,b,since,seed,oneWay,primary,rev,last} = p;
      if (!validDirection(a,b,oneWay) || !Number.isSafeInteger(rev) || rev < 1
          || !Number.isFinite(since) || !Number.isFinite(last) || !Number.isFinite(seed)) continue;
      this.#pairs.set(key,{key,a,b,since,seed,oneWay,primary:primary === true,rev,last});
      this.#generations.set(key,Math.max(this.#generations.get(key) ?? 0,rev));
    }
    for (const key of this.#holds.keys()) {
      if (previous.get(key)?.rev !== this.#pairs.get(key)?.rev) this.#holds.delete(key);
    }
    for (const key of Array.isArray(bans) ? bans : []) {
      if (typeof key === "string" && keyOf(...key.split(":")) === key && !this.#pairs.has(key)) this.#bans.add(key);
    }
    for (const c of Array.isArray(cues) ? cues : []) {
      if (!validCue(c) || end(c) <= this.#clock || c.rev < (this.#seen.get(c.id) ?? 0)) continue;
      const {id,a,b,kind,rev} = c;
      const prior = priorCues.get(id);
      // A previously delivered cue absent from a replacement snapshot has been
      // withdrawn for this viewer. Re-acquiring sight must not play it again.
      if (!prior && this.#seen.has(id)) continue;
      if (prior && (prior.a !== a || prior.b !== b)) continue;
      const {at,duration} = prior && prior.at <= this.#clock ? prior : c;
      this.#cues.set(id,{id,a,b,kind,at,duration,rev});
      this.#seen.set(id,rev);
    }
    return this;
  }

  select(now,allowed=everyone,focus=null) {
    if (!Number.isFinite(now)) return [];
    this.prune(now);
    const result = [], busy = new Set(), attacking = new Set();
    const localCues = [];
    for (const cue of this.#cues.values()) {
      if (!visible(allowed,cue)) this.#skipped.add(cue.id);
      if (!this.#skipped.has(cue.id)) localCues.push(cue);
    }
    for (const cue of schedule(localCues)) {
      if (now < cue.at || now >= end(cue) || touches(busy,cue)) continue;
      const pair = this.get(cue.a,cue.b) ?? newPair(keyOf(cue.a,cue.b),cue.at,0);
      result.push({pair,cue});
      busy.add(pair.a); busy.add(pair.b);
      attacking.add(pair.a); attacking.add(pair.b);
    }

    const preferred = keyOf(focus?.a,focus?.b);
    const priority = p => p.primary ? 3 : p.key === preferred ? 2 : this.#holds.get(p.key) > now ? 1 : 0;
    const idle = [...this.#pairs.values()].filter(p => visible(allowed,p));
    idle.sort((p,q) => priority(q) - priority(p) || q.last - p.last || (p.key < q.key ? -1 : p.key > q.key ? 1 : 0));
    const holds = new Map();
    for (const pair of idle) {
      if (touches(busy,pair)) {
        if (touches(attacking,pair) && this.#holds.has(pair.key)) holds.set(pair.key,now + HOLD_MS);
        continue;
      }
      result.push({pair,cue:null});
      busy.add(pair.a); busy.add(pair.b);
      holds.set(pair.key,this.#holds.get(pair.key) ?? now + HOLD_MS);
    }
    this.#holds = holds;
    return result;
  }
}
