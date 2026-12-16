// Battle Mode and the VtM Chronicle Suite (0.19). Fights used to happen off the record: the Night Desk, the Co-Storyteller and the Dawn recap never heard of them.
// Now, on the lead GM's client only (one event per thing, however many GMs are connected), a fight posts to the Chronicle Wire:
//   battle.start  a fight breaks out (round 0 -> 1), with who is in it
//   battle.hit    a contest that drew blood (a Messy Critical hit is a warning)
//   battle.down   someone on the stage fills their Health track during a fight (Torpor for Kindred with a track full of Aggravated)
//   battle.end    the fight is over (round -> 0), with rounds, hits and who went down
// And the Beast: when a Kindred takes Aggravated damage, or any hit at Hunger 4 or more, the contest card gets a GM-only "Test for Frenzy" button that sends the
// Beast's own Frenzy prompt to that character's player (Terror for Aggravated, Fury otherwise). Nothing fires on its own: the GM decides.
// Everything here does nothing when Core (the wire) or the Beast isn't active.

import { MODULE_ID, roundOf, isKindred } from "./adapter.js";

// Core 0.9.0: rolls by a character kept out of the Chronicle are left alone.
const keptOutMsg = m => !!globalThis.ChatMessage?.getSpeakerActor?.(m?.speaker)?.flags?.['vtm-chronicle-core']?.keptOut


const CORE_ID = "vtm-chronicle-core";
const BEAST_ID = "vtm-chronicle-beast";
const SOURCE = MODULE_ID;

const wire = () => (game.modules.get(CORE_ID)?.active ? game.modules.get(CORE_ID)?.api?.wire ?? null : null);
const beast = () => (game.modules.get(BEAST_ID)?.active ? game.modules.get(BEAST_ID)?.api ?? null : null);
const isLeadGM = () => !!game.user.isGM && (game.users.activeGM?.isSelf ?? true);
const mtApi = () => game.modules.get("minds-theater")?.api ?? null;
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export { isKindred }; // lives in adapter.js since 0.20.0

/** The figures on the stage, as actors (unlinked portraits are skipped). */
function stageActors() {
  const out = [];
  for (const f of mtApi()?.stage?.figures?.() ?? []) {
    try {
      const a = f.actorUuid ? fromUuidSync(f.actorUuid) : null;
      if (a) out.push(a);
    } catch (err) { /* compendium or missing */ }
  }
  return out;
}

/* ---------------- the tally for one fight (lead GM, in memory) ---------------- */

let fight = null; // { startedAt, hits, messy, down: [names] }
let lastRound = 0;

function startFight() {
  fight = { startedAt: Date.now(), hits: 0, messy: 0, down: [] };
  const names = [...new Set(stageActors().map((a) => a.name))];
  wire()?.emit("battle.start", {
    title: "A fight breaks out",
    detail: names.length ? names.join(", ") : "",
    icon: "fa-solid fa-hand-fist",
    severity: "warn",
    source: SOURCE,
    data: { fighters: names }
  });
}

function endFight(rounds) {
  const f = fight ?? { hits: 0, messy: 0, down: [] };
  fight = null;
  const bits = [`${rounds} ${rounds === 1 ? "round" : "rounds"}`, `${f.hits} ${f.hits === 1 ? "hit" : "hits"}`];
  if (f.messy) bits.push(`${f.messy} Messy`);
  if (f.down.length) bits.push(`down: ${f.down.join(", ")}`);
  wire()?.emit("battle.end", {
    title: "The fight is over",
    detail: bits.join(" · "),
    icon: "fa-solid fa-flag-checkered",
    severity: f.down.length ? "warn" : "info",
    source: SOURCE,
    data: { rounds, hits: f.hits, messy: f.messy, down: f.down }
  });
}

function onSetting(setting) {
  if (setting?.key !== `${MODULE_ID}.round` || !isLeadGM()) return;
  const now = roundOf();
  if (lastRound === 0 && now > 0) startFight();
  else if (lastRound > 0 && now === 0) endFight(lastRound);
  lastRound = now;
}

/* ---------------- hits (the contest card) ---------------- */

function onContestCard(message) {
  if (!isLeadGM()) return;
  const c = message.getFlag(MODULE_ID, "contest");
  if (!c || c.practice || !["hit", "messy", "counter"].includes(c.kind) || !c.damage) return; // a practice fight stays off the record
  if (fight) {
    fight.hits += 1;
    if (c.kind === "messy") fight.messy += 1;
  }
  const typeWord = c.damageType === "aggravated" ? "Aggravated" : "Superficial";
  wire()?.emit("battle.hit", {
    title: c.kind === "counter" ? `${c.hitter} counters ${c.hurt}` : `${c.hitter} hits ${c.hurt}${c.kind === "messy" ? " (Messy Critical)" : ""}`,
    detail: `${c.damage} ${typeWord}${c.move ? ` · ${c.move}` : ""}`,
    icon: c.kind === "messy" ? "fa-solid fa-burst" : "fa-solid fa-droplet",
    severity: c.kind === "messy" || c.damageType === "aggravated" ? "warn" : "info",
    source: SOURCE,
    actorId: c.hurtActorId ?? null,
    data: c
  });
}

/* ---------------- someone goes down ---------------- */

const downNow = new Set(); // actor ids with a full Health track, so a second update doesn't post twice

function healthFull(actor) {
  const h = actor.system?.health ?? {};
  const max = Number(h.max) || 0;
  return max > 0 && (Number(h.superficial) || 0) + (Number(h.aggravated) || 0) >= max;
}

function onActorUpdate(actor, change) {
  if (!isLeadGM() || !foundry.utils.hasProperty(change, "system.health")) return;
  const full = healthFull(actor);
  if (!full) return void downNow.delete(actor.id);
  if (downNow.has(actor.id) || !roundOf()) return;
  if (!stageActors().some((a) => a.id === actor.id)) return;
  downNow.add(actor.id);
  const h = actor.system.health;
  const torpor = isKindred(actor) && (Number(h.aggravated) || 0) >= (Number(h.max) || 0);
  const state = torpor ? "falls into Torpor" : isKindred(actor) ? "is down (Health full)" : "is down";
  if (fight) fight.down.push(actor.name);
  wire()?.emit("battle.down", {
    title: `${actor.name} ${state}`,
    detail: torpor ? "Every Health box is Aggravated." : "",
    icon: torpor ? "fa-solid fa-skull-crossbones" : "fa-solid fa-skull",
    severity: "danger",
    source: SOURCE,
    actorId: actor.id
  });
}

/* ---------------- the Beast: Test for Frenzy on the contest card ---------------- */

/** What frenzy (if any) a hit suggests: Terror for Aggravated damage to a Kindred, Fury for any hit on a Kindred at Hunger 4+. */
export function frenzySuggestion(actor, damageType) {
  if (!isKindred(actor)) return null;
  if (damageType === "aggravated") return { trigger: "terror", label: "Terror", reason: "Aggravated damage in a fight." };
  if ((Number(actor.system?.hunger?.value) || 0) >= 4) return { trigger: "fury", label: "Fury", reason: "Hurt in a fight with the Beast this close." };
  return null;
}

function decorateCard(message, html) {
  const c = message.getFlag(MODULE_ID, "contest");
  if (!c?.hurtActorUuid || !c.damage || !game.user.isGM || !beast()) return;
  let actor = null;
  try { actor = fromUuidSync(c.hurtActorUuid); } catch (err) { return; }
  const s = frenzySuggestion(actor, c.damageType);
  const card = html.querySelector?.(".mt-bm-card");
  if (!s || !card || card.querySelector(".mt-bm-card-frenzy")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "mt-bm-card-frenzy";
  btn.dataset.tooltip = "GM only: sends the Beast's Frenzy prompt to this character's player.";
  btn.innerHTML = `<i class="fa-solid fa-fire"></i> Test ${esc(actor.name)} for ${esc(s.label)} Frenzy`;
  btn.addEventListener("click", async (ev) => {
    ev.preventDefault();
    btn.disabled = true;
    try {
      await beast().callFrenzy(actor, { trigger: s.trigger, reason: s.reason });
    } catch (err) {
      console.error("Mind's Theater — Battle Mode | frenzy prompt failed", err);
      btn.disabled = false;
    }
  });
  card.appendChild(btn);
}

export function initChronicle() {
  lastRound = roundOf();
  if (isLeadGM() && lastRound > 0) fight = { startedAt: Date.now(), hits: 0, messy: 0, down: [] }; // a reload mid-fight keeps counting, without a second "fight breaks out"
  for (const a of stageActors()) if (healthFull(a)) downNow.add(a.id);
  Hooks.on("updateSetting", onSetting);
  Hooks.on("createSetting", onSetting);
  Hooks.on("createChatMessage", (m) => { if (keptOutMsg(m)) return; try { onContestCard(m); } catch (err) { console.error("Mind's Theater — Battle Mode | wire post failed", err); } });
  Hooks.on("updateActor", (a, change) => { if (a?.flags?.["vtm-chronicle-core"]?.keptOut) return; try { onActorUpdate(a, change); } catch (err) { console.error("Mind's Theater — Battle Mode | wire post failed", err); } });
  Hooks.on("renderChatMessageHTML", (m, html) => { try { decorateCard(m, html); } catch (err) { console.error("Mind's Theater — Battle Mode | frenzy button failed", err); } });
}
