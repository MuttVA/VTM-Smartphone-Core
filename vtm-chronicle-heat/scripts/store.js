/**
 * VtM Chronicle Suite — Heat: the saved state, the lead GM's writes, and the player relay.
 *
 * Only the lead GM writes the world setting. Everyone else (a player laying low, a module calling
 * api.raise on a player's client) asks over the module socket, and the lead GM checks the asker
 * owns the character before changing anything.
 */

import { applyChange, startLayLow, stopLayLow, entryOf, clampHeat, shouldHeatCity, HEAT_MAX } from './rules.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


export const MODULE_ID = 'vtm-chronicle-heat'
const SOCKET = `module.${MODULE_ID}`
const FEED_ID = 'vtm-chronicle-phone-feed'

export const L = (key, data) => {
  const full = `${MODULE_ID}.${key}`
  return data ? game.i18n.format(full, data) : game.i18n.localize(full)
}

export function isLeadGM () {
  const lead = game.users?.activeGM
  if (lead) return lead.id === game.user.id
  return !!game.user?.isGM && !game.users?.some(u => u.isGM && u.active && u.id < game.user.id)
}

export const setting = (key, fallback = null) => {
  try { return game.settings.get(MODULE_ID, key) } catch { return fallback }
}

export function getState () {
  const s = setting('state', null)
  return s && typeof s === 'object' ? s : { actors: {} }
}

export const getEntry = (actorId) => entryOf(getState(), actorId)

export const wire = () => game.modules.get('vtm-chronicle-core')?.api?.wire ?? null
const feedApi = () => {
  const m = game.modules.get(FEED_ID)
  return m?.active ? m.api ?? null : null
}

/** The characters Heat is kept for: player characters (the same kinds Night Desk lists). */
const PC_TYPES = ['vampire', 'ghoul', 'mortal', 'hunter', 'werewolf']
export const isTracked = (actor) => !!actor && actor.hasPlayerOwner && PC_TYPES.includes(actor.type)
export function trackedActors () {
  return chronicleActors().filter(isTracked) ?? []
}

/** The character this client plays: their assigned character, else the one character they own. */
export function myActor (user = game.user) {
  if (!user || user.isGM) return null
  if (user.character) return user.character
  const owned = chronicleActors().filter(a => a.type !== 'group' && a.testUserPermission?.(user, 'OWNER')) ?? []
  return owned.find(a => a.type === 'vampire') ?? owned[0] ?? null
}

// ------------------------------------------------------------- lead GM writes

let writing = Promise.resolve()

/** Queue a change to the state on the lead GM; `fn(state)` returns the new state (or the same one for no change). */
function write (fn) {
  const job = writing.then(async () => {
    const before = getState()
    const after = await fn(before)
    if (after && after !== before) await game.settings.set(MODULE_ID, 'state', after)
  })
  writing = job.catch(err => console.error(`${MODULE_ID} | could not save Heat`, err))
  return job
}

function nameOf (actorId) {
  return game.actors?.get(actorId)?.name ?? '?'
}

/** Lead GM: change a character's Heat, then tell the wire (and the city, if they just got Hunted). */
async function doChange (actorId, delta, { why = '', source = '', set = null } = {}) {
  if (!isTracked(game.actors?.get(actorId))) return null
  let result = null
  await write(async (state) => {
    const r = applyChange(state, actorId, delta, { why, source, set })
    if (r.level === r.was) return state
    result = r
    if (setting('cityLink', true) && shouldHeatCity(r.entry, r.was, r.level)) {
      const feed = feedApi()
      if (feed?.setHeat && feed?.getHeat) {
        const city = Number(feed.getHeat()?.level) || 0
        if (city < HEAT_MAX) {
          try { await feed.setHeat({ level: city + 1 }) } catch (err) { console.warn(`${MODULE_ID} | city Heat link failed`, err) }
        }
        r.state.actors[actorId] = { ...r.entry, cityAt: Date.now() }
      }
    }
    return r.state
  })
  if (result) announce(actorId, result.was, result.level, why, source)
  return result
}

function announce (actorId, was, level, why, source) {
  const up = level > was
  wire()?.emit(up ? 'heat.up' : 'heat.down', {
    title: L(up ? 'Wire.Up' : 'Wire.Down', { name: nameOf(actorId), tier: L(`Tier.${tierName(level)}`), level }),
    detail: String(why ?? ''),
    severity: up ? (level >= 4 ? 'danger' : 'warn') : 'good',
    icon: up ? 'fa-solid fa-fire-flame-curved' : 'fa-solid fa-snowflake',
    source: MODULE_ID,
    actorId,
    data: { level, was, why: String(why ?? ''), from: String(source ?? '') }
  })
}

const TIER_NAMES = ['Clean', 'Talk', 'Noticed', 'Hounded', 'Hunted', 'Burned']
const tierName = (level) => TIER_NAMES[clampHeat(level)]

async function doLayLow (actorId, on) {
  let changed = false
  await write((state) => {
    const next = on ? startLayLow(state, actorId) : stopLayLow(state, actorId)
    changed = next !== state
    return next
  })
  if (changed) {
    wire()?.emit('heat.layLow', {
      title: L(on ? 'Wire.LayLow' : 'Wire.Surface', { name: nameOf(actorId) }),
      severity: 'info',
      icon: on ? 'fa-solid fa-door-closed' : 'fa-solid fa-door-open',
      source: MODULE_ID,
      actorId,
      data: { on: !!on }
    })
  }
}

/** Lead GM: replace the whole state (the tick and Dawn use this), announcing each step. */
export async function writeBatch (fn) {
  let changes = []
  await write((state) => {
    const r = fn(state)
    changes = r.changes ?? []
    return r.state
  })
  for (const c of changes) announce(c.actorId, c.was, c.level, c.why, c.source)
}

// ------------------------------------------------------------- the relay

const owns = (user, actorId) => !!user && (user.isGM || !!game.actors?.get(actorId)?.testUserPermission?.(user, 'OWNER'))

function onSocket (msg) {
  if (!msg || !isLeadGM()) return
  const user = game.users?.get(msg.userId)
  if (!user) return
  if (msg.op === 'layLow') {
    if (!owns(user, msg.actorId)) return
    doLayLow(msg.actorId, !!msg.on)
  } else if (msg.op === 'wire') {
    // Another GM heard a wire event the lead GM didn't (see heat.js onWire).
    if (!user.isGM || !msg.event) return
    wireHandler?.(msg.event)
  } else if (msg.op === 'change') {
    // Players may only raise Heat (a module reacting on their client); lowering and setting are the Storyteller's.
    const delta = Math.round(Number(msg.delta) || 0)
    if (!user.isGM && (delta <= 0 || msg.set != null)) return
    doChange(msg.actorId, delta, { why: msg.why, source: msg.source, set: user.isGM ? (msg.set ?? null) : null })
  }
}

let wireHandler = null
export function setWireHandler (fn) { wireHandler = fn }

/** Non-lead GM: pass a wire event on to the lead GM. */
export function relayWire (event) {
  if (!game.users?.activeGM) return
  game.socket.emit(SOCKET, { op: 'wire', event, userId: game.user.id })
}

export function listenSocket () {
  game.socket.on(SOCKET, onSocket)
}

function ask (payload) {
  const msg = { ...payload, userId: game.user.id }
  if (isLeadGM()) return onSocket(msg)
  if (!game.users?.activeGM) {
    ui.notifications?.warn(L('Errors.NoGM'))
    return null
  }
  game.socket.emit(SOCKET, msg)
  return null
}

/** Change Heat from any client. On the lead GM it runs now; elsewhere it is relayed. */
export function change (actorId, delta, { why = '', source = '', set = null } = {}) {
  if (!actorId) return null
  if (isLeadGM()) return doChange(actorId, delta, { why, source, set })
  return ask({ op: 'change', actorId, delta, why, source, set })
}

export function layLow (actorId, on) {
  if (!actorId) return null
  if (isLeadGM()) return doLayLow(actorId, on)
  return ask({ op: 'layLow', actorId, on })
}
