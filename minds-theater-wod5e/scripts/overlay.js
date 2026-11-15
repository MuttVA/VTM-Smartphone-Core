// Battle Mode's own UI: the toggle, the Ally/Enemy/Neutral formation, and the selected-character dock. Figures stay exactly where Mind's Theater already puts them — existing
// drag, decorations and privacy all keep working unmodified; this only adds a skin, a formation reading of the same figures, and native-roll buttons on top.

import {
  MODULE_ID,
  gameLineOf,
  canSeeDetail,
  snapshot,
  weaponsOf,
  powersOf,
  powersLabel,
  sideOf,
  setSide,
  SIDES,
  NEXT_SIDE,
  customAttacksOf,
  currentTurnOf,
  setCurrentTurn,
  targetOf,
  activePowersOf
} from "./adapter.js";
import { rollItem, openRollDialog } from "./rolls.js";
import { openPoolEditor, openCustomAttackEditor } from "./pool-editor.js";
import { nativeActionEntries } from "./native-actions.js";
import { findRerollableMessage, openRerollPicker } from "./reroll.js";
import { requestSetTarget, requestSetActivePowers } from "./relay.js";
import { cancelAllEffects, skipAllEffects, replayLast } from "./effects.js";
import { presetById } from "./effect-presets.js";
import { openActorSetup } from "./actor-setup.js";
// Mind's Theater's decorators only repaint when the stage itself changes, not on an Actor update — not something Battle Mode can fix from its own public API, so this
// reaches into Mind's Theater's overlay singleton directly (read-only, client-local — no state is written) purely to force that repaint when a relevant Actor's sheet changes.
import { overlay as theaterOverlay } from "/modules/minds-theater/scripts/overlay-instance.js";
// The same drag-and-lock helper Mind's Theater uses for its own bubbles — no Battle Mode-specific logic in it, so it's reused as-is rather than rebuilt here.
import { makeDraggable } from "/modules/minds-theater/scripts/draggable.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let root = null;
let selectedId = null;
let picker = null; // the open Attack/Powers flyout, if any
let dockRafId = null; // requestAnimationFrame handle for the dock's own continuous position tracking, see ensureDockTracking()
let trackedFigureId = null;
let pickerAway = null; // the picker's current "click outside closes it" listener, see closePicker()
let pickingForId = null; // the figure whose dock target chip is in "click a portrait to choose" mode, or null — see startPicking()/stopPicking()
let pickingAway = null; // the picking mode's own document click-delegate listener
let pickingKey = null; // the picking mode's own document Escape listener

const mtApi = () => game.modules.get("minds-theater")?.api ?? null;
export const isActive = () => !!game.settings.get(MODULE_ID, "active");

/** Called once at ready. */
export function initOverlay() {
  mount();
  mtApi()?.whenReady(() => redraw());
  Hooks.on("mindsTheater.stateChanged", () => redraw());
  // Health, Hunger, Rage, a Rouse check, a Gift's cost, Desperation syncing from a linked Cell — none of that touches the stage, so nothing above ever fires for it on its
  // own. Catch it here instead: a direct edit to an on-stage Actor, or an edit to a Cell actor a linked on-stage Hunter belongs to.
  Hooks.on("updateActor", (actor) => {
    if (!isActive()) return;
    const figures = mtApi()?.stage.figures() ?? [];
    const direct = figures.some((f) => f.actorUuid === actor.uuid);
    const viaCell = actor.type === "group" && figures.some((f) => actorOf(f)?.system?.group === actor.id);
    if (!direct && !viaCell) return;
    const state = theaterState();
    if (state) theaterOverlay.apply(state); // repaints the figures' own Hunger/Rage/Health badges
    redraw(); // repaints Battle Mode's own cards and dock
  });
}

// Exported so main.js can call it when the "active" world setting itself changes — toggling it doesn't touch the stage, so mindsTheater.stateChanged never fires for it.
export { redraw };

function mount() {
  if (root) return;
  root = document.createElement("div");
  root.id = "mt-battle-mode";
  document.body.appendChild(root);
}

function theaterState() {
  return mtApi()?.getState?.() ?? null;
}

/** Forces Mind's Theater to repaint every figure's decorators (Hunger/Rage/HP-WP badges, and now the turn/target glow) — needed whenever something changes that
 * Mind's Theater's own repaint cycle wouldn't otherwise notice, because it only fires on an actual stage-state change. Exported for main.js, which needs it for the
 * turn marker specifically: that's a plain world setting, not stage data, so nothing else would ever trigger this for it (same reasoning as "active" needing its own
 * explicit redraw() — see main.js). stage.ext writes (side, target) don't need this call themselves — they're stage data, so Mind's Theater's own normal
 * stage-change repaint already covers them, the same way side-cycling already worked before this existed. */
export function repaintFigures() {
  const state = theaterState();
  if (state) theaterOverlay.apply(state);
}

/** The GM re-skins and reflows everyone's screen by toggling the shared world setting; nothing here ever changes an Actor. */
export async function toggleActive() {
  if (!game.user.isGM) return;
  await game.settings.set(MODULE_ID, "active", !isActive());
}

function topbarHtml(active, figures) {
  const btn = game.user.isGM
    ? `<button type="button" class="mt-bm-toggle-btn ${active ? "mt-bm-on" : "mt-bm-off"}" data-action="toggle"><span class="mt-bm-dot"></span> ${active ? "ON" : "OFF"}</button>`
    : `<span class="mt-bm-toggle-btn ${active ? "mt-bm-on" : "mt-bm-off"}"><span class="mt-bm-dot"></span> ${active ? "ON" : "OFF"}</span>`;
  const turnId = currentTurnOf();
  const turnFigure = turnId && figures ? figures.find((f) => f.id === turnId) : null;
  let turnHtml = "";
  if (turnFigure) {
    const turnName = esc(turnFigure.name || "Someone");
    const targetId = targetOf(turnId);
    const isSelf = !!targetId && targetId === turnId;
    const targetFigure = !isSelf && targetId && figures ? figures.find((f) => f.id === targetId) : null;
    // "Rey" alone with no target yet, "Rey → Mack" once one's set, "Rey → Self" for a self-target — no invented "choosing action"/"awaiting opposition" states,
    // since nothing here actually tracks those yet and a made-up status would just be wrong more often than it's right.
    const line = isSelf ? `${turnName} <span class="mt-bm-tr-arrow">&rarr;</span> Self` : targetFigure ? `${turnName} <span class="mt-bm-tr-arrow">&rarr;</span> ${esc(targetFigure.name || "Someone")}` : turnName;
    turnHtml = `<span class="mt-bm-turn-readout"><i class="fa-solid fa-hourglass-half"></i> <span class="mt-bm-tr-body"><span class="mt-bm-tr-line">${line}</span><span class="mt-bm-tr-state">${turnName} is acting.</span></span></span>`;
  }
  const fxControls = active && game.user.isGM
    ? `<button type="button" class="mt-bm-fx-skip" data-action="fx-skip" data-tooltip="Skip effects (clears every client's in-flight effects — no mechanics touched)"><i class="fa-solid fa-forward-fast"></i></button>
      <button type="button" class="mt-bm-fx-replay" data-action="fx-replay" data-tooltip="Cosmetically replay the last effect"><i class="fa-solid fa-clock-rotate-left"></i></button>`
    : "";
  return `<div class="mt-bm-topbar" data-drag="bmTopbar"><span class="mt-bm-brand">Battle Mode</span>${turnHtml}${fxControls}${btn}<button type="button" class="mt-drag-lock" data-tooltip="Lock in place"><i class="fa-solid fa-lock-open"></i></button></div>`;
}

/** Make `panelEl` draggable by its own `h3`/`.mt-bm-brand` title (wherever the lock button lives), wired fresh every redraw since the whole panel is rebuilt each time. */
function wirePanelDrag(panelEl, key, defaults) {
  if (!panelEl) return;
  const handle = panelEl.querySelector("h3, .mt-bm-brand") ?? panelEl;
  const drag = makeDraggable(panelEl, handle, key, defaults);
  const lockBtn = panelEl.querySelector(".mt-drag-lock");
  if (!lockBtn) return;
  const sync = () => (lockBtn.innerHTML = drag.isLocked() ? '<i class="fa-solid fa-lock"></i>' : '<i class="fa-solid fa-lock-open"></i>');
  lockBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  lockBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    drag.setLocked(!drag.isLocked());
    sync();
  });
  sync();
}

function redraw() {
  if (!root) return; // the setting's onChange can in principle fire before initOverlay() has mounted anything
  const stage = document.getElementById("minds-theater");
  const active = isActive();
  const state = theaterState();
  const theaterLive = !!state?.active;
  stage?.classList.toggle("mt-bm-skin", active);
  stage?.classList.toggle("mt-bm-picking", !!pickingForId);
  // The toggle itself (at least for the GM) has to be visible whenever the theater is up, whether or not Battle Mode is on yet — otherwise there's no way to ever turn it on.
  const showingAnything = theaterLive && (active || game.user.isGM);
  root.classList.toggle("mt-bm-showing", showingAnything);
  if (!showingAnything) {
    root.innerHTML = "";
    closePicker();
    stopPicking();
    stopDockTracking();
    cancelAllEffects();
    return;
  }
  if (!active) {
    root.innerHTML = topbarHtml(false);
    closePicker();
    stopPicking();
    stopDockTracking();
    cancelAllEffects();
    root.querySelector("[data-action='toggle']")?.addEventListener("click", () => toggleActive());
    wirePanelDrag(root.querySelector("[data-drag]"), "bmTopbar");
    return;
  }

  const figures = mtApi()?.stage.figures() ?? [];
  if (selectedId && !figures.some((f) => f.id === selectedId)) selectedId = null;
  const bySide = { ally: [], enemy: [], neutral: [] };
  for (const f of figures) bySide[sideOf(f.id)].push(f);

  const turnId = currentTurnOf();
  const turnTargetId = turnId ? targetOf(turnId) : null;

  const card = (f) => {
    const isTurn = f.id === turnId;
    const isTarget = !!turnId && f.id === turnTargetId;
    // Targeting itself now lives in the dock's own target chip (see dockHtml/startPicking) — the old per-card crosshair button is gone, it was the thing the
    // roadmap called out as "remote from the interaction." The turn-assignment button stays here; that's a different, unrelated concern.
    const gmButtons = game.user.isGM
      ? `<button type="button" class="mt-bm-side" data-action="cycle-side" data-id="${esc(f.id)}" data-tooltip="Click to change side">${esc(SIDES[sideOf(f.id)])}</button>
        <button type="button" class="mt-bm-turn-btn ${isTurn ? "mt-bm-on" : ""}" data-action="set-turn" data-id="${esc(f.id)}" data-tooltip="${isTurn ? "Clear turn" : "Make it their turn"}"><i class="fa-solid fa-hourglass-half"></i></button>`
      : "";
    return `<div class="mt-bm-card ${f.id === selectedId ? "mt-bm-sel" : ""} ${isTurn ? "mt-bm-turn-card" : ""} ${isTarget ? "mt-bm-target-card" : ""} ${pickingForId ? "mt-bm-pickable" : ""}" data-id="${esc(f.id)}">
      <img src="${esc(f.src)}" alt="">
      <span class="mt-bm-name">${esc(f.name || "Someone")}</span>
      ${gmButtons}
    </div>`;
  };

  const selected = figures.find((f) => f.id === selectedId) ?? null;
  const colTitle = (label) => `<h3>${label}<button type="button" class="mt-drag-lock" data-tooltip="Lock in place"><i class="fa-solid fa-lock-open"></i></button></h3>`;
  root.innerHTML = `
    ${topbarHtml(true, figures)}
    <div class="mt-bm-col mt-bm-left" data-drag="bmAllies">${colTitle("Coterie")}<div class="mt-bm-cards">${bySide.ally.map(card).join("") || `<p class="mt-bm-empty">No one yet.</p>`}</div></div>
    <div class="mt-bm-col mt-bm-right" data-drag="bmEnemies">${colTitle("Opposition")}<div class="mt-bm-cards">${bySide.enemy.map(card).join("") || `<p class="mt-bm-empty">No one yet.</p>`}</div></div>
    <div class="mt-bm-neutrals" data-drag="bmNeutrals">${colTitle("Bystanders")}<div class="mt-bm-cards">${bySide.neutral.map(card).join("") || ""}</div></div>
    ${selected ? `<div class="mt-bm-dock">${dockHtml(selected, figures)}</div>` : ""}
  `;
  wire(figures);
  root.querySelectorAll("[data-drag]").forEach((panel) => wirePanelDrag(panel, panel.dataset.drag));
  if (selected) ensureDockTracking(selected);
  else stopDockTracking();
}

/** The dock follows whichever portrait is selected — right beneath it on the actual stage, not pinned to a side of the screen — so it has to be positioned in JS against
 * that figure's real on-screen element, not laid out by CSS alone. */
function positionDock(figure) {
  const dock = root.querySelector(".mt-bm-dock");
  const figEl = document.querySelector(`#minds-theater .mt-actor[data-id="${CSS.escape(figure.id)}"]`);
  if (!dock || !figEl) return;
  const r = figEl.getBoundingClientRect();
  const left = Math.max(6, Math.min(window.innerWidth - dock.offsetWidth - 6, r.left + r.width / 2 - dock.offsetWidth / 2));
  const top = Math.max(6, Math.min(window.innerHeight - dock.offsetHeight - 6, r.bottom + 10));
  dock.style.left = `${left}px`;
  dock.style.top = `${top}px`;
}

/** Mind's Theater moves a dragged figure's screen position every pointermove, directly via inline style, with no Hook firing mid-drag (it only writes to the Stage
 * document, which other watchers see, on a throttle) — so re-running positionDock() only from Hooks lags visibly behind the portrait during a drag. Track it every
 * frame instead, for as long as a figure is actually selected and the dock is shown; cheap (one getBoundingClientRect + two style writes) and self-correcting for any
 * other reason the figure's screen position could change (camera pan/zoom, window resize), not just dragging. */
function ensureDockTracking(figure) {
  trackedFigureId = figure.id;
  if (dockRafId) return; // already running — positionDock() re-queries the live dock/figure elements every frame, so one loop covers any later redraw too
  const tick = () => {
    if (!trackedFigureId) {
      dockRafId = null;
      return;
    }
    positionDock({ id: trackedFigureId });
    dockRafId = requestAnimationFrame(tick);
  };
  dockRafId = requestAnimationFrame(tick);
}

function stopDockTracking() {
  trackedFigureId = null;
  if (dockRafId) {
    cancelAnimationFrame(dockRafId);
    dockRafId = null;
  }
}

function actorOf(figure) {
  if (!figure?.actorUuid) return null;
  try {
    return fromUuidSync(figure.actorUuid);
  } catch (err) {
    return null;
  }
}

/** The dock's own "who am I targeting" row: Target: {name}/None, Self, Clear. Clicking the main chip enters picking mode (see startPicking()); Self/Clear commit
 * immediately. Only ever reached when dockHtml()'s own visibility gate already passed (owner or GM), so no separate permission check is needed here. */
function targetChipHtml(figure, figures) {
  const targetId = targetOf(figure.id);
  const targetFigure = targetId && figures ? figures.find((f) => f.id === targetId) : null;
  const isSelf = !!targetFigure && targetFigure.id === figure.id;
  const label = targetFigure ? (isSelf ? "Self" : esc(targetFigure.name || "Someone")) : "None";
  const picking = pickingForId === figure.id;
  return `<div class="mt-bm-target-chip">
    <button type="button" class="mt-bm-target-chip-main ${picking ? "mt-bm-on" : ""}" data-action="target-chip" data-id="${esc(figure.id)}"><i class="fa-solid fa-crosshairs"></i> ${picking ? "Click a portrait&hellip;" : `Target: ${label}`}</button>
    <button type="button" class="mt-bm-target-chip-self ${isSelf ? "mt-bm-on" : ""}" data-action="target-self" data-id="${esc(figure.id)}">Self</button>
    ${targetFigure ? `<button type="button" class="mt-bm-target-chip-clear" data-action="target-clear" data-id="${esc(figure.id)}" data-tooltip="Clear target">&times;</button>` : ""}
  </div>`;
}

/** Active persistent Discipline/Gift/Edge auras for this figure (see adapter.js's activePowersOf) — a chip per active preset, each with its own × to turn it
 * off. A successful Power roll adds one automatically (effects.js); nothing here ever times out on its own. Empty string (no row at all) when none are active. */
function activePowersRowHtml(figure) {
  const powers = activePowersOf(figure.id);
  if (!powers.length) return "";
  return `<div class="mt-bm-dock-powers">
    ${powers.map((id) => `<span class="mt-bm-dock-power" style="--pc:${esc(presetById(id)?.color ?? "#789ea7")}">${esc(presetById(id)?.name ?? id)}<button type="button" class="mt-bm-dock-power-off" data-power-off="${esc(id)}" data-id="${esc(figure.id)}" data-tooltip="Turn off">&times;</button></span>`).join("")}
  </div>`;
}

function dockHtml(figure, figures) {
  const actor = actorOf(figure);
  const snap = snapshot(actor);
  const head = `<div class="mt-bm-dock-head"><img src="${esc(figure.src)}" alt=""><h2>${esc(figure.name || "Someone")}</h2></div>`;
  if (!figure.actorUuid && game.user.isGM) {
    // No Actor at all (actorOf() already resolves to null for this, same as a stale/deleted-Actor uuid would) — offer the same wizard the drop hook opens
    // automatically, so it's completable later for a figure someone dismissed or that failed to link the first time. GM-only to match bindActor's own gate.
    return head + `<p class="mt-bm-dock-hidden">No Actor linked.</p><button type="button" class="mt-bm-dock-setup" data-action="actor-setup" data-id="${esc(figure.id)}"><i class="fa-solid fa-user-plus"></i> Set up character</button>`;
  }
  if (!snap.visible || !actor) return head + `<p class="mt-bm-dock-hidden">No information available.</p>`;
  const boxes = (max, agg, sup) => {
    let out = "";
    for (let i = 0; i < max; i++) {
      out += i < agg ? `<span class="mt-bm-box mt-bm-agg">✕</span>` : i < agg + sup ? `<span class="mt-bm-box mt-bm-sup">/</span>` : `<span class="mt-bm-box"></span>`;
    }
    return `<div class="mt-bm-boxes">${out}</div>`;
  };
  const dots = (value, max, cls) => {
    let out = "";
    for (let i = 0; i < max; i++) out += `<span class="mt-bm-dot2 ${cls} ${i < value ? "mt-bm-dot2-on" : ""}"></span>`;
    return `<div class="mt-bm-dots">${out}</div>`;
  };
  let resources = `<div class="mt-bm-row"><span>Health</span>${boxes(snap.health.max, snap.health.aggravated, snap.health.superficial)}</div>
    <div class="mt-bm-row"><span>Willpower</span>${boxes(snap.willpower.max, snap.willpower.aggravated, snap.willpower.superficial)}</div>`;
  if (snap.gameLine === "vampire") {
    resources = `<div class="mt-bm-row"><span>Hunger</span>${dots(snap.hunger.value, snap.hunger.max, "mt-bm-hunger")}</div>` + resources;
    if (snap.frenzy) resources += `<p class="mt-bm-frenzy">In Frenzy</p>`;
  } else if (snap.gameLine === "werewolf") {
    resources = `<div class="mt-bm-row"><span>Rage</span>${dots(snap.rage.value, snap.rage.max, "mt-bm-rage")}</div><div class="mt-bm-row"><span>Form</span><b>${esc(snap.form)}</b></div>` + resources;
    if (snap.frenzy) resources += `<p class="mt-bm-frenzy">In Frenzy</p>`;
  } else if (snap.gameLine === "hunter") {
    resources += `<div class="mt-bm-row"><span>Desperation</span><b>${snap.desperation}</b></div><div class="mt-bm-row"><span>Despair</span><b>${snap.despair ? "Yes" : "No"}</b></div>`;
    if (snap.danger) resources += `<div class="mt-bm-row"><span>Cell Danger</span><b>${snap.danger.value} / ${snap.danger.max}</b></div>`;
  }
  const hasNativeActions = snap.gameLine === "vampire" || snap.gameLine === "werewolf";
  const canReroll = !!findRerollableMessage(actor);
  const actions = `<div class="mt-bm-actions ${hasNativeActions ? "mt-bm-actions-4" : ""}">
      <button type="button" class="mt-bm-attack" data-action="attack" data-id="${esc(figure.id)}">Attack</button>
      <button type="button" data-action="powers" data-id="${esc(figure.id)}">${esc(powersLabel(snap.gameLine))}</button>
      <button type="button" data-action="roll" data-id="${esc(figure.id)}">Roll</button>
      ${hasNativeActions ? `<button type="button" data-action="native" data-id="${esc(figure.id)}">Actions</button>` : ""}
    </div>
    ${canReroll ? `<button type="button" class="mt-bm-reroll" data-action="reroll" data-id="${esc(figure.id)}">Reroll Willpower</button>` : ""}
    <button type="button" class="mt-bm-sheet" data-action="sheet" data-id="${esc(figure.id)}"><i class="fa-solid fa-book-open"></i> Open sheet</button>`;
  return head + targetChipHtml(figure, figures) + activePowersRowHtml(figure) + `<div class="mt-bm-resources">${resources}</div>` + actions;
}

/** Change which figure the dock shows, and tell Mind's Theater to repaint so that figure's now-redundant badges actually hide (selecting alone doesn't touch the stage, so
 * nothing else would trigger that repaint). */
function select(id) {
  selectedId = selectedId === id ? null : id;
  const state = theaterState();
  if (state) theaterOverlay.apply(state);
  redraw();
}

/** Applies (GM) or relays (player) a target change for `sourceFigureId`, resolving its actor fresh off the live stage rather than trusting a possibly-stale closured
 * figures array — picking mode can span more than one redraw. */
function commitTarget(sourceFigureId, targetFigureId) {
  const f = mtApi()?.stage.figures().find((x) => x.id === sourceFigureId);
  requestSetTarget(f ? actorOf(f) : null, sourceFigureId, targetFigureId);
  stopPicking();
  redraw();
}

/** Enters the dock target chip's "click a portrait to choose" mode for `sourceFigureId`: the next click on either a roster card or the actual on-stage portrait
 * commits that figure as the target. Escape, or clicking the chip again, cancels without changing anything. Same armed-listener lifecycle as closePicker()'s
 * pickerAway/pool-editor.js's editorAway — torn down in stopPicking() regardless of which path got there. */
function startPicking(sourceFigureId) {
  stopPicking();
  pickingForId = sourceFigureId;
  pickingKey = (ev) => {
    if (ev.key !== "Escape") return;
    stopPicking();
    redraw();
  };
  document.addEventListener("keydown", pickingKey, true);
  setTimeout(() => {
    pickingAway = (ev) => {
      if (ev.target.closest(".mt-bm-dock")) return; // the dock's own buttons (Self/Clear/the chip itself, Attack, Roll...) keep working normally
      const card = ev.target.closest(".mt-bm-card[data-id]");
      const portrait = ev.target.closest("#minds-theater .mt-actor[data-id]");
      const clickedId = card?.dataset.id ?? portrait?.dataset.id;
      if (!clickedId) return; // clicked empty space — stay armed; cancelling is an explicit action (Escape or the chip), not any old miss-click
      ev.preventDefault();
      ev.stopPropagation();
      commitTarget(sourceFigureId, clickedId);
    };
    document.addEventListener("click", pickingAway, true);
  });
  redraw();
}

function stopPicking() {
  pickingForId = null;
  if (pickingAway) {
    document.removeEventListener("click", pickingAway, true);
    pickingAway = null;
  }
  if (pickingKey) {
    document.removeEventListener("keydown", pickingKey, true);
    pickingKey = null;
  }
}

function wire(figures) {
  root.querySelectorAll(".mt-bm-card[data-id]").forEach((el) => {
    el.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-action='cycle-side']")) return;
      select(el.dataset.id);
    });
  });
  root.querySelector("[data-action='toggle']")?.addEventListener("click", () => toggleActive());
  root.querySelector("[data-action='fx-skip']")?.addEventListener("click", () => {
    if (!game.user.isGM) return;
    skipAllEffects();
  });
  root.querySelector("[data-action='fx-replay']")?.addEventListener("click", () => {
    if (!game.user.isGM) return;
    replayLast();
  });
  root.querySelectorAll("[data-action='cycle-side']").forEach((b) =>
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (!game.user.isGM) return;
      setSide(b.dataset.id, NEXT_SIDE[sideOf(b.dataset.id)]);
    })
  );
  root.querySelectorAll("[data-action='set-turn']").forEach((b) =>
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (!game.user.isGM) return;
      setCurrentTurn(currentTurnOf() === b.dataset.id ? null : b.dataset.id);
    })
  );
  const figureById = (id) => figures.find((f) => f.id === id);
  root.querySelector("[data-action='target-chip']")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const figureId = ev.currentTarget.dataset.id;
    if (pickingForId === figureId) {
      stopPicking();
      redraw();
    } else {
      startPicking(figureId);
    }
  });
  root.querySelector("[data-action='target-self']")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const figureId = ev.currentTarget.dataset.id;
    commitTarget(figureId, figureId);
  });
  root.querySelector("[data-action='target-clear']")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const figureId = ev.currentTarget.dataset.id;
    commitTarget(figureId, null);
  });
  root.querySelectorAll("[data-power-off]").forEach((b) =>
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const id = b.dataset.powerOff, figureId = b.dataset.id;
      const f = figureById(figureId);
      requestSetActivePowers(actorOf(f), figureId, activePowersOf(figureId).filter((x) => x !== id));
    })
  );
  root.querySelector("[data-action='actor-setup']")?.addEventListener("click", (ev) => {
    if (!game.user.isGM) return;
    openActorSetup(ev.currentTarget.dataset.id);
  });
  root.querySelector("[data-action='attack']")?.addEventListener("click", (ev) => {
    const figureId = ev.currentTarget.dataset.id;
    const actor = actorOf(figureById(figureId));
    const anchor = ev.currentTarget;
    const unarmed = { id: "__unarmed__", label: "Unarmed", onClick: () => openPoolEditor(anchor, actor, null, figureId) };
    const custom = customAttacksOf(actor).map((a) => ({ id: a.id, label: a.name, onClick: () => openCustomAttackEditor(anchor, actor, a, figureId) }));
    const addCustom = { id: "__new_custom__", label: "+ New Custom Attack", onClick: () => openCustomAttackEditor(anchor, actor, { id: null, name: "", pool: [] }, figureId) };
    openPicker(anchor, [unarmed, ...itemEntries(actor, weaponsOf(actor), anchor, figureId), ...custom, addCustom], "Open the sheet to add a weapon.");
  });
  root.querySelector("[data-action='powers']")?.addEventListener("click", (ev) => {
    const figureId = ev.currentTarget.dataset.id;
    const actor = actorOf(figureById(figureId));
    const anchor = ev.currentTarget;
    openPicker(anchor, itemEntries(actor, powersOf(actor, gameLineOf(actor)), anchor, figureId), "Nothing here yet.");
  });
  root.querySelector("[data-action='roll']")?.addEventListener("click", (ev) => {
    openRollDialog(actorOf(figureById(ev.currentTarget.dataset.id)));
  });
  root.querySelector("[data-action='native']")?.addEventListener("click", (ev) => {
    const actor = actorOf(figureById(ev.currentTarget.dataset.id));
    openPicker(ev.currentTarget, nativeActionEntries(actor, snapshot(actor)), "No actions available.");
  });
  root.querySelector("[data-action='reroll']")?.addEventListener("click", (ev) => {
    const actor = actorOf(figureById(ev.currentTarget.dataset.id));
    const message = findRerollableMessage(actor);
    if (message) openRerollPicker(ev.currentTarget, actor, message);
  });
  root.querySelector("[data-action='sheet']")?.addEventListener("click", (ev) => {
    actorOf(figureById(ev.currentTarget.dataset.id))?.sheet?.render(true);
  });
}

function closePicker() {
  // Always torn down together, whichever path closed the picker (picking an entry, clicking away, or opening a new one) — leaving the "away" listener behind after an
  // in-picker click used to mean it was still armed next time a picker opened, and would fire on that NEW picker's own first pointerdown (its capture-phase handler
  // runs before the clicked button's own click listener), yanking the picker away before the click could register. That's why an Action/Attack/Power only ever
  // fired once per session: every entry you successfully picked quietly armed a trap for the next picker.
  if (pickerAway) {
    document.removeEventListener("pointerdown", pickerAway, true);
    pickerAway = null;
  }
  picker?.remove();
  picker = null;
}

/** A small flyout of arbitrary actions anchored under `anchor`, each entry `{id, label, img?, active?, onClick}`; clicking one runs it and closes. Shared by the
 * Attack/Powers item lists and the native-actions list — neither hardcodes what a click actually does. */
function openPicker(anchor, entries, emptyText) {
  closePicker();
  const p = document.createElement("div");
  p.id = "mt-bm-picker";
  p.innerHTML = entries.length
    ? entries
        .map(
          (e, i) =>
            `<button type="button" class="mt-bm-pick ${e.active ? "mt-bm-pick-active" : ""}" data-idx="${i}">${e.img ? `<img src="${esc(e.img)}" alt="">` : ""}${esc(e.label)}</button>`
        )
        .join("")
    : `<p class="mt-bm-pick-empty">${esc(emptyText)}</p>`;
  document.body.appendChild(p);
  const r = anchor.getBoundingClientRect();
  p.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - 260))}px`;
  p.style.top = `${Math.min(r.bottom + 6, window.innerHeight - 200)}px`;
  p.querySelectorAll("[data-idx]").forEach((b, i) =>
    b.addEventListener("click", () => {
      entries[i].onClick?.();
      closePicker();
    })
  );
  picker = p;
  setTimeout(() => {
    pickerAway = (ev) => {
      if (!p.contains(ev.target) && !anchor.contains(ev.target)) closePicker();
    };
    document.addEventListener("pointerdown", pickerAway, true);
  });
}

/** Adapts a list of Items (weapons, or Disciplines/Gifts/Edges) into openPicker()'s generic entry shape: picking one opens the pool editor instead of rolling
 * immediately, so the actor's real trait combination can be reviewed/edited first. `anchor` is the dock button that opened the picker — the editor reopens anchored
 * to the same spot once the picker itself closes. `figureId` is passed through so a rolled Attack knows which figure to anchor/aim its animation from — unused for
 * Powers, but threaded through anyway so this stays one shared function instead of two near-duplicates. */
function itemEntries(actor, items, anchor, figureId) {
  return items.map((i) => ({ id: i.id, label: i.name, img: i.img, onClick: () => openPoolEditor(anchor, actor, i, figureId) }));
}

/* ---------------- small per-figure badges (every screen, privacy-gated) ---------------- */

/** True when this figure's badges should stand down: either the dock is already showing it in full detail (would just be a redundant repeat), or the user has Mind's
 * Theater's own "Hide figure hover icons" setting on — read directly off Mind's Theater's settings, not a Battle Mode setting of its own, so one toggle covers both. */
const badgesHidden = (f) => f.id === selectedId || !!game.settings.get("minds-theater", "hideFigureIcons");

export function registerDecorations() {
  mtApi()?.decorators.register(`${MODULE_ID}.resources`, {
    slot: "above",
    order: 10,
    key: (f) => (isActive() && !badgesHidden(f) ? JSON.stringify(snapshot(actorOf(f))) : ""),
    render: (f) => {
      if (!isActive() || badgesHidden(f)) return null;
      const snap = snapshot(actorOf(f));
      if (!snap.visible) return null;
      const el = document.createElement("div");
      el.className = "mt-bm-badge";
      if (snap.frenzy) el.classList.add("mt-bm-badge-frenzy");
      let dots = "";
      if (snap.gameLine === "vampire") for (let i = 0; i < snap.hunger.max; i++) dots += `<span class="mt-bm-bdot mt-bm-hunger ${i < snap.hunger.value ? "on" : ""}"></span>`;
      else if (snap.gameLine === "werewolf") for (let i = 0; i < snap.rage.max; i++) dots += `<span class="mt-bm-bdot mt-bm-rage ${i < snap.rage.value ? "on" : ""}"></span>`;
      if (!dots) return null;
      el.innerHTML = dots;
      return el;
    }
  });

  // Attached directly below each portrait, always (not just the acting/targeted ones) — a readable "who" alongside "what's happening," since the ring/ankh colors
  // alone were the thing flagged as hard to read at a glance. Public, same as the existing turn ring/target ring/ankh this sits alongside.
  mtApi()?.decorators.register(`${MODULE_ID}.nameplate`, {
    slot: "below",
    order: 5,
    key: (f) => {
      if (!isActive()) return "";
      const turn = currentTurnOf();
      return `${f.name}|${f.id === turn}|${turn ? targetOf(turn) === f.id : false}`;
    },
    render: (f) => {
      if (!isActive()) return null;
      const turn = currentTurnOf();
      const isTurn = f.id === turn;
      const isTarget = !!turn && targetOf(turn) === f.id;
      const isSelf = isTurn && isTarget;
      const pills = [];
      if (isTurn) pills.push(`<span class="mt-bm-np-pill mt-bm-np-acting">Acting</span>`);
      if (isSelf) pills.push(`<span class="mt-bm-np-pill mt-bm-np-self">Self</span>`);
      else if (isTarget) pills.push(`<span class="mt-bm-np-pill mt-bm-np-target">Target</span>`);
      const el = document.createElement("div");
      el.className = "mt-bm-nameplate";
      el.innerHTML = `<span class="mt-bm-np-name">${esc(f.name || "Someone")}</span>${pills.join("")}`;
      return el;
    }
  });

  mtApi()?.decorators.register(`${MODULE_ID}.turn`, {
    slot: "over",
    order: 10,
    key: (f) => (isActive() ? (f.id === currentTurnOf() ? "on" : "") : ""),
    render: (f) => {
      if (!isActive() || f.id !== currentTurnOf()) return null;
      const el = document.createElement("div");
      el.className = "mt-bm-turn-ring";
      return el;
    }
  });

  mtApi()?.decorators.register(`${MODULE_ID}.target-glow`, {
    slot: "over",
    order: 20,
    key: (f) => {
      if (!isActive()) return "";
      const turn = currentTurnOf();
      return turn && targetOf(turn) === f.id ? "on" : "";
    },
    render: (f) => {
      if (!isActive()) return null;
      const turn = currentTurnOf();
      if (!turn || targetOf(turn) !== f.id) return null;
      const el = document.createElement("div");
      el.className = "mt-bm-target-ring";
      return el;
    }
  });

  mtApi()?.decorators.register(`${MODULE_ID}.target-icon`, {
    slot: "above",
    order: 20,
    key: (f) => {
      if (!isActive()) return "";
      const turn = currentTurnOf();
      return turn && targetOf(turn) === f.id ? "on" : "";
    },
    render: (f) => {
      if (!isActive()) return null;
      const turn = currentTurnOf();
      if (!turn || targetOf(turn) !== f.id) return null;
      const el = document.createElement("div");
      el.className = "mt-bm-target-icon";
      el.innerHTML = `<i class="fa-solid fa-ankh"></i>`;
      return el;
    }
  });

  // Persistent Discipline/Gift/Edge auras (adapter.js's activePowersOf) — public, stacked concentric rings in each active preset's own color, independent of
  // the one-shot attack-flourish system entirely. Lasts exactly as long as the stored list says to, with no duration/timer of its own — toggled off only via
  // the dock (see dockHtml's power-off buttons) or a fresh Power roll adding/already covering it.
  mtApi()?.decorators.register(`${MODULE_ID}.active-powers`, {
    slot: "over",
    order: 30,
    key: (f) => (isActive() ? activePowersOf(f.id).join(",") : ""),
    render: (f) => {
      if (!isActive()) return null;
      const powers = activePowersOf(f.id);
      if (!powers.length) return null;
      const el = document.createElement("div");
      el.className = "mt-bm-power-auras";
      el.innerHTML = powers
        .map((id, i) => `<div class="mt-bm-power-ring" style="--pc:${esc(presetById(id)?.color ?? "#789ea7")}; --pi:${i}"></div>`)
        .join("");
      return el;
    }
  });

  mtApi()?.decorators.register(`${MODULE_ID}.hpwp`, {
    slot: "below",
    order: 10,
    key: (f) => (isActive() && !badgesHidden(f) ? JSON.stringify(snapshot(actorOf(f))) : ""),
    render: (f) => {
      if (!isActive() || badgesHidden(f)) return null;
      const snap = snapshot(actorOf(f));
      if (!snap.visible) return null;
      const box = (track) => Array.from({ length: track.max }, (_, i) =>
        `<span class="mt-bm-bbox ${i < track.aggravated ? "agg" : i < track.aggravated + track.superficial ? "sup" : ""}"></span>`
      ).join("");
      const el = document.createElement("div");
      el.className = "mt-bm-hpwp";
      el.innerHTML = `<div class="mt-bm-btrack">${box(snap.health)}</div><div class="mt-bm-btrack mt-bm-wp">${box(snap.willpower)}</div>`;
      return el;
    }
  });
}
