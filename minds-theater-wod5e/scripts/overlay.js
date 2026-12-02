// Battle Mode's own UI: the turn strip across the top (round, fighters in order, Next), the selected-character dock, and the on-stage decorations. Figures stay
// exactly where Mind's Theater already puts them — existing drag, decorations and privacy all keep working unmodified. While someone has the turn, every other
// portrait drops toward black-and-white (the noir spotlight, pure CSS — see battle-mode.css).

import {
  MODULE_ID,
  gameLineOf,
  isKindred,
  canSeeDetail,
  snapshot,
  weaponsOf,
  powersOf,
  powersLabel,
  sideOf,
  setSide,
  SIDES,
  customAttacksOf,
  currentTurnOf,
  setCurrentTurn,
  targetOf,
  activePowersOf,
  roundOf,
  turnOrderOf,
  setTurnOrder,
  nextTurn,
  endFight
} from "./adapter.js";
import { rollItem, openRollDialog } from "./rolls.js";
import { openPoolEditor, openCustomAttackEditor } from "./pool-editor.js";
import { nativeActionEntries } from "./native-actions.js";
import { findRerollableMessage, openRerollPicker } from "./reroll.js";
import { requestSetTarget, requestSetActivePowers, requestGrapple } from "./relay.js";
import { auraColor, auraLabel } from "./auras.js";
import { MOVES, grappleOf, grappledBy, openDefenses, resolveWaiting, isPractice, setPractice } from "./strikes.js";
import { openActorSetup } from "./actor-setup.js";
import { bloodEl, bloodKey, hungerLook, hungerEl, renderTicker, woundState } from "./feel.js";
// Mind's Theater's decorators only repaint when the stage itself changes, not on an Actor update — not something Battle Mode can fix from its own public API, so this
// reaches into Mind's Theater's overlay singleton directly (read-only, client-local — no state is written) purely to force that repaint when a relevant Actor's sheet changes.
import { overlay as theaterOverlay } from "/modules/minds-theater/scripts/overlay-instance.js";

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
let stageClickDown = null; // {id, x, y, t} of the last pointerdown on a stage portrait, so a plain click (not a drag) can select it — see initOverlay()

const mtApi = () => game.modules.get("minds-theater")?.api ?? null;
export const isActive = () => !!game.settings.get(MODULE_ID, "active");

/** Called once at ready. */
export function initOverlay() {
  mount();
  // A plain click on a stage portrait opens its dock. Mind's Theater uses pointerdown for dragging and double-click for its own spotlight, so only a short press
  // that barely moved counts — a drag never selects. Nothing is stopped or prevented, so Theater's own handling is untouched.
  document.addEventListener("pointerdown", (ev) => {
    const el = ev.button === 0 && isActive() && !pickingForId ? ev.target.closest("#minds-theater .mt-actor[data-id]") : null;
    stageClickDown = el ? { id: el.dataset.id, x: ev.clientX, y: ev.clientY, t: Date.now() } : null;
  }, true);
  document.addEventListener("pointerup", (ev) => {
    const down = stageClickDown;
    stageClickDown = null;
    if (!down || pickingForId) return;
    if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5 || Date.now() - down.t > 500) return;
    if (selectedId !== down.id) select(down.id);
  }, true);
  mtApi()?.whenReady(() => redraw());
  Hooks.on("mindsTheater.stateChanged", () => redraw());
  Hooks.on("mtBattleWaiting", () => redraw()); // a defense opened or closed somewhere (strikes.js)
  // Health, Hunger, Rage, a Rouse check, a Gift's cost, Desperation syncing from a linked Cell — none of that touches the stage, so nothing above ever fires for it on its
  // own. Catch it here instead: a direct edit to an on-stage Actor, or an edit to a Cell actor a linked on-stage Hunter belongs to.
  Hooks.on("updateActor", (actor) => {
    if (!isActive() && !hungerShows()) return;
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
/** Do Hunger looks show now? The "Hunger looks" setting: always, only while Battle Mode is on, or never. */
function hungerShows() {
  let mode = "always";
  try { mode = game.settings.get(MODULE_ID, "hungerLooks"); } catch { /* not registered yet */ }
  return mode === "always" || (mode === "fights" && isActive());
}

export function repaintFigures() {
  const state = theaterState();
  if (state) theaterOverlay.apply(state);
}

/** The GM re-skins and reflows everyone's screen by toggling the shared world setting; nothing here ever changes an Actor. */
export async function toggleActive() {
  if (!game.user.isGM) return;
  await game.settings.set(MODULE_ID, "active", !isActive());
}

/** The one bar across the top: brand, round, the fighters in turn order (Coterie and Opposition only), Next/End for the GM, and the ON/OFF switch. Replaces the old
 * Coterie/Opposition/Bystanders side columns — sides now show as the color under each chip and on each nameplate. */
function stripHtml(active, figures) {
  const isGM = game.user.isGM;
  const toggle = isGM
    ? `<button type="button" class="mt-bm-toggle-btn ${active ? "mt-bm-on" : "mt-bm-off"}" data-action="toggle" data-tooltip="${active ? "Turn Battle Mode off" : "Turn Battle Mode on"}"><span class="mt-bm-dot"></span> ${active ? "ON" : "OFF"}</button>`
    : `<span class="mt-bm-toggle-btn ${active ? "mt-bm-on" : "mt-bm-off"}"><span class="mt-bm-dot"></span> ${active ? "ON" : "OFF"}</span>`;
  if (!active) return `<div class="mt-bm-strip mt-bm-strip-off"><span class="mt-bm-brand">Battle Mode</span>${toggle}</div>`;

  const order = turnOrderOf(figures);
  const turnId = currentTurnOf();
  const round = roundOf();
  const turnTarget = turnId ? targetOf(turnId) : null;
  const chips = order
    .map((f) => {
      const cls = [
        "mt-bm-chip",
        `mt-bm-side-${sideOf(f.id)}`,
        f.id === turnId ? "mt-bm-chip-acting" : "",
        f.id === selectedId ? "mt-bm-chip-sel" : "",
        turnId && f.id === turnTarget && f.id !== turnId ? "mt-bm-chip-target" : "",
        pickingForId ? "mt-bm-pickable" : ""
      ].join(" ");
      return `<button type="button" class="${cls}" data-id="${esc(f.id)}" ${isGM ? `draggable="true"` : ""} data-tooltip="${esc(f.name || "Someone")}"><img src="${esc(f.src)}" alt=""></button>`;
    })
    .join("");
  const empty = isGM ? `<span class="mt-bm-strip-hint">Click a portrait and choose Coterie or Opposition</span>` : `<span class="mt-bm-strip-hint">No fight yet</span>`;
  const roundHtml = `<span class="mt-bm-round ${round ? "" : "mt-bm-round-idle"}">${round ? `Round <b>${round}</b>` : "No fight"}</span>`;
  const gmControls = isGM && order.length
    ? `<button type="button" class="mt-bm-next" data-action="next-turn" data-tooltip="${turnId ? "Pass the turn" : "Start the fight"}">${turnId ? "Next" : "Begin"} <i class="fa-solid fa-chevron-right"></i></button>
      ${round ? `<button type="button" class="mt-bm-end" data-action="end-fight" data-tooltip="End the fight"><i class="fa-solid fa-stop"></i></button>` : ""}`
    : "";
  const practiceBtn = isGM
    ? `<button type="button" class="mt-bm-practice ${isPractice() ? "mt-bm-on" : ""}" data-action="practice" data-tooltip="${isPractice() ? "End the practice fight" : "Practice fight: you answer every defense yourself, GM-only rolls, nothing reaches the players, no damage applied"}"><i class="fa-solid fa-flask"></i>${isPractice() ? " Practice" : ""}</button>`
    : "";
  return `<div class="mt-bm-strip${Date.now() < igniteUntil ? " mt-bm-ignite" : ""}${isPractice() ? " mt-bm-strip-practice" : ""}">
    <span class="mt-bm-brand">Battle Mode</span>
    ${roundHtml}
    <div class="mt-bm-chips">${chips || empty}</div>
    ${gmControls}
    ${practiceBtn}
    ${toggle}
  </div>${waitingHtml()}`;
}

/** "Waiting on Sushi to defend Velvet" under the strip while a defense is open, with a GM button to settle it as undefended. */
function waitingHtml() {
  const list = openDefenses();
  document.body.style.setProperty("--mt-bm-waits", String(list.length)); // the fight ticker steps down under these lines
  if (!list.length) return "";
  return `<div class="mt-bm-waiting">${list
    .map((w) => w.standoff
      ? `<div class="mt-bm-wait mt-bm-wait-standoff"><i class="fa-solid fa-scale-unbalanced"></i> <span>Standoff: <b>${esc(w.attackerName || "Attacker")}</b> ${esc(w.attack)} vs <b>${esc(w.targetName)}</b> ${esc(w.defense)}, Willpower rerolls</span>${
        game.user.isGM ? `<button type="button" data-action="resolve-wait" data-id="${esc(w.id)}" data-tooltip="Settle it now with these numbers">Settle</button>` : ""
      }</div>`
      : `<div class="mt-bm-wait"><i class="fa-solid fa-hourglass-half"></i> <span>Waiting on <b>${esc(w.defenderName)}</b> to defend <b>${esc(w.targetName)}</b> from ${esc(w.attackerName || "an attack")}</span>${
      game.user.isGM ? `<button type="button" data-action="resolve-wait" data-id="${esc(w.id)}" data-tooltip="Settle it now: the attack lands as undefended">Resolve</button>` : ""
    }</div>`)
    .join("")}</div>`;
}

let lastRound = null;
let igniteUntil = 0;
const skinOf = () => {
  try { return game.settings.get(MODULE_ID, "skin") || "noir"; } catch (err) { return "noir"; }
};

function redraw() {
  if (!root) return; // the setting's onChange can in principle fire before initOverlay() has mounted anything
  queueMicrotask(renderTicker);
  // Neon skin: the sign flickers on when a fight begins (round 0 -> 1).
  const neon = skinOf() === "neon";
  const roundNow = roundOf();
  if (neon && lastRound === 0 && roundNow > 0) igniteUntil = Date.now() + 1600;
  lastRound = roundNow;
  root.classList.toggle("mt-bm-skin-neon", neon);
  document.body.classList.toggle("mt-bm-neon-on", neon);
  const stage = document.getElementById("minds-theater");
  const active = isActive();
  const state = theaterState();
  const theaterLive = !!state?.active;
  const turnId = currentTurnOf();
  stage?.classList.toggle("mt-bm-skin", active);
  stage?.classList.toggle("mt-bm-picking", !!pickingForId);
  stage?.classList.toggle("mt-bm-spotlight", active && theaterLive && !!turnId);
  root.classList.toggle("mt-bm-noir", active && theaterLive && !!turnId);
  // The toggle itself (at least for the GM) has to be visible whenever the theater is up, whether or not Battle Mode is on yet — otherwise there's no way to ever turn it on.
  const showingAnything = theaterLive && (active || game.user.isGM);
  root.classList.toggle("mt-bm-showing", showingAnything);
  if (!showingAnything || !active) {
    root.innerHTML = showingAnything ? stripHtml(false) : "";
    closePicker();
    stopPicking();
    stopDockTracking();
    root.querySelector("[data-action='toggle']")?.addEventListener("click", () => toggleActive());
    return;
  }

  const figures = mtApi()?.stage.figures() ?? [];
  if (selectedId && !figures.some((f) => f.id === selectedId)) selectedId = null;
  const selected = figures.find((f) => f.id === selectedId) ?? null;
  root.innerHTML = `
    ${stripHtml(true, figures)}
    ${selected ? `<div class="mt-bm-dock">${dockHtml(selected, figures)}</div>` : ""}
  `;
  wire(figures);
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
 * off. A successful Power roll adds one automatically (auras.js); nothing here ever times out on its own. Empty string (no row at all) when none are active. */
function activePowersRowHtml(figure) {
  const powers = activePowersOf(figure.id);
  if (!powers.length) return "";
  return `<div class="mt-bm-dock-powers">
    ${powers.map((id) => `<span class="mt-bm-dock-power" style="--pc:${esc(auraColor(id))}">${esc(auraLabel(id))}<button type="button" class="mt-bm-dock-power-off" data-power-off="${esc(id)}" data-id="${esc(figure.id)}" data-tooltip="Turn off">&times;</button></span>`).join("")}
  </div>`;
}

/** GM-only row at the top of the dock: one click puts the figure on a side, and the hourglass hands them the turn directly (out of order). */
function gmRowHtml(figure) {
  if (!game.user.isGM) return "";
  const side = sideOf(figure.id);
  const isTurn = currentTurnOf() === figure.id;
  return `<div class="mt-bm-gm-row">
    <div class="mt-bm-sides">${Object.entries(SIDES)
      .map(([key, label]) => `<button type="button" class="mt-bm-side-btn mt-bm-side-${key} ${side === key ? "mt-bm-on" : ""}" data-action="set-side" data-side="${key}" data-id="${esc(figure.id)}">${esc(label)}</button>`)
      .join("")}</div>
    ${side !== "neutral" ? `<button type="button" class="mt-bm-give-turn ${isTurn ? "mt-bm-on" : ""}" data-action="give-turn" data-id="${esc(figure.id)}" data-tooltip="${isTurn ? "Clear the turn" : "Give them the turn now"}"><i class="fa-solid fa-hourglass-half"></i></button>` : ""}
  </div>`;
}

/** "Grappling X — Release" (or "Held by X") when a Grapple has landed. Release is for the holder's owner or the GM; it sends the holder back to where it stood. */
function grappleRowHtml(figure, figures) {
  const g = grappleOf(figure.id);
  const holder = grappledBy(figure.id);
  if (!g && !holder) return "";
  const nameOf = (id) => esc(figures.find((f) => f.id === id)?.name || "someone");
  if (g) {
    return `<div class="mt-bm-grapple-row"><i class="fa-solid fa-hands"></i> Grappling ${nameOf(g.targetId)}<button type="button" data-action="release" data-id="${esc(figure.id)}">Release</button></div>`;
  }
  return `<div class="mt-bm-grapple-row mt-bm-held"><i class="fa-solid fa-hands"></i> Held by ${esc(holder.name || "someone")}${game.user.isGM ? `<button type="button" data-action="release" data-id="${esc(holder.id)}">Break free</button>` : ""}</div>`;
}

function dockHtml(figure, figures) {
  const actor = actorOf(figure);
  const snap = snapshot(actor);
  const head = `<div class="mt-bm-dock-head"><img src="${esc(figure.src)}" alt=""><h2>${esc(figure.name || "Someone")}</h2><button type="button" class="mt-bm-dock-close" data-action="close-dock" data-tooltip="Close">&times;</button></div>` + gmRowHtml(figure);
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
  if (snap.hunger) {
    resources = `<div class="mt-bm-row"><span>Hunger</span>${dots(snap.hunger.value, snap.hunger.max, "mt-bm-hunger")}</div>` + resources;
    if (snap.frenzy) resources += `<p class="mt-bm-frenzy">In Frenzy</p>`;
  } else if (snap.gameLine === "werewolf") {
    resources = `<div class="mt-bm-row"><span>Rage</span>${dots(snap.rage.value, snap.rage.max, "mt-bm-rage")}</div><div class="mt-bm-row"><span>Form</span><b>${esc(snap.form)}</b></div>` + resources;
    if (snap.frenzy) resources += `<p class="mt-bm-frenzy">In Frenzy</p>`;
  } else if (snap.gameLine === "hunter") {
    resources += `<div class="mt-bm-row"><span>Desperation</span><b>${snap.desperation}</b></div><div class="mt-bm-row"><span>Despair</span><b>${snap.despair ? "Yes" : "No"}</b></div>`;
    if (snap.danger) resources += `<div class="mt-bm-row"><span>Cell Danger</span><b>${snap.danger.value} / ${snap.danger.max}</b></div>`;
  }
  const hasNativeActions = snap.kindred || snap.gameLine === "werewolf";
  const canReroll = !!findRerollableMessage(actor);
  const actions = `<div class="mt-bm-actions ${hasNativeActions ? "mt-bm-actions-4" : ""}">
      <button type="button" class="mt-bm-attack" data-action="attack" data-id="${esc(figure.id)}">Attack</button>
      <button type="button" data-action="powers" data-id="${esc(figure.id)}">${esc(powersLabel(snap.gameLine))}</button>
      <button type="button" data-action="roll" data-id="${esc(figure.id)}">Roll</button>
      ${hasNativeActions ? `<button type="button" data-action="native" data-id="${esc(figure.id)}">Actions</button>` : ""}
    </div>
    ${canReroll ? `<button type="button" class="mt-bm-reroll" data-action="reroll" data-id="${esc(figure.id)}">Reroll Willpower</button>` : ""}
    <button type="button" class="mt-bm-sheet" data-action="sheet" data-id="${esc(figure.id)}"><i class="fa-solid fa-book-open"></i> Open sheet</button>`;
  return head + grappleRowHtml(figure, figures) + targetChipHtml(figure, figures) + activePowersRowHtml(figure) + `<div class="mt-bm-resources">${resources}</div>` + actions;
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
      const card = ev.target.closest(".mt-bm-chip[data-id]");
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
  root.querySelectorAll(".mt-bm-chip[data-id]").forEach((el) => {
    el.addEventListener("click", () => select(el.dataset.id));
  });
  if (game.user.isGM) wireStripDrag(figures);
  root.querySelector("[data-action='toggle']")?.addEventListener("click", () => toggleActive());
  root.querySelector("[data-action='next-turn']")?.addEventListener("click", () => nextTurn(mtApi()?.stage.figures() ?? []));
  root.querySelector("[data-action='end-fight']")?.addEventListener("click", () => endFight());
  root.querySelector("[data-action='practice']")?.addEventListener("click", () => setPractice(!isPractice()));
  root.querySelectorAll("[data-action='resolve-wait']").forEach((b) => b.addEventListener("click", () => resolveWaiting(b.dataset.id)));
  root.querySelector("[data-action='close-dock']")?.addEventListener("click", () => select(selectedId));
  root.querySelectorAll("[data-action='set-side']").forEach((b) =>
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (!game.user.isGM) return;
      const id = b.dataset.id;
      const side = b.dataset.side;
      // Leaving the fight also gives up the turn, so Next never lands on a bystander.
      if (side === "neutral" && currentTurnOf() === id) setCurrentTurn(null);
      setSide(id, side);
    })
  );
  root.querySelector("[data-action='give-turn']")?.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    if (!game.user.isGM) return;
    const id = ev.currentTarget.dataset.id;
    if (currentTurnOf() === id) return setCurrentTurn(null);
    if (!roundOf()) await game.settings.set(MODULE_ID, "round", 1);
    setCurrentTurn(id);
  });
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
  root.querySelector("[data-action='release']")?.addEventListener("click", (ev) => {
    ev.stopPropagation();
    const holderId = ev.currentTarget.dataset.id;
    requestGrapple(actorOf(figureById(holderId)), holderId, null);
  });
  root.querySelector("[data-action='actor-setup']")?.addEventListener("click", (ev) => {
    if (!game.user.isGM) return;
    openActorSetup(ev.currentTarget.dataset.id);
  });
  root.querySelector("[data-action='attack']")?.addEventListener("click", (ev) => {
    const figureId = ev.currentTarget.dataset.id;
    const actor = actorOf(figureById(figureId));
    const anchor = ev.currentTarget;
    // Unarmed is four brawl moves; each rolls Strength + Brawl (editable) and plays its own strike once the roll resolves (strikes.js).
    const line = gameLineOf(actor);
    const moves = Object.entries(MOVES)
      .filter(([key]) => key !== "bite" || isKindred(actor) || line === "werewolf")
      .map(([key, m]) => ({ id: `__${key}__`, label: m.label, icon: m.icon, onClick: () => openPoolEditor(anchor, actor, null, figureId, key) }));
    const custom = customAttacksOf(actor).map((a) => ({ id: a.id, label: a.name, onClick: () => openCustomAttackEditor(anchor, actor, a, figureId) }));
    const addCustom = { id: "__new_custom__", label: "+ New Custom Attack", onClick: () => openCustomAttackEditor(anchor, actor, { id: null, name: "", pool: [] }, figureId) };
    openPicker(anchor, [...moves, ...itemEntries(actor, weaponsOf(actor), anchor, figureId), ...custom, addCustom], "Open the sheet to add a weapon.");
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

/** GM: drag a chip in the turn strip onto another to move it there. Saves the whole new order (adapter.js's setTurnOrder). */
function wireStripDrag(figures) {
  const chips = [...root.querySelectorAll(".mt-bm-chip[data-id]")];
  let dragId = null;
  chips.forEach((chip) => {
    chip.addEventListener("dragstart", (ev) => {
      dragId = chip.dataset.id;
      ev.dataTransfer.effectAllowed = "move";
      ev.dataTransfer.setData("text/plain", dragId);
      chip.classList.add("mt-bm-chip-dragging");
    });
    chip.addEventListener("dragend", () => {
      dragId = null;
      chips.forEach((c) => c.classList.remove("mt-bm-chip-dragging", "mt-bm-chip-drop"));
    });
    chip.addEventListener("dragover", (ev) => {
      if (!dragId || dragId === chip.dataset.id) return;
      ev.preventDefault();
      chip.classList.add("mt-bm-chip-drop");
    });
    chip.addEventListener("dragleave", () => chip.classList.remove("mt-bm-chip-drop"));
    chip.addEventListener("drop", (ev) => {
      ev.preventDefault();
      if (!dragId || dragId === chip.dataset.id) return;
      const ids = turnOrderOf(figures).map((f) => f.id).filter((id) => id !== dragId);
      ids.splice(ids.indexOf(chip.dataset.id), 0, dragId);
      setTurnOrder(ids);
    });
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
            `<button type="button" class="mt-bm-pick ${e.active ? "mt-bm-pick-active" : ""}" data-idx="${i}">${e.img ? `<img src="${esc(e.img)}" alt="">` : e.icon ? `<i class="fa-solid ${esc(e.icon)} mt-bm-pick-icon"></i>` : ""}${esc(e.label)}</button>`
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
      if (snap.hunger) for (let i = 0; i < snap.hunger.max; i++) dots += `<span class="mt-bm-bdot mt-bm-hunger ${i < snap.hunger.value ? "on" : ""}"></span>`;
      else if (snap.gameLine === "werewolf") for (let i = 0; i < snap.rage.max; i++) dots += `<span class="mt-bm-bdot mt-bm-rage ${i < snap.rage.value ? "on" : ""}"></span>`;
      if (!dots) return null;
      el.innerHTML = dots;
      return el;
    }
  });

  // Attached directly below each portrait, always (not just the acting/targeted ones) — a readable "who" alongside "what's happening," since the ring/ankh colors
  // alone were the thing flagged as hard to read at a glance. Public, same as the existing turn ring/target ring/ankh this sits alongside.
  // Name only, tinted by side (Coterie = accent, Opposition = blood red, Bystander = plain). Who is acting and who is targeted read from the spotlight and the
  // red target ring instead of pills, to keep the portrait clean.
  mtApi()?.decorators.register(`${MODULE_ID}.nameplate`, {
    slot: "below",
    order: 5,
    key: (f) => (isActive() ? `${f.name}|${sideOf(f.id)}|${f.id === currentTurnOf()}|${!!grappleOf(f.id)}|${!!grappledBy(f.id)}|${woundState(actorOf(f))}` : ""),
    render: (f) => {
      if (!isActive()) return null;
      const el = document.createElement("div");
      el.className = `mt-bm-nameplate mt-bm-side-${sideOf(f.id)}${f.id === currentTurnOf() ? " mt-bm-np-acting" : ""}`;
      // The one pill left on a nameplate: a Grapple is a lasting state everyone at the table needs to see.
      const hold = grappleOf(f.id) ? "Grappling" : grappledBy(f.id) ? "Grappled" : "";
      // 0.21.0: how hurt they are, for everyone (the blood on the portrait already shows it): Impaired (-2 dice), Torpor, Down.
      const wound = woundState(actorOf(f));
      const woundLabel = { impaired: "Impaired", torpor: "Torpor", down: "Down" }[wound] ?? "";
      const woundTip = { impaired: "Health track full: −2 dice on physical pools", torpor: "Every Health box Aggravated: in torpor", down: "Every Health box Aggravated: dying" }[wound] ?? "";
      el.innerHTML = `<span class="mt-bm-np-name">${esc(f.name || "Someone")}</span>${hold ? `<span class="mt-bm-np-hold mt-bm-np-${hold.toLowerCase()}">${hold}</span>` : ""}${woundLabel ? `<span class="mt-bm-np-wound mt-bm-np-${wound}" data-tooltip="${woundTip}">${woundLabel}</span>` : ""}`;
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
        .map((id, i) => `<div class="mt-bm-power-ring" style="--pc:${esc(auraColor(id))}; --pi:${i}"></div>`)
        .join("");
      return el;
    }
  });

  // Blood builds up on a portrait as its Health fills (everyone sees it), and a vampire at Hunger 4–5 or in frenzy wears it.
  mtApi()?.decorators.register(`${MODULE_ID}.blood`, {
    slot: "over",
    order: 5,
    key: (f) => (isActive() ? bloodKey(actorOf(f)) : ""),
    render: (f) => (isActive() ? bloodEl(f.id, actorOf(f)) : null)
  });
  mtApi()?.decorators.register(`${MODULE_ID}.hunger-look`, {
    slot: "over",
    order: 6,
    key: (f) => (hungerShows() ? hungerLook(actorOf(f)) : ""),
    render: (f) => (hungerShows() ? hungerEl(hungerLook(actorOf(f))) : null)
  });

  mtApi()?.decorators.register(`${MODULE_ID}.hpwp`, {
    slot: "below",
    order: 10,
    key: (f) => (isActive() && !badgesHidden(f) ? JSON.stringify(snapshot(actorOf(f))) : ""),
    render: (f) => {
      if (!isActive() || badgesHidden(f)) return null;
      const snap = snapshot(actorOf(f));
      if (!snap.visible || !snap.health) return null; // a portrait with no Actor linked has no tracks to draw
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
