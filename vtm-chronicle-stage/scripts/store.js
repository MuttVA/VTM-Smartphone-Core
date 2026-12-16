// VtM Chronicle Suite — Stage: settings, the saved routines (the library) and the one show on stage right now.
// The show lives in one world setting that only the GM writes; every screen redraws from it. The play clock is
// { playing, at, pos }: "at server time `at` the show was at `pos` seconds", so each screen works out the same moment.

import { DEFAULT_RECT, cutStart, showTimeNow } from './cuts.js'

export const MODULE_ID = 'vtm-chronicle-stage'
export const LEAD_IN_MS = 1500 // a beat for every screen to load the video before the first frame plays

const listeners = new Set()
export const onStoreChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }
const changed = (what) => { for (const fn of listeners) { try { fn(what) } catch (err) { console.error(`${MODULE_ID} |`, err) } } }

export function registerSettings () {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, { config: false, ...data })
  reg('show', { scope: 'world', type: Object, default: { active: false }, onChange: () => changed('show') })
  reg('library', { scope: 'world', type: Object, default: { items: [] }, onChange: () => changed('library') })
  reg('lastRect', { scope: 'world', type: Object, default: DEFAULT_RECT })
  game.settings.register(MODULE_ID, 'volume', {
    name: 'Stage volume',
    hint: 'How loud performances on the Stage play on your screen. Each player sets their own.',
    scope: 'client', config: true, type: Number, range: { min: 0, max: 100, step: 5 }, default: 80,
    onChange: () => changed('volume')
  })
  game.settings.register(MODULE_ID, 'duckDepth', {
    name: 'Jukebox level during a performance',
    hint: 'While a routine with "Lower the Jukebox" plays, the Jukebox music drops to this percent of its volume on every screen. 100 leaves it alone.',
    scope: 'world', config: true, type: Number, range: { min: 0, max: 100, step: 5 }, default: 20,
    onChange: () => changed('volume')
  })
}

const get = (k, d) => { try { return game.settings.get(MODULE_ID, k) ?? d } catch { return d } }
export const serverNow = () => Number(game.time?.serverTime) || Date.now()
export const randomId = () => foundry.utils?.randomID?.() ?? Math.random().toString(36).slice(2, 12)

export const show = () => get('show', { active: false })
export const library = () => (get('library', { items: [] })?.items ?? [])

export async function saveShow (next) {
  if (!game.user.isGM) return
  await game.settings.set(MODULE_ID, 'show', next)
}

/** Change the show on stage: fn gets a copy to edit, or returns a new object. */
export async function updateShow (fn) {
  const cur = foundry.utils.deepClone(show())
  if (!cur?.active) return
  const out = fn(cur) ?? cur
  await saveShow(out)
}

export async function saveLibrary (items) {
  await game.settings.set(MODULE_ID, 'library', { items })
}

export async function upsertRoutine (item) {
  const items = library().slice()
  const i = items.findIndex(x => x.id === item.id)
  if (i >= 0) items[i] = item
  else items.push(item)
  await saveLibrary(items)
  return item
}

export async function deleteRoutine (id) {
  await saveLibrary(library().filter(x => x.id !== id))
}

/** A routine as it goes on stage (or into the GM's "just me" preview). */
export function showFromRoutine (r, { rect } = {}) {
  const actor = r.performerId ? game.actors?.get(r.performerId) : null
  return {
    id: randomId(),
    active: true,
    routineId: r.id ?? null,
    title: r.title || 'Performance',
    performer: actor ? { id: actor.id, name: actor.name, img: actor.img } : (r.performerName ? { id: null, name: r.performerName, img: null } : null),
    src: r.src,
    cuts: r.cuts ?? [],
    loop: !!r.loop,
    duck: r.duck !== false,
    volume: Number.isFinite(Number(r.volume)) ? Number(r.volume) : 100,
    play: { playing: true, at: serverNow() + LEAD_IN_MS, pos: 0 },
    rect: rect ?? get('lastRect', DEFAULT_RECT),
    bloom: false,
    showTag: true
  }
}

export async function startRoutine (r) {
  if (!game.user.isGM) return
  if (!r?.src) return ui.notifications.warn('Stage: this routine has no video yet.')
  await saveShow(showFromRoutine(r))
}

export async function closeShow () {
  if (show()?.active) await saveShow({ active: false })
}

/* Clock edits, shared by the live show and the local preview (they take and return a show object). */

export function clockToggle (s, now = serverNow()) {
  const pos = showTimeNow(s.play, now)
  s.play = s.play?.playing ? { playing: false, at: now, pos } : { playing: true, at: now, pos }
  return s
}

export function clockSet (s, pos, now = serverNow()) {
  s.play = { playing: !!s.play?.playing, at: now, pos: Math.max(0, pos) }
  return s
}

export function clockJumpCut (s, index, duration, now = serverNow()) {
  return clockSet(s, cutStart(index, s.cuts, duration), now)
}

export const rememberRect = (rect) => game.user.isGM && game.settings.set(MODULE_ID, 'lastRect', rect)
