// 0.23.0: the standoff. In V5 either side of a contest may spend Willpower to reroll before it is settled, so once both rolls are in, the contest doesn't resolve
// at once any more: a small panel shows the two numbers to the attacker's player, the defender's player and the Storytellers, and each side can Reroll (up to
// three dice, one Willpower, once per roll) or Stand. It settles when both sides stand, when the timer runs out, or when a Storyteller presses Settle.
//
// Who does what:
//  - The client that rolled the defense owns the standoff (it already owned the contest): it keeps the numbers, the timer and who is standing, and settles it.
//  - The attacker's client rolled the attack, so only it can reroll that message. Its reroll reaches the owner as the existing "update" (strikes.js), now with
//    `rerolled`. A side that can't reroll at all (no Willpower left, nothing to reroll, already rerolled) stands on its own, so nothing changes for those fights.
//  - Everything travels as "defend" relay messages with phases standoff / stand / settle / settled. In a practice fight nothing leaves the GM's screen.

import { MODULE_ID } from "./adapter.js";
import { eligibleDice, openRerollPicker } from "./reroll.js";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const AFTER_REROLL_MS = 15000; // after a reroll the other side always gets at least this long to answer

let deps = null; // { settle(state), broadcast(msg) } from strikes.js
const owned = new Map(); // contest id -> state (this client settles it)
const views = new Map(); // contest id -> the last view this client was sent or made

/** Seconds the window stays open: 0 = off (contests settle at once, as before 0.23.0), Infinity = until both stand or a Storyteller settles it. */
export function windowSeconds() {
  let v = "45";
  try { v = String(game.settings.get(MODULE_ID, "standoff")); } catch (err) { /* not registered */ }
  if (v === "hold") return Infinity;
  return Math.max(0, Number(v) || 0);
}

/** True when this message's roll was already rerolled (a Willpower reroll marks the replaced normal dice as discarded). */
export const alreadyRerolled = (message) => (message?.rolls?.[0]?.terms?.[0]?.results ?? []).some((r) => r.discarded);

/** Willpower left on the track: max minus damage taken. */
function willpowerLeft(actor) {
  const w = actor?.system?.willpower ?? {};
  return (Number(w.max) || 0) - (Number(w.superficial) || 0) - (Number(w.aggravated) || 0);
}

/** Whether `actor` could still spend Willpower to reroll this roll. */
export function canReroll(message, actor) {
  if (!message || !actor || alreadyRerolled(message)) return false;
  if (willpowerLeft(actor) <= 0) return false;
  const { basic, advanced } = eligibleDice(message, actor);
  return basic.length + advanced.length > 0;
}

export function initStandoff(d) {
  deps = d;
}

export const isStandoff = (id) => owned.has(id) || views.has(id);
export const ownsStandoff = (id) => owned.has(id);

/* ---------------- the owner's side ---------------- */

/**
 * Called by strikes.js where a contest used to resolve at once. Returns false when the window is off, so the caller resolves as before.
 * `s` = { contest, defense, label, counterMove, defenseResult, counterDamage, defenseMessageId }.
 */
export function openStandoff(s) {
  const secs = windowSeconds();
  if (!secs) return false;
  const c = s.contest;
  const defMsg = s.defenseMessageId ? game.messages.get(s.defenseMessageId) : null;
  const defActor = defMsg ? ChatMessage.getSpeakerActor(defMsg.speaker) : null;
  const atkMsg = c.messageId ? game.messages.get(c.messageId) : null;
  const atkActor = atkMsg ? ChatMessage.getSpeakerActor(atkMsg.speaker) : null;
  const iAttack = c.byUser === game.userId;
  const state = {
    ...s,
    id: c.id,
    rev: 1,
    endsAt: secs === Infinity ? null : Date.now() + secs * 1000,
    // The defender's side is known here. The attacker's side is known here only when this client rolled the attack too (a GM fighting a GM's character);
    // otherwise the attacker's client says so when the view reaches it.
    ready: { atk: iAttack ? !canReroll(atkMsg, atkActor) : false, def: !canReroll(defMsg, defActor) },
    final: { atk: iAttack ? alreadyRerolled(atkMsg) : false, def: alreadyRerolled(defMsg) }
  };
  // No one can reroll anything: nothing to wait for.
  if (state.ready.atk && state.ready.def) return false;
  owned.set(c.id, state);
  arm(state);
  publish(state);
  return true;
}

function arm(state) {
  clearTimeout(state.timer);
  if (!state.endsAt) return;
  state.timer = setTimeout(() => settle(state.id), Math.max(0, state.endsAt - Date.now()));
}

function viewOf(state) {
  const c = state.contest;
  let targetName = "Target";
  try { targetName = fromUuidSync(c.targetActorUuid)?.name ?? targetName; } catch (err) { /* gone */ }
  return {
    phase: "standoff", id: state.id, rev: state.rev, practice: !!c.practice,
    attackerUser: c.byUser, ownerUser: game.userId, defenderUser: c.defenderUser,
    attackerName: c.attackerName, targetName, move: c.move, defenseLabel: state.label,
    attack: c.attack ?? 0, defense: state.defense ?? 0,
    attackMessageId: c.messageId ?? null, defenseMessageId: state.defenseMessageId ?? null,
    ready: { ...state.ready }, final: { ...state.final },
    remainingMs: state.endsAt ? Math.max(0, state.endsAt - Date.now()) : null
  };
}

function publish(state) {
  const view = viewOf(state);
  receiveView(view);
  if (!view.practice) deps?.broadcast(view);
}

/** One side stands (or has rerolled and is done). `final` = that side can't reroll any more. */
function markReady(id, side, final = false) {
  const state = owned.get(id);
  if (!state || !["atk", "def"].includes(side)) return;
  state.ready[side] = true;
  if (final) state.final[side] = true;
  if (state.ready.atk && state.ready.def) return settle(id);
  state.rev += 1;
  publish(state);
}

/** A side rerolled: its new number is in. It is done (one reroll per roll), and the other side gets a chance to answer if it still can. */
function rerolled(state, side) {
  const other = side === "atk" ? "def" : "atk";
  // Already counted (the message was updated again for some other reason): just show the numbers.
  if (state.final[side]) {
    state.rev += 1;
    return publish(state);
  }
  state.ready[side] = true;
  state.final[side] = true;
  if (!state.final[other]) state.ready[other] = false;
  if (state.endsAt) state.endsAt = Math.max(state.endsAt, Date.now() + AFTER_REROLL_MS);
  arm(state);
  if (state.ready.atk && state.ready.def) return settle(state.id);
  state.rev += 1;
  publish(state);
}

/** strikes.js: the attack's count changed (the attacker's reroll reached this client). */
export function attackChanged(id, { rerolled: didReroll } = {}) {
  const state = owned.get(id);
  if (!state) return;
  if (didReroll) return rerolled(state, "atk");
  state.rev += 1;
  publish(state);
}

/** strikes.js: this client's defense message changed (a Willpower reroll from the panel or wod5e's chat menu). */
export function defenseChanged(id, { defense, defenseResult, rerolled: didReroll }) {
  const state = owned.get(id);
  if (!state) return;
  state.defense = defense;
  state.defenseResult = defenseResult;
  if (didReroll) return rerolled(state, "def");
  state.rev += 1;
  publish(state);
}

/** The defense message ids this client is waiting on, for the updateChatMessage hook. */
export function standoffForDefenseMessage(messageId) {
  for (const s of owned.values()) if (s.defenseMessageId === messageId) return s.id;
  return null;
}

export function settle(id) {
  const state = owned.get(id);
  if (!state) return;
  owned.delete(id);
  clearTimeout(state.timer);
  const done = { phase: "settled", id, rev: state.rev + 1, practice: !!state.contest.practice };
  receiveView(done);
  if (!done.practice) deps?.broadcast(done);
  deps?.settle(state);
}

/** Storyteller: settle now, wherever the standoff lives. */
export function settleAnywhere(id) {
  if (owned.has(id)) return settle(id);
  const v = views.get(id);
  if (v && !v.practice) deps?.broadcast({ phase: "settle", id, rev: Date.now(), by: game.userId });
}

/* ---------------- every involved screen ---------------- */

/** Relay traffic for phases standoff / stand / settle / settled (strikes.js passes them here before its own filters). */
export function onStandoffRelay(msg) {
  if (msg.phase === "stand") return markReady(msg.id, msg.side, !!msg.final);
  if (msg.phase === "settle") return owned.has(msg.id) && settle(msg.id);
  receiveView(msg);
}

const involved = (v) => game.user.isGM || v.attackerUser === game.userId || v.ownerUser === game.userId;

function receiveView(v) {
  if (v.phase === "settled") {
    views.delete(v.id);
    removePanel(v.id);
    Hooks.callAll("mtBattleWaiting");
    return;
  }
  const prev = views.get(v.id);
  if (prev && prev.rev > v.rev) return;
  v = { ...v, endsAtLocal: v.remainingMs == null ? null : Date.now() + v.remainingMs };
  views.set(v.id, v);
  if (!prev) Hooks.callAll("mtBattleWaiting");
  if (!involved(v)) return;
  // The attacker's client is the only one that can see whether the attack can still be rerolled. If it can't, it stands straight away.
  if (v.attackerUser === game.userId && v.ownerUser !== game.userId && !v.ready.atk) {
    const msg = v.attackMessageId ? game.messages.get(v.attackMessageId) : null;
    const actor = msg ? ChatMessage.getSpeakerActor(msg.speaker) : null;
    if (!canReroll(msg, actor)) return sendStand(v, "atk", true);
  }
  renderPanel(v);
}

function sendStand(v, side, final = false) {
  if (v.ownerUser === game.userId) return markReady(v.id, side, final);
  deps?.broadcast({ phase: "stand", id: v.id, side, final, rev: Date.now(), by: game.userId });
  // Show it straight away here; the owner's next view confirms it.
  v.ready = { ...v.ready, [side]: true };
  renderPanel(v);
}

/** What a standoff means for the strip: [{id, attackerName, targetName}]. */
export function openStandoffs() {
  return [...views.values()].map((v) => ({ id: v.id, attackerName: v.attackerName, targetName: v.targetName, attack: v.attack, defense: v.defense }));
}

/* ---------------- the panel ---------------- */

const host = () => {
  let el = document.getElementById("mt-bm-standoffs");
  if (!el) {
    el = document.createElement("div");
    el.id = "mt-bm-standoffs";
    document.body.appendChild(el);
  }
  return el;
};

function removePanel(id) {
  const el = document.querySelector(`.mt-bm-so[data-id="${CSS.escape(id)}"]`);
  if (!el) return;
  clearInterval(el._tick);
  el.classList.add("is-leaving");
  setTimeout(() => el.remove(), 160);
}

const MOVE_LABEL = { punch: "Punch", claw: "Claw", grapple: "Grapple", bite: "Bite", slash: "Knife", shoot: "Gun" };

function lead(v) {
  if (v.attack > v.defense) return `${esc(v.attackerName)} is ahead by ${v.attack - v.defense}`;
  if (v.attack < v.defense) return `${esc(v.targetName)} is ahead by ${v.defense - v.attack}`;
  return "Dead even: a tie does no harm";
}

function sideHtml(v, side) {
  const mine = side === "atk" ? v.attackerUser === game.userId : v.ownerUser === game.userId;
  const ready = v.ready?.[side];
  const final = v.final?.[side];
  const who = side === "atk" ? v.attackerName : v.targetName;
  let state = ready ? (final ? "Rerolled" : "Stands") : "Deciding";
  if (!mine) return `<div class="mt-bm-so-side ${ready ? "is-ready" : ""}"><span class="mt-bm-so-who">${esc(who)}</span><span class="mt-bm-so-state">${state}</span></div>`;
  if (ready) return `<div class="mt-bm-so-side is-ready is-mine"><span class="mt-bm-so-who">${esc(who)}</span><span class="mt-bm-so-state">${state}</span></div>`;
  return `<div class="mt-bm-so-side is-mine"><span class="mt-bm-so-who">${esc(who)}</span>
    <span class="mt-bm-so-acts">
      <button type="button" class="mt-bm-so-reroll" data-side="${side}" data-tooltip="Spend 1 Willpower to reroll up to three dice"><i class="fa-solid fa-rotate"></i> Reroll</button>
      <button type="button" class="mt-bm-so-stand" data-side="${side}">Stand</button>
    </span></div>`;
}

function renderPanel(v) {
  let el = document.querySelector(`.mt-bm-so[data-id="${CSS.escape(v.id)}"]`);
  if (!el) {
    el = document.createElement("div");
    el.className = "mt-bm-so";
    el.dataset.id = v.id;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Standoff");
    host().appendChild(el);
  }
  el._view = v;
  el.innerHTML = `
    <div class="mt-bm-so-head"><span class="mt-bm-so-kicker">Standoff</span><span class="mt-bm-so-hint">Willpower rerolls before it lands</span></div>
    <div class="mt-bm-so-vs">
      <div class="mt-bm-so-n"><b>${v.attack}</b><small>${esc(MOVE_LABEL[v.move] ?? "Attack")}</small></div>
      <span class="mt-bm-so-x">vs</span>
      <div class="mt-bm-so-n"><b>${v.defense}</b><small>${esc(v.defenseLabel ?? "Defense")}</small></div>
    </div>
    <div class="mt-bm-so-lead">${lead(v)}</div>
    <div class="mt-bm-so-sides">${sideHtml(v, "atk")}${sideHtml(v, "def")}</div>
    ${v.endsAtLocal ? `<div class="mt-bm-so-timer"><i></i></div>` : ""}
    ${game.user.isGM ? `<button type="button" class="mt-bm-so-settle" data-tooltip="Settle it now with these numbers">Settle now</button>` : ""}`;
  el.querySelectorAll(".mt-bm-so-stand").forEach((b) => b.addEventListener("click", () => sendStand(el._view, b.dataset.side)));
  el.querySelectorAll(".mt-bm-so-reroll").forEach((b) => b.addEventListener("click", () => {
    const cur = el._view;
    const id = b.dataset.side === "atk" ? cur.attackMessageId : cur.defenseMessageId;
    const message = id ? game.messages.get(id) : null;
    const actor = message ? ChatMessage.getSpeakerActor(message.speaker) : null;
    if (!message || !canReroll(message, actor)) {
      ui.notifications.info("Nothing left to reroll on that roll.");
      return sendStand(cur, b.dataset.side, true);
    }
    openRerollPicker(b, actor, message);
  }));
  el.querySelector(".mt-bm-so-settle")?.addEventListener("click", () => settleAnywhere(v.id));
  clearInterval(el._tick);
  const bar = el.querySelector(".mt-bm-so-timer i");
  if (bar && v.endsAtLocal) {
    const total = Math.max(1, v.remainingMs);
    const paint = () => {
      const left = Math.max(0, v.endsAtLocal - Date.now());
      bar.style.width = `${(left / total) * 100}%`;
    };
    paint();
    el._tick = setInterval(paint, 250);
  }
}
