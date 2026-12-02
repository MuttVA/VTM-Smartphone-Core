/**
 * Phone 0.33: moving the phone around.
 *
 * Before this the main phone only moved by dragging the round phone button
 * (upright) or the top bar (sideways), and the top bar was mostly buttons.
 * Now every phone frame, upright or sideways, moves by:
 *   - the top strip (the status row: time, notch, battery), anywhere that
 *     isn't a button,
 *   - the metal rim around the phone,
 *   - holding Alt and dragging anywhere on it.
 * Hovering a grab spot shows a grab cursor and a small grip line at the top.
 * Double-clicking the top strip puts the main phone back in its usual place.
 *
 * The main phone remembers where it was dropped on this computer, upright
 * and sideways separately. Dragging the round phone button docks the upright
 * phone back beside the button, as it was before.
 */

const MODULE_ID = 'vtm-chronicle-phone'
const THRESHOLD = 4
// Anything a press should still reach.
const INTERACTIVE = 'button, a, input, select, textarea, label, [contenteditable=""], [contenteditable="true"], [data-action], [role="button"], .vtm-sys-hotspot, .vtm-ncard'
// Bars that are top strips in every layout.
const BARS = '.vtm-phone-sysbar, .vtm-lock-sysbar, .vtm-phone-statusbar, .vtm-phone-navbar'

const getSetting = (key) => { try { return game.settings.get(MODULE_ID, key) } catch { return null } }
const setSetting = (key, value) => { try { return game.settings.set(MODULE_ID, key, value)?.catch?.(() => {}) } catch { return null } }

export function installMove (ChroniclePhone, PhoneView) {
  const P = ChroniclePhone.prototype
  const V = PhoneView.prototype

  P.registerMoveSettings = function () {
    game.settings.register(MODULE_ID, 'uprightPosition', {
      scope: 'client', config: false, type: Object, default: null
    })
  }

  // Upright main phone: where it was dropped, else beside the phone button (as before).
  const basePosition = P._positionFrame
  P._positionFrame = function () {
    if (this.mainView?.wide) return basePosition.call(this)
    const saved = getSetting('uprightPosition')
    if (!saved || !Number.isFinite(saved.cx) || !Number.isFinite(saved.cy)) return basePosition.call(this)
    const width = Math.min(300, window.innerWidth - 16)
    const height = Math.min(640, window.innerHeight - 40)
    const left = Math.round(saved.cx * window.innerWidth - width / 2)
    const top = Math.round(saved.cy * window.innerHeight - height / 2)
    Object.assign(this.frameEl.style, {
      width: `${width}px`,
      height: `${height}px`,
      left: `${Math.min(Math.max(left, 8), window.innerWidth - width - 8)}px`,
      top: `${Math.min(Math.max(top, 8), window.innerHeight - height - 8)}px`
    })
  }

  /** Forget where the main phone was dropped (this orientation, or both) and put it back. */
  P.resetPhonePosition = async function (which = null) {
    const wide = !!this.mainView?.wide
    if (which !== 'wide' && (which || !wide)) await setSetting('uprightPosition', null)
    if (which !== 'upright' && (which || wide)) await setSetting('widePosition', null)
    if (this.isOpen) this._positionFrame()
  }

  /** The upright phone follows the phone button again (called when the button is dragged). */
  P._dockToButton = function () {
    if (getSetting('uprightPosition')) setSetting('uprightPosition', null)
  }

  /** True when a press at this point should move the phone rather than reach the phone. */
  V._isGrabSpot = function (event) {
    const frame = this.frameEl
    if (!this._canMove()) return false
    if (event.altKey) return true
    const target = event.target
    if (!(target instanceof Element) || !frame.contains(target)) return false
    if (target === frame) return true
    if (target.closest(INTERACTIVE)) return false
    const rect = frame.getBoundingClientRect()
    const strip = this.wide ? (frame.dataset.wideSize === 'huge' ? 40 : 34) : 28
    if (event.clientY - rect.top < strip) return true
    return !!target.closest(BARS)
  }

  V._canMove = function () {
    if (this.frameEl.classList.contains('vtm-phone-frame-popup')) return false
    return this === this.phone.mainView || !!this.draggableFrame
  }

  /** Wired once per frame element (frames keep their element across renders). */
  V._wireMove = function () {
    const frame = this.frameEl
    if (!frame || frame.dataset.moveWired) return
    frame.dataset.moveWired = '1'
    const win = frame.ownerDocument.defaultView ?? window

    // Hover: the grab cursor and the grip line show where the phone can be held.
    frame.addEventListener('pointermove', (event) => {
      if (event.buttons) return
      frame.classList.toggle('vtm-can-grab', this._isGrabSpot(event))
    })
    frame.addEventListener('pointerleave', () => frame.classList.remove('vtm-can-grab'))

    frame.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this._isGrabSpot(event)) return
      // The phone's own gestures (swipe to unlock, back edge) don't start under a grab.
      event.stopPropagation()
      event.preventDefault()
      const startX = event.clientX
      const startY = event.clientY
      const rect = frame.getBoundingClientRect()
      let moved = false
      const onMove = (e) => {
        const dx = e.clientX - startX
        const dy = e.clientY - startY
        if (!moved) {
          if (Math.hypot(dx, dy) < THRESHOLD) return
          moved = true
          frame.classList.add('vtm-is-moving')
          // Secondary frames start centred with a transform; switch to plain coordinates.
          frame.style.transform = 'none'
        }
        // Keep a good piece of the phone on screen so it can always be grabbed back.
        const keep = Math.min(120, rect.width / 2)
        frame.style.left = `${Math.round(Math.min(Math.max(rect.left + dx, keep - rect.width), win.innerWidth - keep))}px`
        frame.style.top = `${Math.round(Math.min(Math.max(rect.top + dy, 0), win.innerHeight - 60))}px`
      }
      const onUp = () => {
        win.removeEventListener('pointermove', onMove)
        win.removeEventListener('pointerup', onUp)
        win.removeEventListener('pointercancel', onUp)
        frame.classList.remove('vtm-is-moving')
        if (!moved) return
        // The press ended a drag, not a tap: don't let it click what's underneath.
        const swallow = (e) => { e.stopPropagation(); e.preventDefault() }
        frame.addEventListener('click', swallow, { capture: true, once: true })
        setTimeout(() => frame.removeEventListener('click', swallow, { capture: true }), 60)
        if (this !== this.phone.mainView) return
        const r = frame.getBoundingClientRect()
        const spot = { cx: (r.left + r.width / 2) / win.innerWidth, cy: (r.top + r.height / 2) / win.innerHeight }
        setSetting(this.wide ? 'widePosition' : 'uprightPosition', spot)
      }
      win.addEventListener('pointermove', onMove)
      win.addEventListener('pointerup', onUp)
      win.addEventListener('pointercancel', onUp)
    }, true)

    // Double-click the top strip: back to the usual place.
    frame.addEventListener('dblclick', (event) => {
      if (event.altKey || this !== this.phone.mainView || !this._isGrabSpot(event)) return
      event.stopPropagation()
      this.phone.resetPhonePosition(this.wide ? 'wide' : 'upright')
    }, true)
  }

  /** After every render: the grip line is a real element, so put it back. */
  V._afterRenderMove = function () {
    if (!this._canMove()) return
    this._wireMove()
    if (!this.frameEl.querySelector(':scope > .vtm-phone-grip')) {
      const grip = this.frameEl.ownerDocument.createElement('div')
      grip.className = 'vtm-phone-grip'
      grip.setAttribute('aria-hidden', 'true')
      this.frameEl.append(grip)
    }
  }
}
