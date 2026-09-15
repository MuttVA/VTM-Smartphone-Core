/**
 * VtM Chronicle Suite — Phone
 *
 * The phone shell: a draggable toggle button and a frame that shows either
 * a home-screen grid of registered apps or one app's content. Sibling "app"
 * modules call registerApp() to add themselves — see the README.
 *
 * Also ships a built-in "Customize" app (registered from scripts/customize.js)
 * that lets each player set their own accent color and wallpaper, stored on
 * their own user account. The toggle button's on-screen position is stored
 * per device (client setting), since it's a screen-layout concern, not an
 * identity one.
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

class ChroniclePhone {
  constructor () {
    this.apps = new Map()
    this.activeAppId = null
    this.isOpen = false
    this.toggleEl = null
    this.frameEl = null
    this._clockInterval = null
    this._position = null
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
      ...appData
    })
    if (this.isOpen && this.activeAppId === null) this._renderHome()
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
    if (this.activeAppId) await this.openApp(this.activeAppId)
    else await this._renderHome()
  }

  close () {
    this.isOpen = false
    this.frameEl.classList.add('hidden')
    this._stopClock()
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

  async goHome () {
    this.activeAppId = null
    await this._renderHome()
  }

  async openApp (id) {
    const app = this.apps.get(id)
    if (!app) return this.goHome()

    this.activeAppId = id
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
  }

  async _renderHome () {
    const apps = [...this.apps.values()]
      .sort((a, b) => a.order - b.order)
      .map(app => ({ ...app, label: game.i18n.localize(app.label) }))

    const html = await foundry.applications.handlebars.renderTemplate(
      `modules/${MODULE_ID}/templates/phone-home.hbs`,
      { apps }
    )
    this.frameEl.innerHTML = html
    this._wireChrome()
    this._startClock()

    for (const app of apps) {
      this.frameEl.querySelector(`[data-app-id="${app.id}"]`)
        ?.addEventListener('click', () => this.openApp(app.id))
    }
  }

  _wireChrome () {
    this.frameEl.querySelector('[data-action="phone-close"]')
      ?.addEventListener('click', () => this.close())
    this.frameEl.querySelector('[data-action="phone-back"]')
      ?.addEventListener('click', () => this.goHome())
  }

  _startClock () {
    const update = () => {
      const el = this.frameEl.querySelector('.vtm-phone-time')
      if (el) el.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
    update()
    this._stopClock()
    this._clockInterval = setInterval(update, 30000)
  }

  _stopClock () {
    if (this._clockInterval) clearInterval(this._clockInterval)
    this._clockInterval = null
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

  /** Apply the saved customization to the DOM. */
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
    for (const el of [this.toggleEl, this.frameEl]) {
      if (!el) continue
      el.style.setProperty('--vtm-phone-accent', accentColor)
      el.style.setProperty('--vtm-phone-accent-rgb', `${r}, ${g}, ${b}`)
      el.style.setProperty('--vtm-phone-accent-soft', soft)
      el.style.setProperty('--vtm-phone-accent-dark', dark)
    }
  }

  _applyWallpaper (wallpaper) {
    if (!this.frameEl) return
    // Set the real CSS property directly (not a custom-property indirection)
    // so there's no ambiguity about whether it's taking effect.
    this.frameEl.style.backgroundImage = wallpaper ? `url("${wallpaper.replace(/"/g, '%22')}")` : ''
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
