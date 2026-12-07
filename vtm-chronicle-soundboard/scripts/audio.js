// What every client actually hears. One Web Audio graph per screen: one-shots are fire-and-forget buffer sources, loops are kept by pad id so a
// later message (or the shared loop list changing) can fade them out. Volume is the player's own Soundboard volume times each pad's level.
// While a pad marked "duck the music" plays, the Jukebox is asked to drop under it through a plain hook, so neither module imports the other.

export const MODULE_ID = 'vtm-chronicle-soundboard'
export const DUCK_HOOK = `${MODULE_ID}.duck`
const DUCK_DEPTH = 0.3

let ctx = null
let master = null
const buffers = new Map()
/** Sounds playing on this screen: key -> { source, gain, padId, loop }. A one-shot's key is its instance id, a loop's is `loop:<padId>`. */
const playing = new Map()
const ducks = new Set()

export function clientVolume () {
  try { return Math.max(0, Math.min(1, Number(game.settings.get(MODULE_ID, 'volume')) / 100)) } catch { return 0.8 }
}

function audio () {
  if (ctx) return ctx
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  ctx = new AC()
  master = ctx.createGain()
  master.gain.value = clientVolume()
  master.connect(ctx.destination)
  // Browsers keep audio suspended until the person clicks or types once on the page.
  const wake = () => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}) }
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, wake, { passive: true })
  return ctx
}

export function applyClientVolume () {
  if (master) master.gain.setTargetAtTime(clientVolume(), ctx.currentTime, 0.05)
}

/** Data-relative paths ("assets/Sound Clips/x.ogg", "modules/…") need Foundry's route prefix when the world runs under one. */
function url (src) {
  if (/^(https?:|blob:|data:)/.test(src)) return src
  try { return foundry.utils.getRoute(src) } catch { return src }
}

export function load (src) {
  if (buffers.has(src)) return buffers.get(src)
  const p = fetch(url(src))
    .then(r => { if (!r.ok) throw new Error(`${r.status} ${src}`); return r.arrayBuffer() })
    .then(b => audio().decodeAudioData(b))
  buffers.set(src, p)
  p.catch(() => buffers.delete(src))
  return p
}

function changed () { Hooks.callAll(`${MODULE_ID}.playing`) }

function duck (key, on) {
  const before = ducks.size
  if (on) ducks.add(key); else ducks.delete(key)
  if (!before !== !ducks.size) Hooks.callAll(DUCK_HOOK, ducks.size ? DUCK_DEPTH : 1)
}

/**
 * Play one clip on this screen. `key` names it so it can be stopped; a loop with the same key already playing is left alone.
 * Returns the clip's length in seconds (0 when it couldn't play).
 */
export async function playLocal ({ key, src, padId = null, volume = 1, loop = false, duck: ducking = false, fade = 0 }) {
  if (!src) return 0
  if (loop && playing.has(key)) return 0
  const ac = audio()
  if (!ac) return 0
  if (ac.state === 'suspended') ac.resume().catch(() => {})
  let buf
  try { buf = await load(src) } catch (err) {
    console.warn(`${MODULE_ID} | could not play ${src}`, err)
    if (game.user.isGM) ui.notifications.warn(`Soundboard: couldn't load ${src.split('/').pop()}. Is the file still there?`)
    return 0
  }
  if (loop && playing.has(key)) return 0
  const s = ac.createBufferSource()
  const g = ac.createGain()
  s.buffer = buf
  s.loop = loop
  const level = Math.max(0, Math.min(1.5, Number(volume) || 0))
  if (fade > 0) {
    g.gain.setValueAtTime(0.0001, ac.currentTime)
    g.gain.linearRampToValueAtTime(level, ac.currentTime + fade)
  } else g.gain.value = level
  s.connect(g).connect(master)
  s.start()
  playing.set(key, { source: s, gain: g, padId, loop })
  if (ducking) duck(key, true)
  s.onended = () => {
    if (playing.get(key)?.source === s) playing.delete(key)
    duck(key, false)
    changed()
  }
  changed()
  return buf.duration
}

/** Fade one sound out and stop it. */
export function stopLocal (key, fade = 0.5) {
  const p = playing.get(key)
  if (!p) return
  playing.delete(key)
  duck(key, false)
  const t = ctx.currentTime
  try {
    p.gain.gain.cancelScheduledValues(t)
    p.gain.gain.setValueAtTime(p.gain.gain.value, t)
    p.gain.gain.linearRampToValueAtTime(0.0001, t + fade)
    p.source.stop(t + fade + 0.05)
  } catch { /* already stopped */ }
  changed()
}

export function stopPadLocal (padId, fade) {
  for (const [key, p] of [...playing]) if (p.padId === padId) stopLocal(key, fade)
}

export function stopAllLocal (fade = 0.4) {
  for (const key of [...playing.keys()]) stopLocal(key, fade)
}

/** Loop keys playing on this screen. */
export const playingLoops = () => [...playing.keys()].filter(k => k.startsWith('loop:'))
/** Pad ids making sound on this screen right now. */
export const activePads = () => new Set([...playing.values()].map(p => p.padId).filter(Boolean))
