// Chronicle Clock: the rules, with no Foundry in them. The widget is clock.js, the FXMaster bridge is map-weather.js.

/** The clock's own time-step buttons: the first five always shown, the rest under More. `v`: seconds, or an hour-name ("dawn"/"noon"/"dusk"/"midnight"), or "week" / "month". Dusk and dawn lead
 * because they're the hours that matter to a vampire chronicle — when the night's business can start, and when everyone needs to be back in haven. */
export const STEPS_MAIN = [["+10 min", 600], ["+1 hour", 3600], ["To dusk", "dusk"], ["To dawn", "dawn"], ["+1 day", 86400]];
export const STEPS_MORE = [["-1 hour", -3600], ["+4 hours", 14400], ["To noon", "noon"], ["To midnight", "midnight"], ["+1 week", "week"], ["+1 month", "month"], ["-1 day", -86400]];

/** The clock hour each named moment jumps to (fed to the Calendar's own `advanceToHour`). Matches the hour buckets Mind's Theater's calendar bridge already uses for time-of-day. */
export const MOMENT_HOURS = { dawn: 6, noon: 12, dusk: 18, midnight: 0 };

/**
 * The FXMaster preset that shows a weather condition on the map, or null for none. Built from the preset catalog actually bundled in the installed FXMaster (7.5.2) — extracted directly from
 * its code, not guessed — so only conditions with a real matching preset get one. "Windy" has no good match in that catalog and is deliberately left bare rather than reusing a misleading one.
 */
export const FX_PRESET = {
  clear: null,
  partlyCloudy: "partly-cloudy",
  cloudy: "cloudy",
  rain: "rain",
  thunderstorm: "thunderstorm",
  windy: null,
  dustStorm: "heat-wave", // no free dust preset in FXMaster 7.5.2; its amber "heat-wave" haze reads as blowing desert dust
  heat: "heat-wave", // Weather 0.4.0 desert conditions
  flashFlood: "monsoon",
  smoke: null, // no matching preset known in the bundled catalog; left bare rather than guessed
  snow: null,
  // Miami-era keys, kept so an old saved weather still shows something
  tropicalStorm: "monsoon",
  hurricane: "hurricane"
};

export function weatherPreset(conditionKey) {
  return FX_PRESET[conditionKey] ?? null;
}

/**
 * What to do on a scene: `current` is the preset this clock put there before (or null), `conditionKey` the weather now, `indoors` the scene's switch, `on` the world setting.
 * Returns { stop, play }: the preset to stop first (only this clock's own), and the one to play (null for none). Nothing to do: both null.
 */
export function weatherPlan({ conditionKey = "clear", current = null, indoors = false, on = true } = {}) {
  const want = on && !indoors ? weatherPreset(conditionKey) : null;
  if (want === current) return { stop: null, play: null };
  return { stop: current || null, play: want };
}

/** A plain-words label for the hour the clock reads right now — its own small bucket, independent of any other module (this one doesn't require Mind's Theater to be installed), but using the
 * same boundaries so the two read the same way if both are on. */
export function timeOfDayLabel(date) {
  const h = date.getHours() + date.getMinutes() / 60;
  if (h >= 5 && h < 7) return "Dawn";
  if (h >= 7 && h < 11) return "Morning";
  if (h >= 11 && h < 17) return "Noon";
  if (h >= 17 && h < 19) return "Dusk";
  if (h >= 19 && h < 23) return "Night";
  return "Midnight";
}

/** A saved position read back safely: { x, y, locked }, kept on the screen. */
export function placeOf(raw, { w = 1920, h = 1080, bw = 220, bh = 40 } = {}) {
  const x = Number(raw?.x), y = Number(raw?.y);
  const ok = Number.isFinite(x) && Number.isFinite(y);
  return {
    x: ok ? Math.max(0, Math.min(w - bw, x)) : Math.round(w / 2 - bw / 2),
    y: ok ? Math.max(0, Math.min(h - bh, y)) : 12,
    locked: !!raw?.locked
  };
}
