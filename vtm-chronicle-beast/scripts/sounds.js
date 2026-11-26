// The Beast, heard. Each step up the Hunger track has its own sound, getting worse as it climbs: a stomach rumble, a guttural growl, an animal snarl, then
// a roar on the way to 5. At Hunger 5 (or in Frenzy) a real heartbeat loops on that player's own client until it drops. When Hunger goes down (which
// always means feeding) the player hears a bite and two pulls of blood. Every clip is a trimmed public-domain or freely licensed recording: see sounds/CREDITS.md.
//
// Volume follows the suite's UI sound volume (vtm-chronicle-core) and Foundry's interface volume, and each player can switch the sounds off in their own
// settings. Ambiance's music muffle asks ownsHeartbeat() before drawing its own heartbeat, so there is only ever one.

import { MODULE_ID } from './actor.js'

const CORE_ID = 'vtm-chronicle-core'
const path = (f) => `modules/${MODULE_ID}/sounds/${f}`

/** The clip for reaching each Hunger level, and how loud it sits relative to the others. Hunger 1 reuses the stomach, a touch quieter. */
const RISE = {
  1: { src: path('hunger-up-2.ogg'), gain: 0.4 },
  2: { src: path('hunger-up-2.ogg'), gain: 0.55 },
  3: { src: path('hunger-up-3.ogg'), gain: 0.7 },
  4: { src: path('hunger-up-4.ogg'), gain: 0.85 },
  5: { src: path('hunger-up-5.ogg'), gain: 1 }
}
const FALL = { src: path('hunger-down.ogg'), gain: 0.75 }
const HEARTBEAT = { src: path('heartbeat-loop.ogg'), gain: 0.55 }
/** How long the roar runs before the heartbeat takes over, and how fast the heart goes in Frenzy. */
const ROAR_MS = 3200
const FRENZY_RATE = 1.45

let ctx = null
let master = null
const buffers = new Map()

export const soundsOn = () => { try { return game.settings.get(MODULE_ID, 'hungerSounds') !== false } catch { return true } }

function volume () {
  let v
  try { v = Number(game.settings.get(CORE_ID, 'uiSoundVolume') ?? 0.4) } catch { v = 0.4 }
  try { v *= game.settings.get('core', 'globalInterfaceVolume') ?? 1 } catch { /* older core */ }
  return Math.min(1, v * 2)
}

function audio () {
  if (ctx) return ctx
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  ctx = new AC()
  master = ctx.createGain()
  master.connect(ctx.destination)
  // Browsers start audio suspended until the player interacts with the page.
  const wake = () => { if (ctx.state === 'suspended') ctx.resume().catch(() => {}) }
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, wake, { passive: true })
  return ctx
}

async function load (src) {
  if (buffers.has(src)) return buffers.get(src)
  const p = fetch(src).then(r => { if (!r.ok) throw new Error(`${r.status} ${src}`); return r.arrayBuffer() }).then(b => audio().decodeAudioData(b))
  buffers.set(src, p)
  p.catch(() => buffers.delete(src))
  return p
}

async function play ({ src, gain }) {
  const vol = volume() * gain
  if (!soundsOn() || !(vol > 0.001)) return
  const ac = audio()
  if (!ac) return
  if (ac.state === 'suspended') ac.resume().catch(() => {})
  try {
    const buf = await load(src)
    const s = ac.createBufferSource()
    const g = ac.createGain()
    s.buffer = buf
    g.gain.value = Math.min(1, vol)
    s.connect(g).connect(master)
    s.start()
  } catch (err) {
    console.warn(`${MODULE_ID} | could not play ${src}`, err)
    game.modules.get(CORE_ID)?.api?.ui?.sound?.('notify')
  }
}

/* ---------------- the Hunger 5 heartbeat ---------------- */

const beat = { source: null, gain: null, wanted: false, rate: 1, timer: null }

async function startHeartbeat (rate, delay) {
  clearTimeout(beat.timer)
  beat.wanted = true
  if (beat.source) { beat.source.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.4); beat.rate = rate; return }
  beat.timer = setTimeout(async () => {
    const ac = audio()
    if (!ac || !beat.wanted || beat.source) return
    let buf
    try { buf = await load(HEARTBEAT.src) } catch (err) { console.warn(`${MODULE_ID} | heartbeat unavailable`, err); return }
    if (!beat.wanted || beat.source) return
    const s = ac.createBufferSource()
    const g = ac.createGain()
    s.buffer = buf
    s.loop = true
    s.playbackRate.value = rate
    g.gain.setValueAtTime(0.0001, ac.currentTime)
    g.gain.linearRampToValueAtTime(Math.min(1, volume() * HEARTBEAT.gain), ac.currentTime + 1.5)
    s.connect(g).connect(master)
    s.start()
    Object.assign(beat, { source: s, gain: g, rate })
  }, delay)
}

function stopHeartbeat () {
  clearTimeout(beat.timer)
  beat.wanted = false
  const { source, gain } = beat
  beat.source = beat.gain = null
  if (!source) return
  const t = ctx.currentTime
  gain.gain.cancelScheduledValues(t)
  gain.gain.setValueAtTime(gain.gain.value, t)
  gain.gain.linearRampToValueAtTime(0.0001, t + 1.2)
  source.stop(t + 1.3)
}

/** Ambiance (and anything else) asks this before drawing its own heartbeat. */
export const ownsHeartbeat = () => soundsOn()

/* ---------------- what refreshScreen calls ---------------- */

/**
 * Called on every redraw for the followed Kindred (or null). `from` is the last Hunger this client showed, null on the first draw.
 * One-shots play only on a real change; the heartbeat just follows the current state, so a player who logs in at Hunger 5 hears it at once.
 */
export function hungerSounds (b, from) {
  // The GM drives many Kindred at once, so the Beast is only heard by the player whose character it is.
  if (!b || !soundsOn() || game.user.isGM) return stopHeartbeat()
  let roared = false
  if (from !== null && from !== undefined && b.hunger !== from) {
    if (b.hunger > from) { play(RISE[b.hunger] ?? RISE[5]); roared = b.hunger >= 5 } else play(FALL)
  }
  if (b.hunger >= 5 || b.frenzy) startHeartbeat(b.frenzy ? FRENZY_RATE : 1, roared ? ROAR_MS : 0)
  else stopHeartbeat()
}

/** Re-apply after a settings change. */
export function resetSounds () { stopHeartbeat() }
