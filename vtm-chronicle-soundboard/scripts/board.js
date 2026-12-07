// The board's data and the table-wide calls. Everything the GM sets up lives in world settings (pads, categories, which loops are running,
// the auto cues); a one-shot travels over the module socket so it starts on every screen at once. Loops are state, not messages: the list
// of running loops is a world setting, so a player who reloads or joins late hears whatever is looping right now.

import { MODULE_ID, playLocal, stopLocal, stopPadLocal, stopAllLocal, playingLoops } from './audio.js'
import { starterBoard, starterCues } from './starter.js'

export const SOCKET = `module.${MODULE_ID}`

const get = (key, fallback) => { try { return game.settings.get(MODULE_ID, key) ?? fallback } catch { return fallback } }

export const board = () => {
  const b = get('board', null)
  return { cats: Array.isArray(b?.cats) ? b.cats : [], pads: Array.isArray(b?.pads) ? b.pads : [] }
}
export const loops = () => get('loops', {}) || {}
export const cues = () => get('cues', {}) || {}

export const saveBoard = (b) => game.settings.set(MODULE_ID, 'board', { cats: b.cats, pads: b.pads })
export const saveCues = (c) => game.settings.set(MODULE_ID, 'cues', c)
const saveLoops = (l) => game.settings.set(MODULE_ID, 'loops', l)

export const padById = (id) => board().pads.find(p => p.id === id) ?? null

/** Who hears a sound: null = everyone, otherwise these user ids. Every GM always hears it, so the Storyteller knows what went out. */
export function heardHere (users) {
  return !Array.isArray(users) || game.user.isGM || users.includes(game.user.id)
}

/** Users who own an actor, GM excluded: "only that character's player". */
export function ownersOf (actorId) {
  const actor = actorId ? game.actors?.get(actorId) : null
  if (!actor) return null
  return game.users.filter(u => !u.isGM && actor.testUserPermission(u, 'OWNER')).map(u => u.id)
}

const lastTake = new Map()
/** A random take from the pad's files, never the same one twice in a row. */
function pickFile (pad) {
  const files = (pad.files ?? []).filter(Boolean)
  if (files.length <= 1) return files[0] ?? null
  const options = files.filter(f => f !== lastTake.get(pad.id))
  const f = options[Math.floor(Math.random() * options.length)]
  lastTake.set(pad.id, f)
  return f
}

/**
 * Fire a pad for the table. A one-shot plays once (a random take if it has several files); a loop toggles on or off, or only turns on
 * when `start` is set (auto cues). `users` limits who hears it (null = everyone).
 */
export async function playPad (padId, { users = null, start = false } = {}) {
  if (!game.user.isGM) return
  const pad = padById(padId)
  if (!pad) return
  if (!pad.files?.length) return ui.notifications.info(`Soundboard: "${pad.name}" has no sound yet. Right-click it to add one.`)
  if (pad.loop) {
    const l = { ...loops() }
    if (l[padId]) { if (start) return; delete l[padId] } else l[padId] = { src: pickFile(pad), volume: pad.volume ?? 0.8, users }
    return saveLoops(l)
  }
  const msg = { op: 'shot', key: foundry.utils.randomID(), padId, src: pickFile(pad), volume: pad.volume ?? 0.8, duck: !!pad.duck, users }
  game.socket.emit(SOCKET, msg)
  return playLocal(msg)
}

/** Stop one pad everywhere. */
export async function stopPad (padId) {
  if (!game.user.isGM) return
  game.socket.emit(SOCKET, { op: 'stopPad', padId })
  stopPadLocal(padId)
  const l = { ...loops() }
  if (l[padId]) { delete l[padId]; await saveLoops(l) }
}

/** Silence: every sound on every screen, and every loop. */
export async function stopAll () {
  if (!game.user.isGM) return
  game.socket.emit(SOCKET, { op: 'stopAll' })
  stopAllLocal()
  if (Object.keys(loops()).length) await saveLoops({})
}

/** Bring this screen's loops in line with the shared list. Runs on load and whenever the list changes. */
export function reconcileLoops () {
  const want = loops()
  const keep = new Set()
  for (const [padId, l] of Object.entries(want)) {
    if (!l?.src || !heardHere(l.users)) continue
    keep.add(`loop:${padId}`)
    playLocal({ key: `loop:${padId}`, padId, src: l.src, volume: l.volume, loop: true, fade: 1.2 })
  }
  for (const key of playingLoops()) if (!keep.has(key)) stopLocal(key, 1.2)
}

export function onSocket (msg) {
  if (!msg?.op) return
  if (msg.op === 'shot' && heardHere(msg.users)) playLocal(msg)
  else if (msg.op === 'stopPad') stopPadLocal(msg.padId)
  else if (msg.op === 'stopAll') stopAllLocal()
}

/** First run on a world: lay out the starter kit once. The GM can change or delete any of it afterwards. */
export async function seed () {
  if (!game.user.isGM || get('seeded', false)) return
  const lead = game.users.activeGM
  if (lead && lead.id !== game.user.id) return
  const b = board()
  if (!b.pads.length) await saveBoard(starterBoard())
  if (!Object.keys(cues()).length) await saveCues(starterCues())
  await game.settings.set(MODULE_ID, 'seeded', true)
}

/** Put the starter kit back (adds any starter pad that is missing; leaves the GM's own pads alone). */
export async function restoreStarter () {
  const b = board()
  const s = starterBoard()
  for (const c of s.cats) if (!b.cats.some(x => x.id === c.id)) b.cats.push(c)
  for (const p of s.pads) if (!b.pads.some(x => x.id === p.id)) b.pads.push(p)
  await saveBoard(b)
}
