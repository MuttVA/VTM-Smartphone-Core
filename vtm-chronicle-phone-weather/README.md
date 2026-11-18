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
  from typical Las Vegas climate data for whatever month the chronicle is
  currently in (via `vtm-chronicle-phone-calendar`, if installed; falls
  back to the real-world month otherwise). This is flavor, not a real
  forecast — it just keeps the numbers plausible for a Las Vegas-set chronicle
  without the GM having to do the math.
- The lock screen's weather icon swaps to a moon for **Clear** and
  **Partly Cloudy** at night (based on the chronicle's current hour).

## Home screen widget

Once installed, the home screen shows a weather widget (about the size of
four icons) above the app grid — icon, location, temperature, and
condition. Tapping it opens the full Weather app.

## Per-player location label

Under **Player Locations** in the Weather app, the GM can type a location
name for each player individually — shown on that player's widget and
lock screen only (e.g. one player's phone could say "Norwood" while
another says "South Beach"). This is just the label; the actual weather
data (temperature, condition, High/Low) stays the same for everyone, since
it's one shared chronicle. Defaults to "Las Vegas" until set.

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
