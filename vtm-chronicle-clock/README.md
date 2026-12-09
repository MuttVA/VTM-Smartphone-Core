# VtM Chronicle Suite — Clock

A small, movable clock on the Foundry screen: the chronicle's time, date
and weather at a glance, without opening the Phone. Independent of
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md) — it's its own
standalone module, the way Ashenfell's `slate-clock` sits alongside Mind's
Theater rather than inside it.

## How it works

- Closed, it's a draggable pill: current time, short date, and the
  current weather icon + temperature.
- Click it open for the full date, time-step buttons, a weather
  condition grid, an Indoors toggle, "Set the date", and a shortcut to
  open the Chronicle Phone.
- **GM-only controls, player read-only view** — players see the same pill
  but none of the buttons to change anything.
- Time steps are worded for a vampire chronicle, not borrowed D&D
  phrasing: **To dusk** / **To dawn** lead the main row (since that's
  when a Kindred wakes or must be in haven), plus +10 min / +1 hour /
  +1 day, with -1 hour / +4 hours / To noon / To midnight / +1 week /
  +1 month / -1 day under "More".
- Reads and drives
  [vtm-chronicle-phone-calendar](../vtm-chronicle-phone-calendar/README.md)'s
  clock and [vtm-chronicle-phone-weather](../vtm-chronicle-phone-weather/README.md)'s
  weather through their own `api` objects, rather than keeping separate
  state — the weather grid always matches the Weather app's own list.

## Map weather (optional)

If [FXMaster](https://foundryvtt.com/packages/fxmaster) is installed and
active, the clock can paint the current weather condition onto the active
scene automatically (rain, thunderstorm, dust storm, etc. map to FXMaster's
own weather presets). Toggle **Indoors** on a scene to suppress it there
regardless of the chronicle's weather.

Requires nothing (degrades gracefully with a warning if the Calendar
and/or Weather modules aren't active). Recommends `vtm-chronicle-phone-calendar`,
`vtm-chronicle-phone-weather`, and `fxmaster`.

## Installing it

Copy this `vtm-chronicle-clock` folder into your Foundry data folder's
`Data\modules\`, restart Foundry, and enable it under **Game Settings →
Manage Modules**.

## Changelog

- **0.2.3** — To dusk / To dawn follow the chronicle's Night hours (Kindred wake-up 7 PM, dawn 6 AM, the Phone's settings) through the Calendar's `advanceToSun`. Not yet tried in Foundry.
- **0.2.2** — Map weather for Weather 0.4.0's desert conditions: Extreme Heat plays FXMaster's heat-wave haze, Flash Flood its monsoon rain; Wildfire Smoke and Snow show nothing on the map (no matching preset known). Old Miami keys still map. Not yet tried in Foundry.
