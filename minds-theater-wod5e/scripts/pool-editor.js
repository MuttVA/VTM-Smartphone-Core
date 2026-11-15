// Editable multi-trait dice pools before rolling an Attack/Discipline/Gift/Edge, or a player's own named custom Attack. `item.system.dicepool` is a flat, fully
// user-editable object ({<id>: {path}}) — the exact same shape wod5e's own item-sheet editor writes to (system/item/scripts/dicepools.js) — and wod5e's native
// `_rollItem` (see rolls.js) only ever READS it, never writes or persists it, so building a never-saved Item clone carrying an edited pool rolls through the real
// native pipeline (same macros/cost/flavor handling) without ever touching the actor's actual saved Item. Specialties and ad-hoc one-off bonus dice don't need any UI
// here at all: _rollItem always rolls with quickRoll:false (confirmed by reading its source), so wod5e's own native roll dialog — with its own situational-modifier
// checkboxes (including Specialties) and "Add Custom Modifier" control — opens right after this editor's own "Roll", for every roll this file produces.

import { UNARMED_POOL, saveCustomAttack, deleteCustomAttack, weaponEffectOf, setWeaponEffect, unarmedEffectOf, setUnarmedEffect, targetOf } from "./adapter.js";
import { rollItem } from "./rolls.js";
import { registerPendingEffect } from "./effects.js";
import { describeAssignment, resolveEffect, openEffectLibrary, closeEffectLibrary } from "./effect-library.js";
import { saveVariant, markRecent } from "./effect-presets.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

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
  if (dicepool && Object.keys(dicepool).length) return Object.entries(dicepool).map(([id, v]) => ({ id, path: v?.path ?? "" }));
  return UNARMED_POOL.map((e, i) => ({ id: `u${i}`, path: e.path }));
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
  closeEffectLibrary();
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

/** The effect-assignment row: Auto/Preset/Off, a match explanation when relevant, Change/Off, and an optional tags field (an explicit override the
 * Auto-resolver reads before falling back to name/discipline matching — see auto-effects.js). `assignment` is whatever's currently stored (any shape
 * normalizeAssignment() understands); `context` is this action's own {kind, name, weaponType?, discipline?, tags}. */
function fxRowHtml(assignment, context) {
  const desc = describeAssignment(assignment, context);
  const label = desc.mode === "auto"
    ? `Auto &middot; ${esc(desc.label)}${desc.matchLabel ? ` <span class="mt-bm-pe-fx-match">— ${esc(desc.matchLabel)}</span>` : ""}`
    : desc.mode === "off" ? "Off" : esc(desc.label);
  return `<div class="mt-bm-pe-fx">
    <span class="mt-bm-pe-fx-label"><i class="fa-solid fa-film"></i> Effect: ${label}</span>
    <button type="button" class="mt-bm-pe-fx-change">Change</button>
    ${desc.mode !== "off" ? `<button type="button" class="mt-bm-pe-fx-off" data-tooltip="Turn off this action's effect">Off</button>` : ""}
  </div>
  ${desc.mode === "media" && game.user.isGM ? `<button type="button" class="mt-bm-pe-fx-promote">Add current flourish to library</button>` : ""}
  <label class="mt-bm-pe-fx-tags"><span>Tags (optional)</span><input type="text" placeholder="e.g. revolver, heavy" value="${esc((context.tags ?? []).join(", "))}"></label>`;
}

/** Promotes a legacy raw {mode:"media"} assignment into a named, shared library entry (a GM variant, world-scope — only the GM can publish it, matching every
 * other shared-preset write). The attack's own assignment then points at the new entry; the original media keeps working unpromoted indefinitely if this is
 * never clicked — nothing here is a forced migration. */
async function promoteLegacyMedia(assignment) {
  if (assignment?.mode !== "media" || !assignment.src) return null;
  const name = window.prompt("Name this effect for the library:", "Imported effect") || "Imported effect";
  const variant = { id: foundry.utils.randomID(10), kind: "media", name, src: assignment.src, mediaKind: assignment.kind, tags: assignment.tags ?? [], family: "media", category: "Imported", color: "#789ea7", revision: 1 };
  await saveVariant(variant);
  await markRecent(variant.id);
  return { mode: "preset", presetId: variant.id, tags: assignment.tags ?? [] };
}

function armAway(anchor) {
  editorAway = (ev) => {
    if (!editor?.contains(ev.target) && !anchor.contains(ev.target)) closePoolEditor();
  };
  document.addEventListener("pointerdown", editorAway, true);
}

/** Builds and mounts the flyout shell shared by both openPoolEditor and openCustomAttackEditor: the trait rows, "+ Add trait", positioning and the click-outside-close
 * wiring. `headHtml` is whatever goes above the rows (a plain name, or an editable name field); `buttonsHtml` is whatever goes below (Roll, or Save/Delete/Roll);
 * `fxHtml` (optional) is the animation-assignment row, inserted between them — callers wire their own button clicks after this returns the mounted element. */
function mountEditorShell(anchor, headHtml, entries, options, buttonsHtml, fxHtml = "") {
  closePoolEditor();
  editor = document.createElement("div");
  editor.id = "mt-bm-pool-editor";
  editor.innerHTML = `
    ${headHtml}
    <div class="mt-bm-pe-rows">${entries.map((e) => rowHtml(e, options)).join("")}</div>
    <button type="button" class="mt-bm-pe-add">+ Add trait</button>
    ${fxHtml}
    <div class="mt-bm-pe-buttons">${buttonsHtml}</div>
  `;
  document.body.appendChild(editor);
  const r = anchor.getBoundingClientRect();
  editor.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - 280))}px`;
  editor.style.top = `${Math.min(r.bottom + 6, window.innerHeight - 320)}px`;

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

/** `item.type`-based bucket for the Auto-resolver's context: "weapon" for a real weapon Item, "power" for a Discipline/Gift/Edge, "unarmed"/"custom" handled by
 * their own callers directly. */
function kindOfItem(item) {
  if (!item) return "unarmed";
  if (item.type === "weapon") return "weapon";
  if (["power", "gift", "edgepool"].includes(item.type)) return "power";
  return "weapon";
}

function readTags(assignment) {
  return Array.isArray(assignment?.tags) ? assignment.tags : [];
}

function contextFor(kind, name, item, tags) {
  if (kind === "weapon") return { kind, name, weaponType: item?.system?.weaponType, tags };
  if (kind === "power") return { kind, name, discipline: item?.system?.discipline, tags };
  if (kind === "unarmed") return { kind, name: "Unarmed", tags };
  return { kind: "custom", name, tags };
}

/** `item` is a real owned Item, or `null`/`undefined` for Unarmed. `figureId` is the attacking figure (for the animation system — see effects.js); Powers rolls
 * pass it too for signature consistency even though a Power's own outcome branch differs (hit/resist or activate, decided in effects.js from the resolved
 * preset's own role, not here). */
export async function openPoolEditor(anchor, actor, item, figureId) {
  const baseData = item?.toObject?.() ?? { name: "Unarmed", type: "weapon", img: UNARMED_IMG, system: { dicepool: {}, description: "", modifier: 0 } };
  const entries = poolEntries(item);
  const options = await getDicepoolOptions(actor, item ?? new Item.implementation(foundry.utils.deepClone(baseData), { parent: actor }));
  const kind = kindOfItem(item);
  const assignment = item ? weaponEffectOf(item) : unarmedEffectOf(actor);
  const context = contextFor(kind, baseData.name || "Unarmed", item, readTags(assignment));

  const el = mountEditorShell(
    anchor,
    `<div class="mt-bm-pe-head">${esc(baseData.name || "Unarmed")}</div>`,
    entries,
    options,
    `<button type="button" class="mt-bm-pe-roll">Roll</button>`,
    fxRowHtml(assignment, context)
  );
  const persistAssignment = async (next) => { if (item) await setWeaponEffect(item, next); else await setUnarmedEffect(actor, next); };
  el.querySelector(".mt-bm-pe-roll")?.addEventListener("click", () => {
    const ephemeral = buildEphemeralItem(actor, baseData, readEntries());
    const resolved = resolveEffect(assignment, context);
    if (resolved) {
      const actionId = foundry.utils.randomID();
      const seed = Math.floor(Math.random() * 1e9);
      // Only a real Power (Discipline/Gift/Edge) activation offers to become a persistent aura — the same preset used to flavor a weapon/Unarmed attack
      // stays a one-shot flourish. See effects.js's handleChatMessage/requestSetActivePowers.
      const persistToggle = kind === "power" && resolved.kind === "procedural";
      registerPendingEffect({ actor, title: ephemeral.name, figureId, targetFigureId: targetOf(figureId), resolved, actionId, seed, persistToggle });
    }
    rollItem(actor, ephemeral);
    closePoolEditor();
  });
  el.querySelector(".mt-bm-pe-fx-change")?.addEventListener("click", () => {
    // The picker modal lives outside this editor's own DOM, so every click inside it (search, a card, Use…) would otherwise be read as a click "outside"
    // this flyout by editorAway and close the whole thing before the picker's own handler runs — same fix pattern as pickEffect's old FilePicker handling.
    if (editorAway) { document.removeEventListener("pointerdown", editorAway, true); editorAway = null; }
    openEffectLibrary(el.querySelector(".mt-bm-pe-fx-change"), {
      current: assignment, context,
      onPick: async (next) => { await persistAssignment({ ...next, tags: readTags(assignment) }); openPoolEditor(anchor, actor, item, figureId); },
      onClose: () => { if (editor) armAway(anchor); }
    });
  });
  el.querySelector(".mt-bm-pe-fx-off")?.addEventListener("click", async () => {
    await persistAssignment({ mode: "off", tags: readTags(assignment) });
    openPoolEditor(anchor, actor, item, figureId);
  });
  el.querySelector(".mt-bm-pe-fx-promote")?.addEventListener("click", async () => {
    const next = await promoteLegacyMedia(assignment);
    if (next) { await persistAssignment(next); openPoolEditor(anchor, actor, item, figureId); }
  });
  el.querySelector(".mt-bm-pe-fx-tags input")?.addEventListener("change", async (ev) => {
    const tags = ev.target.value.split(",").map((t) => t.trim()).filter(Boolean);
    await persistAssignment({ ...(assignment?.mode ? assignment : { mode: "auto" }), tags });
  });
}

const CUSTOM_ATTACK_IMG = "icons/skills/melee/strike-slashes-orange.webp";

/** `attack` is `{id, name, pool, effect?}` from the actor's saved custom-attack list, or `{id: null, name: "", pool: []}` for a brand-new one not saved yet —
 * editable (name + trait rows + animation), savable (persists to the actor's own flag, see adapter.js), rollable, and deletable once it has a real id. Not a
 * parallel mechanic: rolling still goes through the exact same ephemeral-Item + native _rollItem pipeline as a real weapon. `figureId` is the attacking figure. */
export async function openCustomAttackEditor(anchor, actor, attack, figureId) {
  const entries = (attack.pool?.length ? attack.pool : UNARMED_POOL).map((e, i) => ({ id: e.id ?? `c${i}`, path: e.path }));
  const placeholder = { name: attack.name || "Custom Attack", type: "weapon", img: CUSTOM_ATTACK_IMG, system: { dicepool: {}, description: "", modifier: 0 } };
  const options = await getDicepoolOptions(actor, new Item.implementation(foundry.utils.deepClone(placeholder), { parent: actor }));
  const assignment = attack.effect ?? null;
  const context = contextFor("custom", attack.name || "Custom Attack", null, readTags(assignment));

  const buttons = `
    <button type="button" class="mt-bm-pe-save">Save</button>
    ${attack.id ? `<button type="button" class="mt-bm-pe-delete">Delete</button>` : ""}
    <button type="button" class="mt-bm-pe-roll">Roll</button>
  `;
  const el = mountEditorShell(
    anchor,
    `<input type="text" class="mt-bm-pe-name" placeholder="Attack name" value="${esc(attack.name ?? "")}">`,
    entries,
    options,
    buttons,
    fxRowHtml(assignment, context)
  );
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
    const resolved = resolveEffect(assignment, context);
    if (resolved) {
      const actionId = foundry.utils.randomID();
      const seed = Math.floor(Math.random() * 1e9);
      registerPendingEffect({ actor, title: ephemeral.name, figureId, targetFigureId: targetOf(figureId), resolved, actionId, seed });
    }
    rollItem(actor, ephemeral);
    closePoolEditor();
  });
  el.querySelector(".mt-bm-pe-fx-change")?.addEventListener("click", () => {
    if (editorAway) { document.removeEventListener("pointerdown", editorAway, true); editorAway = null; }
    openEffectLibrary(el.querySelector(".mt-bm-pe-fx-change"), {
      current: assignment, context,
      onPick: async (next) => {
        const id = attack.id ?? foundry.utils.randomID(10);
        const effect = { ...next, tags: readTags(assignment) };
        await saveCustomAttack(actor, { ...attack, id, name: currentName(), pool: readEntries().filter((e) => e.path), effect });
        openCustomAttackEditor(anchor, actor, { ...attack, id, effect }, figureId);
      },
      onClose: () => { if (editor) armAway(anchor); }
    });
  });
  el.querySelector(".mt-bm-pe-fx-off")?.addEventListener("click", async () => {
    const id = attack.id ?? foundry.utils.randomID(10);
    const effect = { mode: "off", tags: readTags(assignment) };
    await saveCustomAttack(actor, { ...attack, id, name: currentName(), pool: readEntries().filter((e) => e.path), effect });
    openCustomAttackEditor(anchor, actor, { ...attack, id, effect }, figureId);
  });
  el.querySelector(".mt-bm-pe-fx-promote")?.addEventListener("click", async () => {
    const next = await promoteLegacyMedia(assignment);
    if (!next) return;
    const id = attack.id ?? foundry.utils.randomID(10);
    await saveCustomAttack(actor, { ...attack, id, name: currentName(), pool: readEntries().filter((e) => e.path), effect: next });
    openCustomAttackEditor(anchor, actor, { ...attack, id, effect: next }, figureId);
  });
  el.querySelector(".mt-bm-pe-fx-tags input")?.addEventListener("change", async (ev) => {
    const tags = ev.target.value.split(",").map((t) => t.trim()).filter(Boolean);
    const id = attack.id ?? foundry.utils.randomID(10);
    const effect = { ...(assignment?.mode ? assignment : { mode: "auto" }), tags };
    await saveCustomAttack(actor, { ...attack, id, name: currentName(), pool: readEntries().filter((e) => e.path), effect });
  });
}
