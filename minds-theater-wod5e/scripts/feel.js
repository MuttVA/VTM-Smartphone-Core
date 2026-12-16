// The "feel" layer (0.16): blood that builds up on a portrait as its Health fills, Hunger showing on a vampire who is close to the edge, a title card for a Messy
// Critical or Bestial Failure, a short fight ticker under the turn strip, and the Apply damage button on the contest chat card. Presentation only, except Apply,
// which writes the target's Health track (GM, or the target's owner).

import { MODULE_ID, isKindred } from "./adapter.js";

// Core 0.9.0: rolls by a character kept out of the Chronicle are left alone.
const keptOutMsg = m => !!globalThis.ChatMessage?.getSpeakerActor?.(m?.speaker)?.flags?.['vtm-chronicle-core']?.keptOut


const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const route = (p) => (foundry.utils?.getRoute ? foundry.utils.getRoute(p) : `/${p}`);
const reducedMotion = () => document.body.classList.contains("vtmc-reduce-motion") || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

/* ---------------- blood on the portrait ---------------- */

// Monk's Blood Splats (GPL-3) is installed alongside; its splats (white masks) are read in place, never copied, and tinted blood red here.
const SPLAT_DIR = "modules/monks-bloodsplats/images/blood/";
const SPLATS = [0, 5, 12, 40, 77, 101, 120, 33, 64, 150];

/** A stable small number per figure, so the same portrait always bleeds in the same places. */
function seed(str, n) {
  let h = 2166136261;
  for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1000) / 1000 + n * 0.618;
}
const frac = (x) => x - Math.floor(x);

/** 0–4: how bloodied a character looks. Aggravated counts for more. Read straight off the Actor: blood on a portrait is meant to be seen by everyone. */
export function bloodLevel(actor) {
  const h = actor?.system?.health;
  const max = Number(h?.max) || 0;
  if (!max) return { level: 0, agg: 0 };
  const sup = Number(h.superficial) || 0;
  const agg = Number(h.aggravated) || 0;
  const hurt = Math.min(1, (sup + agg * 1.6) / max);
  const level = hurt <= 0 ? 0 : hurt < 0.3 ? 1 : hurt < 0.55 ? 2 : hurt < 0.8 ? 3 : 4;
  return { level, agg: Math.min(1, agg / max) };
}

export function bloodKey(actor) {
  const b = bloodLevel(actor);
  return b.level ? `${b.level}|${b.agg.toFixed(1)}` : "";
}

export function bloodEl(figureId, actor) {
  const { level, agg } = bloodLevel(actor);
  if (!level) return null;
  const el = document.createElement("div");
  el.className = `mt-bm-blood mt-bm-blood-${level}${agg >= 0.3 ? " mt-bm-blood-agg" : ""}`;
  const count = [0, 1, 2, 3, 5][level];
  let html = "";
  for (let i = 0; i < count; i++) {
    const r = seed(figureId, i + 1);
    const img = SPLATS[Math.floor(frac(r * 7.3) * SPLATS.length)];
    const x = 8 + frac(r * 3.1) * 70;
    const y = 12 + frac(r * 5.7) * 62;
    const size = 30 + frac(r * 2.3) * 30 + level * 4;
    const rot = Math.floor(frac(r * 11.1) * 360);
    html += `<i style="left:${x}%;top:${y}%;width:${size}%;--rot:${rot}deg;--splat:url('${route(`${SPLAT_DIR}${img}.webp`)}')"></i>`;
  }
  el.innerHTML = html;
  return el;
}

/* ---------------- Hunger at the edge ---------------- */

/** Only what everyone at the table could see: a vampire at Hunger 4–5, or in frenzy, wears it. Lower Hunger stays hidden on the sheet. */
/**
 * How Hunger shows on a vampire's portrait (0.18.0: every step from 2 up, not only 4-5): "h2" a faint red edge, "h3" a slow breath, "h4" a heartbeat, "h5" a racing heartbeat
 * and the picture running red, "frenzy" the Beast out. Hunger 0-1 shows nothing. Whether it shows at all is the "Hunger looks" setting (hungerShows in main.js).
 */
export function hungerLook(actor) {
  const s = actor?.system;
  if (!s) return "";
  if (s.frenzyActive && (isKindred(actor) || s.gamesystem === "werewolf")) return "frenzy";
  if (!isKindred(actor)) return ""; // ghouls (and ghoul Quick SPCs) share the vampire game line but have no Hunger
  const v = Number(s.hunger?.value) || 0;
  return v >= 5 ? "h5" : v >= 4 ? "h4" : v >= 3 ? "h3" : v >= 2 ? "h2" : "";
}

export function hungerEl(look) {
  if (!look) return null;
  const el = document.createElement("div");
  el.className = `mt-bm-hunger-look mt-bm-hl-${look}`;
  return el;
}

/* ---------------- Messy Critical / Bestial Failure title card ---------------- */

const CARDS = {
  messy: { title: "Messy Critical", line: "The Beast wins, and it isn't pretty." },
  bestial: { title: "Bestial Failure", line: "The Beast takes its due." }
};

function layer() {
  let el = document.getElementById("mt-bm-strike-layer");
  if (!el) {
    el = document.createElement("div");
    el.id = "mt-bm-strike-layer";
    document.body.appendChild(el);
  }
  return el;
}

/** A band across the middle of the screen for a beat: blood red, letterboxed, then gone. */
export function titleCard(kind, name) {
  const c = CARDS[kind];
  if (!c) return;
  document.querySelector(".mt-bm-titlecard")?.remove();
  const el = document.createElement("div");
  el.className = `mt-bm-titlecard mt-bm-titlecard-${kind}`;
  el.innerHTML = `<div class="mt-bm-tc-band"><div class="mt-bm-tc-title">${c.title}</div><div class="mt-bm-tc-line">${name ? `<b>${esc(name)}</b> · ` : ""}${c.line}</div></div>`;
  layer().appendChild(el);
  const dur = reducedMotion() ? 1800 : 2400;
  el.animate(
    [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }],
    { duration: dur, easing: "ease-out" }
  ).finished.then(() => el.remove(), () => el.remove());
}

/* ---------------- fight ticker ---------------- */

const ticker = [];
const battleShowing = () => !!document.querySelector("#mt-battle-mode.mt-bm-showing");

/** One line per resolved strike, newest first, four at most. Kept per screen; a reload clears it. */
export function tick({ attacker, target, move, result }) {
  if (!attacker) return;
  const r = result ?? {};
  const n = r.damage ?? 0;
  const kind = r.messy ? "messy" : r.bestial ? "bestial" : r.success ? "hit" : "miss";
  const word = r.messy ? "Messy" : r.bestial ? "Bestial" : r.success ? (n ? `${n}${r.damageType === "aggravated" ? " Agg" : ""}` : "Hit") : "Miss";
  ticker.unshift({ attacker, target, move, word, kind, at: Date.now() });
  ticker.length = Math.min(ticker.length, 4);
  renderTicker();
}

export function renderTicker() {
  let el = document.getElementById("mt-bm-ticker");
  if (!battleShowing() || !ticker.length) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement("div");
    el.id = "mt-bm-ticker";
    document.body.appendChild(el);
  }
  el.innerHTML = ticker
    .map((t, i) => `<div class="mt-bm-tk mt-bm-tk-${t.kind}" style="--i:${i}"><span class="mt-bm-tk-who">${esc(t.attacker)}</span><span class="mt-bm-tk-arrow">${esc(t.move)}</span><span class="mt-bm-tk-who">${esc(t.target ?? "")}</span><span class="mt-bm-tk-word">${esc(t.word)}</span></div>`)
    .join("");
}

export function clearTicker() {
  ticker.length = 0;
  renderTicker();
}

/* ---------------- Apply damage ---------------- */

/** V5 Health: Superficial fills empty boxes; once the track is full, each new Superficial point turns a Superficial box Aggravated. Aggravated fills from the left. */
export function addDamage(health, amount, aggravated) {
  const max = Number(health?.max) || 0;
  let sup = Number(health?.superficial) || 0;
  let agg = Number(health?.aggravated) || 0;
  for (let i = 0; i < amount; i++) {
    if (aggravated) {
      if (agg >= max) break;
      agg += 1;
      if (sup + agg > max) sup = Math.max(0, max - agg);
    } else if (sup + agg < max) sup += 1;
    else if (sup > 0) {
      sup -= 1;
      agg += 1;
    } else break;
  }
  return { superficial: sup, aggravated: agg };
}

/* ---------------- auto-apply (0.21.0) ---------------- */

/** The "Apply damage automatically" world setting. */
const autoDamageOn = () => {
  try { return game.settings.get(MODULE_ID, "autoDamage") !== false; } catch (err) { return true; }
};

/** Lead GM only: writes a contest card's damage straight onto the Health track, once. Practice fights never do. */
async function autoApply(message) {
  if (!game.user.isGM || (game.users.activeGM && !game.users.activeGM.isSelf) || !autoDamageOn()) return;
  const data = message.getFlag(MODULE_ID, "damage");
  if (!data || message.getFlag(MODULE_ID, "applied") || message.getFlag(MODULE_ID, "practice")) return;
  const actor = await fromUuid(data.actorUuid);
  if (!actor) return;
  const next = addDamage(actor.system?.health, Number(data.amount) || 0, data.type === "aggravated");
  await actor.update({ "system.health.superficial": next.superficial, "system.health.aggravated": next.aggravated });
  await message.setFlag(MODULE_ID, "applied", "Battle Mode");
}

/** How hurt someone is, for the nameplate: "" | "impaired" (Health track full) | "torpor" (a Kindred, all Aggravated) | "down" (anyone else, all Aggravated).
 * V5: a full Health track means Impaired (-2 dice on physical pools); once every box is Aggravated a vampire falls into torpor and anyone else is dying. */
export function woundState(actor) {
  const h = actor?.system?.health;
  const max = Number(h?.max) || 0;
  if (!max) return "";
  const agg = Number(h.aggravated) || 0;
  const sup = Number(h.superficial) || 0;
  if (agg >= max) return isKindred(actor) ? "torpor" : "down";
  if (agg + sup >= max) return "impaired";
  return "";
}

async function applyFromCard(message, button) {
  const data = message.getFlag(MODULE_ID, "damage");
  if (!data || message.getFlag(MODULE_ID, "applied")) return;
  const actor = await fromUuid(data.actorUuid);
  if (!actor?.isOwner) return ui.notifications.warn("Only the GM or that character's player can apply this damage.");
  button.disabled = true;
  const next = addDamage(actor.system?.health, Number(data.amount) || 0, data.type === "aggravated");
  await actor.update({ "system.health.superficial": next.superficial, "system.health.aggravated": next.aggravated });
  if (message.isOwner) await message.setFlag(MODULE_ID, "applied", game.user.name);
  else button.outerHTML = `<div class="mt-bm-card-applied"><i class="fa-solid fa-droplet"></i> Applied</div>`;
}

export function initFeel() {
  Hooks.on("createChatMessage", (message) => {
    if (keptOutMsg(message)) return;
    autoApply(message).catch((err) => console.error("Mind's Theater — Battle Mode | auto damage failed", err));
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const btn = html.querySelector?.("[data-mt-apply]");
    if (!btn) return;
    const applied = message.getFlag(MODULE_ID, "applied");
    const data = message.getFlag(MODULE_ID, "damage");
    let actor = null;
    try { actor = data ? fromUuidSync(data.actorUuid) : null; } catch (err) { /* compendium or missing */ }
    if (applied) {
      btn.outerHTML = `<div class="mt-bm-card-applied"><i class="fa-solid fa-droplet"></i> Applied by ${esc(applied)}</div>`;
      return;
    }
    // Auto-apply is on and a GM is here to do it: no button, so nobody applies it a second time by hand.
    if (autoDamageOn() && game.users.activeGM && !message.getFlag(MODULE_ID, "practice")) {
      btn.outerHTML = `<div class="mt-bm-card-applied"><i class="fa-solid fa-droplet"></i> Applying&hellip;</div>`;
      return;
    }
    if (!actor?.isOwner) {
      btn.remove();
      return;
    }
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      applyFromCard(message, btn).catch((err) => {
        console.error("Mind's Theater — Battle Mode | apply damage failed", err);
        btn.disabled = false;
      });
    });
  });
}
