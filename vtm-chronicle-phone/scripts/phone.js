/**
 * VtM Chronicle Suite — Phone
 *
 * The phone shell: a draggable toggle button, and a "view" (either the
 * docked frame, or a popped-out browser window) that shows a home-screen
 * grid of registered apps or one app's content. Sibling "app" modules call
 * registerApp() to add themselves — see the README for the contract.
 *
 * The actual rendering logic lives in PhoneView, reused identically by the
 * docked frame and any popped-out window so they never drift apart.
 *
 * Also ships a built-in "Customize" app (scripts/customize.js) for
 * per-player accent color + wallpaper. The status bar clock shows real time
 * by default; a sibling module (e.g. vtm-chronicle-phone-calendar) can call
 * registerClockProvider() to show in-character chronicle time instead.
 */

const MODULE_ID = 'vtm-chronicle-phone'
const CORE_ID = 'vtm-chronicle-core'
const TOGGLE_SIZE = 56
const DRAG_THRESHOLD = 6

const DEFAULT_CUSTOMIZATION = {
  accentColor: '#8a2a3a',
  wallpaper: ''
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

/**
 * Renders the home screen / an app's content into a given frame element.
 * Used for both the docked phone and any popped-out window — identical
 * behavior, just a different target element and close callback.
 */
class PhoneView {
  constructor (phone, frameEl, { onClose } = {}) {
    this.phone = phone
    this.frameEl = frameEl
    this.activeAppId = null
    this._clockInterval = null
    this._onClose = onClose
  }

  async goHome () {
    this.activeAppId = null
    await this._renderHome()
  }

  async openApp (id) {
    const app = this.phone.apps.get(id)
    if (!app) return this.goHome()

    this.activeAppId = id
    try {
      const html = await foundry.applications.handlebars.renderTemplate(
        `modules/${MODULE_ID}/templates/app-shell.hbs`,
        { label: game.i18n.localize(app.label) }
      )
      this.frameEl.innerHTML = html
      this._wireChrome()

      const context = {
        user: game.user,
        actor: game.user.character ?? canvas?.tokens?.controlled?.[0]?.actor ?? null
      }
      const contentEl = this.frameEl.querySelector('.vtm-phone-screen')
      await app.render(contentEl, context)
    } catch (err) {
      // However this app is broken, the phone itself (Back/Close) must stay usable.
      console.error(`${MODULE_ID} | "${id}" app failed to render`, err)
      ui.notifications.error(game.i18n.format(`${MODULE_ID}.errors.AppRenderFailed`, { app: id }))
    }
  }

  async _renderHome () {
    try {
      const allApps = [...this.phone.apps.values()]
        .sort((a, b) => a.order - b.order)
        .map(app => ({ ...app, label: game.i18n.localize(app.label) }))
      const dockApps = allApps.filter(app => app.dock)
      const gridApps = allApps.filter(app => !app.dock)

      const html = await foundry.applications.handlebars.renderTemplate(
        `modules/${MODULE_ID}/templates/phone-home.hbs`,
        { gridApps, dockApps }
      )
      this.frameEl.innerHTML = html
      this._wireChrome()
      this._startClock()

      for (const app of allApps) {
        this.frameEl.querySelector(`[data-app-id="${app.id}"]`)
          ?.addEventListener('click', () => this.openApp(app.id))
      }
    } catch (err) {
      console.error(`${MODULE_ID} | Failed to render the home screen`, err)
      ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.HomeRenderFailed`))
    }
  }

  _wireChrome () {
    this.frameEl.querySelector('[data-action="phone-close"]')
      ?.addEventListener('click', () => this.close())
    this.frameEl.querySelector('[data-action="phone-back"]')
      ?.addEventListener('click', () => this.goHome())
    this.frameEl.querySelector('[data-action="phone-popout"]')
      ?.addEventListener('click', () => this.phone.popOut())
  }

  updateClockNow () {
    let timeText, dateText
    try {
      timeText = this.phone.clockProvider
        ? this.phone.clockProvider()
        : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      dateText = this.phone.dateProvider ? this.phone.dateProvider() : game.world.title
    } catch (err) {
      // A broken clock/date provider from some app must never break the rest of the phone.
      console.error(`${MODULE_ID} | A clock/date provider threw — falling back to real time`, err)
      timeText = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      dateText = game.world.title
    }

    const smallTime = this.frameEl.querySelector('.vtm-phone-time')
    if (smallTime) smallTime.textContent = timeText

    const heroTime = this.frameEl.querySelector('.vtm-phone-hero-time')
    if (heroTime) heroTime.textContent = timeText

    const heroDate = this.frameEl.querySelector('.vtm-phone-hero-date')
    if (heroDate) heroDate.textContent = dateText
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

  close () {
    this._stopClock()
    this._onClose?.()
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
    this._position = null
    this._popoutWindow = null
    this._popoutFrameEl = null
    this._popoutView = null
  }

  /**
   * @param {object} appData
   * @param {string} appData.id - unique app id (use your module id)
   * @param {string} appData.label - display name shown under the icon (or an i18n key)
   * @param {string} [appData.icon] - a Font Awesome class, e.g. 'fa-solid fa-note-sticky'
   * @param {number} [appData.order] - sort position on the home screen, lower first
   * @param {(contentEl: HTMLElement, context: {user: User, actor: Actor|null}) => (void|Promise<void>)} appData.render
   *   Called with the empty content pane whenever the app is opened. Render your
   *   app's markup into contentEl and wire up your own listeners.
   */
  /**
   * @param {string} [appData.color] - a CSS color for this app's home-screen
   *   icon (e.g. '#3a7bd5'). Omit to use the shared accent color/gradient.
   * @param {boolean} [appData.dock] - true to pin this app in the bottom
   *   dock instead of the main icon grid.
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
      ...appData
    })
    if (this.mainView?.activeAppId === null && this.isOpen) this.mainView._renderHome()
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

  /** Force every currently-visible view's clock/date text to update immediately. */
  refreshClock () {
    this.mainView?.updateClockNow()
    this._popoutView?.updateClockNow()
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
    this.isOpen = true
    this.frameEl.classList.remove('hidden')
    this._positionFrame()
    if (this.mainView.activeAppId) await this.mainView.openApp(this.mainView.activeAppId)
    else await this.mainView.goHome()
  }

  close () {
    this.mainView.close()
  }

  _positionFrame () {
    const toggleRect = this.toggleEl.getBoundingClientRect()
    const width = Math.min(300, window.innerWidth - 16)
    const height = Math.min(540, window.innerHeight - 40)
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

  // ------------------------------------------------------------- pop out

  /**
   * Opens the phone in a separate browser window (mirrors the same apps
   * and data — it's a second view onto the same underlying data, not a
   * moved copy). Requires pop-ups to be allowed for this site.
   */
  async popOut () {
    if (this._popoutWindow && !this._popoutWindow.closed) {
      this._popoutWindow.focus()
      return
    }

    const popup = window.open('', 'vtm-chronicle-phone', 'popup=yes,width=340,height=640')
    if (!popup) {
      ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.errors.PopupBlocked`))
      return
    }

    popup.document.title = game.i18n.localize(`${MODULE_ID}.ToggleTitle`)
    for (const el of document.head.querySelectorAll('link[rel="stylesheet"], style')) {
      popup.document.head.appendChild(el.cloneNode(true))
    }
    Object.assign(popup.document.body.style, {
      margin: '0',
      height: '100vh',
      overflow: 'hidden',
      background: '#0f0d0d'
    })

    const popFrame = popup.document.createElement('div')
    popFrame.id = 'vtm-phone-frame'
    Object.assign(popFrame.style, {
      position: 'static',
      width: '100%',
      height: '100%',
      borderRadius: '0',
      border: 'none',
      boxShadow: 'none'
    })
    popup.document.body.appendChild(popFrame)

    this._popoutWindow = popup
    this._popoutFrameEl = popFrame
    this._popoutView = new PhoneView(this, popFrame, { onClose: () => popup.close() })

    popup.addEventListener('unload', () => {
      this._popoutView = null
      this._popoutFrameEl = null
      this._popoutWindow = null
    })

    this.applyCustomization()
    await this._popoutView.goHome()
  }

  // -------------------------------------------------------- customization

  getCustomization () {
    const saved = game.user.getFlag(MODULE_ID, 'customization') ?? {}
    return { ...DEFAULT_CUSTOMIZATION, ...saved }
  }

  /** Persist a partial customization change and apply it. */
  async setCustomization (partial) {
    const updated = { ...this.getCustomization(), ...partial }
    await game.user.setFlag(MODULE_ID, 'customization', updated)
    this.applyCustomization()
    return updated
  }

  async resetCustomization () {
    await game.user.unsetFlag(MODULE_ID, 'customization')
    this.applyCustomization()
  }

  _themedElements () {
    return [this.toggleEl, this.frameEl, this._popoutFrameEl].filter(Boolean)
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
    if (this.frameEl) this.frameEl.style.backgroundImage = safe
    if (this._popoutFrameEl) this._popoutFrameEl.style.backgroundImage = safe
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

  game.modules.get(MODULE_ID).api = phone
})

Hooks.once('ready', async () => {
  const core = game.modules.get(CORE_ID)
  if (!core?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.CoreMissing`))
    return
  }

  await phone.inject()
  core.api.registerModule(MODULE_ID, { title: 'Phone' })

  console.log(`${MODULE_ID} | Ready — API available at game.modules.get('${MODULE_ID}').api`)
  Hooks.callAll(`${MODULE_ID}.ready`, phone)
})
