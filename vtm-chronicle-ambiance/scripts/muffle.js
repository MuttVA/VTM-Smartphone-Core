/**
 * VtM Chronicle Suite — Ambiance: the Beast muffles the music
 *
 * When the Kindred a player is "being" reaches Hunger 5 or goes into
 * Frenzy, that player's music goes far away: the Jukebox drops to a
 * fraction of their own volume, the ambient bed (a real Foundry sound, so
 * WebAudio can reach it) is low-passed until it's a dull thud through a
 * wall, a slow heartbeat sits under it all, and the Jukebox window blurs
 * red. It lifts the moment Hunger drops or the Frenzy ends.
 *
 * Only that player's own computer changes. Everyone else at the table
 * still hears the song as normal; the GM is never muffled.
 *
 * Why the Jukebox is quieter rather than filtered: its audio comes from a
 * YouTube iframe, and browsers never let a page reach into another site's
 * audio, so a true low-pass on it is impossible. So the muffle is built
 * from what CAN be done: the music drops further, a low "through the wall"
 * rumble sits under it, and every heartbeat briefly pushes the music down
 * (like a sidechain pump), so the pulse bleeds through the song instead of
 * sitting politely beside it. Together that reads as muffled.
 *
 * "Being" follows the same rule as vtm-chronicle-beast: a Kindred token
 * the player controls and owns first, then their assigned character. This
 * file reads the two wod5e fields directly (system.hunger.value,
 * system.frenzyActive), so it works with or without the Beast module.
 */

import { MODULE_ID } from './mood-data.js'
import { setJukeboxVolumeScale, getNowPlaying, isLocallyMuted, isLocallyPaused } from './jukebox-data.js'

export const MUFFLE_HOOK = `${MODULE_ID}.muffleChanged`

const VOLUME_SCALE = { hunger: 0.28, frenzy: 0.16 }
const BED_CUTOFF_HZ = { hunger: 520, frenzy: 320 }
const BEAT_MS = { hunger: 1050, frenzy: 640 }
const RAMP_MS = 1400
// How far each heartbeat pushes the music down, and for how long.
const PUMP_DEPTH = { hunger: 0.45, frenzy: 0.3 }
const PUMP_MS = 260
// The "through the wall" rumble: low-passed brown noise, relative to the listener's own volume.
const RUMBLE_HZ = { hunger: 160, frenzy: 120 }
const RUMBLE_LEVEL = { hunger: 0.05, frenzy: 0.08 }
const HEARTBEAT_GAIN = { hunger: 0.75, frenzy: 0.95 }

let state = { on: false, reason: '', actorName: '' }
let currentScale = 1
let rampTimer = null
let beatTimer = null
let audioCtx = null
let rumble = null
let pumpTimer = null
let targetScale = 1

export function muffleState () {
  return state
}

function isKindred (actor) {
  if (!actor) return false
  if (actor.type === 'vampire') return true
  return actor.type === 'spc' && actor.system?.spcType === 'vampire'
}

function followedKindred () {
  const controlled = canvas?.tokens?.controlled?.map(t => t.actor).find(a => isKindred(a) && a.isOwner)
  if (controlled) return controlled
  const ch = game.user.character
  return isKindred(ch) ? ch : null
}

function setting (key, fallback) {
  try { return game.settings.get(MODULE_ID, key) } catch { return fallback }
}

function compute () {
  const off = { on: false, reason: '', actorName: '' }
  if (game.user.isGM || !setting('muffleOnHunger', true)) return off
  const actor = followedKindred()
  if (!actor || actor.flags?.['vtm-chronicle-core']?.keptOut) return off // Core 0.9.0: kept out of the Chronicle
  if (actor.system?.frenzyActive) return { on: true, reason: 'frenzy', actorName: actor.name }
  if (Number(actor.system?.hunger?.value ?? 0) >= 5) return { on: true, reason: 'hunger', actorName: actor.name }
  return off
}

// ------------------------------------------------------------- the effects

function rampVolumeTo (target) {
  targetScale = target
  if (rampTimer) clearInterval(rampTimer)
  const start = currentScale
  const began = performance.now()
  rampTimer = setInterval(() => {
    const t = Math.min(1, (performance.now() - began) / RAMP_MS)
    currentScale = start + (target - start) * t
    setJukeboxVolumeScale(currentScale)
    if (t >= 1) { clearInterval(rampTimer); rampTimer = null }
  }, 60)
}

/** Low-passes (or clears) every playing sound of the Ambiance playlist on THIS client. Foundry's Sound#applyEffects takes plain WebAudio nodes. */
function applyBedFilter () {
  // Found, never created: a player can't create the playlist, and there's nothing to filter until the GM has played a mood.
  const playlist = game.playlists?.find(p => p.getFlag(MODULE_ID, 'managed') === true)
  for (const ps of playlist?.sounds ?? []) {
    const sound = ps.sound
    if (!sound || typeof sound.applyEffects !== 'function') continue
    try {
      if (state.on && sound.context?.createBiquadFilter) {
        const filter = sound.context.createBiquadFilter()
        filter.type = 'lowpass'
        filter.frequency.value = BED_CUTOFF_HZ[state.reason] ?? 500
        filter.Q.value = 0.7
        sound.applyEffects([filter])
      } else {
        sound.applyEffects([])
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | could not filter the ambient bed`, err)
    }
  }
}

function heartbeatVolume () {
  const base = Number(setting('jukeboxVolume', 70)) / 100
  return Math.max(0.08, Math.min(0.85, base * (HEARTBEAT_GAIN[state.reason] ?? 0.75)))
}

function context () {
  audioCtx ??= new (window.AudioContext || window.webkitAudioContext)()
  if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})
  return audioCtx
}

/** Each beat ducks the music for a moment, so the heartbeat pushes through it. Skipped mid-ramp. */
function pump () {
  if (rampTimer || !state.on) return
  const depth = PUMP_DEPTH[state.reason] ?? 0.45
  setJukeboxVolumeScale(targetScale * depth)
  if (pumpTimer) clearTimeout(pumpTimer)
  pumpTimer = setTimeout(() => { pumpTimer = null; if (!rampTimer) setJukeboxVolumeScale(currentScale) }, PUMP_MS)
}

/** Low, muffled room-tone under the music while the Beast is close. Synthesized brown noise; no file. */
function startRumble () {
  stopRumble()
  try {
    const ctx = context()
    const seconds = 3
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let last = 0
    for (let i = 0; i < data.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02
      data[i] = last * 3.5
    }
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = RUMBLE_HZ[state.reason] ?? 150
    const gain = ctx.createGain()
    const base = Number(setting('jukeboxVolume', 70)) / 100
    const level = Math.max(0.01, base * (RUMBLE_LEVEL[state.reason] ?? 0.05))
    gain.gain.setValueAtTime(0.0001, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(level, ctx.currentTime + RAMP_MS / 1000)
    source.connect(filter).connect(gain).connect(ctx.destination)
    source.start()
    rumble = { source, gain }
  } catch { rumble = null }
}

function stopRumble () {
  if (!rumble) return
  const { source, gain } = rumble
  rumble = null
  try {
    const t = audioCtx.currentTime
    gain.gain.cancelScheduledValues(t)
    gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.8)
    source.stop(t + 0.9)
  } catch { /* already gone */ }
}

/** One "lub-dub": two short, low sine thumps. Synthesized, so there's no file to ship. */
function thump () {
  try {
    context()
    const peak = heartbeatVolume()
    const beat = (at, freq, gain) => {
      const osc = audioCtx.createOscillator()
      const g = audioCtx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, at)
      osc.frequency.exponentialRampToValueAtTime(freq * 0.6, at + 0.14)
      g.gain.setValueAtTime(0.0001, at)
      g.gain.exponentialRampToValueAtTime(gain, at + 0.015)
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.2)
      osc.connect(g).connect(audioCtx.destination)
      osc.start(at)
      osc.stop(at + 0.22)
    }
    const t = audioCtx.currentTime + 0.02
    beat(t, 62, peak)
    beat(t + 0.24, 52, peak * 0.7)
  } catch { /* no WebAudio here: the heartbeat is just skipped */ }
}

function somethingIsPlaying () {
  // A Jukebox this person muted or paused for themselves doesn't count as "playing" for them.
  if (getNowPlaying().isPlaying && !isLocallyMuted() && !isLocallyPaused()) return true
  try { return !!game.settings.get(MODULE_ID, 'currentMood') } catch { return false }
}

function startHeartbeat () {
  stopHeartbeat()
  const heartbeatOn = setting('muffleHeartbeat', true)
  // The Beast module plays its own recorded heartbeat loop at Hunger 5 and in Frenzy; never stack a second one on top.
  // The music still pulses to the same tempo, so it feels pushed around by that heartbeat too.
  let beastOwns = false
  try { beastOwns = !!game.modules.get('vtm-chronicle-beast')?.api?.ownsHeartbeat?.() } catch { /* older Beast: no such call */ }
  beatTimer = setInterval(() => {
    // The rumble follows the music: it comes in when something starts and goes when it stops.
    if (!somethingIsPlaying()) { stopRumble(); return }
    if (!rumble) startRumble()
    pump()
    if (heartbeatOn && !beastOwns) thump()
  }, BEAT_MS[state.reason] ?? 1000)
}

function stopHeartbeat () {
  if (beatTimer) clearInterval(beatTimer)
  beatTimer = null
}

function apply () {
  rampVolumeTo(state.on ? (VOLUME_SCALE[state.reason] ?? 0.28) : 1)
  applyBedFilter()
  if (state.on) { startHeartbeat(); if (somethingIsPlaying()) startRumble(); else stopRumble() } else { stopHeartbeat(); stopRumble() }
}

const HEADS_UP = {
  hunger: 'The Beast is close. The music sounds far away.',
  frenzy: 'The Beast has you. The music is drowned out.'
}

/** Re-checks whether this client should be muffled, and changes things only if the answer (or its reason) changed. */
export function refreshMuffle () {
  const next = compute()
  if (next.on === state.on && next.reason === state.reason) return
  const wasReason = state.reason
  state = next
  apply()
  // A heads-up so a sudden drop in the music reads as the Beast, not as the Jukebox cutting out.
  if (state.on && state.reason !== wasReason && somethingIsPlaying()) ui.notifications?.info(HEADS_UP[state.reason] ?? HEADS_UP.hunger)
  Hooks.callAll(MUFFLE_HOOK, state)
}

export function initMuffle () {
  const soon = () => setTimeout(refreshMuffle, 50)
  Hooks.on('updateActor', (actor, change) => {
    if (!foundry.utils.hasProperty(change, 'system.hunger') && !foundry.utils.hasProperty(change, 'system.frenzyActive')) return
    soon()
  })
  Hooks.on('controlToken', soon)
  Hooks.on('updateUser', (user) => { if (user.id === game.user.id) soon() })
  Hooks.on('canvasReady', soon)
  // A newly started bed sound has no filter yet; give Foundry a beat to create it, then filter it too.
  Hooks.on('updatePlaylistSound', () => { if (state.on) setTimeout(applyBedFilter, 400) })
  refreshMuffle()
}

/** Settings changes (the world switch, the heartbeat switch) re-apply from scratch. */
export function reapplyMuffle () {
  state = { on: false, reason: '', actorName: '' }
  stopHeartbeat()
  stopRumble()
  refreshMuffle()
  if (!state.on) { rampVolumeTo(1); applyBedFilter() }
}
