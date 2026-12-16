// Brawl strikes: Punch, Claw, Grapple and Bite. After wod5e has actually rolled, the attacker's portrait lunges to its target and lands (or misses) with a real sound,
// a one-frame impact flash and the target jolting back. Everything here is presentation only: it animates the portraits' on-screen elements with the Web Animations
// API (the same "translate"/"rotate" properties Mind's Theater itself animates entrances with) and never writes the stage, except Grapple, which really moves the
// attacker onto its target through the GM (relay.js "grapple") so it stays there on every screen until released.
//
// Flow: pool-editor.js registers a pending strike right before rolling. The roller's own client matches the resulting ChatMessage (actor + roll title, the same way
// auras.js does), reads hit/miss, Messy Critical and Bestial Failure straight off the stored dice, plays it, and broadcasts it so every other client plays it too.

import { MODULE_ID, isKindred, roundOf } from "./adapter.js";

/** The game line readResult() should judge a roll by: Messy Criticals and Bestial Failures are for Kindred only, never ghouls. */
const lineForResult = (actor, roll = null) => (actor ? (isKindred(actor) ? "kindred" : actor.system?.gamesystem === "vampire" ? "ghoul" : actor.system?.gamesystem) : roll?.options?.system);
import { broadcastStrike, onStrike, requestGrapple, broadcastDefend, onDefend } from "./relay.js";
import { rollItem } from "./rolls.js";
import { titleCard, tick } from "./feel.js";
import { claimRoll, registerPeek, isRouseTitle } from "./claims.js";
import { initStandoff, openStandoff, onStandoffRelay, attackChanged, defenseChanged, standoffForDefenseMessage, ownsStandoff, isStandoff, settleAnywhere, openStandoffs, alreadyRerolled } from "./standoff.js";

export const MOVES = {
  punch: { label: "Punch", icon: "fa-hand-fist", reach: 0.62, tilt: 9, hold: 0, hit: ["punch-1", "punch-2"], word: "Hit" },
  claw: { label: "Claw", icon: "fa-paw", reach: 0.62, tilt: 13, hold: 0, hit: ["claw-1", "claw-2"], word: "Torn" },
  grapple: { label: "Grapple", icon: "fa-hands", reach: 0.8, tilt: 4, hold: 0, hit: ["grapple"], word: "Grappled" },
  bite: { label: "Bite", icon: "fa-tooth", reach: 0.86, tilt: 6, hold: 1300, hit: ["bite-1", "bite-2"], word: "Bitten" },
  slash: {
    label: "Knife", icon: "fa-khanda", reach: 0.6, tilt: 11, hold: 0, hit: ["slash-1", "slash-2", "slash-3"], word: "Cut",
    pool: [{ path: "attributes.dexterity" }, { path: "skills.melee" }]
  },
  shoot: {
    label: "Gun", icon: "fa-gun", ranged: true, hit: ["gunshot-1", "gunshot-2"], word: "Shot",
    pool: [{ path: "attributes.dexterity" }, { path: "skills.firearms" }]
  }
};

export { strikeForWeapon } from "./weapons.js";
import { strikeForWeapon } from "./weapons.js";

// Core 0.9.0: rolls by a character kept out of the Chronicle are left alone.
const keptOutMsg = m => !!globalThis.ChatMessage?.getSpeakerActor?.(m?.speaker)?.flags?.['vtm-chronicle-core']?.keptOut


const SOUND_DIR = "modules/minds-theater-wod5e/sounds/";

// Real effect clips from the JB2A Patreon library (modules/jb2a_patreon). Each strike picks one variant at random. `at` is where the clip's own hit lands, as a
// fraction of its frame; `hitAt` is when (seconds into the clip); `size` is the frame width as a multiple of the target portrait's width.
const JB2A = "modules/jb2a_patreon/Library/Generic/";
const CLIPS = {
  punch: {
    files: ["Physical01", "Physical02"].map((v) => `Unarmed_Attacks/Unarmed_Strike/UnarmedStrike_01_Dark_Red_${v}_800x600.webm`),
    aspect: 600 / 800, at: [0.64, 0.5], hitAt: 0.66, size: 2.2, directional: true
  },
  claw: {
    files: ["001_001", "001_002", "001_003", "001_004", "002_001", "002_002", "002_003", "002_004"].map((v) => `Creature/Claw/CreatureAttackClaw_${v}_Red_800x600.webm`),
    aspect: 600 / 800, at: [0.45, 0.42], hitAt: 0.1, size: 1.7, randomFlip: true
  },
  bite: { files: ["Creature/Bite_01_Regular_Red_400x400.webm"], aspect: 1, at: [0.5, 0.5], hitAt: 0.25, size: 0.95 },
  slash: { files: ["Weapon_Attacks/Melee/Dagger02_01_Regular_White_800x600.webm"], aspect: 600 / 800, at: [0.66, 0.5], hitAt: 1.0, size: 2.2, directional: true },
  muzzle: {
    files: ["01", "02"].map((v) => `Muzzle_Flash/MuzzleFlashSingle01_${v}_Regular_Yellow_600x300.webm`),
    aspect: 300 / 600, at: [0.1, 0.5], hitAt: 0, size: 1.1, directional: true
  },
  bullet: { files: ["Weapon_Attacks/Ranged/Bullet_01_Regular_Red_15ft_1000x400.webm"], aspect: 400 / 1000, at: [0.1, 0.5], hitAt: 0.33, size: 1, directional: true },
  wound: { files: ["Impact/Impact_01_Dark_Red_400x400.webm"], aspect: 1, at: [0.5, 0.5], hitAt: 0, size: 0.7 },
  crack: { files: ["01", "02", "03"].map((v) => `Impact/GroundCrackImpact_${v}_Dark_Red_600x600.webm`), aspect: 1, at: [0.5, 0.5], hitAt: 0, size: 1.9 }
};
const route = (p) => (foundry.utils?.getRoute ? foundry.utils.getRoute(p) : `/${p}`);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/* ---------------- reading the roll ---------------- */

let pending = [];

/** Call right before rolling a strike from the dock. `targetId` may be null: the roll still happens, there's just nothing to hit on screen. */
export function registerPendingStrike({ actor, title, figureId, targetId, move, potence = false, damage = null }) {
  if (!actor || !title || !figureId || !MOVES[move]) return;
  pending.push({ actorId: actor.id, title, figureId, targetId: targetId || null, move, potence: !!potence, damage: normDamage(damage), expiresAt: Date.now() + 20000 });
}

function matchTitle(pendingTitle, rollTitle) {
  if (!rollTitle) return false;
  if (pendingTitle === rollTitle) return true;
  const dash = rollTitle.lastIndexOf(" - ");
  return dash >= 0 && pendingTitle === rollTitle.slice(dash + 3).trim();
}

const values = (term) => (term?.results ?? []).filter((r) => !r.discarded && r.active !== false).map((r) => Number(r.result));

/** Hit/miss the way wod5e shows it, plus the two Vampire results that matter most. wod5e stores basic dice in terms[0] and Hunger (advanced) dice in terms[2]
 * (see reroll.js). Messy Critical: a success with at least one pair of 10s where a Hunger die shows a 10. Bestial Failure: a failure with a Hunger die showing 1. */
/** V5 successes counted straight off the dice still in play: every 6+ is one, and each pair of 10s adds two more. Read from the dice rather than roll.total so a
 * Willpower reroll (which edits the message's dice in place) is counted correctly. */
export function countSuccesses(roll) {
  const all = [...values(roll?.terms?.[0]), ...values(roll?.terms?.[2])];
  if (!all.length) return roll?.total ?? 0;
  const tens = all.filter((v) => v === 10).length;
  return all.filter((v) => v >= 6).length + Math.floor(tens / 2) * 2;
}

export function readResult(roll, gameLine) {
  const total = countSuccesses(roll);
  const difficulty = roll.options?.difficulty ?? 0;
  const success = total > 0 && (difficulty === 0 || total >= difficulty);
  const basic = values(roll.terms?.[0]);
  const hunger = values(roll.terms?.[2]);
  const tens = [...basic, ...hunger].filter((v) => v === 10).length;
  const crit = success && tens >= 2;
  const vampire = gameLine === "vampire" || gameLine === "kindred";
  return {
    success,
    crit,
    messy: vampire && crit && hunger.includes(10),
    bestial: vampire && !success && hunger.includes(1)
  };
}

function handleChatMessage(message) {
  const authorId = message.author?.id ?? message.user?.id;
  if (authorId !== game.userId) return;
  const roll = message.rolls?.[0];
  if (!roll || roll.options?.system === undefined) return;
  const now = Date.now();
  pending = pending.filter((p) => p.expiresAt > now);
  pendingDefense = pendingDefense.filter((p) => p.expiresAt > now);
  const actor = ChatMessage.getSpeakerActor(message.speaker);
  if (!actor) return;
  // 0.23.1: a Blood Surge / Power Rouse check is not the strike or the defense, even though its title ends with theirs (claims.js isRouseTitle). Leave the
  // pending entry for the real roll, which follows it.
  if (isRouseTitle(roll.options?.title)) {
    const mine = (p) => p.actorId === actor.id && matchTitle(p.title, roll.options?.title ?? "");
    if (pendingDefense.some(mine) || pending.some(mine)) claimRoll(message);
    return;
  }
  const dIdx = pendingDefense.findIndex((p) => p.actorId === actor.id && matchTitle(p.title, roll.options?.title ?? ""));
  if (dIdx >= 0) {
    claimRoll(message);
    const [d] = pendingDefense.splice(dIdx, 1);
    const s = { contest: d.contest, defense: countSuccesses(roll), label: d.title, counterMove: d.counterMove, defenseResult: readResult(roll, lineForResult(actor)), counterDamage: d.counterDamage, defenseMessageId: message.id };
    // 0.23.0: both rolls are in. Before it lands, either side may spend Willpower to reroll (standoff.js); with that off, or nothing to reroll, it lands now.
    if (!openStandoff(s)) resolveContest(s.contest, s.defense, s.label, s.counterMove, s.defenseResult, s.counterDamage);
    return;
  }
  const idx = pending.findIndex((p) => p.actorId === actor.id && matchTitle(p.title, roll.options?.title ?? ""));
  if (idx < 0) return;
  claimRoll(message);
  const [entry] = pending.splice(idx, 1);
  const result = readResult(roll, lineForResult(actor));
  const potence = entry.potence || /potence/i.test(`${roll.options?.title ?? ""} ${message.flavor ?? ""}`);
  const payload = {
    id: foundry.utils.randomID(), figureId: entry.figureId, targetId: entry.targetId, move: entry.move, potence, result,
    byUser: game.userId, attackerName: actor.name, attack: countSuccesses(roll), damage: entry.damage, messageId: message.id
  };
  // A real target defends first (a V5 contest): the strike only plays once both rolls are in.
  const targetActor = entry.targetId && entry.targetId !== entry.figureId ? figureActor(entry.targetId) : null;
  if (targetActor) return requestDefense(payload, targetActor);
  finishStrike(payload);
}

/** Plays a resolved strike here and everywhere, and (on the attacker's own client) makes a landed Grapple stick. */
function finishStrike(payload) {
  if (payload.messageId) openAttacks.delete(payload.messageId);
  dropWaiting(payload.id);
  playStrike(payload);
  if (!payload.practice) broadcastStrike(payload);
  maybeGrapple(payload);
}

/* ---------------- practice fights (GM, this screen only) ---------------- */

// 0.21.0: with Practice on, the GM answers every defense on their own screen (players' characters included), nothing is sent to anyone else's screen, contest
// cards are whispered to the GMs, rolls go out as GM rolls, and no damage is applied automatically. A way to check a fight works before the players arrive.
let practice = false;
let savedRollMode = null;
export const isPractice = () => practice && game.user.isGM;
export async function setPractice(on) {
  if (!game.user.isGM) return;
  practice = !!on;
  try {
    if (practice) {
      savedRollMode = game.settings.get("core", "rollMode");
      await game.settings.set("core", "rollMode", "gmroll");
    } else if (savedRollMode) {
      await game.settings.set("core", "rollMode", savedRollMode);
      savedRollMode = null;
    }
  } catch (err) { /* the roll mode is a nicety */ }
  ui.notifications.info(practice ? "Practice fight: you answer every defense yourself. Rolls are GM-only and nothing reaches the players." : "Practice fight off.");
  Hooks.callAll("mtBattleWaiting");
}

/* ---------------- who is still waiting to defend (every screen) ---------------- */

// Every client hears every defense request, so each keeps its own list of the open ones for the turn strip, and the GM can settle a stuck one from there.
const waiting = new Map(); // contest id -> contest
function addWaiting(contest) {
  if (!contest?.id || waiting.has(contest.id)) return;
  waiting.set(contest.id, { ...contest, since: Date.now() });
  Hooks.callAll("mtBattleWaiting");
}
function dropWaiting(id) {
  if (id && waiting.delete(id)) Hooks.callAll("mtBattleWaiting");
}

/** [{id, attackerName, targetName, defenderName}] for the turn strip. */
export function openDefenses() {
  for (const [id, c] of waiting) if (Date.now() - c.since > 600000) waiting.delete(id); // a screen that left mid-contest
  const standoffs = new Map(openStandoffs().map((s) => [s.id, s]));
  return [...waiting.values()].map((c) => {
    let targetName = "Someone";
    try { targetName = fromUuidSync(c.targetActorUuid)?.name ?? targetName; } catch (err) { /* gone */ }
    const defenderName = c.defenderUser === GM_DEFENDS ? "the Storyteller" : game.users.get(c.defenderUser)?.name ?? "a player";
    const so = standoffs.get(c.id);
    return { id: c.id, attackerName: c.attackerName, targetName, defenderName, standoff: !!so, attack: so?.attack ?? null, defense: so?.defense ?? null };
  });
}

/** GM: settle a defense nobody is answering. The attack lands as undefended, and the defender's prompt (if any) goes away. */
export function resolveWaiting(id) {
  if (!game.user.isGM) return;
  // 0.23.0: in a standoff both rolls are in, so settle it with the numbers as they stand.
  if (isStandoff(id)) return settleAnywhere(id);
  const c = waiting.get(id);
  if (!c) return;
  if (!c.practice) broadcastDefend({ phase: "claimed", id, defenderUser: c.defenderUser, by: game.userId });
  liveContests.delete(id);
  pendingDefense = pendingDefense.filter((p) => p.contest.id !== id);
  document.querySelector(`#mt-bm-defend[data-contest="${CSS.escape(id)}"]`)?.dispatchEvent(new CustomEvent("mt-bm-claimed"));
  const { since, ...contest } = c;
  resolveContest(contest, 0, "No defense (Storyteller)");
}

/* ---------------- several attackers on one defender (V5: -1 die for each after the first, per turn) ---------------- */

const attackedThisRound = new Map(); // `${round}|${targetActorUuid}` -> attacks so far
function countAttack(contest) {
  if (contest.extraAttackers !== undefined) return;
  const round = roundOf();
  if (!round) {
    contest.extraAttackers = 0;
    return;
  }
  for (const k of [...attackedThisRound.keys()]) if (!k.startsWith(`${round}|`)) attackedThisRound.delete(k);
  const key = `${round}|${contest.targetActorUuid}`;
  const n = (attackedThisRound.get(key) ?? 0) + 1;
  attackedThisRound.set(key, n);
  contest.extraAttackers = n - 1;
}
/** Keeps a received contest's count in step with the attacker's, so this screen counts the next attack right too. */
function noteAttack(contest) {
  const round = roundOf();
  if (!round || contest.extraAttackers === undefined) return;
  const key = `${round}|${contest.targetActorUuid}`;
  attackedThisRound.set(key, Math.max(attackedThisRound.get(key) ?? 0, contest.extraAttackers + 1));
}

function maybeGrapple(p) {
  if (p.byUser !== game.userId || p.move !== "grapple" || !p.result?.success || !p.targetId || p.targetId === p.figureId) return;
  const actor = figureActor(p.figureId);
  // Lands after the lunge so the portrait is already there when the stage write moves it for real.
  if (actor) setTimeout(() => requestGrapple(actor, p.figureId, p.targetId), 420);
}

/* ---------------- contests: the target rolls to defend ---------------- */

let pendingDefense = [];
/** Attacker's side: attacks waiting on a defense, by chat message id. Defender's side: contests in front of this client, by contest id. */
const openAttacks = new Map();
const liveContests = new Map();

/** The attacker rerolled (Willpower) before the defense was in: the defender's client updates the number to beat. */
function applyAttackUpdate(u) {
  const c = liveContests.get(u.id);
  if (!c) return;
  c.attack = u.attack;
  c.result = u.result;
  attackChanged(u.id, { rerolled: !!u.rerolled });
  const num = document.querySelector(`#mt-bm-defend[data-contest="${CSS.escape(u.id)}"] .mt-bm-def-num`);
  if (num) {
    num.textContent = String(u.attack);
    const word = num.parentElement?.querySelector(".mt-bm-def-word");
    if (word) word.textContent = u.attack === 1 ? "success" : "successes";
    num.animate([{ color: "#fff", transform: "scale(1.5)" }, { transform: "none" }], { duration: 500, easing: "ease-out" });
  }
}
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const figureActor = (id) => {
  const f = mtApi()?.stage.figures().find((x) => x.id === id);
  try { return f?.actorUuid ? fromUuidSync(f.actorUuid) : null; } catch (err) { return null; }
};

/** Who answers for this Actor: the first connected player who owns it, otherwise the Storytellers ("GM": every connected GM sees the prompt and the first to
 * answer takes it, so it lands on whichever GM is running the fight, not just the first one Foundry lists). */
const GM_DEFENDS = "GM";
function defenderUserId(actor) {
  if (isPractice()) return game.userId;
  const owners = game.users.filter((u) => u.active && !u.isGM && actor.testUserPermission(u, "OWNER")).sort((a, b) => a.id.localeCompare(b.id));
  return owners[0]?.id ?? (game.users.activeGM ? GM_DEFENDS : null);
}
const isMyDefense = (c) => c.defenderUser === game.userId || (c.defenderUser === GM_DEFENDS && game.user.isGM);

/** A defender can face several attacks at once (two soldiers on one PC): their prompts queue up instead of the newer one wiping the older. */
let defenseQueue = Promise.resolve();
function queueDefense(contest) {
  liveContests.set(contest.id, contest);
  defenseQueue = defenseQueue.then(() => (liveContests.has(contest.id) ? askDefense(contest) : null)).catch((err) => console.error("Mind's Theater — Battle Mode | defense failed", err));
  return defenseQueue;
}

/** Another GM took this defense: drop our copy of the prompt. */
function onClaimed(id) {
  pendingDefense = pendingDefense.filter((p) => p.contest.id !== id);
  if (!liveContests.has(id)) return;
  liveContests.delete(id);
  const el = document.querySelector(`#mt-bm-defend[data-contest="${CSS.escape(id)}"]`);
  if (el) el.dispatchEvent(new CustomEvent("mt-bm-claimed"));
}

function requestDefense(payload, targetActor) {
  const contest = { ...payload, targetActorUuid: targetActor.uuid, defenderUser: defenderUserId(targetActor), practice: isPractice() };
  countAttack(contest); // counted where the attack starts and sent along, so every screen agrees on the penalty
  addWaiting(contest);
  // Until the defense resolves, a Willpower reroll on this attack still counts (see initStrikes' updateChatMessage hook).
  if (contest.messageId) openAttacks.set(contest.messageId, contest);
  setTimeout(() => openAttacks.delete(contest.messageId), 300000);
  if (!contest.defenderUser) return resolveContest(contest, 0, "No defense");
  // A GM attacking a GM-run character answers it right here (an SPC on an SPC).
  if (contest.defenderUser === game.userId || (contest.defenderUser === GM_DEFENDS && game.user.isGM)) return queueDefense(contest);
  ui.notifications.info(`${targetActor.name} is rolling to defend.`);
  broadcastDefend(contest);
}

/* ---------------- damage: type and weapon rating ---------------- */

// V5: a won attack deals the margin of successes plus the weapon's damage rating. Superficial damage to a vampire (or anyone the attacker marks "Halved") is halved,
// rounding up, after the weapon is added. Aggravated is never halved.
export const DAMAGE_TYPES = {
  halved: { label: "Halved", long: "Halved Superficial", tip: "Superficial, halved (rounded up). The usual for a vampire hit by fists, blades or bullets." },
  unhalved: { label: "Full", long: "Superficial", tip: "Superficial, not halved. Mortals and ghouls, or anything that ignores a vampire's resilience." },
  aggravated: { label: "Aggravated", long: "Aggravated", tip: "Aggravated: fire, sunlight, fangs, supernatural claws. Never halved." },
  // 0.24.0, Poorly's house rule for fire weapons: roll to hit as usual; on a hit the margin doesn't count and the weapon deals its rating as flat Aggravated.
  fire: { label: "Fire", long: "Aggravated (fire)", tip: "Fire weapon (house rule): if it hits, the margin doesn't count. It deals the weapon's rating as flat Aggravated damage, e.g. a +4 shotgun deals 4 Aggravated." }
};
/** Fire lands as Aggravated on the sheet, the Wire and the ticker. */
export const isAggravated = (type) => type === "aggravated" || type === "fire";
/** Common V5 weapon ratings, for the hint under the stepper. */
const WEAPON_HINT = "Unarmed +0 · Light impact +1 · Knife, stake, heavy impact +2 · Sword +3 · Pistol +2 · Rifle, shotgun +3 · Heavy +4";

function normDamage(d) {
  const type = DAMAGE_TYPES[d?.type] ? d.type : "halved";
  const weapon = Math.max(0, Math.min(9, Math.round(Number(d?.weapon) || 0)));
  return { type, weapon };
}

/** The default damage for a move or weapon against a target Actor: fangs are Aggravated; vampires halve the rest; a weapon brings its own rating. */
export function defaultDamage(move, targetActor, weaponItem = null) {
  // Only Kindred halve Superficial damage; ghouls (gamesystem "vampire" in wod5e) take it in full like mortals.
  const type = move === "bite" ? "aggravated" : !targetActor ? "halved" : isKindred(targetActor) ? "halved" : "unhalved";
  // wod5e keeps a weapon's damage rating in system.weaponvalue (the "Value" box on the weapon sheet).
  const fromItem = weaponItem ? Number(weaponItem.system?.weaponvalue ?? NaN) : NaN;
  const weapon = Number.isFinite(fromItem) ? fromItem : move === "slash" || move === "shoot" ? 2 : 0;
  return normDamage({ type, weapon });
}

/** Final damage from a margin: (margin + weapon), halved and rounded up when the type says so. */
export function finalDamage(margin, damage) {
  const d = normDamage(damage);
  if (d.type === "fire") return margin > 0 ? d.weapon : 0;
  const raw = Math.max(0, margin) + d.weapon;
  return d.type === "halved" ? Math.ceil(raw / 2) : raw;
}

/** The damage block (type segments + weapon stepper) used by the pool editor and the defense panel. */
export function damageControlsHtml(damage) {
  const d = normDamage(damage);
  return `<div class="mt-bm-dmg" data-type="${d.type}" data-weapon="${d.weapon}">
    <div class="mt-bm-dmg-label">Damage</div>
    <div class="mt-bm-seg" role="radiogroup">${Object.entries(DAMAGE_TYPES)
      .map(([k, t]) => `<button type="button" class="${k === d.type ? "is-on" : ""} mt-bm-seg-${k}" data-dmg-type="${k}" data-tooltip="${esc(t.tip)}" aria-pressed="${k === d.type}">${t.label}</button>`)
      .join("")}</div>
    <div class="mt-bm-wd">
      <span class="mt-bm-wd-label">Weapon</span>
      <button type="button" data-wd="-1" aria-label="Less weapon damage">&minus;</button>
      <output>+${d.weapon}</output>
      <button type="button" data-wd="1" aria-label="More weapon damage">+</button>
    </div>
    <div class="mt-bm-wd-hint">${WEAPON_HINT}</div>
  </div>`;
}

/** Wires a damage block in place. Returns a reader for its current {type, weapon}. */
export function wireDamageControls(root) {
  const el = root.querySelector(".mt-bm-dmg");
  if (!el) return () => normDamage(null);
  el.querySelectorAll("[data-dmg-type]").forEach((b) => b.addEventListener("click", () => {
    el.dataset.type = b.dataset.dmgType;
    el.querySelectorAll("[data-dmg-type]").forEach((x) => {
      x.classList.toggle("is-on", x === b);
      x.setAttribute("aria-pressed", String(x === b));
    });
  }));
  el.querySelectorAll("[data-wd]").forEach((b) => b.addEventListener("click", () => {
    const w = normDamage({ weapon: Number(el.dataset.weapon) + Number(b.dataset.wd) }).weapon;
    el.dataset.weapon = String(w);
    el.querySelector("output").textContent = `+${w}`;
  }));
  return () => normDamage({ type: el.dataset.type, weapon: el.dataset.weapon });
}

/* ---------------- the defense panel ---------------- */

/** Dodge, or Counter with one of the defender's own attacks (any move, or a weapon off their sheet). Resolves to {option, damage} or null (take the hit). */
const CLAIMED = Symbol("claimed");
function defensePanel(contest, actor, options) {
  document.getElementById("mt-bm-defend")?.remove();
  const m = MOVES[contest.move];
  const attackerActor = figureActor(contest.figureId);
  const wrap = document.createElement("div");
  wrap.id = "mt-bm-defend";
  wrap.dataset.contest = contest.id;
  const counters = options.filter((o) => o.counterMove);
  wrap.innerHTML = `<div class="mt-bm-def-card" role="dialog" aria-label="Defend">
    <div class="mt-bm-def-kicker">Incoming</div>
    <div class="mt-bm-def-title"><strong>${esc(contest.attackerName)}</strong> <i class="fa-solid ${m?.icon ?? "fa-hand-fist"}"></i> ${esc(m?.label ?? "Attack")}</div>
    <div class="mt-bm-def-sub">on <strong>${esc(actor.name)}</strong> · <span class="mt-bm-def-num">${contest.attack}</span> <span class="mt-bm-def-word">${contest.attack === 1 ? "success" : "successes"}</span> to beat</div>
    ${contest.extraAttackers > 0 ? `<div class="mt-bm-def-penalty"><i class="fa-solid fa-users"></i> &minus;${contest.extraAttackers} ${contest.extraAttackers === 1 ? "die" : "dice"}: attacker number ${contest.extraAttackers + 1} on them this turn</div>` : ""}
    <button type="button" class="mt-bm-def-opt is-on" data-opt="dodge">
      <i class="fa-solid fa-person-running"></i><span><b>Dodge</b><small>Dexterity + Athletics</small></span>
    </button>
    <div class="mt-bm-def-or">or counter</div>
    <div class="mt-bm-def-grid">${counters
      .map((o) => `<button type="button" class="mt-bm-def-opt mt-bm-def-counter" data-opt="${esc(o.action)}"><i class="fa-solid ${MOVES[o.counterMove]?.icon ?? "fa-hand-fist"}"></i><span><b>${esc(o.short)}</b>${o.weapon ? "<small>Weapon</small>" : ""}</span></button>`)
      .join("")}</div>
    <div class="mt-bm-def-dmg" hidden>${damageControlsHtml(defaultDamage("punch", attackerActor))}</div>
    <p class="mt-bm-def-rule">They hit only if their successes beat yours. A Counter that wins makes them miss and lands your attack for the difference.</p>
    <div class="mt-bm-def-buttons">
      <button type="button" class="mt-bm-def-take">Take the hit</button>
      <button type="button" class="mt-bm-def-roll">Roll Dodge</button>
    </div>
  </div>`;
  document.body.appendChild(wrap);
  let wrapReader = wireDamageControls(wrap);
  let picked = "dodge";
  const dmgBox = wrap.querySelector(".mt-bm-def-dmg");
  const rollBtn = wrap.querySelector(".mt-bm-def-roll");
  wrap.querySelectorAll("[data-opt]").forEach((b) => b.addEventListener("click", () => {
    picked = b.dataset.opt;
    wrap.querySelectorAll("[data-opt]").forEach((x) => x.classList.toggle("is-on", x === b));
    const o = options.find((x) => x.action === picked);
    dmgBox.hidden = !o?.counterMove || o.counterMove === "grapple"; // a grapple does no damage
    if (o?.counterMove && o.counterMove !== "grapple") {
      // Re-seed the damage block for this counter (fangs Aggravated, a weapon's own rating).
      const d = defaultDamage(o.counterMove, attackerActor, o.weapon);
      dmgBox.innerHTML = damageControlsHtml(d);
      wrapReader = wireDamageControls(dmgBox);
    }
    rollBtn.textContent = o?.counterMove ? `Roll Counter: ${o.short}` : "Roll Dodge";
  }));
  return new Promise((resolve) => {
    const done = (v) => {
      wrap.classList.add("is-leaving");
      setTimeout(() => wrap.remove(), 160);
      resolve(v);
    };
    wrap.querySelector(".mt-bm-def-take").addEventListener("click", () => done(null));
    wrap.addEventListener("mt-bm-claimed", () => done(CLAIMED), { once: true });
    rollBtn.addEventListener("click", () => done({ option: options.find((x) => x.action === picked), damage: wrapReader() }));
  });
}

async function askDefense(contest) {
  liveContests.set(contest.id, contest);
  const actor = fromUuidSync(contest.targetActorUuid);
  const m = MOVES[contest.move];
  if (!actor || !m) return resolveContest(contest, 0, "No defense");
  const line = actor.system?.gamesystem;
  const kindred = isKindred(actor);
  const options = [{ action: "dodge", title: "Dodge", pool: ["attributes.dexterity", "skills.athletics"] }];
  for (const [key, mv] of Object.entries(MOVES)) {
    if (key === "bite" && !kindred && line !== "werewolf") continue;
    options.push({ action: `c-${key}`, title: `Counter: ${mv.label}`, short: mv.label, pool: (mv.pool ?? [{ path: "attributes.strength" }, { path: "skills.brawl" }]).map((e) => e.path), counterMove: key });
  }
  for (const w of actor.items?.filter?.((i) => i.type === "weapon") ?? []) {
    options.push({ action: `w-${w.id}`, title: `Counter: ${w.name}`, short: w.name, weapon: w, counterMove: strikeForWeapon(w) });
  }
  let picked = null;
  try {
    picked = await defensePanel(contest, actor, options);
  } catch (err) {
    console.error("Mind's Theater — Battle Mode | defense panel failed", err);
  }
  if (picked === CLAIMED || !liveContests.has(contest.id)) return; // another GM answered it
  if (contest.defenderUser === GM_DEFENDS) broadcastDefend({ phase: "claimed", id: contest.id, defenderUser: GM_DEFENDS, by: game.userId });
  const o = picked?.option;
  if (!o) return resolveContest(contest, 0, "No defense");
  // If the defense roll never happens (its wod5e dialog closed), the attack still lands after a while instead of hanging forever.
  setTimeout(() => {
    if (!liveContests.has(contest.id) || ownsStandoff(contest.id)) return;
    pendingDefense = pendingDefense.filter((p) => p.contest.id !== contest.id);
    resolveContest(contest, 0, "No defense roll");
  }, 180000);
  pendingDefense.push({ actorId: actor.id, title: o.title, contest, counterMove: o.counterMove ?? null, counterDamage: picked.damage, expiresAt: Date.now() + 180000 });
  let data;
  if (o.weapon) {
    data = o.weapon.toObject();
    delete data._id;
    data.name = o.title;
  } else {
    data = { name: o.title, type: "weapon", img: "icons/svg/shield.svg", system: { dicepool: Object.fromEntries(o.pool.map((path, i) => [`d${i}`, { path }])), description: "", modifier: 0 } };
  }
  // V5: defending against several attackers in one turn costs a die for each one after the first.
  const penalty = Math.max(0, Number(contest.extraAttackers) || 0);
  if (penalty) {
    data.system = data.system ?? {};
    data.system.modifier = (Number(data.system.modifier) || 0) - penalty;
  }
  rollItem(actor, new Item.implementation(data, { parent: actor }));
}

/** Attack successes against defense successes: the attacker needs more (a tie holds). Damage = margin + weapon, halved if marked so. */
function resolveContest(contest, defense, label, counterMove = null, defenseResult = null, counterDamage = null) {
  liveContests.delete(contest.id);
  const margin = (contest.attack ?? 0) - defense;
  const hit = margin > 0;
  const r = contest.result ?? {};
  const dmg = normDamage(contest.damage);
  // 0.23.0: a Grapple never does damage, whatever the margin. A win only means the target is grappled (maybeGrapple).
  const grapple = contest.move === "grapple";
  const damage = hit && !grapple ? finalDamage(margin, dmg) : 0;
  const result = { ...r, success: hit, margin: hit ? margin : 0, damage, damageType: isAggravated(dmg.type) ? "aggravated" : dmg.type, crit: !!r.crit && hit, messy: !!r.messy && hit };
  const { targetActorUuid, defenderUser: _defender, ...payload } = contest;
  finishStrike({ ...payload, result });
  // The attacker swings and misses first; then the counter lands.
  const countered = !!counterMove && MOVES[counterMove] && margin < 0;
  const cd = normDamage(counterDamage);
  const counterHurt = countered && counterMove !== "grapple" ? finalDamage(-margin, cd) : 0;
  if (countered) {
    const dr = defenseResult ?? {};
    setTimeout(() => finishStrike({
      id: foundry.utils.randomID(), figureId: contest.targetId, targetId: contest.figureId, move: counterMove, potence: false, practice: !!contest.practice,
      result: { success: true, crit: !!dr.crit, messy: !!dr.messy, bestial: false, margin: -margin, damage: counterHurt, damageType: isAggravated(cd.type) ? "aggravated" : cd.type }, byUser: game.userId
    }), MOVES[contest.move]?.ranged ? 1000 : 1300);
  }
  const m = MOVES[contest.move];
  const target = fromUuidSync(targetActorUuid);
  // Who takes it, for the Apply button: the target on a hit, the attacker on a winning counter.
  const hurtUuid = hit ? targetActorUuid : countered ? figureActor(contest.figureId)?.uuid ?? null : null;
  const hurtAmount = hit ? damage : countered ? counterHurt : 0;
  const hurtType = hit ? dmg.type : cd.type;
  const kind = hit ? (result.messy ? "messy" : "hit") : countered ? "counter" : "miss";
  const verdict = hit ? (result.messy ? "Messy Critical" : grapple ? "Grappled" : "Hit") : countered ? "Countered" : defense === contest.attack ? "Tie" : "Miss";
  const dmgLine = (n, d, m2, who) => `<div class="mt-bm-card-dmg mt-bm-card-dmg-${d.type}"><span class="mt-bm-card-dmg-n">${n}</span><span class="mt-bm-card-dmg-t">${DAMAGE_TYPES[d.type].long}<small>to ${esc(who)} · ${d.type === "fire" ? `weapon ${d.weapon}, margin ${m2} doesn't count` : `margin ${m2}${d.weapon ? ` + weapon ${d.weapon}` : ""}${d.type === "halved" ? ", halved" : ""}`}</small></span></div>`;
  const holdLine = (who) => `<div class="mt-bm-card-none mt-bm-card-hold"><i class="fa-solid fa-hands"></i> ${esc(who)} is grappled. A hold does no damage.</div>`;
  const footer = hit
    ? (grapple ? holdLine(target?.name ?? "The target") : dmgLine(damage, dmg, margin, target?.name ?? "target"))
    : countered ? (counterMove === "grapple" ? holdLine(contest.attackerName) : dmgLine(counterHurt, cd, -margin, contest.attackerName))
      : `<div class="mt-bm-card-none">${defense === contest.attack ? "Dead even. No harm done." : "No harm done."}</div>`;
  ChatMessage.create({
    speaker: target ? ChatMessage.getSpeaker({ actor: target }) : undefined,
    ...(contest.practice ? { whisper: game.users.filter((u) => u.isGM).map((u) => u.id) } : {}),
    content: `<div class="mt-bm-card mt-bm-card-${kind}">
      <div class="mt-bm-card-head"><span class="mt-bm-card-kicker">Contest</span><span class="mt-bm-card-verdict">${verdict}</span></div>
      <div class="mt-bm-card-vs">
        <div class="mt-bm-card-side"><span class="mt-bm-card-name">${esc(contest.attackerName)}</span><span class="mt-bm-card-move">${esc(m?.label ?? "Attack")}</span><span class="mt-bm-card-n">${contest.attack}</span></div>
        <span class="mt-bm-card-x">vs</span>
        <div class="mt-bm-card-side"><span class="mt-bm-card-name">${esc(target?.name ?? "Target")}</span><span class="mt-bm-card-move">${esc(label)}</span><span class="mt-bm-card-n">${defense}</span></div>
      </div>
      ${footer}
      ${hurtUuid && hurtAmount ? `<button type="button" class="mt-bm-card-apply" data-mt-apply><i class="fa-solid fa-droplet"></i> Apply ${hurtAmount} ${DAMAGE_TYPES[hurtType].long}</button>` : ""}
    </div>`,
    flags: {
      [MODULE_ID]: {
        ...(hurtUuid && hurtAmount ? { damage: { actorUuid: hurtUuid, amount: hurtAmount, type: isAggravated(hurtType) ? "aggravated" : "superficial" } } : {}),
        // 0.19: what happened, for the Chronicle Wire and the Beast's Frenzy button (chronicle.js).
        ...(contest.practice ? { practice: true } : {}),
        contest: {
          kind, verdict, move: m?.label ?? "Attack", practice: !!contest.practice,
          hitter: hit ? contest.attackerName : countered ? (target?.name ?? "Target") : null,
          hurt: hit ? (target?.name ?? "Target") : countered ? contest.attackerName : null,
          hurtActorUuid: hurtUuid, hurtActorId: hurtUuid ? (fromUuidSync(hurtUuid)?.id ?? null) : null,
          damage: hurtAmount, damageType: isAggravated(hurtType) ? "aggravated" : "superficial"
        }
      }
    }
  });
}

/** True while this message would match a pending strike or defense on this client (claims.js). */
function wouldTake(message) {
  const authorId = message.author?.id ?? message.user?.id;
  if (authorId !== game.userId) return false;
  const title = message.rolls?.[0]?.options?.title ?? "";
  const actor = ChatMessage.getSpeakerActor(message.speaker);
  if (!actor || !title) return false;
  const now = Date.now();
  const hit = (p) => p.expiresAt > now && p.actorId === actor.id && matchTitle(p.title, title);
  return pending.some(hit) || pendingDefense.some(hit);
}

export function initStrikes() {
  registerPeek(wouldTake);
  Hooks.on("createChatMessage", (message) => {
    if (keptOutMsg(message)) return;
    try { handleChatMessage(message); } catch (err) { console.error("Mind's Theater — Battle Mode | strike failed", err); }
  });
  onStrike((payload) => {
    try {
      if (payload.messageId) openAttacks.delete(payload.messageId);
      dropWaiting(payload.id);
      playStrike(payload);
      maybeGrapple(payload);
    } catch (err) { console.error("Mind's Theater — Battle Mode | strike failed", err); }
  });
  initStandoff({
    settle: (st) => resolveContest(st.contest, st.defense, st.label, st.counterMove, st.defenseResult, st.counterDamage),
    broadcast: (msg) => broadcastDefend(msg)
  });
  onDefend((contest) => {
    if (["standoff", "stand", "settle", "settled"].includes(contest.phase)) return onStandoffRelay(contest);
    if (!contest.phase) {
      noteAttack(contest);
      addWaiting(contest);
    }
    if (!isMyDefense(contest)) return;
    if (contest.phase === "claimed") return contest.by !== game.userId && onClaimed(contest.id);
    if (contest.phase === "update") return applyAttackUpdate(contest);
    queueDefense(contest);
  });
  // A Willpower reroll edits the attack's chat message in place. While its defense is still open, send the new count to the defender.
  Hooks.on("updateChatMessage", (message) => {
    if (keptOutMsg(message)) return;
    const roll = message.rolls?.[0];
    if (!roll) return;
    // 0.23.0: this client's own defense roll, rerolled while its standoff is open.
    const sid = standoffForDefenseMessage(message.id);
    if (sid) {
      const actor = ChatMessage.getSpeakerActor(message.speaker);
      defenseChanged(sid, { defense: countSuccesses(roll), defenseResult: readResult(roll, lineForResult(actor, roll)), rerolled: alreadyRerolled(message) });
    }
    const c = openAttacks.get(message.id);
    if (!c) return;
    const actor = ChatMessage.getSpeakerActor(message.speaker);
    const update = { phase: "update", id: c.id, defenderUser: c.defenderUser, attack: countSuccesses(roll), result: readResult(roll, lineForResult(actor, roll)), rerolled: alreadyRerolled(message), rev: Date.now() };
    c.attack = update.attack;
    c.result = update.result;
    if (c.defenderUser === game.userId) applyAttackUpdate(update);
    else if (c.defenderUser === GM_DEFENDS && game.user.isGM) { applyAttackUpdate(update); broadcastDefend(update); }
    else broadcastDefend(update);
  });
}

/* ---------------- sound ---------------- */

function playSound(name, gain = 1) {
  let vol = 0.7;
  try { vol = Number(game.settings.get(MODULE_ID, "strikeVolume")) / 100; } catch (err) { /* setting not registered yet */ }
  try { vol *= Number(game.settings.get("core", "globalInterfaceVolume") ?? 1); } catch (err) { /* older core */ }
  vol = Math.max(0, Math.min(1, vol * gain));
  if (!vol) return;
  const a = new Audio(route(`${SOUND_DIR}${name}.ogg`));
  a.volume = vol;
  a.play().catch(() => {});
}

/* ---------------- presentation ---------------- */

const reducedMotion = () => document.body.classList.contains("vtmc-reduce-motion") || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
const figureEl = (id) => (id ? document.querySelector(`#minds-theater .mt-actor[data-id="${CSS.escape(id)}"]`) : null);
const mediaRect = (el) => (el.querySelector(".mt-actor-media") ?? el).getBoundingClientRect();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Plays one resolved strike on this screen. Silently does nothing if the attacker isn't on stage here. */
export async function playStrike({ figureId, targetId, move, potence = false, result }) {
  const m = MOVES[move];
  const attacker = figureEl(figureId);
  if (!m || !attacker) return;
  // The ticker and the title card, on every screen that plays it.
  const figs = mtApi()?.stage.figures() ?? [];
  const nameOf = (id) => figs.find((f) => f.id === id)?.name ?? "";
  tick({ attacker: nameOf(figureId), target: targetId && targetId !== figureId ? nameOf(targetId) : "", move: m.label, result });
  if (result?.messy || result?.bestial) setTimeout(() => titleCard(result.messy ? "messy" : "bestial", nameOf(figureId)), result.messy ? 380 : 200);
  const target = targetId && targetId !== figureId ? figureEl(targetId) : null;
  if (!target) {
    callout(attacker, result, m);
    if (result.bestial) playSound("bestial");
    return;
  }

  const a = mediaRect(attacker);
  const t = mediaRect(target);
  const dir = t.left + t.width / 2 >= a.left + a.width / 2 ? 1 : -1;
  if (m.ranged) return playShot(attacker, target, a, t, dir, m, result);
  // Stop short so the two frames overlap by a fraction of a portrait instead of passing through each other.
  const gapX = (t.left + t.width / 2) - (a.left + a.width / 2) - dir * ((a.width + t.width) / 2) * (1 - m.reach);
  const gapY = (t.bottom - a.bottom) * 0.6;
  const reduce = reducedMotion();
  const hit = result.success;
  const lungeMs = 300;
  const returnMs = move === "grapple" && hit ? 0 : 340;

  const prevZ = attacker.style.zIndex;
  attacker.style.zIndex = "450";
  playSound("whoosh", 0.55);

  // The punch clip carries its own wind-up, so it starts with the lunge, cued so its fist lands as the portraits meet.
  if ((move === "punch" || move === "slash") && hit) playClip(move, target, { dir, cueAt: lungeMs / 1000 });

  let lunge = null;
  if (!reduce) {
    lunge = attacker.animate(
      [
        { translate: "0 0", rotate: "0deg" },
        { translate: `${-dir * 14}px 0`, rotate: `${-dir * 3}deg`, offset: 0.3 },
        { translate: `${gapX}px ${gapY}px`, rotate: `${dir * (hit ? m.tilt : m.tilt * 0.5)}deg` }
      ],
      { duration: lungeMs, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)", fill: "forwards" }
    );
  }
  await wait(lungeMs);

  if (hit) {
    playSound(pick(m.hit));
    const crack = move === "punch" && (potence || result.messy);
    if (crack) playClip("crack", target, { dir, fadeMs: 1400, maxMs: 4200 });
    if (!reduce) {
      if (result.messy || crack) impactFlash(result.messy ? "blood" : "white");
      shakeStage(crack ? 2 : 1);
      target.animate(
        [
          { translate: "0 0", rotate: "0deg" },
          { translate: `${dir * 22}px 0`, rotate: `${dir * 3}deg`, offset: 0.25 },
          { translate: "0 0", rotate: "0deg" }
        ],
        { duration: 360, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" }
      );
    }
    const media = target.querySelector(".mt-actor-media");
    media?.animate([{ filter: "brightness(2.4) saturate(0)" }, { filter: "brightness(1)" }], { duration: 220, easing: "ease-out" });
    if (move === "claw") playClip("claw", target, { dir, fallback: () => clawMarks(target) });
    if (move === "bite") {
      playClip("bite", target, { dir });
      biteDrain(attacker, target, m.hold);
    }
  } else {
    playSound("miss", 0.8);
    if (!reduce) {
      target.animate(
        [
          { translate: "0 0", rotate: "0deg" },
          { translate: `${dir * 34}px -6px`, rotate: `${dir * 4}deg`, offset: 0.4 },
          { translate: "0 0", rotate: "0deg" }
        ],
        { duration: 460, easing: "ease-out" }
      );
    }
  }

  callout(target, result, m);
  if (result.messy) setTimeout(() => playSound("messy", 0.8), 120);
  if (result.bestial) {
    setTimeout(() => playSound("bestial"), 150);
    attacker.querySelector(".mt-actor-media")?.animate(
      [{ filter: "sepia(1) saturate(4) hue-rotate(-40deg) brightness(0.8)" }, { filter: "none" }],
      { duration: 1400, easing: "ease-out" }
    );
  }

  if (hit && m.hold) await wait(m.hold);
  if (returnMs) {
    if (!reduce) {
      const back = attacker.animate(
        [
          { translate: `${gapX}px ${gapY}px`, rotate: `${dir * m.tilt * 0.5}deg` },
          { translate: "0 0", rotate: "0deg" }
        ],
        { duration: returnMs, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" }
      );
      lunge?.cancel(); // the return starts exactly where the lunge ended, so dropping the held pose now doesn't jump
      await back.finished.catch(() => {});
    }
  } else {
    // Grapple: hold the lunge until the real stage move (GM write) lands, then let go of the temporary pose.
    await wait(1600);
    lunge?.cancel();
  }
  attacker.style.zIndex = prevZ;
}

/** A gunshot: no lunge. The shooter kicks back with a muzzle flash, a round crosses the stage, and on a hit the target jerks with a blood burst. */
async function playShot(attacker, target, a, t, dir, m, result) {
  const reduce = reducedMotion();
  const hit = result.success;
  playSound(pick(m.hit));
  const fromX = dir > 0 ? a.right - a.width * 0.08 : a.left + a.width * 0.08;
  const fromY = a.top + a.height * 0.38;
  playClip("muzzle", attacker, { dir, point: [fromX, fromY] });
  if (!reduce) {
    attacker.animate(
      [{ translate: "0 0", rotate: "0deg" }, { translate: `${-dir * 10}px -3px`, rotate: `${-dir * 2.5}deg`, offset: 0.2 }, { translate: "0 0", rotate: "0deg" }],
      { duration: 320, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" }
    );
    shakeStage(0.6);
  }
  // The round: stretched so it leaves the muzzle and lands on the target's chest (or just past it, on a miss).
  const toX = t.left + t.width / 2 + (hit ? 0 : dir * t.width * 0.7);
  const toY = t.top + t.height * (hit ? 0.36 : 0.2);
  playClip("bullet", target, { dir, from: [fromX, fromY], to: [toX, toY] });
  await wait(330);
  if (hit) {
    playClip("wound", target, { dir, point: [t.left + t.width / 2, t.top + t.height * 0.36] });
    if (result.messy) impactFlash("blood");
    if (!reduce) {
      target.animate(
        [{ translate: "0 0", rotate: "0deg" }, { translate: `${dir * 26}px 2px`, rotate: `${dir * 4}deg`, offset: 0.2 }, { translate: "0 0", rotate: "0deg" }],
        { duration: 420, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)" }
      );
    }
    target.querySelector(".mt-actor-media")?.animate([{ filter: "brightness(2.2) saturate(0)" }, { filter: "brightness(1)" }], { duration: 200, easing: "ease-out" });
  } else {
    playSound("miss", 0.6);
    if (!reduce) target.animate([{ translate: "0 0" }, { translate: `${-dir * 8}px -4px`, offset: 0.3 }, { translate: "0 0" }], { duration: 380, easing: "ease-out" });
  }
  callout(target, result, m);
  if (result.messy) setTimeout(() => playSound("messy", 0.8), 120);
  if (result.bestial) {
    setTimeout(() => playSound("bestial"), 150);
    attacker.querySelector(".mt-actor-media")?.animate([{ filter: "sepia(1) saturate(4) hue-rotate(-40deg) brightness(0.8)" }, { filter: "none" }], { duration: 1400, easing: "ease-out" });
  }
}

function layer() {
  let el = document.getElementById("mt-bm-strike-layer");
  if (!el) {
    el = document.createElement("div");
    el.id = "mt-bm-strike-layer";
    document.body.appendChild(el);
  }
  return el;
}

/** The single impact frame: a hard flash for one beat, then gone. */
function impactFlash(kind) {
  const f = document.createElement("div");
  f.className = `mt-bm-impact mt-bm-impact-${kind}`;
  layer().appendChild(f);
  f.animate([{ opacity: 1 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: 170, easing: "ease-out" }).finished.then(() => f.remove(), () => f.remove());
}

function shakeStage(power = 1) {
  const stage = document.getElementById("minds-theater");
  const k = power;
  stage?.animate(
    [{ translate: "0 0" }, { translate: `${-5 * k}px ${2 * k}px` }, { translate: `${4 * k}px ${-2 * k}px` }, { translate: `${-2 * k}px ${k}px` }, { translate: "0 0" }],
    { duration: 180 * Math.sqrt(k), easing: "linear" }
  );
}

/** Plays one JB2A clip (a random variant) over the target and removes it when it ends. `cueAt` seconds from now is when the clip's own hit should land, so a clip with
 * a wind-up is started that much early; the punch is mirrored when the attacker comes from the right. The crack sits on the floor under the target, squashed for
 * perspective. If the file can't load (JB2A not installed), `fallback` runs instead. */
function playClip(kind, target, { dir = 1, cueAt = 0, fadeMs = 0, maxMs = 0, fallback = null, point = null, from = null, to = null } = {}) {
  const c = CLIPS[kind];
  if (!c) return;
  const r = mediaRect(target);
  const base = Math.min(r.width, r.height * 0.8);
  let w = base * c.size;
  let h = w * c.aspect;
  let cx;
  let cy;
  let scaleY = 1;
  let angle = 0;
  if (from && to) {
    // Stretch a projectile clip so its start sits on `from` and its hit (at ~85% of the frame) on `to`.
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const dist = Math.hypot(dx, dy);
    w = dist / 0.75;
    h = base * 0.5;
    [cx, cy] = from;
    angle = Math.atan2(dy, Math.abs(dx)) * (180 / Math.PI) * (dx < 0 ? -1 : 1);
  } else if (point) {
    [cx, cy] = point;
  } else if (kind === "crack") {
    cx = r.left + r.width / 2;
    cy = r.bottom + h * 0.08;
    scaleY = 0.36;
  } else if (kind === "punch" || kind === "slash") {
    cx = r.left + r.width / 2 - dir * r.width * 0.12;
    cy = r.top + r.height * 0.34;
  } else if (kind === "bite") {
    cx = r.left + r.width / 2 - dir * r.width * 0.08;
    cy = r.top + r.height * 0.24;
  } else {
    cx = r.left + r.width / 2;
    cy = r.top + r.height * 0.4;
  }
  const flip = (c.directional && dir < 0) || (c.randomFlip && Math.random() < 0.5) ? -1 : 1;
  const stretched = !!(from && to);

  const v = document.createElement("video");
  v.className = `mt-bm-clip mt-bm-clip-${kind}`;
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  Object.assign(v.style, {
    left: `${cx - w * c.at[0]}px`,
    top: `${cy - h * c.at[1]}px`,
    width: `${w}px`,
    height: `${h}px`,
    transformOrigin: `${c.at[0] * 100}% ${c.at[1] * 100}%`,
    transform: `${angle ? `rotate(${angle}deg) ` : ""}scale(${flip}, ${scaleY})`,
    objectFit: stretched ? "fill" : "contain"
  });
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    v.remove();
  };
  v.addEventListener("error", () => {
    finish();
    fallback?.();
  }, { once: true });
  v.addEventListener("ended", finish, { once: true });
  // Start early or late so the clip's hit lands `cueAt` seconds from now.
  const skip = Math.max(0, c.hitAt - cueAt);
  const delay = Math.max(0, cueAt - c.hitAt) * 1000;
  v.src = route(`${JB2A}${pick(c.files)}`);
  layer().appendChild(v);
  const t0 = performance.now();
  const start = () => {
    // Make up for however long the file took to load, so the hit still lands on the beat.
    const late = Math.max(0, performance.now() - t0 - delay) / 1000;
    const from = skip + late;
    if (from > 0) {
      try { v.currentTime = Math.min(from, c.hitAt); } catch (err) { /* not seekable: plays from the start */ }
    }
    v.play().catch(() => finish());
  };
  v.addEventListener("loadeddata", () => setTimeout(start, Math.max(0, delay - (performance.now() - t0))), { once: true });
  if (maxMs) {
    if (fadeMs) setTimeout(() => v.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fadeMs, fill: "forwards" }), Math.max(0, maxMs - fadeMs));
    setTimeout(finish, maxMs + 50);
  }
  setTimeout(finish, 9000); // never leave one behind
}

function overlayAt(target, cls) {
  const r = mediaRect(target);
  const el = document.createElement("div");
  el.className = cls;
  Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  layer().appendChild(el);
  return el;
}

/** Three red rakes across the target, drawn fast, then bled out. */
function clawMarks(target) {
  const el = overlayAt(target, "mt-bm-claw");
  el.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none">${[0, 1, 2]
    .map((i) => `<path d="M ${28 + i * 16} ${18 + i * 3} Q ${44 + i * 14} 50 ${40 + i * 16} ${78 + i * 3}" pathLength="1" style="animation-delay:${i * 45}ms"/>`)
    .join("")}</svg>`;
  el.animate([{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], { duration: 1500, easing: "ease-in" }).finished.then(() => el.remove(), () => el.remove());
}

/** Bite: the target pales while the attacker holds on, and a few drops run down its frame. (The two portraits overlap here, so there's no line to draw.) */
function biteDrain(attacker, target, holdMs) {
  target.querySelector(".mt-actor-media")?.animate(
    [{ filter: "none" }, { filter: "saturate(0.15) brightness(0.72) contrast(1.1)", offset: 0.6 }, { filter: "none" }],
    { duration: holdMs + 900, easing: "ease-in-out" }
  );
  const drips = overlayAt(target, "mt-bm-drips");
  drips.innerHTML = [18, 47, 71].map((x, i) => `<i style="left:${x}%;animation-delay:${120 + i * 210}ms"></i>`).join("");
  setTimeout(() => drips.remove(), holdMs + 2200);
}

/** The result word under the target (or the attacker, when there's no target): one beat, then it fades. */
function callout(el, result, m) {
  const r = mediaRect(el);
  const base = result.messy ? "Messy Critical" : result.bestial ? "Bestial Failure" : result.crit ? "Critical" : result.success ? m.word : "Miss";
  const n = result.damage ?? result.margin;
  const tag = result.damageType === "aggravated" ? " Agg" : "";
  const word = result.success && n ? `${base} · ${n}${tag}` : base;
  const kind = result.messy ? "messy" : result.bestial ? "bestial" : result.success ? "hit" : "miss";
  const c = document.createElement("div");
  c.className = `mt-bm-callout mt-bm-callout-${kind}`;
  c.textContent = word;
  c.style.left = `${r.left + r.width / 2}px`;
  c.style.top = `${r.top + r.height * 0.42}px`;
  layer().appendChild(c);
  const long = kind === "messy" || kind === "bestial";
  c.animate(
    [
      { opacity: 0, transform: "translate(-50%, -50%) scale(1.35)", letterSpacing: "0.5em" },
      { opacity: 1, transform: "translate(-50%, -50%) scale(1)", letterSpacing: "0.12em", offset: 0.12 },
      { opacity: 1, transform: "translate(-50%, -50%) scale(1)", offset: 0.75 },
      { opacity: 0, transform: "translate(-50%, -60%) scale(0.98)" }
    ],
    { duration: long ? 2200 : 1300, easing: "ease-out" }
  ).finished.then(() => c.remove(), () => c.remove());
}

/* ---------------- grapple state (read side) ---------------- */

const mtApi = () => game.modules.get("minds-theater")?.api ?? null;

/** {targetId, home:{x,y}} if this figure is holding someone, else null. */
export const grappleOf = (figureId) => mtApi()?.stage.ext.get(figureId, MODULE_ID)?.grapple ?? null;

/** The figure holding this one, or null. */
export function grappledBy(figureId) {
  return (mtApi()?.stage.figures() ?? []).find((f) => grappleOf(f.id)?.targetId === figureId) ?? null;
}

/** GM only: move `figureId` onto `targetId` and remember where it came from, or (targetId null) send it back home and clear the hold. */
export function setGrapple(figureId, targetId) {
  const api = mtApi();
  if (!api || !game.user.isGM) return;
  const figs = api.stage.figures();
  const me = figs.find((f) => f.id === figureId);
  if (!me) return;
  const ext = api.stage.ext.get(figureId, MODULE_ID) ?? {};
  if (!targetId) {
    const home = ext.grapple?.home;
    // ext writes merge, and a null value deletes that key.
    api.stage.update(figureId, { ...(home ? { x: home.x, y: home.y } : {}), ext: { [MODULE_ID]: { grapple: null } } });
    return;
  }
  const t = figs.find((f) => f.id === targetId);
  if (!t) return;
  const home = ext.grapple?.home ?? { x: Number(me.x ?? 50), y: Number(me.y ?? 100) };
  const side = Number(me.x ?? 50) <= Number(t.x ?? 50) ? -1 : 1;
  api.stage.update(figureId, {
    x: Math.round((Number(t.x ?? 50) + side * 5) * 10) / 10,
    y: Number(t.y ?? 100),
    ext: { [MODULE_ID]: { grapple: { targetId, home } } }
  });
}
