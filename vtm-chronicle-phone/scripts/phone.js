/**
 * VtM Chronicle Suite — Phone
 *
 * The phone shell: a toggle button docked to a screen corner, and a frame
 * that shows either a home-screen grid of registered apps or one app's
 * content. Sibling "app" modules call registerApp() to add themselves —
 * see the README for the contract.
 */

const MODULE_ID = 'vtm-chronicle-phone'
const CORE_ID = 'vtm-chronicle-core'

class ChroniclePhone {
  constructor () {
    this.apps = new Map()
    this.activeAppId = null
    this.isOpen = false
    this.toggleEl = null
    this.frameEl = null
    this._clockInterval = null
  }

  /**
   * @param {object} appData
   * @param {string} appData.id - unique app id (use your module id)
   * @param {string} appData.label - display name shown under the icon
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

  async inject () {
    if (this.toggleEl) return

    this.toggleEl = document.createElement('button')
    this.toggleEl.type = 'button'
    this.toggleEl.id = 'vtm-phone-toggle'
    this.toggleEl.className = 'vtm-phone-toggle'
    this.toggleEl.title = game.i18n.localize(`${MODULE_ID}.ToggleTitle`)
    this.toggleEl.innerHTML = '<i class="fa-solid fa-mobile-screen-button"></i>'
    this.toggleEl.addEventListener('click', () => this.toggle())

    this.frameEl = document.createElement('div')
    this.frameEl.id = 'vtm-phone-frame'
    this.frameEl.className = 'vtm-phone-frame hidden'

    document.body.append(this.toggleEl, this.frameEl)
    this._applyPosition()
  }

  _applyPosition () {
    const corner = game.settings.get(MODULE_ID, 'hudCorner')
    const offset = game.settings.get(MODULE_ID, 'hudOffset')
    for (const el of [this.toggleEl, this.frameEl]) {
      if (!el) continue
      el.dataset.corner = corner
      el.style.setProperty('--vtm-phone-offset', `${offset}px`)
    }
  }

  toggle () {
    if (this.isOpen) this.close()
    else this.open()
  }

  async open () {
    this.isOpen = true
    this.frameEl.classList.remove('hidden')
    if (this.activeAppId) await this.openApp(this.activeAppId)
    else await this._renderHome()
  }

  close () {
    this.isOpen = false
    this.frameEl.classList.add('hidden')
    this._stopClock()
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
}

const phone = new ChroniclePhone()

Hooks.once('init', () => {
  console.log(`${MODULE_ID} | Initializing`)

  game.settings.register(MODULE_ID, 'hudCorner', {
    name: `${MODULE_ID}.settings.HudCorner.Name`,
    hint: `${MODULE_ID}.settings.HudCorner.Hint`,
    scope: 'client',
    config: true,
    type: String,
    choices: {
      'bottom-left': `${MODULE_ID}.settings.HudCorner.BottomLeft`,
      'bottom-right': `${MODULE_ID}.settings.HudCorner.BottomRight`,
      'top-left': `${MODULE_ID}.settings.HudCorner.TopLeft`,
      'top-right': `${MODULE_ID}.settings.HudCorner.TopRight`
    },
    default: 'bottom-left',
    onChange: () => phone._applyPosition()
  })

  game.settings.register(MODULE_ID, 'hudOffset', {
    name: `${MODULE_ID}.settings.HudOffset.Name`,
    hint: `${MODULE_ID}.settings.HudOffset.Hint`,
    scope: 'client',
    config: true,
    type: Number,
    default: 20,
    onChange: () => phone._applyPosition()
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
