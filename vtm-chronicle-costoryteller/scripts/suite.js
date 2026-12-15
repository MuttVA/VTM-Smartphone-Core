/**
 * VtM Chronicle Suite — Co-Storyteller: the rest of the suite (0.8)
 *
 * The phones, the map and the pictures, each only when its module is on:
 *   texts and calls     Messages api.send, Calls api.ring
 *   posts               Nightfeed api.post
 *   later, on a cue     Night Desk timed drops (a scene opening, or a time on the chronicle clock)
 *   map pins            Nocturne Maps api.addPin, with the address found by the map's own search
 *   portraits           Core's SPC portraits drawer
 *   scene pictures      Scout api.search
 * Other modules are read through their public api, except two Night Desk and Maps helpers that
 * have none (addDrop, geocode), loaded by path only when those modules are active.
 */

import { findActor } from './tools.js'
import { parseWhen } from './cards.js'

const CORE_ID = 'vtm-chronicle-core'
export const MODS = {
  messages: 'vtm-chronicle-phone-messages',
  calls: 'vtm-chronicle-phone-calls',
  feed: 'vtm-chronicle-phone-feed',
  desk: 'vtm-chronicle-nightdesk',
  calendar: 'vtm-chronicle-phone-calendar',
  map: 'vtm-chronicle-phone-map',
  scout: 'vtm-chronicle-scout'
}
const lc = s => String(s ?? '').toLowerCase().trim()
const on = id => !!game.modules.get(id)?.active
const api = id => (on(id) ? game.modules.get(id).api ?? null : null)

export const scoutAvailable = () => typeof api(MODS.scout)?.search === 'function'
export const portraitsAvailable = () => !!game.modules.get(CORE_ID)?.api?.portraits?.available?.()
export const mapAvailable = () => typeof api(MODS.map)?.addPin === 'function'
export const phoneAvailable = () => typeof api(MODS.messages)?.send === 'function'
export const feedAvailable = () => typeof api(MODS.feed)?.post === 'function'

/** A Foundry scene by name: exact, then starts-with, then contains (either way round). */
export function findScene (name) {
  const n = lc(name)
  if (!n) return null
  const all = game.scenes?.contents ?? []
  return all.find(s => lc(s.name) === n) ?? all.find(s => lc(s.name).startsWith(n)) ?? all.find(s => lc(s.name).includes(n) || n.includes(lc(s.name)))
}

function actorOrThrow (name, role) {
  const a = findActor(name)
  if (!a) throw new Error(`No character called "${name}" (${role}). Fix the name, or make them first with a New SPC card.`)
  return a
}

/** The trigger for a Night Desk drop from a card's when / scene / at. */
function dropTrigger (d) {
  if (d.when === 'scene') {
    const s = findScene(d.scene)
    if (!s) throw new Error(`No scene called "${d.scene}". Type the name of a scene in the Scenes tab.`)
    return { trigger: { type: 'scene', sceneId: s.id }, line: `when the scene "${s.name}" opens` }
  }
  if (!on(MODS.calendar)) throw new Error('A time needs the chronicle clock (Phone: Calendar). Use "scene" or "now" instead.')
  const now = game.modules.get(MODS.calendar).api?.getCurrentDate?.()
  const at = parseWhen(d.at, now instanceof Date ? now.getTime() : NaN)
  if (!at) throw new Error(`Can't read "${d.at}" as a time. Try 23:30, 1am or +45m.`)
  return { trigger: { type: 'time', at }, line: `at ${new Date(at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })} on the chronicle clock` }
}

async function queueDrop (drop, d) {
  if (!on(MODS.desk)) throw new Error('Sending later needs the Night Desk (its timed drops). Turn it on, or send it now.')
  const { addDrop } = await import('../../vtm-chronicle-nightdesk/scripts/drops.js')
  const { trigger, line } = dropTrigger(d)
  const saved = await addDrop({ ...drop, trigger })
  if (!saved) throw new Error('The Night Desk would not take it.')
  return `queued on the Night Desk: goes out ${line}`
}

/** A text or a call from an SPC to a character. */
export async function sendPhone (d) {
  const from = actorOrThrow(d.from, 'from')
  const to = actorOrThrow(d.to, 'to')
  if (d.when !== 'now') return queueDrop({ kind: d.how === 'call' ? 'call' : 'text', from: from.id, to: to.id, text: d.text }, d)
  if (d.how === 'call') {
    const calls = api(MODS.calls)
    if (typeof calls?.ring !== 'function') throw new Error('Calls (the phone\'s call app) is not active.')
    await calls.ring(from.id, to.id, { voicemail: d.text })
    return `${from.name} is calling ${to.name}`
  }
  const msgs = api(MODS.messages)
  if (typeof msgs?.send !== 'function') throw new Error('Messages (the phone\'s texting app) is not active.')
  const sent = await msgs.send(from.id, to.id, d.text)
  if (!sent) throw new Error('Messages did not send it.')
  return `${from.name} texted ${to.name}`
}

/** A Nightfeed post by a character, or by an account (a news outlet, a stranger). */
export async function sendPost (d) {
  const feed = api(MODS.feed)
  if (typeof feed?.post !== 'function') throw new Error('Nightfeed is not active.')
  const actor = findActor(d.by)
  if (d.when !== 'now') return queueDrop({ kind: 'post', from: actor?.id ?? '', persona: actor ? '' : d.by || 'Anonymous', text: d.text }, d)
  const city = actor ? null : feed.cityAccount?.(d.by)
  const id = await feed.post({ text: d.text, image: d.image || null, actorId: actor?.id ?? null, persona: actor ? null : { name: d.by || 'Anonymous' }, breaking: d.news === 'yes' && !actor, location: d.location })
  if (!id) throw new Error('Nightfeed did not take the post.')
  return `posted on Twitter as ${actor?.name ?? (city ? `${city.name} (@${city.handle})` : d.by || 'Anonymous')}`
}

// The Las Vegas valley, for the address search: west, south, east, north
const VEGAS = [-115.45, 35.95, -114.85, 36.4]

/** Where an address or place name is, through the map's own search (Geoapify with the GM's key, else Photon). */
export async function locate (where) {
  const geo = await import('../../vtm-chronicle-phone-map/scripts/v2/geo2.js')
  const q = /las vegas|henderson|nevada|\bnv\b/i.test(where) ? where : `${where}, Las Vegas`
  let hits = geo.hasKey?.() ? await geo.geocode(q, { box: VEGAS, full: true, limit: 1 }) : []
  if (!hits?.length) hits = await geo.photon(q, { box: VEGAS, limit: 1 })
  const p = hits?.[0]
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? p : null
}

/** A pin on Nocturne Maps. */
export async function dropPin (d, card) {
  const maps = api(MODS.map)
  if (typeof maps?.addPin !== 'function') throw new Error('Nocturne Maps is not active.')
  const p = await locate(d.where)
  if (!p) throw new Error(`The map can't find "${d.where}". Try a street address or a better-known name.`)
  const found = [p.name, p.address].filter(x => typeof x === 'string' && x).join(', ') || d.where
  const pin = await maps.addPin({ label: d.label || d.where, lat: p.lat, lng: p.lng, kind: d.kind, vis: d.vis, description: d.description, address: found })
  if (!pin) throw new Error('The map did not save the pin.')
  if (card && pin.id) card.made = { kind: 'pin', id: pin.id }
  const who = { gm: 'only you', public: 'everyone', coterie: 'the coterie', private: 'only you' }[d.vis] ?? d.vis
  return `pinned on the map at ${found} (seen by ${who})`
}

/** Let the Storyteller pick a face for an Actor from the portraits drawer; sets the sheet and token art. */
export async function pickPortrait (actor) {
  const pk = game.modules.get(CORE_ID)?.api?.portraits
  if (!actor || !pk?.available?.()) return ''
  const anchor = document.getElementById('vtm-costoryteller')
  const path = await pk.pick({ anchor, title: `A face for ${actor.name}`, confirm: 'Use this face' })
  if (!path) return ''
  await actor.update({ img: path, 'prototypeToken.texture.src': path })
  return 'with the face you picked'
}

/** Open Scout searching for a place's picture. */
export function scoutPlace (name, description = '') {
  const scout = api(MODS.scout)
  if (typeof scout?.search !== 'function') return ui.notifications.warn('Scout is not active.')
  const first = String(description ?? '').split(/(?<=[.!?])\s/)[0].slice(0, 80)
  return scout.search([name, first, /las vegas/i.test(name) ? '' : 'Las Vegas'].filter(Boolean).join(', '))
}
