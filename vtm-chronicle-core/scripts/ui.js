/**
 * Chronicle UI — the shared look-and-feel runtime for the VtM Chronicle Suite.
 *
 * styles/chronicle-ui.css holds the tokens and components; this file holds
 * the per-player settings that drive them (accent, glass level, reduced
 * motion, UI sounds), a tiny synthesized sound kit, and glass toasts.
 *
 * Exposed as game.modules.get('vtm-chronicle-core').api.ui:
 *   ui.sound(name, { volume })   play a UI cue: tap, open, close, notify,
 *                                message, success, error, alert, heartbeat
 *   ui.toast(text, { title, tone, icon, duration, sound })
 *                                tone: accent | success | warn | danger | info
 *   ui.accent()                  current preset name
 *   ui.reducedMotion()           true if the player (or their OS) wants less motion
 *   ui.cssVar(name)              read a --vtmc- token's computed value
 *   ui.SOUNDS, ui.ACCENTS        the names above
 *   Hook 'vtm-chronicle-core.themeChanged' (detail: { accent, glass, reduceMotion })
 *
 * Every cue is synthesized with WebAudio at play time: no audio files, no
 * licensing questions, and nothing to download.
 */

const SUITE_ID = 'vtm-chronicle-core'
export const THEME_HOOK = `${SUITE_ID}.themeChanged`
export const ACCENTS = ['blood', 'gold', 'violet', 'cyan', 'ember']
export const SOUNDS = ['tap', 'open', 'close', 'notify', 'message', 'success', 'error', 'alert', 'heartbeat']

/* ---------- Settings ---------- */

function setting (key) {
  try { return game.settings.get(SUITE_ID, key) } catch { return undefined }
}

function applyTheme () {
  const body = document.body
  if (!body) return
  const accent = setting('uiAccent') || 'blood'
  const glass = setting('uiGlass') || 'high'
  const reduce = !!setting('uiReduceMotion')
  if (accent === 'blood') delete body.dataset.vtmcAccent
  else body.dataset.vtmcAccent = accent
  body.dataset.vtmcGlass = glass
  body.classList.toggle('vtmc-reduce-motion', reduce)
  body.classList.add('vtmc-ui')
  Hooks.callAll(THEME_HOOK, { accent, glass, reduceMotion: reduce })
}

export function registerUiSettings () {
  const L = (k) => `${SUITE_ID}.settings.${k}`

  game.settings.register(SUITE_ID, 'uiAccent', {
    name: L('UiAccent.Name'),
    hint: L('UiAccent.Hint'),
    scope: 'client',
    config: true,
    type: String,
    choices: Object.fromEntries(ACCENTS.map((a) => [a, L(`UiAccent.${a}`)])),
    default: 'blood',
    onChange: applyTheme
  })

  game.settings.register(SUITE_ID, 'uiGlass', {
    name: L('UiGlass.Name'),
    hint: L('UiGlass.Hint'),
    scope: 'client',
    config: true,
    type: String,
    choices: { high: L('UiGlass.high'), low: L('UiGlass.low'), off: L('UiGlass.off') },
    default: 'high',
    onChange: applyTheme
  })

  game.settings.register(SUITE_ID, 'uiReduceMotion', {
    name: L('UiReduceMotion.Name'),
    hint: L('UiReduceMotion.Hint'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: false,
    onChange: applyTheme
  })

  game.settings.register(SUITE_ID, 'uiSoundVolume', {
    name: L('UiSoundVolume.Name'),
    hint: L('UiSoundVolume.Hint'),
    scope: 'client',
    config: true,
    type: Number,
    range: { min: 0, max: 1, step: 0.05 },
    default: 0.4
  })

  applyTheme()
}

/* ---------- Sound kit ---------- */

let ctx = null
let master = null

function audio () {
  if (ctx) return ctx
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext
  if (!AC) return null
  ctx = new AC()
  master = ctx.createGain()
  master.connect(ctx.destination)
  return ctx
}

// Browsers keep audio suspended until the first click; wake it then.
function unlockOnGesture () {
  const wake = () => { if (ctx?.state === 'suspended') ctx.resume().catch(() => {}) }
  window.addEventListener('pointerdown', wake, { capture: true })
  window.addEventListener('keydown', wake, { capture: true })
}

function tone (t0, { freq = 440, to = null, type = 'sine', dur = 0.12, gain = 0.2, attack = 0.005, filter = null }) {
  const osc = ctx.createOscillator()
  const g = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  if (to) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(gain, t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  let node = osc
  if (filter) {
    const f = ctx.createBiquadFilter()
    f.type = 'lowpass'
    f.frequency.value = filter
    osc.connect(f)
    node = f
  }
  node.connect(g).connect(master)
  osc.start(t0)
  osc.stop(t0 + dur + 0.05)
}

function noise (t0, { dur = 0.18, gain = 0.06, from = 600, to = 3200, q = 0.8 }) {
  const len = Math.ceil(ctx.sampleRate * dur)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
  const src = ctx.createBufferSource()
  src.buffer = buf
  const f = ctx.createBiquadFilter()
  f.type = 'bandpass'
  f.Q.value = q
  f.frequency.setValueAtTime(from, t0)
  f.frequency.exponentialRampToValueAtTime(to, t0 + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(gain, t0 + dur * 0.3)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  src.connect(f).connect(g).connect(master)
  src.start(t0)
  src.stop(t0 + dur + 0.02)
}

const RECIPES = {
  tap: (t) => tone(t, { freq: 1400, to: 900, dur: 0.05, gain: 0.08, type: 'triangle' }),
  open: (t) => {
    noise(t, { dur: 0.22, gain: 0.05, from: 500, to: 2600 })
    tone(t + 0.02, { freq: 520, to: 780, dur: 0.16, gain: 0.08, type: 'triangle', filter: 2400 })
  },
  close: (t) => {
    noise(t, { dur: 0.18, gain: 0.04, from: 2400, to: 500 })
    tone(t, { freq: 700, to: 420, dur: 0.14, gain: 0.07, type: 'triangle', filter: 2000 })
  },
  notify: (t) => {
    tone(t, { freq: 1318.5, dur: 0.35, gain: 0.09 })
    tone(t + 0.09, { freq: 1975.5, dur: 0.5, gain: 0.07 })
  },
  message: (t) => {
    tone(t, { freq: 660, to: 990, dur: 0.09, gain: 0.1 })
    tone(t + 0.07, { freq: 990, to: 1320, dur: 0.12, gain: 0.07 })
  },
  success: (t) => {
    tone(t, { freq: 659.3, dur: 0.18, gain: 0.08, type: 'triangle' })
    tone(t + 0.08, { freq: 830.6, dur: 0.18, gain: 0.08, type: 'triangle' })
    tone(t + 0.16, { freq: 987.8, dur: 0.32, gain: 0.08, type: 'triangle' })
  },
  error: (t) => {
    tone(t, { freq: 180, dur: 0.16, gain: 0.1, type: 'sawtooth', filter: 900 })
    tone(t + 0.13, { freq: 150, dur: 0.22, gain: 0.1, type: 'sawtooth', filter: 800 })
  },
  // Low, uneasy minor-second swell: Masquerade breaches, frenzy, danger.
  alert: (t) => {
    tone(t, { freq: 110, dur: 0.9, gain: 0.12, type: 'sawtooth', attack: 0.12, filter: 700 })
    tone(t, { freq: 116.5, dur: 0.9, gain: 0.1, type: 'sawtooth', attack: 0.12, filter: 700 })
    tone(t + 0.05, { freq: 1760, to: 1500, dur: 0.6, gain: 0.025, attack: 0.2 })
  },
  heartbeat: (t) => {
    tone(t, { freq: 70, to: 45, dur: 0.16, gain: 0.35 })
    tone(t + 0.22, { freq: 64, to: 42, dur: 0.2, gain: 0.25 })
  }
}

let lastPlay = 0
export function sound (name, { volume = 1 } = {}) {
  const recipe = RECIPES[name]
  if (!recipe) return
  let vol = Number(setting('uiSoundVolume') ?? 0.4) * volume
  try { vol *= game.settings.get('core', 'globalInterfaceVolume') ?? 1 } catch { /* older core */ }
  if (!(vol > 0.001)) return
  // Avoid machine-gunning when several modules react to one event.
  const now = performance.now()
  if (name === 'tap' && now - lastPlay < 40) return
  lastPlay = now
  const ac = audio()
  if (!ac || ac.state === 'closed') return
  if (ac.state === 'suspended') ac.resume().catch(() => {})
  master.gain.value = Math.min(1, vol)
  try { recipe(ac.currentTime + 0.01) } catch (err) { console.warn(`${SUITE_ID} | sound "${name}" failed`, err) }
}

/* ---------- Toasts ---------- */

const TONE_ICONS = { accent: 'fa-solid fa-droplet', success: 'fa-solid fa-check', warn: 'fa-solid fa-triangle-exclamation', danger: 'fa-solid fa-skull', info: 'fa-solid fa-circle-info' }
const TONE_SOUNDS = { accent: 'notify', success: 'success', warn: 'notify', danger: 'alert', info: 'notify' }

function toastHost () {
  let host = document.getElementById('vtmc-toasts')
  if (!host) {
    host = document.createElement('div')
    host.id = 'vtmc-toasts'
    host.setAttribute('role', 'status')
    host.setAttribute('aria-live', 'polite')
    document.body.appendChild(host)
  }
  return host
}

export function toast (text, { title = '', tone = 'accent', icon = null, duration = 4200, sound: cue = undefined } = {}) {
  const el = document.createElement('div')
  el.className = 'vtmc-toast'
  el.dataset.tone = tone
  const i = document.createElement('i')
  i.className = icon || TONE_ICONS[tone] || TONE_ICONS.accent
  const body = document.createElement('div')
  if (title) {
    const t = document.createElement('span')
    t.className = 'vtmc-toast-title'
    t.textContent = title
    body.appendChild(t)
  }
  body.appendChild(document.createTextNode(text))
  el.append(i, body)
  const host = toastHost()
  host.appendChild(el)
  while (host.children.length > 4) host.firstElementChild.remove()

  const dismiss = () => {
    if (el.classList.contains('is-leaving')) return
    el.classList.add('is-leaving')
    setTimeout(() => el.remove(), 260)
  }
  el.addEventListener('click', dismiss)
  if (duration > 0) setTimeout(dismiss, duration)
  if (cue !== false) sound(cue || TONE_SOUNDS[tone] || 'notify')
  return { element: el, dismiss }
}

/* ---------- Helpers ---------- */

export function reducedMotion () {
  return !!setting('uiReduceMotion') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

export function cssVar (name) {
  const key = name.startsWith('--') ? name : `--vtmc-${name}`
  return getComputedStyle(document.body).getPropertyValue(key).trim()
}

export const ChronicleUI = {
  sound,
  toast,
  reducedMotion,
  cssVar,
  accent: () => setting('uiAccent') || 'blood',
  apply: applyTheme,
  SOUNDS,
  ACCENTS,
  THEME_HOOK
}

unlockOnGesture()

// Windows that opt into the shared frame also get the shared open/close cue.
// Set options.vtmcSilent on an app to opt out.
Hooks.on('renderApplicationV2', (app, element, context, options) => {
  if (!options?.isFirstRender || app.options?.vtmcSilent) return
  if (app.options?.classes?.includes('vtmc-window')) sound('open')
})
Hooks.on('closeApplicationV2', (app) => {
  if (app.options?.vtmcSilent) return
  if (app.options?.classes?.includes('vtmc-window')) sound('close')
})
