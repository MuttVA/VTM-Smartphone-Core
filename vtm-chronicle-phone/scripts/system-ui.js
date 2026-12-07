/**
 * VtM Chronicle Suite — Phone: the system layer (Phone 0.25+).
 *
 * Everything a modern phone draws *over* whatever screen is showing:
 * notification banners, the Notification Center, Control Center, the app
 * switcher, Search, the home bar and the left-edge back gesture, plus the
 * brightness dimmer. One SystemLayer belongs to each PhoneView. It is a
 * single persistent element that PhoneView re-appends after every
 * innerHTML render, so banners and open sheets survive screen changes.
 *
 * Device state (Do Not Disturb, Silent, Airplane, brightness, volume,
 * auto-lock) is a per-device client setting, read with getDeviceState().
 */

import {
  wallpaperBackground, wallpaperTone, getBattery, getSignal, signalHTML, batteryHTML, resolveSkin
} from './device.js'

const MODULE_ID = 'vtm-chronicle-phone'

export const DEFAULT_DEVICE_STATE = {
  dnd: false,
  silent: false,
  airplane: false,
  wifi: true,
  flashlight: false,
  brightness: 1,
  volume: 1,
  autoLock: 5 // minutes; 0 = never
}

export const AUTO_LOCK_STEPS = [1, 2, 5, 10, 0]

const BANNER_MS = 5000
const MAX_BANNERS = 2
const SWIPE_DISMISS = 70
const COLLAPSED_PER_GROUP = 1

export function getDeviceState () {
  let saved = null
  try { saved = game.settings.get(MODULE_ID, 'deviceState') } catch (err) { saved = null }
  return { ...DEFAULT_DEVICE_STATE, ...(saved ?? {}) }
}

export function reducedMotion () {
  if (document.body.classList.contains('vtmc-reduce-motion')) return true
  return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

export function esc (value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** "now", "4m", "2h", or a clock time for anything older than a day. */
export function relativeTime (timestamp) {
  const diff = Math.max(0, Date.now() - (timestamp ?? 0))
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  return new Date(timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' })
}

/** The status bar's right-hand icons: Focus, Silent, signal bars (or Airplane), Wi-Fi and the battery. */
export function statusIconsHTML (state = getDeviceState(), { bars = 4, battery = { level: 100, charging: false } } = {}) {
  const icons = []
  if (state.dnd) icons.push('<i class="fa-solid fa-moon vtm-status-dnd" title="Do Not Disturb"></i>')
  if (state.silent) icons.push('<i class="fa-solid fa-bell-slash" title="Silent"></i>')
  icons.push(signalHTML(bars, { airplane: state.airplane }))
  if (state.wifi && !state.airplane) icons.push('<i class="fa-solid fa-wifi" title="Wi-Fi"></i>')
  icons.push(batteryHTML(battery))
  return icons.join('')
}

/** Display info (label, icon, color) for whatever app a notification belongs to. */
function notificationApp (phone, notification, user) {
  const app = notification.appId ? phone.apps.get(notification.appId) : null
  if (!app) return { label: 'Notification', icon: notification.icon, color: null, exists: false }
  const resolved = phone.resolveAppDisplay(phone.withIconOverride(app, user), user, null)
  return { label: resolved.label, icon: resolved.icon, color: resolved.color, exists: true }
}

function groupKey (notification) {
  return notification.appId || `icon:${notification.icon}`
}

/**
 * Notifications grouped by app, newest group first, newest first inside.
 * Returns [{ key, label, icon, color, items }].
 */
export function groupNotifications (phone, notifications, user) {
  const groups = new Map()
  for (const n of [...notifications].sort((a, b) => b.timestamp - a.timestamp)) {
    const key = groupKey(n)
    if (!groups.has(key)) {
      const app = notificationApp(phone, n, user)
      groups.set(key, { key, label: app.label, icon: app.icon, color: app.color, items: [] })
    }
    groups.get(key).items.push(n)
  }
  return [...groups.values()]
}

function cardHTML (n, app) {
  const style = app.color ? ` style="--vtm-app-color:${esc(app.color)};"` : ''
  return `
    <div class="vtm-ncard" data-nid="${esc(n.id)}" role="button" tabindex="0">
      <div class="vtm-ncard-icon"${style}><i class="${esc(n.icon || app.icon)}"></i></div>
      <div class="vtm-ncard-body">
        <div class="vtm-ncard-top">
          <span class="vtm-ncard-app">${esc(app.label)}</span>
          <span class="vtm-ncard-time" data-ts="${Number(n.timestamp) || 0}">${esc(relativeTime(n.timestamp))}</span>
        </div>
        <div class="vtm-ncard-title">${esc(n.title)}</div>
        ${n.body ? `<div class="vtm-ncard-text">${esc(n.body)}</div>` : ''}
      </div>
      <button type="button" class="vtm-ncard-x" data-action="n-dismiss" title="Clear"><i class="fa-solid fa-xmark"></i></button>
    </div>`
}

/**
 * Renders a grouped, swipe-to-clear notification stack into `container`
 * (the lock screen's list, or the Notification Center's). Expanded groups
 * are remembered on the view so a re-render keeps them open.
 */
export function renderNotificationStack (container, view, { emptyText = '' } = {}) {
  if (!container) return
  const phone = view.phone
  const user = view.viewingUser
  const notifications = phone.getNotifications(user)
  const groups = groupNotifications(phone, notifications, user)
  view._expandedGroups ??= new Set()

  if (!groups.length) {
    container.innerHTML = emptyText ? `<div class="vtm-nstack-empty">${esc(emptyText)}</div>` : ''
    return
  }

  container.innerHTML = `
    <div class="vtm-nstack">
      ${groups.map(group => {
        const expanded = view._expandedGroups.has(group.key) || group.items.length <= COLLAPSED_PER_GROUP
        const shown = expanded ? group.items : group.items.slice(0, COLLAPSED_PER_GROUP)
        const hidden = group.items.length - shown.length
        return `
          <section class="vtm-ngroup ${expanded ? 'is-expanded' : 'is-collapsed'} ${hidden ? 'has-more' : ''}" data-group="${esc(group.key)}">
            ${group.items.length > 1
              ? `<header class="vtm-ngroup-head">
                  <span>${esc(group.label)}</span>
                  <span class="vtm-ngroup-actions">
                    ${expanded ? '<button type="button" data-action="n-collapse">Show less</button>' : ''}
                    <button type="button" data-action="n-clear-group" title="Clear these"><i class="fa-solid fa-xmark"></i></button>
                  </span>
                </header>`
              : ''}
            ${shown.map(n => cardHTML(n, notificationApp(phone, n, user))).join('')}
            ${hidden ? `<button type="button" class="vtm-ngroup-more" data-action="n-expand">${hidden} more</button>` : ''}
          </section>`
      }).join('')}
      <button type="button" class="vtm-nstack-clear" data-action="n-clear-all">Clear all</button>
    </div>`

  const byId = new Map(notifications.map(n => [n.id, n]))

  container.querySelectorAll('.vtm-ncard').forEach(card => {
    const n = byId.get(card.dataset.nid)
    if (!n) return
    wireSwipeToDismiss(card, () => phone.removeNotification(n.id, user), () => view.activateNotification(n))
    card.querySelector('[data-action="n-dismiss"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      phone.removeNotification(n.id, user)
    })
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') view.activateNotification(n)
      if (event.key === 'Delete' || event.key === 'Backspace') phone.removeNotification(n.id, user)
    })
  })

  container.querySelectorAll('.vtm-ngroup').forEach(section => {
    const key = section.dataset.group
    const rerender = () => renderNotificationStack(container, view, { emptyText })
    section.querySelector('[data-action="n-expand"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      view._expandedGroups.add(key)
      rerender()
    })
    section.querySelector('[data-action="n-collapse"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      view._expandedGroups.delete(key)
      rerender()
    })
    section.querySelector('[data-action="n-clear-group"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      const ids = notifications.filter(n => groupKey(n) === key).map(n => n.id)
      phone.removeNotifications(ids, user)
    })
  })

  container.querySelector('[data-action="n-clear-all"]')?.addEventListener('click', (event) => {
    event.stopPropagation()
    phone.clearNotifications(user)
  })
}

/**
 * Horizontal swipe on a card: past SWIPE_DISMISS it flies off and
 * `onDismiss` runs; a plain tap runs `onTap`. Pointer events, not native
 * drag, for the same reason as the home grid (Foundry owns native DnD).
 */
function wireSwipeToDismiss (card, onDismiss, onTap, { axis = 'x' } = {}) {
  card.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('button')) return
    event.stopPropagation()
    const startX = event.clientX
    const startY = event.clientY
    const ownerWindow = card.ownerDocument.defaultView ?? window
    let delta = 0
    let moved = false

    const onMove = (moveEvent) => {
      const d = axis === 'x' ? moveEvent.clientX - startX : moveEvent.clientY - startY
      if (!moved && Math.abs(d) > 6) {
        moved = true
        card.classList.add('is-swiping')
      }
      if (!moved) return
      delta = axis === 'x' ? d : Math.min(0, d)
      card.style.transform = axis === 'x' ? `translateX(${delta}px)` : `translateY(${delta}px)`
      card.style.opacity = String(Math.max(0.2, 1 - Math.abs(delta) / 220))
    }

    const onUp = () => {
      ownerWindow.removeEventListener('pointermove', onMove)
      ownerWindow.removeEventListener('pointerup', onUp)
      ownerWindow.removeEventListener('pointercancel', onUp)
      card.classList.remove('is-swiping')
      if (!moved) {
        onTap?.()
        return
      }
      if (Math.abs(delta) > SWIPE_DISMISS) {
        const off = delta < 0 ? -1 : 1
        card.style.transition = 'transform 0.18s ease-in, opacity 0.18s ease-in'
        card.style.transform = axis === 'x' ? `translateX(${off * 340}px)` : 'translateY(-140px)'
        card.style.opacity = '0'
        setTimeout(() => onDismiss?.(), 170)
      } else {
        card.style.transition = 'transform 0.2s ease-out, opacity 0.2s ease-out'
        card.style.transform = ''
        card.style.opacity = ''
        setTimeout(() => { card.style.transition = '' }, 220)
      }
    }

    ownerWindow.addEventListener('pointermove', onMove)
    ownerWindow.addEventListener('pointerup', onUp)
    ownerWindow.addEventListener('pointercancel', onUp)
  })
}

export class SystemLayer {
  constructor (view) {
    this.view = view
    this.phone = view.phone
    this.doc = view.frameEl.ownerDocument
    this.win = this.doc.defaultView ?? window
    this.sheetKind = null
    this.lastActivity = Date.now()
    this._bannerTimers = new Map()

    const el = this.doc.createElement('div')
    el.className = 'vtm-sys'
    el.innerHTML = `
      <div class="vtm-sys-island"><span class="vtm-sys-live"></span><span class="vtm-sys-lens"></span></div>
      <div class="vtm-sys-flash"></div>
      <div class="vtm-sys-banners"></div>
      <div class="vtm-sys-sheet hidden" role="dialog"></div>
      <div class="vtm-sys-edge" title="Swipe right to go back"></div>
      <button type="button" class="vtm-sys-done hidden">Done</button>
      <div class="vtm-sys-homebar" title="Swipe up or click: Home. Hold or double-click: recent apps."><span></span></div>
      <div class="vtm-sys-dim"></div>`
    this.el = el
    this.bannersEl = el.querySelector('.vtm-sys-banners')
    this.sheetEl = el.querySelector('.vtm-sys-sheet')
    this.homebarEl = el.querySelector('.vtm-sys-homebar')
    this.edgeEl = el.querySelector('.vtm-sys-edge')
    this.doneEl = el.querySelector('.vtm-sys-done')
    this.dimEl = el.querySelector('.vtm-sys-dim')
    this.islandEl = el.querySelector('.vtm-sys-island')
    this.liveEl = el.querySelector('.vtm-sys-live')
    // Live Activities (0.27): tap the island to jump back into the call/timer.
    this.islandEl.addEventListener('click', () => {
      const a = this.phone.getActivities?.()[0]
      if (a?.appId && this.view.mode !== 'lock' && this.view.mode !== 'dead') this.view.openApp(a.appId, a.params ?? null)
    })

    this._wireHomebar()
    this._wireEdge()
    this.doneEl.addEventListener('click', () => this.view.setEditMode(false))

    // Activity tracking for auto-lock lives on the frame itself, which is
    // never replaced, so it survives every render.
    const bump = () => { this.lastActivity = Date.now() }
    view.frameEl.addEventListener('pointerdown', () => this.el.classList.remove('is-dimming'), true)
    view.frameEl.addEventListener('pointerdown', bump, true)
    view.frameEl.addEventListener('keydown', bump, true)
    view.frameEl.addEventListener('wheel', bump, { capture: true, passive: true })

    this._onKeydown = (event) => this._handleKey(event)
    this.doc.addEventListener('keydown', this._onKeydown)

    // The wallpaper sits under everything as its own element so it can
    // drift with the pointer (parallax) and swap between lock and home.
    this.wallEl = this.doc.createElement('div')
    this.wallEl.className = 'vtm-wall'
    this.wallEl.setAttribute('aria-hidden', 'true')
    this._wallKey = null
    this._wireParallax()
  }

  _wireParallax () {
    const frame = this.view.frameEl
    let raf = null
    let last = null
    frame.addEventListener('pointermove', (event) => {
      last = event
      if (raf) return
      raf = this.win.requestAnimationFrame(() => {
        raf = null
        if (reducedMotion() || !last) return
        const rect = frame.getBoundingClientRect()
        if (!rect.width) return
        const nx = ((last.clientX - rect.left) / rect.width - 0.5) * 2
        const ny = ((last.clientY - rect.top) / rect.height - 0.5) * 2
        // The wallpaper drifting with the mouse is opt-in (Customize).
        const moves = !!this.phone.getCustomization?.(this.view.customizationIdentity)?.wallMotion
        frame.style.setProperty('--vtm-par-x', moves ? `${(-nx * 7).toFixed(1)}px` : '0px')
        frame.style.setProperty('--vtm-par-y', moves ? `${(-ny * 7).toFixed(1)}px` : '0px')
        frame.style.setProperty('--vtm-sheen', `${(50 + nx * 22).toFixed(1)}%`)
      })
    })
    frame.addEventListener('pointerleave', () => {
      frame.style.setProperty('--vtm-par-x', '0px')
      frame.style.setProperty('--vtm-par-y', '0px')
      frame.style.setProperty('--vtm-sheen', '50%')
    })
  }

  /**
   * The physical device: finish, icon style, wallpaper (lock or home) and
   * the status-bar tone, from whoever owns this phone's customization.
   */
  syncDevice () {
    const view = this.view
    const frame = view.frameEl
    const phone = this.phone
    const custom = phone.getCustomization(view.customizationIdentity)
    if (frame.dataset.finish !== custom.finish) frame.dataset.finish = custom.finish || 'graphite'
    if (frame.dataset.iconStyle !== custom.iconStyle) frame.dataset.iconStyle = custom.iconStyle || 'default'
    // Phone 0.31: the Neon Strip skin, and its own wallpaper when none was picked.
    const skin = resolveSkin(custom.skin)
    if (frame.dataset.skin !== skin) frame.dataset.skin = skin
    const fallback = skin === 'strip' ? 'builtin:strip' : ''
    const paper = (view.mode === 'lock' ? (custom.lockWallpaper || custom.wallpaper) : custom.wallpaper) || fallback
    const key = paper || ''
    if (key !== this._wallKey) {
      this._wallKey = key
      this.wallEl.style.background = wallpaperBackground(paper)
      wallpaperTone(paper).then(tone => {
        if (this._wallKey === key) frame.dataset.tone = tone
      })
    }
  }

  destroy () {
    this.doc.removeEventListener('keydown', this._onKeydown)
    for (const timer of this._bannerTimers.values()) clearTimeout(timer)
  }

  /** Re-appends the layer after a render wiped the frame, then syncs state. */
  attach () {
    const frame = this.view.frameEl
    if (this.wallEl.parentNode !== frame || frame.firstChild !== this.wallEl) frame.insertBefore(this.wallEl, frame.firstChild)
    if (this.el.parentNode !== frame) frame.appendChild(this.el)
    this.sync()
  }

  get frameVisible () {
    const frame = this.view.frameEl
    return frame.isConnected && !frame.classList.contains('hidden')
  }

  /** Mode classes, brightness, status bar icons, and gesture zones. */
  sync () {
    const view = this.view
    const state = getDeviceState()
    this.el.dataset.mode = view.mode
    this.edgeEl.classList.toggle('hidden', view.mode !== 'app')
    this.doneEl.classList.toggle('hidden', !(view.mode === 'home' && view.editMode))
    this.dimEl.style.opacity = String(Math.max(0, Math.min(0.75, (1 - state.brightness) * 0.85)))
    this.el.classList.toggle('is-flashlight', !!state.flashlight)
    view.frameEl.classList.toggle('is-flashlight', !!state.flashlight)
    // The screen's light spills onto the table around it, brighter as the
    // brightness slider goes up.
    view.frameEl.style.setProperty('--vtm-screen-glow', (0.08 + 0.17 * (state.brightness ?? 1)).toFixed(3))

    this.syncDevice()
    this.renderIsland()
    const identity = view.customizationIdentity
    const icons = statusIconsHTML(state, {
      bars: getSignal(this.phone, identity, view.viewingUser),
      battery: getBattery(identity)
    })
    view.frameEl.querySelectorAll('.vtm-phone-status-icons').forEach(iconsEl => {
      if (iconsEl.innerHTML !== icons) iconsEl.innerHTML = icons
      if (!iconsEl.dataset.sysWired) {
        iconsEl.dataset.sysWired = '1'
        iconsEl.classList.add('vtm-sys-hotspot')
        iconsEl.title = 'Control Center'
        iconsEl.addEventListener('click', (event) => { event.stopPropagation(); this.toggleSheet('cc') })
      }
    })
    const timeEl = view.frameEl.querySelector('.vtm-phone-statusbar .vtm-phone-time, .vtm-phone-sysbar .vtm-phone-time')
    if (timeEl && !timeEl.dataset.sysWired) {
      timeEl.dataset.sysWired = '1'
      timeEl.classList.add('vtm-sys-hotspot')
      timeEl.title = 'Notification Center'
      timeEl.addEventListener('click', (event) => { event.stopPropagation(); this.toggleSheet('nc') })
    }

    if (this.sheetKind === 'cc') this._renderControlCenter()
  }

  // -------------------------------------------------------------- gestures

  _wireHomebar () {
    const bar = this.homebarEl
    let lastTap = 0
    bar.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const startY = event.clientY
      const startTime = Date.now()
      let dy = 0
      let switcherShown = false
      const holdTimer = setTimeout(() => {
        if (this.view.mode === 'lock') return
        switcherShown = true
        this.openSheet('switcher')
      }, 520)

      const onMove = (moveEvent) => {
        dy = Math.min(0, moveEvent.clientY - startY)
        bar.style.transform = `translateY(${Math.max(-40, dy / 2)}px)`
        if (dy < -12) clearTimeout(holdTimer)
        if (dy < -120 && !switcherShown && this.view.mode !== 'lock') {
          switcherShown = true
          this.openSheet('switcher')
        }
      }
      const onUp = () => {
        clearTimeout(holdTimer)
        this.win.removeEventListener('pointermove', onMove)
        this.win.removeEventListener('pointerup', onUp)
        bar.style.transform = ''
        if (switcherShown) return
        const now = Date.now()
        const isDouble = now - lastTap < 320 && Math.abs(dy) < 6
        lastTap = now
        if (isDouble && this.view.mode !== 'lock') {
          this.openSheet('switcher')
          return
        }
        if (Math.abs(dy) < 6 && now - startTime > 500) return
        this.view.homeGesture()
      }
      this.win.addEventListener('pointermove', onMove)
      this.win.addEventListener('pointerup', onUp)
    })
  }

  _wireEdge () {
    const edge = this.edgeEl
    edge.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const startX = event.clientX
      let dx = 0
      const onMove = (moveEvent) => {
        dx = Math.max(0, moveEvent.clientX - startX)
        edge.style.setProperty('--pull', `${Math.min(dx, 80)}px`)
        edge.classList.toggle('is-pulling', dx > 8)
      }
      const onUp = () => {
        this.win.removeEventListener('pointermove', onMove)
        this.win.removeEventListener('pointerup', onUp)
        edge.classList.remove('is-pulling')
        edge.style.removeProperty('--pull')
        if (dx > 50) this.view.goHome({ from: 'back' })
      }
      this.win.addEventListener('pointermove', onMove)
      this.win.addEventListener('pointerup', onUp)
    })
  }

  _handleKey (event) {
    if (!this.frameVisible) return
    const frame = this.view.frameEl
    const active = this.doc.activeElement
    const focusedInside = active && frame.contains(active)
    if (!focusedInside && !frame.matches(':hover')) return
    const typing = active && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))

    if (event.key === 'Escape') {
      if (this.sheetKind) { this.closeSheet(); event.preventDefault(); event.stopPropagation(); return }
      if (typing) return
      if (this.view.editMode) { this.view.setEditMode(false); event.preventDefault(); event.stopPropagation(); return }
      if (this.view.mode === 'app') { this.view.goHome({ from: 'back' }); event.preventDefault(); event.stopPropagation() }
      return
    }
    if (typing || this.sheetKind) return
    if (this.view.mode === 'home' && (event.key === '/' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k'))) {
      event.preventDefault()
      event.stopPropagation()
      this.openSheet('search')
    }
  }

  // --------------------------------------------------------------- banners

  /** Drops a banner in from the top. Tap opens the right app; swipe up/sideways dismisses. */
  showBanner (n) {
    if (!this.frameVisible) return
    const user = this.view.viewingUser
    const app = notificationApp(this.phone, n, user)
    const wrap = this.doc.createElement('div')
    wrap.innerHTML = cardHTML(n, app).trim()
    const card = wrap.firstElementChild
    card.classList.add('vtm-banner')
    card.querySelector('.vtm-ncard-x')?.remove()
    this.bannersEl.prepend(card)

    const dismiss = () => {
      clearTimeout(this._bannerTimers.get(card))
      this._bannerTimers.delete(card)
      card.classList.add('is-leaving')
      setTimeout(() => card.remove(), 220)
    }
    const arm = () => {
      clearTimeout(this._bannerTimers.get(card))
      this._bannerTimers.set(card, setTimeout(dismiss, BANNER_MS))
    }
    card.addEventListener('pointerenter', () => clearTimeout(this._bannerTimers.get(card)))
    card.addEventListener('pointerleave', arm)
    wireSwipeToDismiss(card, dismiss, () => { dismiss(); this.view.activateNotification(n) })
    arm()

    const banners = [...this.bannersEl.children]
    for (const extra of banners.slice(MAX_BANNERS)) extra.remove()
  }

  // ---------------------------------------------------------------- sheets

  toggleSheet (kind) {
    if (this.sheetKind === kind) this.closeSheet()
    else this.openSheet(kind)
  }

  openSheet (kind) {
    if (kind === 'switcher' && this.view.mode === 'lock') return
    this.view.setEditMode?.(false, { silent: true })
    this.sheetKind = kind
    const sheet = this.sheetEl
    sheet.className = `vtm-sys-sheet vtm-sys-sheet--${kind}`
    sheet.classList.remove('is-closing')
    if (kind === 'nc') this._renderNotificationCenter()
    else if (kind === 'cc') this._renderControlCenter()
    else if (kind === 'switcher') this._renderSwitcher()
    else if (kind === 'search') this._renderSearch()
    else if (kind === 'widgets') this._renderWidgetGallery()
  }

  /** Live Activities (0.27): the island grows to show a call timer or countdown. */
  renderIsland (timeOnly = false) {
    const a = this.phone.getActivities?.()[0] ?? null
    const live = !!a && this.view.isOwnView
    this.islandEl.classList.toggle('is-live', live)
    if (!live) { if (this.liveEl.innerHTML) this.liveEl.innerHTML = ''; return }
    const text = this.phone.activityText(a)
    if (timeOnly && this._liveId === a.id) {
      const t = this.liveEl.querySelector('.vtm-sys-live-text')
      if (t && t.textContent !== text) t.textContent = text
      return
    }
    this._liveId = a.id
    this.liveEl.innerHTML = `<i class="${esc(a.icon ?? 'fa-solid fa-circle')}" style="color:${esc(a.color ?? '#32d74b')}"></i><span class="vtm-sys-live-label">${esc(a.label ?? '')}</span><span class="vtm-sys-live-text" style="color:${esc(a.color ?? '#32d74b')}">${esc(text)}</span>`
    this.islandEl.title = a.label ?? ''
  }

  /** Jiggle mode's (+): pick a widget to add to this page. */
  _renderWidgetGallery () {
    const kinds = this.phone.widgetKinds?.() ?? []
    this.sheetEl.innerHTML = `
      <div class="vtm-wgallery">
        <div class="vtm-wgallery-title">Add a widget</div>
        ${kinds.map(k => `
          <div class="vtm-wgallery-row">
            <span class="vtm-wgallery-icon"><i class="${esc(k.icon)}"></i></span>
            <span class="vtm-wgallery-label">${esc(k.label)}</span>
            <button type="button" data-kind="${esc(k.id)}" data-size="small">Small</button>
            <button type="button" data-kind="${esc(k.id)}" data-size="wide">Wide</button>
          </div>`).join('')}
      </div>
      <div class="vtm-sys-grabber" title="Close"><span></span></div>`
    this.sheetEl.querySelectorAll('button[data-kind]').forEach(btn => {
      btn.addEventListener('click', async () => {
        this.closeSheet()
        await this.phone.addWidget(this.view.customizationIdentity, btn.dataset.kind, btn.dataset.size, this.view.currentPage ?? 0)
      })
    })
    this._wireSheetDismiss(this.sheetEl.querySelector('.vtm-sys-grabber'))
  }

  closeSheet () {
    if (!this.sheetKind) return
    this.sheetKind = null
    const sheet = this.sheetEl
    if (reducedMotion()) {
      sheet.className = 'vtm-sys-sheet hidden'
      sheet.innerHTML = ''
      return
    }
    sheet.classList.add('is-closing')
    setTimeout(() => {
      if (this.sheetKind) return
      sheet.className = 'vtm-sys-sheet hidden'
      sheet.innerHTML = ''
    }, 200)
  }

  /** Called when the notification list changes, so an open sheet keeps up. */
  refreshNotifications () {
    if (this.sheetKind === 'nc') {
      renderNotificationStack(this.sheetEl.querySelector('.vtm-nc-list'), this.view, { emptyText: 'No notifications' })
    }
    if (this.sheetKind === 'search') this._renderSearchResults()
  }

  _wireSheetDismiss (grabber) {
    // A swipe up on the grabber (or a click on it) closes the sheet, the
    // same gesture that pulled it down.
    grabber?.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      const startY = event.clientY
      const onUp = (upEvent) => {
        this.win.removeEventListener('pointerup', onUp)
        if (upEvent.clientY - startY < 20) this.closeSheet()
      }
      this.win.addEventListener('pointerup', onUp)
    })
  }

  _renderNotificationCenter () {
    const view = this.view
    let time = ''
    let date = ''
    try { time = view._clockText(); date = view._dateText() } catch (err) { /* provider threw; leave blank */ }
    this.sheetEl.innerHTML = `
      <div class="vtm-nc">
        <div class="vtm-nc-clock">
          <div class="vtm-nc-date">${esc(date)}</div>
          <div class="vtm-nc-time">${esc(time)}</div>
        </div>
        <div class="vtm-nc-title">Notification Center</div>
        <div class="vtm-nc-list"></div>
      </div>
      <div class="vtm-sys-grabber" title="Close"><span></span></div>`
    renderNotificationStack(this.sheetEl.querySelector('.vtm-nc-list'), view, { emptyText: 'No notifications' })
    this._wireSheetDismiss(this.sheetEl.querySelector('.vtm-sys-grabber'))
    this.phone.markNotificationsSeen(view.viewingUser)
  }

  _renderControlCenter () {
    const state = getDeviceState()
    const phone = this.phone
    const tile = (key, icon, label, on, extra = '') =>
      `<button type="button" class="vtm-cc-tile ${on ? 'is-on' : ''} ${extra}" data-cc="${key}" title="${esc(label)}">
        <i class="${icon}"></i><span>${esc(label)}</span>
      </button>`

    const shortcuts = [
      ['vtm-chronicle-phone-calendar', 'Calendar'],
      ['vtm-chronicle-phone-weather', 'Weather'],
      ['vtm-chronicle-phone-notes', 'Notes'],
      ['vtm-chronicle-phone-map', 'Map']
    ].filter(([id]) => phone.apps.has(id) && phone.appAllowedFor(phone.apps.get(id), this.view.customizationIdentity)).slice(0, 4).map(([id]) => {
      const app = phone.apps.get(id)
      const shown = phone.resolveAppDisplay(phone.withIconOverride(app, this.view.customizationIdentity), this.view.viewingUser, this.view.pinnedActor)
      const style = shown.color ? ` style="--vtm-app-color:${esc(shown.color)};"` : ''
      return `<button type="button" class="vtm-cc-app" data-cc-app="${esc(id)}" title="${esc(shown.label)}"${style}><i class="${esc(shown.icon)}"></i></button>`
    }).join('')

    const autoLockLabel = state.autoLock ? `Auto-Lock ${state.autoLock}m` : 'Auto-Lock Off'

    this.sheetEl.innerHTML = `
      <div class="vtm-cc">
        <div class="vtm-cc-grid">
          <div class="vtm-cc-block vtm-cc-connect">
            ${tile('airplane', 'fa-solid fa-plane', 'Airplane', state.airplane, 'vtm-cc-round')}
            ${tile('wifi', 'fa-solid fa-wifi', 'Wi-Fi', state.wifi && !state.airplane, 'vtm-cc-round')}
            ${tile('silent', 'fa-solid fa-bell-slash', 'Silent', state.silent, 'vtm-cc-round')}
            ${tile('flashlight', 'fa-solid fa-lightbulb', 'Flashlight', state.flashlight, 'vtm-cc-round')}
          </div>
          <div class="vtm-cc-block vtm-cc-sliders">
            <label class="vtm-cc-slider" title="Brightness">
              <input type="range" min="0.3" max="1" step="0.01" value="${state.brightness}" data-cc-range="brightness">
              <i class="fa-solid fa-sun"></i>
            </label>
            <label class="vtm-cc-slider" title="Phone volume">
              <input type="range" min="0" max="1" step="0.01" value="${state.volume}" data-cc-range="volume">
              <i class="fa-solid ${state.silent || state.volume === 0 ? 'fa-volume-xmark' : 'fa-volume-high'}"></i>
            </label>
          </div>
          <div class="vtm-cc-block vtm-cc-wide">
            ${tile('dnd', 'fa-solid fa-moon', state.dnd ? 'Do Not Disturb: On' : 'Do Not Disturb', state.dnd, 'vtm-cc-pill')}
          </div>
          <div class="vtm-cc-block vtm-cc-row">
            ${tile('autolock', 'fa-solid fa-lock', autoLockLabel, state.autoLock > 0, 'vtm-cc-square')}
            ${this.view.mode !== 'lock' && this.view.canLock ? tile('lock', 'fa-solid fa-mobile-screen-button', 'Lock Now', false, 'vtm-cc-square') : ''}
            ${this.view.canRotate ? tile('rotate', 'fa-solid fa-rotate', this.view.wide ? 'Sideways' : 'Rotate', !!this.view.wide, 'vtm-cc-square vtm-cc-rotate') : ''}
            ${this.view.canRotate && this.view.wide ? tile('wideSize', 'fa-solid fa-up-right-and-down-left-from-center', this.phone.getWideSizeKey?.() === 'huge' ? 'Size: Huge' : 'Size: Large', this.phone.getWideSizeKey?.() === 'huge', 'vtm-cc-square') : ''}
          </div>
          ${phone._ccExtraTilesHTML?.(this.view) ?? ''}
          ${shortcuts ? `<div class="vtm-cc-block vtm-cc-apps">${shortcuts}</div>` : ''}
        </div>
      </div>
      <div class="vtm-sys-grabber" title="Close"><span></span></div>`

    const sheet = this.sheetEl
    sheet.querySelectorAll('[data-cc]').forEach(button => {
      button.addEventListener('click', async () => {
        const key = button.dataset.cc
        const current = getDeviceState()
        if (key === 'lock') { this.closeSheet(); this.view.lockNow(); return }
        // Phone 0.32: sideways (wide-screen) mode and its size.
        if (key === 'rotate') { await this.view.toggleOrientation?.(); return }
        if (key === 'wideSize') {
          await phone.setWideSizeKey?.(phone.getWideSizeKey?.() === 'huge' ? 'large' : 'huge')
          this._renderControlCenter()
          return
        }
        if (key === 'autolock') {
          const i = AUTO_LOCK_STEPS.indexOf(current.autoLock)
          await phone.setDeviceState({ autoLock: AUTO_LOCK_STEPS[(i + 1) % AUTO_LOCK_STEPS.length] })
          return
        }
        if (key === 'wifi' && current.airplane) {
          await phone.setDeviceState({ airplane: false, wifi: true })
          return
        }
        await phone.setDeviceState({ [key]: !current[key] })
      })
    })
    sheet.querySelectorAll('[data-cc-range]').forEach(input => {
      const key = input.dataset.ccRange
      input.addEventListener('input', () => {
        if (key === 'brightness') this.dimEl.style.opacity = String(Math.max(0, Math.min(0.75, (1 - Number(input.value)) * 0.85)))
      })
      input.addEventListener('change', () => phone.setDeviceState({ [key]: Number(input.value) }))
    })
    sheet.querySelectorAll('[data-cc-app]').forEach(button => {
      button.addEventListener('click', () => {
        this.closeSheet()
        this.view.launchApp(button.dataset.ccApp)
      })
    })
    phone._wireCcExtras?.(sheet, this)
    this._wireSheetDismiss(sheet.querySelector('.vtm-sys-grabber'))
  }

  _renderSwitcher () {
    const view = this.view
    const recents = view.recents.filter(r => this.phone.apps.has(r.appId))
    const sheet = this.sheetEl
    if (!recents.length) {
      sheet.innerHTML = `<div class="vtm-switcher vtm-switcher--empty"><i class="fa-solid fa-layer-group"></i><p>No recent apps</p></div>`
      sheet.querySelector('.vtm-switcher')?.addEventListener('click', () => this.closeSheet())
      return
    }
    sheet.innerHTML = `
      <div class="vtm-switcher">
        <div class="vtm-switcher-track">
          ${recents.map(r => {
            const app = this.phone.apps.get(r.appId)
            const shown = this.phone.resolveAppDisplay(this.phone.withIconOverride(app, view.customizationIdentity), view.viewingUser, view.pinnedActor)
            const style = shown.color ? ` style="--vtm-app-color:${esc(shown.color)};"` : ''
            return `
              <div class="vtm-switcher-card" data-app-id="${esc(r.appId)}">
                <div class="vtm-switcher-label"${style}><span class="vtm-switcher-icon"><i class="${esc(shown.icon)}"></i></span>${esc(shown.label)}</div>
                <div class="vtm-switcher-shot"><div class="vtm-switcher-shot-inner"></div></div>
              </div>`
          }).join('')}
        </div>
        <div class="vtm-switcher-hint">Tap to resume · swipe up to close</div>
        <button type="button" class="vtm-switcher-clear" data-action="switcher-clear">Clear All</button>
      </div>`

    const frameRect = view.frameEl.getBoundingClientRect()
    sheet.querySelectorAll('.vtm-switcher-card').forEach(card => {
      const recent = recents.find(r => r.appId === card.dataset.appId)
      const inner = card.querySelector('.vtm-switcher-shot-inner')
      if (recent?.snapshot && inner) {
        inner.appendChild(recent.snapshot.cloneNode(true))
        inner.style.width = `${frameRect.width}px`
        inner.style.height = `${frameRect.height}px`
      } else if (inner) {
        inner.classList.add('is-blank')
      }
      wireSwipeToDismiss(card, () => {
        view.forgetRecent(card.dataset.appId)
        this._renderSwitcher()
      }, () => {
        this.closeSheet()
        view.resumeApp(card.dataset.appId)
      }, { axis: 'y' })
    })
    // Fit the snapshots to the cards once they have a size.
    this.win.requestAnimationFrame(() => {
      sheet.querySelectorAll('.vtm-switcher-shot').forEach(shot => {
        const inner = shot.querySelector('.vtm-switcher-shot-inner')
        if (!inner || !frameRect.width) return
        inner.style.transform = `scale(${shot.clientWidth / frameRect.width})`
      })
    })
    sheet.querySelector('[data-action="switcher-clear"]')?.addEventListener('click', () => {
      view.recents = []
      this.closeSheet()
    })
    sheet.querySelector('.vtm-switcher')?.addEventListener('click', (event) => {
      if (event.target.classList.contains('vtm-switcher') || event.target.classList.contains('vtm-switcher-track')) this.closeSheet()
    })
  }

  _renderSearch () {
    this.sheetEl.innerHTML = `
      <div class="vtm-search">
        <div class="vtm-search-bar">
          <i class="fa-solid fa-magnifying-glass"></i>
          <input type="search" class="vtm-search-input" placeholder="Search apps and notifications" autocomplete="off" spellcheck="false">
          <button type="button" class="vtm-search-cancel">Cancel</button>
        </div>
        <div class="vtm-search-results"></div>
      </div>`
    const input = this.sheetEl.querySelector('.vtm-search-input')
    this._searchIndex = 0
    input.addEventListener('input', () => { this._searchIndex = 0; this._renderSearchResults() })
    input.addEventListener('keydown', (event) => {
      const rows = [...this.sheetEl.querySelectorAll('.vtm-search-row')]
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        if (!rows.length) return
        this._searchIndex = (this._searchIndex + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
        rows.forEach((row, i) => row.classList.toggle('is-active', i === this._searchIndex))
      } else if (event.key === 'Enter') {
        event.preventDefault()
        rows[this._searchIndex]?.click()
      }
    })
    this.sheetEl.querySelector('.vtm-search-cancel')?.addEventListener('click', () => this.closeSheet())
    this._renderSearchResults()
    input.focus()
    this.win.requestAnimationFrame(() => input.focus())
  }

  _renderSearchResults () {
    const results = this.sheetEl.querySelector('.vtm-search-results')
    const input = this.sheetEl.querySelector('.vtm-search-input')
    if (!results || !input) return
    const view = this.view
    const query = input.value.trim().toLowerCase()
    const apps = view.allAppsForDisplay()
      .filter(app => !query || app.label.toLowerCase().includes(query))
      .sort((a, b) => {
        if (!query) return view.recents.findIndex(r => r.appId === a.id) - view.recents.findIndex(r => r.appId === b.id) || a.label.localeCompare(b.label)
        return a.label.toLowerCase().indexOf(query) - b.label.toLowerCase().indexOf(query) || a.label.localeCompare(b.label)
      })
      .slice(0, query ? 12 : 8)

    const notifications = query
      ? this.phone.getNotifications(view.viewingUser)
        .filter(n => `${n.title} ${n.body ?? ''}`.toLowerCase().includes(query))
        .slice(0, 5)
      : []

    results.innerHTML = `
      ${apps.length ? `<div class="vtm-search-section">${query ? 'Apps' : 'Suggestions'}</div>` : ''}
      ${apps.map(app => `
        <button type="button" class="vtm-search-row" data-app-id="${esc(app.id)}"${app.designed ? ' data-designed' : ''}${app.iconColor ? ` style="--vtm-app-color:${esc(app.iconColor)};"` : ''}>
          <span class="vtm-search-icon"><i class="${esc(app.icon)}"></i></span>
          <span class="vtm-search-label">${esc(app.label)}</span>
          ${app.badgeCount ? `<span class="vtm-phone-app-badge vtm-search-badge">${app.badgeCount}</span>` : ''}
        </button>`).join('')}
      ${notifications.length ? '<div class="vtm-search-section">Notifications</div>' : ''}
      ${notifications.map(n => `
        <button type="button" class="vtm-search-row vtm-search-row--note" data-nid="${esc(n.id)}">
          <span class="vtm-search-icon"><i class="${esc(n.icon)}"></i></span>
          <span class="vtm-search-label">${esc(n.title)}<small>${esc(n.body ?? '')}</small></span>
        </button>`).join('')}
      ${!apps.length && !notifications.length ? `<div class="vtm-nstack-empty">No results for "${esc(input.value)}"</div>` : ''}`

    view._decorateIcons?.()
    const rows = [...results.querySelectorAll('.vtm-search-row')]
    rows.forEach((row, i) => row.classList.toggle('is-active', i === this._searchIndex))
    rows.forEach(row => {
      row.addEventListener('click', () => {
        if (row.dataset.appId) {
          this.closeSheet()
          view.launchApp(row.dataset.appId)
        } else {
          const n = this.phone.getNotifications(view.viewingUser).find(x => x.id === row.dataset.nid)
          this.closeSheet()
          if (n) view.activateNotification(n)
        }
      })
    })
  }

  /** Called by the phone's shared ticker: relative times and auto-lock. */
  tick () {
    if (!this.frameVisible) return
    this.view.frameEl.querySelectorAll('.vtm-ncard-time[data-ts]').forEach(timeEl => {
      const label = relativeTime(Number(timeEl.dataset.ts))
      if (timeEl.textContent !== label) timeEl.textContent = label
    })
    const { autoLock } = getDeviceState()
    // Like a real phone, the screen dims for a few seconds before it locks.
    const idle = Date.now() - this.lastActivity
    this.el.classList.toggle('is-dimming', autoLock > 0 && this.view.canLock && !this.view.isLocked &&
      this.view.activeAppId !== 'vtm-chronicle-phone-calls' && idle > autoLock * 60000 - 10000)
    if (autoLock > 0 && this.view.canLock && !this.view.isLocked && Date.now() - this.lastActivity > autoLock * 60000) {
      // Never lock in the middle of a call.
      if (this.view.activeAppId === 'vtm-chronicle-phone-calls') return
      this.lastActivity = Date.now()
      this.view.lockNow()
    }
  }
}
