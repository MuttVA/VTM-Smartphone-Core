# VtM Chronicle Suite — Phone: Weather

Adds a **Weather** app to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)), plus a weather
widget on the lock screen matching the real iPhone layout — icon, current
temperature, condition, and the day's High/Low.

## How it works

- Shared, world-level state: every player sees the exact same weather,
  because it's a fact about the world, not something personal.
- **Only the GM** can change it — Foundry only allows a GM to write
  world-level settings, so this is enforced automatically. Players get a
  read-only view.
- The GM sets **one number** (the current temperature) and picks a
  **condition** (Clear, Partly Cloudy, Cloudy, Rain, Thunderstorm, Windy,
  Tropical Storm, Hurricane) from a grid of buttons — quick +/- buttons or
  an exact input for the temperature.
- **High and Low are calculated automatically**, not typed in by hand —
  from typical Miami climate data for whatever month the chronicle is
  currently in (via `vtm-chronicle-phone-calendar`, if installed; falls
  back to the real-world month otherwise). This is flavor, not a real
  forecast — it just keeps the numbers plausible for a Miami-set chronicle
  without the GM having to do the math.
- The lock screen's weather icon swaps to a moon for **Clear** and
  **Partly Cloudy** at night (based on the chronicle's current hour).

## Ambient sound per condition

You can link each weather condition to one of your own **Foundry
Playlists** — when the GM sets that condition, the linked playlist starts
playing (and any other weather playlist stops). This module doesn't ship
its own weather sound files — appropriately licensed rain/thunder/wind/
hurricane loops aren't something to bundle blind, and you likely already
have music/ambience modules with sound you like the feel of. Set up your
playlists however you normally would (a local sound module, your own
files, whatever's in your world already), then link them to conditions
under **Ambient sound per condition** in the Weather app.

Requires `vtm-chronicle-phone` (version 0.9.0+), which requires
`vtm-chronicle-core`. Recommends `vtm-chronicle-phone-calendar` for
seasonal accuracy, but works without it.

## Installing it

Copy this `vtm-chronicle-phone-weather` folder into your Foundry data
folder's `Data\modules\`, restart Foundry, and enable it under
**Game Settings → Manage Modules**.
