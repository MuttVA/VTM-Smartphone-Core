/**
 * VtM Chronicle Suite — Phone: Weather. The desert itself, with no Foundry in it
 * (so it can be tested in Node): Las Vegas climate by day of the year, sunrise
 * and sunset, an hour-by-hour temperature curve, the moon, the conditions the
 * Mojave actually gets, and a weighted "roll tonight's weather" for the month.
 *
 * Numbers are typical values for the Las Vegas valley, rounded. They are flavor
 * for the table, not a forecast.
 */

// Typical daily high/low (°F) for the middle of each month.
export const CLIMATE_MONTHLY = [
  { high: 58, low: 39 }, { high: 63, low: 43 }, { high: 70, low: 49 },
  { high: 78, low: 56 }, { high: 89, low: 66 }, { high: 99, low: 75 },
  { high: 104, low: 81 }, { high: 102, low: 79 }, { high: 94, low: 71 },
  { high: 81, low: 59 }, { high: 66, low: 46 }, { high: 57, low: 39 }
]

// Typical relative humidity (%) by month: dry all year, driest in June.
const HUMIDITY_MONTHLY = [44, 38, 31, 24, 19, 15, 20, 23, 23, 26, 35, 43]

// Sunrise and sunset over Las Vegas on the 15th of each month, in minutes after
// midnight, Pacific STANDARD time. Daylight saving is added on top.
const SUNRISE_STD = [411, 392, 356, 316, 279, 262, 275, 300, 324, 349, 378, 404]
const SUNSET_STD = [1011, 1042, 1070, 1094, 1118, 1139, 1138, 1110, 1066, 1020, 992, 988]

/**
 * The weather the Mojave gets. `weight` is how likely the condition is in each
 * month (Jan..Dec) when the Storyteller rolls the weather; `nudge` moves the
 * temperature away from the typical curve; `wind` is mph (gust when given).
 * Keys `clear` … `dustStorm` are the same as before 0.4.0, so the Chronicle
 * Clock, Night Desk and Mind's Theater keep working.
 */
export const CONDITIONS = [
  {
    key: 'clear', label: 'Clear', icon: 'fa-solid fa-sun', nightIcon: 'fa-solid fa-moon',
    blurb: 'Dry desert air. The Strip glows for miles.',
    wind: [4], humid: 0, nudge: 0,
    weight: [52, 52, 50, 50, 55, 50, 40, 42, 52, 58, 55, 50]
  },
  {
    key: 'partlyCloudy', label: 'Partly Cloudy', icon: 'fa-solid fa-cloud-sun', nightIcon: 'fa-solid fa-cloud-moon',
    blurb: 'Thin cloud over the valley, lit orange from below.',
    wind: [7], humid: 4, nudge: -1,
    weight: [16, 16, 16, 15, 14, 10, 14, 14, 14, 14, 16, 16]
  },
  {
    key: 'cloudy', label: 'Overcast', icon: 'fa-solid fa-cloud',
    blurb: 'A low grey lid on the city. No stars tonight.',
    wind: [8], humid: 10, nudge: -3,
    weight: [12, 10, 8, 5, 3, 1, 4, 4, 3, 5, 9, 12]
  },
  {
    key: 'windy', label: 'Windy', icon: 'fa-solid fa-wind',
    blurb: 'Hot wind off the desert rattling the palms and the billboards.',
    wind: [24, 42], humid: -3, nudge: -2,
    weight: [5, 7, 12, 13, 10, 5, 3, 3, 4, 5, 5, 5]
  },
  {
    key: 'dustStorm', label: 'Dust Storm', icon: 'fa-solid fa-smog',
    blurb: 'A brown wall of dust rolling over the valley. Headlights barely reach.',
    wind: [35, 58], humid: -4, nudge: 0,
    weight: [0, 1, 3, 3, 2, 1, 3, 3, 1, 1, 1, 0],
    advisory: 'Dust Storm Warning. Visibility under a quarter mile on I-15 and the 215.'
  },
  {
    key: 'heat', label: 'Extreme Heat', icon: 'fa-solid fa-temperature-arrow-up',
    blurb: 'The pavement gives the day back all night. It barely cools.',
    wind: [5], humid: -6, nudge: 6,
    weight: [0, 0, 0, 1, 5, 16, 18, 14, 6, 0, 0, 0],
    advisory: 'Extreme Heat Warning. It stays above 90° well past midnight.'
  },
  {
    key: 'thunderstorm', label: 'Monsoon Storm', icon: 'fa-solid fa-cloud-bolt',
    blurb: 'Dry lightning over the mountains, then a sudden hard downpour.',
    wind: [18, 50], humid: 30, nudge: -9,
    weight: [0, 1, 1, 1, 1, 2, 8, 9, 5, 1, 1, 0],
    advisory: 'Severe Thunderstorm Warning. Damaging gusts and lightning.'
  },
  {
    key: 'rain', label: 'Rain', icon: 'fa-solid fa-cloud-rain',
    blurb: 'Rare rain. Slick neon on the streets and that creosote smell.',
    wind: [10], humid: 35, nudge: -6,
    weight: [7, 7, 5, 3, 1, 0, 2, 2, 2, 3, 5, 7]
  },
  {
    key: 'flashFlood', label: 'Flash Flood', icon: 'fa-solid fa-house-flood-water',
    blurb: 'The washes are running. Underpasses fill in minutes.',
    wind: [15, 35], humid: 40, nudge: -10,
    weight: [0, 0, 0, 0, 0, 0, 2, 2, 1, 0, 0, 0],
    advisory: 'Flash Flood Warning. Stay out of washes and flooded underpasses.'
  },
  {
    key: 'smoke', label: 'Wildfire Smoke', icon: 'fa-solid fa-fire',
    blurb: 'Smoke from fires out west. A rust-colored haze and a red moon.',
    wind: [6], humid: 0, nudge: -2,
    weight: [0, 0, 0, 0, 1, 2, 4, 5, 5, 3, 0, 0],
    advisory: 'Air Quality Alert. Wildfire smoke over the valley.'
  },
  {
    key: 'snow', label: 'Snow', icon: 'fa-solid fa-snowflake',
    blurb: 'Snow on the Strip, which almost never happens. Ice on the mountain roads.',
    wind: [9], humid: 30, nudge: -14,
    weight: [1, 0.5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
    advisory: 'Winter Weather Advisory. Snow in the valley, ice on Red Rock and Mount Charleston roads.'
  }
]

export const CONDITIONS_BY_KEY = new Map(CONDITIONS.map(c => [c.key, c]))

// Conditions from the Miami-era list, read as their nearest desert weather.
export const LEGACY_CONDITIONS = { hurricane: 'thunderstorm', tropicalStorm: 'rain' }

export function conditionFor (key) {
  return CONDITIONS_BY_KEY.get(key) ?? CONDITIONS_BY_KEY.get(LEGACY_CONDITIONS[key]) ?? CONDITIONS[0]
}

// ------------------------------------------------------------ date helpers

const DAY_MS = 86400000

/** Where a date sits between the mid-month table points: [index of the earlier month, 0..1 toward the next]. */
function monthPosition (date) {
  const month = date.getMonth()
  const days = new Date(date.getFullYear(), month + 1, 0).getDate()
  let pos = month + (date.getDate() - 15) / days
  if (pos < 0) pos += 12
  const i = Math.floor(pos) % 12
  return [i, pos - Math.floor(pos)]
}

function lerpTable (table, date) {
  const [i, t] = monthPosition(date)
  return table[i] + (table[(i + 1) % 12] - table[i]) * t
}

/** US daylight saving: second Sunday in March to first Sunday in November. */
export function isDST (date) {
  const y = date.getFullYear()
  const marchFirst = new Date(y, 2, 1).getDay()
  const start = new Date(y, 2, 1 + ((7 - marchFirst) % 7) + 7, 2)
  const novFirst = new Date(y, 10, 1).getDay()
  const end = new Date(y, 10, 1 + ((7 - novFirst) % 7), 2)
  return date >= start && date < end
}

function atMinutes (date, minutes) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0)
  d.setMinutes(Math.round(minutes))
  return d
}

/**
 * 0.6.0: the chronicle's fixed night hours ({ wake: [h, m], dawn: [h, m] }, the phone's Night
 * hours settings). While set, "sunset" is the Kindred wake-up and "sunrise" is dawn, every day.
 */
let fixedHours = null
export function setNightHours (hours) {
  fixedHours = hours?.wake && hours?.dawn ? { wake: hours.wake, dawn: hours.dawn } : null
}

/** Sunrise and sunset over Las Vegas on the calendar day of `date`, as Dates (or the fixed night hours). */
export function sunTimes (date) {
  if (fixedHours) {
    return {
      sunrise: atMinutes(date, fixedHours.dawn[0] * 60 + fixedHours.dawn[1]),
      sunset: atMinutes(date, fixedHours.wake[0] * 60 + fixedHours.wake[1])
    }
  }
  const dst = isDST(new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12)) ? 60 : 0
  return {
    sunrise: atMinutes(date, lerpTable(SUNRISE_STD, date) + dst),
    sunset: atMinutes(date, lerpTable(SUNSET_STD, date) + dst)
  }
}

/**
 * The night `now` belongs to: from the sunset that started it to the sunrise
 * that ends it. In daylight, it is the coming night. `dark` says whether the
 * sun is down right now.
 */
export function nightWindow (now) {
  const today = sunTimes(now)
  if (now < today.sunrise) {
    const yesterday = new Date(now.getTime() - DAY_MS)
    return { dusk: sunTimes(yesterday).sunset, dawn: today.sunrise, dark: true }
  }
  const tomorrow = new Date(now.getTime() + DAY_MS)
  return { dusk: today.sunset, dawn: sunTimes(tomorrow).sunrise, dark: now >= today.sunset }
}

// ------------------------------------------------------------- temperature

/** Typical high/low for the calendar day of `date`, eased between months. */
export function typicalHighLow (date) {
  return {
    high: lerpTable(CLIMATE_MONTHLY.map(m => m.high), date),
    low: lerpTable(CLIMATE_MONTHLY.map(m => m.low), date)
  }
}

const PEAK_HOUR = 15.5

/** The typical temperature at a moment: coolest at sunrise, hottest mid-afternoon. */
export function typicalTemp (date) {
  const { high, low } = typicalHighLow(date)
  const rise = sunTimes(date).sunrise
  const sr = rise.getHours() + rise.getMinutes() / 60
  const h = date.getHours() + date.getMinutes() / 60
  const range = high - low
  if (h >= sr && h <= PEAK_HOUR) {
    return low + range * (1 - Math.cos(Math.PI * (h - sr) / (PEAK_HOUR - sr))) / 2
  }
  const elapsed = (h - PEAK_HOUR + 24) % 24
  const span = sr + 24 - PEAK_HOUR
  return high - range * (1 - Math.cos(Math.PI * elapsed / span)) / 2
}

/** Relative humidity for the month and condition, kept between 4% and 95%. */
export function humidityFor (date, conditionKey) {
  const base = lerpTable(HUMIDITY_MONTHLY, date)
  return Math.round(Math.min(95, Math.max(4, base + (conditionFor(conditionKey).humid ?? 0))))
}

export function windFor (conditionKey) {
  const [speed, gust] = conditionFor(conditionKey).wind ?? [5]
  return gust ? `${speed} mph, gusts ${gust}` : `${speed} mph`
}

/** A warning line for the hero card, or null. Hot nights get one even without the Extreme Heat condition. */
export function advisoryFor (conditionKey, temp) {
  const c = conditionFor(conditionKey)
  if (c.advisory) return c.advisory
  if (temp >= 108) return 'Excessive Heat Warning. Water, shade, and stay off the asphalt.'
  if (temp <= 32) return 'Freeze Warning. Rare desert frost overnight.'
  return null
}

// --------------------------------------------------------------------- moon

const SYNODIC = 29.530588853
const NEW_MOON_REF = Date.UTC(2000, 0, 6, 18, 14)

const MOON_PHASES = [
  [1.84, 'New Moon'], [5.53, 'Waxing Crescent'], [9.22, 'First Quarter'], [12.91, 'Waxing Gibbous'],
  [16.61, 'Full Moon'], [20.30, 'Waning Gibbous'], [23.99, 'Last Quarter'], [27.68, 'Waning Crescent'], [Infinity, 'New Moon']
]

/** The moon on a date: { age (days), fraction (0..1 through the cycle), lit (0..1), name }. */
export function moonPhase (date) {
  const days = (date.getTime() - NEW_MOON_REF) / DAY_MS
  const age = ((days % SYNODIC) + SYNODIC) % SYNODIC
  const fraction = age / SYNODIC
  const lit = (1 - Math.cos(2 * Math.PI * fraction)) / 2
  const name = MOON_PHASES.find(([limit]) => age < limit)[1]
  return { age, fraction, lit, name }
}

/** An SVG path for the lit part of a moon disc of radius r centered at (r, r). Northern sky: waxing is lit on the right. */
export function moonLitPath (fraction, r = 12) {
  const cx = r
  const cy = r
  const rx = Math.abs(Math.cos(2 * Math.PI * fraction)) * r
  const f = (n) => Math.round(n * 100) / 100
  if (fraction < 0.5) {
    const sweepBack = fraction < 0.25 ? 0 : 1
    return `M${f(cx)} ${f(cy - r)} A${f(r)} ${f(r)} 0 0 1 ${f(cx)} ${f(cy + r)} A${f(rx)} ${f(r)} 0 0 ${sweepBack} ${f(cx)} ${f(cy - r)}Z`
  }
  const sweepBack = fraction < 0.75 ? 0 : 1
  return `M${f(cx)} ${f(cy - r)} A${f(r)} ${f(r)} 0 0 0 ${f(cx)} ${f(cy + r)} A${f(rx)} ${f(r)} 0 0 ${sweepBack} ${f(cx)} ${f(cy - r)}Z`
}

// --------------------------------------------------------------------- roll

/** Is this condition something Las Vegas plausibly gets this month (1-12)? */
export function inSeason (conditionKey, month) {
  return (conditionFor(conditionKey).weight?.[month - 1] ?? 0) >= 2
}

/**
 * Pick plausible weather for a moment, weighted by the month: { condition, temp }.
 * `random` is injectable for tests.
 */
export function rollWeather (date, random = Math.random) {
  const month = date.getMonth()
  const pool = CONDITIONS.map(c => [c, c.weight?.[month] ?? 0]).filter(([, w]) => w > 0)
  const total = pool.reduce((sum, [, w]) => sum + w, 0)
  let pick = random() * total
  let chosen = pool[0][0]
  for (const [c, w] of pool) {
    pick -= w
    if (pick <= 0) { chosen = c; break }
  }
  let temp = typicalTemp(date) + chosen.nudge + Math.round((random() - 0.5) * 6)
  if (chosen.key === 'snow') temp = Math.min(temp, 33)
  return { condition: chosen.key, temp: Math.round(temp) }
}

// ------------------------------------------------------------------- hours

/**
 * Hour-by-hour temperatures from `now` until the sun is up (at most `max`
 * slots), shifted by `delta` (how far the Storyteller's weather sits from the
 * typical curve). Sunset and sunrise are slotted in where they fall.
 */
export function hourlyUntilDawn (now, delta = 0, max = 12) {
  const { dawn, dusk } = nightWindow(now)
  const slots = [{ at: now, kind: 'now', temp: Math.round(typicalTemp(now) + delta) }]
  const first = new Date(now)
  first.setMinutes(0, 0, 0)
  first.setHours(first.getHours() + 1)
  for (let t = first; slots.length < max && t <= new Date(dawn.getTime() + 3600000); t = new Date(t.getTime() + 3600000)) {
    slots.push({ at: t, kind: 'hour', temp: Math.round(typicalTemp(t) + delta) })
  }
  for (const [at, kind] of [[dusk, 'sunset'], [dawn, 'sunrise']]) {
    if (at > now && at <= slots[slots.length - 1].at) slots.push({ at, kind, temp: Math.round(typicalTemp(at) + delta) })
  }
  slots.sort((a, b) => a.at - b.at)
  return slots.slice(0, max + 2).map(s => ({ ...s, dark: isDark(s.at) }))
}

export function isDark (date) {
  const { sunrise, sunset } = sunTimes(date)
  return date < sunrise || date >= sunset
}

/** "3h 12m" for a span of milliseconds. */
export function spanLabel (ms) {
  const mins = Math.max(0, Math.round(ms / 60000))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}
