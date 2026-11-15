// The Effect Library: resolves an attack/power's stored assignment into a playable effect (effects.js only ever deals with this one normalized shape, never
// raw storage), and the picker modal used to change that assignment. The picker's default view is the 22 bundled procedural presets — populated on a fresh
// install, nothing to import first.

import { MODULE_ID } from "./adapter.js";
import { allPresets, favorites, toggleFavorite, recent, markRecent, presetById, saveVariant } from "./effect-presets.js";
import { resolveAuto, autoRules, saveAutoRule, deleteAutoRule } from "./auto-effects.js";
import { pickMediaFile } from "./file-picking.js";
import { PortraitFX, PRESETS as RENDERER_PRESETS } from "./vendor/portrait-fx.js";

const rendererById = new Map(RENDERER_PRESETS.map((p) => [p.id, p]));

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Legacy raw {src,kind} (no .mode) reads as {mode:"media"}; a missing/unset assignment defaults to Auto, per "missing/unset assignments become Auto" — never
 * confused with an explicit Off, which is always its own {mode:"off"} value. */
export function normalizeAssignment(raw) {
  if (!raw) return { mode: "auto" };
  if (raw.mode) return raw;
  if (raw.src) return { mode: "media", src: raw.src, kind: raw.kind };
  return { mode: "auto" };
}

/** Resolves a stored assignment + the rolled action's context into one playable object, or null for Off/unresolvable. Called once, at roll-submission time —
 * the result is frozen into the action snapshot (see pool-editor.js/effects.js), never re-resolved at playback time, so a later catalog edit or GM-rule change
 * can't redirect an already-submitted roll. */
export function resolveEffect(rawAssignment, context) {
  const assignment = normalizeAssignment(rawAssignment);
  if (assignment.mode === "off") return null;
  if (assignment.mode === "media") {
    if (!assignment.src) return null;
    return { kind: "media", src: assignment.src, mediaKind: assignment.kind, matchLabel: null };
  }
  let catalogId, matchLabel = null;
  if (assignment.mode === "preset" && assignment.presetId) catalogId = assignment.presetId;
  else {
    const auto = resolveAuto(context);
    catalogId = `core:${auto.presetId}`; matchLabel = auto.matchLabel;
  }
  let entry = presetById(catalogId);
  if (!entry) { entry = presetById("core:neutral"); matchLabel = "Missing preset — neutral fallback"; }
  if (!entry) return null;
  // entry.family carries the original role (attack/self/influence/response) even for a JB2A-backed built-in (see effect-presets.js's JB2A_MEDIA) — threading
  // it through here is what lets effects.js's outcomeFor still compute activate/resist correctly for e.g. Self/Dominate/Presence after their catalog slot was
  // swapped from the procedural renderer to a media clip. A raw legacy {mode:"media"} assignment (the pre-library import path, no catalog entry at all) has
  // no role to carry, and correctly falls back to plain hit/miss, unchanged from how it always worked.
  if (entry.kind === "media") return { kind: "media", src: entry.src, mediaKind: entry.mediaKind, role: entry.family, matchLabel };
  return { kind: "procedural", presetId: entry.id, rendererId: entry.rendererId, intensity: entry.intensity, scale: entry.scale, color: entry.color, matchLabel };
}

/** For pool-editor.js's fx row — the same resolution, described for display, no Recent-tracking side effect. */
export function describeAssignment(rawAssignment, context) {
  const assignment = normalizeAssignment(rawAssignment);
  if (assignment.mode === "off") return { mode: "off", label: "Off" };
  if (assignment.mode === "media") return { mode: "media", label: assignment.src ? "Imported file" : "No effect" };
  if (assignment.mode === "preset" && assignment.presetId) {
    const entry = presetById(assignment.presetId);
    return { mode: "preset", label: entry?.name ?? "Unknown preset" };
  }
  const auto = resolveAuto(context);
  const entry = presetById(`core:${auto.presetId}`);
  return { mode: "auto", label: entry?.name ?? "Neutral", matchLabel: auto.matchLabel };
}

/* ---------------- the picker modal ---------------- */

let modal = null, modalAway = null, previewFx = null, onCloseCb = null;

/** Always torn down together, whichever path closed the picker — same bug class as pool-editor.js's own editorAway/overlay.js's pickerAway: a click
 * *inside* the picker (search box, a card, Use/Import/Off) lands outside the picker's caller's own DOM, so the caller's own away-listener has to be
 * suspended for as long as the picker is open (see openEffectLibrary's `onClose`) or it fires first and yanks the picker away before its own handler runs. */
export function closeEffectLibrary() {
  if (modalAway) { document.removeEventListener("pointerdown", modalAway, true); modalAway = null; }
  previewFx?.destroy(); previewFx = null;
  modal?.remove(); modal = null;
  const cb = onCloseCb; onCloseCb = null;
  cb?.();
}

function categoryOrder(list) {
  const seen = [];
  for (const p of list) if (!seen.includes(p.category)) seen.push(p.category);
  return seen;
}

function cardHtml(entry, isFav) {
  return `<button type="button" class="mt-bm-fxlib-card" data-id="${esc(entry.id)}">
    <span class="mt-bm-fxlib-swatch" style="--sw:${esc(entry.color)}"><i class="fa-solid ${iconFor(entry.family)}"></i></span>
    <span class="mt-bm-fxlib-name">${esc(entry.name)}</span>
    <span type="button" class="mt-bm-fxlib-star ${isFav ? "mt-bm-on" : ""}" data-star="${esc(entry.id)}"><i class="fa-solid fa-star"></i></span>
  </button>`;
}
function iconFor(family) {
  return { attack: "fa-burst", response: "fa-shield-halved", influence: "fa-eye", self: "fa-circle-notch", media: "fa-file-video" }[family] ?? "fa-burst";
}

/** `current`: the attack/power's existing assignment (raw, as stored). `onPick(assignment)` is called with a new `{mode:...}` value on Use/Off. `context`:
 * see auto-effects.js — used only to preview what Auto would currently resolve to and to label the Auto option correctly. */
export function openEffectLibrary(anchor, { current, context, onPick, onClose }) {
  closeEffectLibrary();
  onCloseCb = onClose ?? null;
  const assignment = normalizeAssignment(current);
  const auto = resolveAuto(context ?? {});
  modal = document.createElement("div");
  modal.id = "mt-bm-fx-library";
  let search = "", filter = "all", rulesOpen = false; // "all" | "favorites" | "recent" | a category name

  const rulesPanelHtml = () => {
    if (!game.user.isGM) return "";
    if (!rulesOpen) return `<button type="button" class="mt-bm-fxlib-rules-toggle">Auto rules&hellip;</button>`;
    const rules = autoRules();
    const choices = allPresets();
    return `<div class="mt-bm-fxlib-rules">
      <div class="mt-bm-fxlib-rules-head">GM Auto rules — matched before name/discipline matching, higher priority wins <button type="button" class="mt-bm-fxlib-rules-toggle">Close</button></div>
      ${rules.length ? rules.map((r) => `<div class="mt-bm-fxlib-rule" data-rule="${esc(r.id)}">
          <span>&ldquo;${esc(r.match)}&rdquo; &rarr; ${esc(choices.find((p) => p.id === r.presetId)?.name ?? r.presetId)} <em>(priority ${esc(r.priority ?? 0)})</em></span>
          <button type="button" class="mt-bm-fxlib-rule-del" data-rule-del="${esc(r.id)}">&times;</button>
        </div>`).join("") : `<p class="mt-bm-fxlib-empty-rules">No rules yet — Auto falls through to structured metadata, then name/discipline matching.</p>`}
      <div class="mt-bm-fxlib-rule-add">
        <input type="text" class="mt-bm-fxlib-rule-match" placeholder="Match text, e.g. &quot;silver knife&quot;">
        <select class="mt-bm-fxlib-rule-preset">${choices.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("")}</select>
        <input type="number" class="mt-bm-fxlib-rule-priority" placeholder="0" value="0">
        <button type="button" class="mt-bm-fxlib-rule-addbtn">Add rule</button>
      </div>
    </div>`;
  };

  const render = () => {
    const list = allPresets();
    const favs = favorites(), rec = recent();
    let shown = list;
    if (filter === "favorites") shown = list.filter((p) => favs.includes(p.id));
    else if (filter === "recent") shown = rec.map((id) => list.find((p) => p.id === id)).filter(Boolean);
    else if (filter !== "all") shown = list.filter((p) => p.category === filter);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      shown = shown.filter((p) => p.name.toLowerCase().includes(q) || p.tags?.some((t) => t.toLowerCase().includes(q)));
    }
    const cats = categoryOrder(list);
    modal.innerHTML = `
      <div class="mt-bm-fxlib-head">
        <span>Effect Library</span>
        <button type="button" class="mt-bm-fxlib-close" aria-label="Close">&times;</button>
      </div>
      <div class="mt-bm-fxlib-tools">
        <input type="text" class="mt-bm-fxlib-search" placeholder="Search name or tag…" value="${esc(search)}">
        <div class="mt-bm-fxlib-chips">
          ${["all", "favorites", "recent", ...cats].map((f) => `<button type="button" class="mt-bm-fxlib-chip ${filter === f ? "mt-bm-on" : ""}" data-filter="${esc(f)}">${esc(f === "all" ? "All" : f === "favorites" ? "Favorites" : f === "recent" ? "Recent" : f)}</button>`).join("")}
        </div>
      </div>
      ${rulesPanelHtml()}
      <div class="mt-bm-fxlib-grid">${shown.length ? shown.map((p) => cardHtml(p, favs.includes(p.id))).join("") : `<p class="mt-bm-fxlib-empty">Nothing matches.</p>`}</div>
      <div class="mt-bm-fxlib-preview">
        <div class="mt-bm-fxlib-dummy" id="mt-bm-fxlib-dummy-a"></div>
        <div class="mt-bm-fxlib-dummy" id="mt-bm-fxlib-dummy-b"></div>
      </div>
      <div class="mt-bm-fxlib-outcome"></div>
      <div class="mt-bm-fxlib-buttons">
        <button type="button" class="mt-bm-fxlib-auto">Use Auto${auto ? ` (${presetById(`core:${auto.presetId}`)?.name ?? "Neutral"})` : ""}</button>
        <button type="button" class="mt-bm-fxlib-preview-again" disabled>Preview again</button>
        <button type="button" class="mt-bm-fxlib-use" disabled>Use</button>
        ${game.user.isGM ? `<button type="button" class="mt-bm-fxlib-import">Import…</button>` : ""}
        <button type="button" class="mt-bm-fxlib-off">Off</button>
        <button type="button" class="mt-bm-fxlib-cancel">Cancel</button>
      </div>`;
    wire();
  };

  let selected = null;

  function playPreview(outcome) {
    if (!selected) return;
    previewFx?.cancelAll();
    const a = modal.querySelector("#mt-bm-fxlib-dummy-a"), b = modal.querySelector("#mt-bm-fxlib-dummy-b");
    if (!a || !b) return;
    if (!previewFx) previewFx = new PortraitFX({ root: modal, sound: false, maxConcurrent: 2 });
    const outcomes = selected.outcomes;
    const o = outcomes.includes(outcome) ? outcome : outcomes[0];
    try {
      previewFx.play(selected.rendererId, { source: a, target: selected.role === "self" ? null : b, outcome: o, seed: 7, sourceMotion: a, targetMotion: b });
    } catch (err) { console.error("Mind's Theater — Battle Mode | preview failed", err); }
  }

  let selectedEntryId = null;
  function selectEntry(id) {
    const entry = allPresets().find((p) => p.id === id);
    if (!entry) { selected = null; selectedEntryId = null; return; }
    modal.querySelectorAll(".mt-bm-fxlib-card").forEach((c) => c.classList.toggle("mt-bm-sel", c.dataset.id === id));
    modal.querySelector(".mt-bm-fxlib-use").disabled = false;
    selectedEntryId = id;
    const outcomeEl = modal.querySelector(".mt-bm-fxlib-outcome");
    const previewAgain = modal.querySelector(".mt-bm-fxlib-preview-again");
    if (entry.kind !== "procedural") {
      // An imported/promoted media entry — selectable and usable, but this throwaway preview instance only drives the procedural renderer, so there's no
      // live preview for it here (the assigned attack's own "Preview" still plays the real legacy media player once actually rolled).
      selected = null;
      previewAgain.disabled = true;
      outcomeEl.innerHTML = `<p class="mt-bm-fxlib-media-note">Imported media — no live preview here, but selectable.</p>`;
      previewFx?.cancelAll();
      return;
    }
    const renderer = rendererById.get(entry.rendererId);
    if (!renderer) { selected = null; return; }
    selected = { rendererId: entry.rendererId, role: renderer.role, outcomes: renderer.outcomes };
    previewAgain.disabled = false;
    outcomeEl.innerHTML = selected.outcomes.map((o, i) => `<button type="button" class="mt-bm-fxlib-outbtn ${i === 0 ? "mt-bm-on" : ""}" data-outcome="${o}">${o}</button>`).join("");
    outcomeEl.querySelectorAll("[data-outcome]").forEach((b) => b.addEventListener("click", () => {
      outcomeEl.querySelectorAll("[data-outcome]").forEach((x) => x.classList.toggle("mt-bm-on", x === b));
      playPreview(b.dataset.outcome);
    }));
    playPreview(selected.outcomes[0]);
  }

  function wire() {
    modal.querySelector(".mt-bm-fxlib-close")?.addEventListener("click", closeEffectLibrary);
    modal.querySelector(".mt-bm-fxlib-cancel")?.addEventListener("click", closeEffectLibrary);
    modal.querySelector(".mt-bm-fxlib-rules-toggle")?.addEventListener("click", () => { rulesOpen = !rulesOpen; render(); });
    modal.querySelectorAll("[data-rule-del]").forEach((b) => b.addEventListener("click", async () => { await deleteAutoRule(b.dataset.ruleDel); render(); }));
    modal.querySelector(".mt-bm-fxlib-rule-addbtn")?.addEventListener("click", async () => {
      const match = modal.querySelector(".mt-bm-fxlib-rule-match")?.value.trim();
      const presetId = modal.querySelector(".mt-bm-fxlib-rule-preset")?.value;
      const priority = Number(modal.querySelector(".mt-bm-fxlib-rule-priority")?.value) || 0;
      if (!match || !presetId) return;
      await saveAutoRule({ id: foundry.utils.randomID(8), match, presetId, priority });
      render();
    });
    modal.querySelector(".mt-bm-fxlib-search")?.addEventListener("input", (ev) => { search = ev.target.value; render(); modal.querySelector(".mt-bm-fxlib-search")?.focus(); });
    modal.querySelectorAll("[data-filter]").forEach((b) => b.addEventListener("click", () => { filter = b.dataset.filter; render(); }));
    modal.querySelectorAll("[data-star]").forEach((b) => b.addEventListener("click", async (ev) => { ev.stopPropagation(); await toggleFavorite(b.dataset.star); render(); }));
    modal.querySelectorAll(".mt-bm-fxlib-card").forEach((c) => c.addEventListener("click", () => selectEntry(c.dataset.id)));
    modal.querySelector(".mt-bm-fxlib-preview-again")?.addEventListener("click", () => playPreview(selected?.outcomes[0]));
    // Every one of these awaits onPick (the caller's own persist-and-reopen flow) BEFORE closing — closing first used to race the caller's own re-render
    // against this modal's teardown, which could leave the caller's editor never reopening if its own away-listener fired first (see closeEffectLibrary's
    // onClose contract: the caller suspends its own away-listener for exactly as long as this modal is open).
    modal.querySelector(".mt-bm-fxlib-auto")?.addEventListener("click", async () => { await onPick({ mode: "auto" }); closeEffectLibrary(); });
    modal.querySelector(".mt-bm-fxlib-off")?.addEventListener("click", async () => { await onPick({ mode: "off" }); closeEffectLibrary(); });
    modal.querySelector(".mt-bm-fxlib-use")?.addEventListener("click", async () => {
      if (!selectedEntryId) return;
      await markRecent(selectedEntryId);
      await onPick({ mode: "preset", presetId: selectedEntryId });
      closeEffectLibrary();
    });
    modal.querySelector(".mt-bm-fxlib-import")?.addEventListener("click", async () => {
      if (modalAway) { document.removeEventListener("pointerdown", modalAway, true); modalAway = null; }
      const picked = await pickMediaFile();
      if (modal && !modalAway) armAway();
      if (!picked) return;
      const name = window.prompt("Name this effect:", "Imported effect") || "Imported effect";
      const variant = { id: foundry.utils.randomID(10), kind: "media", name, src: picked.src, mediaKind: picked.kind, tags: [], family: "media", category: "Imported", color: "#789ea7", revision: 1 };
      await saveVariant(variant);
      await markRecent(variant.id);
      await onPick({ mode: "preset", presetId: variant.id });
      closeEffectLibrary();
    });
  }

  document.body.appendChild(modal);
  const r = anchor.getBoundingClientRect();
  modal.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - 560))}px`;
  modal.style.top = `${Math.max(6, Math.min(r.bottom + 6, window.innerHeight - 520))}px`;
  render();
  function armAway() {
    modalAway = (ev) => { if (!modal?.contains(ev.target) && !anchor.contains(ev.target)) closeEffectLibrary(); };
    document.addEventListener("pointerdown", modalAway, true);
  }
  setTimeout(armAway);
}
