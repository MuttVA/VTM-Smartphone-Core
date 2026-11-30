// Mind's Theater and the VtM Chronicle Suite's own Phone Calendar: the stage's time of day can follow the Calendar's clock, and the title card can show the in-world date. Written for
// this chronicle's own calendar module, not Slate Calendar's richer API — vtm-chronicle-phone-calendar exposes only a plain JS Date (game.modules.get(...).api.getCurrentDate()), with
// no named time-of-day, no season and no sunrise/sunset model, so the hour boundaries below are fixed rather than read from a real daylight calculation. Without that module none of
// this shows. The wiring is in run-control.js/overlay.js/panel.js.

/** The VtM Chronicle Suite's Phone Calendar api, when that module is on. */
export function vtmCalendarApi() {
  const m = game.modules.get("vtm-chronicle-phone-calendar");
  return m?.active ? m.api ?? null : null;
}

/** The stage's time of day (a TIME_PRESETS key) for a moment of the chronicle's calendar. The golden/dusk boundary is a fixed 17:00–19:00 (no real daylight model exists here). */
export function presetForDate(date) {
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 5 && h < 7) return "dawn";
  if (h >= 7 && h < 11) return "morning";
  if (h >= 11 && h < 17) return "noon";
  if (h >= 17 && h < 19) return "golden";
  if (h >= 19 && h < 23) return "night";
  return "midnight"; // 23:00-05:00
}

/** The VtM Chronicle Suite's Phone Weather api, when that module is on. */
export function vtmWeatherApi() {
  const m = game.modules.get("vtm-chronicle-phone-weather");
  return m?.active ? m.api ?? null : null;
}

/**
 * The caption's live line (0.25.0): the chronicle's time, date and weather, "3:12 AM · Sat Nov 29 · Rain, 61°". Read on each screen from the Calendar and Weather modules (both
 * keep world-wide state), so every player sees the same. "" without the Calendar.
 */
export function clockLine(cal = vtmCalendarApi(), weather = vtmWeatherApi()) {
  try {
    const d = cal?.getCurrentDate?.();
    if (!d) return "";
    const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const date = cal.formatDateShort ? cal.formatDateShort(d) : d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
    const parts = [time, date];
    const w = weather?.getWeatherDisplay?.();
    if (w?.condition) parts.push(`${w.condition}${w.temp != null ? `, ${w.temp}°` : ""}`);
    return parts.join(" · ");
  } catch {
    return "";
  }
}

/** The line of date under the title card ("" when the Calendar is not there). */
export function dateLine(cal) {
  try {
    const d = cal?.getCurrentDate?.();
    if (!d) return "";
    return d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  } catch {
    return "";
  }
}
