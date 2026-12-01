/**
 * VtM Chronicle Suite — Ambiance
 *
 * A GM-only mood engine (see mood-data.js) plus a Jukebox that's no longer
 * GM-only (see jukebox-data.js) — both live in the one window opened by the
 * toggle button below (see ambiance-app.js).
 */

import { MODULE_ID, getPresets, triggerMood, skipTrack, silence } from './mood-data.js'
import { AmbianceApp } from './ambiance-app.js'
import { initJukebox, isJukeboxJournal, LOCAL_AUDIO_HOOK, jukeboxApi } from './jukebox-data.js'
import { getVenues, triggerVenue } from './venue-data.js'
import { initMuffle, reapplyMuffle, MUFFLE_HOOK } from './muffle.js'

const CORE_ID = 'vtm-chronicle-core'
const REQUIRED_SYSTEM = 'wod5e'
const TOGGLE_SIZE = 44
const DRAG_THRESHOLD = 6

let app = null
let togglePosition = null

function openAmbiance () {
  if (!app) app = new AmbianceApp()
  app.open()
}

// ------------------------------------------------------------ toggle button
// Same draggable, position-persisting fixed button as Coteries/Forge,
// stacked below Forge's own default position so none of the three overlap.

function defaultTogglePosition () {
  return { x: 16, y: 120 }
}

function clampTogglePosition (x, y) {
  const maxX = window.innerWidth - TOGGLE_SIZE - 8
  const maxY = window.innerHeight - TOGGLE_SIZE - 8
  return { x: Math.min(Math.max(x, 8), Math.max(8, maxX)), y: Math.min(Math.max(y, 8), Math.max(8, maxY)) }
}

function setTogglePosition (button, x, y) {
  togglePosition = clampTogglePosition(x, y)
  button.style.left = `${togglePosition.x}px`
  button.style.top = `${togglePosition.y}px`
}

function restoreTogglePosition (button) {
  const saved = game.settings.get(MODULE_ID, 'togglePosition')
  const { x, y } = saved ?? defaultTogglePosition()
  setTogglePosition(button, x, y)
}

function makeToggleDraggable (button) {
  let startX, startY, originX, originY, moved, pointerId

  button.addEventListener('pointerdown', (event) => {
    event.preventDefault()
    pointerId = event.pointerId
    button.setPointerCapture(pointerId)
    startX = event.clientX
    startY = event.clientY
    originX = togglePosition?.x ?? 16
    originY = togglePosition?.y ?? 120
    moved = false

    const onMove = (moveEvent) => {
      const dx = moveEvent.clientX - startX
      const dy = moveEvent.clientY - startY
      if (Math.hypot(dx, dy) > DRAG_THRESHOLD) {
        moved = true
        button.classList.add('dragging')
      }
      if (moved) setTogglePosition(button, originX + dx, originY + dy)
    }

    const onUp = async () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      button.releasePointerCapture(pointerId)
      button.classList.remove('dragging')
      if (moved) await game.settings.set(MODULE_ID, 'togglePosition', togglePosition)
      else openAmbiance()
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  })
}

function injectToggleButton () {
  if (document.getElementById('vtm-ambiance-toggle')) return
  const button = document.createElement('button')
  button.type = 'button'
  button.id = 'vtm-ambiance-toggle'
  button.title = game.i18n.localize(`${MODULE_ID}.ToggleTitle`)
  button.innerHTML = '<i class="fa-solid fa-music"></i>'
  document.body.appendChild(button)

  makeToggleDraggable(button)
  restoreTogglePosition(button)
  window.addEventListener('resize', () => {
    if (togglePosition) setTogglePosition(button, togglePosition.x, togglePosition.y)
  })
}

/** The Chronicle Suite's one shared "hide every module's floating button" toggle (vtm-chronicle-core), checked here instead of this module keeping its own show/hide setting. */
function applyButtonVisibility () {
  const button = document.getElementById('vtm-ambiance-toggle')
  if (button) button.style.display = game.modules.get(CORE_ID)?.api?.hideButtons() ? 'none' : ''
}

// ---------------------------------------------------------------- lifecycle

Hooks.once('init', () => {
  console.log(`${MODULE_ID} | Initializing`)

  game.settings.register(MODULE_ID, 'presets', { scope: 'world', config: false, type: Array, default: [] })
  game.settings.register(MODULE_ID, 'currentMood', { scope: 'world', config: false, type: String, default: '' })

  // jukeboxPlaylists/jukeboxNowPlaying are LEGACY — an earlier version stored the
  // Jukebox's shared data here, world-scope (GM-write-only), before it moved onto a
  // real JournalEntry (see jukebox-data.js) so Car Radio could grant players real
  // write access through Foundry's own document ownership instead of a GM relay.
  // Still registered (required for game.settings.get to work at all) purely so
  // ensureJournal() can migrate any data left over from that version, once, into
  // the new journal the first time it's created.
  game.settings.register(MODULE_ID, 'jukeboxPlaylists', { scope: 'world', config: false, type: Array, default: [] })
  game.settings.register(MODULE_ID, 'jukeboxNowPlaying', { scope: 'world', config: false, type: Object, default: {} })
  game.settings.register(MODULE_ID, 'jukeboxMode', { scope: 'world', config: false, type: String, default: 'jukebox' })
  game.settings.register(MODULE_ID, 'jukeboxPreset', { scope: 'world', config: false, type: String, default: 'strip-marquee' })
  // A player's own look for the Jukebox window. '' = follow the table's (the GM's pick, or the current Venue's).
  game.settings.register(MODULE_ID, 'jukeboxMyPreset', { scope: 'client', config: false, type: String, default: '' })

  // Venues (venue-data.js): GM-made "playlist + ambient bed + skin" presets.
  // bedScale is how loud the current mood plays under a Venue's playlist.
  game.settings.register(MODULE_ID, 'venues', { scope: 'world', config: false, type: Array, default: [] })
  game.settings.register(MODULE_ID, 'bedScale', { scope: 'world', config: false, type: Number, default: 1 })

  // The Beast muffles the music (muffle.js). The world switch is the GM's;
  // the heartbeat is each player's own call.
  game.settings.register(MODULE_ID, 'muffleOnHunger', {
    name: `${MODULE_ID}.settings.MuffleName`,
    hint: `${MODULE_ID}.settings.MuffleHint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    onChange: () => reapplyMuffle()
  })
  game.settings.register(MODULE_ID, 'muffleHeartbeat', {
    name: `${MODULE_ID}.settings.HeartbeatName`,
    hint: `${MODULE_ID}.settings.HeartbeatHint`,
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
    onChange: () => reapplyMuffle()
  })

  // Jukebox volume/mute/decorative-effects are per-client preferences, not shared
  // state — everyone's hidden player is playing the same track, but each person's
  // own speakers (and whether they want the neon/scanline/motion effects) are their own call.
  game.settings.register(MODULE_ID, 'jukeboxVolume', { scope: 'client', config: false, type: Number, default: 70 })
  game.settings.register(MODULE_ID, 'jukeboxMuted', { scope: 'client', config: false, type: Boolean, default: false })
  game.settings.register(MODULE_ID, 'jukeboxFxOn', { scope: 'client', config: false, type: Boolean, default: true })
  // Full window or the small floating "now playing" bar — each person's own choice.
  game.settings.register(MODULE_ID, 'jukeboxMini', { scope: 'client', config: false, type: Boolean, default: false })

  // Hidden — managed by dragging the toggle button, not a settings menu.
  game.settings.register(MODULE_ID, 'togglePosition', { scope: 'client', config: false, type: Object, default: null })

  // The Jukebox window's own position/size (it's a plain body-appended div,
  // not an ApplicationV2, so it keeps track of this itself — see ambiance-app.js).
  game.settings.register(MODULE_ID, 'jukeboxWindowPos', { scope: 'client', config: false, type: Object, default: null })
  game.settings.register(MODULE_ID, 'jukeboxWindowSize', { scope: 'client', config: false, type: Object, default: null })
})

Hooks.once(`${CORE_ID}.ready`, () => {
  // The Jukebox needs a hidden player and a socket listener running on EVERY
  // connected client, GM or player — synced playback, and a player's own
  // actions in Car Radio mode, both depend on it — unlike the rest of this
  // module (the Mood engine and the toggle button that opens the window),
  // which stays GM-only below, same as Forge.
  initJukebox()
    .then(() => initMuffle())
    .catch(err => console.error(`${MODULE_ID} | Jukebox init failed`, err))

  // The toggle/window is open to everyone now (a player needs it to use the
  // Jukebox), but re-renders itself GM-only for the Mood tab — see isGM in
  // ambiance-app.js's _prepareContext.
  injectToggleButton()
  applyButtonVisibility()
  const hideHook = game.modules.get(CORE_ID)?.api?.HIDE_BUTTONS_HOOK
  if (hideHook) Hooks.on(hideHook, applyButtonVisibility)

  if (!game.user.isGM) return

  if (game.system.id !== REQUIRED_SYSTEM) {
    ui.notifications.error(game.i18n.format(`${MODULE_ID}.errors.WrongSystem`, { actual: game.system.id }))
    return
  }

  game.modules.get(MODULE_ID).api = {
    open: openAmbiance,
    getPresets,
    triggerMood,
    skipTrack,
    silence,
    getVenues,
    triggerVenue,
    jukebox: jukeboxApi
  }

  game.modules.get(CORE_ID)?.api?.registerModule(MODULE_ID, { title: 'Jukebox' })
  console.log(`${MODULE_ID} | Ready`)
})

// Jukebox state is shared across the whole table, so every client (not just
// the GM) needs to redraw the window when it changes, not only when THIS
// client caused the change — e.g. a player who just queued a track needs to
// see it land, and everyone needs to see a track actually start/skip/end.
// .isOpen on both guards against popping the window open for someone who
// has it closed — this should only refresh a window that's already showing.
// Playlists/now-playing live on the shared journal now; mode/preset/fx/
// volume/mute are still plain settings (jukeboxMode/jukeboxPreset/
// jukeboxFxOn/jukeboxMuted/jukeboxVolume — the "jukebox" prefix check below
// deliberately still catches all of those).
Hooks.on('updateSetting', (setting) => {
  if (app?.isOpen && (setting.key.startsWith(`${MODULE_ID}.jukebox`) || setting.key === `${MODULE_ID}.venues`)) app.render()
})
Hooks.on(MUFFLE_HOOK, () => { if (app?.isOpen) app.render() })
Hooks.on(LOCAL_AUDIO_HOOK, () => { if (app?.isOpen) app.render() })
// Someone else's "what I hear" changed: refresh the footer's listener list.
Hooks.on('updateUser', (user, change) => {
  if (app?.isOpen && foundry.utils.hasProperty(change, `flags.${MODULE_ID}.listen`)) app.render()
})
Hooks.on('updateJournalEntry', (doc) => {
  if (app?.isOpen && isJukeboxJournal(doc)) app.render()
})

Hooks.once('ready', () => {
  if (game.user.isGM && !game.modules.get(CORE_ID)?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CoreMissing`))
  }
})
