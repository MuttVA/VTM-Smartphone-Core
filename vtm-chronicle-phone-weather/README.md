# VtM Chronicle Suite — Phone: Weather

Adds a **Weather** app to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)), plus the weather on
the lock screen and the home screen widget. The weather is Las Vegas desert
weather, and the app shows what a vampire actually cares about: how long until
sunrise.

## What players see

- **The sky**: location, temperature, condition, the day's High/Low and one
  line of what it feels like out there. The background changes with the
  condition and with night or day (stars on clear nights, a brown wall for a
  dust storm, an orange glow for extreme heat).
- **Warnings** for dangerous weather (Dust Storm, Extreme Heat, Severe
  Thunderstorm, Flash Flood, Air Quality, Winter Weather), and an Excessive
  Heat Warning on any night over 108°.
- **Tonight, hour by hour** from now until sunrise, with sunset and sunrise
  slotted in, and a "Sunrise in 3h 12m" countdown that turns red in the last
  hour.
- **Sunset, Sunrise, Darkness** (hours of night), **Moon** (phase, drawn, and
  how lit), **Wind** and **Humidity**. Sunrise and sunset are real Las Vegas
  times for the chronicle date, daylight saving included.

## The conditions

Clear, Partly Cloudy, Overcast, Windy, Dust Storm, Extreme Heat, Monsoon
Storm, Rain, Flash Flood, Wildfire Smoke and Snow (rare). The Miami-era
Hurricane and Tropical Storm are gone: a world that still has one saved shows
it as Monsoon Storm or Rain until the Storyteller picks again.

## What the Storyteller does

- **Roll tonight's weather**: picks a condition weighted for the month (monsoon
  storms in July and August, wind and dust in spring, rain and the odd snow in
  winter) and a fitting temperature.
- Pick a condition by hand. A gold dot marks the ones in season this month.
- Set the temperature (−5/−1/+1/+5 or type it). **Temperature follows the
  clock** (on by default): from then on it moves along a typical Las Vegas day
  as the chronicle clock runs, staying as far above or below typical as you
  set it. Turn it off to hold the number still. **Reset to typical** puts it
  back on the curve.
- **Ambient sound per condition**: link a condition to one of your Foundry
  Playlists; setting that condition starts it and stops the others.
- **Player locations**: the label on each player's widget and lock screen
  (Henderson, Summerlin, Fremont…). The weather itself is shared.

Shared, world-level state: every player sees the same weather. Only a GM can
change it.

## For other modules

`game.modules.get('vtm-chronicle-phone-weather').api`:
`CONDITIONS`, `getWeatherState()` → `{ temp, condition, follow }`,
`setWeatherState({ temp?, condition?, follow? })` (GM), `getWeatherDisplay(user)`
(icon, temp, condition, high, low, location, plus since 0.4.0 `conditionKey`,
`dark`, `sunrise`, `sunset`, `untilDawn`, `untilDusk`, `moon`, `advisory`),
and since 0.4.0 `getSunTimes(date)` → `{ sunrise, sunset, dusk, dawn, dark }`
and `rollWeather()` (GM). The desert model is `scripts/climate.js` (no Foundry
in it); tests: `TZ=America/Los_Angeles node tests/weather-calendar-test.mjs`.

Requires `vtm-chronicle-phone` (0.9.0+). Recommends
`vtm-chronicle-phone-calendar`, so the weather follows the chronicle's date and
time; without it, the real date is used.

## Installing it

Copy this `vtm-chronicle-phone-weather` folder into your Foundry data
folder's `Data\modules\`, restart Foundry, and enable it under
**Game Settings → Manage Modules**.

## Changelog

- **0.6.0** — Sunset and sunrise are the chronicle's Night hours (the Phone
  module's settings: Kindred wake-up 7 PM, dawn 6 AM), so Weather, the
  Calendar and the Clock agree. Without the phone's setting it falls back to
  real Las Vegas sun times. Not yet tried in Foundry.
- **0.5.0** — Sideways phone: turned wide, today's weather stays on the left
  and the forecast tiles fill the rest. Upright is unchanged.
- **0.4.0** — Las Vegas desert weather. Miami's Hurricane and Tropical Storm
  replaced by Extreme Heat, Monsoon Storm, Flash Flood, Wildfire Smoke and
  Snow (old saves read as their nearest desert weather). Temperature follows a
  typical Las Vegas day along the chronicle clock; real Las Vegas sunrise and
  sunset; hour by hour until sunrise; Darkness, Moon, Wind, Humidity tiles;
  weather warnings; Roll tonight's weather; in-season marks. New Chronicle UI
  look with a sky per condition (`styles/weather.css`, injected so a world
  relaunch is enough). Fixed: a weather change no longer redraws the Weather
  app over whatever other app is open. Not yet tried in Foundry.
- **0.3.2** — Las Vegas climate table and default location, Dust Storm.
