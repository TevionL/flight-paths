import {visibleHere} from "./aerial-space.mjs";

// Read-only adapters for D&D 5e 5.3 and Midi-QOL 13. Never infer an attack from
// a damage roll, changed HP, chat HTML, selection or current user targets.
const MIDI = "midi-qol";
const publicMode = mode => mode == null || mode === "default"
  || mode === (globalThis.CONST?.DICE_ROLL_MODES?.PUBLIC ?? "publicroll");

function midiSettings() {
  const api = game.modules.get(MIDI)?.api ?? globalThis.MidiQOL;
  return api?.enableWorkflow !== false && api?.configSettings?.();
}

function resolveSource(requested) {
  if (!["auto", "midi", "system"].includes(requested) || game.system.id !== "dnd5e") return "manual";
  if (!["all", "hideAC"].includes(game.settings.get("dnd5e", "attackRollVisibility"))) return "manual";
  if (game.modules.get(MIDI)?.active) {
    // A native roll can precede reactions or GM confirmation under Midi.
    return requested !== "system" && midiSettings()?.autoCheckHit === "all" ? "midi" : "manual";
  }
  return requested === "midi" ? "manual" : "system";
}

function visible(token) {
  return !!token?.actor && canvas.tokens.get(token.id) === token && visibleHere(token);
}

function publicSpeaker(card) {
  const {speaker, author} = card ?? {};
  if (!canvas.ready || !author?.id || !card.id || speaker?.scene !== canvas.scene.id
    || card.blind || card.whisper?.length !== 0 || !card.isContentVisible
    || card.flags?.[MIDI]?.gmHide) return;
  const token = canvas.tokens.get(speaker.token);
  if (!visible(token) || token.actor.id !== speaker.actor) return;
  if (author.isGM || token.actor.testUserPermission(author, "OWNER")) return token;
}

function melee(activity, attacker, roll, mode) {
  return activity?.type === "attack" && activity.actor?.uuid === attacker.actor.uuid
    && activity.attack?.type?.value === "melee" && ["mwak", "msak"].includes(activity.actionType)
    && Number.isFinite(roll?.total) && publicMode(roll.options?.rollMode)
    && ![roll.options?.attackMode, mode].some(value => value?.startsWith("thrown"));
}

function reachOf(activity) {
  const weapon = activity.item?.type === "weapon" && !activity.range?.override;
  const range = weapon ? activity.item.system.range : activity.range;
  const value = weapon ? range?.reach : range?.value;
  if (!Number.isFinite(value) || value <= 0 || !range.units) return;
  const units = canvas.scene.grid.units;
  if (units === range.units) return value;
  try {
    const result = game.dnd5e.utils.convertLength(value, range.units, units);
    if (Number.isFinite(result) && result > 0) return result;
  } catch { /* Custom scene units have no reliable conversion. */ }
}

function result(source, card, activity, attacker, target, kind, attackIndex) {
  const a = attacker.id;
  const b = target.id;
  const reach = reachOf(activity);
  return {
    id: `${source}:${card.id}:${attackIndex}:${b}`, rev: 0, a, b, kind,
    source, messageId: card.id, authorId: card.author.id, attackIndex,
    ...(reach ? {reach} : {})
  };
}

// Core emits this on every client. Only the designated GM reads the live
// message. D&D 5e stores an Actor UUID, not a token ID, in each descriptor.
function systemResults(card, _options, userId) {
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id
    || card?.author?.id !== userId || game.messages.get(card.id) !== card) return [];
  const flags = card.flags?.dnd5e;
  if (card.flags?.[MIDI] || flags?.messageType !== "roll" || flags.roll?.type !== "attack"
    || flags.targets?.length !== 1 || card.rolls?.length !== 1) return [];
  const attacker = publicSpeaker(card);
  if (!attacker) return [];
  const activity = card.getAssociatedActivity();
  const [roll] = card.rolls;
  const [descriptor] = flags.targets;
  if (!(roll instanceof CONFIG.Dice.D20Roll) || !melee(activity, attacker, roll, flags.roll.attackMode)
    || !Number.isFinite(descriptor?.ac) || roll.options.target !== descriptor.ac
    || ![roll.isSuccess, roll.isCritical, roll.isFumble].every(value => typeof value === "boolean")
    || (roll.isCritical && roll.isFumble)) return [];
  const matches = canvas.tokens.placeables.filter(t => t.actor?.uuid === descriptor.uuid);
  if (matches.length !== 1 || matches[0] === attacker || !visible(matches[0])) return [];
  const kind = roll.isCritical ? "crit" : roll.isFumble || !roll.isSuccess ? "miss" : "hit";
  return [result("system", card, activity, attacker, matches[0], kind, 1)];
}

// RollComplete is local to the resolving workflow. An empty hit set alone
// does not mean a miss (e.g. autoCheckHit=none). Require a checked target,
// then use the final set, which includes GM overrides after checkHits().
function midiResults(workflow) {
  if (!workflow || workflow.aborted || workflow.abort || workflow.whisperAttackCard !== false
    || !publicMode(game.settings.get("core", "rollMode"))
    || !publicMode(workflow.activity?.midiProperties?.rollMode)
    || !publicMode(workflow.rollOptions?.rollMode)) return [];
  const card = game.messages.get(workflow.itemCardId);
  if (!card || card.uuid !== workflow.itemCardUuid || (!game.user.isGM && card.author?.id !== game.user.id)
    || workflow.chatCard?.flags?.[MIDI]?.GMOnlyAttackRoll) return [];
  const attacker = publicSpeaker(card);
  const {activity, attackRollCount, attackRoll, targets, hitTargets, hitTargetsEC} = workflow;
  if (!attacker || attacker !== workflow.token || !melee(activity, attacker, attackRoll, workflow.attackMode)
    || !Number.isSafeInteger(attackRollCount) || attackRollCount < 1
    || !(targets instanceof Set) || !(hitTargets instanceof Set) || !(hitTargetsEC instanceof Set)) return [];
  const display = card.author.isGM ? midiSettings().gmAttackDisplay : "full";
  if (display === "hidden") return [];
  const critical = workflow.isCritical === true && display !== "hitMiss";
  const results = [];
  for (const target of targets) {
    if (!visible(target) || target === attacker || hitTargetsEC.has(target)) continue;
    const checked = workflow.hitDisplayData?.[target.document.uuid];
    // A preliminary displayHitTargets row has an empty hitClass.
    if (typeof checked?.isHit !== "boolean" || !["success", "failure"].includes(checked.hitClass)) continue;
    const kind = hitTargets.has(target) ? (critical ? "crit" : "hit") : "miss";
    results.push(result("midi", card, activity, attacker, target, kind, attackRollCount));
  }
  return results;
}

// On the GM, the sender is supplied by the verified channel, never by the
// payload. Rebuild from the GM's live, public Midi card. Missing, pending and
// contradictory evidence is intentionally inconclusive (including overrides
// that Midi has not persisted). The incoming reach is never trusted.
export function verifyMidi(user, event) {
  try {
    if (!game.user.isGM || game.users.activeGM?.id !== game.user.id || !user?.active
      || resolveSource("midi") !== "midi" || event?.source !== "midi" || event.authorId !== user.id
      || typeof event.messageId !== "string" || typeof event.b !== "string" || event.rev !== 0) return null;
    const card = game.messages.get(event.messageId);
    const flags = card?.flags?.[MIDI];
    if (card?.author?.id !== user.id || flags?.messageType !== "attack" || flags.GMOnlyAttackRoll !== false
      || flags.aborted || flags.abort || !Array.isArray(flags.targets) || !Array.isArray(flags.hitTargetUuids)
      || !Array.isArray(flags.hitECTargetUuids) || typeof flags.isCritical !== "boolean") return null;
    // Some v13 hosts expose elapsed server milliseconds while document stamps
    // are Unix milliseconds. Compare on the same clock in either case.
    const modified = card._stats?.modifiedTime ?? card.timestamp;
    const server = game.time.serverTime;
    const clock = modified >= 1e12 && !(server >= 1e12) ? Date.now() : server;
    const age = clock - modified;
    if (!Number.isFinite(age) || age < -5000 || age > 30000) return null;
    // Midi persists attackRollCount only with Save to Chat Card. An unverified
    // counter must not let a client replay one card under different ids.
    const index = flags.attackRollCount ?? 1;
    if (!Number.isSafeInteger(index) || index < 1 || event.attackIndex !== index) return null;
    const attacker = publicSpeaker(card);
    const target = canvas.tokens.get(event.b);
    if (!attacker || event.a !== attacker.id || target === attacker || !visible(target)) return null;
    const uuid = target.document.uuid;
    if (!flags.targets.some(t => t?.uuid === uuid) || flags.hitECTargetUuids.includes(uuid)) return null;
    const activity = card.getAssociatedActivity();
    const attacks = card.rolls.filter(r => r.options?.[MIDI]?.rollType === "attack");
    if (attacks.length !== 1 || !(attacks[0] instanceof CONFIG.Dice.D20Roll)
      || !melee(activity, attacker, attacks[0], flags.attackMode)
      || !publicMode(activity.midiProperties?.rollMode)) return null;
    const display = card.author.isGM ? midiSettings().gmAttackDisplay : "full";
    if (display === "hidden") return null;
    const crit = flags.isCritical && display !== "hitMiss";
    const kind = flags.hitTargetUuids.includes(uuid) ? (crit ? "crit" : "hit") : "miss";
    const verified = result("midi", card, activity, attacker, target, kind, index);
    return event.kind === kind && event.id === verified.id ? verified : null;
  } catch { return null; }
}

export function installAerialAdapter({onResult, getSource}) {
  const recent = new Set();
  let destroyed = false;
  function source() {
    try { return destroyed ? "manual" : resolveSource(getSource()); }
    catch { return "manual"; } // Settings may not be registered yet.
  }
  function listen(name, provider, read) {
    const id = Hooks.on(name, (...args) => {
      if (source() !== provider) return;
      let results;
      try { results = read(...args); }
      catch { return; } // Unknown or stale document shapes cannot authorize public cues.
      for (const event of results) {
        if (recent.has(event.id)) continue;
        recent.add(event.id);
        if (recent.size > 512) recent.delete(recent.values().next().value);
        // Never block or cancel the rules workflow, even on a failed visual callback.
        Promise.resolve().then(() => !destroyed && onResult(event))
          .catch(() => console.warn("Flight Paths | Could not deliver an aerial cue."));
      }
    });
    return () => Hooks.off(name, id);
  }
  const offMidi = listen("midi-qol.RollComplete", "midi", midiResults);
  const offSystem = listen("createChatMessage", "system", systemResults);
  return {
    source,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      offMidi();
      offSystem();
      recent.clear();
    }
  };
}
