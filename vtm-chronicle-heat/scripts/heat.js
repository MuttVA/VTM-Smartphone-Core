/**
 * VtM Chronicle Suite — Heat
 *
 * A wanted meter for the night: each player character carries 0 to 5 fangs of Heat. It rises when
 * they are seen (losing it in public, flashing money, an exposure post, a job gone loud) or when the
 * Storyteller says so, and it drains while they lay low. Players see glowing fangs on screen and a
 * Heat app on the phone; the Storyteller sees everyone at once.
 *
 *   rules.js  pure rules (levels, laying low, Dawn, the City link)
 *   store.js  saved state, lead-GM writes, the player relay
 *   hud.js    the on-screen fangs
 *   app.js    the phone app
 *
 * API: game.modules.get('vtm-chronicle-heat').api
 *   get(actorId)                        -> { level, tier, layLow, nextDropAt, log }
 *   raise(actorId, n = 1, why, { source })
 *   lower(actorId, n = 1, why, { source })   (Storyteller only)
 *   set(actorId, level, why)                  (Storyteller only)
 *   layLow(actorId, on = true)
 * Wire events: heat.up, heat.down, heat.layLow. Hook 'vtm-chronicle-heat.changed' (state) on every client.
 */

import { MODULE_ID, L, setting, getState, getEntry, isLeadGM, wire, myActor, listenSocket, change, layLow, writeBatch } from './store.js'
import { SOURCES, actorsOf, riseFor, tickLayLow, coolAll, entryOf, nextDropAt, tierKey, clampHeat } from './rules.js'
import { drawHud, startHudClock, primeHud } from './hud.js'
import { registerPhoneApp, redrawApps } from './app.js'

const PHONE_ID = 'vtm-chronicle-phone'
const phoneApi = () => game.modules.get(PHONE_ID)?.api ?? null

let lastMine = null

function injectStylesheet () {
  const href = `modules/${MODULE_ID}/styles/heat.css`
  if (document.querySelector(`link[href$="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

Hooks.once('init', () => {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, data)
  const world = (key, type, def, extra = {}) => reg(key, {
    name: `${MODULE_ID}.Settings.${key}.Name`,
    hint: `${MODULE_ID}.Settings.${key}.Hint`,
    scope: 'world', config: true, type, default: def, ...extra
  })
  reg('state', { scope: 'world', config: false, type: Object, default: { actors: {} }, onChange: onState })
  world('layLowMinutes', Number, 20, { range: { min: 0, max: 120, step: 5 }, onChange: () => { redrawApps(); drawHud() } })
  world('dawnCools', Number, 1, { range: { min: 0, max: 5, step: 1 } })
  world('fromSeen', Boolean, true)
  world('fromSpree', Boolean, true)
  world('fromExposure', Boolean, true)
  world('fromJobs', Boolean, true)
  world('cityLink', Boolean, true)
  const client = (key, def) => reg(key, {
    name: `${MODULE_ID}.Settings.${key}.Name`,
    hint: `${MODULE_ID}.Settings.${key}.Hint`,
    scope: 'client', config: true, type: Boolean, default: def, onChange: () => drawHud()
  })
  client('hud', true)
  client('gmHud', true)
  client('sounds', true)
  reg('hudPos', { scope: 'client', config: false, type: Object, default: null })
})

/** Every client: the state changed. Redraw, and tell a player when their own Heat went up. */
function onState () {
  drawHud()
  redrawApps()
  syncPhone()
  Hooks.callAll(`${MODULE_ID}.changed`, getState())
}

function syncPhone () {
  const phone = phoneApi()
  if (!phone) return
  phone.refreshHomeScreens?.()
  const actor = myActor()
  if (!actor) return
  const entry = getEntry(actor.id)
  const rose = lastMine !== null && entry.level > lastMine
  lastMine = entry.level
  // The island shows Heat while it's on, like a call timer.
  if (entry.level > 0) {
    phone.setActivity?.(MODULE_ID, {
      icon: 'fa-solid fa-fire-flame-curved',
      label: L('App.Label'),
      color: '#ff2f55',
      text: entry.layLow ? L('Island.Low', { level: entry.level }) : L('Island.On', { level: entry.level, tier: L(`Tier.${tierKey(entry.level)}`) }),
      appId: MODULE_ID
    })
  } else {
    phone.clearActivity?.(MODULE_ID)
  }
  if (rose) {
    const why = entry.log?.[0]?.why ?? ''
    phone.pushNotification?.({
      title: L('Notify.Title', { tier: L(`Tier.${tierKey(entry.level)}`) }),
      body: [L(`Who.${tierKey(entry.level)}`), why].filter(Boolean).join(' '),
      icon: 'fa-solid fa-fire-flame-curved',
      appId: MODULE_ID
    })
  }
}

// ------------------------------------------------------------- lead GM: the wire and the clock

function onWire (event) {
  if (!isLeadGM() || !event) return
  if (event.type === 'night.dawn') return dawn()
  const src = SOURCES[event.type]
  if (!src || !setting(src.setting, true)) return
  const n = riseFor(event)
  if (n <= 0) return
  const why = event.title || L(`Why.${event.type}`)
  for (const actorId of actorsOf(event)) {
    const actor = game.actors.get(actorId)
    if (!actor?.hasPlayerOwner) continue
    change(actorId, n, { why, source: event.type })
  }
}

function dawn () {
  const n = clampHeat(setting('dawnCools', 1))
  if (n <= 0) return
  writeBatch((state) => {
    const r = coolAll(state, n, Date.now(), L('Why.dawn'))
    return { state: r.state, changes: r.cooled.map(c => ({ ...c, why: L('Why.dawn'), source: 'dawn' })) }
  })
}

function tick () {
  if (!isLeadGM()) return
  const minutes = Number(setting('layLowMinutes', 20))
  if (!(minutes > 0)) return
  const now = Date.now()
  const due = Object.keys(getState().actors ?? {}).some(id => {
    const d = nextDropAt(entryOf(getState(), id), minutes)
    return d !== null && now >= d
  })
  if (!due) return
  writeBatch((state) => {
    const r = tickLayLow(state, minutes, now, L('Why.layLow'))
    return { state: r.state, changes: r.dropped.map(c => ({ ...c, why: L('Why.layLow'), source: 'layLow' })) }
  })
}

// ------------------------------------------------------------- start up

Hooks.once('ready', () => {
  injectStylesheet()
  listenSocket()
  game.modules.get(MODULE_ID).api = {
    get (actorId) {
      const e = getEntry(actorId)
      return { level: e.level, tier: tierKey(e.level), layLow: !!e.layLow, nextDropAt: nextDropAt(e, Number(setting('layLowMinutes', 20))), log: e.log }
    },
    raise: (actorId, n = 1, why = '', { source = 'api' } = {}) => change(actorId, Math.max(0, Math.round(Number(n) || 0)), { why, source }),
    lower: (actorId, n = 1, why = '', { source = 'api' } = {}) => (game.user.isGM ? change(actorId, -Math.max(0, Math.round(Number(n) || 0)), { why, source }) : null),
    set: (actorId, level, why = '') => (game.user.isGM ? change(actorId, 0, { why, source: 'api', set: clampHeat(level) }) : null),
    layLow: (actorId, on = true) => layLow(actorId, on),
    tiers: () => ['Clean', 'Talk', 'Noticed', 'Hounded', 'Hunted', 'Burned'].map((k, level) => ({ level, key: k, name: L(`Tier.${k}`), who: L(`Who.${k}`) }))
  }
  const w = wire()
  if (w) w.on('*', onWire)
  else console.warn(`${MODULE_ID} | Chronicle Core's wire is missing: Heat only changes by hand`)
  setInterval(tick, 30000)
  primeHud()
  lastMine = myActor() ? getEntry(myActor().id).level : 0
  drawHud()
  startHudClock()
  syncPhone()
  game.modules.get('vtm-chronicle-core')?.api?.registerModule?.(MODULE_ID, { title: 'Heat' })
})

Hooks.once(`${PHONE_ID}.ready`, (phone) => {
  registerPhoneApp(phone)
})

// A player getting a character assigned changes whose fangs they see.
Hooks.on('updateUser', (user, changes) => {
  if (user.id === game.user.id && 'character' in (changes ?? {})) { primeHud(); drawHud(); syncPhone() }
})
