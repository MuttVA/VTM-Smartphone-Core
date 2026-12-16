// Persistent Discipline/Gift/Edge auras. When a Power roll made from the dock succeeds, the figure gets a colored ring for that Discipline (or Gift/Edge) that
// stays until the owner or the GM clicks it off in the dock. One color per Discipline, no presets and no animation engine behind it.
//
// wod5e's _rollItem (see rolls.js) never hands the roll back to its caller, so success is read off the resulting ChatMessage: pool-editor.js registers a short-lived
// "pending" entry right before rolling, and the createChatMessage listener here matches it back by actor + roll title (wod5e sets the title to the item's name).

import { activePowersOf } from "./adapter.js";
import { requestSetActivePowers } from "./relay.js";
import { claimRoll, registerPeek, isRouseTitle } from "./claims.js";

// Core 0.9.0: rolls by a character kept out of the Chronicle are left alone.
const keptOutMsg = m => !!globalThis.ChatMessage?.getSpeakerActor?.(m?.speaker)?.flags?.['vtm-chronicle-core']?.keptOut


/** One color per Discipline (wod5e's own system.discipline keys), with a few Gift/Edge fallbacks. Anything unknown uses the neutral steel-blue. */
const AURA_COLORS = {
  animalism: "#8a6d3b",
  auspex: "#6fa8dc",
  celerity: "#d9c36a",
  dominate: "#7c5cbf",
  fortitude: "#8d97a5",
  obfuscate: "#5a6178",
  potence: "#b5532d",
  presence: "#c94f86",
  protean: "#5f8f4e",
  sorcery: "#9e1b1b",
  bloodsorcery: "#9e1b1b",
  oblivion: "#3b5568",
  alchemy: "#4fa39b",
  thinbloodalchemy: "#4fa39b",
  rituals: "#9e1b1b",
  ceremonies: "#3b5568",
  // The chronicle's own Disciplines (vtm-chronicle-library's customDisciplines and the Remastered imports).
  chimerstry: "#f0c3ff",
  dementation: "#e0d43a",
  obtenebration: "#2f4a7a",
  valeren: "#f2efe6",
  vicissitude: "#d4917f",
  quietus: "#2fb36b",
  serpentis: "#a07a2c",
  koldunic: "#ff7a1a",
  koldunicsorcery: "#ff7a1a",
  necromancy: "#b9e6dc"
};
const DEFAULT_COLOR = "#789ea7";

/** Older saves stored preset ids like "core:presence"; strip any "namespace:" prefix so they still map to a Discipline. */
export const auraKey = (id) => String(id ?? "").split(":").pop().trim().toLowerCase();
export const auraColor = (id) => AURA_COLORS[auraKey(id).replace(/[\s_-]/g, "")] ?? DEFAULT_COLOR;
export const auraLabel = (id) => {
  const key = auraKey(id);
  const i18n = game.i18n?.localize?.(`WOD5E.Disciplines.${key.charAt(0).toUpperCase()}${key.slice(1)}`);
  if (i18n && !i18n.startsWith("WOD5E.")) return i18n;
  return key.replace(/[_-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
};

/** The aura a Power item would leave: its Discipline for Vampire, otherwise its Gift/Edge grouping, otherwise its own name. */
export function auraKeyForItem(item) {
  const s = item?.system ?? {};
  return auraKey(s.discipline || s.giftType || s.edge || item?.name || "");
}

let pending = [];

/** Call right before rolling a Power from the dock. No-op without everything needed to match the roll back. */
export function registerPendingAura({ actor, title, figureId, key }) {
  if (!actor || !title || !figureId || !key) return;
  pending.push({ actorId: actor.id, title, figureId, key, expiresAt: Date.now() + 15000 });
}

function matchTitle(pendingTitle, rollTitle) {
  if (!rollTitle) return false;
  if (pendingTitle === rollTitle) return true;
  const dash = rollTitle.lastIndexOf(" - ");
  return dash >= 0 && pendingTitle === rollTitle.slice(dash + 3).trim();
}

/** A single rolled pool's own success, the same way wod5e computes it for display (it never stores the boolean on the message). */
function wasSuccessful(roll) {
  const total = roll.total ?? 0;
  const difficulty = roll.options?.difficulty ?? 0;
  return total > 0 && (difficulty === 0 || total >= difficulty);
}

function handleChatMessage(message) {
  const authorId = message.author?.id ?? message.user?.id;
  if (authorId !== game.userId) return; // only the client that queued the pending entry can match it
  const roll = message.rolls?.[0];
  if (!roll || roll.options?.system === undefined) return; // not a wod5e roll
  const now = Date.now();
  pending = pending.filter((p) => p.expiresAt > now);
  const actor = ChatMessage.getSpeakerActor(message.speaker);
  if (!actor) return;
  const idx = pending.findIndex((p) => p.actorId === actor.id && matchTitle(p.title, roll.options?.title ?? ""));
  if (idx < 0) return;
  claimRoll(message);
  // 0.23.1: the Power's Rouse check arrives first and isn't the Power's own roll; keep waiting for that one.
  if (isRouseTitle(roll.options?.title)) return;
  const [entry] = pending.splice(idx, 1);
  if (!wasSuccessful(roll)) return;
  const current = activePowersOf(entry.figureId);
  if (current.some((id) => auraKey(id) === entry.key)) return;
  requestSetActivePowers(actor, entry.figureId, [...current, entry.key]);
}

export function initAuras() {
  registerPeek((message) => {
    const authorId = message.author?.id ?? message.user?.id;
    if (authorId !== game.userId) return false;
    const title = message.rolls?.[0]?.options?.title ?? "";
    const actor = ChatMessage.getSpeakerActor(message.speaker);
    const now = Date.now();
    return !!actor && !!title && pending.some((p) => p.expiresAt > now && p.actorId === actor.id && matchTitle(p.title, title));
  });
  Hooks.on("createChatMessage", (message) => {
    if (keptOutMsg(message)) return;
    try { handleChatMessage(message); } catch (err) { console.error("Mind's Theater — Battle Mode | aura check failed", err); }
  });
}
