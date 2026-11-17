/**
 * VtM Chronicle Suite — Phone: the physical device (Phone 0.26+).
 *
 * Everything that makes the phone look like an object rather than a web
 * panel: built-in wallpapers (original CSS art, no image files), the
 * frame finish, icon styles, the designed default icons for the suite's own
 * apps, the battery and signal readouts, and the light/dark status-bar
 * tone picked from the wallpaper's brightness.
 */

const MODULE_ID = 'vtm-chronicle-phone'

// ------------------------------------------------------------- wallpapers

function skylineSVG () {
  // Deterministic "random" windows so every client draws the same city.
  let seed = 7
  const rand = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280 }
  const buildings = []
  const windows = []
  let x = 0
  while (x < 300) {
    const w = 18 + Math.floor(rand() * 34)
    const h = 120 + Math.floor(rand() * 260)
    const top = 640 - h
    buildings.push(`<rect x="${x}" y="${top}" width="${w}" height="${h}" fill="#07060b"/>`)
    for (let wy = top + 10; wy < 630; wy += 11) {
      for (let wx = x + 4; wx < x + w - 4; wx += 7) {
        if (rand() < 0.16) {
          const warm = rand() < 0.7
          windows.push(`<rect x="${wx}" y="${wy}" width="3" height="5" fill="${warm ? '#ffc46b' : '#9fd8ff'}" opacity="${(0.35 + rand() * 0.6).toFixed(2)}"/>`)
        }
      }
    }
    x += w + 1 + Math.floor(rand() * 3)
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 640" preserveAspectRatio="xMidYMax slice">
    <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0b0716"/><stop offset="0.55" stop-color="#2a1030"/><stop offset="0.85" stop-color="#6b1c2c"/><stop offset="1" stop-color="#2a0b14"/>
    </linearGradient>
    <radialGradient id="m" cx="0.72" cy="0.18" r="0.08"><stop offset="0" stop-color="#ffe9d6"/><stop offset="0.6" stop-color="#ffd2b0" stop-opacity="0.85"/><stop offset="1" stop-color="#ffb08a" stop-opacity="0"/></radialGradient></defs>
    <rect width="300" height="640" fill="url(#s)"/>
    <circle cx="252" cy="104" r="42" fill="url(#m)"/>
    <circle cx="252" cy="104" r="11" fill="#fff3e6"/>
    ${buildings.join('')}${windows.join('')}
  </svg>`
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}") center bottom / cover no-repeat`
}

const CRACK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 640"><g fill="none" stroke="#fff" stroke-linecap="round">
  <path d="M232 88 L201 140 L214 171 L176 236 L190 268 L151 341" stroke-width="1.1" opacity="0.55"/>
  <path d="M232 88 L268 112 L300 104" stroke-width="0.9" opacity="0.45"/>
  <path d="M232 88 L240 40 L229 0" stroke-width="0.9" opacity="0.45"/>
  <path d="M232 88 L282 70" stroke-width="0.7" opacity="0.4"/>
  <path d="M214 171 L252 196 L268 251" stroke-width="0.7" opacity="0.35"/>
  <path d="M176 236 L132 228 L96 246" stroke-width="0.7" opacity="0.35"/>
  <path d="M232 88 L209 76 L188 92" stroke-width="0.6" opacity="0.4"/>
  <circle cx="232" cy="88" r="6" stroke-width="0.8" opacity="0.5"/>
  <circle cx="232" cy="88" r="13" stroke-width="0.5" opacity="0.3"/>
</g></svg>`
export const CRACK_URL = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(CRACK_SVG)}")`

let skylineCache = null

/** Built-in wallpapers: id -> { label, css (a CSS background shorthand), tone }. */
export const WALLPAPERS = {
  nocturne: {
    label: 'Nocturne',
    tone: 'dark',
    css: () => [
      'radial-gradient(120% 70% at 80% 0%, rgba(160, 30, 52, 0.55), transparent 60%)',
      'radial-gradient(90% 60% at 0% 100%, rgba(70, 20, 90, 0.55), transparent 65%)',
      'radial-gradient(1px 1px at 22% 18%, #fff 50%, transparent 51%)',
      'radial-gradient(1px 1px at 64% 9%, #fff 50%, transparent 51%)',
      'radial-gradient(1.5px 1.5px at 41% 31%, rgba(255,255,255,0.8) 50%, transparent 51%)',
      'radial-gradient(1px 1px at 86% 26%, rgba(255,255,255,0.7) 50%, transparent 51%)',
      'linear-gradient(180deg, #120a12 0%, #1c0b14 50%, #07050a 100%)'
    ].join(', ')
  },
  city: {
    label: 'Night City',
    tone: 'dark',
    css: () => (skylineCache ??= skylineSVG())
  },
  rain: {
    label: 'Neon Rain',
    tone: 'dark',
    css: () => [
      'repeating-linear-gradient(105deg, transparent 0 9px, rgba(180, 220, 255, 0.07) 9px 10px, transparent 10px 23px)',
      'radial-gradient(60% 40% at 15% 75%, rgba(255, 40, 140, 0.45), transparent 70%)',
      'radial-gradient(55% 35% at 90% 60%, rgba(0, 200, 255, 0.35), transparent 70%)',
      'radial-gradient(40% 25% at 50% 95%, rgba(140, 60, 255, 0.4), transparent 70%)',
      'linear-gradient(180deg, #05060d 0%, #0b0d1e 60%, #140a1c 100%)'
    ].join(', ')
  },
  bloodmoon: {
    label: 'Blood Moon',
    tone: 'dark',
    css: () => [
      'radial-gradient(circle at 50% 28%, #ff6b5a 0 9%, #c2182b 13%, rgba(130, 10, 25, 0.55) 22%, transparent 42%)',
      'radial-gradient(120% 40% at 50% 100%, rgba(80, 0, 10, 0.8), transparent 70%)',
      'linear-gradient(180deg, #160306 0%, #0a0204 60%, #000 100%)'
    ].join(', ')
  },
  velvet: {
    label: 'Velvet',
    tone: 'dark',
    css: () => [
      'radial-gradient(140% 60% at -10% 20%, rgba(120, 30, 120, 0.7), transparent 55%)',
      'radial-gradient(120% 70% at 110% 60%, rgba(90, 10, 60, 0.75), transparent 55%)',
      'radial-gradient(90% 50% at 40% 110%, rgba(40, 10, 80, 0.85), transparent 60%)',
      'linear-gradient(160deg, #1a0718 0%, #0d0410 100%)'
    ].join(', ')
  },
  ember: {
    label: 'Embers',
    tone: 'dark',
    css: () => [
      'radial-gradient(circle at 20% 70%, rgba(255, 140, 40, 0.55) 0 3%, transparent 9%)',
      'radial-gradient(circle at 75% 40%, rgba(255, 90, 40, 0.45) 0 4%, transparent 11%)',
      'radial-gradient(circle at 55% 82%, rgba(255, 190, 90, 0.4) 0 2.5%, transparent 8%)',
      'radial-gradient(circle at 35% 25%, rgba(255, 70, 50, 0.35) 0 5%, transparent 13%)',
      'radial-gradient(circle at 85% 88%, rgba(255, 120, 60, 0.35) 0 6%, transparent 15%)',
      'radial-gradient(100% 60% at 50% 120%, rgba(160, 30, 10, 0.75), transparent 70%)',
      'linear-gradient(180deg, #0c0605 0%, #1a0906 100%)'
    ].join(', ')
  },
  tide: {
    label: 'Midnight Tide',
    tone: 'dark',
    css: () => [
      'radial-gradient(120% 60% at 100% 0%, rgba(40, 110, 200, 0.55), transparent 60%)',
      'radial-gradient(110% 60% at 0% 100%, rgba(20, 160, 170, 0.45), transparent 60%)',
      'radial-gradient(70% 40% at 30% 30%, rgba(90, 60, 200, 0.35), transparent 70%)',
      'linear-gradient(180deg, #050b18 0%, #04101c 100%)'
    ].join(', ')
  },
  obsidian: {
    label: 'Obsidian',
    tone: 'dark',
    css: () => [
      'linear-gradient(125deg, transparent 0 38%, rgba(255, 255, 255, 0.05) 46%, transparent 54%)',
      'radial-gradient(100% 70% at 50% 0%, #1d1c20, transparent 70%)',
      'linear-gradient(180deg, #0e0d10, #050506)'
    ].join(', ')
  },
  dawn: {
    label: 'False Dawn',
    tone: 'light',
    css: () => [
      'radial-gradient(120% 60% at 50% 110%, #ff9b7a 0%, transparent 60%)',
      'linear-gradient(180deg, #c9d6f2 0%, #e9c9d8 55%, #f6b8a0 100%)'
    ].join(', ')
  }
}

export const DEFAULT_WALLPAPER = 'builtin:nocturne'

/** The background for a saved wallpaper value: '' (default), 'builtin:<id>', or an image path. */
export function wallpaperBackground (value) {
  const v = value || DEFAULT_WALLPAPER
  if (v.startsWith('builtin:')) {
    const paper = WALLPAPERS[v.slice(8)] ?? WALLPAPERS.nocturne
    return paper.css()
  }
  return `url("${v.replace(/"/g, '%22')}") center / cover no-repeat`
}

export function wallpaperLabel (value) {
  if (!value) return ''
  if (value.startsWith('builtin:')) return WALLPAPERS[value.slice(8)]?.label ?? 'Built-in'
  return decodeURIComponent(value.split('/').pop())
}

const toneCache = new Map()

/**
 * 'light' if the top of the wallpaper is bright (status bar text should go
 * dark), else 'dark'. Images are sampled once on a tiny canvas; anything
 * that can't be read (CORS) counts as dark, the usual case at night.
 */
export async function wallpaperTone (value) {
  const v = value || DEFAULT_WALLPAPER
  if (v.startsWith('builtin:')) return WALLPAPERS[v.slice(8)]?.tone ?? 'dark'
  if (toneCache.has(v)) return toneCache.get(v)
  const tone = await new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 16
        canvas.height = 6
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight * 0.22, 0, 0, 16, 6)
        const data = ctx.getImageData(0, 0, 16, 6).data
        let sum = 0
        for (let i = 0; i < data.length; i += 4) sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
        resolve(sum / (data.length / 4) / 255 > 0.62 ? 'light' : 'dark')
      } catch (err) {
        resolve('dark')
      }
    }
    img.onerror = () => resolve('dark')
    img.src = v
  })
  toneCache.set(v, tone)
  return tone
}

// ------------------------------------------------------- finishes & icons

export const FINISHES = {
  graphite: { label: 'Graphite' },
  silver: { label: 'Silver' },
  gold: { label: 'Gold' },
  crimson: { label: 'Crimson' },
  midnight: { label: 'Midnight Blue' },
  cracked: { label: 'Cracked' }
}

export const ICON_STYLES = {
  default: { label: 'Default' },
  tinted: { label: 'Tinted' },
  dark: { label: 'Dark' },
  clear: { label: 'Clear' }
}

/**
 * The suite's own apps get designed default icons (see device.css), unless
 * the player picked their own color for one in Customize.
 */
export const DESIGNED_ICONS = new Set([
  'vtm-chronicle-phone-messages',
  'vtm-chronicle-phone-calls',
  'vtm-chronicle-phone-contacts',
  'vtm-chronicle-phone-notes',
  'vtm-chronicle-phone-calendar',
  'vtm-chronicle-phone-weather',
  'vtm-chronicle-phone-map',
  'vtm-phone-customize'
])

export const CALENDAR_APP_ID = 'vtm-chronicle-phone-calendar'

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

/** Weekday and day-of-month for the Calendar icon, read from the phone's date text ("Fri May 14"), else today. */
export function calendarFace (dateText) {
  const tokens = String(dateText ?? '').toUpperCase().split(/[\s,.]+/).filter(Boolean)
  const weekday = tokens.map(t => t.slice(0, 3)).find(t => WEEKDAYS.includes(t))
  const day = [...tokens].reverse().find(t => /^\d{1,2}$/.test(t))
  const now = new Date()
  return { weekday: weekday ?? WEEKDAYS[now.getDay()], day: day ?? String(now.getDate()) }
}

// ------------------------------------------------------ battery & signal

export const DEFAULT_BATTERY = { level: 100, charging: false }

/** Battery for a phone: a flag on its owner (User, or the NPC Actor for an NPC Phone). */
export function getBattery (identity) {
  const saved = identity?.getFlag?.(MODULE_ID, 'battery')
  const level = Math.max(0, Math.min(100, Math.round(Number(saved?.level ?? 100))))
  return { level: Number.isFinite(level) ? level : 100, charging: !!saved?.charging }
}

/** 0-4 bars. A GM override on the owner wins; then the scene's own rule; then a registered provider; otherwise full. */
export function getSignal (phone, identity, user) {
  const forced = identity?.getFlag?.(MODULE_ID, 'signal')
  if (forced !== undefined && forced !== null && forced !== '') return Math.max(0, Math.min(4, Number(forced)))
  // Phone 0.27: a scene can set the signal for everyone in it (a cellar, a warren).
  const sceneBars = phone.sceneSignal?.(user)
  if (sceneBars !== null && sceneBars !== undefined) return sceneBars
  try {
    const provided = phone.signalProvider?.(user)
    if (provided !== undefined && provided !== null) return Math.max(0, Math.min(4, Number(provided)))
  } catch (err) {
    console.error(`${MODULE_ID} | signal provider threw`, err)
  }
  return 4
}

export function signalHTML (bars, { airplane = false } = {}) {
  if (airplane) return '<i class="fa-solid fa-plane vtm-status-plane" title="Airplane Mode"></i>'
  if (bars <= 0) return '<span class="vtm-sig-none" title="No service">No Service</span>'
  return `<span class="vtm-sig" title="${bars} of 4 bars">${[1, 2, 3, 4].map(n => `<i class="${n <= bars ? 'is-on' : ''}"></i>`).join('')}</span>`
}

export function batteryHTML ({ level, charging }) {
  const low = level <= 20 && !charging
  return `<span class="vtm-batt ${low ? 'is-low' : ''} ${charging ? 'is-charging' : ''}" title="${level}%${charging ? ', charging' : ''}">
    <span class="vtm-batt-fill" style="width:${level}%"></span>
    <span class="vtm-batt-num">${level}</span>
    ${charging ? '<i class="fa-solid fa-bolt vtm-batt-bolt"></i>' : ''}
  </span>`
}
