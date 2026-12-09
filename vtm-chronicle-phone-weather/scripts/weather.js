/**
 * VtM Chronicle Suite — Phone: Weather
 *
 * Las Vegas desert weather as shared world state: the Storyteller picks a
 * condition (clear, wind, dust storm, extreme heat, monsoon storm, flash
 * flood, wildfire smoke, rare snow…) and a temperature; every player sees the
 * same weather on the phone, its lock screen and widget, the Chronicle Clock,
 * Night Desk and Mind's Theater.
 *
 * Since 0.4.0 the temperature follows the chronicle clock along a typical
 * Las Vegas day (coolest at sunrise, hottest mid-afternoon), offset by
 * whatever the Storyteller set, and the app shows what a vampire cares about:
 * hour by hour until sunrise, sunset and sunrise times, hours of darkness, and
 * the moon. The desert model is in climate.js.
 *
 * Optionally, each condition can be linked to a Foundry Playlist; when the
 * GM sets that condition, the linked playlist starts (and any other weather
 * playlist stops).
 */

import {
  CONDITIONS, conditionFor, typicalTemp, typicalHighLow, sunTimes, nightWindow, isDark,
  hourlyUntilDawn, moonPhase, moonLitPath, humidityFor, windFor, advisoryFor, inSeason,
  rollWeather, spanLabel, setNightHours
} from './climate.js'

const MODULE_ID = 'vtm-chronicle-phone-weather'
const CALENDAR_ID = 'vtm-chronicle-phone-calendar'
const DEFAULT_LOCATION = 'Las Vegas'

let openContentEl = null
let openContext = null
let tickTimer = null

// ------------------------------------------------------------- date/season

function getChronicleDate () {
  const calendarApi = game.modules.get(CALENDAR_ID)?.api
  try {
    return calendarApi?.getCurrentDate ? calendarApi.getCurrentDate() : new Date()
  } catch {
    return new Date()
  }
}

function isNight () {
  return isDark(getChronicleDate())
}

function formatClock (date) {
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function formatHour (date) {
  return date.toLocaleTimeString([], { hour: 'numeric' }).replace(/\s/g, '')
}

// --------------------------------------------------------------- state

/** What is stored: { temp, condition, at (chronicle ms when temp was set), follow }. */
function readStored () {
  try {
    return game.settings.get(MODULE_ID, 'weatherState') ?? null
  } catch {
    return null
  }
}

/** The temperature right now: the stored one, carried along the typical curve when it follows the clock. */
function effectiveTemp (stored, now = getChronicleDate()) {
  if (!stored) return Math.round(typicalTemp(now))
  const temp = Number(stored.temp) || 0
  if (stored.follow === false || typeof stored.at !== 'number') return Math.round(temp)
  return Math.round(temp + typicalTemp(now) - typicalTemp(new Date(stored.at)))
}

/** Shape other modules read: { temp, condition, follow }. Old Miami conditions read as their desert neighbour. */
function getWeatherState () {
  const stored = readStored()
  const now = getChronicleDate()
  return {
    temp: effectiveTemp(stored, now),
    condition: conditionFor(stored?.condition ?? 'clear').key,
    follow: stored?.follow !== false
  }
}

/**
 * GM only. `partial` may hold `temp` (the temperature now), `condition`, and
 * `follow` (carry the temperature along the day). Unchanged fields are kept.
 */
async function setWeatherState (partial = {}) {
  if (!game.user.isGM) return
  const now = getChronicleDate()
  const stored = readStored()
  const next = {
    temp: effectiveTemp(stored, now),
    condition: conditionFor(stored?.condition ?? 'clear').key,
    at: now.getTime(),
    follow: stored?.follow !== false
  }
  if (partial.temp !== undefined && Number.isFinite(Number(partial.temp))) next.temp = Math.round(Number(partial.temp))
  if (partial.condition) next.condition = conditionFor(partial.condition).key
  if (partial.follow !== undefined) next.follow = !!partial.follow
  await game.settings.set(MODULE_ID, 'weatherState', next)
}

function getSoundConfig () {
  return game.settings.get(MODULE_ID, 'soundConfig') ?? {}
}

async function setSoundConfig (conditionKey, playlistId) {
  if (!game.user.isGM) return
  const config = { ...getSoundConfig() }
  if (playlistId) config[conditionKey] = playlistId
  else delete config[conditionKey]
  await game.settings.set(MODULE_ID, 'soundConfig', config)
}

/** Starts the playlist linked to `condition` (if any) and stops every other configured weather playlist. */
async function applyWeatherAmbience (condition) {
  if (!game.user.isGM) return
  const config = getSoundConfig()

  for (const [key, playlistId] of Object.entries(config)) {
    if (key === condition) continue
    const playlist = game.playlists?.get(playlistId)
    if (playlist?.playing) await playlist.stopAll()
  }

  const activeId = config[condition]
  if (!activeId) return
  const playlist = game.playlists?.get(activeId)
  if (playlist && !playlist.playing) await playlist.playAll()
}

/** Everything a screen needs to show the weather now. Same fields as before 0.4.0, plus the night. */
function getWeatherDisplay (user = game.user) {
  const now = getChronicleDate()
  const state = getWeatherState()
  const condition = conditionFor(state.condition)
  const delta = state.temp - typicalTemp(now)
  const typical = typicalHighLow(now)
  const night = nightWindow(now)
  const dark = isDark(now)
  const moon = moonPhase(now)
  return {
    icon: (dark && condition.nightIcon) ? condition.nightIcon : condition.icon,
    temp: state.temp,
    condition: condition.label,
    conditionKey: condition.key,
    high: Math.round(typical.high + delta),
    low: Math.round(typical.low + delta),
    location: getUserLocation(user),
    dark,
    // the night now or the coming one: its sunset and the sunrise that ends it
    sunrise: formatClock(night.dawn),
    sunset: formatClock(night.dusk),
    untilDawn: night.dark ? spanLabel(night.dawn - now) : null,
    untilDusk: night.dark ? null : spanLabel(night.dusk - now),
    moon: moon.name,
    advisory: advisoryFor(condition.key, state.temp)
  }
}

/** Sunrise/sunset and the night window for any date (Calendar's Tonight agenda uses this). */
function getSunTimes (date = getChronicleDate()) {
  const { sunrise, sunset } = sunTimes(date)
  const { dusk, dawn, dark } = nightWindow(date)
  return { sunrise, sunset, dusk, dawn, dark }
}

// ------------------------------------------------------------- location

/**
 * Each player's "location" label is personal, but only the GM can set it
 * (the GM places players in the world, not the other way around).
 */
function getUserLocation (user) {
  return user?.getFlag?.(MODULE_ID, 'location') || DEFAULT_LOCATION
}

async function setUserLocation (userId, location) {
  if (!game.user.isGM) return
  const user = game.users.get(userId)
  if (!user) return
  await user.setFlag(MODULE_ID, 'location', location || DEFAULT_LOCATION)
}

// ------------------------------------------------------------- rendering

function injectStylesheet () {
  // Foundry only reads a module's `styles` at server start; make sure ours is on the page anyway.
  const href = `modules/${MODULE_ID}/styles/weather.css`
  if (document.querySelector(`link[href$="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

/** Is the Weather app still what's on that screen? (The phone reuses one screen element for every app.) */
function weatherShowing () {
  return !!openContentEl?.isConnected && !!openContentEl.querySelector(':scope > .vwx')
}

function refreshOpenWeatherApp () {
  if (weatherShowing()) renderWeatherApp(openContentEl, openContext)
}

function buildView (context) {
  const now = getChronicleDate()
  const viewer = context?.user ?? game.user
  const display = getWeatherDisplay(viewer)
  const state = getWeatherState()
  const condition = conditionFor(state.condition)
  const delta = state.temp - typicalTemp(now)
  const night = nightWindow(now)
  const moon = moonPhase(now)
  const month = now.getMonth() + 1
  const isGM = game.user.isGM && !context?.isNpcPhone

  const hours = hourlyUntilDawn(now, delta, 11).map(s => ({
    label: s.kind === 'now' ? 'Now' : s.kind === 'sunrise' ? formatClock(s.at) : s.kind === 'sunset' ? formatClock(s.at) : formatHour(s.at),
    temp: s.temp,
    kind: s.kind,
    isSun: s.kind === 'sunrise' || s.kind === 'sunset',
    sunLabel: s.kind === 'sunrise' ? 'Sunrise' : 'Sunset',
    icon: s.kind === 'sunrise' ? 'fa-solid fa-sun' : s.kind === 'sunset' ? 'fa-solid fa-moon' : ((s.dark && condition.nightIcon) ? condition.nightIcon : condition.icon),
    dark: s.dark
  }))

  const darkness = spanLabel(night.dawn - night.dusk)
  const countdown = night.dark
    ? { label: 'Sunrise in', value: spanLabel(night.dawn - now), urgent: (night.dawn - now) <= 3600000 }
    : { label: 'Sunset in', value: spanLabel(night.dusk - now), urgent: false }

  const soundConfig = isGM ? getSoundConfig() : {}
  const playlists = isGM ? (game.playlists?.contents ?? []).slice().sort((a, b) => a.name.localeCompare(b.name)) : []

  return {
    isGM,
    ...display,
    blurb: condition.blurb,
    sceneClass: `vwx--${condition.key} ${display.dark ? 'vwx--night' : 'vwx--day'}`,
    hours,
    countdown,
    nightStart: formatClock(night.dusk),
    nightEnd: formatClock(night.dawn),
    darkness,
    moonPath: moonLitPath(moon.fraction, 12),
    moonLit: Math.round(moon.lit * 100),
    wind: windFor(condition.key),
    humidity: humidityFor(now, condition.key),
    follow: state.follow,
    typical: Math.round(typicalTemp(now)),
    conditions: CONDITIONS.map(c => ({
      key: c.key,
      label: c.label,
      icon: c.icon,
      isActive: c.key === condition.key,
      inSeason: inSeason(c.key, month)
    })),
    soundRows: CONDITIONS.map(c => ({
      key: c.key,
      label: c.label,
      playlists: playlists.map(p => ({ id: p.id, name: p.name, isSelected: soundConfig[c.key] === p.id }))
    })),
    players: isGM ? game.users.filter(u => !u.isGM).map(u => ({ id: u.id, name: u.name, location: getUserLocation(u) })) : []
  }
}

async function renderWeatherApp (contentEl, context = null) {
  injectStylesheet()
  openContentEl = contentEl
  openContext = context
  const html = await foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/weather-app.hbs`, buildView(context))
  contentEl.innerHTML = html
  wireWeatherListeners(contentEl, context)
  startTicking()
}

/** While the app is open, redraw once a minute so the hours, countdown and temperature move with the clock. */
function startTicking () {
  if (tickTimer) return
  tickTimer = setInterval(() => {
    if (!weatherShowing()) { clearInterval(tickTimer); tickTimer = null; return }
    if (openContentEl.contains(document.activeElement) && document.activeElement?.matches?.('input, select')) return
    refreshOpenWeatherApp()
  }, 60000)
}

function wireWeatherListeners (contentEl, context) {
  if (!game.user.isGM || context?.isNpcPhone) return
  const rerender = () => renderWeatherApp(contentEl, context)

  contentEl.querySelectorAll('[data-temp-adjust]').forEach(button => {
    button.addEventListener('click', async () => {
      await setWeatherState({ temp: getWeatherState().temp + Number(button.dataset.tempAdjust) })
      await rerender()
    })
  })

  const tempForm = contentEl.querySelector('.vwx-temp-form')
  tempForm?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const value = Number(new FormData(tempForm).get('temp'))
    if (Number.isNaN(value)) return
    await setWeatherState({ temp: value })
    await rerender()
  })

  contentEl.querySelector('[data-action="typical"]')?.addEventListener('click', async () => {
    await setWeatherState({ temp: Math.round(typicalTemp(getChronicleDate())) + (conditionFor(getWeatherState().condition).nudge ?? 0) })
    await rerender()
  })

  contentEl.querySelector('[data-action="follow"]')?.addEventListener('change', async (event) => {
    await setWeatherState({ follow: event.currentTarget.checked })
    await rerender()
  })

  contentEl.querySelector('[data-action="roll"]')?.addEventListener('click', async () => {
    const rolled = rollWeather(getChronicleDate())
    await setWeatherState(rolled)
    await applyWeatherAmbience(rolled.condition)
    await rerender()
  })

  contentEl.querySelectorAll('[data-condition]').forEach(button => {
    button.addEventListener('click', async () => {
      const condition = button.dataset.condition
      await setWeatherState({ condition })
      await applyWeatherAmbience(condition)
      await rerender()
    })
  })

  contentEl.querySelectorAll('[data-sound-condition]').forEach(select => {
    select.addEventListener('change', async () => {
      const conditionKey = select.dataset.soundCondition
      await setSoundConfig(conditionKey, select.value)
      if (conditionKey === getWeatherState().condition) await applyWeatherAmbience(conditionKey)
    })
  })

  contentEl.querySelectorAll('.vwx-location-row').forEach(form => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault()
      const location = (new FormData(form).get('location') ?? '').toString().trim()
      await setUserLocation(form.dataset.userId, location)
      ui.notifications.info(game.i18n.localize(`${MODULE_ID}.info.LocationSaved`))
    })
  })
}

// ------------------------------------------------------------------ hooks

Hooks.once('init', () => {
  // Shared world state — only a GM can write it, every client reads the same value.
  game.settings.register(MODULE_ID, 'weatherState', {
    scope: 'world',
    config: false,
    type: Object,
    default: null,
    onChange: () => refreshOpenWeatherApp()
  })

  game.settings.register(MODULE_ID, 'soundConfig', {
    scope: 'world',
    config: false,
    type: Object,
    default: {}
  })

  // Exposed so other suite modules (the Chronicle Clock, Night Desk, Mind's
  // Theater, the Calendar's Tonight agenda) can read and set the shared
  // weather without depending on internals.
  game.modules.get(MODULE_ID).api = {
    CONDITIONS,
    getWeatherState,
    setWeatherState,
    getWeatherDisplay,
    // 0.4.0
    getSunTimes,
    rollWeather: async () => {
      const rolled = rollWeather(getChronicleDate())
      await setWeatherState(rolled)
      await applyWeatherAmbience(rolled.condition)
      return rolled
    }
  }
})

// The clock moved (a GM jumped time): the hours, the temperature and the sky move too.
Hooks.on('updateSetting', (setting) => {
  if (setting?.key === `${CALENDAR_ID}.chronicleTime`) refreshOpenWeatherApp()
})

// 0.6.0: the chronicle's Night hours (phone settings: Kindred wake-up, dawn) are the sun times.
function syncNightHours (phone = game.modules.get('vtm-chronicle-phone')?.api) {
  try { setNightHours(phone?.nightHours?.() ?? null) } catch { setNightHours(null) }
}
Hooks.on('vtm-chronicle-phone.nightHours', () => { syncNightHours(); refreshOpenWeatherApp() })

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  syncNightHours(phone)
  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-cloud-sun',
    order: 40,
    color: '#3d8bd4',
    // Surfaces this app under "Chronicle Settings" in the GM Panel, since
    // it has GM-only controls (temperature, condition, per-player location).
    adminAccess: true,
    render: renderWeatherApp,
    // Phone 0.32+: sideways layout in weather.css (sky on the left, cards on the right).
    wide: true
  })

  phone.registerWeatherProvider(getWeatherDisplay, { appId: MODULE_ID })

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Weather' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})

export { isNight }
