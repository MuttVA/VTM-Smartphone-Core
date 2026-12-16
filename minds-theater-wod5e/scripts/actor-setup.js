// Drop-to-Actor-setup wizard: when a new, unlinked portrait lands on the stage, offer to link it to an existing world Actor, create a new one, or leave it
// as a decorative portrait-only figure. Fires off Mind's Theater's own `mindsTheater.figureAdded` hook — no change needed there to detect an unlinked drop,
// since that hook already carries the real figure object for every add path (stage drop, panel library drop, addActor, saved-group placement).
//
// The actual Actor-linking write goes through a new, narrow Mind's Theater API method, `stage.bindActor(figureId, actorUuid, {keepCurrentArt})` — actorUuid
// is deliberately excluded from the stage's own general update() patch whitelist (a safety invariant: a careless caller spreading a whole figure object into
// update() must never be able to re-link a figure's identity by accident), so this needed a real, narrow addition to Mind's Theater's main.js rather than a
// Battle Mode-side workaround. keepCurrentArt stays true throughout this file — the whole point is the dropped art is right, not the Actor's existing one.

import { MODULE_ID } from "./adapter.js";
// Read-only reach into Mind's Theater's own suite internals — same established pattern as overlay.js's overlay-instance.js/draggable.js imports. There is no
// single "set this image as the Actor's new default portrait" convenience function; the suite system is three composable primitives (suiteOf/addPortrait to
// build the new list, saveSuite to persist it, saveDefault to point the default at the new entry) — composed below exactly once, in confirmLink().
import { suiteOf, addPortrait, saveSuite, saveDefault } from "/modules/minds-theater/scripts/suite.js";
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const mtApi = () => game.modules.get("minds-theater")?.api ?? null;

/** The "Create new Actor" type choices, mapped to wod5e's verified real Actor `type` strings (system.json) — not invented. Vampire is listed first and is the
 * default (this is a Vampire chronicle); Group stays out, since a group isn't a portrait on the stage. */
const QUICK_TYPES = [
  { value: "vampire", label: "Vampire" },
  { value: "mortal", label: "Mortal" },
  { value: "ghoul", label: "Ghoul" },
  { value: "hunter", label: "Hunter" },
  { value: "werewolf", label: "Werewolf" },
  { value: "spc", label: "Quick SPC" }
];
/** Quick SPC's own system.spcType choices — a free, schema-unconstrained StringField in wod5e, but this is the real dropdown vocabulary the native sheet
 * itself offers (system/actor/scripts/get-actor-types.js), reused here rather than inventing our own list. */
const SPC_SUBTYPES = [
  { value: "mortal", label: "Mortal" },
  { value: "ghoul", label: "Ghoul" },
  { value: "vampire", label: "Vampire" },
  { value: "werewolf", label: "Werewolf" },
  { value: "spirit", label: "Spirit" },
  { value: "hunter", label: "Hunter" }
];

let panel = null;
let panelAway = null;

function closeActorSetup() {
  if (panelAway) {
    document.removeEventListener("pointerdown", panelAway, true);
    panelAway = null;
  }
  panel?.remove();
  panel = null;
}
export { closeActorSetup };

/** Bookkeeping only — not shared figure identity, so Battle Mode's own existing ext side-channel is the right place for it (not a Mind's Theater change).
 * Marked on every exit path (a real choice, Keep-as-portrait, or just closing) so a theoretical duplicate figureAdded dispatch can't double-prompt; this is
 * defensive, not load-bearing, since the hook only ever fires once per figure id in practice. */
function markResolved(figureId) {
  const existing = mtApi()?.stage.ext.get(figureId, MODULE_ID) ?? {};
  mtApi()?.stage.ext.set(figureId, MODULE_ID, { ...existing, setupResolved: true });
}
function isResolved(figureId) {
  return !!mtApi()?.stage.ext.get(figureId, MODULE_ID)?.setupResolved;
}

/** Call once at ready. Stage drops are already GM-only in Mind's Theater's own overlay.js, so "the authorized initiating user" is always the GM today —
 * no extra permission logic needed here. */
export function initActorSetup() {
  Hooks.on("mindsTheater.figureAdded", (figure) => {
    if (!game.user.isGM || !figure || figure.actorUuid || isResolved(figure.id)) return;
    openActorSetup(figure.id);
  });
}

function figureEl(figureId) {
  return document.querySelector(`#minds-theater .mt-actor[data-id="${CSS.escape(figureId)}"]`);
}

function positionPanel() {
  const r = panel._anchorEl?.getBoundingClientRect?.();
  if (!r) {
    Object.assign(panel.style, { left: "50%", top: "50%", transform: "translate(-50%, -50%)" });
    return;
  }
  panel.style.transform = "";
  panel.style.left = `${Math.max(6, Math.min(r.right + 10, window.innerWidth - 320))}px`;
  panel.style.top = `${Math.max(6, Math.min(r.top, window.innerHeight - 420))}px`;
}

/** Exported so overlay.js's dock "Set up character" button can reopen this for any figure that's still unlinked — "closing the window keeps the portrait
 * unlinked and available," completable later, per the brief. */
export function openActorSetup(figureId) {
  closeActorSetup();
  const figure = mtApi()?.stage.figure(figureId);
  if (!figure) return;
  panel = document.createElement("div");
  panel.id = "mt-bm-actor-setup";
  panel._anchorEl = figureEl(figureId);
  document.body.appendChild(panel);
  renderChoice(figure);
  positionPanel();
  setTimeout(() => {
    // No anchor *button* to exempt here (this can open from a hook, not a click) — any outside click just closes it, which is exactly "closing keeps it
    // unlinked and available," not a special case to handle.
    panelAway = (ev) => {
      if (!panel?.contains(ev.target)) {
        markResolved(figureId);
        closeActorSetup();
      }
    };
    document.addEventListener("pointerdown", panelAway, true);
  });
}

function renderChoice(figure) {
  panel.innerHTML = `
    <div class="mt-bm-as-head"><i class="fa-solid fa-user-plus"></i> Set up character</div>
    <p class="mt-bm-as-sub">New portrait: <b>${esc(figure.name || "Someone")}</b></p>
    <button type="button" class="mt-bm-as-choice mt-bm-as-link"><i class="fa-solid fa-link"></i> Link existing Actor</button>
    <button type="button" class="mt-bm-as-choice mt-bm-as-create"><i class="fa-solid fa-user-plus"></i> Create new Actor</button>
    <button type="button" class="mt-bm-as-choice mt-bm-as-keep"><i class="fa-solid fa-image"></i> Keep as portrait only</button>
  `;
  panel.querySelector(".mt-bm-as-link").addEventListener("click", () => renderLink(figure));
  panel.querySelector(".mt-bm-as-create").addEventListener("click", () => renderCreate(figure));
  panel.querySelector(".mt-bm-as-keep").addEventListener("click", () => {
    markResolved(figure.id);
    closeActorSetup();
  });
}

function renderLink(figure) {
  let search = "";
  const render = () => {
    const q = search.trim().toLowerCase();
    const actors = chronicleActors()
      .filter((a) => !q || a.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 60); // a bound, not a hard cap — search narrows past it
    panel.innerHTML = `
      <div class="mt-bm-as-head"><i class="fa-solid fa-link"></i> Link existing Actor</div>
      <input type="text" class="mt-bm-as-search" placeholder="Search Actors…" value="${esc(search)}">
      <div class="mt-bm-as-list">
        ${actors.length ? actors.map((a) => `<button type="button" class="mt-bm-as-actor" data-id="${esc(a.id)}">
            <img src="${esc(a.img || "icons/svg/mystery-man.svg")}" alt="">
            <span class="mt-bm-as-actor-info"><span class="mt-bm-as-actor-name">${esc(a.name)}</span><span class="mt-bm-as-actor-type">${esc(a.type)}${a.folder ? ` · ${esc(a.folder.name)}` : ""}</span></span>
          </button>`).join("") : `<p class="mt-bm-as-empty">No matching Actors.</p>`}
      </div>
      <button type="button" class="mt-bm-as-back"><i class="fa-solid fa-arrow-left"></i> Back</button>
    `;
    panel.querySelector(".mt-bm-as-search")?.addEventListener("input", (ev) => {
      search = ev.target.value;
      render();
      panel.querySelector(".mt-bm-as-search")?.focus();
    });
    panel.querySelector(".mt-bm-as-back")?.addEventListener("click", () => renderChoice(figure));
    panel.querySelectorAll("[data-id]").forEach((b) => b.addEventListener("click", () => confirmLink(figure, game.actors.get(b.dataset.id))));
  };
  render();
}

async function confirmLink(figure, actor) {
  if (!actor) return;
  const api = mtApi();
  const existing = (api?.stage.figures() ?? []).filter((f) => f.actorUuid === actor.uuid && f.id !== figure.id);
  if (existing.length) {
    const proceed = window.confirm(
      `${actor.name} is already linked to ${existing.length} other figure${existing.length > 1 ? "s" : ""} on stage. ` +
      `Some player actions (like "wear a portrait") apply to every figure sharing one Actor at once. Link this one too?`
    );
    if (!proceed) return;
  }
  try {
    await actor.update({ img: figure.src });
    const { list, added } = addPortrait(suiteOf(actor), { src: figure.src, name: figure.name });
    if (added) {
      const saved = await saveSuite(actor, list);
      const entry = saved.find((p) => p.src === figure.src);
      if (entry) await saveDefault(actor, entry.id);
    }
    api?.stage.bindActor(figure.id, actor.uuid, { keepCurrentArt: true });
    markResolved(figure.id);
    closeActorSetup();
    ui.notifications.info(`Mind's Theater — Battle Mode: linked "${figure.name || "this portrait"}" to ${actor.name}.`);
  } catch (err) {
    console.error("Mind's Theater — Battle Mode | linking Actor failed:", err);
    ui.notifications.error(`Mind's Theater — Battle Mode: couldn't link to ${actor.name} — see console (F12).`);
  }
}

function renderCreate(figure) {
  const folders = game.folders.filter((f) => f.type === "Actor");
  panel.innerHTML = `
    <div class="mt-bm-as-head"><i class="fa-solid fa-user-plus"></i> Create new Actor</div>
    <label class="mt-bm-as-field"><span>Name</span><input type="text" class="mt-bm-as-name" value="${esc(figure.name || "")}"></label>
    <label class="mt-bm-as-field"><span>Type</span><select class="mt-bm-as-type">${QUICK_TYPES.map((t) => `<option value="${t.value}">${esc(t.label)}</option>`).join("")}</select></label>
    <label class="mt-bm-as-field mt-bm-as-spc-row" hidden><span>SPC type</span><select class="mt-bm-as-spctype">${SPC_SUBTYPES.map((t) => `<option value="${t.value}">${esc(t.label)}</option>`).join("")}</select></label>
    ${folders.length ? `<label class="mt-bm-as-field"><span>Folder</span><select class="mt-bm-as-folder"><option value="">(none)</option>${folders.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join("")}</select></label>` : ""}
    <button type="button" class="mt-bm-as-choice mt-bm-as-confirm-create"><i class="fa-solid fa-circle-check"></i> Create &amp; link</button>
    <button type="button" class="mt-bm-as-back"><i class="fa-solid fa-arrow-left"></i> Back</button>
  `;
  const typeSel = panel.querySelector(".mt-bm-as-type");
  typeSel.addEventListener("change", () => {
    panel.querySelector(".mt-bm-as-spc-row").hidden = typeSel.value !== "spc";
  });
  panel.querySelector(".mt-bm-as-back")?.addEventListener("click", () => renderChoice(figure));
  panel.querySelector(".mt-bm-as-confirm-create")?.addEventListener("click", async () => {
    const name = panel.querySelector(".mt-bm-as-name")?.value.trim() || figure.name || "New Character";
    const type = typeSel.value;
    const spcType = panel.querySelector(".mt-bm-as-spctype")?.value;
    const folder = panel.querySelector(".mt-bm-as-folder")?.value || null;
    try {
      const actor = await Actor.create({ name, type, img: figure.src, folder, system: type === "spc" ? { spcType } : {} });
      if (!actor) throw new Error("Actor.create returned nothing");
      mtApi()?.stage.bindActor(figure.id, actor.uuid, { keepCurrentArt: true });
      markResolved(figure.id);
      renderCreated(figure, actor);
    } catch (err) {
      console.error("Mind's Theater — Battle Mode | creating Actor failed:", err);
      ui.notifications.error("Mind's Theater — Battle Mode: couldn't create that Actor — see console (F12).");
    }
  });
}

function renderCreated(figure, actor) {
  panel.innerHTML = `
    <div class="mt-bm-as-head"><i class="fa-solid fa-circle-check"></i> ${esc(actor.name)} created</div>
    <p class="mt-bm-as-sub">Linked to this portrait.</p>
    <button type="button" class="mt-bm-as-choice mt-bm-as-open-sheet"><i class="fa-solid fa-book-open"></i> Open sheet</button>
    <button type="button" class="mt-bm-as-choice mt-bm-as-done">Done</button>
  `;
  panel.querySelector(".mt-bm-as-open-sheet")?.addEventListener("click", () => actor.sheet?.render(true));
  panel.querySelector(".mt-bm-as-done")?.addEventListener("click", closeActorSetup);
}
