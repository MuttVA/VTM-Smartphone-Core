// Chronicle Clock: a small floating clock on the Foundry screen, outside the Phone. It shows the chronicle Calendar's time and date and the Weather app's weather; the GM moves time and
// sets the weather from it. Players see the same clock, view-only. Nothing is kept twice: the time/date are the Calendar's, the weather is the Weather app's.

import { STEPS_MAIN, STEPS_MORE, MOMENT_HOURS, weatherPreset, timeOfDayLabel, placeOf } from "./clock-core.js";
import { hasMapWeather, isIndoors, setIndoors } from "./map-weather.js";

export const MODULE_ID = "vtm-chronicle-clock";
const ID = "vtm-chronicle-clock";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const cal = () => {
  const m = game.modules.get("vtm-chronicle-phone-calendar");
  return m?.active ? m.api ?? null : null;
};
const weatherApi = () => {
  const m = game.modules.get("vtm-chronicle-phone-weather");
  return m?.active ? m.api ?? null : null;
};

let open = false; // the clock opened out (per screen)
let more = false; // the GM's More steps

const shown = () => {
  try {
    return game.user.isGM || game.settings.get(MODULE_ID, "showPlayers") !== false;
  } catch {
    return true;
  }
};

/** Draw the clock (or take it away). Called on every change of time, weather and settings. */
export function refreshClock() {
  let el = document.getElementById(ID);
  if (!shown()) {
    el?.remove();
    return;
  }
  if (!el) el = create();
  draw(el);
}

function create() {
  const el = document.createElement("div");
  el.id = ID;
  el.className = "vtm-clock";
  document.body.appendChild(el);
  const pos = placeOf(game.settings.get(MODULE_ID, "position"), { w: window.innerWidth, h: window.innerHeight });
  el.style.left = `${pos.x}px`;
  el.style.top = `${pos.y}px`;
  el.classList.toggle("vtc-locked", pos.locked);
  wireDrag(el);
  el.addEventListener("click", onClick);
  el.addEventListener("change", onChange);
  return el;
}

function draw(el) {
  const capi = cal();
  const wapi = weatherApi();
  const gm = game.user.isGM;
  el.classList.toggle("vtc-open", open);
  el.classList.toggle("vtc-gm", gm);
  const lock = `<button type="button" class="vtc-ic vtc-lock" data-vtc="lock" data-tooltip="${el.classList.contains("vtc-locked") ? "Unlock (let it be moved)" : "Lock in place"}" aria-label="Lock"><i class="fa-solid ${el.classList.contains("vtc-locked") ? "fa-lock" : "fa-lock-open"}"></i></button>`;
  if (!capi) {
    el.innerHTML = `<div class="vtc-pill" data-drag><i class="fa-solid fa-clock vtc-wicon"></i><span class="vtc-note">${esc(game.i18n.localize(`${MODULE_ID}.warnings.NeedsCalendar`))}</span>${lock}</div>`;
    return;
  }
  const now = capi.getCurrentDate();
  const w = wapi?.getWeatherDisplay?.() ?? null;
  const pill = `<div class="vtc-pill" data-drag data-tooltip="${open ? "" : esc(`${capi.formatDateFull(now)}${w ? ` · ${w.condition}, ${w.temp}°` : ""}`)}">
      <i class="${esc(w?.icon ?? "fa-solid fa-clock")} vtc-wicon" aria-label="${esc(w?.condition ?? "")}"></i>
      <span class="vtc-time">${esc(capi.formatTime(now))}</span>
      <span class="vtc-short">${esc(capi.formatDateShort(now))}</span>
      ${w ? `<span class="vtc-temp">${esc(String(w.temp))}°</span>` : ""}
      ${lock}
    </div>`;
  if (!open) {
    el.innerHTML = pill;
    return;
  }
  const steps = (list) => list.map(([label, v]) => `<button type="button" class="vtc-step" data-step="${esc(String(v))}">${esc(label)}</button>`).join("");
  const weatherCtl = w && wapi
    ? `<div class="vtc-wgrid">${wapi.CONDITIONS.map((c) => `<button type="button" class="vtc-wopt ${c.key === wapi.getWeatherState().condition ? "on" : ""}" data-vtc-weather="${esc(c.key)}" data-tooltip="${esc(c.label)}" aria-label="${esc(c.label)}"><i class="${esc(c.icon)}"></i></button>`).join("")}</div>
       <div class="vtc-temp-row"><button type="button" class="vtc-step" data-vtc-temp="-1">−1°</button><span class="vtc-temp-now">${esc(String(w.temp))}°F · High ${esc(String(w.high))}° / Low ${esc(String(w.low))}°</span><button type="button" class="vtc-step" data-vtc-temp="1">+1°</button></div>`
    : `<div class="vtc-note">${wapi ? "" : esc(game.i18n.localize(`${MODULE_ID}.warnings.NeedsWeather`))}</div>`;
  el.innerHTML = `${pill}
    <div class="vtc-panel">
      <div class="vtc-long">${esc(capi.formatDateFull(now))}</div>
      <div class="vtc-meta">${esc(timeOfDayLabel(now))}${capi.isRunning() ? "" : " · paused"}</div>
      <div class="vtc-weather"><i class="${esc(w?.icon ?? "fa-solid fa-cloud-question")}"></i> ${esc(w?.condition ?? "Weather unknown")}</div>
      ${gm ? weatherCtl : ""}
      ${gm ? indoorsCtl(wapi?.getWeatherState?.()?.condition) : ""}
      ${gm ? `<div class="vtc-steps">
          <button type="button" class="vtc-step vtc-run" data-vtc="run">${capi.isRunning() ? '<i class="fa-solid fa-pause"></i> Pause' : '<i class="fa-solid fa-play"></i> Resume'}</button>
          ${steps(STEPS_MAIN)}<button type="button" class="vtc-step vtc-more ${more ? "on" : ""}" data-vtc="more"><i class="fa-solid fa-ellipsis"></i> More</button>
        </div>
        ${more ? `<div class="vtc-steps">${steps(STEPS_MORE)}</div>
        <div class="vtc-steps"><button type="button" class="vtc-step" data-vtc="setdate"><i class="fa-solid fa-pen"></i> Set the date</button><button type="button" class="vtc-step" data-vtc="phone"><i class="fa-solid fa-mobile-screen"></i> Open the Phone</button></div>` : ""}` : ""}
    </div>`;
}

/** The active scene's Indoors switch (no weather on its map), and what the map shows now. Only with FXMaster on and the map weather setting on. `conditionKey`: the raw weather key, not its label. */
function indoorsCtl(conditionKey) {
  const scene = game.scenes?.active;
  let on = true;
  try { on = game.settings.get(MODULE_ID, "mapWeather") !== false; } catch { /* default on */ }
  if (!hasMapWeather() || !on || !scene) return "";
  const inside = isIndoors(scene);
  const fx = weatherPreset(conditionKey);
  const says = inside ? "no weather on the map" : fx ? `the map shows ${fx.replace(/-/g, " ")}` : "no weather on the map (clear)";
  return `<label class="vtc-indoors" data-tooltip="${esc(`The active scene: ${scene.name}`)}"><input type="checkbox" data-vtc-indoors ${inside ? "checked" : ""}> Indoors <span class="vtc-muted">${esc(scene.name)}: ${esc(says)}</span></label>`;
}

/* ---------------------------------------------------------------- what the buttons do */

async function onClick(ev) {
  if (el()?.dataset.dragged === "1") return void (el().dataset.dragged = "");
  const t = ev.target.closest?.("[data-vtc], [data-step], [data-vtc-weather], [data-vtc-temp], .vtc-pill");
  if (!t) return;
  const capi = cal();
  try {
    if (t.dataset.vtc === "lock") {
      ev.stopPropagation();
      const e = el();
      e.classList.toggle("vtc-locked");
      await savePos({ locked: e.classList.contains("vtc-locked") });
      return refreshClock();
    }
    if (t.dataset.vtcWeather !== undefined) {
      if (!game.user.isGM) return;
      const wapi = weatherApi();
      await wapi?.setWeatherState?.({ condition: t.dataset.vtcWeather });
      return refreshClock();
    }
    if (t.dataset.vtcTemp !== undefined) {
      if (!game.user.isGM) return;
      const wapi = weatherApi();
      const state = wapi?.getWeatherState?.();
      if (!state) return;
      await wapi.setWeatherState({ temp: state.temp + Number(t.dataset.vtcTemp) });
      return refreshClock();
    }
    if (t.dataset.step !== undefined) {
      if (!game.user.isGM || !capi) return;
      const raw = t.dataset.step;
      const v = MOMENT_HOURS[raw] !== undefined ? raw : (Number.isFinite(Number(raw)) ? Number(raw) : raw);
      // 0.2.3: dusk/dawn follow the chronicle's Night hours (Calendar 0.6 + Phone 0.36: 7 PM wake-up, 6 AM dawn).
      if ((v === "dusk" || v === "dawn") && capi.advanceToSun) await capi.advanceToSun(v);
      else if (MOMENT_HOURS[v] !== undefined) await capi.advanceToHour(MOMENT_HOURS[v]);
      else if (v === "week") await capi.advanceTime("week", 1);
      else if (v === "month") await capi.advanceTime("month", 1);
      else if (typeof v === "number") await capi.advanceSeconds(v);
      return;
    }
    if (t.dataset.vtc === "run") {
      if (!game.user.isGM || !capi) return;
      await capi.toggleRunning();
      return refreshClock();
    }
    if (t.dataset.vtc === "more") {
      more = !more;
      return refreshClock();
    }
    if (t.dataset.vtc === "setdate") return void (await setDateDialog());
    if (t.dataset.vtc === "phone") return game.modules.get("vtm-chronicle-phone")?.api?.open?.();
    if (t.classList.contains("vtc-pill")) {
      open = !open;
      return refreshClock();
    }
  } catch (err) {
    console.error(`${MODULE_ID} |`, err);
    ui.notifications.error(err.message);
  }
}

async function onChange(ev) {
  const box = ev.target.closest?.("[data-vtc-indoors]");
  if (box && game.user.isGM) {
    await setIndoors(game.scenes?.active, box.checked);
    return refreshClock();
  }
}

async function setDateDialog() {
  const capi = cal();
  if (!capi) return;
  const d = capi.getCurrentDate();
  const v = await foundry.applications.api.DialogV2.wait({
    window: { title: "Set the date" }, position: { width: 420 },
    content: `<p>Say what the date and time are right now. The clock doesn't move on its own; the chronicle is corrected to match.</p>
      <div class="form-group"><label>Year</label><input type="number" name="year" value="${d.getFullYear()}"></div>
      <div class="form-group"><label>Month</label><input type="number" name="month" min="1" max="12" value="${d.getMonth() + 1}"></div>
      <div class="form-group"><label>Day</label><input type="number" name="day" min="1" max="31" value="${d.getDate()}"></div>
      <div class="form-group"><label>Hour</label><input type="number" name="hour" min="0" max="23" value="${d.getHours()}"></div>
      <div class="form-group"><label>Minute</label><input type="number" name="minute" min="0" max="59" value="${d.getMinutes()}"></div>`,
    buttons: [{ action: "ok", label: "Set", default: true, callback: (e, button) => new foundry.applications.ux.FormDataExtended(button.form).object }, { action: "cancel", label: "Cancel" }],
    rejectClose: false
  });
  if (!v || typeof v !== "object") return;
  await capi.setExactDate({ year: Number(v.year), month: Number(v.month), day: Number(v.day), hour: Number(v.hour), minute: Number(v.minute) });
}

/* ---------------------------------------------------------------- moving it */

const el = () => document.getElementById(ID);
const savePos = (patch) => {
  const cur = game.settings.get(MODULE_ID, "position") ?? {};
  return game.settings.set(MODULE_ID, "position", { ...cur, ...patch });
};

function wireDrag(root) {
  root.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0 || !ev.target.closest("[data-drag]") || ev.target.closest("button, select") || root.classList.contains("vtc-locked")) return;
    const r = root.getBoundingClientRect();
    const ox = ev.clientX - r.left, oy = ev.clientY - r.top;
    const sx = ev.clientX, sy = ev.clientY;
    let moved = false;
    const move = (e) => {
      if (!moved && Math.hypot(e.clientX - sx, e.clientY - sy) < 4) return;
      moved = true;
      const x = Math.max(0, Math.min(window.innerWidth - root.offsetWidth, e.clientX - ox));
      const y = Math.max(0, Math.min(window.innerHeight - root.offsetHeight, e.clientY - oy));
      root.style.left = `${x}px`;
      root.style.top = `${y}px`;
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (moved) {
        root.dataset.dragged = "1"; // the click that ends a drag does not open the clock
        savePos({ x: parseFloat(root.style.left), y: parseFloat(root.style.top) });
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  });
}
