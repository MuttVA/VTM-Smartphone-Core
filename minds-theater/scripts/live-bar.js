// The live bar: a slim strip on the GM's screen while the theater is up (or being rehearsed), for what is changed mid-scene without opening the big panel: who is in the spotlight, fading
// someone in or out or to the background, which portrait they wear, the time of day, the Act's scenes (pick the Act, Previous / Next, the list of its scenes), the title card, and
// leaving. While the theater is down it stays as a small pill (the Act's scenes and Enter), so a scene can be put up straight from the map. The panel stays for setting things up.
// Only the GM sees it; it can be dragged by its grip, locked, folded down, or turned off (Game Settings, Mind's Theater, "The live bar").

import { MODULE_ID, TIME_PRESETS, getState, getLiveState, isPreview, commit, commitLive, lightFromPreset, randomId, getPresets } from "./state.js";
import { figureOp } from "./cast.js";
import { choicesFor, actorOfFigure } from "./suite.js";
import { openPortraitPicker } from "./portrait-pick.js";
import { makeDraggable } from "./draggable.js";
import { getNow, setNow, stepAct, calendarApi, followNow } from "./run-control.js";
import { stepInAct } from "./acts.js";
import { actSelectHtml, openSceneList, newAct } from "./scene-strip.js";
import { getSetList, stepIndex, stepSetList } from "./setlist.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ID = "mt-livebar";
const UI_KEY = "mt-livebar-folded";

let selId = null; // the person the buttons act on (the one in the spotlight, until another is clicked)
let drag = null;

const wanted = () => {
  try {
    if (!game.user.isGM || game.settings.get(MODULE_ID, "liveBar") === false) return false;
    return getLiveState().active || isPreview() || game.settings.get(MODULE_ID, "barWhenDown") !== false;
  } catch {
    return false;
  }
};
const folded = () => {
  try {
    return localStorage.getItem(UI_KEY) === "1";
  } catch {
    return false;
  }
};
const setFolded = (on) => {
  try {
    localStorage.setItem(UI_KEY, on ? "1" : "0");
  } catch {}
};

/** Draw the bar (or take it away) for the stage as it is now. Called on every change of the stage, the Acts and the saved scenes. */
export function refreshLiveBar() {
  let bar = document.getElementById(ID);
  if (!wanted()) {
    bar?.remove();
    drag = null;
    return;
  }
  if (!bar) bar = create();
  draw(bar);
}

function create() {
  const bar = document.createElement("div");
  bar.id = ID;
  bar.className = "mt-livebar";
  bar.innerHTML = `<div class="mt-lb-grip" data-tooltip="Drag to move the bar"><i class="fa-solid fa-grip-vertical"></i></div><div class="mt-lb-body"></div>`;
  document.body.appendChild(bar);
  drag = makeDraggable(bar, bar.querySelector(".mt-lb-grip"), "liveBar", {
    defaultX: Math.max(8, Math.round(window.innerWidth / 2 - 330)),
    defaultY: Math.max(8, window.innerHeight - 74)
  });
  bar.addEventListener("click", onClick);
  bar.addEventListener("change", onChange);
  bar.addEventListener("contextmenu", (ev) => ev.preventDefault());
  return bar;
}

function draw(bar) {
  const s = getState();
  const preview = isPreview();
  const fg = s.fg ?? [];
  if (!fg.some((f) => f.id === selId)) selId = s.focusId ?? null;
  const sel = fg.find((f) => f.id === selId) ?? null;
  bar.classList.toggle("mt-lb-folded", folded());
  bar.classList.toggle("mt-lb-preview", preview);
  const body = bar.querySelector(".mt-lb-body");

  const down = !preview && !getLiveState().active;
  bar.classList.toggle("mt-lb-down", down);
  const state = preview ? `<span class="mt-lb-state mt-lb-prev" data-tooltip="Only you see this stage"><i class="fa-solid fa-eye"></i> Preview</span>` : down ? `<span class="mt-lb-state" data-tooltip="Players see the map"><i class="fa-solid fa-masks-theater"></i> Off</span>` : `<span class="mt-lb-state mt-lb-live" data-tooltip="Players see this"><i class="fa-solid fa-circle"></i> Live</span>`;
  const b0 = (op, icon, tip, { off = false } = {}) => `<button type="button" class="mt-lb-btn" data-lb="${op}" ${off ? "disabled" : ""} data-tooltip="${esc(tip)}" aria-label="${esc(tip)}"><i class="${icon}"></i></button>`;
  // the Act: pick it, Previous / Next, and the list of its scenes
  const { act, scene, acts: actList } = getNow();
  const pres = getPresets();
  const nameOf = (id) => pres.find((p) => p.id === id)?.name ?? "";
  const prevId = stepInAct(act, scene, -1), nextId = stepInAct(act, scene, 1);
  const pos = act && scene ? act.scenes.indexOf(scene) : -1;
  const actHtml = actList.length
    ? `<span class="mt-lb-run">
        ${actSelectHtml(actList, act, "mt-lb-actsel")}
        ${b0("prev", "fa-solid fa-backward-step", prevId ? `Back to ${nameOf(prevId)}` : "This is the first", { off: !prevId })}
        <button type="button" class="mt-lb-btn mt-lb-now" data-lb="scenes" data-tooltip="${esc(`The scenes of ${act?.name ?? "this Act"}: click one to go there`)}"><span class="mt-lb-ellipsis">${pos >= 0 ? `${pos + 1}/${act.scenes.length} ${esc(nameOf(scene))}` : esc(`Scenes (${act?.scenes.length ?? 0})`)}</span> <i class="fa-solid fa-caret-up"></i></button>
        ${b0("next", "fa-solid fa-forward-step", nextId ? `Next: ${nameOf(nextId)}` : "That is the last", { off: !nextId })}
      </span>`
    : `<button type="button" class="mt-lb-btn" data-lb="new-act" data-tooltip="Group saved scenes into Acts"><i class="fa-solid fa-folder-plus"></i> New Act</button>`;
  // 0.26.0: Tonight's set list (when it has anything on it): Previous / Next, the next one already loaded on every screen
  const sl = getSetList();
  const slNow = sl.items[sl.at], slPrev = sl.items[stepIndex(sl, -1)], slNext = sl.items[stepIndex(sl, 1)];
  const tonightHtml = sl.items.length
    ? `<span class="mt-lb-run mt-lb-tonight">
        ${b0("tl-prev", "fa-solid fa-backward-step", slPrev ? `Tonight: back to ${slPrev.name}` : "Tonight: this is the first", { off: !slPrev })}
        <button type="button" class="mt-lb-btn mt-lb-now" data-lb="tl-open" data-tooltip="Tonight's set list (opens the Scenes tab)"><i class="fa-solid fa-list-ol"></i> <span class="mt-lb-ellipsis">${slNow ? `${sl.at + 1}/${sl.items.length} ${esc(slNow.name)}` : `Tonight (${sl.items.length})`}</span></button>
        ${b0("tl-next", "fa-solid fa-forward-step", slNext ? `Tonight, next: ${slNext.name}` : "Tonight: that was the last", { off: !slNext })}
      </span>`
    : "";
  if (down) {
    body.innerHTML = `${state}${actHtml}${tonightHtml}<span class="mt-lb-sep"></span>
      <button type="button" class="mt-lb-btn mt-lb-go" data-lb="enter" data-tooltip="Put the stage up for everyone (with its title card)"><i class="fa-solid fa-masks-theater"></i> Enter</button>
      ${b0("panel", "fa-solid fa-sliders", "Open the panel")}
      <button type="button" class="mt-lb-btn mt-lb-lock" data-lb="lock" data-tooltip="${drag?.isLocked() ? "Unlock (let it be dragged)" : "Lock in place"}"><i class="fa-solid ${drag?.isLocked() ? "fa-lock" : "fa-lock-open"}"></i></button>`;
    return;
  }
  if (folded()) {
    body.innerHTML = `${state}<button type="button" class="mt-lb-btn" data-lb="unfold" data-tooltip="Open the bar"><i class="fa-solid fa-chevron-up"></i></button>`;
    return;
  }

  const chips = fg
    .map((f) => {
      const cls = [f.id === s.focusId ? "mt-lb-focus" : "", f.id === selId ? "mt-lb-sel" : "", `mt-lb-${f.state || "shown"}`].join(" ");
      const tip = `${f.name || "Someone"}${f.id === s.focusId ? " (in the spotlight)" : f.state === "hidden" ? " (faded out)" : f.state === "receded" ? " (in the background)" : ""}. Click to choose, double-click for the spotlight`;
      return `<button type="button" class="mt-lb-chip ${cls}" data-fig="${esc(f.id)}" data-tooltip="${esc(tip)}" aria-label="${esc(f.name || "Someone")}"><img src="${esc(f.src)}" alt="" draggable="false"></button>`;
    })
    .join("");
  const can = !!sel;
  const wearer = sel ? actorOfFigure(sel) : null;
  const hasPortraits = !!(wearer && choicesFor(sel, wearer).length > 1);
  const b = (op, icon, tip, { on = false, off = false } = {}) =>
    `<button type="button" class="mt-lb-btn ${on ? "on" : ""}" data-lb="${op}" ${off ? "disabled" : ""} data-tooltip="${esc(tip)}" aria-label="${esc(tip)}"><i class="${icon}"></i></button>`;
  const who = sel ? esc(sel.name || "them") : "";
  const acts = `<span class="mt-lb-who mt-lb-ellipsis">${sel ? who : `<span class="mt-lb-muted">Choose someone</span>`}</span>
    ${b("focus", "fa-solid fa-star", sel?.id === s.focusId ? `Take ${who} out of the spotlight` : `Spotlight ${who}`, { on: can && sel.id === s.focusId, off: !can })}
    ${b(sel?.state === "hidden" ? "show" : "hide", sel?.state === "hidden" ? "fa-solid fa-eye" : "fa-solid fa-eye-slash", sel?.state === "hidden" ? `Fade ${who} in` : `Fade ${who} out`, { off: !can })}
    ${b("recede", "fa-solid fa-circle-half-stroke", sel?.state === "receded" ? `Bring ${who} back from the background` : `Fade ${who} to the background`, { on: sel?.state === "receded", off: !can })}
    ${b("portrait", "fa-solid fa-image-portrait", hasPortraits ? `Which portrait ${who} wears` : "They have one portrait (add more in their Portraits)", { off: !hasPortraits })}`;

  const cal = calendarApi();
  const follow = !!s.atmosphere?.followCalendar;
  const timeKey = follow ? "__cal" : s.atmosphere?.time;
  const time = `<label class="mt-lb-time" data-tooltip="Time of day"><i class="fa-solid fa-sun"></i><select data-lb-time aria-label="Time of day">
      ${cal ? `<option value="__cal" ${timeKey === "__cal" ? "selected" : ""}>Follow the Calendar</option>` : ""}
      ${Object.entries(TIME_PRESETS).map(([k, p]) => `<option value="${k}" ${timeKey === k ? "selected" : ""}>${esc(p.label)}</option>`).join("")}
      ${timeKey === "custom" ? `<option value="custom" selected>Custom</option>` : ""}
    </select></label>`;

  body.innerHTML = `${state}
    <div class="mt-lb-cast">${chips || `<span class="mt-lb-muted">Nobody on stage</span>`}</div>
    <div class="mt-lb-acts">${acts}</div>
    <span class="mt-lb-sep"></span>
    ${time}
    ${actHtml}
    ${tonightHtml}
    <span class="mt-lb-sep"></span>
    ${preview ? "" : b("replay", "fa-solid fa-clapperboard", "Play the title card again for everyone")}
    ${b("panel", "fa-solid fa-sliders", "Open the panel")}
    ${preview ? `<button type="button" class="mt-lb-btn mt-lb-go" data-lb="send" data-tooltip="Send this stage to everyone"><i class="fa-solid fa-paper-plane"></i> Send</button>` : b("leave", "fa-solid fa-door-closed", "Leave the theater (players go back to the map)")}
    <button type="button" class="mt-lb-btn mt-lb-lock" data-lb="lock" data-tooltip="${drag?.isLocked() ? "Unlock (let it be dragged)" : "Lock in place"}"><i class="fa-solid ${drag?.isLocked() ? "fa-lock" : "fa-lock-open"}"></i></button>
    ${b("fold", "fa-solid fa-chevron-down", "Fold the bar away")}`;
}

function act(op, id = selId) {
  if (!id) return;
  commit((s) => figureOp(s, id, op), { delay: 0 });
}

let lastChip = { id: null, at: 0 };

async function onClick(ev) {
  const chip = ev.target.closest?.("[data-fig]");
  if (chip) {
    // a second click on the same person soon after is a double-click: the spotlight. (The browser's own dblclick never came: the first click redraws the bar, so the second lands
    // on a new element.)
    const id = chip.dataset.fig, now = performance.now();
    const twice = lastChip.id === id && now - lastChip.at < 450;
    lastChip = twice ? { id: null, at: 0 } : { id, at: now };
    selId = id;
    if (twice) return act("focus", id);
    return refreshLiveBar();
  }
  const btn = ev.target.closest?.("[data-lb]");
  if (!btn || btn.disabled) return;
  const op = btn.dataset.lb;
  const api = game.modules.get(MODULE_ID).api;
  if (["focus", "show", "hide", "recede"].includes(op)) return act(op);
  if (op === "portrait") {
    const f = getState().fg.find((a) => a.id === selId);
    const actor = f ? actorOfFigure(f) : null;
    if (!actor) return;
    return openPortraitPicker({ anchor: btn, choices: choicesFor(f, actor), title: f.name || actor.name, onPick: (c) => commit((s) => figureOp(s, f.id, "portrait", c.src), { delay: 0 }) });
  }
  if (op === "next" || op === "prev") {
    btn.disabled = true;
    await stepAct(op === "next" ? 1 : -1, { preview: !!ev.shiftKey });
    return refreshLiveBar();
  }
  if (op === "tl-next" || op === "tl-prev") {
    btn.disabled = true;
    await stepSetList(op === "tl-next" ? 1 : -1);
    return refreshLiveBar();
  }
  if (op === "tl-open") return api.openScenes?.();
  if (op === "scenes") return openSceneList(btn, { up: btn.getBoundingClientRect().top > window.innerHeight / 2 });
  if (op === "new-act") {
    await newAct();
    return refreshLiveBar();
  }
  if (op === "enter") return api.enter?.();
  if (op === "replay") return commitLive((s) => (s.transition.play = { id: randomId(), at: Date.now(), mode: "replay" }), { delay: 0 });
  if (op === "panel") return api.open?.();
  if (op === "leave") return api.exit?.();
  if (op === "send") return api.send?.();
  if (op === "lock") {
    drag?.setLocked(!drag.isLocked());
    return refreshLiveBar();
  }
  if (op === "fold" || op === "unfold") {
    setFolded(op === "fold");
    return refreshLiveBar();
  }
}

async function onChange(ev) {
  const pick = ev.target.closest?.("[data-act-pick]");
  if (pick) {
    if (pick.value === "__new") await newAct();
    else await setNow({ act: pick.value, scene: null });
    return refreshLiveBar();
  }
  const sel = ev.target.closest?.("[data-lb-time]");
  if (!sel) return;
  const key = sel.value;
  commit((s) => {
    if (key === "__cal") {
      s.atmosphere.followCalendar = true;
      followNow(s);
      return;
    }
    if (!TIME_PRESETS[key]) return;
    s.atmosphere.followCalendar = false;
    s.atmosphere.time = key;
    s.atmosphere.light = lightFromPreset(key);
  }, { delay: 0 });
}
