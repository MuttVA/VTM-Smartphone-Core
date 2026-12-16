/**
 * VtM Chronicle Suite — Phone
 *
 * The phone shell: a draggable toggle button, a lock screen shown first
 * every time the phone opens, and a "view" (either the docked frame, or a
 * popped-out browser window) that shows a paged, drag-to-reorder home
 * screen or one app's content. Sibling "app" modules call registerApp() to
 * add themselves — see the README for the contract.
 *
 * The actual rendering logic lives in PhoneView, reused identically by the
 * docked frame and any popped-out window so they never drift apart.
 *
 * Also ships a built-in "Customize" app (scripts/customize.js) for
 * per-player accent color, wallpapers, and lock screen PIN. The status bar
 * clock shows real time by default; a sibling module (e.g.
 * vtm-chronicle-phone-calendar) can call registerClockProvider() to show
 * in-character chronicle time instead.
 */

import {
  SystemLayer, getDeviceState, DEFAULT_DEVICE_STATE, reducedMotion, renderNotificationStack, esc
} from './system-ui.js'
import {
  DESIGNED_ICONS, CALENDAR_APP_ID, calendarFace, getBattery
} from './device.js'
import { installExtras } from './extras.js'
import { installTheater } from './theater.js'
import { installShare, installShareHooks } from './share.js'
import { installWide } from './wide.js'
import { installMove } from './move.js'
import { installBurners, installFlipKeys, patchActorLookup, ensureBurnerStore, isBurnerStore, isBurnerId } from './burners.js'
import {
  getWidgets, pageWidgets, widgetCells, widgetHTML, lockWidgetItems, LOCK_COLORS, WIDGET_KINDS, registerWidget,
  validAnchor, snapAnchor, overlaps, findFreeAnchor, gridPlacement, L
} from './widgets.js'
// Built-in apps added in 0.27. Imported here (not listed in module.json)
// so they load even before Foundry is restarted after the update.
import './photos.js'
import './clock-app.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const MODULE_ID = 'vtm-chronicle-phone'

/**
 * The suite's shared interface sounds (Chronicle Suite Core 0.3+); silently
 * does nothing on older Core. Obeys the phone's own Silent switch and
 * volume slider (Control Center).
 */
const uiSound = (name) => {
  const state = getDeviceState()
  if (state.silent || !(state.volume > 0)) return
  game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.(name, { volume: state.volume })
}
const CORE_ID = 'vtm-chronicle-core'
const TOGGLE_SIZE = 56
const DRAG_THRESHOLD = 6
/** Apps that sit in the bottom dock unless they say otherwise, like a real phone (Phone, Messages, Camera, the social app). */
/** What a burner flip phone has (0.30.1). Everything else stays off it. */
const BURNER_APPS = new Set(['vtm-chronicle-phone-calls', 'vtm-chronicle-phone-messages', 'vtm-chronicle-phone-contacts', 'vtm-phone-camera', 'vtm-phone-photos', 'vtm-phone-clock'])
const DEFAULT_DOCK = ['vtm-chronicle-phone-calls', 'vtm-chronicle-phone-messages', 'vtm-phone-camera', 'vtm-chronicle-phone-feed']
const APPS_PER_PAGE = 20
const dockRank = (app) => { const i = DEFAULT_DOCK.indexOf(app.id); return i === -1 ? 100 + app.order : i } // 4 columns x 5 rows — fills the screen instead of leaving it mostly empty
const SWIPE_THRESHOLD = 40
const LONG_PRESS_MS = 450
// The lock screen's Camera shortcut opens the built-in Camera (0.27).
const CAMERA_APP_ID = 'vtm-phone-camera'
const TICK_MS = 5000
const MAX_NOTIFICATIONS = 30
const BATTERY_DRAIN_MS = 4 * 60 * 1000
const BATTERY_CHARGE_MS = 45 * 1000

const DEFAULT_CUSTOMIZATION = {
  accentColor: '#8a2a3a',
  wallpaper: '',
  lockWallpaper: '',
  // Empty means "use the built-in synthesized tone" — set by uploading an
  // mp3 in Customize. Read by vtm-chronicle-phone-messages/-calls via
  // phone.getCustomization(identity), same identity-scoping (own account,
  // or an NPC's own Actor inside a GM's NPC Phone) as everything else here.
  ringtone: '',
  textTone: '',
  // Phone 0.26: the device itself. See scripts/device.js for the options.
  finish: 'graphite',
  iconStyle: 'default',
  // Phone 0.31: '' follows the table's default skin (world setting defaultSkin).
  skin: '',
  // Phone 0.27: lock screen clock style and the small widgets under it.
  lockFont: 'thin',
  wallMotion: false,
  lockColor: '',
  lockWidgets: []
}

function hexToRgb (hex) {
  const clean = hex.replace('#', '')
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean
  const value = parseInt(full, 16)
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 }
}

function lighten (hex, amount) {
  const { r, g, b } = hexToRgb(hex)
  const mix = (channel) => Math.round(channel + (255 - channel) * amount)
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`
}

function darken (hex, amount) {
  const { r, g, b } = hexToRgb(hex)
  const mix = (channel) => Math.round(channel * (1 - amount))
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`
}

function realTimeNoAmPm () {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(/\s?[AP]M$/i, '')
}

/**
 * Renders the lock screen / home screen / an app's content into a given
 * frame element. Used for both the docked phone and any popped-out window
 * — identical behavior, just a different target element and close callback.
 *
 * Phone 0.25: each view also owns a SystemLayer (scripts/system-ui.js) —
 * banners, Notification/Control Center, app switcher, Search, home bar —
 * re-attached after every render by _setHTML().
 */
class PhoneView {
  constructor (phone, frameEl, { onClose, viewingUserId = null, npcActorId = null, draggableFrame = false } = {}) {
    this.phone = phone
    this.frameEl = frameEl
    this.activeAppId = null
    this.activeAppParams = null
    this.currentPage = 0
    this._onClose = onClose
    // null = this view shows whoever is actually logged in (the normal
    // case). Set only for a GM's "View Player Phone" window, where this
    // view shows a specific player's data instead of the GM's own.
    this.viewingUserId = viewingUserId
    // Set only for a GM's "NPC Phone" window — pins context.actor (see
    // openApp() below) to this Actor instead of the viewing user's own
    // character, so apps like Messages act as this NPC. Everything else
    // (contacts, notes, wallpaper, etc.) still belongs to the GM's own
    // account, same as the GM's main phone.
    this.npcActorId = npcActorId
    // True for secondary floating frames (pop-out, View Player Phone, NPC
    // Phone) so their status bar can be used as a drag handle to reposition them.
    this.draggableFrame = draggableFrame
    // Every phone starts locked (see open()/_openSecondaryFrame(), which
    // always render the lock screen first). activeAppId === null is NOT a
    // safe proxy for "showing the home screen" — it's also true while
    // sitting on the lock screen, before unlockAndShow() has ever run — so
    // anything that force-refreshes the home screen (e.g. a badge update
    // from an incoming message) must check this too, or it'll render
    // straight through the PIN.
    this.isLocked = true
    /** 'lock' | 'home' | 'app' | 'panel' — what this view is showing right now. */
    this.mode = 'lock'
    /** Jiggle mode on the home screen (long-press an icon). */
    this.editMode = false
    /** An app to open right after the PIN is entered (tapped notification, Camera shortcut). */
    this.pendingOpen = null
    /** Recently used apps, newest first: { appId, params, scroll, snapshot, at }. */
    this.recents = []
    this._expandedGroups = new Set()
    this.system = new SystemLayer(this)
    this._wireImageRouting()
    this._wireHaptics()
  }

  /** The user whose data this view should read/write — usually game.user, except a GM's "View Player Phone" window. */
  get viewingUser () {
    if (!this.viewingUserId) return game.user
    return game.users.get(this.viewingUserId) ?? game.user
  }

  /** The Actor a GM's "NPC Phone" window is pinned to, or null everywhere else. */
  get pinnedActor () {
    return this.npcActorId ? (game.actors.get(this.npcActorId) ?? null) : null
  }

  /**
   * Who this view's personalization (wallpaper/accent color, icon layout
   * and overrides, lock PIN) belongs to. Normally the viewing user — but
   * for an NPC Phone it's the pinned NPC Actor instead, so customizing one
   * NPC's phone never bleeds into another NPC's, a player's, or the GM's
   * own main phone. Actor and User are both plain Documents with
   * getFlag/setFlag, so callers can treat this like a user without caring
   * which one it actually is. Deliberately NOT used for context.user (real
   * account/permissions) or the weather/notifications providers, which
   * stay tied to the actual viewing user.
   */
  get customizationIdentity () {
    return this.pinnedActor ?? this.viewingUser
  }

  /** True only for the GM's own literal main phone — not a pop-out, not "View Player Phone", not an NPC Phone. That one view shows the GM Panel instead of a simulated personal phone. */
  get isGmMainView () {
    return this === this.phone.mainView && game.user.isGM
  }

  /** True for a view of your own phone (not a GM's look at a player's phone, not an NPC Phone). */
  get isOwnView () {
    return !this.viewingUserId && !this.npcActorId
  }

  /** Whether this view has a lock screen at all — the GM Panel, a GM's View Player Phone and NPC Phones don't. */
  get canLock () {
    return !this.isGmMainView && !this.viewingUserId && !this.npcActorId
  }

  get _pin () {
    return this.customizationIdentity.getFlag(MODULE_ID, 'lockPin') || null
  }

  /** Every render goes through here so the system layer is re-attached on top. */
  _setHTML (html, mode) {
    this.mode = mode
    this.frameEl.innerHTML = html
    this.frameEl.dataset.mode = mode
    this.system.attach()
    this._afterRenderWide?.()
    this._afterRenderMove?.()
  }

  // ------------------------------------------------------------ lifecycle

  async unlockAndShow () {
    this.isLocked = false
    uiSound('open')
    const pending = this.pendingOpen
    this.pendingOpen = null
    if (pending && this.phone.apps.has(pending.appId)) await this.openApp(pending.appId, pending.params)
    else if (this.activeAppId) await this.openApp(this.activeAppId, this.activeAppParams, { animate: 'unlock' })
    else await this.goHome({ from: 'unlock' })
  }

  async goHome ({ from = null } = {}) {
    this._rememberActiveApp()
    this.activeAppId = null
    this.activeAppParams = null
    this.system.closeSheet()
    if (this.isGmMainView) await this.renderGmPanel()
    else await this._renderHome()
    if (from === 'back' || from === 'app') this._animate('home')
    else if (from === 'unlock') this._animate('unlock')
  }

  /** Home bar swipe/click: unlock from the lock screen, go Home from an app, leave jiggle mode on Home. */
  async homeGesture () {
    if (this.system.sheetKind) { this.system.closeSheet(); return }
    if (this.mode === 'lock') {
      if (this._pin) this._revealPin()
      else await this.unlockAndShow()
      return
    }
    if (this.mode === 'app') { await this.goHome({ from: 'app' }); return }
    if (this.mode === 'home') {
      if (this.editMode) { this.setEditMode(false); return }
      if (this.currentPage !== 0) this._goToPage(0)
    }
  }

  async lockNow () {
    if (!this.canLock) return
    this._rememberActiveApp()
    this.system.closeSheet()
    this.setEditMode(false, { silent: true })
    uiSound('close')
    await this.renderLockScreen()
  }

  /**
   * @param {string} id - the app's registered id
   * @param {object} [params] - passed through to the app as context.params,
   *   e.g. so Contacts can open Messages directly into one conversation.
   * @param {object} [options]
   * @param {Element} [options.originEl] - the icon it was opened from, for the zoom-in.
   * @param {boolean|string} [options.animate] - false to skip the transition.
   * @param {number[]} [options.restoreScroll] - scroll positions to put back (app switcher resume).
   */
  async openApp (id, params = null, { originEl = null, animate = true, restoreScroll = null } = {}) {
    const app = this.phone.apps.get(id)
    if (!app || !this.phone.appAllowedFor(app, this.customizationIdentity)) return this.goHome()
    if (this._renderIfDead()) return

    if (this.activeAppId && this.activeAppId !== id) this._rememberActiveApp()
    this.system.closeSheet()
    this.setEditMode(false, { silent: true })
    const originRect = originEl ? this._relativeRect(originEl) : null

    this.activeAppId = id
    this.activeAppParams = params
    uiSound('tap')
    try {
      const viewingUser = this.viewingUser
      const { label } = this._resolveAppDisplay(app, viewingUser, this.pinnedActor)
      const html = await foundry.applications.handlebars.renderTemplate(
        `modules/${MODULE_ID}/templates/app-shell.hbs`,
        { label }
      )
      this._setHTML(html, 'app')
      this._wireChrome()
      this.updateClockNow()

      const context = {
        user: viewingUser,
        actor: this.pinnedActor ?? viewingUser.character ?? (viewingUser.id === game.user.id ? canvas?.tokens?.controlled?.[0]?.actor : null) ?? null,
        // Distinct from "actor" being merely set — an app needs to tell a
        // real NPC Phone apart from the GM's own main phone just happening
        // to have a token selected on canvas, since only the former should
        // treat that actor as its customization/personalization identity.
        isNpcPhone: !!this.pinnedActor,
        params: params ?? {},
        // Bound to THIS view, not necessarily the main phone — an app
        // rendered inside a pop-out or "View Player Phone" frame should
        // navigate within that same frame, not jump to the main phone.
        openApp: (targetId, targetParams) => this.openApp(targetId, targetParams),
        goHome: () => this.goHome({ from: 'app' }),
        // Phone 0.32: sideways (wide-screen) mode. `wide` is the orientation
        // at render time; turning the phone does not re-render (see wide.js).
        wide: !!this.wide,
        isWide: () => !!this.wide,
        view: this
      }
      const contentEl = this.frameEl.querySelector('.vtm-phone-screen')
      if (animate) this._animate(originRect ? 'zoom' : (animate === 'unlock' ? 'unlock' : 'fade'), originRect)
      await app.render(contentEl, context)
      this._touchRecent(id, params)
      if (restoreScroll) this._restoreScroll(contentEl, restoreScroll)
    } catch (err) {
      // However this app is broken, the phone itself (Back/Close) must stay usable.
      console.error(`${MODULE_ID} | "${id}" app failed to render`, err)
      ui.notifications.error(game.i18n.format(`${MODULE_ID}.errors.AppRenderFailed`, { app: id }))
    }
  }

  /** Open an app from anywhere in the system UI (Search, Control Center, App Library). */
  async launchApp (appId) {
    if (this.isLocked && this.canLock) {
      this.pendingOpen = { appId, params: null }
      if (this._pin) { this._revealPin(); return }
      this.isLocked = false
    }
    await this.openApp(appId)
  }

  /** App switcher: reopen an app with the params and scroll it had when you left. */
  async resumeApp (appId) {
    const recent = this.recents.find(r => r.appId === appId)
    if (this.activeAppId === appId) return
    await this.openApp(appId, recent?.params ?? null, { animate: 'fade', restoreScroll: recent?.scroll ?? null })
    const app = this.phone.apps.get(appId)
    if (recent?.own != null && app?.restoreState && this.activeAppId === appId) this._restoreAppState(app, { own: recent.own, fields: null })
  }

  forgetRecent (appId) {
    this.recents = this.recents.filter(r => r.appId !== appId)
  }

  /** Tapped banner / Notification Center / lock screen card: clear it and open where it points. */
  async activateNotification (n) {
    if (!n) return
    this.system.closeSheet()
    this.phone.removeNotification(n.id, this.viewingUser)
    // A notification for a phone you've been handed opens that phone.
    if (n.params?.heldPhone && this.isOwnView) {
      const { heldPhone, ...rest } = n.params
      await this.phone.openHeldPhone(heldPhone, { appId: n.appId, params: rest })
      return
    }
    const target = n.appId && this.phone.apps.has(n.appId) ? { appId: n.appId, params: n.params ?? null } : null
    if (this.isLocked && this.canLock) {
      this.pendingOpen = target
      if (this._pin) { this._revealPin(); return }
      await this.unlockAndShow()
      return
    }
    if (target) await this.openApp(target.appId, target.params)
  }

  /** Every app with its display info, for Search and the App Library. */
  allAppsForDisplay () {
    return [...this.phone.apps.values()].filter(app => this.phone.appAllowedFor(app, this.customizationIdentity)).map(app => this._displayApp(app))
  }

  /**
   * Everything a home-screen icon needs. `designed` marks the suite's own
   * apps that get a designed icon (device.css) unless the player picked
   * their own color; `iconColor` is the inline color to use otherwise.
   */
  _displayApp (app) {
    const user = this.viewingUser
    const identity = this.customizationIdentity
    const pinnedActor = this.pinnedActor
    const override = this.phone.getIconOverride(app.id, identity)
    const withOverride = this.phone.withIconOverride(app, identity)
    const shown = this._resolveAppDisplay(withOverride, user, pinnedActor)
    const designed = DESIGNED_ICONS.has(app.id) && !override?.color
    return {
      ...withOverride,
      ...shown,
      designed,
      iconColor: designed ? null : shown.color,
      badgeCount: this._badgeCount(app, user, pinnedActor)
    }
  }

  /** The Calendar icon shows the (in-character) weekday and date, like a real one. */
  _decorateIcons () {
    let face = null
    this.frameEl.querySelectorAll(`[data-app-id="${CALENDAR_APP_ID}"][data-designed]`).forEach(el => {
      const icon = el.matches('.vtm-phone-dock-app') ? el : el.querySelector('.vtm-phone-app-icon, .vtm-phone-library-icon, .vtm-search-icon')
      if (!icon) return
      if (!face) {
        let text = ''
        try { text = this._dateText() } catch (err) { text = '' }
        face = calendarFace(text)
      }
      icon.classList.add('vtm-cal-icon')
      icon.querySelector(':scope > i')?.remove()
      let faceEl = icon.querySelector(':scope > .vtm-cal-face')
      if (!faceEl) {
        faceEl = icon.ownerDocument.createElement('span')
        faceEl.className = 'vtm-cal-face'
        icon.prepend(faceEl)
      }
      faceEl.innerHTML = `<span class="vtm-cal-wd">${face.weekday}</span><span class="vtm-cal-day">${face.day}</span>`
    })
  }

  _touchRecent (appId, params) {
    const existing = this.recents.find(r => r.appId === appId)
    this.recents = [
      { scroll: null, snapshot: null, ...existing, appId, params, at: Date.now() },
      ...this.recents.filter(r => r.appId !== appId)
    ].slice(0, 8)
  }

  /** Saves the open app's scroll positions and a static picture of it for the app switcher. */
  _rememberActiveApp () {
    if (this.mode !== 'app' || !this.activeAppId) return
    const recent = this.recents.find(r => r.appId === this.activeAppId)
    if (!recent) return
    const screen = this.frameEl.querySelector('.vtm-phone-screen')
    if (!screen) return
    recent.params = this.activeAppParams
    recent.scroll = this._captureScroll(screen)
    recent.snapshot = this._snapshot()
    // Phone 0.32: an app that keeps its own view state (registerApp saveState) gets it back on resume.
    const app = this.phone.apps.get(this.activeAppId)
    if (app?.saveState) {
      try { recent.own = app.saveState(screen) ?? null } catch (err) { console.error(`${MODULE_ID} | "${app.id}" saveState threw`, err) }
    }
  }

  _captureScroll (screen) {
    const all = [screen, ...screen.querySelectorAll('*')]
    const out = []
    all.forEach((el, i) => { if (el.scrollTop > 0) out.push([i, el.scrollTop]) })
    return out
  }

  _restoreScroll (screen, saved) {
    if (!saved?.length) return
    const win = this.frameEl.ownerDocument.defaultView ?? window
    // Two frames: apps often finish laying out (images, async lists) after render resolves.
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
      const all = [screen, ...screen.querySelectorAll('*')]
      for (const [i, top] of saved) if (all[i]) all[i].scrollTop = top
    }))
  }

  /** An inert copy of the current screen for the switcher card — no ids, media or iframes. */
  _snapshot () {
    const doc = this.frameEl.ownerDocument
    const shot = doc.createElement('div')
    shot.className = 'vtm-switcher-snapshot'
    for (const child of this.frameEl.children) {
      if (child === this.system.el) continue
      shot.appendChild(child.cloneNode(true))
    }
    shot.querySelectorAll('video, audio, iframe, canvas, script').forEach(el => el.remove())
    shot.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'))
    shot.querySelectorAll('input, textarea, select, button').forEach(el => el.setAttribute('tabindex', '-1'))
    return shot
  }

  // ------------------------------------------------------------ motion

  _relativeRect (el) {
    const frame = this.frameEl.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    return { x: rect.left - frame.left + rect.width / 2, y: rect.top - frame.top + rect.height / 2 }
  }

  /**
   * Screen transitions with the Web Animations API, fill: none, so nothing
   * is left with a transform afterwards (the Map app's expanded mode needs
   * its ancestors transform-free).
   */
  _animate (kind, origin = null) {
    if (reducedMotion()) return
    const children = [...this.frameEl.children].filter(el => el !== this.system.el && el !== this.system.wallEl)
    const ease = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
    for (const el of children) {
      if (typeof el.animate !== 'function') continue
      if (kind === 'zoom' && origin) {
        el.style.transformOrigin = `${origin.x - el.offsetLeft}px ${origin.y - el.offsetTop}px`
        el.animate([
          { transform: 'scale(0.18)', opacity: 0 },
          { transform: 'scale(1)', opacity: 1 }
        ], { duration: 320, easing: ease }).finished.then(() => { el.style.transformOrigin = '' }).catch(() => {})
      } else if (kind === 'home') {
        el.animate([
          { transform: 'scale(1.08)', opacity: 0.2 },
          { transform: 'scale(1)', opacity: 1 }
        ], { duration: 300, easing: ease })
      } else if (kind === 'unlock') {
        el.animate([
          { transform: 'translateY(24px) scale(0.97)', opacity: 0 },
          { transform: 'none', opacity: 1 }
        ], { duration: 340, easing: ease })
      } else {
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' })
      }
    }
  }

  close () {
    this.system.closeSheet()
    this.setEditMode(false, { silent: true })
    this._onClose?.()
  }

  /** Secondary frames only (pop-out, View Player Phone, NPC Phone) — hides without discarding state, so reopening it (e.g. from the NPC Phones list) shows it exactly as it was left. */
  minimize () {
    this.frameEl.classList.add('hidden')
  }

  _wireMinimize () {
    const button = this.frameEl.querySelector('[data-action="phone-minimize"]')
    if (!button) return
    if (this.draggableFrame) button.addEventListener('click', () => this.minimize())
    else button.classList.add('hidden')
  }

  // ------------------------------------------------------------ lock screen

  /** A flat battery shows a black screen with an empty battery instead of anything else. Returns true if it did. */
  _renderIfDead () {
    if (this.isGmMainView) return false
    if (this._renderIfSeized()) return true
    const battery = getBattery(this.customizationIdentity)
    if (battery.level > 0 || battery.charging) return false
    this.activeAppId = null
    this.isLocked = true
    this._setHTML(`
      <div class="vtm-dead">
        <button type="button" class="vtm-phone-icon-btn vtm-lock-close" data-action="phone-close" title="Close"><i class="fa-solid fa-xmark"></i></button>
        <div class="vtm-dead-batt"><span></span></div>
        <div class="vtm-dead-hint"><i class="fa-solid fa-plug"></i></div>
      </div>`, 'dead')
    this.frameEl.querySelector('[data-action="phone-close"]')?.addEventListener('click', () => this.close())
    return true
  }

  async renderLockScreen () {
    if (this._renderIfDead()) return
    this.isLocked = true
    try {
      const viewingUser = this.viewingUser
      const custom = this.phone.getCustomization(this.customizationIdentity)
      const { wallpaper, lockWallpaper } = custom
      const pin = this._pin
      const lockColor = custom.lockColor === 'accent' ? 'var(--vtm-phone-accent-soft)' : (LOCK_COLORS[custom.lockColor] ?? '')
      const state = getDeviceState()
      const cameraAppId = this.phone.apps.has(CAMERA_APP_ID) ? CAMERA_APP_ID : null

      const html = await foundry.applications.handlebars.renderTemplate(
        `modules/${MODULE_ID}/templates/lock-screen.hbs`,
        {
          wallpaper: lockWallpaper || wallpaper,
          timeLabel: this._clockText(),
          dateLabel: this._dateText(),
          requiresPin: !!pin,
          weather: this.phone.weatherProvider?.(viewingUser) ?? null,
          focusOn: state.dnd,
          flashlightOn: state.flashlight,
          cameraAppId,
          lockFont: custom.lockFont || 'thin',
          lockColor: lockColor && lockColor !== '#ffffff' ? lockColor : '',
          lockWidgets: lockWidgetItems(this.phone, this, custom.lockWidgets ?? []),
          // The lock widgets already show the weather; don't repeat it.
          weatherHidden: (custom.lockWidgets ?? []).includes('weather')
        }
      )
      this._setHTML(html, 'lock')
      this.renderLockNotifications()
      this._wireLockScreen(pin)
      if (this.isOwnView) this.phone.markNotificationsSeen(viewingUser)
    } catch (err) {
      console.error(`${MODULE_ID} | Failed to render the lock screen`, err)
      ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.HomeRenderFailed`))
    }
  }

  /** Just the lock screen's notification stack — re-run when notifications change, without resetting a half-typed PIN. */
  renderLockNotifications () {
    if (this.mode !== 'lock') return
    renderNotificationStack(this.frameEl.querySelector('.vtm-lock-notifications'), this)
  }

  _revealPin () {
    const area = this.frameEl.querySelector('.vtm-lock-pin-area')
    if (!area) return
    area.classList.remove('hidden')
    this.frameEl.querySelector('.vtm-lock-screen')?.classList.add('is-entering-pin')
  }

  _hidePin () {
    this.frameEl.querySelector('.vtm-lock-pin-area')?.classList.add('hidden')
    this.frameEl.querySelector('.vtm-lock-screen')?.classList.remove('is-entering-pin')
    this.pendingOpen = null
  }

  _wireLockScreen (pin) {
    this.frameEl.querySelector('[data-action="phone-close"]')?.addEventListener('click', () => this.close())
    this._wireMinimize()

    this.frameEl.querySelector('[data-action="lock-flashlight"]')?.addEventListener('click', async (event) => {
      event.stopPropagation()
      const on = !getDeviceState().flashlight
      await this.phone.setDeviceState({ flashlight: on })
      event.currentTarget?.classList?.toggle('is-on', on)
    })
    this.frameEl.querySelector('[data-action="lock-camera"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      this.launchApp(CAMERA_APP_ID)
    })

    // Drag the lock screen itself upward to unlock (or reveal the keypad).
    const screen = this.frameEl.querySelector('.vtm-lock-screen')
    const passive = this.frameEl.querySelector('.vtm-lock-passive')
    if (passive && screen) {
      passive.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || event.target.closest('.vtm-ncard, button')) return
        const startY = event.clientY
        const win = this.frameEl.ownerDocument.defaultView ?? window
        let dy = 0
        const onMove = (moveEvent) => {
          dy = Math.min(0, moveEvent.clientY - startY)
          if (dy < -6 && !reducedMotion()) passive.style.transform = `translateY(${dy / 2.5}px)`
          passive.style.opacity = String(Math.max(0.4, 1 + dy / 300))
        }
        const onUp = () => {
          win.removeEventListener('pointermove', onMove)
          win.removeEventListener('pointerup', onUp)
          passive.style.transform = ''
          passive.style.opacity = ''
          if (dy < -60) {
            this._swallowNextClick(passive)
            this.homeGesture()
          }
        }
        win.addEventListener('pointermove', onMove)
        win.addEventListener('pointerup', onUp)
      })
    }

    if (!pin) {
      this.frameEl.querySelector('[data-action="unlock"]')?.addEventListener('click', (event) => {
        if (event.target.closest('.vtm-ncard')) return
        this.unlockAndShow()
      })
      return
    }

    // Tapping the passive view reveals the PIN pad instead of unlocking
    // directly — matches swipe-up-to-reveal-passcode on a real lock screen.
    this.frameEl.querySelector('[data-action="reveal-pin"]')?.addEventListener('click', (event) => {
      if (event.target.closest('.vtm-ncard')) return
      this._revealPin()
    })

    let entered = ''
    const dots = this.frameEl.querySelectorAll('.vtm-lock-pin-dot')
    const updateDots = () => dots.forEach((dot, i) => dot.classList.toggle('is-filled', i < entered.length))
    const shake = () => {
      const area = this.frameEl.querySelector('.vtm-lock-pin-area')
      area?.classList.add('shake')
      setTimeout(() => area?.classList.remove('shake'), 400)
    }
    const press = (key) => {
      if (key === 'cancel') { entered = ''; updateDots(); this._hidePin(); return }
      if (key === 'back') entered = entered.slice(0, -1)
      else if (entered.length < 4) entered += key
      updateDots()

      if (entered.length === 4) {
        if (entered === pin) {
          this.unlockAndShow()
        } else {
          shake()
          uiSound('error')
          setTimeout(() => { entered = ''; updateDots() }, 400)
        }
      }
    }

    this.frameEl.querySelectorAll('[data-key]').forEach(button => {
      button.addEventListener('click', () => press(button.dataset.key))
    })

    // Typing the PIN on a real keyboard works too, while the keypad is showing.
    const area = this.frameEl.querySelector('.vtm-lock-pin-area')
    area?.setAttribute('tabindex', '-1')
    const onKey = (event) => {
      if (this.mode !== 'lock' || !area?.isConnected) {
        this.frameEl.ownerDocument.removeEventListener('keydown', onKey)
        return
      }
      if (area.classList.contains('hidden') || !this.frameEl.matches(':hover')) return
      if (/^[0-9]$/.test(event.key)) press(event.key)
      else if (event.key === 'Backspace') press('back')
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    this.frameEl.ownerDocument.addEventListener('keydown', onKey)
  }

  /** After a swipe gesture, the pointerup also fires a click on the same element; eat that one. */
  _swallowNextClick (el) {
    const eat = (event) => { event.stopPropagation(); event.preventDefault() }
    el.addEventListener('click', eat, { capture: true, once: true })
    setTimeout(() => el.removeEventListener('click', eat, { capture: true }), 50)
  }

  // ------------------------------------------------------------ GM panel

  /**
   * Replaces the lock+home screen on the GM's own main phone. The GM
   * doesn't have a character of their own to text/call as — they voice
   * NPCs — so a simulated personal phone (lock PIN, wallpaper, a
   * drag-to-reorder icon grid) never made sense for this view. Instead:
   * the NPC roster (open a Phone "as" any of them), the Player Phones
   * list, and quick access to whichever apps opted in as `adminAccess`
   * (Calendar, Weather) for their GM-only controls.
   */
  async renderGmPanel () {
    this.isLocked = false
    this.activeAppId = null
    try {
      const roster = this.phone.getNpcRoster()
        .map(actorId => game.actors.get(actorId))
        .filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(actor => {
          const holder = actor.getFlag(MODULE_ID, 'heldBy') ?? ''
          return {
            id: actor.id,
            name: actor.name,
            img: this.phone.portraitOf?.(actor) || actor.img,
            heldByName: holder ? (game.users.get(holder)?.character?.name ?? game.users.get(holder)?.name ?? '') : '',
            holderOptions: [{ id: '', name: L('burner.Nobody', 'Not handed out'), selected: !holder },
              ...game.users.filter(u => !u.isGM).map(u => ({ id: u.id, name: u.character?.name ?? u.name, selected: u.id === holder }))]
          }
        })

      // Burner phones (0.29): just numbers, no Actors.
      const playerOptions = (holder) => [{ id: '', name: L('burner.Nobody', 'Not handed out'), selected: !holder },
        ...game.users.filter(u => !u.isGM).map(u => ({ id: u.id, name: u.character?.name ?? u.name, selected: u.id === holder }))]
      const burners = (this.phone.burners?.() ?? []).map(b => ({
        id: b.id,
        number: b.displayNumber,
        label: b.label,
        img: b.img,
        dead: b.dead,
        known: (b._rec?.knownBy ?? []).length,
        holderOptions: playerOptions(b.heldBy ?? '')
      }))
      const newBurnerOptions = game.users.filter(u => !u.isGM).map(u => ({ id: u.id, name: u.character?.name ?? u.name }))

      const rosterIds = new Set(this.phone.getNpcRoster())
      const playerActorIds = new Set(game.users.filter(u => !u.isGM && u.character).map(u => u.character.id))
      const availableToAdd = chronicleActors()
        .filter(a => !rosterIds.has(a.id) && !playerActorIds.has(a.id))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(a => ({ id: a.id, name: a.name }))

      const levels = [100, 80, 60, 40, 20, 10, 5, 0]
      const signals = [['', 'Auto'], ['4', '4 bars'], ['3', '3 bars'], ['2', '2 bars'], ['1', '1 bar'], ['0', 'No service']]
      const players = game.users.filter(u => !u.isGM).map(u => {
        const character = u.character
        const name = character?.name ?? u.name
        const battery = getBattery(u)
        const forced = u.getFlag(MODULE_ID, 'signal')
        const signalValue = forced === undefined || forced === null ? '' : String(forced)
        const levelOptions = [...new Set([...levels, battery.level])].sort((a, b) => b - a)
          .map(level => ({ value: level, label: `${level}%`, selected: level === battery.level }))
        // Who this player plays: their assigned Character (User Configuration). The GM can set it right here.
        const ownedPcs = chronicleActors()
          .filter(a => a.testUserPermission?.(u, 'OWNER') && a.type !== 'spc' && a.type !== 'group')
          .sort((a, b) => a.name.localeCompare(b.name))
        const characterOptions = [
          { value: '', label: L('gm.NoCharacter', 'No character assigned'), selected: !character },
          ...(character && !ownedPcs.includes(character) ? [character] : []).concat(ownedPcs)
            .map(a => ({ value: a.id, label: a.name, selected: a.id === character?.id }))
        ]
        return {
          id: u.id,
          name,
          userName: u.name,
          hasCharacter: !!character,
          characterOptions,
          seized: this.phone.isSeized(u),
          img: character ? (this.phone.portraitOf?.(character) || character.img) : null,
          initial: name.charAt(0).toUpperCase(),
          battery,
          levelOptions,
          signalOptions: signals.map(([value, label]) => ({ value, label, selected: value === signalValue }))
        }
      })

      const settingsApps = [...this.phone.apps.values()]
        .filter(app => app.adminAccess)
        .sort((a, b) => a.order - b.order)
        // label/icon/color may be functions (the Bank's follow the character), so resolve them
        // the same way the home screen does instead of localizing the raw value.
        .map(app => ({ id: app.id, ...this.phone.resolveAppDisplay(app, game.user, null) }))

      const html = await foundry.applications.handlebars.renderTemplate(
        `modules/${MODULE_ID}/templates/gm-panel.hbs`,
        {
          roster,
          burners,
          newBurnerOptions,
          availableToAdd,
          players,
          settingsApps,
          sceneName: canvas?.scene?.navName || canvas?.scene?.name || '',
          sceneSignalOptions: canvas?.scene
            ? signals.map(([value, label]) => {
              const current = canvas.scene.getFlag(MODULE_ID, 'signal')
              const cur = current === undefined || current === null ? '' : String(current)
              return { value, label: value === '' ? L('signal.NoRule', 'Normal') : label, selected: value === cur }
            })
            : null
        }
      )
      this._setHTML(html, 'panel')
      this._wireGmPanel()
      this.updateClockNow()
    } catch (err) {
      console.error(`${MODULE_ID} | Failed to render the GM panel`, err)
      ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.HomeRenderFailed`))
    }
  }

  _wireGmPanel () {
    this.frameEl.querySelector('[data-action="phone-close"]')?.addEventListener('click', () => this.close())

    this.frameEl.querySelectorAll('[data-action="open-npc-phone"]').forEach(button => {
      button.addEventListener('click', () => this.phone.openNpcPhone(button.dataset.actorId))
    })

    this.frameEl.querySelectorAll('[data-action="remove-npc"]').forEach(button => {
      button.addEventListener('click', async (event) => {
        event.stopPropagation()
        await this.phone.removeFromNpcRoster(button.dataset.actorId)
        await this.renderGmPanel()
      })
    })

    const addForm = this.frameEl.querySelector('.vtm-gm-panel-add-npc-form')
    addForm?.addEventListener('submit', async (event) => {
      event.preventDefault()
      const actorId = new FormData(addForm).get('actorId')
      if (!actorId) return
      await this.phone.addToNpcRoster(actorId.toString())
      await this.renderGmPanel()
    })

    this.frameEl.querySelectorAll('[data-action="view-player-phone"]').forEach(button => {
      button.addEventListener('click', (event) => {
        if (event.target.closest('.vtm-gm-device')) return
        this.phone.viewPlayerPhone(button.dataset.userId)
      })
    })

    // Per-player battery, charging and signal: story tools for the GM.
    this.frameEl.querySelectorAll('.vtm-gm-device').forEach(row => {
      const user = game.users.get(row.dataset.userId)
      if (!user) return
      row.addEventListener('click', (event) => event.stopPropagation())
      row.querySelector('[data-device="level"]')?.addEventListener('change', (event) => this.phone.setBattery(user, { level: Number(event.target.value) }))
      row.querySelector('[data-device="charging"]')?.addEventListener('click', () => this.phone.setBattery(user, { charging: !getBattery(user).charging }))
      row.querySelector('[data-device="signal"]')?.addEventListener('change', (event) => this.phone.setSignal(user, event.target.value))
      row.querySelector('[data-device="seize"]')?.addEventListener('click', () => this.phone.setSeized(user, !this.phone.isSeized(user)))
      row.querySelector('[data-device="character"]')?.addEventListener('change', async (event) => {
        await user.update({ character: event.target.value || null })
        this.renderGmPanel()
      })
      row.querySelector('[data-device="photo"]')?.addEventListener('click', async () => {
        const path = await this.phone.pickImage({ view: this, title: L('photos.SendTo', 'Send a photo') })
        if (path) {
          await this.phone.sendPhoto(user, path, { from: L('photos.Unknown', 'Unknown number') })
          ui.notifications.info(L('photos.Sent', 'Photo sent.'))
        }
      })
    })

    this.frameEl.querySelector('[data-action="scene-signal"]')?.addEventListener('change', (event) => this.phone.setSceneSignal(canvas?.scene, event.target.value))
    // One step: pick who gets it (or "Keep it") and the burner exists.
    this.frameEl.querySelector('[data-action="new-burner"]')?.addEventListener('change', async (event) => {
      const value = event.target.value
      if (value === '') return
      await this.phone.createBurner({ holder: value === '__keep' ? null : value })
      await this.renderGmPanel()
    })
    this.frameEl.querySelectorAll('[data-action="burner-label"]').forEach(input => {
      input.addEventListener('click', (event) => event.stopPropagation())
      input.addEventListener('keydown', (event) => { event.stopPropagation(); if (event.key === 'Enter') input.blur() })
      input.addEventListener('change', () => this.phone.renameBurner(input.dataset.actorId, input.value))
    })
    this.frameEl.querySelectorAll('[data-action="delete-burner"]').forEach(button => {
      button.addEventListener('click', async (event) => {
        event.stopPropagation()
        await this.phone.deleteBurner(button.dataset.actorId)
        await this.renderGmPanel()
      })
    })
    this.frameEl.querySelectorAll('[data-action="hand-phone"]').forEach(select => {
      select.addEventListener('click', (event) => event.stopPropagation())
      select.addEventListener('change', (event) => this.phone.handPhone(select.dataset.actorId, event.target.value || null))
    })
    this.frameEl.querySelectorAll('[data-action="destroy-phone"]').forEach(button => {
      button.addEventListener('click', async (event) => {
        event.stopPropagation()
        await this.phone.destroyPhone(button.dataset.actorId)
        await this.renderGmPanel()
      })
    })

    this.frameEl.querySelectorAll('[data-action="open-settings-app"]').forEach(button => {
      button.addEventListener('click', () => this.openApp(button.dataset.appId, null, { originEl: button.querySelector('.vtm-phone-item-avatar') }))
    })
  }

  // --------------------------------------------------------------- home

  _badgeCount (app, user, pinnedActor) {
    if (!app.badge) return 0
    try {
      return Number(app.badge(user, pinnedActor)) || 0
    } catch (err) {
      console.error(`${MODULE_ID} | "${app.id}" app's badge() threw`, err)
      return 0
    }
  }

  /**
   * label/icon/color can each be a plain value (the common case, run
   * through i18n.localize for label) or a function of (user, pinnedActor)
   * for an app that looks different depending on who's looking — e.g.
   * Messages renaming itself for a Coterie member's own phone. A per-user
   * icon override (Customize) still wins over either, via withIconOverride().
   */
  _resolveAppDisplay (app, user, pinnedActor) {
    return this.phone.resolveAppDisplay(app, user, pinnedActor)
  }

  /** Grid pages plus the App Library page at the end. */
  get _pageCount () {
    return (this._gridPageCount ?? 1) + 1
  }

  async _renderHome () {
    if (this._renderIfDead()) return
    this.isLocked = false
    try {
      const viewingUser = this.viewingUser
      const identity = this.customizationIdentity
      const pinnedActor = this.pinnedActor

      const dockApps = this.phone.dockApps(identity).map(app => this._displayApp(app))
        .map(app => this._displayApp(app))

      const pages = this.phone.getLayout(identity).map((page, index) => ({
        index,
        widgets: pageWidgets(this.phone, this, page.widgets, index),
        slots: page.slots.map(({ slot, app }) => {
          const style = gridPlacement(slot)
          if (!app) return { slot, style, app: null }
          return { slot, style, app: this._displayApp(app) }
        })
      }))
      this._gridPageCount = pages.length
      this.currentPage = Math.min(Math.max(this.currentPage, 0), this._pageCount - 1)

      let lastLetter = null
      const libraryApps = this.allAppsForDisplay()
        .sort((a, b) => a.label.localeCompare(b.label))
        .map(app => {
          const letter = (app.label.charAt(0) || '#').toUpperCase()
          const out = { ...app, letter: letter !== lastLetter ? letter : null }
          lastLetter = letter
          return out
        })

      const pageDots = [
        ...pages.map((_, i) => ({ index: i, number: i + 1, isActive: i === this.currentPage })),
        { index: pages.length, isLibrary: true, isActive: this.currentPage === pages.length }
      ]

      const html = await foundry.applications.handlebars.renderTemplate(
        `modules/${MODULE_ID}/templates/phone-home.hbs`,
        {
          pages,
          currentPage: this.currentPage,
          editMode: this.editMode,
          libraryApps,
          dockApps,
          pageDots,
          canAddWidgets: Object.values(WIDGET_KINDS).some(k => k.available(this.phone))
        }
      )
      this._setHTML(html, 'home')
      this._wireChrome()
      this.updateClockNow()
      this._wireHomeInteractions()
      this._decorateIcons()
      this._homeSignature = this._appSignature()
    } catch (err) {
      console.error(`${MODULE_ID} | Failed to render the home screen`, err)
      ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.HomeRenderFailed`))
    }
  }

  /** Which apps exist; when this changes the home screen needs a full render, otherwise badges are patched in place. */
  _appSignature () {
    return [...this.phone.apps.keys()].sort().join('|')
  }

  /**
   * Cheap refresh for badge changes: rewrites only the badge counts on the
   * icons already on screen instead of re-rendering the whole home screen
   * (which also kept resetting a drag or a half-swiped page).
   */
  refreshHome () {
    if (this.mode !== 'home' || this.isLocked) return
    if (this._homeSignature !== this._appSignature()) { this._renderHome(); return }
    const user = this.viewingUser
    const pinnedActor = this.pinnedActor
    const counts = new Map()
    for (const app of this.phone.apps.values()) counts.set(app.id, this._badgeCount(app, user, pinnedActor))
    this.frameEl.querySelectorAll('[data-app-id], [data-launch-app], [data-badge-for]').forEach(el => {
      const id = el.dataset.appId ?? el.dataset.launchApp ?? el.dataset.badgeFor
      const badge = el.matches('.vtm-phone-app-badge') ? el : el.querySelector('.vtm-phone-app-badge')
      if (!badge || !counts.has(id)) return
      const count = counts.get(id)
      const text = count ? String(count) : ''
      if (badge.textContent !== text) badge.textContent = text
      badge.classList.toggle('hidden', !count)
    })
    this.refreshWidgets()
  }

  _wireHomeInteractions () {
    // Dock icons aren't reorderable — plain click-to-open.
    this.frameEl.querySelectorAll('.vtm-phone-dock-app').forEach(el => {
      el.addEventListener('click', () => { if (!this.editMode) this.openApp(el.dataset.appId, null, { originEl: el }) })
    })

    this.frameEl.querySelectorAll('[data-launch-app]').forEach(el => {
      el.addEventListener('click', () => this.openApp(el.dataset.launchApp, null, { originEl: el.querySelector('.vtm-phone-library-icon') ?? el }))
    })

    this.frameEl.querySelectorAll('[data-action="open-search"]').forEach(el => {
      el.addEventListener('click', () => this.system.openSheet('search'))
    })

    this._wireWidgets()

    this._wireDragReorder()
    this._wirePageDots()
    this._wirePager()
  }

  /** Jiggle mode: icons wobble, tapping no longer opens them, "Done" (or Esc, or the home bar) leaves it. */
  setEditMode (on, { silent = false } = {}) {
    if (this.editMode === on) return
    this.editMode = on
    this.frameEl.querySelector('.vtm-phone-pager')?.classList.toggle('is-editing', on)
    this.system.sync()
    if (!silent && on) uiSound('tap')
  }

  _goToPage (page, { animate = true } = {}) {
    const max = this._pageCount - 1
    this.currentPage = Math.min(Math.max(page, 0), max)
    const track = this.frameEl.querySelector('.vtm-phone-pages')
    if (track) {
      track.classList.toggle('no-anim', !animate || reducedMotion())
      track.style.transform = ''
      track.style.setProperty('--vtm-page', String(this.currentPage))
    }
    this.frameEl.querySelectorAll('.vtm-phone-page-dot').forEach(dot => {
      dot.classList.toggle('is-active', Number(dot.dataset.page) === this.currentPage)
    })
  }

  /**
   * Grid icons use pointer-events (not native HTML5 drag-and-drop) — the
   * same technique the toggle button uses — since Foundry's own extensive
   * use of native drag-and-drop (actors, items, macros) interferes with it.
   *
   * A quick tap opens the app (zooming from its icon). Holding still for
   * LONG_PRESS_MS enters jiggle mode; moving past the threshold picks the
   * icon up (and enters jiggle mode too) and drops it into whichever slot
   * (filled or empty) is under the cursor on release. Holding a dragged
   * icon at the left/right edge flips to the neighbouring page.
   */
  _wireDragReorder () {
    const pagerEl = this.frameEl.querySelector('.vtm-phone-pager')
    if (!pagerEl) return

    pagerEl.querySelectorAll('.vtm-phone-app').forEach(el => {
      el.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const pointerId = event.pointerId
        const draggedId = el.dataset.appId
        const startX = event.clientX
        const startY = event.clientY
        const startPage = this.currentPage
        let moved = false
        let longPressed = false
        let edgeTimer = null

        el.setPointerCapture(pointerId)

        const pressTimer = setTimeout(() => {
          longPressed = true
          this.setEditMode(true)
        }, LONG_PRESS_MS)

        const clearDropTargets = () => pagerEl.querySelectorAll('.drop-target')
          .forEach(slotEl => slotEl.classList.remove('drop-target'))

        const pageWidth = pagerEl.clientWidth

        const onMove = (moveEvent) => {
          const dx = moveEvent.clientX - startX
          const dy = moveEvent.clientY - startY
          if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
            moved = true
            clearTimeout(pressTimer)
            this.setEditMode(true, { silent: true })
            el.classList.add('is-dragging')
            // The dragged icon now renders right under the cursor, so it
            // would otherwise be its own hit-test result below — take it
            // out of hit-testing so elementFromPoint finds what's under it.
            el.style.pointerEvents = 'none'
          }
          if (!moved) return

          // The track has slid by however many pages we've flipped since
          // picking the icon up; cancel that out so it stays under the cursor.
          const pageShift = (this.currentPage - startPage) * pageWidth
          el.style.transform = `translate(${dx + pageShift}px, ${dy}px)`
          clearDropTargets()
          const under = el.ownerDocument.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest('[data-slot]')
          if (under) under.classList.add('drop-target')

          const rect = pagerEl.getBoundingClientRect()
          const atLeft = moveEvent.clientX < rect.left + 18
          const atRight = moveEvent.clientX > rect.right - 18
          if ((atLeft || atRight) && !edgeTimer) {
            edgeTimer = setTimeout(() => {
              edgeTimer = null
              const next = this.currentPage + (atRight ? 1 : -1)
              if (next >= 0 && next < (this._gridPageCount ?? 1)) this._goToPage(next)
            }, 550)
          } else if (!atLeft && !atRight && edgeTimer) {
            clearTimeout(edgeTimer)
            edgeTimer = null
          }
        }

        // el.ownerDocument.defaultView instead of the bare `window` global —
        // when this phone is rendered inside a genuine pop-up window (see
        // popOut()), `el` lives in that window's own document, and events
        // dispatched there never reach a listener on the main window.
        const ownerWindow = el.ownerDocument.defaultView ?? window

        const onUp = async (upEvent) => {
          clearTimeout(pressTimer)
          clearTimeout(edgeTimer)
          ownerWindow.removeEventListener('pointermove', onMove)
          ownerWindow.removeEventListener('pointerup', onUp)
          ownerWindow.removeEventListener('pointercancel', onUp)
          try { el.releasePointerCapture(pointerId) } catch (err) { /* already released */ }
          el.classList.remove('is-dragging')
          el.style.transform = ''
          clearDropTargets()

          if (!moved) {
            el.style.pointerEvents = ''
            if (!longPressed && !this.editMode) this.openApp(draggedId, null, { originEl: el.querySelector('.vtm-phone-app-icon') ?? el })
            return
          }

          const targetSlotEl = upEvent.type === 'pointerup'
            ? el.ownerDocument.elementFromPoint(upEvent.clientX, upEvent.clientY)?.closest('[data-slot]')
            : null
          el.style.pointerEvents = ''
          if (!targetSlotEl) {
            if (this.currentPage !== startPage) await this._renderHome()
            return
          }

          const page = Number(targetSlotEl.dataset.page ?? this.currentPage)
          const targetSlot = (page * APPS_PER_PAGE) + Number(targetSlotEl.dataset.slot)
          await this.phone.setIconSlot(draggedId, targetSlot, this.customizationIdentity)
          await this._renderHome()
        }

        ownerWindow.addEventListener('pointermove', onMove)
        ownerWindow.addEventListener('pointerup', onUp)
        ownerWindow.addEventListener('pointercancel', onUp)
      })
    })
  }

  /** Widgets: tap to open their app; in jiggle mode drag to move, (-) to remove, the corner button to resize. */
  _wireWidgets () {
    const identity = this.customizationIdentity
    this.frameEl.querySelector('[data-action="add-widget"]')?.addEventListener('click', () => this.system.openSheet('widgets'))
    this.frameEl.querySelectorAll('.vtm-widget').forEach(el => {
      const id = el.dataset.widgetId
      const kind = WIDGET_KINDS[el.dataset.kind]
      el.querySelector('[data-action="remove-widget"]')?.addEventListener('click', (event) => {
        event.stopPropagation()
        uiSound('tap')
        this.phone.removeWidget(identity, id)
      })
      el.querySelector('[data-action="resize-widget"]')?.addEventListener('click', async (event) => {
        event.stopPropagation()
        const size = el.dataset.size === 'wide' ? 'small' : 'wide'
        if (!await this.phone.placeWidget(identity, id, { size })) { this.phone.haptic(el, 'error'); uiSound('error') }
      })
      el.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || event.target.closest('button')) return
        event.preventDefault()
        event.stopPropagation()
        const startX = event.clientX
        const startY = event.clientY
        const win = el.ownerDocument.defaultView ?? window
        let moved = false
        let longPressed = false
        const pressTimer = setTimeout(() => { longPressed = true; this.setEditMode(true) }, LONG_PRESS_MS)
        const rect = el.getBoundingClientRect()
        const span = el.dataset.size === 'wide' ? 4 : 2
        const pageEl = el.closest('.vtm-phone-home')
        const gap = parseFloat(getComputedStyle(pageEl).columnGap) || 8
        const rowGap = parseFloat(getComputedStyle(pageEl).rowGap) || 8
        const colStep = (rect.width + gap) / span
        const rowStep = (rect.height + rowGap) / 2
        const onMove = (e) => {
          const dx = e.clientX - startX
          const dy = e.clientY - startY
          if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
            clearTimeout(pressTimer)
            if (!this.editMode && !longPressed) { onUp(e, true); return }
            moved = true
            el.classList.add('is-dragging')
          }
          if (moved) el.style.transform = `translate(${dx}px, ${dy}px)`
        }
        const onUp = async (e, cancelled = false) => {
          clearTimeout(pressTimer)
          win.removeEventListener('pointermove', onMove)
          win.removeEventListener('pointerup', onUp)
          win.removeEventListener('pointercancel', onUp)
          el.classList.remove('is-dragging')
          el.style.transform = ''
          if (cancelled) return
          if (!moved) {
            if (!longPressed && !this.editMode) {
              const appId = kind?.opens(this.phone)
              if (appId && this.phone.apps.has(appId)) this.openApp(appId, null, { originEl: el })
            }
            return
          }
          const dCol = Math.round((e.clientX - startX) / colStep)
          const dRow = Math.round((e.clientY - startY) / rowStep)
          const anchor = Number(el.dataset.anchor)
          const col = Math.max(0, Math.min(3, (anchor % 4) + dCol))
          const row = Math.max(0, Math.min(3, Math.floor(anchor / 4) + dRow))
          if (!await this.phone.placeWidget(identity, id, { slot: row * 4 + col })) { this.phone.haptic(el, 'error'); uiSound('error') }
        }
        win.addEventListener('pointermove', onMove)
        win.addEventListener('pointerup', onUp)
        win.addEventListener('pointercancel', onUp)
      })
    })
  }

  /** Re-draws widget contents (clock hands, counts) without re-rendering the home screen. */
  refreshWidgets () {
    if (this.mode !== 'home') return
    const widgets = this.phone.getWidgets(this.customizationIdentity)
    this.frameEl.querySelectorAll('.vtm-widget').forEach(el => {
      const w = widgets.find(x => x.id === el.dataset.widgetId)
      if (!w) return
      let html
      try { html = widgetHTML(this.phone, this, w) } catch (err) { console.warn(`${MODULE_ID} | widget failed`, err); return }
      if (el._vtmHTML === html) return
      el._vtmHTML = html
      el.querySelectorAll(':scope > :not(.vtm-widget-remove):not(.vtm-widget-resize)').forEach(node => node.remove())
      el.insertAdjacentHTML('afterbegin', html)
    })
  }

  _wirePageDots () {
    this.frameEl.querySelectorAll('[data-action="goto-page"]').forEach(dot => {
      dot.addEventListener('click', () => this._goToPage(Number(dot.dataset.page)))
    })
  }

  /**
   * The page track follows your pointer and settles on the nearest page
   * when you let go, instead of jumping after the fact. A downward pull on
   * empty space opens Search; a tap on empty space leaves jiggle mode.
   */
  _wirePager () {
    const pagerEl = this.frameEl.querySelector('.vtm-phone-pager')
    const track = pagerEl?.querySelector('.vtm-phone-pages')
    if (!pagerEl || !track) return
    const win = this.frameEl.ownerDocument.defaultView ?? window

    pagerEl.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      if (event.target.closest('.vtm-phone-app, .vtm-widget, .vtm-phone-library-search, input')) return
      const inLibraryList = event.target.closest('.vtm-phone-library-list')
      const startX = event.clientX
      const startY = event.clientY
      const width = pagerEl.clientWidth || 1
      let axis = null
      let dx = 0
      let dy = 0

      const onMove = (moveEvent) => {
        dx = moveEvent.clientX - startX
        dy = moveEvent.clientY - startY
        if (!axis && Math.hypot(dx, dy) > 8) axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
        if (axis !== 'x') return
        // Rubber-band at either end.
        const atStart = this.currentPage === 0 && dx > 0
        const atEnd = this.currentPage === this._pageCount - 1 && dx < 0
        const offset = atStart || atEnd ? dx / 3 : dx
        track.classList.add('no-anim')
        track.style.transform = `translateX(calc(${-this.currentPage * 100}% + ${offset}px))`
      }
      const onUp = () => {
        win.removeEventListener('pointermove', onMove)
        win.removeEventListener('pointerup', onUp)
        win.removeEventListener('pointercancel', onUp)
        if (axis === 'x') {
          this._swallowNextClick(pagerEl)
          let next = this.currentPage
          if (dx < -Math.min(SWIPE_THRESHOLD, width * 0.18)) next += 1
          else if (dx > Math.min(SWIPE_THRESHOLD, width * 0.18)) next -= 1
          this._goToPage(next)
          return
        }
        if (axis === 'y' && dy > 50 && !inLibraryList && !this.editMode) {
          this.system.openSheet('search')
          return
        }
        if (!axis && this.editMode) this.setEditMode(false)
      }
      win.addEventListener('pointermove', onMove)
      win.addEventListener('pointerup', onUp)
      win.addEventListener('pointercancel', onUp)
    })

    // Trackpads and mouse wheels: a sideways scroll flips pages.
    let wheelLock = 0
    pagerEl.addEventListener('wheel', (event) => {
      if (Math.abs(event.deltaX) < 30 || Math.abs(event.deltaX) < Math.abs(event.deltaY)) return
      const now = Date.now()
      if (now - wheelLock < 450) return
      wheelLock = now
      this._goToPage(this.currentPage + (event.deltaX > 0 ? 1 : -1))
    }, { passive: true })
  }

  _wireChrome () {
    this.frameEl.querySelector('[data-action="phone-close"]')
      ?.addEventListener('click', () => this.close())
    this.frameEl.querySelector('[data-action="phone-back"]')
      ?.addEventListener('click', () => this.goHome({ from: 'back' }))
    this.frameEl.querySelector('[data-action="phone-popout"]')
      ?.addEventListener('click', () => this.phone.popOut())
    this._wireMinimize()

    // Phone 0.33: frames move by their top strip, rim or Alt-drag (move.js), not only this bar.
  }

  /** Lets a secondary floating frame (pop-out or "View Player Phone") be repositioned by dragging its status bar. */
  _wireFrameDrag (handle) {
    handle.classList.add('vtm-phone-drag-handle')
    handle.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button, .vtm-sys-hotspot')) return
      const pointerId = event.pointerId
      handle.setPointerCapture(pointerId)
      const startX = event.clientX
      const startY = event.clientY
      const rect = this.frameEl.getBoundingClientRect()
      const originLeft = rect.left
      const originTop = rect.top
      this.frameEl.style.transform = 'none'
      this.frameEl.style.left = `${originLeft}px`
      this.frameEl.style.top = `${originTop}px`

      const onMove = (moveEvent) => {
        this.frameEl.style.left = `${originLeft + (moveEvent.clientX - startX)}px`
        this.frameEl.style.top = `${originTop + (moveEvent.clientY - startY)}px`
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        handle.releasePointerCapture(pointerId)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })
  }

  // --------------------------------------------------------------- clock

  _clockText () {
    return this.phone.clockProvider ? this.phone.clockProvider() : realTimeNoAmPm()
  }

  _dateText () {
    return this.phone.dateProvider ? this.phone.dateProvider() : game.world.title
  }

  /** Writes the time/date only where the text actually changed — the shared ticker calls this every few seconds. */
  updateClockNow () {
    let timeText, dateText
    try {
      timeText = this._clockText()
      dateText = this._dateText()
    } catch (err) {
      // A broken clock/date provider from some app must never break the rest of the phone.
      console.error(`${MODULE_ID} | A clock/date provider threw — falling back to real time`, err)
      timeText = realTimeNoAmPm()
      dateText = game.world.title
    }

    const set = (selector, text) => {
      this.frameEl.querySelectorAll(selector).forEach(el => { if (el.textContent !== text) el.textContent = text })
    }
    set('.vtm-phone-time', timeText)
    set('.vtm-phone-hero-time', timeText)
    set('.vtm-phone-hero-date', dateText)
    set('.vtm-lock-time', timeText)
    set('.vtm-lock-date', dateText)
    set('.vtm-nc-time', timeText)
    set('.vtm-nc-date', dateText)
    if (this.mode === 'home' && this._lastDateText !== dateText) {
      this._lastDateText = dateText
      this._decorateIcons()
    }
    if (this.mode === 'home' && this._lastWidgetTime !== timeText) {
      this._lastWidgetTime = timeText
      this.refreshWidgets()
    }
  }

  /** Kept for compatibility: clocks are driven by ChroniclePhone's single shared ticker now. */
  _startClock () { this.updateClockNow() }
  _stopClock () {}
}

class ChroniclePhone {
  constructor () {
    this.apps = new Map()
    this.isOpen = false
    this.toggleEl = null
    this.frameEl = null
    this.mainView = null
    this.clockProvider = null
    this.dateProvider = null
    this.weatherProvider = null
    this.weatherAppId = null
    this._position = null
    // Keyed by 'popout' (your own second view) or `player-${userId}`
    // (a GM's "View Player Phone" window). Each entry is { frameEl, view }.
    this._secondaryFrames = new Map()
    // userId -> Set of notification ids already seen on this client, so the
    // updateUser hook can tell a brand-new notification from a re-save.
    this._knownNotificationIds = new Map()
  }

  /**
   * @param {string} [appData.color] - a CSS color for this app's home-screen
   *   icon (e.g. '#3a7bd5'). Omit to use the shared accent color/gradient.
   * @param {boolean} [appData.dock] - true to pin this app in the bottom
   *   dock instead of the main icon grid.
   * @param {boolean} [appData.adminAccess] - true to also list this app
   *   under "Chronicle Settings" in the GM Panel (the GM's own main phone,
   *   which otherwise has no icon grid) — for apps with GM-only controls,
   *   e.g. Calendar's date or Weather's temperature.
   * @param {(user: User, pinnedActor: Actor|null) => number} [appData.badge] -
   *   returns an unread-style count to show on this app's icon; 0/falsy
   *   shows no badge. `user` is the viewing user; `pinnedActor` is set only
   *   inside a GM's NPC Phone, where it's the NPC being acted as — apps
   *   whose identity is actor-based (like Messages) should prefer it over
   *   user.character when present. Recomputed on every home screen render — call
   *   phone.refreshHomeScreens() after something changes it so it updates
   *   immediately instead of waiting for the next natural re-render.
   */
  registerApp (appData = {}) {
    const { id, render } = appData
    if (!id || typeof render !== 'function') {
      console.error(`${MODULE_ID} | registerApp() requires at least { id, render }`, appData)
      return
    }
    this.apps.set(id, {
      label: id,
      icon: 'fa-solid fa-mobile-screen',
      order: 100,
      color: null,
      badge: null,
      adminAccess: false,
      ...appData,
      dock: appData.dock ?? DEFAULT_DOCK.includes(id)
    })
    // A late registration (an app module that loaded after the phone was
    // opened) needs a full render; refreshHome() notices the new app set.
    for (const view of this._allViews()) {
      if (view.mode === 'panel' && this.isOpen && view === this.mainView) view.renderGmPanel()
      else view.refreshHome()
    }
  }

  /**
   * Updates the badges on every view currently showing a home screen —
   * main, pop-out, and any "View Player Phone"/NPC frames. Patches the
   * counts in place (Phone 0.25+) rather than re-rendering the whole
   * screen, so a message arriving mid-drag or mid-swipe no longer resets it.
   */
  refreshHomeScreens () {
    for (const view of this._allViews()) view.refreshHome()
  }

  /** The main view plus every secondary one. */
  * _allViews () {
    if (this.mainView) yield this.mainView
    yield * this._secondaryViews()
  }

  /** Every secondary PhoneView currently open — in-window frames plus the real pop-up window, if any (the latter is tracked separately since it doesn't share the frames' hide/show reuse semantics). */
  * _secondaryViews () {
    for (const { view } of this._secondaryFrames.values()) yield view
    if (this._popupView) yield this._popupView
  }

  /** The viewing player's saved app-id -> absolute grid-slot-index map. */
  getIconSlots (user = game.user) {
    return user.getFlag(MODULE_ID, 'iconSlots') ?? {}
  }

  /**
   * Move an app to an exact grid slot (page * APPS_PER_PAGE + position in
   * page). If another app already occupies that slot, the two swap;
   * otherwise the app just moves there, leaving a real gap behind if
   * nothing fills it — a genuine position, not just relative ordering.
   */
  async setIconSlot (appId, slotIndex, user = game.user) {
    const slots = { ...this.getIconSlots(user) }
    const occupantId = Object.keys(slots).find(id => id !== appId && slots[id] === slotIndex)
    const previousSlot = slots[appId]
    const changes = { [`flags.${MODULE_ID}.iconSlots.${appId}`]: slotIndex }
    // Foundry merges flag objects, so a removed key needs its own "-=" delete.
    if (occupantId && previousSlot !== undefined) changes[`flags.${MODULE_ID}.iconSlots.${occupantId}`] = previousSlot
    else if (occupantId) changes[`flags.${MODULE_ID}.iconSlots.-=${occupantId}`] = null
    await user.update(changes)
  }

  /** Clears all saved icon positions, packing every app back from the top-left. */
  async resetIconLayout (user = game.user) {
    await user.unsetFlag(MODULE_ID, 'iconSlots')
  }

  /**
   * Grid (non-dock) apps laid out into pages of APPS_PER_PAGE slots each,
   * respecting the player's saved positions. Apps without a saved slot yet
   * (newly installed, or first run) are auto-assigned the next free slot,
   * in their registration `order`, without disturbing anyone else's spot.
   *
   * Slots covered by a widget (0.27: any page, see scripts/widgets.js;
   * by default the weather widget on page 0's top-left 2x2 block) are
   * never assigned to an app and never a valid drop target. Each page is
   * returned as { slots: [{slot, app}], showWidget } rather than a flat
   * array, since reserved slots are skipped entirely (not even rendered
   * as empty placeholders) and the real slot index has to travel with
   * each entry once the array is no longer densely 0..19.
   */
  /** Phone 0.30.1: a burner is a cheap phone, so it only gets the basics. */
  appAllowedFor (app, identity) {
    if (!identity?.isBurner) return true
    return BURNER_APPS.has(typeof app === 'string' ? app : app?.id)
  }

  /** The (at most four) apps shown in the dock; everything else goes on the home pages. */
  dockApps (identity = null) {
    return [...this.apps.values()]
      .filter(app => app.dock && this.appAllowedFor(app, identity))
      .sort((a, b) => dockRank(a) - dockRank(b))
      .slice(0, 4)
  }

  getLayout (user = game.user) {
    const docked = new Set(this.dockApps(user).map(app => app.id))
    const allApps = [...this.apps.values()]
      .filter(app => !docked.has(app.id) && this.appAllowedFor(app, user))
      .sort((a, b) => a.order - b.order)

    // Phone 0.27: widgets (see scripts/widgets.js) cover icon slots on any page.
    const widgets = getWidgets(this, user)
    const reserved = new Set()
    for (const w of widgets) for (const cell of widgetCells(w)) reserved.add(w.page * APPS_PER_PAGE + cell)

    const saved = this.getIconSlots(user)
    const finalSlots = {}
    const usedSlots = new Set(reserved)
    for (const app of allApps) {
      if (typeof saved[app.id] === 'number' && !usedSlots.has(saved[app.id])) {
        finalSlots[app.id] = saved[app.id]
        usedSlots.add(saved[app.id])
      }
    }
    let nextSlot = 0
    for (const app of allApps) {
      if (app.id in finalSlots) continue
      while (usedSlots.has(nextSlot)) nextSlot++
      finalSlots[app.id] = nextSlot
      usedSlots.add(nextSlot)
    }

    const bySlot = new Map()
    for (const app of allApps) bySlot.set(finalSlots[app.id], app)

    const highestSlot = Math.max(APPS_PER_PAGE - 1, ...Object.values(finalSlots), ...[...reserved])
    const pageCount = Math.floor(highestSlot / APPS_PER_PAGE) + 1

    const pages = []
    for (let page = 0; page < pageCount; page++) {
      const slots = []
      for (let i = 0; i < APPS_PER_PAGE; i++) {
        const globalSlot = (page * APPS_PER_PAGE) + i
        if (reserved.has(globalSlot)) continue
        slots.push({ slot: i, app: bySlot.get(globalSlot) ?? null })
      }
      const pageWidgetList = widgets.filter(w => w.page === page)
      pages.push({ slots, widgets: pageWidgetList, showWidget: pageWidgetList.some(w => w.kind === 'weather') })
    }
    return pages
  }

  // ------------------------------------------------------------ widgets

  getWidgets (identity = game.user) { return getWidgets(this, identity) }

  /** 0.35.0: a home screen (and lock screen) widget from another module. See scripts/widgets.js. */
  registerWidget (kind, spec) {
    const ok = registerWidget(kind, spec)
    if (ok) this.refreshHomeScreens?.()
    return ok
  }

  /** The widgets that can be added right now, for the (+) gallery. */
  widgetKinds () {
    return Object.entries(WIDGET_KINDS)
      .filter(([, k]) => k.available(this))
      .map(([id, k]) => ({ id, icon: k.icon, label: L(`widgets.kind.${id}`, k.label) }))
  }

  async setWidgets (identity, widgets) {
    await identity.setFlag(MODULE_ID, 'widgets', widgets)
    for (const view of this._allViews()) if (view.customizationIdentity === identity && view.mode === 'home') view._renderHome()
  }

  /** Adds a widget at the first free spot from `page`. Apps under it move along. */
  async addWidget (identity, kind, size = 'small', page = 0) {
    if (!WIDGET_KINDS[kind]?.available(this)) return
    const widgets = getWidgets(this, identity)
    const pageCount = this.getLayout(identity).length
    const spot = findFreeAnchor(widgets, size, page, pageCount)
    await this.setWidgets(identity, [...widgets, { id: foundry.utils.randomID(), kind, size, ...spot }])
  }

  async removeWidget (identity, id) {
    await this.setWidgets(identity, getWidgets(this, identity).filter(w => w.id !== id))
  }

  /** Moves (and/or resizes) a widget; refuses spots another widget already covers. */
  async placeWidget (identity, id, { page, slot, size } = {}) {
    const widgets = getWidgets(this, identity)
    const w = widgets.find(x => x.id === id)
    if (!w) return false
    const next = { ...w, page: page ?? w.page, size: size ?? w.size }
    next.slot = snapAnchor(next.size, slot ?? w.slot)
    if (!validAnchor(next.size, next.slot) || overlaps(widgets, next)) {
      // Resizing in place: try the row's first column before giving up.
      const alt = { ...next, slot: snapAnchor(next.size, Math.floor(next.slot / 4) * 4) }
      if (!overlaps(widgets, alt)) Object.assign(next, alt)
      else return false
    }
    await this.setWidgets(identity, widgets.map(x => x.id === id ? next : x))
    return true
  }

  /** A player's personal icon/color override for one app, if they've set one. */
  getIconOverride (appId, user = game.user) {
    const overrides = user.getFlag(MODULE_ID, 'iconOverrides') ?? {}
    return overrides[appId] ?? null
  }

  async setIconOverride (appId, partial, user = game.user) {
    const overrides = user.getFlag(MODULE_ID, 'iconOverrides') ?? {}
    await user.setFlag(MODULE_ID, 'iconOverrides', {
      ...overrides,
      [appId]: { ...overrides[appId], ...partial }
    })
  }

  /** Puts every app icon back to how the app draws it (designed icons included). */
  async resetAllIconOverrides (user = game.user) {
    // unsetFlag, not setFlag({}): Foundry merges objects, so {} would keep every old colour.
    await user.unsetFlag(MODULE_ID, 'iconOverrides')
    for (const view of this._allViews()) view.refreshHome?.()
  }

  async resetIconOverride (appId, user = game.user) {
    await user.update({ [`flags.${MODULE_ID}.iconOverrides.-=${appId}`]: null })
  }

  /** Applies a player's icon/color override on top of an app's registered defaults. */
  withIconOverride (app, user = game.user) {
    const override = this.getIconOverride(app.id, user)
    if (!override) return app
    return { ...app, icon: override.icon || app.icon, color: override.color || app.color }
  }

  /**
   * Resolves an app's label/icon/color to real display values — each of
   * the three can be either a static value (label goes through
   * i18n.localize) or a function of (user, pinnedActor) for an app that
   * looks different depending on who's looking, e.g. Messages renaming
   * itself for a Coterie member's own phone. Shared by the home screen,
   * the app-shell title, and the Customize app so all three agree.
   */
  resolveAppDisplay (app, user, pinnedActor) {
    try {
      const label = typeof app.label === 'function' ? (app.label(user, pinnedActor) ?? '') : game.i18n.localize(app.label)
      const icon = typeof app.icon === 'function' ? (app.icon(user, pinnedActor) ?? 'fa-solid fa-mobile-screen') : app.icon
      const color = typeof app.color === 'function' ? app.color(user, pinnedActor) : app.color
      return { label, icon, color }
    } catch (err) {
      console.error(`${MODULE_ID} | "${app.id}" app's dynamic label/icon/color threw`, err)
      return { label: app.id, icon: 'fa-solid fa-mobile-screen', color: null }
    }
  }

  /**
   * Let a sibling module (e.g. a calendar app) supply what the status bar
   * and home-screen clock show, instead of the real-world clock. `fn` takes
   * no arguments and returns a short string, e.g. "11:42 PM".
   */
  registerClockProvider (fn) {
    this.clockProvider = fn
    this.refreshClock()
  }

  /**
   * Let a sibling module supply the short subtitle shown under the
   * home-screen clock (e.g. an in-character date). Defaults to the world's
   * title if nothing registers one. `fn` takes no arguments and returns a
   * short string, e.g. "Tue, Sept 15".
   */
  registerDateProvider (fn) {
    this.dateProvider = fn
    this.refreshClock()
  }

  /**
   * Let a sibling module (e.g. a weather app) supply what the lock screen's
   * weather widget shows. `fn` takes no arguments and returns
   * { icon, temp, condition, high, low } (all strings/numbers already
   * formatted for display), or null/undefined to show nothing.
   */
  registerWeatherProvider (fn, { appId } = {}) {
    this.weatherProvider = fn
    this.weatherAppId = appId ?? null
  }

  /** Force every currently-visible view's clock/date text to update immediately. */
  refreshClock () {
    this.mainView?.updateClockNow()
    for (const view of this._secondaryViews()) view.updateClockNow()
  }

  // --------------------------------------------------------- notifications

  getNotifications (user = game.user) {
    return user.getFlag(MODULE_ID, 'notifications') ?? []
  }

  /**
   * Add a notification to a player's own phone (defaults to whoever is
   * actually logged in — the normal case for a module reacting to
   * something happening to the current client). It shows on the lock
   * screen and in the Notification Center, drops in as a banner if that
   * player's phone is open (unless Do Not Disturb is on), and badges the
   * phone button if it's closed.
   * @param {object} data
   * @param {string} data.title
   * @param {string} [data.body]
   * @param {string} [data.icon] - a Font Awesome class
   * @param {string} [data.appId] - the registered app this belongs to; tapping
   *   the notification opens it. If omitted, an app whose icon matches `icon`
   *   is used, if there is one.
   * @param {object} [data.params] - passed to that app as context.params,
   *   e.g. { actorId } to open Messages straight into one conversation.
   */
  async pushNotification ({ title, body = '', icon = 'fa-solid fa-bell', appId = null, params = null } = {}, user = game.user) {
    if (!title) return
    const resolvedAppId = appId ?? this._appIdForIcon(icon)
    const entry = { id: foundry.utils.randomID(), title, body, icon, timestamp: Date.now() }
    if (resolvedAppId) entry.appId = resolvedAppId
    if (params && typeof params === 'object') entry.params = params
    const notifications = [entry, ...this.getNotifications(user)].slice(0, MAX_NOTIFICATIONS)
    await user.setFlag(MODULE_ID, 'notifications', notifications)
  }

  _appIdForIcon (icon) {
    if (!icon) return null
    for (const app of this.apps.values()) {
      if (typeof app.icon === 'string' && app.icon === icon) return app.id
    }
    return null
  }

  async removeNotification (id, user = game.user) {
    return this.removeNotifications([id], user)
  }

  async removeNotifications (ids, user = game.user) {
    const drop = new Set(ids)
    const current = this.getNotifications(user)
    const remaining = current.filter(n => !drop.has(n.id))
    if (remaining.length === current.length) return
    if (!remaining.length) await user.unsetFlag(MODULE_ID, 'notifications')
    else await user.setFlag(MODULE_ID, 'notifications', remaining)
  }

  async clearNotifications (user = game.user) {
    await user.unsetFlag(MODULE_ID, 'notifications')
  }

  /** How many of your notifications arrived since you last looked at the lock screen or Notification Center. */
  unseenNotificationCount () {
    const seenAt = game.settings.get(MODULE_ID, 'notificationsSeenAt') ?? 0
    return this.getNotifications(game.user).filter(n => n.timestamp > seenAt).length
  }

  markNotificationsSeen (user = game.user) {
    if (user.id !== game.user.id) return
    game.settings.set(MODULE_ID, 'notificationsSeenAt', Date.now())
      .then(() => this._updateToggleBadge())
      .catch(() => {})
  }

  /**
   * Runs on every client when a user's notifications flag changes (the
   * updateUser hook). Keeps open lock screens and Notification Centers in
   * sync, and announces brand-new notifications for your own account as
   * banners (or a peek by the phone button when it's closed).
   */
  _onNotificationsChanged (user) {
    const list = this.getNotifications(user)
    const known = this._knownNotificationIds.get(user.id)
    // The flag scope also holds layout, customization, etc.; skip changes
    // that didn't touch the notification list at all.
    if (known && known.size === list.length && list.every(n => known.has(n.id))) return
    const fresh = known ? list.filter(n => !known.has(n.id)) : []
    this._knownNotificationIds.set(user.id, new Set(list.map(n => n.id)))

    for (const view of this._allViews()) {
      if (view.viewingUser.id !== user.id || view.npcActorId) continue
      if (view.mode === 'lock') view.renderLockNotifications()
      view.system.refreshNotifications()
    }

    if (user.id !== game.user.id) return
    this._updateToggleBadge()
    if (fresh.length) this._announce(fresh.sort((a, b) => a.timestamp - b.timestamp))
  }

  _announce (fresh) {
    if (getDeviceState().dnd) return
    // Phone 0.27: the phone visibly goes off (button shake, token "bzzt").
    this.buzz(fresh.some(n => n.appId === 'vtm-chronicle-phone-calls') ? 'call' : 'notify')
    const visible = [...this._allViews()].filter(view => view.isOwnView && view.system.frameVisible)
    for (const n of fresh) {
      if (!visible.length) { this._peekToggle(n); continue }
      for (const view of visible) {
        if (view.mode === 'lock') continue // it's already landing on the lock screen's stack
        if (view.mode === 'app' && n.appId && view.activeAppId === n.appId &&
          (!n.params || JSON.stringify(n.params) === JSON.stringify(view.activeAppParams ?? null))) continue
        view.system.showBanner(n)
      }
    }
  }

  _updateToggleBadge () {
    const badge = this.toggleEl?.querySelector('.vtm-phone-toggle-badge')
    if (!badge) return
    const count = this.isOpen ? 0 : this.unseenNotificationCount()
    badge.textContent = count > 9 ? '9+' : String(count)
    badge.classList.toggle('hidden', !count)
  }

  /** Phone closed: a small banner slides out beside the phone button for a few seconds. Click it to open straight to that notification. */
  _peekToggle (n) {
    if (!this.toggleEl || this.toggleEl.style.display === 'none') return
    this._peekEl?.remove()
    clearTimeout(this._peekTimer)
    const app = n.appId ? this.apps.get(n.appId) : null
    const shown = app ? this.resolveAppDisplay(this.withIconOverride(app, game.user), game.user, null) : null
    const peek = document.createElement('button')
    peek.type = 'button'
    peek.className = 'vtm-phone-peek'
    peek.innerHTML = `
      <span class="vtm-phone-peek-icon"${shown?.color ? ` style="--vtm-app-color:${esc(shown.color)};"` : ''}><i class="${esc(n.icon)}"></i></span>
      <span class="vtm-phone-peek-body"><b>${esc(n.title)}</b>${n.body ? `<span>${esc(n.body)}</span>` : ''}</span>`
    // Inherit the owner's accent from the toggle.
    for (const prop of ['--vtm-phone-accent', '--vtm-phone-accent-rgb', '--vtm-phone-accent-dark']) {
      const value = this.toggleEl.style.getPropertyValue(prop)
      if (value) peek.style.setProperty(prop, value)
    }
    document.body.appendChild(peek)
    const t = this.toggleEl.getBoundingClientRect()
    const width = Math.min(260, window.innerWidth - 16)
    const left = t.left + width + 12 < window.innerWidth ? t.right + 10 : Math.max(8, t.left - width - 10)
    Object.assign(peek.style, { left: `${left}px`, top: `${Math.max(8, t.top + t.height / 2 - 28)}px`, width: `${width}px` })
    const dismiss = () => {
      peek.classList.add('is-leaving')
      setTimeout(() => peek.remove(), 220)
      if (this._peekEl === peek) this._peekEl = null
    }
    peek.addEventListener('click', () => { dismiss(); this.openToNotification(n) })
    this._peekEl = peek
    this._peekTimer = setTimeout(dismiss, 4500)
  }

  /** Opens your phone and acts on a notification (through the PIN if you have one). */
  async openToNotification (n) {
    if (!this.isOpen) await this.open()
    await this.mainView.activateNotification(n)
  }

  // ---------------------------------------------------------- device state

  getDeviceState () {
    return getDeviceState()
  }

  /** Do Not Disturb / Silent / Airplane / brightness / volume / auto-lock — per device, set from Control Center. */
  async setDeviceState (partial = {}) {
    const next = { ...getDeviceState(), ...partial }
    if ('airplane' in partial) next.wifi = !partial.airplane
    await game.settings.set(MODULE_ID, 'deviceState', next)
    for (const view of this._allViews()) {
      view.system.sync()
      if (view.mode === 'lock' && ('dnd' in partial)) view.frameEl.querySelector('.vtm-lock-focus')?.classList.toggle('hidden', !next.dnd)
    }
    Hooks.callAll(`${MODULE_ID}.deviceState`, next)
    return next
  }

  // -------------------------------------------------------- battery & signal

  getBattery (identity = game.user) {
    return getBattery(identity)
  }

  /** Set a phone's battery — `identity` is the User (or an NPC Phone's Actor). The GM Panel uses this. */
  async setBattery (identity, { level, charging } = {}) {
    const current = getBattery(identity)
    const next = {
      level: level === undefined ? current.level : Math.max(0, Math.min(100, Math.round(Number(level)))),
      charging: charging === undefined ? current.charging : !!charging
    }
    await identity.setFlag(MODULE_ID, 'battery', next)
    return next
  }

  /** Force a phone's signal bars (0-4), or null to go back to automatic. */
  async setSignal (identity, bars) {
    if (bars === null || bars === undefined || bars === '') await identity.unsetFlag(MODULE_ID, 'signal')
    else await identity.setFlag(MODULE_ID, 'signal', Math.max(0, Math.min(4, Number(bars))))
  }

  /**
   * Let a module decide signal strength (0-4 bars) for a user — e.g. by
   * their in-character location. A GM override from the GM Panel still wins.
   */
  registerSignalProvider (fn) {
    this.signalProvider = fn
    for (const view of this._allViews()) view.system.sync()
  }

  /**
   * Your own battery runs down while your phone is open (1% every
   * BATTERY_DRAIN_MS) and fills while charging (1% every BATTERY_CHARGE_MS).
   * Only the owner's client writes it; players never drain the GM's.
   */
  _tickBattery () {
    if (game.user.isGM) return
    const battery = getBattery(game.user)
    if (battery.charging) {
      if (battery.level >= 100) return
      this._chargeMs = (this._chargeMs ?? 0) + TICK_MS
      if (this._chargeMs < BATTERY_CHARGE_MS) return
      this._chargeMs = 0
      this.setBattery(game.user, { level: battery.level + 1 })
      return
    }
    const open = [...this._allViews()].some(view => view.isOwnView && view.system.frameVisible && view.mode !== 'dead')
    if (!open || battery.level <= 0) return
    this._drainMs = (this._drainMs ?? 0) + TICK_MS
    if (this._drainMs < BATTERY_DRAIN_MS) return
    this._drainMs = 0
    this.setBattery(game.user, { level: battery.level - 1 })
  }

  /** A user's battery/signal flags changed: refresh their status bars, and switch dead phones off or back on. */
  _onDeviceFlagsChanged (user) {
    for (const view of this._allViews()) {
      if (view.customizationIdentity !== user) continue
      view.system.sync()
      const battery = getBattery(user)
      const dead = (battery.level <= 0 && !battery.charging) || (view.isOwnView && this.isSeized(user))
      if (dead && view.system.frameVisible) view._renderIfDead()
      else if (!dead && view.mode === 'dead') {
        if (view.canLock) view.renderLockScreen()
        else view.goHome()
      }
    }
  }

  /** One shared clock for every open view (instead of a timer per view), skipped while the tab is hidden. */
  _tick () {
    this._tickBattery()
    try { this._tickTime() } catch (err) { console.warn(`${MODULE_ID} | alarm check failed`, err) }
    this._checkService()
    if (document.hidden) return
    for (const view of this._allViews()) {
      if (!view.system.frameVisible) continue
      view.updateClockNow()
      view.system.tick()
    }
  }

  // ---------------------------------------------------------------- shell

  async inject () {
    if (this.toggleEl) return

    this.toggleEl = document.createElement('button')
    this.toggleEl.type = 'button'
    this.toggleEl.id = 'vtm-phone-toggle'
    this.toggleEl.title = game.i18n.localize(`${MODULE_ID}.ToggleTitle`)
    this.toggleEl.innerHTML = '<i class="fa-solid fa-mobile-screen-button"></i><span class="vtm-phone-toggle-badge hidden"></span>'

    this.frameEl = document.createElement('div')
    this.frameEl.id = 'vtm-phone-frame'
    this.frameEl.className = 'hidden'
    document.body.append(this.toggleEl, this.frameEl)

    this.mainView = new PhoneView(this, this.frameEl, {
      onClose: () => {
        this.isOpen = false
        this.frameEl.classList.add('hidden')
        this.toggleEl.classList.remove('is-open')
        this._updateToggleBadge()
      }
    })

    this._knownNotificationIds.set(game.user.id, new Set(this.getNotifications(game.user).map(n => n.id)))
    this._updateToggleBadge()
    this._ticker = setInterval(() => this._tick(), TICK_MS)

    this._makeDraggable(this.toggleEl)
    window.addEventListener('resize', () => {
      if (this._position) this._setTogglePosition(this._position.x, this._position.y)
      // Phone 0.32: sideways frames follow the window (upright ones behave as before).
      this.refreshWideFrames?.()
    })
    // Phone 0.32: the main phone remembers being turned sideways (per computer).
    try { this.mainView.wide = game.settings.get(MODULE_ID, 'orientation') === 'wide' } catch { this.mainView.wide = false }

    this._restorePosition()
    this.applyCustomization()
  }

  _defaultPosition () {
    return { x: 24, y: window.innerHeight - TOGGLE_SIZE - 24 }
  }

  _restorePosition () {
    const saved = game.settings.get(MODULE_ID, 'togglePosition')
    const { x, y } = saved ?? this._defaultPosition()
    this._setTogglePosition(x, y)
  }

  async resetPosition () {
    await game.settings.set(MODULE_ID, 'togglePosition', null)
    // Phone 0.33: the phone's own dropped spots (upright and sideways) go too.
    try { await game.settings.set(MODULE_ID, 'uprightPosition', null); await game.settings.set(MODULE_ID, 'widePosition', null) } catch { /* not registered */ }
    this._restorePosition()
  }

  _clampPosition (x, y) {
    const maxX = window.innerWidth - TOGGLE_SIZE - 8
    const maxY = window.innerHeight - TOGGLE_SIZE - 8
    return { x: Math.min(Math.max(x, 8), Math.max(8, maxX)), y: Math.min(Math.max(y, 8), Math.max(8, maxY)) }
  }

  _setTogglePosition (x, y) {
    const clamped = this._clampPosition(x, y)
    this._position = clamped
    this.toggleEl.style.left = `${clamped.x}px`
    this.toggleEl.style.top = `${clamped.y}px`
    if (this.isOpen) this._positionFrame()
    this._layoutHeldToggles()
  }

  _makeDraggable (el) {
    let startX, startY, originX, originY, moved, pointerId

    el.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      pointerId = event.pointerId
      el.setPointerCapture(pointerId)
      startX = event.clientX
      startY = event.clientY
      originX = this._position?.x ?? 24
      originY = this._position?.y ?? 24
      moved = false

      const onMove = (moveEvent) => {
        const dx = moveEvent.clientX - startX
        const dy = moveEvent.clientY - startY
        if (Math.hypot(dx, dy) > DRAG_THRESHOLD) {
          // Phone 0.33: dragging the button brings a moved upright phone back beside it.
          if (!moved) this._dockToButton?.()
          moved = true
          el.classList.add('dragging')
        }
        if (moved) this._setTogglePosition(originX + dx, originY + dy)
      }

      const onUp = async () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        el.releasePointerCapture(pointerId)
        el.classList.remove('dragging')
        if (moved) {
          await game.settings.set(MODULE_ID, 'togglePosition', this._position)
        } else {
          this.toggle()
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })
  }

  toggle () {
    if (this.isOpen) this.close()
    else this.open()
  }

  async open () {
    if (!this.isOpen) uiSound('open')
    this.isOpen = true
    this.frameEl.classList.remove('hidden')
    this.toggleEl.classList.add('is-open')
    this._peekEl?.remove()
    this._updateToggleBadge()
    this._positionFrame()
    // The GM's own main phone skips the lock screen entirely and goes
    // straight to the GM Panel — there's no personal PIN to gate an admin
    // view behind.
    if (game.user.isGM) await this.mainView.renderGmPanel()
    else await this.mainView.renderLockScreen()
  }

  /**
   * Forces your own phone (main + real pop-up window, if open) straight to
   * a given app, opening it if closed and bypassing the lock screen if
   * locked — the deliberate exception real phones make for incoming calls,
   * which interrupt the lock screen instead of waiting behind it. Not for
   * general use; only vtm-chronicle-phone-calls should call this.
   */
  async forceShowApp (appId, params = null) {
    if (!this.isOpen) {
      this.isOpen = true
      this.frameEl.classList.remove('hidden')
      this.toggleEl.classList.add('is-open')
      this._updateToggleBadge()
      this._positionFrame()
    }
    if (this.mainView) {
      this.mainView.isLocked = false
      await this.mainView.openApp(appId, params)
    }
    if (this._popupView) {
      await this._popupView.openApp(appId, params)
    }
  }

  close () {
    if (this.isOpen) uiSound('close')
    this.mainView.close()
  }

  _positionFrame () {
    // Phone 0.32: sideways, the main phone has its own size and place.
    if (this.mainView?.wide) return this._positionWideFrame()
    const toggleRect = this.toggleEl.getBoundingClientRect()
    const width = Math.min(300, window.innerWidth - 16)
    const height = Math.min(640, window.innerHeight - 40)
    const gap = 14

    let top = toggleRect.top - height - gap
    if (top < 8) top = Math.min(toggleRect.bottom + gap, window.innerHeight - height - 8)

    let left = toggleRect.left + (TOGGLE_SIZE / 2) - (width / 2)
    left = Math.min(Math.max(left, 8), window.innerWidth - width - 8)

    this.frameEl.style.width = `${width}px`
    this.frameEl.style.height = `${height}px`
    this.frameEl.style.left = `${left}px`
    this.frameEl.style.top = `${Math.max(top, 8)}px`
  }

  // --------------------------------------------------- secondary frames

  /**
   * Creates (or refocuses) an independent floating phone frame docked in
   * THIS window — not a browser pop-up. window.open() doesn't work inside
   * Foundry's Electron desktop app, so both "pop out" and "View Player
   * Phone" render as a second draggable frame appended to the same
   * document instead of a separate OS window.
   */
  _openSecondaryFrame (key, { viewingUserId = null, npcActorId = null, themeUser = null, label = null } = {}) {
    const existing = this._secondaryFrames.get(key)
    if (existing) {
      existing.frameEl.classList.remove('hidden')
      existing.frameEl.style.zIndex = '65'
      return existing.view
    }

    const frameEl = document.createElement('div')
    frameEl.id = 'vtm-phone-frame'
    frameEl.classList.add('vtm-phone-frame-secondary')
    const flip = isBurnerId(npcActorId)
    if (flip) frameEl.classList.add('vtm-flip')
    if (label) {
      // A CSS ::before (driven by this data attribute) rather than a real
      // child element, since every render does frameEl.innerHTML = ... —
      // a real child label would just get wiped out on the first render.
      // 0.31.1: no frameEl.title here. A title on the whole frame showed the
      // owner's name as the hover tooltip on everything inside every app.
      frameEl.dataset.label = label
      frameEl.classList.add('vtm-phone-frame-labeled')
    }
    document.body.appendChild(frameEl)
    // Match the main phone's own sizing (_positionFrame()) — this used to
    // be hardcoded to the smaller 300x540 the main frame had before that
    // was extended to fit the icon grid without cropping, so every
    // secondary frame (pop-out, View Player Phone, NPC Phone) was quietly
    // stuck at the old, smaller size.
    Object.assign(frameEl.style, {
      left: '50%',
      top: '50%',
      transform: 'translate(-50%, -50%)',
      width: `${Math.min(flip ? 272 : 300, window.innerWidth - 16)}px`,
      height: `${Math.min(flip ? 700 : 640, window.innerHeight - 40)}px`,
      zIndex: '65'
    })

    const view = new PhoneView(this, frameEl, {
      onClose: () => {
        view.system.destroy()
        frameEl.remove()
        this._secondaryFrames.delete(key)
      },
      viewingUserId,
      npcActorId,
      draggableFrame: true
    })
    this._secondaryFrames.set(key, { frameEl, view })
    if (flip) this._wireFlipKeys(frameEl, view)

    // Theme with the relevant player's own colors/wallpaper — deliberately
    // not routed through applyCustomization(), which only touches the
    // GM's own toggle/main frame.
    if (themeUser) {
      const { accentColor } = this.getCustomization(themeUser)
      const { r, g, b } = hexToRgb(accentColor)
      frameEl.style.setProperty('--vtm-phone-accent', accentColor)
      frameEl.style.setProperty('--vtm-phone-accent-rgb', `${r}, ${g}, ${b}`)
      frameEl.style.setProperty('--vtm-phone-accent-soft', lighten(accentColor, 0.55))
      frameEl.style.setProperty('--vtm-phone-accent-dark', darken(accentColor, 0.35))
    }

    return view
  }

  /**
   * Opens a second, independent floating view of your own phone — the
   * same data, not a copy — so you can keep it visible somewhere else on
   * screen alongside the docked one.
   */
  /**
   * The GM is confirmed to be on Foundry's Electron desktop app, where
   * window.open() doesn't produce a real window — so the GM's own pop-out
   * stays the in-window floating frame. Players are usually on a plain
   * browser tab, where a genuine OS pop-up window works fine and is
   * strictly better (a real separate window, not an overlay); try that
   * first and only fall back to the in-window frame if it's blocked (or
   * this player also happens to be on Electron).
   */
  async popOut () {
    if (game.user.isGM) {
      const view = this._openSecondaryFrame('popout', { themeUser: game.user })
      await view.renderLockScreen()
      return
    }

    if (this._popupWin && !this._popupWin.closed) {
      this._popupWin.focus()
      return
    }

    const popupWin = window.open('', 'vtm-chronicle-phone-popout', 'width=320,height=640,resizable=yes')
    if (!popupWin) {
      const view = this._openSecondaryFrame('popout', { themeUser: game.user })
      await view.renderLockScreen()
      return
    }

    await this._setupPopupWindow(popupWin)
  }

  /** Builds the phone's shell inside a genuine separate browser window, copying over the stylesheets it needs since the popup starts with a blank document. */
  async _setupPopupWindow (popupWin) {
    this._popupWin = popupWin
    popupWin.document.title = game.i18n.localize(`${MODULE_ID}.ToggleTitle`)
    popupWin.document.head.innerHTML = [...document.querySelectorAll('link[rel="stylesheet"], style')]
      .map(el => el.outerHTML)
      .join('\n')
    Object.assign(popupWin.document.body.style, { margin: '0', background: '#0f0d0d', overflow: 'hidden' })

    const frameEl = popupWin.document.createElement('div')
    frameEl.id = 'vtm-phone-frame'
    frameEl.classList.add('vtm-phone-frame-popup')
    popupWin.document.body.appendChild(frameEl)

    // Theme with your own saved colors/wallpaper — the base stylesheet
    // only defines the default accent as a fallback.
    const { accentColor } = this.getCustomization(game.user)
    const { r, g, b } = hexToRgb(accentColor)
    frameEl.style.setProperty('--vtm-phone-accent', accentColor)
    frameEl.style.setProperty('--vtm-phone-accent-rgb', `${r}, ${g}, ${b}`)
    frameEl.style.setProperty('--vtm-phone-accent-soft', lighten(accentColor, 0.55))
    frameEl.style.setProperty('--vtm-phone-accent-dark', darken(accentColor, 0.35))
    const view = new PhoneView(this, frameEl, {
      onClose: () => {
        view.system.destroy()
        this._popupWin = null
        this._popupView = null
        if (!popupWin.closed) popupWin.close()
      }
    })
    this._popupView = view
    popupWin.addEventListener('beforeunload', () => {
      this._popupWin = null
      this._popupView = null
    })

    await view.renderLockScreen()
  }

  /**
   * GM-only: opens a floating window showing a specific player's phone —
   * their contacts, notes, home screen layout, wallpaper — as a second,
   * independent view (not the GM's own phone re-skinned). Skips the lock
   * screen entirely, since gating the GM's own diagnostic/support access
   * behind that player's PIN wouldn't serve any purpose. Multiple players'
   * windows can be open at once.
   */
  async viewPlayerPhone (userId) {
    if (!game.user.isGM) return
    const targetUser = game.users.get(userId)
    if (!targetUser) return

    const view = this._openSecondaryFrame(`player-${userId}`, { viewingUserId: userId, themeUser: targetUser, label: targetUser.character?.name ?? targetUser.name })
    await view.goHome()
  }

  /**
   * GM-only: opens a floating phone "as" a given NPC Actor — same shell,
   * same apps, same GM-level data (contacts, notes, wallpaper) as the GM's
   * own phone, except Messages (and anything else that reads context.actor)
   * acts as this Actor instead. Lets the GM keep several NPCs' phones open
   * side by side without fighting over a single "speaking as" picker.
   */
  async openNpcPhone (actorId) {
    if (!game.user.isGM) return
    const actor = game.actors.get(actorId)
    if (!actor) return

    this._dismissAlertBubble(actorId)
    const view = this._openSecondaryFrame(`npc-${actorId}`, { npcActorId: actorId, themeUser: actor, label: actor.name })
    await view.goHome()
  }

  /** The GM's curated "gets a Phone" list — an array of Actor ids, managed from the GM Panel. */
  getNpcRoster () {
    return game.settings.get(MODULE_ID, 'npcRoster') ?? []
  }

  async addToNpcRoster (actorId) {
    if (!game.user.isGM) return
    const roster = this.getNpcRoster()
    if (roster.includes(actorId)) return
    await game.settings.set(MODULE_ID, 'npcRoster', [...roster, actorId])
  }

  async removeFromNpcRoster (actorId) {
    if (!game.user.isGM) return
    await game.settings.set(MODULE_ID, 'npcRoster', this.getNpcRoster().filter(id => id !== actorId))
    this._dismissAlertBubble(actorId)
  }

  /**
   * GM-only: called by app modules (Messages, Calls) when an NPC gets
   * activity — texted or called — so the GM notices it without having to
   * be already looking at that specific NPC's phone. Opens (or reuses)
   * that NPC's phone, navigates it straight to the relevant app, then
   * minimizes it and shows a small floating "alert bubble" (the NPC's
   * portrait + a red dot) near the corner of the screen — click it to pop
   * the phone back open, already on the right screen. If that NPC's phone
   * is already open and visible, does nothing beyond the navigation, since
   * the GM is presumably already looking at it.
   */
  async notifyNpcActivity (actorId, { appId = null, params = null } = {}) {
    if (!game.user.isGM) return
    const key = `npc-${actorId}`
    const existing = this._secondaryFrames.get(key)

    if (existing) {
      if (appId) await existing.view.openApp(appId, params)
      if (existing.frameEl.classList.contains('hidden')) this._showAlertBubble(actorId)
      return
    }

    const actor = game.actors.get(actorId)
    if (!actor) return
    const view = this._openSecondaryFrame(key, { npcActorId: actorId, themeUser: actor, label: actor.name })
    if (appId) await view.openApp(appId, params)
    else await view.goHome()
    view.minimize()
    this._showAlertBubble(actorId)
  }

  restoreNpcPhone (actorId) {
    this._dismissAlertBubble(actorId)
    const existing = this._secondaryFrames.get(`npc-${actorId}`)
    if (!existing) return
    existing.frameEl.classList.remove('hidden')
    existing.frameEl.style.zIndex = '65'
  }

  _showAlertBubble (actorId) {
    const actor = game.actors.get(actorId)
    if (!actor) return
    if (!this._npcBubbles) this._npcBubbles = new Map()
    if (this._npcBubbles.has(actorId)) return

    const bubble = document.createElement('button')
    bubble.type = 'button'
    bubble.className = 'vtm-phone-npc-bubble'
    bubble.title = actor.name
    bubble.innerHTML = `<img src="${this.portraitOf?.(actor) || actor.img}" alt=""><span class="vtm-phone-npc-bubble-badge"></span>`
    bubble.addEventListener('click', () => this.restoreNpcPhone(actorId))
    this._makeBubbleDraggable(bubble, actorId)
    document.body.appendChild(bubble)
    this._npcBubbles.set(actorId, bubble)
    this._layoutAlertBubbles()
  }

  _dismissAlertBubble (actorId) {
    const bubble = this._npcBubbles?.get(actorId)
    if (!bubble) return
    bubble.remove()
    this._npcBubbles.delete(actorId)
    this._layoutAlertBubbles()
  }

  /** Default top-left corner for the whole stack — mirrors the old fixed right:16/top:16 spot. */
  _defaultBubbleAnchor () {
    return { x: window.innerWidth - 16 - 48, y: 16 }
  }

  _bubbleAnchor () {
    return game.settings.get(MODULE_ID, 'npcBubbleAnchor') ?? this._defaultBubbleAnchor()
  }

  _clampBubbleAnchor (x, y) {
    const maxX = window.innerWidth - 48 - 8
    const maxY = window.innerHeight - 48 - 8
    return { x: Math.min(Math.max(x, 8), Math.max(8, maxX)), y: Math.min(Math.max(y, 8), Math.max(8, maxY)) }
  }

  /**
   * Dragging any one bubble moves the whole stack together — they're
   * always laid out as a single column anchored at one point, so there's
   * no reason to track a separate position per NPC. A plain click (no
   * real movement) still opens that NPC's phone, same as before.
   */
  _makeBubbleDraggable (bubble, actorId) {
    let startX, startY, originX, originY, moved, pointerId

    bubble.addEventListener('pointerdown', (event) => {
      event.preventDefault()
      pointerId = event.pointerId
      bubble.setPointerCapture(pointerId)
      startX = event.clientX
      startY = event.clientY
      const anchor = this._bubbleAnchor()
      originX = anchor.x
      originY = anchor.y
      moved = false

      const onMove = (moveEvent) => {
        const dx = moveEvent.clientX - startX
        const dy = moveEvent.clientY - startY
        if (Math.hypot(dx, dy) > DRAG_THRESHOLD) {
          moved = true
          bubble.classList.add('dragging')
        }
        if (moved) this._setBubbleAnchor(originX + dx, originY + dy)
      }

      const onUp = async () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        bubble.releasePointerCapture(pointerId)
        bubble.classList.remove('dragging')
        if (moved) {
          await game.settings.set(MODULE_ID, 'npcBubbleAnchor', this._bubbleAnchor())
        } else {
          this.restoreNpcPhone(actorId)
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })
  }

  _setBubbleAnchor (x, y) {
    const clamped = this._clampBubbleAnchor(x, y)
    this._bubbleAnchorCache = clamped
    this._layoutAlertBubbles()
  }

  _layoutAlertBubbles () {
    if (!this._npcBubbles) return
    const anchor = this._bubbleAnchorCache ?? this._bubbleAnchor()
    let i = 0
    for (const bubble of this._npcBubbles.values()) {
      bubble.style.left = `${anchor.x}px`
      bubble.style.top = `${anchor.y + i * 56}px`
      i++
    }
  }

  /**
   * Foundry's own "Interface Volume" slider (Configure Settings > Audio/
   * Video) — sibling modules (Messages, Calls) multiply their ring/chime
   * volume by this so notification sounds obey the same slider as every
   * other UI sound in Foundry, instead of always playing at a fixed level.
   */
  getInterfaceVolume () {
    const core = game.settings.get('core', 'globalInterfaceVolume') ?? 1
    // Phone 0.25: Control Center's Silent switch and Do Not Disturb mute the
    // phone's rings and chimes, and its volume slider scales them.
    const state = getDeviceState()
    if (state.silent || state.dnd) return 0
    const volume = Number(state.volume)
    return core * (Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1)
  }

  // -------------------------------------------------------------- uploads

  /**
   * Foundry's FilePicker.createDirectory only creates the exact folder you
   * name — it does NOT create missing parent folders along the way, so
   * creating e.g. "messages/<world>" in one call fails if "messages"
   * itself doesn't exist yet (which it won't, on a fresh world). Walks the
   * path one segment at a time, creating whichever segments are missing,
   * so the full nested path exists regardless of how deep it is. Public
   * because every sibling module that uploads into its own "<name>/<world
   * id>" folder (Messages' image attachments, this module's own cropped-
   * image folder) hits the exact same gap and needs the exact same fix.
   */
  async ensureDirectoryChain (FilePickerImpl, fullPath) {
    let current = ''
    for (const segment of fullPath.split('/').filter(Boolean)) {
      current = current ? `${current}/${segment}` : segment
      try {
        await FilePickerImpl.browse('data', current)
      } catch (err) {
        await FilePickerImpl.createDirectory('data', current)
      }
    }
  }

  // ---------------------------------------------------------- image cropper

  /** GM-only, called once at ready — makes sure the folder cropped image copies get uploaded into already exists, since players generally can't create folders themselves even with upload permission. */
  async ensureCropUploadDirectory () {
    if (!game.user.isGM) return
    const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
    const targetDir = `vtm-cropped/${game.world.id}`
    try {
      await this.ensureDirectoryChain(FilePickerImpl, targetDir)
    } catch (err) {
      console.warn(`${MODULE_ID} | Could not create the crop-upload directory — cropping may not work until a GM opens their phone once`, err)
    }
  }

  /** GM-only, at ready: the folder pictures dropped or pasted into phones upload into (players can't create folders). */
  async ensurePhotoDirectory () {
    if (!game.user.isGM) return
    try {
      const FilePickerImpl = foundry.applications?.apps?.FilePicker?.implementation ?? foundry.applications?.apps?.FilePicker ?? globalThis.FilePicker
      if (!FilePickerImpl) return
      await this.ensureDirectoryChain(FilePickerImpl, `vtm-phone-photos/${game.world.id}`)
    } catch (err) {
      console.warn(`${MODULE_ID} | Could not create the phone photo folder`, err)
    }
  }

  async _uploadCroppedImage (blob) {
    const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
    const dir = `vtm-cropped/${game.world.id}`
    const file = new File([blob], `crop-${foundry.utils.randomID()}.png`, { type: 'image/png' })
    try {
      const result = await FilePickerImpl.upload('data', dir, file, {}, { notify: false })
      return result?.path ?? null
    } catch (err) {
      // Most likely the crop-upload folder (or one of its parent folders)
      // doesn't exist yet — normally created once by the GM's client at
      // ready, but that only actually ran if a GM has loaded (or
      // reloaded) the world since this feature shipped. A GM's own client
      // can just create the whole chain on the spot and retry; a player
      // can't create folders, so ask them to have their GM open the
      // phone once instead.
      if (game.user.isGM) {
        try {
          await this.ensureDirectoryChain(FilePickerImpl, dir)
          const retried = await FilePickerImpl.upload('data', dir, file, {}, { notify: false })
          return retried?.path ?? null
        } catch (retryErr) {
          console.error(`${MODULE_ID} | Could not create the crop-upload directory or upload into it`, retryErr)
        }
      } else {
        console.error(`${MODULE_ID} | Could not upload the cropped image — the crop-upload folder may not exist yet`, err)
        ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CropUploadFailedAskGm`))
        return null
      }
      console.error(`${MODULE_ID} | Could not upload the cropped image`, err)
      ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CropUploadFailed`))
      return null
    }
  }

  /**
   * Opens a drag-to-reposition, scroll/slider-to-zoom crop dialog over
   * `sourcePath` (an image URL — typically whatever a FilePicker callback
   * just handed the caller), and resolves to the path of a newly uploaded
   * cropped copy sized to `aspectRatio` (width / height), or null if the
   * user cancels. Never touches the original file — every save is a fresh
   * upload, same as picking a different picture entirely.
   *
   * `shape` only affects the live preview frame's corners ('circle' or
   * 'rect') — the exported file is always a plain rectangle; whatever CSS
   * already rounds an avatar's <img> keeps doing that on the cropped copy
   * exactly like it did on the original.
   */
  async openImageCropper (sourcePath, { aspectRatio = 1, shape = 'rect', outputWidth = 480 } = {}) {
    if (!sourcePath) return null
    return new Promise((resolve) => {
      const overlay = document.createElement('div')
      overlay.className = 'vtm-cropper-overlay'
      overlay.innerHTML = `
        <div class="vtm-cropper-dialog">
          <div class="vtm-cropper-frame ${shape === 'circle' ? 'vtm-cropper-frame--circle' : ''}" style="aspect-ratio: ${aspectRatio};">
            <img class="vtm-cropper-image" alt="" draggable="false">
          </div>
          <div class="vtm-cropper-zoom-row">
            <i class="fa-solid fa-magnifying-glass-minus"></i>
            <input type="range" class="vtm-cropper-zoom" min="1" max="3" step="0.01" value="1">
            <i class="fa-solid fa-magnifying-glass-plus"></i>
          </div>
          <p class="vtm-cropper-hint">Drag to reposition, scroll or use the slider to zoom.</p>
          <div class="vtm-cropper-actions">
            <button type="button" data-action="cropper-cancel">Cancel</button>
            <button type="button" data-action="cropper-save">Save</button>
          </div>
        </div>
      `
      document.body.appendChild(overlay)

      const frameEl = overlay.querySelector('.vtm-cropper-frame')
      const imgEl = overlay.querySelector('.vtm-cropper-image')
      const zoomEl = overlay.querySelector('.vtm-cropper-zoom')

      let baseScale = 1
      let userScale = 1
      let offsetX = 0
      let offsetY = 0
      let frameW = 0
      let frameH = 0
      let settled = false

      const settle = (result) => {
        if (settled) return
        settled = true
        document.removeEventListener('keydown', onKeydown)
        overlay.remove()
        resolve(result)
      }

      const applyTransform = () => {
        const scale = baseScale * userScale
        imgEl.style.transform = `translate(-50%, -50%) translate(${offsetX}px, ${offsetY}px) scale(${scale})`
      }

      const clampOffset = () => {
        const scale = baseScale * userScale
        const renderedW = imgEl.naturalWidth * scale
        const renderedH = imgEl.naturalHeight * scale
        const maxX = Math.max(0, (renderedW - frameW) / 2)
        const maxY = Math.max(0, (renderedH - frameH) / 2)
        offsetX = Math.min(maxX, Math.max(-maxX, offsetX))
        offsetY = Math.min(maxY, Math.max(-maxY, offsetY))
      }

      const onImageReady = () => {
        const rect = frameEl.getBoundingClientRect()
        frameW = rect.width
        frameH = rect.height
        baseScale = Math.max(frameW / imgEl.naturalWidth, frameH / imgEl.naturalHeight)
        userScale = 1
        offsetX = 0
        offsetY = 0
        zoomEl.value = '1'
        applyTransform()
      }
      imgEl.addEventListener('load', onImageReady)
      imgEl.addEventListener('error', () => {
        ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CropImageLoadFailed`))
        settle(null)
      })
      // Ask for a CORS-enabled load so canvas export works — for the
      // overwhelming majority of setups (self-hosted Foundry, same-origin
      // static files) this changes nothing; on a host that serves images
      // cross-origin without CORS headers, it fails the load cleanly
      // (triggering the error handler above) instead of silently tainting
      // the canvas and only failing later, confusingly, on Save.
      imgEl.crossOrigin = 'anonymous'
      imgEl.src = sourcePath

      let dragging = false
      let pointerId = null
      let startX = 0
      let startY = 0
      let startOffsetX = 0
      let startOffsetY = 0

      frameEl.addEventListener('pointerdown', (event) => {
        dragging = true
        pointerId = event.pointerId
        frameEl.setPointerCapture(pointerId)
        startX = event.clientX
        startY = event.clientY
        startOffsetX = offsetX
        startOffsetY = offsetY
      })
      frameEl.addEventListener('pointermove', (event) => {
        if (!dragging) return
        offsetX = startOffsetX + (event.clientX - startX)
        offsetY = startOffsetY + (event.clientY - startY)
        clampOffset()
        applyTransform()
      })
      const endDrag = () => { dragging = false }
      frameEl.addEventListener('pointerup', endDrag)
      frameEl.addEventListener('pointercancel', endDrag)

      frameEl.addEventListener('wheel', (event) => {
        event.preventDefault()
        userScale = Math.min(3, Math.max(1, userScale + (event.deltaY > 0 ? -0.05 : 0.05)))
        zoomEl.value = String(userScale)
        clampOffset()
        applyTransform()
      }, { passive: false })

      zoomEl.addEventListener('input', () => {
        userScale = Number(zoomEl.value)
        clampOffset()
        applyTransform()
      })

      const onKeydown = (event) => {
        if (event.key === 'Escape') settle(null)
      }
      document.addEventListener('keydown', onKeydown)

      overlay.querySelector('[data-action="cropper-cancel"]')?.addEventListener('click', () => settle(null))
      overlay.addEventListener('click', (event) => { if (event.target === overlay) settle(null) })

      overlay.querySelector('[data-action="cropper-save"]')?.addEventListener('click', async () => {
        try {
          const scale = baseScale * userScale
          const renderedW = imgEl.naturalWidth * scale
          const renderedH = imgEl.naturalHeight * scale
          const visibleLeft = (renderedW - frameW) / 2 - offsetX
          const visibleTop = (renderedH - frameH) / 2 - offsetY
          const sx = visibleLeft / scale
          const sy = visibleTop / scale
          const sWidth = frameW / scale
          const sHeight = frameH / scale

          const outputHeight = Math.round(outputWidth / aspectRatio)
          const canvas = document.createElement('canvas')
          canvas.width = outputWidth
          canvas.height = outputHeight
          const ctx = canvas.getContext('2d')
          ctx.drawImage(imgEl, sx, sy, sWidth, sHeight, 0, 0, outputWidth, outputHeight)

          canvas.toBlob(async (blob) => {
            if (!blob) { settle(null); return }
            const uploaded = await this._uploadCroppedImage(blob)
            settle(uploaded)
          }, 'image/png')
        } catch (err) {
          // Most likely a tainted canvas — the image loaded from a host
          // that doesn't send CORS headers, so the browser refuses to let
          // JS read its pixels at all. Nothing to crop with in that case.
          console.error(`${MODULE_ID} | Could not crop this image`, err)
          ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CropImageLoadFailed`))
          settle(null)
        }
      })
    })
  }

  // ----------------------------------------------------------- image viewer

  /**
   * Opens `src` full-size in a dismissable overlay — scroll or double-click
   * to zoom, drag to pan once zoomed. Purely a viewer (no crop/save step);
   * for a picture sent in a message, tapping it should show the actual
   * photo, not just the small cropped-to-fit bubble thumbnail.
   */
  openImageViewer (src) {
    if (!src) return
    const overlay = document.createElement('div')
    overlay.className = 'vtm-image-viewer-overlay'
    overlay.innerHTML = `
      <button type="button" class="vtm-image-viewer-close" title="Close"><i class="fa-solid fa-xmark"></i></button>
      <div class="vtm-image-viewer-frame">
        <img class="vtm-image-viewer-image" src="${src}" alt="">
      </div>
    `
    document.body.appendChild(overlay)

    const frameEl = overlay.querySelector('.vtm-image-viewer-frame')
    const imgEl = overlay.querySelector('.vtm-image-viewer-image')

    let scale = 1
    let offsetX = 0
    let offsetY = 0

    const applyTransform = () => {
      imgEl.style.transform = `translate(-50%, -50%) translate(${offsetX}px, ${offsetY}px) scale(${scale})`
    }

    applyTransform()

    const clampOffset = () => {
      const w = imgEl.offsetWidth * scale
      const h = imgEl.offsetHeight * scale
      const rect = frameEl.getBoundingClientRect()
      const maxX = Math.max(0, (w - rect.width) / 2)
      const maxY = Math.max(0, (h - rect.height) / 2)
      offsetX = Math.min(maxX, Math.max(-maxX, offsetX))
      offsetY = Math.min(maxY, Math.max(-maxY, offsetY))
    }

    const setScale = (next) => {
      scale = Math.min(4, Math.max(1, next))
      clampOffset()
      applyTransform()
    }

    let closed = false
    const cleanup = () => {
      if (closed) return
      closed = true
      document.removeEventListener('keydown', onKeydown)
      overlay.remove()
    }

    const onKeydown = (event) => {
      if (event.key === 'Escape') cleanup()
    }
    document.addEventListener('keydown', onKeydown)

    overlay.querySelector('.vtm-image-viewer-close')?.addEventListener('click', cleanup)
    overlay.addEventListener('click', (event) => { if (event.target === overlay) cleanup() })

    imgEl.addEventListener('dblclick', () => setScale(scale > 1 ? 1 : 2.5))

    frameEl.addEventListener('wheel', (event) => {
      event.preventDefault()
      setScale(scale + (event.deltaY > 0 ? -0.25 : 0.25))
    }, { passive: false })

    let dragging = false
    let pointerId = null
    let startX = 0
    let startY = 0
    let startOffsetX = 0
    let startOffsetY = 0

    imgEl.addEventListener('pointerdown', (event) => {
      dragging = true
      pointerId = event.pointerId
      imgEl.setPointerCapture(pointerId)
      startX = event.clientX
      startY = event.clientY
      startOffsetX = offsetX
      startOffsetY = offsetY
    })
    imgEl.addEventListener('pointermove', (event) => {
      if (!dragging) return
      offsetX = startOffsetX + (event.clientX - startX)
      offsetY = startOffsetY + (event.clientY - startY)
      clampOffset()
      applyTransform()
    })
    const endDrag = () => { dragging = false }
    imgEl.addEventListener('pointerup', endDrag)
    imgEl.addEventListener('pointercancel', endDrag)
  }

  // -------------------------------------------------------- customization

  getCustomization (user = game.user) {
    const saved = user.getFlag(MODULE_ID, 'customization') ?? {}
    return { ...DEFAULT_CUSTOMIZATION, ...saved }
  }

  /**
   * Persist a partial customization change. Only re-themes the toggle/
   * frame you're actually looking at if this is your own customization —
   * a GM editing a player's colors via "View Player Phone" shouldn't
   * suddenly re-skin the GM's own phone.
   */
  async setCustomization (partial, user = game.user) {
    const updated = { ...this.getCustomization(user), ...partial }
    await user.setFlag(MODULE_ID, 'customization', updated)
    if (user.id === game.user.id) this.applyCustomization()
    return updated
  }

  async resetCustomization (user = game.user) {
    await user.unsetFlag(MODULE_ID, 'customization')
    if (user.id === game.user.id) this.applyCustomization()
  }

  /**
   * Elements that should reflect YOUR OWN customization: the toggle, the
   * main frame, and your own "popout" second view — but never a
   * "View Player Phone" frame, which is themed with the target player's
   * colors instead and must not be overwritten when you change your own.
   */
  _themedElements () {
    return [this.toggleEl, this.frameEl, this._secondaryFrames.get('popout')?.frameEl, this._popupView?.frameEl].filter(Boolean)
  }

  /** Apply the saved customization to every visible view (docked + popped-out). */
  applyCustomization () {
    const { accentColor } = this.getCustomization()
    this.previewAccentColor(accentColor)
    this._applyWallpaper()
  }

  /** Live-preview an accent color without saving it (used while dragging the color picker). */
  previewAccentColor (accentColor) {
    const { r, g, b } = hexToRgb(accentColor)
    const soft = lighten(accentColor, 0.55)
    const dark = darken(accentColor, 0.35)
    for (const el of this._themedElements()) {
      el.style.setProperty('--vtm-phone-accent', accentColor)
      el.style.setProperty('--vtm-phone-accent-rgb', `${r}, ${g}, ${b}`)
      el.style.setProperty('--vtm-phone-accent-soft', soft)
      el.style.setProperty('--vtm-phone-accent-dark', dark)
    }
  }

  /** Wallpaper, finish and icon style live on each view's device layer (Phone 0.26); every view re-reads its own owner's. */
  _applyWallpaper () {
    for (const view of this._allViews()) view.system.sync()
  }

  /**
   * Re-themes one specific NPC Phone frame from that NPC's own saved
   * customization — not routed through applyCustomization()/_themedElements(),
   * which only ever touch the GM's own toggle/main/pop-out, since editing
   * one NPC's colors must never bleed into another NPC's or the GM's own.
   * Call after saving a customization change made while isNpcPhone.
   */
  applyNpcCustomization (actorId) {
    const entry = this._secondaryFrames.get(`npc-${actorId}`)
    const actor = game.actors.get(actorId)
    if (!entry || !actor) return
    const { accentColor } = this.getCustomization(actor)
    const { r, g, b } = hexToRgb(accentColor)
    entry.frameEl.style.setProperty('--vtm-phone-accent', accentColor)
    entry.frameEl.style.setProperty('--vtm-phone-accent-rgb', `${r}, ${g}, ${b}`)
    entry.frameEl.style.setProperty('--vtm-phone-accent-soft', lighten(accentColor, 0.55))
    entry.frameEl.style.setProperty('--vtm-phone-accent-dark', darken(accentColor, 0.35))
    entry.view.system.sync()
  }
}

/**
 * Foundry only reads a module's "styles" list when the server starts, so
 * after an update that adds a stylesheet (0.25 added system-ui.css), a
 * world relaunch alone would run the new scripts without the new styles.
 * Adding the link ourselves when it's missing makes that case work too.
 */
function ensureSystemStyles (doc = document) {
  for (const name of ['system-ui.css', 'device.css', 'extras.css', 'flip.css', 'share.css', 'strip.css', 'wide.css']) {
    const file = `modules/${MODULE_ID}/styles/${name}`
    const present = [...doc.querySelectorAll('link[rel="stylesheet"]')].some(link => (link.getAttribute('href') ?? '').includes(`${MODULE_ID}/styles/${name}`))
    if (present) continue
    const link = doc.createElement('link')
    link.rel = 'stylesheet'
    link.href = foundry.utils.getRoute?.(file) ?? file
    doc.head.appendChild(link)
  }
}

installExtras(ChroniclePhone, PhoneView, { uiSound })
installTheater(ChroniclePhone, PhoneView)
installBurners(ChroniclePhone)
installFlipKeys(ChroniclePhone, { uiSound })
installShare(ChroniclePhone, { uiSound })
installWide(ChroniclePhone, PhoneView, { uiSound })
installMove(ChroniclePhone, PhoneView)
// Burner ids resolve through game.actors.get() from as early as documents exist.
Hooks.once('setup', () => patchActorLookup())

const phone = new ChroniclePhone()

Hooks.once('init', () => {
  console.log(`${MODULE_ID} | Initializing`)

  ensureSystemStyles()
  phone.registerWideSettings()
  phone.registerMoveSettings()

  // Hidden — managed by dragging the toggle button, not a settings menu.
  game.settings.register(MODULE_ID, 'togglePosition', {
    scope: 'client',
    config: false,
    type: Object,
    default: null
  })

  // Hidden — managed by dragging any NPC alert bubble, not a settings menu.
  // Phone 0.31: the skin every phone uses unless its owner picked one in Customize.
  game.settings.register(MODULE_ID, 'defaultSkin', {
    name: 'Default phone skin',
    hint: 'Neon Strip gives every phone a Las Vegas look: neon-tube edges, glowing icons, a marquee dock and a neon lock-screen clock. Players can still pick their own in Customize.',
    scope: 'world',
    config: true,
    type: String,
    choices: { classic: 'Classic', strip: 'Neon Strip' },
    default: 'classic',
    onChange: () => { try { phone.applyCustomization() } catch (err) { /* not ready yet */ } }
  })

  game.settings.register(MODULE_ID, 'npcBubbleAnchor', {
    scope: 'client',
    config: false,
    type: Object,
    default: null
  })

  // The GM's curated list of NPCs that get a Phone, managed from the GM
  // Panel — deliberately opt-in rather than "every Actor", so it doesn't
  // fill up with every incidental NPC in the world.
  game.settings.register(MODULE_ID, 'npcRoster', {
    scope: 'world',
    config: false,
    type: Array,
    default: []
  })

  // Per device (client): Do Not Disturb, Silent, Airplane, brightness,
  // volume and auto-lock, all driven from Control Center.
  game.settings.register(MODULE_ID, 'deviceState', {
    scope: 'client',
    config: false,
    type: Object,
    default: { ...DEFAULT_DEVICE_STATE }
  })

  // When you last looked at your notifications — drives the phone button's badge.
  game.settings.register(MODULE_ID, 'notificationsSeenAt', {
    scope: 'client',
    config: false,
    type: Number,
    default: 0
  })

  // Phone 0.27: when the sun comes up and goes down in the chronicle (24-hour HH:MM).
  // 0.36.0: these are the chronicle's night hours for the whole suite: the Calendar's night bar,
  // To dusk / To dawn, the Weather app's sun times and the dawn warnings all read them.
  const nightHoursChanged = () => {
    try { phone.refreshHomeScreens?.() } catch { /* not ready */ }
    Hooks.callAll(`${MODULE_ID}.nightHours`, phone.nightHours?.())
  }
  game.settings.register(MODULE_ID, 'sunriseTime', {
    name: 'Night hours: Dawn (sun up)',
    hint: 'When the sun comes up in your chronicle (24-hour, e.g. 06:00). The Calendar, Weather, Clock and the phone\'s dawn warnings all use it.',
    scope: 'world',
    config: true,
    type: String,
    default: '06:00',
    onChange: nightHoursChanged
  })
  game.settings.register(MODULE_ID, 'sunsetTime', {
    name: 'Night hours: Kindred wake-up',
    hint: 'When the Kindred rise and the night starts (24-hour, e.g. 19:00). "To dusk" jumps here.',
    scope: 'world',
    config: true,
    type: String,
    default: '19:00',
    onChange: nightHoursChanged
  })
  // 0.36.0: one-time switch of a world to 19:00 / 06:00 (Poorly, 2026-12-08).
  game.settings.register(MODULE_ID, 'nightHoursVersion', { scope: 'world', config: false, type: Number, default: 0 })
  game.settings.register(MODULE_ID, 'sunriseWarnings', {
    name: 'Phone: Dawn warnings',
    hint: "Players' phones warn them before dawn. With the Calendar app on, the Calendar sends them (60, 30 and 10 minutes, its own setting) and this switch turns them off for everyone.",
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  })
  game.settings.register(MODULE_ID, 'showPhoneOnStage', {
    name: "Phone: Show phones on Mind's Theater",
    hint: "A small badge over a character on the Theater stage when their phone rings or buzzes, while they type, and while they're on a call. Takes effect after a reload.",
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  })
  game.settings.register(MODULE_ID, 'playersShowOnStage', {
    name: "Phone: Players can put photos on Mind's Theater",
    hint: 'Lets players tap Stage on a photo to put it up on the Theater stage. Off: only the GM can.',
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  })
  game.settings.register(MODULE_ID, 'showBuzzOnTokens', {
    name: 'Phone: Show buzzing phones on tokens',
    hint: "When a player's phone rings or buzzes, everyone sees it over their character's token.",
    scope: 'world',
    config: true,
    type: Boolean,
    default: true
  })

  // Compile the shell's templates once up front so the first open isn't a fetch.
  foundry.applications.handlebars.loadTemplates([
    'app-shell', 'phone-home', 'lock-screen', 'gm-panel', 'customize-app'
  ].map(name => `modules/${MODULE_ID}/templates/${name}.hbs`)).catch(() => {})

  game.modules.get(MODULE_ID).api = phone
})

Hooks.once('ready', async () => {
  patchActorLookup()
  const core = game.modules.get(CORE_ID)
  if (!core?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CoreMissing`))
    return
  }

  await phone.inject()
  if (phone.toggleEl) phone.toggleEl.style.display = core.api.hideButtons() ? 'none' : ''
  Hooks.on(core.api.HIDE_BUTTONS_HOOK, () => {
    if (phone.toggleEl) phone.toggleEl.style.display = core.api.hideButtons() ? 'none' : ''
  })
  core.api.registerModule(MODULE_ID, { title: 'Phone' })
  // 0.36.0: the chronicle's night is 19:00 to 06:00 (Poorly). Once per world, the lead GM sets it.
  try {
    const leadGM = game.user.isGM && (!game.users.activeGM || game.users.activeGM.id === game.user.id)
    if (leadGM && (game.settings.get(MODULE_ID, 'nightHoursVersion') ?? 0) < 1) {
      await game.settings.set(MODULE_ID, 'sunsetTime', '19:00')
      await game.settings.set(MODULE_ID, 'sunriseTime', '06:00')
      await game.settings.set(MODULE_ID, 'nightHoursVersion', 1)
    }
  } catch (err) { console.warn(`${MODULE_ID} | night hours`, err) }

  Hooks.on('updateUser', (user, changes) => {
    // A player's Character changed: their phone now belongs to that character.
    if (changes && 'character' in changes) {
      if (game.user.isGM && phone.mainView?.mode === 'panel' && phone.isOpen) phone.mainView.renderGmPanel()
      phone._onDeviceFlagsChanged?.(user)
    }
    const flags = changes?.flags?.[MODULE_ID]
    if (flags === undefined) return
    phone._onNotificationsChanged(user)
    const keys = Object.keys(flags ?? {}).join(' ')
    if (/battery|signal|customization/.test(keys)) phone._onDeviceFlagsChanged(user)
    if (/battery|signal|seized/.test(keys) && game.user.isGM && phone.mainView?.mode === 'panel' && phone.isOpen) phone.mainView.renderGmPanel()
    if (/buzz/.test(keys)) phone._onBuzz(user)
    if (/seized/.test(keys)) phone._onDeviceFlagsChanged(user)
    if (/signal/.test(keys)) phone._checkService()
    if (/photos/.test(keys)) phone._refreshPhotoViews(user)
    if (/stageRequest/.test(keys)) phone._onStageRequest(user)
    if (/buzz/.test(keys)) phone.refreshStageStatus()
  })
  Hooks.on('updateScene', (scene, changes) => {
    if (changes?.flags?.[MODULE_ID] === undefined) return
    phone._checkService()
    if (game.user.isGM && phone.mainView?.mode === 'panel' && phone.isOpen) phone.mainView.renderGmPanel()
  })
  Hooks.on('canvasReady', () => phone._checkService())
  Hooks.on('vtm-chronicle-phone.deviceState', () => phone._checkService())
  // Burner phones: who's holding what, and NPC phones' own look and battery.
  const onPhoneOwnerChanged = (actor, flags, ownershipChanged = false) => {
    const keys = Object.keys(flags ?? {}).join(' ')
    if (/heldBy/.test(keys) || ownershipChanged) phone._renderHeldToggles()
    if (/battery|signal|customization|widgets|seized/.test(keys)) phone._onDeviceFlagsChanged(actor)
    if (game.user.isGM && phone.mainView?.mode === 'panel' && phone.isOpen && /heldBy/.test(keys)) phone.mainView.renderGmPanel()
  }
  Hooks.on('updateActor', (actor, changes) => {
    const flags = changes?.flags?.[MODULE_ID]
    if (flags === undefined && !changes?.ownership) return
    onPhoneOwnerChanged(actor, flags, !!changes?.ownership)
  })
  // Burners (0.29) live in one shared journal; treat each changed burner like an updated Actor.
  Hooks.on('updateJournalEntry', (journal, changes) => {
    if (!isBurnerStore(journal)) return
    const burners = changes?.flags?.[MODULE_ID]?.burners ?? {}
    for (const [key, change] of Object.entries(burners)) {
      if (key.startsWith('-=')) continue
      const burner = game.actors.get(key)
      if (burner) onPhoneOwnerChanged(burner, change?.flags?.[MODULE_ID] ?? (change?.dead !== undefined ? { heldBy: null } : {}))
    }
    phone._renderHeldToggles()
    if (game.user.isGM && phone.mainView?.mode === 'panel' && phone.isOpen) phone.mainView.renderGmPanel()
  })
  if (game.user.isGM) await ensureBurnerStore()
  installShareHooks(phone)
  phone.ensureCropUploadDirectory()
  phone.ensurePhotoDirectory()
  phone._renderHeldToggles()
  // Phone 0.28: badges on Mind's Theater (its api is complete once it says it's ready).
  const mt = game.modules.get('minds-theater')
  if (mt?.active) {
    if (typeof mt.api?.whenReady === 'function') mt.api.whenReady(() => phone._registerStageDecoration())
    else Hooks.once('mindsTheater.ready', () => phone._registerStageDecoration())
    Hooks.on('mindsTheater.stateChanged', () => setTimeout(() => phone.refreshStageStatus(), 50))
  }
  phone._checkService()

  console.log(`${MODULE_ID} | Ready — API available at game.modules.get('${MODULE_ID}').api`)
  Hooks.callAll(`${MODULE_ID}.ready`, phone)
})
