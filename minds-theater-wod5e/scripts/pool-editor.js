// Editable multi-trait dice pools before rolling an Attack/Discipline/Gift/Edge, or a player's own named custom Attack. `item.system.dicepool` is a flat, fully
// user-editable object ({<id>: {path}}) — the exact same shape wod5e's own item-sheet editor writes to (system/item/scripts/dicepools.js) — and wod5e's native
// `_rollItem` (see rolls.js) only ever READS it, never writes or persists it, so building a never-saved Item clone carrying an edited pool rolls through the real
// native pipeline (same macros/cost/flavor handling) without ever touching the actor's actual saved Item. Specialties and ad-hoc one-off bonus dice don't need any UI
// here at all: _rollItem always rolls with quickRoll:false (confirmed by reading its source), so wod5e's own native roll dialog — with its own situational-modifier
// checkboxes (including Specialties) and "Add Custom Modifier" control — opens right after this editor's own "Roll", for every roll this file produces.

import { UNARMED_POOL, saveCustomAttack, deleteCustomAttack, targetOf, activePowersOf, isKindred, isQuickSpc, sideOf } from "./adapter.js";
import { rollItem, spcPool, quickPoolRoll } from "./rolls.js";
import { requestSetActivePowers } from "./relay.js";
import { registerPendingAura, auraKeyForItem, auraKey } from "./auras.js";
import { registerPendingStrike, MOVES, strikeForWeapon, damageControlsHtml, wireDamageControls, defaultDamage } from "./strikes.js";
import { hasNoPool, weaponPool, poolLabel } from "./weapons.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** The Actor of the figure this one is targeting, if any (to pick a sensible damage type). */
function targetActorOf(figureId) {
  const t = targetOf(figureId);
  if (!t || t === figureId) return null;
  const f = game.modules.get("minds-theater")?.api?.stage.figures().find((x) => x.id === t);
  try { return f?.actorUuid ? fromUuidSync(f.actorUuid) : null; } catch (err) { return null; }
}

/** For a Quick SPC: a line saying which of its own pools the roll really uses (it has no Attributes or Skills to add up). */
function spcNote(actor, entries) {
  if (!isQuickSpc(actor)) return "";
  const pool = spcPool(actor, entries.map((e) => e.path));
  if (!pool.label) return "";
  return `<p class="mt-bm-pe-note mt-bm-pe-spc"><i class="fa-solid fa-user-secret"></i> Quick SPC: rolls its <b>${esc(pool.label)}</b> pool (${pool.dice} ${pool.dice === 1 ? "die" : "dice"}).</p>`;
}

/* ---------------- mob attacks (0.21.0, GM) ---------------- */

/** The attacker's side-mates on the stage who could pile in on the same target: same side (Coterie or Opposition), linked to an Actor, not the attacker or the
 * target. GM only, since only the GM runs more than one character. */
function mobCandidates(figureId) {
  if (!game.user.isGM) return [];
  const side = sideOf(figureId);
  if (side === "neutral") return [];
  const target = targetOf(figureId);
  if (!target || target === figureId) return [];
  const out = [];
  for (const f of game.modules.get("minds-theater")?.api?.stage.figures() ?? []) {
    if (f.id === figureId || f.id === target || sideOf(f.id) !== side || !f.actorUuid) continue;
    let actor = null;
    try { actor = fromUuidSync(f.actorUuid); } catch (err) { /* gone */ }
    if (actor) out.push({ figure: f, actor });
  }
  return out;
}

function mobHtml(figureId) {
  const list = mobCandidates(figureId);
  if (!list.length) return "";
  return `<div class="mt-bm-pe-mob">
    <div class="mt-bm-pe-mob-head"><i class="fa-solid fa-users"></i> Mob: also attack with</div>
    <div class="mt-bm-pe-mob-list">${list
      .map(({ figure }) => `<label class="mt-bm-pe-mob-pick"><input type="checkbox" value="${esc(figure.id)}"><img src="${esc(figure.src)}" alt=""><span>${esc(figure.name || "Someone")}</span></label>`)
      .join("")}</div>
    <div class="mt-bm-pe-mob-row"><button type="button" class="mt-bm-pe-mob-all">All</button><small>Each rolls the same move on their own pool, no dialog. The defender answers them one by one, a die down for each extra attacker.</small></div>
  </div>`;
}

function wireMob(el) {
  el.querySelector(".mt-bm-pe-mob-all")?.addEventListener("click", () => {
    const boxes = [...el.querySelectorAll(".mt-bm-pe-mob-pick input")];
    const on = !boxes.every((b) => b.checked);
    boxes.forEach((b) => (b.checked = on));
  });
  return () => [...el.querySelectorAll(".mt-bm-pe-mob-pick input:checked")].map((b) => b.value);
}

/** Rolls the same strike for each picked mob member, a beat apart. */
function rollMob(memberIds, { title, paths, modifier, move, damage, targetId }) {
  const figures = game.modules.get("minds-theater")?.api?.stage.figures() ?? [];
  memberIds.forEach((id, i) => {
    const f = figures.find((x) => x.id === id);
    let actor = null;
    try { actor = f?.actorUuid ? fromUuidSync(f.actorUuid) : null; } catch (err) { actor = null; }
    if (!actor) return;
    setTimeout(() => {
      registerPendingStrike({ actor, title, figureId: id, targetId, move, damage });
      quickPoolRoll(actor, title, paths, modifier);
    }, 450 * (i + 1));
  });
}

/** A grapple does no damage, whatever the margin: it only takes hold (V5). Shown in place of the damage block. */
const GRAPPLE_NOTE = `<p class="mt-bm-pe-note mt-bm-pe-grapple"><i class="fa-solid fa-hands"></i> A Grapple does no damage. If it wins, the target is <b>grappled</b>.</p>`;

const UNARMED_IMG = "icons/skills/melee/unarmed-punch-fist-white.webp";

const DICEPOOL_LIST_PATH = "/systems/wod5e/system/api/dicepool-list.js";
let cachedGetDicepoolList = null;
async function getDicepoolListFn() {
  if (cachedGetDicepoolList) return cachedGetDicepoolList;
  try {
    const mod = await import(DICEPOOL_LIST_PATH);
    if (typeof mod.getDicepoolList === "function") cachedGetDicepoolList = mod.getDicepoolList;
  } catch (err) {
    console.error("Mind's Theater — Battle Mode | couldn't load wod5e's dicepool-list.js:", err);
  }
  return cachedGetDicepoolList;
}

/** The valid trait options for `item`'s owner's game line (Attributes+Skills always, plus Disciplines for vampire / Renown for werewolf) — wod5e's own item sheet sets
 * `item.system.gamesystem` in-memory (never persisted) right before asking for this list, since an Item doesn't carry its owner's game line on its own; mirrored here, or
 * Discipline/Renown options would silently vanish. Returns [] (not a throw) if wod5e's own list function can't be reached, so the editor still opens with an empty picker. */
async function getDicepoolOptions(actor, item) {
  const fn = await getDicepoolListFn();
  if (!fn) return [];
  item.system.gamesystem = actor?.system?.gamesystem;
  return fn(item);
}

/** A real owned Item's saved pool, or Unarmed's synthetic default, as a flat array the editor can render: [{id, path}]. */
function poolEntries(item) {
  const dicepool = item?.system?.dicepool;
  if (dicepool && !hasNoPool(item)) return Object.entries(dicepool).map(([id, v]) => ({ id, path: v?.path ?? "" }));
  // 0.23.0: a weapon with no pool on its sheet gets its V5 pool (a shotgun is Dexterity + Firearms), not Strength + Brawl.
  const base = item?.type === "weapon" ? weaponPool(item) : UNARMED_POOL;
  return base.map((e, i) => ({ id: `u${i}`, path: e.path }));
}

/** For a real weapon with no pool on its sheet: says which pool it rolls, with a button to save that onto the weapon so the sheet rolls it too. */
function noPoolNote(actor, item) {
  if (item?.type !== "weapon" || !hasNoPool(item)) return "";
  const save = actor?.isOwner ? ` <button type="button" class="mt-bm-pe-savepool" data-tooltip="Save this pool onto the weapon, so rolling it from the sheet uses it too">Save to weapon</button>` : "";
  return `<p class="mt-bm-pe-note mt-bm-pe-nopool"><i class="fa-solid fa-circle-info"></i> No dice pool on this weapon's sheet, so it rolls <b>${esc(poolLabel(weaponPool(item)))}</b>.${save}</p>`;
}

/** A never-persisted Item carrying the given pool. `baseData` is a plain data object (real Item.toObject(), or a synthetic weapon-shaped object for Unarmed/a custom
 * Attack). Safe to pass straight to rollItem() — _rollItem only ever reads `.system`/`.name`/`.type` off an item, confirmed by reading its full source. */
function buildEphemeralItem(actor, baseData, entries) {
  const data = foundry.utils.deepClone(baseData);
  delete data._id; // never reuse a real Item's id for a clone that's never persisted — a fresh id avoids any chance of colliding with the real embedded Item or a
  // previous roll's own ephemeral clone (e.g. re-rolling the same weapon twice in a row)
  data.system = data.system ?? {};
  data.system.dicepool = Object.fromEntries(entries.filter((e) => e.path).map((e) => [e.id, { path: e.path }]));
  return new Item.implementation(data, { parent: actor });
}

let editor = null;
let editorAway = null;

function closePoolEditor() {
  // Must always run together — see the matching note in overlay.js's closePicker(): leaving the "away" listener behind after a normal in-editor click used to mean
  // it was still armed the next time a flyout opened, and would fire on that NEW flyout's own first pointerdown (capture-phase, so it runs before the clicked
  // button's own click listener), yanking the flyout away before the click could register. That's why Roll/Save only ever worked once per session.
  if (editorAway) {
    document.removeEventListener("pointerdown", editorAway, true);
    editorAway = null;
  }
  editor?.remove();
  editor = null;
}
export { closePoolEditor };

function optionsHtml(options, selected) {
  const groups = new Map();
  for (const o of options) {
    if (!groups.has(o.group)) groups.set(o.group, []);
    groups.get(o.group).push(o);
  }
  let html = "";
  for (const [group, opts] of groups) {
    html += `<optgroup label="${esc(group)}">${opts.map((o) => `<option value="${esc(o.value)}" ${o.value === selected ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</optgroup>`;
  }
  return html;
}

function rowHtml(entry, options) {
  return `<div class="mt-bm-pe-row" data-id="${esc(entry.id)}">
    <select class="mt-bm-pe-select">${optionsHtml(options, entry.path)}</select>
    <button type="button" class="mt-bm-pe-remove" data-tooltip="Remove this trait">&times;</button>
  </div>`;
}

function readEntries() {
  return [...editor.querySelectorAll(".mt-bm-pe-row")].map((row) => ({ id: row.dataset.id, path: row.querySelector("select")?.value ?? "" }));
}

/** A quiet hint when the striking figure has no target yet: the roll still works, there's just no one to hit on screen. */
function noTargetNote(figureId) {
  const t = targetOf(figureId);
  return t && t !== figureId ? "" : `<p class="mt-bm-pe-note">No target picked, so the strike won't play. Set one with Target in the dock.</p>`;
}

function armAway(anchor) {
  editorAway = (ev) => {
    if (!editor?.contains(ev.target) && !anchor.contains(ev.target)) closePoolEditor();
  };
  document.addEventListener("pointerdown", editorAway, true);
}

/** Builds and mounts the flyout shell shared by both openPoolEditor and openCustomAttackEditor: the trait rows, "+ Add trait", positioning and the click-outside-close
 * wiring. `headHtml` is whatever goes above the rows (a plain name, or an editable name field); `buttonsHtml` is whatever goes below (Roll, or Save/Delete/Roll);
 * callers wire their own button clicks after this returns the mounted element. */
function mountEditorShell(anchor, headHtml, entries, options, buttonsHtml, extraHtml = "") {
  closePoolEditor();
  editor = document.createElement("div");
  editor.id = "mt-bm-pool-editor";
  editor.innerHTML = `
    ${headHtml}
    <div class="mt-bm-pe-rows">${entries.map((e) => rowHtml(e, options)).join("")}</div>
    <button type="button" class="mt-bm-pe-add">+ Add trait</button>
    ${extraHtml}
    <div class="mt-bm-pe-buttons">${buttonsHtml}</div>
  `;
  document.body.appendChild(editor);
  const r = anchor.getBoundingClientRect();
  editor.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - 280))}px`;
  editor.style.top = `${Math.max(6, Math.min(r.bottom + 6, window.innerHeight - editor.offsetHeight - 10))}px`;

  editor.querySelectorAll(".mt-bm-pe-remove").forEach((b) => b.addEventListener("click", () => b.closest(".mt-bm-pe-row")?.remove()));
  editor.querySelector(".mt-bm-pe-add")?.addEventListener("click", () => {
    const rows = editor.querySelector(".mt-bm-pe-rows");
    const row = document.createElement("div");
    row.innerHTML = rowHtml({ id: foundry.utils.randomID(8), path: options[0]?.value ?? "attributes.strength" }, options);
    rows.appendChild(row.firstElementChild);
  });

  setTimeout(() => armAway(anchor));
  return editor;
}

/** `item.type`-based bucket: "weapon" for a real weapon Item, "power" for a Discipline/Gift/Edge (only these leave an aura), "unarmed"/"custom" handled by
 * their own callers directly. */
function kindOfItem(item) {
  if (!item) return "unarmed";
  if (item.type === "weapon") return "weapon";
  if (["power", "gift", "edgepool"].includes(item.type)) return "power";
  return "weapon";
}

/** `item` is a real owned Item, or `null`/`undefined` for Unarmed. `figureId` is the rolling figure (a Power's aura lands on it; a strike starts from it).
 * `move` (punch/claw/grapple/bite, Unarmed only) names the brawl strike strikes.js plays once the roll resolves — and the roll itself, so chat reads "Claw". */
/** How many Rouse checks a vampire Power costs (0 for anything else). */
function rouseCost(actor, item) {
  if (!isKindred(actor) || item?.type !== "power") return 0; // ghouls don't Rouse
  return Math.max(0, Number(item.system?.cost) || 0);
}

/** A Power with no dice pool (Fortitude's Resilience, Celerity's Cat's Grace, Potence's Lethal Body...) isn't rolled: it's switched on. This asks once, makes the
 * Rouse check through wod5e's own rouse.js (the same call _rollItem makes after a Power roll), and lights the Power's aura on the figure. */
async function openActivate(anchor, actor, item, figureId) {
  closePoolEditor();
  const cost = rouseCost(actor, item);
  editor = document.createElement("div");
  editor.id = "mt-bm-pool-editor";
  editor.innerHTML = `
    <div class="mt-bm-pe-head">${esc(item.name)}</div>
    <p class="mt-bm-pe-note mt-bm-pe-activate-note">No roll needed. ${cost ? `Activating it costs <b>${cost} Rouse ${cost === 1 ? "check" : "checks"}</b>.` : "Activating it is free."}</p>
    <div class="mt-bm-pe-buttons"><button type="button" class="mt-bm-pe-roll mt-bm-pe-activate"><i class="fa-solid fa-droplet"></i> ${cost ? "Rouse and activate" : "Activate"}</button></div>`;
  document.body.appendChild(editor);
  const r = anchor.getBoundingClientRect();
  editor.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - 280))}px`;
  editor.style.top = `${Math.max(6, Math.min(r.bottom + 6, window.innerHeight - editor.offsetHeight - 10))}px`;
  editor.querySelector(".mt-bm-pe-activate")?.addEventListener("click", async () => {
    closePoolEditor();
    if (cost) {
      try {
        const mod = await import("/systems/wod5e/system/actor/vtm/scripts/rouse.js");
        await mod._onRouseCheck(actor, item);
      } catch (err) {
        console.error("Mind's Theater — Battle Mode | Rouse check failed", err);
        ui.notifications.warn("Battle Mode couldn't reach wod5e's Rouse check. Roll it from the sheet.");
      }
    }
    const key = auraKeyForItem(item);
    const current = activePowersOf(figureId);
    if (key && !current.some((id) => auraKey(id) === key)) requestSetActivePowers(actor, figureId, [...current, key]);
  });
  setTimeout(() => armAway(anchor));
}

export async function openPoolEditor(anchor, actor, item, figureId, move = null) {
  if (item && kindOfItem(item) === "power" && !Object.keys(item.system?.dicepool ?? {}).length) return openActivate(anchor, actor, item, figureId);
  const moveLabel = !item && MOVES[move] ? MOVES[move].label : null;
  const baseData = item?.toObject?.() ?? { name: moveLabel ?? "Unarmed", type: "weapon", img: UNARMED_IMG, system: { dicepool: {}, description: "", modifier: 0 } };
  const entries = !item && MOVES[move]?.pool ? MOVES[move].pool.map((e, i) => ({ id: `m${i}`, path: e.path })) : poolEntries(item);
  const options = await getDicepoolOptions(actor, item ?? new Item.implementation(foundry.utils.deepClone(baseData), { parent: actor }));
  const kind = kindOfItem(item);
  // A real weapon plays a strike too: guns shoot, every other weapon is a knife slash.
  const strikeMove = moveLabel ? move : item && kind === "weapon" ? strikeForWeapon(item) : null;

  const el = mountEditorShell(
    anchor,
    `<div class="mt-bm-pe-head">${esc(baseData.name || "Unarmed")}</div>${strikeMove ? noTargetNote(figureId) : ""}${noPoolNote(actor, item)}${spcNote(actor, entries)}${rouseCost(actor, item) ? `<p class="mt-bm-pe-note mt-bm-pe-rouse"><i class="fa-solid fa-droplet"></i> Rouses ${rouseCost(actor, item)}&times; when rolled.</p>` : ""}`,
    entries,
    options,
    `<button type="button" class="mt-bm-pe-roll">Roll</button>`,
    (strikeMove === "grapple" ? GRAPPLE_NOTE : strikeMove ? damageControlsHtml(defaultDamage(strikeMove, targetActorOf(figureId), item)) : "") + (strikeMove ? mobHtml(figureId) : "")
  );
  el.querySelector(".mt-bm-pe-savepool")?.addEventListener("click", async (ev) => {
    const rows = readEntries().filter((e) => e.path);
    if (!rows.length) return;
    try {
      await item.update({ "system.dicepool": Object.fromEntries(rows.map((e, i) => [foundry.utils.randomID(8), { path: e.path }])) });
      ev.currentTarget?.closest?.(".mt-bm-pe-nopool")?.remove();
      ui.notifications.info(`${item.name} now rolls ${poolLabel(rows)} from the sheet too.`);
    } catch (err) {
      console.error("Mind's Theater — Battle Mode | couldn't save the weapon's pool", err);
    }
  });
  const readDamage = wireDamageControls(el);
  const readMob = wireMob(el);
  el.querySelector(".mt-bm-pe-roll")?.addEventListener("click", () => {
    const ephemeral = buildEphemeralItem(actor, baseData, readEntries());
    // Only a real Power (Discipline/Gift/Edge) can leave a persistent aura, and only if the roll succeeds — see auras.js.
    if (kind === "power") registerPendingAura({ actor, title: ephemeral.name, figureId, key: auraKeyForItem(item) });
    // Potence counts if it's in the pool or its aura is already lit on this figure (the crack under the target on a punch).
    const potence = readEntries().some((e) => /potence/i.test(e.path)) || activePowersOf(figureId).some((id) => auraKey(id) === "potence");
    if (strikeMove) registerPendingStrike({ actor, title: ephemeral.name, figureId, targetId: targetOf(figureId), move: strikeMove, potence, damage: readDamage() });
    const mob = strikeMove ? readMob() : [];
    if (mob.length) {
      rollMob(mob, { title: ephemeral.name, paths: readEntries().map((e) => e.path).filter(Boolean), modifier: Number(ephemeral.system?.modifier) || 0, move: strikeMove, damage: readDamage(), targetId: targetOf(figureId) });
    }
    rollItem(actor, ephemeral);
    closePoolEditor();
  });
}

const CUSTOM_ATTACK_IMG = "icons/skills/melee/strike-slashes-orange.webp";

/** `attack` is `{id, name, pool}` from the actor's saved custom-attack list, or `{id: null, name: "", pool: []}` for a brand-new one not saved yet —
 * editable (name + trait rows), savable (persists to the actor's own flag, see adapter.js), rollable, and deletable once it has a real id. Not a
 * parallel mechanic: rolling still goes through the exact same ephemeral-Item + native _rollItem pipeline as a real weapon. `figureId` is the attacking figure. */
export async function openCustomAttackEditor(anchor, actor, attack, figureId) {
  const entries = (attack.pool?.length ? attack.pool : UNARMED_POOL).map((e, i) => ({ id: e.id ?? `c${i}`, path: e.path }));
  const placeholder = { name: attack.name || "Custom Attack", type: "weapon", img: CUSTOM_ATTACK_IMG, system: { dicepool: {}, description: "", modifier: 0 } };
  const options = await getDicepoolOptions(actor, new Item.implementation(foundry.utils.deepClone(placeholder), { parent: actor }));

  const buttons = `
    <button type="button" class="mt-bm-pe-save">Save</button>
    ${attack.id ? `<button type="button" class="mt-bm-pe-delete">Delete</button>` : ""}
    <button type="button" class="mt-bm-pe-roll">Roll</button>
  `;
  const el = mountEditorShell(
    anchor,
    `<input type="text" class="mt-bm-pe-name" placeholder="Attack name" value="${esc(attack.name ?? "")}">${spcNote(actor, entries)}`,
    entries,
    options,
    buttons,
    damageControlsHtml(defaultDamage(strikeForWeapon({ name: attack.name ?? "" }, "punch"), targetActorOf(figureId)))
  );
  const readDamage = wireDamageControls(el);
  const nameInput = el.querySelector(".mt-bm-pe-name");
  const currentName = () => nameInput?.value?.trim() || attack.name || "Custom Attack";

  el.querySelector(".mt-bm-pe-save")?.addEventListener("click", async () => {
    await saveCustomAttack(actor, { ...attack, id: attack.id ?? foundry.utils.randomID(10), name: currentName(), pool: readEntries().filter((e) => e.path) });
    closePoolEditor();
  });
  el.querySelector(".mt-bm-pe-delete")?.addEventListener("click", async () => {
    await deleteCustomAttack(actor, attack.id);
    closePoolEditor();
  });
  el.querySelector(".mt-bm-pe-roll")?.addEventListener("click", () => {
    const ephemeral = buildEphemeralItem(actor, { ...placeholder, name: currentName() }, readEntries());
    // A saved custom attack is a brawl move too (e.g. "Haymaker"): it plays as a punch.
    const potence = readEntries().some((e) => /potence/i.test(e.path)) || activePowersOf(figureId).some((id) => auraKey(id) === "potence");
    registerPendingStrike({ actor, title: ephemeral.name, figureId, targetId: targetOf(figureId), move: strikeForWeapon({ name: currentName() }, "punch"), potence, damage: readDamage() });
    rollItem(actor, ephemeral);
    closePoolEditor();
  });
}
