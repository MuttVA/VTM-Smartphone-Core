/**
 * The Chronicle Wire: one feed of what is happening in the city tonight, shared by every suite module.
 *
 * A module (or a macro) posts an event; every module that cares listens. The wire never replaces a
 * module's own data: it is a running log of "this just happened" with enough detail to act on.
 *
 *   const wire = game.modules.get('vtm-chronicle-core').api.wire
 *   wire.emit('feed.exposure', { title: 'A stranger posts about @mara', actorId, severity: 'warn' })
 *   wire.on('phone.sos', (event) => { ... })          // or '*' for everything, or 'feed.' for a family
 *   wire.recent({ since, types: ['phone.sos'], limit: 50 })
 *   Hook 'vtm-chronicle-core.wire' (event) fires for every event too, on each GM client that hears it.
 *
 * Where events live: the lead GM's client keeps the last WIRE_MAX of them in a world setting, so
 * every GM screen (and a reload) sees the same night. Events emitted on a player's client only fire
 * there; the built-in bridges (bridges.js) run on the lead GM and pick up what players do from the
 * data their modules already save (user flags, the Nightfeed store), so nothing is lost.
 *
 * Event shape: { id, type, at, title, detail, icon, severity: info|warn|danger|good, source,
 *                actorId, userId, location: { lat, lng, label } | null, data }
 */

const SUITE_ID = 'vtm-chronicle-core'
export const WIRE_HOOK = `${SUITE_ID}.wire`
const WIRE_MAX = 200
const SEVERITIES = ['info', 'warn', 'danger', 'good']

/** The default icon for each event family, when the emitter doesn't give one. */
const ICONS = {
  'phone.sos': 'fa-solid fa-triangle-exclamation',
  'phone.sosCancelled': 'fa-solid fa-circle-check',
  'phone.sharing': 'fa-solid fa-location-crosshairs',
  'phone.checkIn': 'fa-solid fa-location-dot',
  'feed.heat': 'fa-solid fa-fire',
  'feed.breach': 'fa-solid fa-mask',
  'feed.exposure': 'fa-solid fa-camera',
  'feed.news': 'fa-solid fa-bolt',
  'beast.frenzy': 'fa-solid fa-fire',
  'beast.messy': 'fa-solid fa-burst',
  'beast.bestial': 'fa-solid fa-paw',
  'beast.compulsion': 'fa-solid fa-brain',
  'beast.degeneration': 'fa-solid fa-heart-crack',
  'coterie.heat': 'fa-solid fa-temperature-arrow-up',
  'night.dusk': 'fa-solid fa-moon',
  'night.dawn': 'fa-solid fa-sun'
}

const listeners = new Map()
const heard = new Set()
let writing = Promise.resolve()

/** True on exactly one client: the lead GM (the one Foundry picks to act for the world). */
export function isLeadGM () {
  const lead = game.users?.activeGM
  if (lead) return lead.id === game.user.id
  return !!game.user?.isGM && !game.users?.some(u => u.isGM && u.active && u.id < game.user.id)
}

function stored () {
  try { return game.settings.get(SUITE_ID, 'wire') ?? [] } catch { return [] }
}

function normalize (type, data = {}) {
  const sev = SEVERITIES.includes(data.severity) ? data.severity : 'info'
  const loc = data.location && Number.isFinite(Number(data.location.lat)) && Number.isFinite(Number(data.location.lng))
    ? { lat: Number(data.location.lat), lng: Number(data.location.lng), label: String(data.location.label ?? '').slice(0, 80) }
    : null
  return {
    id: data.id || foundry.utils.randomID(),
    type: String(type),
    at: Number(data.at) || Date.now(),
    title: String(data.title ?? type).slice(0, 200),
    detail: String(data.detail ?? '').slice(0, 500),
    icon: data.icon || ICONS[type] || 'fa-solid fa-tower-broadcast',
    severity: sev,
    source: String(data.source ?? ''),
    actorId: data.actorId ?? null,
    userId: data.userId ?? null,
    location: loc,
    data: data.data ?? null
  }
}

function deliver (event) {
  if (heard.has(event.id)) return
  heard.add(event.id)
  for (const [key, fns] of listeners) {
    if (key !== '*' && key !== event.type && !(key.endsWith('.') && event.type.startsWith(key))) continue
    for (const fn of fns) {
      try { fn(event) } catch (err) { console.error(`${SUITE_ID} | wire listener for ${key} failed`, err) }
    }
  }
  Hooks.callAll(WIRE_HOOK, event)
}

/**
 * Post an event. Returns the stored event. On the lead GM it is also saved for every GM screen;
 * anywhere else it is heard on this client only.
 */
export function emit (type, data = {}) {
  const event = normalize(type, data)
  // 0.9.0: nothing about a character kept out of the Chronicle goes on the wire
  if (event.actorId && game.actors?.get(event.actorId)?.flags?.[SUITE_ID]?.keptOut) return event
  deliver(event)
  if (isLeadGM()) {
    // writes are queued so two events in the same tick never overwrite each other
    writing = writing.then(() => game.settings.set(SUITE_ID, 'wire', [event, ...stored().filter(e => e.id !== event.id)].slice(0, WIRE_MAX)))
      .catch(err => console.warn(`${SUITE_ID} | could not save a wire event`, err))
  }
  return event
}

/** Listen for one type ('phone.sos'), a family ('feed.') or everything ('*'). Returns a function that stops listening. */
export function on (type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set())
  listeners.get(type).add(fn)
  return () => listeners.get(type)?.delete(fn)
}

/** Saved events, newest first. */
export function recent ({ since = 0, types = null, limit = WIRE_MAX } = {}) {
  const fam = types?.length ? types : null
  return stored()
    .filter(e => e.at >= since && (!fam || fam.some(t => t === e.type || (t.endsWith('.') && e.type.startsWith(t)))))
    .slice(0, limit)
}

export async function clear () {
  if (!game.user.isGM) return
  await game.settings.set(SUITE_ID, 'wire', [])
}

/** The other GM screens hear new saved events through the setting changing. */
function onStoredChange () {
  for (const e of stored().slice().reverse()) if (!heard.has(e.id)) deliver(e)
}

export function registerWireSettings () {
  game.settings.register(SUITE_ID, 'wire', { scope: 'world', config: false, type: Array, default: [], onChange: onStoredChange })
}

/** Everything already saved counts as heard, so a reload doesn't replay the night. */
export function primeWire () {
  for (const e of stored()) heard.add(e.id)
}

export const ChronicleWire = { emit, on, recent, clear, isLeadGM, HOOK: WIRE_HOOK, ICONS }
