/**
 * VtM Chronicle Suite — Phone: home screen and lock screen widgets (0.27).
 *
 * Home widgets sit in the icon grid: a small widget covers 2x2 icon slots,
 * a wide one 4x2. They're saved per phone (user or NPC/burner Actor) in the
 * `widgets` flag as [{ id, kind, size, page, slot }], `slot` being the
 * top-left cell (0-19, four columns). Apps that would sit under a widget
 * move to the next free slot.
 */

import { esc, relativeTime } from './system-ui.js'
import { getBattery } from './device.js'

const MODULE_ID = 'vtm-chronicle-phone'
const COLS = 4
const ROWS = 5
const FEED_APP_ID = 'vtm-chronicle-phone-feed'
const MESSAGES_APP_ID = 'vtm-chronicle-phone-messages'
const CALENDAR_ID = 'vtm-chronicle-phone-calendar'
export const PHOTOS_APP_ID = 'vtm-phone-photos'
export const CLOCK_APP_ID = 'vtm-phone-clock'

export const L = (key, fallback) => {
  const full = `${MODULE_ID}.${key}`
  const text = game.i18n?.localize?.(full)
  return !text || text === full ? fallback : text
}

/** game.i18n.format with an English fallback when the key is missing (e.g. before a reload). */
export const LF = (key, data, fallback) => {
  const full = `${MODULE_ID}.${key}`
  const text = game.i18n?.format?.(full, data)
  return !text || text === full ? fallback : text
}

const calendarApi = () => {
  const m = game.modules.get(CALENDAR_ID)
  return m?.active ? m.api ?? null : null
}

export const WIDGET_KINDS = {
  weather: { label: 'Weather', icon: 'fa-solid fa-cloud-moon', available: phone => !!phone.weatherProvider, opens: phone => phone.weatherAppId },
  clock: { label: 'Clock', icon: 'fa-solid fa-clock', available: () => true, opens: () => CLOCK_APP_ID },
  sunrise: { label: 'Sunrise', icon: 'fa-solid fa-sun', available: () => true, opens: () => CLOCK_APP_ID },
  calendar: { label: 'Up Next', icon: 'fa-solid fa-calendar-day', available: () => !!calendarApi(), opens: () => CALENDAR_ID },
  messages: { label: 'Messages', icon: 'fa-solid fa-comment', available: phone => phone.apps.has(MESSAGES_APP_ID), opens: () => MESSAGES_APP_ID },
  nightfeed: { label: 'Nightfeed', icon: 'fa-solid fa-hashtag', available: phone => phone.apps.has(FEED_APP_ID), opens: () => FEED_APP_ID },
  battery: { label: 'Battery', icon: 'fa-solid fa-battery-three-quarters', available: () => true, opens: () => null },
  photos: { label: 'Photos', icon: 'fa-solid fa-images', available: phone => phone.apps.has(PHOTOS_APP_ID), opens: () => PHOTOS_APP_ID }
}

/**
 * 0.35.0: widgets from other modules (Holdings' "My empire", for one). A widget kind needs a label, an
 * icon and html({ phone, user, identity, actor, wide }); `opens` is the app id a tap opens, and
 * `lock({ phone, user, identity, actor })` -> { icon, value, label, urgent? } | null puts it under the
 * lock screen clock as well. Call phone.registerWidget(kind, spec) from your vtm-chronicle-phone.ready hook.
 */
export function registerWidget (kind, spec = {}) {
  if (!kind || typeof spec.html !== 'function') return false
  if (WIDGET_KINDS[kind] && !WIDGET_KINDS[kind].external) return false
  WIDGET_KINDS[kind] = {
    label: String(spec.label ?? kind),
    icon: spec.icon ?? 'fa-solid fa-square',
    external: true,
    available: (phone) => { try { return spec.available ? !!spec.available(phone) : true } catch { return false } },
    opens: () => spec.opens ?? null,
    html: spec.html
  }
  if (typeof spec.lock === 'function') LOCK_WIDGETS[kind] = { label: String(spec.lockLabel ?? spec.label ?? kind), icon: spec.icon ?? 'fa-solid fa-square', external: true, lock: spec.lock }
  return true
}

const actorFor = (view) => view.pinnedActor ?? view.viewingUser?.character ?? null

export function widgetCells ({ slot, size }) {
  const width = size === 'wide' ? 4 : 2
  const cells = []
  for (let r = 0; r < 2; r++) for (let c = 0; c < width; c++) cells.push(slot + r * COLS + c)
  return cells
}

export function validAnchor (size, slot) {
  const col = slot % COLS
  const row = Math.floor(slot / COLS)
  if (slot < 0 || row > ROWS - 2) return false
  return size === 'wide' ? col === 0 : col <= COLS - 2
}

/** Snap a cell to the nearest legal top-left for this size. */
export function snapAnchor (size, slot) {
  let row = Math.min(ROWS - 2, Math.floor(slot / COLS))
  let col = slot % COLS
  if (size === 'wide') col = 0
  else col = Math.min(COLS - 2, col)
  row = Math.max(0, row)
  return row * COLS + col
}

export function defaultWidgets (phone) {
  return phone.weatherProvider ? [{ id: 'w-weather', kind: 'weather', size: 'small', page: 0, slot: 0 }] : []
}

export function getWidgets (phone, identity) {
  if (identity?.isBurner) return []  // a burner has no widgets
  const saved = identity?.getFlag?.(MODULE_ID, 'widgets')
  const list = Array.isArray(saved) ? saved : defaultWidgets(phone)
  return list.filter(w => WIDGET_KINDS[w.kind]?.available(phone) && validAnchor(w.size, w.slot))
}

export function overlaps (widgets, candidate) {
  const cells = new Set(widgetCells(candidate))
  return widgets.some(w => w.id !== candidate.id && w.page === candidate.page && widgetCells(w).some(c => cells.has(c)))
}

/** The first free spot for a new widget, starting from `page`. */
export function findFreeAnchor (widgets, size, page, pageCount) {
  for (let p = page; p < Math.max(pageCount, page + 1) + 1; p++) {
    for (let slot = 0; slot < COLS * ROWS; slot++) {
      if (!validAnchor(size, slot)) continue
      const candidate = { id: '_new', size, slot, page: p }
      if (!overlaps(widgets, candidate)) return { page: p, slot }
    }
  }
  return { page: pageCount, slot: 0 }
}

export function gridPlacement (slot, size = null) {
  const row = Math.floor(slot / COLS) + 1
  const col = (slot % COLS) + 1
  if (!size) return `grid-row:${row};grid-column:${col};`
  const span = size === 'wide' ? 4 : 2
  return `grid-row:${row} / span 2;grid-column:${col} / span ${span};`
}

// ------------------------------------------------------------ rendering

function analogClock (date) {
  const h = date.getHours() % 12
  const m = date.getMinutes()
  const hourDeg = h * 30 + m * 0.5
  const minDeg = m * 6
  const ticks = Array.from({ length: 12 }, (_, i) => `<line x1="50" y1="7" x2="50" y2="${i % 3 === 0 ? 14 : 11}" transform="rotate(${i * 30} 50 50)"/>`).join('')
  return `<svg class="vtm-wclock-face" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="47" class="vtm-wclock-dial"/>
    <g class="vtm-wclock-ticks">${ticks}</g>
    <line class="vtm-wclock-hour" x1="50" y1="50" x2="50" y2="27" transform="rotate(${hourDeg} 50 50)"/>
    <line class="vtm-wclock-min" x1="50" y1="54" x2="50" y2="15" transform="rotate(${minDeg} 50 50)"/>
    <circle cx="50" cy="50" r="3" class="vtm-wclock-pin"/>
  </svg>`
}

export function durationLabel (ms) {
  const mins = Math.max(0, Math.round(ms / 60000))
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
}

function upcomingEvent () {
  const api = calendarApi()
  if (!api?.getEvents) return null
  const now = api.getCurrentDate()
  // Calendar keys are "Y-M-D" (not zero-padded), so compare as numbers.
  const num = (key) => {
    const [y, mo, d] = String(key ?? '').split('-').map(Number)
    return (y || 0) * 10000 + (mo || 0) * 100 + (d || 0)
  }
  const today = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate()
  const events = (api.getEvents() ?? []).filter(e => num(e.dateKey) >= today).sort((a, b) => num(a.dateKey) - num(b.dateKey))
  const next = events[0]
  if (!next) return null
  const [y, mo, d] = next.dateKey.split('-').map(Number)
  const when = new Date(y, mo - 1, d)
  const label = num(next.dateKey) === today ? L('widgets.Today', 'Today') : when.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
  return { text: next.text, label, more: events.length - 1 }
}

function latestNotification (phone, user, appId) {
  return phone.getNotifications(user).find(n => n.appId === appId) ?? null
}

function feedHeadline () {
  const api = game.modules.get(FEED_APP_ID)?.api
  try {
    const posts = api?.getPosts?.() ?? []
    const post = [...posts].filter(p => !p.scrubbed).sort((a, b) => (b.timestamp ?? b.createdAt ?? 0) - (a.timestamp ?? a.createdAt ?? 0))[0]
    if (!post) return null
    const author = post.persona?.name ?? game.actors.get(post.authorActorId)?.name ?? post.authorName ?? ''
    return { text: String(post.text ?? '').slice(0, 140), author, image: (post.images?.[0] ?? post.image) || null }
  } catch { return null }
}

/** Inner markup of one widget. `view` is the PhoneView it is drawn in. */
export function widgetHTML (phone, view, widget) {
  const user = view.viewingUser
  const identity = view.customizationIdentity
  const wide = widget.size === 'wide'
  switch (widget.kind) {
    case 'weather': {
      const w = phone.weatherProvider?.(user)
      if (!w) return ''
      return `<div class="vtm-phone-weather-widget-location">${esc(w.location ?? '')} <i class="fa-solid fa-location-arrow"></i></div>
        <div class="vtm-phone-weather-widget-temp">${esc(w.temp)}°</div>
        <div class="vtm-phone-weather-widget-icon"><i class="${esc(w.icon)}"></i></div>
        <div class="vtm-phone-weather-widget-condition">${esc(w.condition ?? '')}</div>
        <div class="vtm-phone-weather-widget-hilo">H:${esc(w.high)}° L:${esc(w.low)}°</div>`
    }
    case 'clock': {
      const now = phone.now()
      return `${analogClock(now)}${wide ? `<div class="vtm-wclock-side"><div class="vtm-wclock-time">${esc(view._clockText())}</div><div class="vtm-wclock-date">${esc(view._dateText())}</div></div>` : ''}`
    }
    case 'sunrise': {
      const now = phone.now()
      const sunrise = phone.nextSunrise(now)
      const sunset = phone.nextSunset(now)
      const night = sunset > sunrise // sunrise comes first: it's night
      const ms = night ? sunrise - now : sunset - now
      const pct = night ? Math.max(0, Math.min(100, 100 - (ms / (12 * 3600000)) * 100)) : 0
      return `<div class="vtm-wsun-label"><i class="fa-solid ${night ? 'fa-sun' : 'fa-moon'}"></i> ${esc(night ? L('widgets.Sunrise', 'Sunrise') : L('widgets.Sunset', 'Sunset'))}</div>
        <div class="vtm-wsun-count ${night && ms < 3600000 ? 'is-urgent' : ''}">${esc(durationLabel(ms))}</div>
        <div class="vtm-wsun-at">${esc((night ? sunrise : sunset).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</div>
        ${night ? `<div class="vtm-wsun-bar"><span style="width:${pct.toFixed(0)}%"></span></div>` : ''}`
    }
    case 'calendar': {
      const next = upcomingEvent()
      const now = phone.now()
      return `<div class="vtm-wcal-day">${esc(now.toLocaleDateString([], { weekday: 'long' }).toUpperCase())}</div>
        <div class="vtm-wcal-num">${now.getDate()}</div>
        ${next
          ? `<div class="vtm-wcal-next"><span>${esc(next.label)}</span>${esc(next.text)}</div>${next.more > 0 && wide ? `<div class="vtm-wcal-more">+${next.more} ${esc(L('widgets.More', 'more'))}</div>` : ''}`
          : `<div class="vtm-wcal-next vtm-wcal-none">${esc(L('widgets.NoEvents', 'No events'))}</div>`}`
    }
    case 'messages': {
      const app = phone.apps.get(MESSAGES_APP_ID)
      const count = view._badgeCount(app, user, view.pinnedActor)
      const latest = latestNotification(phone, user, MESSAGES_APP_ID)
      return `<div class="vtm-wmsg-head"><i class="fa-solid fa-comment"></i><span class="vtm-wmsg-count">${count || ''}</span></div>
        ${latest
          ? `<div class="vtm-wmsg-from">${esc(latest.title)}</div><div class="vtm-wmsg-body">${esc(latest.body)}</div><div class="vtm-wmsg-time">${esc(relativeTime(latest.timestamp))}</div>`
          : `<div class="vtm-wmsg-body vtm-wmsg-quiet">${esc(count ? L('widgets.Unread', 'Unread messages') : L('widgets.NoMessages', 'No new messages'))}</div>`}`
    }
    case 'nightfeed': {
      const post = feedHeadline()
      if (!post) return `<div class="vtm-wfeed-brand">#nightfeed</div><div class="vtm-wfeed-text vtm-wmsg-quiet">${esc(L('widgets.QuietNight', 'Quiet night.'))}</div>`
      return `${post.image ? `<div class="vtm-wfeed-img" style="background-image:url('${esc(post.image)}')"></div>` : ''}
        <div class="vtm-wfeed-brand">#nightfeed</div>
        <div class="vtm-wfeed-author">${esc(post.author)}</div>
        <div class="vtm-wfeed-text">${esc(post.text)}</div>`
    }
    case 'battery': {
      const b = getBattery(identity)
      const r = 34
      const c = 2 * Math.PI * r
      const color = b.charging ? '#32d74b' : (b.level <= 20 ? '#ff453a' : '#f2f2f7')
      return `<svg class="vtm-wbatt-ring" viewBox="0 0 80 80" aria-hidden="true">
          <circle cx="40" cy="40" r="${r}" class="vtm-wbatt-track"/>
          <circle cx="40" cy="40" r="${r}" class="vtm-wbatt-fill" style="stroke:${color};stroke-dasharray:${(c * b.level / 100).toFixed(1)} ${c.toFixed(1)}"/>
        </svg>
        <div class="vtm-wbatt-icon"><i class="fa-solid ${b.charging ? 'fa-bolt' : 'fa-mobile-screen'}"></i></div>
        <div class="vtm-wbatt-level">${b.level}%</div>`
    }
    case 'photos': {
      const photo = phone.getPhotos(identity)[0]
      if (!photo) return `<div class="vtm-wphoto-empty"><i class="fa-solid fa-images"></i><span>${esc(L('widgets.NoPhotos', 'No photos yet'))}</span></div>`
      return `<div class="vtm-wphoto-img" style="background-image:url('${esc(photo.src)}')"></div>${photo.caption ? `<div class="vtm-wphoto-cap">${esc(photo.caption)}</div>` : ''}`
    }
  }
  const ext = WIDGET_KINDS[widget.kind]
  if (ext?.external) {
    try { return String(ext.html({ phone, user, identity, actor: actorFor(view), wide }) ?? '') } catch (err) { console.warn(`${MODULE_ID} | ${widget.kind} widget failed`, err) }
  }
  return ''
}

/** Everything the home template needs for one page's widgets. */
export function pageWidgets (phone, view, widgets, page) {
  return widgets.filter(w => w.page === page).map(w => ({
    ...w,
    style: gridPlacement(w.slot, w.size),
    isWeather: w.kind === 'weather',
    isWide: w.size === 'wide',
    label: L(`widgets.kind.${w.kind}`, WIDGET_KINDS[w.kind].label),
    html: widgetHTML(phone, view, w)
  }))
}

// ------------------------------------------------------------ lock screen

export const LOCK_FONTS = {
  thin: 'Thin', bold: 'Bold', serif: 'Serif', rounded: 'Rounded', mono: 'Mono', condensed: 'Tall'
}
export const LOCK_COLORS = {
  '': '#ffffff', accent: 'accent', gold: '#f3d27a', blood: '#e0344a', ice: '#9fd8ff', violet: '#c6a0ff'
}
export const LOCK_WIDGETS = {
  battery: { label: 'Battery', icon: 'fa-solid fa-battery-three-quarters' },
  weather: { label: 'Weather', icon: 'fa-solid fa-cloud-moon' },
  sunrise: { label: 'Sunrise', icon: 'fa-solid fa-sun' },
  calendar: { label: 'Up Next', icon: 'fa-solid fa-calendar-day' },
  messages: { label: 'Unread', icon: 'fa-solid fa-comment' },
  alarm: { label: 'Next alarm', icon: 'fa-solid fa-bell' }
}

/** Small glanceable items under the lock screen clock. */
export function lockWidgetItems (phone, view, kinds = []) {
  const user = view.viewingUser
  const identity = view.customizationIdentity
  const items = []
  for (const kind of kinds.slice(0, 3)) {
    if (kind === 'battery') {
      const b = getBattery(identity)
      items.push({ kind, icon: b.charging ? 'fa-solid fa-bolt' : 'fa-solid fa-battery-three-quarters', value: `${b.level}%`, label: b.charging ? L('widgets.Charging', 'Charging') : L('widgets.Battery', 'Battery') })
    } else if (kind === 'weather') {
      const w = phone.weatherProvider?.(user)
      if (w) items.push({ kind, icon: w.icon, value: `${w.temp}°`, label: w.condition ?? '' })
    } else if (kind === 'sunrise') {
      const now = phone.now()
      const sunrise = phone.nextSunrise(now)
      const sunset = phone.nextSunset(now)
      const night = sunset > sunrise
      items.push({ kind, icon: night ? 'fa-solid fa-sun' : 'fa-solid fa-moon', value: durationLabel((night ? sunrise : sunset) - now), label: night ? L('widgets.ToSunrise', 'to sunrise') : L('widgets.ToSunset', 'to sunset'), urgent: night && sunrise - now < 3600000 })
    } else if (kind === 'calendar') {
      const next = upcomingEvent()
      items.push({ kind, icon: 'fa-solid fa-calendar-day', value: next ? next.label : '—', label: next ? next.text : L('widgets.NoEvents', 'No events') })
    } else if (kind === 'messages') {
      const app = phone.apps.get(MESSAGES_APP_ID)
      const count = app ? view._badgeCount(app, user, view.pinnedActor) : 0
      items.push({ kind, icon: 'fa-solid fa-comment', value: String(count), label: L('widgets.Unread', 'Unread') })
    } else if (kind === 'alarm') {
      const next = phone.nextAlarm(identity)
      items.push({ kind, icon: 'fa-solid fa-bell', value: next ? next.time : L('widgets.Off', 'Off'), label: next?.label || L('widgets.Alarm', 'Alarm') })
    } else if (LOCK_WIDGETS[kind]?.external) {
      try {
        const it = LOCK_WIDGETS[kind].lock({ phone, user, identity, actor: actorFor(view) })
        if (it) items.push({ kind, icon: it.icon ?? LOCK_WIDGETS[kind].icon, value: String(it.value ?? ''), label: String(it.label ?? ''), urgent: !!it.urgent })
      } catch (err) { console.warn(`${MODULE_ID} | ${kind} lock widget failed`, err) }
    }
  }
  return items
}
