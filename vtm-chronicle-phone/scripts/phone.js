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

const MODULE_ID = 'vtm-chronicle-phone'

/** The suite's shared interface sounds (Chronicle Suite Core 0.3+); silently does nothing on older Core. */
const uiSound = (name) => game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.(name)
const CORE_ID = 'vtm-chronicle-core'
const TOGGLE_SIZE = 56
const DRAG_THRESHOLD = 6
const APPS_PER_PAGE = 20 // 4 columns x 5 rows — fills the screen instead of leaving it mostly empty
const SWIPE_THRESHOLD = 40

const DEFAULT_CUSTOMIZATION = {
  accentColor: '#8a2a3a',
  wallpaper: '',
  lockWallpaper: '',
  // Empty means "use the built-in synthesized tone" — set by uploading an
  // mp3 in Customize. Read by vtm-chronicle-phone-messages/-calls via
  // phone.getCustomization(identity), same identity-scoping (own account,
  // or an NPC's own Actor inside a GM's NPC Phone) as everything else here.
  ringtone: '',
  textTone: ''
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
 */
class PhoneView {
  constructor (phone, frameEl, { onClose, viewingUserId = null, npcActorId = null, draggableFrame = false } = {}) {
    this.phone = phone
    this.frameEl = frameEl
    this.activeAppId = null
    this.activeAppParams = null
    this.currentPage = 0
    this._clockInterval = null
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

  // ------------------------------------------------------------ lifecycle

  async unlockAndShow () {
    this.isLocked = false
    if (this.activeAppId) await this.openApp(this.activeAppId, this.activeAppParams)
    else await this.goHome()
  }

  async goHome () {
    this.activeAppId = null
    this.activeAppParams = null
    if (this.isGmMainView) await this.renderGmPanel()
    else await this._renderHome()
  }

  /**
   * @param {string} id - the app's registered id
   * @param {object} [params] - passed through to the app as context.params,
   *   e.g. so Contacts can open Messages directly into one conversation.
   */
  async openApp (id, params = null) {
    const app = this.phone.apps.get(id)
    if (!app) return this.goHome()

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
      this.frameEl.innerHTML = html
      this._wireChrome()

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
        goHome: () => this.goHome()
      }
      const contentEl = this.frameEl.querySelector('.vtm-phone-screen')
      await app.render(contentEl, context)
    } catch (err) {
      // However this app is broken, the phone itself (Back/Close) must stay usable.
      console.error(`${MODULE_ID} | "${id}" app failed to render`, err)
      ui.notifications.error(game.i18n.format(`${MODULE_ID}.errors.AppRenderFailed`, { app: id }))
    }
  }

  close () {
    this._stopClock()
    this._onClose?.()
  }

  /** Secondary frames only (pop-out, View Player Phone, NPC Phone) — hides without discarding state, so reopening it (e.g. from the NPC Phones list) shows it exactly as it was left. */
  minimize () {
    this._stopClock()
    this.frameEl.classList.add('hidden')
  }

  _wireMinimize () {
    const button = this.frameEl.querySelector('[data-action="phone-minimize"]')
    if (!button) return
    if (this.draggableFrame) button.addEventListener('click', () => this.minimize())
    else button.classList.add('hidden')
  }

  // ------------------------------------------------------------ lock screen

  async renderLockScreen () {
    this.isLocked = true
    try {
      const viewingUser = this.viewingUser
      const { wallpaper, lockWallpaper } = this.phone.getCustomization(this.customizationIdentity)
      const pin = this.customizationIdentity.getFlag(MODULE_ID, 'lockPin')
      const notifications = this.phone.getNotifications(viewingUser).map(n => ({
        ...n,
        timeLabel: new Date(n.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }))

      const html = await foundry.applications.handlebars.renderTemplate(
        `modules/${MODULE_ID}/templates/lock-screen.hbs`,
        {
          wallpaper: lockWallpaper || wallpaper,
          timeLabel: this._clockText(),
          dateLabel: this._dateText(),
          notifications,
          requiresPin: !!pin,
          weather: this.phone.weatherProvider?.(viewingUser) ?? null
        }
      )
      this.frameEl.innerHTML = html
      this._wireLockScreen(pin)
    } catch (err) {
      console.error(`${MODULE_ID} | Failed to render the lock screen`, err)
      ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.HomeRenderFailed`))
    }
  }

  _wireLockScreen (pin) {
    this.frameEl.querySelector('[data-action="phone-close"]')?.addEventListener('click', () => this.close())
    this._wireMinimize()
    this.frameEl.querySelector('[data-action="clear-notifications"]')?.addEventListener('click', async () => {
      await this.phone.clearNotifications(this.viewingUser)
      await this.renderLockScreen()
    })

    if (!pin) {
      this.frameEl.querySelector('[data-action="unlock"]')?.addEventListener('click', () => this.unlockAndShow())
      return
    }

    // Tapping the passive view reveals the PIN pad instead of unlocking
    // directly — matches swipe-up-to-reveal-passcode on a real lock screen.
    this.frameEl.querySelector('[data-action="reveal-pin"]')?.addEventListener('click', () => {
      this.frameEl.querySelector('.vtm-lock-pin-area')?.classList.remove('hidden')
      this.frameEl.querySelector('.vtm-lock-shortcuts')?.classList.add('hidden')
    })

    let entered = ''
    const dots = this.frameEl.querySelectorAll('.vtm-lock-pin-dot')
    const updateDots = () => dots.forEach((dot, i) => dot.classList.toggle('is-filled', i < entered.length))
    const shake = () => {
      const area = this.frameEl.querySelector('.vtm-lock-pin-area')
      area?.classList.add('shake')
      setTimeout(() => area?.classList.remove('shake'), 400)
    }

    this.frameEl.querySelectorAll('[data-key]').forEach(button => {
      button.addEventListener('click', () => {
        const key = button.dataset.key
        if (key === 'back') entered = entered.slice(0, -1)
        else if (entered.length < 4) entered += key
        updateDots()

        if (entered.length === 4) {
          if (entered === pin) {
            this.unlockAndShow()
          } else {
            shake()
            setTimeout(() => { entered = ''; updateDots() }, 400)
          }
        }
      })
    })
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
    try {
      const roster = this.phone.getNpcRoster()
        .map(actorId => game.actors.get(actorId))
        .filter(Boolean)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(actor => ({ id: actor.id, name: actor.name, img: actor.img }))

      const rosterIds = new Set(this.phone.getNpcRoster())
      const playerActorIds = new Set(game.users.filter(u => !u.isGM && u.character).map(u => u.character.id))
      const availableToAdd = game.actors
        .filter(a => !rosterIds.has(a.id) && !playerActorIds.has(a.id))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(a => ({ id: a.id, name: a.name }))

      const players = game.users.filter(u => !u.isGM).map(u => {
        const character = u.character
        const name = character?.name ?? u.name
        return { id: u.id, name, img: character?.img ?? null, initial: name.charAt(0).toUpperCase() }
      })

      const settingsApps = [...this.phone.apps.values()]
        .filter(app => app.adminAccess)
        .sort((a, b) => a.order - b.order)
        .map(app => ({ id: app.id, label: game.i18n.localize(app.label), icon: app.icon, color: app.color }))

      const html = await foundry.applications.handlebars.renderTemplate(
        `modules/${MODULE_ID}/templates/gm-panel.hbs`,
        { roster, availableToAdd, players, settingsApps }
      )
      this.frameEl.innerHTML = html
      this._wireGmPanel()
      this._startClock()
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
      button.addEventListener('click', () => this.phone.viewPlayerPhone(button.dataset.userId))
    })

    this.frameEl.querySelectorAll('[data-action="open-settings-app"]').forEach(button => {
      button.addEventListener('click', () => this.openApp(button.dataset.appId))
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

  async _renderHome () {
    try {
      const viewingUser = this.viewingUser
      const identity = this.customizationIdentity
      const pinnedActor = this.pinnedActor

      const dockApps = [...this.phone.apps.values()]
        .filter(app => app.dock)
        .sort((a, b) => a.order - b.order)
        .map(app => this.phone.withIconOverride(app, identity))
        .map(app => ({ ...app, ...this._resolveAppDisplay(app, viewingUser, pinnedActor), badgeCount: this._badgeCount(app, viewingUser, pinnedActor) }))

      const pages = this.phone.getLayout(identity).map(page => ({
        showWidget: page.showWidget,
        slots: page.slots.map(({ slot, app }) => {
          if (!app) return { slot, app: null }
          const withOverride = this.phone.withIconOverride(app, identity)
          return {
            slot,
            app: { ...withOverride, ...this._resolveAppDisplay(withOverride, viewingUser, pinnedActor), badgeCount: this._badgeCount(app, viewingUser, pinnedActor) }
          }
        })
      }))
      this.currentPage = Math.min(Math.max(this.currentPage, 0), pages.length - 1)
      const currentPage = pages[this.currentPage]

      const html = await foundry.applications.handlebars.renderTemplate(
        `modules/${MODULE_ID}/templates/phone-home.hbs`,
        {
          slots: currentPage.slots,
          showWidget: currentPage.showWidget,
          dockApps,
          pageDots: pages.length > 1 ? pages.map((_, i) => ({ index: i, isActive: i === this.currentPage })) : [],
          homeWeather: currentPage.showWidget ? (this.phone.weatherProvider?.(viewingUser) ?? null) : null
        }
      )
      this.frameEl.innerHTML = html
      this._wireChrome()
      this._startClock()
      this._wireHomeInteractions(pages.length)
    } catch (err) {
      console.error(`${MODULE_ID} | Failed to render the home screen`, err)
      ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.HomeRenderFailed`))
    }
  }

  _wireHomeInteractions (pageCount) {
    // Dock icons aren't reorderable — plain click-to-open.
    this.frameEl.querySelectorAll('.vtm-phone-dock-app').forEach(el => {
      el.addEventListener('click', () => this.openApp(el.dataset.appId))
    })

    const weatherAppId = this.phone.weatherAppId
    if (weatherAppId) {
      this.frameEl.querySelector('.vtm-phone-weather-widget')
        ?.addEventListener('click', () => this.openApp(weatherAppId))
    }

    this._wireDragReorder()
    this._wirePageDots()
    this._wireSwipe(pageCount)
  }

  /**
   * Grid icons use pointer-events (not native HTML5 drag-and-drop) — the
   * same technique the toggle button uses — since Foundry's own extensive
   * use of native drag-and-drop (actors, items, macros) interferes with it.
   * A short press-and-hold with no movement opens the app; movement past
   * the threshold picks the icon up and drops it into whichever grid slot
   * (filled or empty) is under the cursor on release — a real position,
   * not just a swap with whatever icon you happened to drop it on.
   */
  _wireDragReorder () {
    const gridEl = this.frameEl.querySelector('.vtm-phone-home')
    if (!gridEl) return

    gridEl.querySelectorAll('.vtm-phone-app').forEach(el => {
      el.addEventListener('pointerdown', (event) => {
        event.preventDefault()
        const pointerId = event.pointerId
        const draggedId = el.dataset.appId
        const startX = event.clientX
        const startY = event.clientY
        let moved = false

        el.setPointerCapture(pointerId)

        const clearDropTargets = () => gridEl.querySelectorAll('[data-slot]')
          .forEach(slotEl => slotEl.classList.remove('drop-target'))

        const onMove = (moveEvent) => {
          const dx = moveEvent.clientX - startX
          const dy = moveEvent.clientY - startY
          if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
            moved = true
            el.classList.add('is-dragging')
            // The dragged icon now renders right under the cursor, so it
            // would otherwise be its own hit-test result below — take it
            // out of hit-testing so elementFromPoint finds what's under it.
            el.style.pointerEvents = 'none'
          }
          if (!moved) return

          el.style.transform = `translate(${dx}px, ${dy}px)`
          clearDropTargets()
          const under = el.ownerDocument.elementFromPoint(moveEvent.clientX, moveEvent.clientY)?.closest('[data-slot]')
          if (under) under.classList.add('drop-target')
        }

        // el.ownerDocument.defaultView instead of the bare `window` global —
        // when this phone is rendered inside a genuine pop-up window (see
        // popOut()), `el` lives in that window's own document, and events
        // dispatched there never reach a listener on the main window.
        const ownerWindow = el.ownerDocument.defaultView ?? window

        const onUp = async (upEvent) => {
          ownerWindow.removeEventListener('pointermove', onMove)
          ownerWindow.removeEventListener('pointerup', onUp)
          el.releasePointerCapture(pointerId)
          el.classList.remove('is-dragging')
          el.style.transform = ''
          clearDropTargets()

          if (!moved) {
            el.style.pointerEvents = ''
            this.openApp(draggedId)
            return
          }

          const targetSlotEl = el.ownerDocument.elementFromPoint(upEvent.clientX, upEvent.clientY)?.closest('[data-slot]')
          el.style.pointerEvents = ''
          if (!targetSlotEl) return

          const targetSlot = (this.currentPage * APPS_PER_PAGE) + Number(targetSlotEl.dataset.slot)
          await this.phone.setIconSlot(draggedId, targetSlot, this.customizationIdentity)
          await this._renderHome()
        }

        ownerWindow.addEventListener('pointermove', onMove)
        ownerWindow.addEventListener('pointerup', onUp)
      })
    })
  }

  _wirePageDots () {
    this.frameEl.querySelectorAll('[data-action="goto-page"]').forEach(dot => {
      dot.addEventListener('click', async () => {
        this.currentPage = Number(dot.dataset.page)
        await this._renderHome()
      })
    })
  }

  _wireSwipe (pageCount) {
    const gridEl = this.frameEl.querySelector('.vtm-phone-home')
    if (!gridEl || pageCount <= 1) return

    let startX = null

    gridEl.addEventListener('pointerdown', (event) => {
      // Let drag-reorder own gestures that start on an icon.
      if (event.target.closest('.vtm-phone-app')) return
      startX = event.clientX
    })

    gridEl.addEventListener('pointerup', async (event) => {
      if (startX === null) return
      const dx = event.clientX - startX
      startX = null
      if (Math.abs(dx) < SWIPE_THRESHOLD) return

      if (dx < 0 && this.currentPage < pageCount - 1) this.currentPage += 1
      else if (dx > 0 && this.currentPage > 0) this.currentPage -= 1
      else return

      await this._renderHome()
    })
  }

  _wireChrome () {
    this.frameEl.querySelector('[data-action="phone-close"]')
      ?.addEventListener('click', () => this.close())
    this.frameEl.querySelector('[data-action="phone-back"]')
      ?.addEventListener('click', () => this.goHome())
    this.frameEl.querySelector('[data-action="phone-popout"]')
      ?.addEventListener('click', () => this.phone.popOut())
    this._wireMinimize()

    if (this.draggableFrame) {
      const handle = this.frameEl.querySelector('.vtm-phone-statusbar')
      if (handle) this._wireFrameDrag(handle)
    }
  }

  /** Lets a secondary floating frame (pop-out or "View Player Phone") be repositioned by dragging its status bar. */
  _wireFrameDrag (handle) {
    handle.classList.add('vtm-phone-drag-handle')
    handle.addEventListener('pointerdown', (event) => {
      if (event.target.closest('button')) return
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

    const smallTime = this.frameEl.querySelector('.vtm-phone-time')
    if (smallTime) smallTime.textContent = timeText

    const heroTime = this.frameEl.querySelector('.vtm-phone-hero-time')
    if (heroTime) heroTime.textContent = timeText

    const heroDate = this.frameEl.querySelector('.vtm-phone-hero-date')
    if (heroDate) heroDate.textContent = dateText

    const lockTime = this.frameEl.querySelector('.vtm-lock-time')
    if (lockTime) lockTime.textContent = timeText

    const lockDate = this.frameEl.querySelector('.vtm-lock-date')
    if (lockDate) lockDate.textContent = dateText
  }

  _startClock () {
    this.updateClockNow()
    this._stopClock()
    this._clockInterval = setInterval(() => this.updateClockNow(), 30000)
  }

  _stopClock () {
    if (this._clockInterval) clearInterval(this._clockInterval)
    this._clockInterval = null
  }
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
      dock: false,
      badge: null,
      adminAccess: false,
      ...appData
    })
    if (this.mainView?.activeAppId === null && this.isOpen) {
      if (game.user.isGM) this.mainView.renderGmPanel()
      else this.mainView._renderHome()
    }
  }

  /** Re-renders the home screen (badges, etc.) on every view currently showing it — main, pop-out, and any "View Player Phone" frames. */
  refreshHomeScreens () {
    if (this.mainView && this.mainView.activeAppId === null && this.isOpen && !this.mainView.isLocked) {
      if (game.user.isGM) this.mainView.renderGmPanel()
      else this.mainView._renderHome()
    }
    for (const view of this._secondaryViews()) {
      if (view.activeAppId === null && !view.isLocked) view._renderHome()
    }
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
    if (occupantId && previousSlot !== undefined) slots[occupantId] = previousSlot
    else if (occupantId) delete slots[occupantId]
    slots[appId] = slotIndex
    await user.setFlag(MODULE_ID, 'iconSlots', slots)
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
   * If a weather provider is registered, slots 0/1/4/5 of page 0 (the
   * top-left 2x2 block) are permanently reserved for the weather widget —
   * never assigned to an app, never a valid drop target. Each page is
   * returned as { slots: [{slot, app}], showWidget } rather than a flat
   * array, since reserved slots are skipped entirely (not even rendered
   * as empty placeholders) and the real slot index has to travel with
   * each entry once the array is no longer densely 0..19.
   */
  getLayout (user = game.user) {
    const allApps = [...this.apps.values()]
      .filter(app => !app.dock)
      .sort((a, b) => a.order - b.order)

    const hasWidget = !!this.weatherProvider
    const reservedSlots = hasWidget ? [0, 1, 4, 5] : []

    const saved = this.getIconSlots(user)
    const finalSlots = {}
    const usedSlots = new Set(reservedSlots)
    for (const app of allApps) {
      if (typeof saved[app.id] === 'number' && !reservedSlots.includes(saved[app.id])) {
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

    const highestSlot = Math.max(APPS_PER_PAGE - 1, ...Object.values(finalSlots))
    const pageCount = Math.floor(highestSlot / APPS_PER_PAGE) + 1

    const pages = []
    for (let page = 0; page < pageCount; page++) {
      const slots = []
      for (let i = 0; i < APPS_PER_PAGE; i++) {
        if (page === 0 && reservedSlots.includes(i)) continue
        const globalSlot = (page * APPS_PER_PAGE) + i
        slots.push({ slot: i, app: bySlot.get(globalSlot) ?? null })
      }
      pages.push({ slots, showWidget: page === 0 && hasWidget })
    }
    return pages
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

  async resetIconOverride (appId, user = game.user) {
    const overrides = { ...(user.getFlag(MODULE_ID, 'iconOverrides') ?? {}) }
    delete overrides[appId]
    await user.setFlag(MODULE_ID, 'iconOverrides', overrides)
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
   * Add a notification to a player's own lock screen (defaults to whoever
   * is actually logged in — the normal case for a module reacting to
   * something happening to the current client).
   * @param {object} data
   * @param {string} data.title
   * @param {string} [data.body]
   * @param {string} [data.icon] - a Font Awesome class
   */
  async pushNotification ({ title, body = '', icon = 'fa-solid fa-bell' } = {}, user = game.user) {
    if (!title) return
    const notifications = [
      { id: foundry.utils.randomID(), title, body, icon, timestamp: Date.now() },
      ...this.getNotifications(user)
    ].slice(0, 20)
    await user.setFlag(MODULE_ID, 'notifications', notifications)
  }

  async clearNotifications (user = game.user) {
    await user.unsetFlag(MODULE_ID, 'notifications')
  }

  // ---------------------------------------------------------------- shell

  async inject () {
    if (this.toggleEl) return

    this.toggleEl = document.createElement('button')
    this.toggleEl.type = 'button'
    this.toggleEl.id = 'vtm-phone-toggle'
    this.toggleEl.title = game.i18n.localize(`${MODULE_ID}.ToggleTitle`)
    this.toggleEl.innerHTML = '<i class="fa-solid fa-mobile-screen-button"></i>'

    this.frameEl = document.createElement('div')
    this.frameEl.id = 'vtm-phone-frame'
    this.frameEl.className = 'hidden'
    document.body.append(this.toggleEl, this.frameEl)

    this.mainView = new PhoneView(this, this.frameEl, {
      onClose: () => {
        this.isOpen = false
        this.frameEl.classList.add('hidden')
      }
    })

    this._makeDraggable(this.toggleEl)
    window.addEventListener('resize', () => {
      if (this._position) this._setTogglePosition(this._position.x, this._position.y)
    })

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
    if (label) {
      // A CSS ::before (driven by this data attribute) rather than a real
      // child element, since every render does frameEl.innerHTML = ... —
      // a real child label would just get wiped out on the first render.
      frameEl.title = label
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
      width: `${Math.min(300, window.innerWidth - 16)}px`,
      height: `${Math.min(640, window.innerHeight - 40)}px`,
      zIndex: '65'
    })

    const view = new PhoneView(this, frameEl, {
      onClose: () => {
        frameEl.remove()
        this._secondaryFrames.delete(key)
      },
      viewingUserId,
      npcActorId,
      draggableFrame: true
    })
    this._secondaryFrames.set(key, { frameEl, view })

    // Theme with the relevant player's own colors/wallpaper — deliberately
    // not routed through applyCustomization(), which only touches the
    // GM's own toggle/main frame.
    if (themeUser) {
      const { accentColor, wallpaper } = this.getCustomization(themeUser)
      const { r, g, b } = hexToRgb(accentColor)
      frameEl.style.setProperty('--vtm-phone-accent', accentColor)
      frameEl.style.setProperty('--vtm-phone-accent-rgb', `${r}, ${g}, ${b}`)
      frameEl.style.setProperty('--vtm-phone-accent-soft', lighten(accentColor, 0.55))
      frameEl.style.setProperty('--vtm-phone-accent-dark', darken(accentColor, 0.35))
      frameEl.style.backgroundImage = wallpaper ? `url("${wallpaper.replace(/"/g, '%22')}")` : ''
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
    const { accentColor, wallpaper } = this.getCustomization(game.user)
    const { r, g, b } = hexToRgb(accentColor)
    frameEl.style.setProperty('--vtm-phone-accent', accentColor)
    frameEl.style.setProperty('--vtm-phone-accent-rgb', `${r}, ${g}, ${b}`)
    frameEl.style.setProperty('--vtm-phone-accent-soft', lighten(accentColor, 0.55))
    frameEl.style.setProperty('--vtm-phone-accent-dark', darken(accentColor, 0.35))
    frameEl.style.backgroundImage = wallpaper ? `url("${wallpaper.replace(/"/g, '%22')}")` : ''

    const view = new PhoneView(this, frameEl, {
      onClose: () => {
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
    bubble.innerHTML = `<img src="${actor.img}" alt=""><span class="vtm-phone-npc-bubble-badge"></span>`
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
    return game.settings.get('core', 'globalInterfaceVolume') ?? 1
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
    const { accentColor, wallpaper } = this.getCustomization()
    this.previewAccentColor(accentColor)
    this._applyWallpaper(wallpaper)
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

  _applyWallpaper (wallpaper) {
    const safe = wallpaper ? `url("${wallpaper.replace(/"/g, '%22')}")` : ''
    for (const el of [this.frameEl, this._secondaryFrames.get('popout')?.frameEl, this._popupView?.frameEl]) {
      if (el) el.style.backgroundImage = safe
    }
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
    const { accentColor, wallpaper } = this.getCustomization(actor)
    const { r, g, b } = hexToRgb(accentColor)
    entry.frameEl.style.setProperty('--vtm-phone-accent', accentColor)
    entry.frameEl.style.setProperty('--vtm-phone-accent-rgb', `${r}, ${g}, ${b}`)
    entry.frameEl.style.setProperty('--vtm-phone-accent-soft', lighten(accentColor, 0.55))
    entry.frameEl.style.setProperty('--vtm-phone-accent-dark', darken(accentColor, 0.35))
    entry.frameEl.style.backgroundImage = wallpaper ? `url("${wallpaper.replace(/"/g, '%22')}")` : ''
  }
}

const phone = new ChroniclePhone()

Hooks.once('init', () => {
  console.log(`${MODULE_ID} | Initializing`)

  // Hidden — managed by dragging the toggle button, not a settings menu.
  game.settings.register(MODULE_ID, 'togglePosition', {
    scope: 'client',
    config: false,
    type: Object,
    default: null
  })

  // Hidden — managed by dragging any NPC alert bubble, not a settings menu.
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

  game.modules.get(MODULE_ID).api = phone
})

Hooks.once('ready', async () => {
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
  phone.ensureCropUploadDirectory()

  console.log(`${MODULE_ID} | Ready — API available at game.modules.get('${MODULE_ID}').api`)
  Hooks.callAll(`${MODULE_ID}.ready`, phone)
})
