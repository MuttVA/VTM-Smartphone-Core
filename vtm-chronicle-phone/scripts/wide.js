/**
 * VtM Chronicle Suite — Phone 0.32: wide-screen (sideways) mode.
 *
 * Turning the phone sideways is a property of one view (the main phone,
 * the pop-out, a View Player Phone or NPC Phone frame): the frame gets
 * data-orient="wide", a landscape size, and styles/wide.css lays the shell
 * out for the short, wide screen. Nothing is re-rendered when it turns —
 * the DOM stays exactly as it was, so drafts, focus, scroll, a running
 * call, a timer or a live MapLibre map all survive by construction.
 *
 * App contract (registerApp options, all optional):
 *   wide: true                  the app has its own wide layout; without
 *                               it the app shows in a portrait-width
 *                               column centred on the wide screen.
 *                               May be a function returning true/false.
 *   onOrientationChange(el, info)  called after the frame has its new
 *                               size; info = { wide, view, previous }.
 *   rerenderOnRotate: true      re-render the app when it turns (only for
 *                               apps whose layout is built in JS). The
 *                               shell then keeps scroll positions and the
 *                               value of every text field and select, and
 *                               calls saveState/restoreState around it.
 *   saveState(el) -> any        the app's own view state (selection, open
 *   restoreState(el, state)     sheet, camera...) for a re-render; also
 *                               used when the app switcher brings it back.
 * context.wide is the orientation at render time; context.isWide() is
 * live. The screen element also gets a 'vtm-phone-orientation' DOM event
 * and Hooks.callAll('vtm-chronicle-phone.orientation', view, wide) fires.
 *
 * Burner flip phones never turn. Portrait stays the default and is not
 * touched by any of this: every wide rule is scoped to [data-orient="wide"].
 */

const MODULE_ID = 'vtm-chronicle-phone'
const TOGGLE_SIZE = 56

/** Landscape sizes. Large is a two-handed phone; Huge fills most of the screen. */
export const WIDE_SIZES = {
  large: { label: 'Large', width: 880, height: 440 },
  huge: { label: 'Huge', width: 1400, height: 700 }
}

/** Width of the column an app without its own wide layout is shown in. */
export const FALLBACK_WIDTH = 400

export function wideSizeFor (sizeKey, win = window) {
  const size = WIDE_SIZES[sizeKey] ?? WIDE_SIZES.large
  const maxW = Math.max(320, win.innerWidth - 32)
  const maxH = Math.max(240, win.innerHeight - (sizeKey === 'huge' ? 48 : 72))
  let width = Math.min(size.width, maxW)
  let height = Math.min(size.height, maxH)
  // Keep it phone-shaped (about 2:1) when the window clips one side.
  if (width / height > 2.15) width = Math.round(height * 2.15)
  if (width / height < 1.6) height = Math.round(width / 1.6)
  if (sizeKey === 'huge') {
    // Huge = as big as the window allows at about 2:1.
    height = Math.min(maxH, Math.round(maxW / 1.9))
    width = Math.min(maxW, Math.round(height * 2.05))
  }
  return { width: Math.round(width), height: Math.round(height) }
}

const L = (key, fallback) => {
  const full = `${MODULE_ID}.wide.${key}`
  const text = game.i18n?.localize?.(full)
  return text && text !== full ? text : fallback
}

export function installWide (ChroniclePhone, PhoneView, { uiSound }) {
  const P = ChroniclePhone.prototype
  const V = PhoneView.prototype

  // ============================================================ settings

  P.registerWideSettings = function () {
    game.settings.register(MODULE_ID, 'orientation', {
      scope: 'client', config: false, type: String, default: 'portrait'
    })
    game.settings.register(MODULE_ID, 'wideSize', {
      name: 'Phone: Sideways size',
      hint: 'How big the phone is when you turn it sideways. Large is a two-handed phone; Huge fills most of the screen. Turn it with the rotate button, the Rotate tile in Control Center, or the hotkey (Configure Controls).',
      scope: 'client',
      config: true,
      type: String,
      choices: { large: 'Large', huge: 'Huge' },
      default: 'large',
      onChange: () => { try { this.refreshWideFrames() } catch (err) { /* not ready yet */ } }
    })
    game.settings.register(MODULE_ID, 'widePosition', {
      scope: 'client', config: false, type: Object, default: null
    })
    game.keybindings?.register?.(MODULE_ID, 'rotate', {
      name: L('KeyName', 'Turn the phone sideways'),
      hint: L('KeyHint', 'Switches the open phone between upright and sideways (wide-screen).'),
      editable: [{ key: 'KeyR', modifiers: ['Alt'] }],
      onDown: () => {
        const view = this._focusedViewForRotate()
        if (!view) return false
        view.toggleOrientation()
        return true
      }
    })
  }

  P.getWideSizeKey = function () {
    try { return game.settings.get(MODULE_ID, 'wideSize') || 'large' } catch { return 'large' }
  }

  P.setWideSizeKey = async function (key) {
    await game.settings.set(MODULE_ID, 'wideSize', WIDE_SIZES[key] ? key : 'large')
    this.refreshWideFrames()
  }

  /** The view the hotkey turns: the main phone when it's open, else the frontmost secondary frame. */
  P._focusedViewForRotate = function () {
    if (this.isOpen && this.mainView && !this.mainView.frameEl.classList.contains('hidden')) return this.mainView
    let best = null
    let bestZ = -1
    for (const { frameEl, view } of this._secondaryFrames?.values?.() ?? []) {
      if (frameEl.classList.contains('hidden')) continue
      const z = Number(frameEl.style.zIndex) || 0
      if (z >= bestZ) { best = view; bestZ = z }
    }
    return best
  }

  /** Re-size every sideways frame (size setting changed, window resized). */
  P.refreshWideFrames = function () {
    for (const view of this._allViews()) {
      if (!view.wide) continue
      view._applyWideGeometry({ keepCenter: view !== this.mainView })
      view._notifyOrientation(true, true)
    }
  }

  // ============================================================ the view

  Object.defineProperty(V, 'canRotate', {
    configurable: true,
    get () {
      if (this.frameEl.classList.contains('vtm-flip')) return false
      if (this.frameEl.classList.contains('vtm-phone-frame-popup')) return false
      return true
    }
  })

  V.isWideNow = function () { return !!this.wide }

  V.toggleOrientation = function () {
    return this.setOrientation(!this.wide)
  }

  /**
   * Turns this view sideways (wide = true) or upright. Only the frame's
   * size and one attribute change; the screen's DOM is left alone.
   */
  V.setOrientation = async function (wide, { animate = true, persist = true } = {}) {
    wide = !!wide && this.canRotate
    if (wide === !!this.wide) return
    const previous = !!this.wide
    const app = this.mode === 'app' ? this.phone.apps.get(this.activeAppId) : null
    const saved = (app?.rerenderOnRotate) ? this._captureAppState(app) : null

    this.wide = wide
    this._applyWideGeometry({ keepCenter: true })
    if (persist && this === this.phone.mainView) {
      try { await game.settings.set(MODULE_ID, 'orientation', wide ? 'wide' : 'portrait') } catch { /* settings not ready */ }
    }
    if (animate) this._animateRotate(wide)
    uiSound('tap')
    this.system.closeSheet?.()
    this.system.sync?.()
    this._syncAppWide()
    this._wireRotateButton()
    this._wireWideMainDrag()

    if (saved) {
      await this.openApp(this.activeAppId, this.activeAppParams, { animate: false, restoreScroll: saved.scroll })
      this._restoreAppState(app, saved)
    }
    this._notifyOrientation(wide, previous)
  }

  /** Puts the frame's attribute and size in place for this.wide. */
  V._applyWideGeometry = function ({ keepCenter = true } = {}) {
    const frame = this.frameEl
    const win = frame.ownerDocument.defaultView ?? window
    const rect = frame.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    if (this.wide) {
      const sizeKey = this.phone.getWideSizeKey()
      frame.dataset.orient = 'wide'
      frame.dataset.wideSize = sizeKey
      if (this === this.phone.mainView) {
        this.phone._positionWideFrame()
        return
      }
      const { width, height } = wideSizeFor(sizeKey, win)
      frame.style.width = `${width}px`
      frame.style.height = `${height}px`
      frame.style.setProperty('--vtm-wide-h', `${height}px`)
      frame.style.setProperty('--vtm-wide-k', (Math.max(1, height / 440)).toFixed(3))
      if (keepCenter && frame.style.transform !== 'translate(-50%, -50%)') {
        frame.style.transform = 'none'
        frame.style.left = `${Math.round(Math.min(Math.max(cx - width / 2, 8), win.innerWidth - width - 8))}px`
        frame.style.top = `${Math.round(Math.min(Math.max(cy - height / 2, 8), win.innerHeight - height - 8))}px`
      }
      return
    }
    delete frame.dataset.orient
    delete frame.dataset.wideSize
    frame.style.removeProperty('--vtm-wide-h')
    frame.style.removeProperty('--vtm-wide-k')
    if (this === this.phone.mainView) {
      this.phone._positionFrame()
      return
    }
    // Back to the size every secondary frame gets (see _openSecondaryFrame).
    const width = Math.min(300, win.innerWidth - 16)
    const height = Math.min(640, win.innerHeight - 40)
    frame.style.width = `${width}px`
    frame.style.height = `${height}px`
    if (keepCenter && frame.style.transform !== 'translate(-50%, -50%)') {
      frame.style.left = `${Math.round(Math.min(Math.max(cx - width / 2, 8), win.innerWidth - width - 8))}px`
      frame.style.top = `${Math.round(Math.min(Math.max(cy - height / 2, 8), win.innerHeight - height - 8))}px`
    }
  }

  /** Marks whether the open app has its own wide layout (else wide.css centres it in a portrait column). */
  V._syncAppWide = function () {
    const frame = this.frameEl
    if (!this.wide || this.mode !== 'app') { delete frame.dataset.appWide; return }
    const app = this.phone.apps.get(this.activeAppId)
    let wide = app?.wide
    // An app may decide each time (Maps has a wide layout only in its 2.0 look).
    if (typeof wide === 'function') { try { wide = wide.call(app) } catch { wide = false } }
    frame.dataset.appWide = wide ? '1' : '0'
  }

  V._notifyOrientation = function (wide, previous) {
    const screen = this.frameEl.querySelector('.vtm-phone-screen')
    const app = this.mode === 'app' ? this.phone.apps.get(this.activeAppId) : null
    const info = { wide, previous, view: this, sizeKey: wide ? this.phone.getWideSizeKey() : null }
    if (app?.onOrientationChange && screen) {
      try { app.onOrientationChange(screen, info) } catch (err) { console.error(`${MODULE_ID} | "${app.id}" onOrientationChange threw`, err) }
    }
    try {
      const Ev = (this.frameEl.ownerDocument.defaultView ?? window).CustomEvent
      screen?.dispatchEvent(new Ev('vtm-phone-orientation', { detail: info, bubbles: true }))
    } catch { /* old browser */ }
    Hooks.callAll(`${MODULE_ID}.orientation`, this, wide)
  }

  /** A quarter turn, with individual transform properties so a frame's own translate() is untouched. */
  V._animateRotate = function (wide) {
    const doc = this.frameEl.ownerDocument
    if (doc.body.classList.contains('vtmc-reduce-motion')) return
    if ((doc.defaultView ?? window).matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    if (typeof this.frameEl.animate !== 'function') return
    this.frameEl.animate([
      { rotate: wide ? '90deg' : '-90deg', scale: '0.72', opacity: 0.55 },
      { rotate: '0deg', scale: '1', opacity: 1 }
    ], { duration: 360, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' })
  }

  // ------------------------------------------------- state for re-renders

  /** Text fields and selects by position, plus focus and caret, for a re-render. */
  V._captureFields = function (screen) {
    const fields = [...screen.querySelectorAll('input, textarea, select, [contenteditable="true"]')]
    const active = screen.ownerDocument.activeElement
    return fields.map((el, i) => {
      const out = { i, key: el.name || el.dataset?.keep || el.className || el.tagName }
      if (el.isContentEditable) out.html = el.innerHTML
      else if (el.type === 'checkbox' || el.type === 'radio') out.checked = el.checked
      else if (el.type !== 'file') out.value = el.value
      if (el === active) {
        out.focus = true
        try { out.sel = [el.selectionStart, el.selectionEnd] } catch { /* not a text field */ }
      }
      return out
    })
  }

  V._restoreFields = function (screen, saved) {
    if (!saved?.length) return
    const fields = [...screen.querySelectorAll('input, textarea, select, [contenteditable="true"]')]
    for (const s of saved) {
      const el = fields[s.i]
      if (!el) continue
      const key = el.name || el.dataset?.keep || el.className || el.tagName
      if (key !== s.key) continue
      if ('html' in s) el.innerHTML = s.html
      else if ('checked' in s) el.checked = s.checked
      else if ('value' in s && el.value !== s.value) {
        el.value = s.value
        el.dispatchEvent(new (screen.ownerDocument.defaultView ?? window).Event('input', { bubbles: true }))
      }
      if (s.focus) {
        try { el.focus({ preventScroll: true }) } catch { el.focus() }
        if (s.sel && typeof el.setSelectionRange === 'function') { try { el.setSelectionRange(...s.sel) } catch { /* not a text field */ } }
      }
    }
  }

  V._captureAppState = function (app) {
    const screen = this.frameEl.querySelector('.vtm-phone-screen')
    if (!screen) return null
    let own = null
    try { own = app.saveState?.(screen) ?? null } catch (err) { console.error(`${MODULE_ID} | "${app.id}" saveState threw`, err) }
    return { scroll: this._captureScroll(screen), fields: this._captureFields(screen), own }
  }

  V._restoreAppState = function (app, saved) {
    if (!saved) return
    const screen = this.frameEl.querySelector('.vtm-phone-screen')
    if (!screen) return
    const win = this.frameEl.ownerDocument.defaultView ?? window
    win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
      this._restoreFields(screen, saved.fields)
      if (saved.own != null && app.restoreState) {
        try { app.restoreState(screen, saved.own) } catch (err) { console.error(`${MODULE_ID} | "${app.id}" restoreState threw`, err) }
      }
    }))
  }

  // ============================================================ the main frame

  /** Main phone, sideways: centred low on the screen, or where it was last dragged. */
  P._positionWideFrame = function () {
    const frame = this.frameEl
    if (!frame) return
    const { width, height } = wideSizeFor(this.getWideSizeKey())
    let saved = null
    try { saved = game.settings.get(MODULE_ID, 'widePosition') } catch { /* not registered */ }
    let left = Math.round((window.innerWidth - width) / 2)
    let top = Math.round(window.innerHeight - height - 64)
    if (saved && Number.isFinite(saved.cx) && Number.isFinite(saved.cy)) {
      left = Math.round(saved.cx * window.innerWidth - width / 2)
      top = Math.round(saved.cy * window.innerHeight - height / 2)
    }
    left = Math.min(Math.max(left, 8), window.innerWidth - width - 8)
    top = Math.min(Math.max(top, 8), window.innerHeight - height - 8)
    frame.style.width = `${width}px`
    frame.style.height = `${height}px`
    frame.style.setProperty('--vtm-wide-h', `${height}px`)
    frame.style.setProperty('--vtm-wide-k', (Math.max(1, height / 440)).toFixed(3))
    frame.style.left = `${left}px`
    frame.style.top = `${top}px`
  }

  /** Sideways main phone: drag it by its top bar; remembered per computer (centre, as a fraction of the window). */
  V._wireWideMainDrag = function () {
    if (this !== this.phone.mainView || !this.wide) return
    const handle = this.frameEl.querySelector('.vtm-phone-navbar, .vtm-phone-statusbar--home, .vtm-phone-statusbar')
    if (!handle || handle.dataset.wideDrag) return
    handle.dataset.wideDrag = '1'
    handle.classList.add('vtm-phone-drag-handle')
    handle.addEventListener('pointerdown', (event) => {
      if (!this.wide || event.button !== 0) return
      if (event.target.closest('button, input, select, textarea, a, .vtm-sys-hotspot')) return
      const frame = this.frameEl
      const startX = event.clientX
      const startY = event.clientY
      const rect = frame.getBoundingClientRect()
      let moved = false
      const onMove = (e) => {
        const dx = e.clientX - startX
        const dy = e.clientY - startY
        if (!moved && Math.hypot(dx, dy) < 4) return
        moved = true
        frame.style.left = `${Math.min(Math.max(rect.left + dx, 8 - rect.width * 0.6), window.innerWidth - rect.width * 0.4)}px`
        frame.style.top = `${Math.min(Math.max(rect.top + dy, 0), window.innerHeight - 60)}px`
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        if (!moved) return
        const r = frame.getBoundingClientRect()
        game.settings.set(MODULE_ID, 'widePosition', { cx: (r.left + r.width / 2) / window.innerWidth, cy: (r.top + r.height / 2) / window.innerHeight }).catch(() => {})
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })
  }

  /** The rotate button in the shell's window buttons (home screen and every app's top bar). */
  V._wireRotateButton = function () {
    this.frameEl.querySelectorAll('[data-action="phone-rotate"]').forEach(button => {
      if (!this.canRotate) { button.classList.add('hidden'); return }
      button.title = this.wide ? L('TurnUpright', 'Turn upright') : L('TurnSideways', 'Turn sideways (wide screen)')
      button.classList.toggle('is-wide', !!this.wide)
      if (button.dataset.wired) return
      button.dataset.wired = '1'
      button.addEventListener('click', (event) => { event.stopPropagation(); this.toggleOrientation() })
    })
  }

  /** After every render: keep the attribute, the app flag and the shell controls in step. */
  V._afterRenderWide = function () {
    if (this.wide) this.frameEl.dataset.orient = 'wide'
    this._syncAppWide()
    this._wireRotateButton()
    this._wireWideMainDrag()
  }
}
