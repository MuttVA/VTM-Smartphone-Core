/**
 * VtM Chronicle Suite — Phone: Weather
 *
 * The GM sets a current temperature and a condition (rain, thunderstorm,
 * windy, hurricane, etc) as shared world state; every player sees the same
 * weather, shown on the phone's lock screen. High/Low for the day are
 * calculated automatically from typical Las Vegas climate for whatever month
 * the chronicle is currently in (via the Calendar module, if installed —
 * falls back to the real-world month otherwise).
 *
 * Optionally, each condition can be linked to a Foundry Playlist; when the
 * GM sets that condition, the linked playlist starts (and any other
 * weather playlist stops) — ambience the GM builds from their own sound
 * library, since bundling licensed weather audio isn't something this
 * module does itself.
 */

const MODULE_ID = 'vtm-chronicle-phone-weather'

const CONDITIONS = [
  { key: 'clear', label: 'Clear', icon: 'fa-solid fa-sun', nightIcon: 'fa-solid fa-moon' },
  { key: 'partlyCloudy', label: 'Partly Cloudy', icon: 'fa-solid fa-cloud-sun', nightIcon: 'fa-solid fa-cloud-moon' },
  { key: 'cloudy', label: 'Cloudy', icon: 'fa-solid fa-cloud' },
  { key: 'rain', label: 'Rain', icon: 'fa-solid fa-cloud-rain' },
  { key: 'thunderstorm', label: 'Thunderstorm', icon: 'fa-solid fa-cloud-bolt' },
  { key: 'windy', label: 'Windy', icon: 'fa-solid fa-wind' },
  { key: 'dustStorm', label: 'Dust Storm', icon: 'fa-solid fa-smog' },
  { key: 'tropicalStorm', label: 'Tropical Storm', icon: 'fa-solid fa-cloud-showers-heavy' },
  { key: 'hurricane', label: 'Hurricane', icon: 'fa-solid fa-hurricane' }
]
const CONDITIONS_BY_KEY = new Map(CONDITIONS.map(c => [c.key, c]))

// Typical Las Vegas daily high/low by month (°F) — used only to derive a
// realistic High/Low swing around whatever temperature the GM sets, not
// treated as a real forecast.
const CLIMATE_MONTHLY = [
  { high: 58, low: 39 }, { high: 63, low: 43 }, { high: 70, low: 49 },
  { high: 78, low: 56 }, { high: 89, low: 66 }, { high: 99, low: 75 },
  { high: 104, low: 81 }, { high: 102, low: 79 }, { high: 94, low: 71 },
  { high: 81, low: 59 }, { high: 66, low: 46 }, { high: 57, low: 39 }
]

let openContentEl = null

// ------------------------------------------------------------- date/season

function getChronicleDate () {
  const calendarApi = game.modules.get('vtm-chronicle-phone-calendar')?.api
  return calendarApi?.getCurrentDate ? calendarApi.getCurrentDate() : new Date()
}

function isNight () {
  const hour = getChronicleDate().getHours()
  return hour < 6 || hour >= 19
}

function computeHighLow (temp, month) {
  const { high, low } = CLIMATE_MONTHLY[month - 1]
  const swing = high - low
  return { high: Math.round(temp + swing / 2), low: Math.round(temp - swing / 2) }
}

// --------------------------------------------------------------- state

function getWeatherState () {
  const saved = game.settings.get(MODULE_ID, 'weatherState')
  if (saved) return saved
  const month = getChronicleDate().getMonth() + 1
  return { temp: CLIMATE_MONTHLY[month - 1].high - 4, condition: 'clear' }
}

async function setWeatherState (partial) {
  if (!game.user.isGM) return
  await game.settings.set(MODULE_ID, 'weatherState', { ...getWeatherState(), ...partial })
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

function getWeatherDisplay (user = game.user) {
  const state = getWeatherState()
  const month = getChronicleDate().getMonth() + 1
  const { high, low } = computeHighLow(state.temp, month)
  const condition = CONDITIONS_BY_KEY.get(state.condition) ?? CONDITIONS[0]
  const icon = (isNight() && condition.nightIcon) ? condition.nightIcon : condition.icon
  return { icon, temp: state.temp, condition: condition.label, high, low, location: getUserLocation(user) }
}

// ------------------------------------------------------------- location

/**
 * Each player's "location" label is personal, but only the GM can set it
 * (User documents can be updated by their owner or a GM; this is
 * deliberately the latter, per the chronicle's design — the GM places
 * players in the world, not the other way around).
 */
function getUserLocation (user) {
  return user?.getFlag(MODULE_ID, 'location') || 'Las Vegas'
}

async function setUserLocation (userId, location) {
  if (!game.user.isGM) return
  const user = game.users.get(userId)
  if (!user) return
  await user.setFlag(MODULE_ID, 'location', location || 'Las Vegas')
}

// ------------------------------------------------------------- rendering

function refreshOpenWeatherApp () {
  if (openContentEl?.isConnected) renderWeatherApp(openContentEl)
}

async function renderWeatherApp (contentEl) {
  openContentEl = contentEl

  const state = getWeatherState()
  const month = getChronicleDate().getMonth() + 1
  const { high, low } = computeHighLow(state.temp, month)
  const soundConfig = getSoundConfig()
  const activeCondition = CONDITIONS_BY_KEY.get(state.condition) ?? CONDITIONS[0]

  const playlists = (game.playlists?.contents ?? []).slice().sort((a, b) => a.name.localeCompare(b.name))

  const conditions = CONDITIONS.map(c => ({
    key: c.key,
    label: c.label,
    icon: c.icon,
    isActive: c.key === state.condition
  }))

  const soundRows = CONDITIONS.map(c => ({
    key: c.key,
    label: c.label,
    playlists: playlists.map(p => ({ id: p.id, name: p.name, isSelected: soundConfig[c.key] === p.id }))
  }))

  const players = game.users
    .filter(u => !u.isGM)
    .map(u => ({ id: u.id, name: u.name, location: getUserLocation(u) }))

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/weather-app.hbs`,
    {
      isGM: game.user.isGM,
      temp: state.temp,
      high,
      low,
      icon: activeCondition.icon,
      conditionLabel: activeCondition.label,
      conditions,
      soundRows,
      players
    }
  )
  contentEl.innerHTML = html
  wireWeatherListeners(contentEl)
}

function wireWeatherListeners (contentEl) {
  if (!game.user.isGM) return

  contentEl.querySelectorAll('[data-temp-adjust]').forEach(button => {
    button.addEventListener('click', async () => {
      await setWeatherState({ temp: getWeatherState().temp + Number(button.dataset.tempAdjust) })
      await renderWeatherApp(contentEl)
    })
  })

  const tempForm = contentEl.querySelector('.vtm-weather-temp-form')
  tempForm?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const value = Number(new FormData(tempForm).get('temp'))
    if (Number.isNaN(value)) return
    await setWeatherState({ temp: value })
    await renderWeatherApp(contentEl)
  })

  contentEl.querySelectorAll('[data-condition]').forEach(button => {
    button.addEventListener('click', async () => {
      const condition = button.dataset.condition
      await setWeatherState({ condition })
      await applyWeatherAmbience(condition)
      await renderWeatherApp(contentEl)
    })
  })

  contentEl.querySelectorAll('[data-sound-condition]').forEach(select => {
    select.addEventListener('change', async () => {
      const conditionKey = select.dataset.soundCondition
      await setSoundConfig(conditionKey, select.value)
      if (conditionKey === getWeatherState().condition) await applyWeatherAmbience(conditionKey)
    })
  })

  contentEl.querySelectorAll('.vtm-weather-location-row').forEach(form => {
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

  // Exposed so other suite modules (the Chronicle Clock) can read and set
  // the shared weather, and show it with the same icon/condition list as
  // this module's own Weather app, without depending on internals.
  game.modules.get(MODULE_ID).api = { CONDITIONS, getWeatherState, setWeatherState, getWeatherDisplay }
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-cloud-sun',
    order: 40,
    color: '#3d8bd4',
    // Surfaces this app under "Chronicle Settings" in the GM Panel, since
    // it has GM-only controls (temperature, condition, per-player location).
    adminAccess: true,
    render: renderWeatherApp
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
