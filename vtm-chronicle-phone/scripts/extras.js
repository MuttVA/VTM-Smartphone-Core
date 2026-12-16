/**
 * VtM Chronicle Suite — Phone 0.27 features, added onto the phone's own
 * classes: pictures (drop, paste, Photos, Camera), signal by scene and
 * "no service", buzzing phones on tokens, burner and seized phones, Live
 * Activities in the island, alarms and sunrise warnings, and haptic-style
 * feedback. Kept out of phone.js so the shell stays readable.
 */

import { esc, getDeviceState, reducedMotion } from './system-ui.js'
import { getSignal } from './device.js'
import * as media from './media.js'
import { captureTheater } from './theater.js'
import { L, LF, PHOTOS_APP_ID, CLOCK_APP_ID, durationLabel } from './widgets.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const MODULE_ID = 'vtm-chronicle-phone'
export const CAMERA_APP_ID = 'vtm-phone-camera'
const MAX_PHOTOS = 150
const MAX_EMBEDDED_PHOTOS = 20
const BUZZ_THROTTLE_MS = 8000
const BUZZ_FRESH_MS = 15000
const SNOOZE_MINUTES = 9
const SUNRISE_WARNINGS = [60, 15]
const HOUR = 3600000

const OWNER = () => CONST.DOCUMENT_OWNERSHIP_LEVELS?.OWNER ?? 3

function parseHHMM (text, fallback) {
  const m = String(text ?? '').match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return fallback
  return [Math.min(23, Number(m[1])), Math.min(59, Number(m[2]))]
}

function nextAt (from, [h, m]) {
  const d = new Date(from)
  d.setHours(h, m, 0, 0)
  if (d <= from) d.setDate(d.getDate() + 1)
  return d
}

/** The most recent time-of-day [h, m] at or before `at`. */
function lastAt (at, [h, m]) {
  const d = new Date(at)
  d.setHours(h, m, 0, 0)
  if (d > at) d.setDate(d.getDate() - 1)
  return d
}

/**
 * A photo of what's on the game canvas right now, as a 2D canvas (4:3,
 * centered on the view), or null if there's no scene to photograph.
 */
function captureCanvas (maxDimension) {
  try {
    const renderer = canvas?.app?.renderer
    if (!canvas?.ready || !renderer || !globalThis.PIXI) return null
    const w = renderer.screen.width
    const h = renderer.screen.height
    const resolution = Math.min(1, maxDimension / Math.max(w, h))
    const rt = PIXI.RenderTexture.create({ width: w, height: h, resolution })
    renderer.render(canvas.stage, { renderTexture: rt, clear: true })
    const full = renderer.extract.canvas(rt)
    rt.destroy(true)
    const fw = full.width
    const fh = full.height
    let cw = fw
    let ch = Math.round(fw * 3 / 4)
    if (ch > fh) { ch = fh; cw = Math.round(fh * 4 / 3) }
    const out = document.createElement('canvas')
    out.width = cw
    out.height = ch
    out.getContext('2d').drawImage(full, (fw - cw) / 2, (fh - ch) / 2, cw, ch, 0, 0, cw, ch)
    return out
  } catch (err) {
    console.warn(`${MODULE_ID} | camera capture failed`, err)
    return null
  }
}

export function installExtras (ChroniclePhone, PhoneView, { uiSound }) {
  const P = ChroniclePhone.prototype
  const V = PhoneView.prototype

  // ================================================================ time

  /** The phone's "now": chronicle time when the Calendar module runs it, else real time. */
  P.now = function () {
    const cal = game.modules.get('vtm-chronicle-phone-calendar')
    if (cal?.active && cal.api?.getCurrentDate) {
      try { return cal.api.getCurrentDate() } catch { /* fall through */ }
    }
    return new Date()
  }
  /**
   * 0.36.0: the chronicle's night hours, the one place the suite reads them from:
   * { wake: [h, m], dawn: [h, m], wakeText: 'HH:MM', dawnText: 'HH:MM' }. Kindred wake at `wake`
   * (the night starts; "dusk") and the sun is up at `dawn`.
   */
  P.nightHours = function () {
    let wake = [19, 0]; let dawn = [6, 0]
    try { wake = parseHHMM(game.settings.get(MODULE_ID, 'sunsetTime'), wake) } catch { /* not registered */ }
    try { dawn = parseHHMM(game.settings.get(MODULE_ID, 'sunriseTime'), dawn) } catch { /* not registered */ }
    const t = ([h, m]) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
    return { wake, dawn, wakeText: t(wake), dawnText: t(dawn) }
  }
  P.nextSunrise = function (from = this.now()) {
    return nextAt(from, this.nightHours().dawn)
  }
  P.nextSunset = function (from = this.now()) {
    return nextAt(from, this.nightHours().wake)
  }

  // ============================================================== pictures

  P.uploadImageFile = function (file) { return media.uploadImageFile(this, file) }
  P.acceptImageDrops = function (el, onImage, options = {}) { return media.acceptImageDrops(this, el, onImage, options) }
  /** The shared picker: recent Photos, Browse files, Camera, or drop/paste. Resolves a path or null. */
  P.pickImage = function (options = {}) { return media.openImagePicker(this, options.view ?? this._focusView(), options) }

  /** The view the player last touched (for pickers and pastes that don't say). */
  P._focusView = function () {
    const views = [...this._allViews()]
    if (this._lastView && views.includes(this._lastView) && this._lastView.system.frameVisible) return this._lastView
    return views.find(v => v.system.frameVisible) ?? this.mainView ?? null
  }

  P.getPhotos = function (identity = game.user) {
    return identity?.getFlag?.(MODULE_ID, 'photos') ?? []
  }
  P.addPhoto = async function (identity, src, { caption = '', from = null } = {}) {
    if (!identity || !src) return null
    const entry = { id: foundry.utils.randomID(), src, at: Date.now(), caption: String(caption ?? '').slice(0, 120), from }
    let embedded = 0
    const list = [entry, ...this.getPhotos(identity).filter(p => p.src !== src)]
      .filter(p => !String(p.src).startsWith('data:') || ++embedded <= MAX_EMBEDDED_PHOTOS)
      .slice(0, MAX_PHOTOS)
    await identity.setFlag(MODULE_ID, 'photos', list)
    this._refreshPhotoViews(identity)
    return entry
  }
  P.removePhoto = async function (identity, id) {
    await identity.setFlag(MODULE_ID, 'photos', this.getPhotos(identity).filter(p => p.id !== id))
    this._refreshPhotoViews(identity)
  }
  P.updatePhoto = async function (identity, id, patch) {
    await identity.setFlag(MODULE_ID, 'photos', this.getPhotos(identity).map(p => p.id === id ? { ...p, ...patch } : p))
  }
  /** GM (or anyone allowed): put a picture in someone's Photos and tell them. */
  P.sendPhoto = async function (user, src, { from = null, caption = '' } = {}) {
    if (!user || !src) return
    await this.addPhoto(user, src, { caption, from })
    await this.pushNotification({
      title: L('photos.NewPhoto', 'New photo'),
      body: from ? LF('photos.SharedBy', { name: from }, `Shared by ${from}`) : (caption || ''),
      icon: 'fa-solid fa-image',
      appId: PHOTOS_APP_ID
    }, user)
  }
  P._refreshPhotoViews = function (identity) {
    for (const view of this._allViews()) {
      if (view.customizationIdentity !== identity) continue
      if (view.mode === 'app' && [PHOTOS_APP_ID, CAMERA_APP_ID].includes(view.activeAppId)) Hooks.callAll(`${MODULE_ID}.photosChanged`, view)
      if (view.mode === 'home') view.refreshWidgets?.()
    }
  }

  P.canUseCamera = function () { return !!(this.theaterVisible?.() || (canvas?.ready && canvas.app?.renderer)) }
  /** Takes a picture of the scene as it looks on screen. Resolves the stored path (and keeps it in Photos when `save`). */
  P.capturePhoto = async function ({ view = null, save = true } = {}) {
    // Phone 0.28: while Mind's Theater is up, the camera sees the stage.
    const stage = captureTheater(1600)
    const shot = stage ?? captureCanvas(1600)
    if (!shot) {
      ui.notifications.warn(L('camera.NoScene', 'There is no scene to take a picture of.'))
      return null
    }
    const blob = await new Promise(resolve => shot.toBlob(resolve, 'image/webp', 0.9))
    if (!blob) return null
    const file = new File([blob], `photo-${Date.now()}.webp`, { type: 'image/webp' })
    const path = await media.uploadImageFile(this, file)
    const target = view ?? this._focusView()
    const caption = stage ? '' : (canvas?.scene?.navName || canvas?.scene?.name || '')
    if (path && save) await this.addPhoto(target?.customizationIdentity ?? game.user, path, { caption })
    return path
  }
  /** A small, fast preview for the Camera viewfinder (data URL), or null. */
  P.cameraPreview = function () {
    const shot = captureTheater(560) ?? captureCanvas(560)
    return shot ? shot.toDataURL('image/jpeg', 0.72) : null
  }

  /**
   * Phone-wide drop and paste: whatever on screen asked for pictures gets
   * it, else the open app's onImage, else it's saved to Photos.
   */
  V._wireImageRouting = function () {
    const frame = this.frameEl
    const doc = frame.ownerDocument
    frame.addEventListener('pointerdown', () => { this.phone._lastView = this }, true)
    frame.addEventListener('pointerenter', () => { this._hovered = true })
    frame.addEventListener('pointerleave', () => { this._hovered = false })

    let depth = 0
    let watchdog = null
    const usable = () => ['home', 'app'].includes(this.mode) && !this.isLocked
    // 0.35.1: the outline could stay stuck. A drop on an app's own drop
    // spot stops the event before it reaches the frame, and a drag that
    // ends elsewhere never says "leave". Clear it every way we can.
    const clearDrag = () => {
      depth = 0
      clearTimeout(watchdog)
      watchdog = null
      frame.classList.remove('is-image-dragging')
      frame.querySelectorAll('.is-image-target').forEach(el => el.classList.remove('is-image-target'))
    }
    frame.addEventListener('drop', clearDrag, true)
    frame.addEventListener('pointermove', () => { if (frame.classList.contains('is-image-dragging')) clearDrag() })
    doc.addEventListener('dragend', clearDrag, true)
    doc.addEventListener('drop', clearDrag, true)
    // Drag-over keeps coming while a drag sits on the phone (caught on the
    // way down, so an app's drop spot can't hide it); if it stops, the drag
    // went away without telling us.
    frame.addEventListener('dragover', () => {
      if (!frame.classList.contains('is-image-dragging')) return
      clearTimeout(watchdog)
      watchdog = setTimeout(clearDrag, 600)
    }, true)
    frame.addEventListener('dragenter', (event) => {
      if (!usable() || !media.mightHoldImage(event.dataTransfer)) return
      depth++
      const target = media.pasteTargetIn(frame, event.target)
      frame.dataset.dropHint = target?.dataset.vtmImageDrop && target.dataset.vtmImageDrop !== '1'
        ? target.dataset.vtmImageDrop
        : (this._appImageHint() ?? L('media.SaveToPhotos', 'Save to Photos'))
      frame.classList.add('is-image-dragging')
    })
    frame.addEventListener('dragleave', () => {
      depth = Math.max(0, depth - 1)
      if (!depth) frame.classList.remove('is-image-dragging')
    })
    frame.addEventListener('dragover', (event) => {
      if (!usable() || !media.mightHoldImage(event.dataTransfer)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    })
    frame.addEventListener('drop', async (event) => {
      depth = 0
      frame.classList.remove('is-image-dragging')
      if (event.vtmHandled || !usable()) return
      const found = await media.imageFromTransfer(event.dataTransfer)
      if (!found) return
      event.preventDefault()
      await this.routeImage(found, { hintEl: event.target, source: 'drop' })
    })

    this._unwireDrag = () => {
      doc.removeEventListener('dragend', clearDrag, true)
      doc.removeEventListener('drop', clearDrag, true)
    }

    const onPaste = async (event) => {
      if (event.defaultPrevented || !usable() || !this.system.frameVisible) return
      const active = doc.activeElement
      const focusedHere = active && frame.contains(active)
      if (!focusedHere && !this._hovered) return
      // A typed link pasted into a text box stays text.
      const typing = focusedHere && active.matches('input, textarea, [contenteditable="true"]')
      const cd = event.clipboardData
      const hasFile = [...(cd?.items ?? [])].some(i => i.kind === 'file' && i.type?.startsWith('image/'))
      if (typing && !hasFile) return
      const found = await media.peekClipboard(event)
      if (!found) return
      await this.routeImage(found, { hintEl: focusedHere ? active : null, source: 'paste' })
    }
    doc.addEventListener('paste', onPaste)
    this._unwirePaste = () => doc.removeEventListener('paste', onPaste)
  }

  V._appImageHint = function () {
    if (this.mode !== 'app') return null
    const app = this.phone.apps.get(this.activeAppId)
    if (!app?.onImage) return null
    return app.imageHint ? game.i18n.localize(app.imageHint) : L('media.AddHere', 'Add here')
  }

  /** Hands a dropped/pasted image to the right place. Returns the stored path. */
  V.routeImage = async function (found, { hintEl = null, source = 'drop' } = {}) {
    const frame = this.frameEl
    const target = media.pasteTargetIn(frame, hintEl)
    frame.classList.add('is-image-busy')
    let path
    try { path = typeof found === 'string' ? found : await media.storeTransferredImage(this.phone, found) } finally { frame.classList.remove('is-image-busy') }
    if (!path) return null
    if (target) {
      await media.handlerFor(target)?.(path, { source })
      return path
    }
    const app = this.mode === 'app' ? this.phone.apps.get(this.activeAppId) : null
    if (app?.onImage) {
      const contentEl = frame.querySelector('.vtm-phone-screen')
      const handled = await app.onImage(path, { view: this, contentEl, params: this.activeAppParams ?? {}, source })
      if (handled !== false) return path
    }
    await this.phone.addPhoto(this.customizationIdentity, path)
    this.system.showBanner({ id: foundry.utils.randomID(), title: L('media.SavedToPhotos', 'Saved to Photos'), body: '', icon: 'fa-solid fa-image', appId: PHOTOS_APP_ID, timestamp: Date.now() })
    uiSound('success')
    return path
  }

  // ======================================================== signal & service

  /** Bars a scene forces on everyone in it (null = no rule). */
  P.sceneSignal = function (user = game.user) {
    const scene = (user?.viewedScene && game.scenes?.get(user.viewedScene)) || (user?.id === game.user.id ? canvas?.scene : null)
    const v = scene?.getFlag?.(MODULE_ID, 'signal')
    return v === undefined || v === null || v === '' ? null : Math.max(0, Math.min(4, Number(v)))
  }
  P.setSceneSignal = async function (scene, bars) {
    if (!scene || !game.user.isGM) return
    if (bars === '' || bars === null || bars === undefined) await scene.unsetFlag(MODULE_ID, 'signal')
    else await scene.setFlag(MODULE_ID, 'signal', Math.max(0, Math.min(4, Number(bars))))
  }
  /** Whether a phone can reach the network: signal above zero, and (for your own) not in Airplane Mode. */
  P.hasService = function (user = game.user, identity = null) {
    if (!user) return true
    if (user.id === game.user.id && getDeviceState().airplane) return false
    return getSignal(this, identity ?? user, user) > 0
  }
  P._checkService = function () {
    const now = this.hasService(game.user)
    if (this._hadService === false && now) Hooks.callAll(`${MODULE_ID}.serviceRestored`)
    if (this._hadService !== undefined && this._hadService !== now) Hooks.callAll(`${MODULE_ID}.serviceChanged`, now)
    this._hadService = now
    for (const view of this._allViews()) view.system.sync()
  }

  // ================================================================ buzzing

  /**
   * Your phone goes off: the phone button shakes, and (unless Do Not
   * Disturb) everyone sees it buzz on your character's token.
   */
  P.buzz = async function (kind = 'notify', user = game.user) {
    if (!user) return
    const own = user.id === game.user.id
    if (!own && !game.user.isGM) return
    if (own && getDeviceState().dnd && kind !== 'alarm') return
    const now = Date.now()
    if (now - (this._lastBuzz ?? 0) < BUZZ_THROTTLE_MS) return
    this._lastBuzz = now
    if (own) this._shakeToggle()
    if (!game.settings.get(MODULE_ID, 'showBuzzOnTokens')) return
    await user.setFlag(MODULE_ID, 'buzz', { at: now, kind, silent: own ? !!getDeviceState().silent : false })
  }
  P._shakeToggle = function () {
    const el = this.toggleEl
    if (!el || reducedMotion()) return
    el.animate?.([
      { transform: 'translateX(0)' }, { transform: 'translateX(-3px) rotate(-6deg)' }, { transform: 'translateX(3px) rotate(6deg)' },
      { transform: 'translateX(-3px) rotate(-5deg)' }, { transform: 'translateX(3px) rotate(5deg)' }, { transform: 'translateX(0)' }
    ], { duration: 520, iterations: 2 })
  }
  P._onBuzz = function (user) {
    const b = user.getFlag(MODULE_ID, 'buzz')
    if (!b || Date.now() - b.at > BUZZ_FRESH_MS) return
    if (!canvas?.ready || !game.settings.get(MODULE_ID, 'showBuzzOnTokens')) return
    const actor = user.character
    const tokens = actor?.getActiveTokens?.(true) ?? []
    const text = b.kind === 'call'
      ? (b.silent ? L('buzz.CallSilent', '📳 bzzz… bzzz…') : L('buzz.Call', '📞 ring ring'))
      : b.kind === 'alarm' ? L('buzz.Alarm', '⏰ beep beep') : (b.silent ? L('buzz.Silent', '📳 bzzt') : L('buzz.Notify', '🔔 ding'))
    for (const token of tokens) {
      if (!token?.visible) continue
      try {
        canvas.interface?.createScrollingText?.(token.center, text, {
          anchor: CONST.TEXT_ANCHOR_POINTS?.TOP,
          direction: CONST.TEXT_ANCHOR_POINTS?.TOP,
          distance: (token.h ?? 100) * 0.7,
          fontSize: 26,
          fill: '#ffffff',
          stroke: 0x000000,
          strokeThickness: 4,
          jitter: 0.25,
          duration: 1800
        })
      } catch (err) { console.warn(`${MODULE_ID} | buzz text failed`, err) }
    }
  }

  // ========================================================= seized phones

  P.isSeized = function (identity) { return !!identity?.getFlag?.(MODULE_ID, 'seized') }
  P.setSeized = async function (identity, on) {
    if (!game.user.isGM || !identity) return
    if (on) await identity.setFlag(MODULE_ID, 'seized', true)
    else await identity.unsetFlag(MODULE_ID, 'seized')
  }

  // ========================================================= burner phones

  /** The player holding an NPC/burner phone, or null. */
  P.heldBy = function (actorId) {
    return game.actors.get(actorId)?.getFlag(MODULE_ID, 'heldBy') ?? null
  }
  P.myHeldPhones = function () {
    return [
      ...chronicleActors().filter(a => a.getFlag(MODULE_ID, 'heldBy') === game.user.id),
      ...(this.burners?.({ includeDead: false }) ?? []).filter(b => b.heldBy === game.user.id)
    ]
  }
  P.isHeldByPlayer = function (actorId) {
    const holder = this.heldBy(actorId)
    return !!holder && !!game.users.get(holder) && !game.users.get(holder).isGM
  }
  /** GM: give a phone (an NPC/burner Actor) to a player, or take it back (userId null). */
  P.handPhone = async function (actorId, userId = null) {
    if (!game.user.isGM) return
    const actor = game.actors.get(actorId)
    if (!actor) return
    // Burners (0.29) aren't Actors: no permissions to juggle, just who has it.
    if (actor.isBurner) {
      if (userId) await actor.setFlag(MODULE_ID, 'heldBy', userId)
      else await actor.unsetFlag(MODULE_ID, 'heldBy')
      return
    }
    const prev = actor.getFlag(MODULE_ID, 'heldBy')
    const update = {}
    if (prev && prev !== userId) {
      const prevLevel = actor.getFlag(MODULE_ID, 'heldPrevLevel')
      update[`ownership.${prev}`] = prevLevel ?? CONST.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0
    }
    if (userId) {
      update[`flags.${MODULE_ID}.heldBy`] = userId
      update[`flags.${MODULE_ID}.heldPrevLevel`] = actor.ownership?.[userId] ?? (CONST.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0)
      update[`ownership.${userId}`] = OWNER()
    } else {
      update[`flags.${MODULE_ID}.-=heldBy`] = null
      update[`flags.${MODULE_ID}.-=heldPrevLevel`] = null
    }
    await actor.update(update)
    if (userId) await this.addToNpcRoster(actorId)
  }
  /** GM: smash it. The holder loses it and it stays dead. */
  P.destroyPhone = async function (actorId) {
    if (!game.user.isGM) return
    const actor = game.actors.get(actorId)
    if (!actor) return
    if (actor.isBurner) {
      // One write: dropped, cracked, flat and dead.
      await actor.update({
        [`flags.${MODULE_ID}.-=heldBy`]: null,
        [`flags.${MODULE_ID}.customization`]: { ...this.getCustomization(actor), finish: 'cracked' },
        [`flags.${MODULE_ID}.battery`]: { level: 0, charging: false }
      })
      await game.journal.find(j => j.getFlag(MODULE_ID, 'burnerStore'))?.update({ [`flags.${MODULE_ID}.burners.${actorId}.dead`]: true })
      this._secondaryFrames?.get(`npc-${actorId}`)?.view?.close?.()
      return
    }
    await this.handPhone(actorId, null)
    await actor.setFlag(MODULE_ID, 'customization', { ...this.getCustomization(actor), finish: 'cracked' })
    await this.setBattery(actor, { level: 0, charging: false })
  }
  /** Open a phone you've been handed (a second phone on screen). */
  P.openHeldPhone = async function (actorId, { appId = null, params = null } = {}) {
    const actor = game.actors.get(actorId)
    if (!actor) return null
    if (!game.user.isGM && this.heldBy(actorId) !== game.user.id) return null
    const view = this._openSecondaryFrame(`npc-${actorId}`, { npcActorId: actorId, themeUser: actor, label: actor.name })
    if (appId && this.apps.has(appId)) await view.openApp(appId, params)
    else await view.goHome()
    return view
  }
  /** Small extra buttons beside your phone button, one per phone you're holding. */
  P._renderHeldToggles = function () {
    if (!this.toggleEl) return
    const held = game.user.isGM ? [] : this.myHeldPhones()
    this._heldToggles ??= new Map()
    for (const [id, el] of this._heldToggles) {
      if (!held.some(a => a.id === id)) { el.remove(); this._heldToggles.delete(id) }
    }
    for (const actor of held) {
      if (this._heldToggles.has(actor.id)) continue
      const el = document.createElement('button')
      el.type = 'button'
      el.className = 'vtm-phone-burner-toggle'
      el.title = actor.name
      el.innerHTML = '<i class="fa-solid fa-mobile-retro"></i>'
      el.addEventListener('click', () => {
        const open = this._secondaryFrames.get(`npc-${actor.id}`)
        if (open && !open.frameEl.classList.contains('hidden')) open.view.close()
        else this.openHeldPhone(actor.id)
      })
      document.body.appendChild(el)
      this._heldToggles.set(actor.id, el)
    }
    // Close any held phone that's been taken back.
    for (const [key, { view }] of this._secondaryFrames) {
      if (!key.startsWith('npc-') || game.user.isGM) continue
      if (this.heldBy(key.slice(4)) !== game.user.id) view.close()
    }
    this._layoutHeldToggles()
  }
  P._layoutHeldToggles = function () {
    if (!this._heldToggles?.size || !this.toggleEl) return
    const t = this.toggleEl.getBoundingClientRect()
    let i = 0
    for (const el of this._heldToggles.values()) {
      el.style.left = `${Math.round(t.right + 6)}px`
      el.style.top = `${Math.round(t.top + i * 38)}px`
      el.style.display = this.toggleEl.style.display
      i++
    }
  }

  // ======================================================= Live Activities

  /**
   * Show something live in the island: a call timer, a countdown. `data`:
   * { icon, label, color, startedAt?, endsAt?, appId?, params? }.
   */
  P.setActivity = function (id, data = {}) {
    this._activities ??= new Map()
    this._activities.set(id, { ...data, id })
    this._syncActivities()
  }
  P.clearActivity = function (id) {
    if (!this._activities?.delete(id)) return
    this._syncActivities()
  }
  P.getActivities = function () { return [...(this._activities?.values() ?? [])] }
  P._syncActivities = function () {
    for (const view of this._allViews()) view.system.renderIsland?.()
    const live = this.getActivities().length > 0
    if (live && !this._activityTimer) this._activityTimer = setInterval(() => { for (const view of this._allViews()) view.system.renderIsland?.(true) }, 1000)
    if (!live && this._activityTimer) { clearInterval(this._activityTimer); this._activityTimer = null }
  }
  P.activityText = function (a) {
    const fmt = (ms) => {
      const s = Math.max(0, Math.round(ms / 1000))
      const h = Math.floor(s / 3600)
      const m = Math.floor((s % 3600) / 60)
      const sec = String(s % 60).padStart(2, '0')
      return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
    }
    if (a.endsAt) return fmt(a.endsAt - Date.now())
    if (a.startedAt) return fmt(Date.now() - a.startedAt)
    return a.text ?? ''
  }

  // ======================================================== haptic feel

  /** A tiny press bump (or an error shake) on an element, like a phone's haptics. */
  P.haptic = function (el, kind = 'tap') {
    if (!el?.animate || reducedMotion()) return
    if (kind === 'error') {
      el.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(6px)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(0)' }], { duration: 360 })
      return
    }
    el.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.93)' }, { transform: 'scale(1)' }], { duration: 150, easing: 'ease-out' })
  }
  V._wireHaptics = function () {
    const sel = '.vtm-cc-tile, .vtm-cc-toggle, .vtm-cc button, .vtm-lock-keypad button, .vtm-lock-shortcut, .vtm-calls-keypad-grid button, .vtm-calls-circle-btn, .vtm-customize-chip, .vtm-customize-swatch, .vtm-clock-btn, .vtm-camera-shutter'
    this.frameEl.addEventListener('pointerdown', (event) => {
      const el = event.target.closest(sel)
      if (el) this.phone.haptic(el)
    })
  }

  // ================================================== alarms & sunrise

  P.getAlarms = function (identity = game.user) { return identity?.getFlag?.(MODULE_ID, 'alarms') ?? [] }
  P.setAlarms = async function (identity, alarms) { await identity.setFlag(MODULE_ID, 'alarms', alarms) }
  P.nextAlarm = function (identity = game.user) {
    const now = this.now()
    let best = null
    for (const a of this.getAlarms(identity)) {
      if (!a.on) continue
      const at = nextAt(now, parseHHMM(a.time, [7, 0]))
      if (!best || at < best.at) best = { ...a, at }
    }
    return best
  }

  /** Runs every tick on a player's own client: alarms going off, and dawn coming. */
  P._tickTime = function () {
    if (game.user.isGM) return
    const now = this.now()
    const prev = this._lastPhoneTime
    this._lastPhoneTime = now
    if (!prev || now <= prev) return
    // A jump of more than a day (the GM skipping ahead) shouldn't fire a pile of old alarms.
    if (now - prev > 26 * HOUR) return

    const alarms = this.getAlarms(game.user)
    let changed = false
    for (const alarm of alarms) {
      if (!alarm.on) continue
      const at = lastAt(now, parseHHMM(alarm.time, [7, 0]))
      const snoozed = alarm.snoozeUntil && alarm.snoozeUntil > prev.getTime() && alarm.snoozeUntil <= now.getTime()
      if ((at > prev && at <= now) || snoozed) {
        if (snoozed) { alarm.snoozeUntil = null; changed = true }
        this._fireAlarm(alarm)
        if (alarm.once && !snoozed) { alarm.on = false; changed = true }
      }
    }
    if (changed) this.setAlarms(game.user, alarms)

    // 0.36.0: the Calendar app sends the dawn warnings when it's on (calendar api.dawnWarnings).
    const calendarWarns = !!game.modules.get('vtm-chronicle-phone-calendar')?.api?.dawnWarnings
    if (!calendarWarns && game.settings.get(MODULE_ID, 'sunriseWarnings') && game.user.character) {
      const sunriseTime = this.nightHours().dawn
      const sunrise = nextAt(prev, sunriseTime)
      for (const minutes of SUNRISE_WARNINGS) {
        const mark = new Date(sunrise.getTime() - minutes * 60000)
        if (mark > prev && mark <= now) {
          this.pushNotification({
            title: L('clock.SunriseSoon', 'Sunrise is coming'),
            body: LF('clock.SunriseIn', { time: durationLabel(minutes * 60000) }, `Sunrise in ${durationLabel(minutes * 60000)}.`),
            icon: 'fa-solid fa-sun',
            appId: CLOCK_APP_ID
          })
          uiSound('alert')
        }
      }
    }
  }

  P._fireAlarm = function (alarm) {
    uiSound('alert')
    this.buzz('alarm')
    this.pushNotification({ title: alarm.label || L('clock.Alarm', 'Alarm'), body: alarm.time, icon: 'fa-solid fa-bell', appId: CLOCK_APP_ID })
    const views = [...this._allViews()].filter(v => v.isOwnView && v.system.frameVisible)
    for (const view of views) view.showAlarmOverlay(alarm)
    if (!views.length && this.toggleEl) this._shakeToggle()
  }
  P.snoozeAlarm = async function (alarmId) {
    const alarms = this.getAlarms(game.user)
    const alarm = alarms.find(a => a.id === alarmId)
    if (!alarm) return
    alarm.snoozeUntil = this.now().getTime() + SNOOZE_MINUTES * 60000
    await this.setAlarms(game.user, alarms)
  }

  V.showAlarmOverlay = function (alarm) {
    this.frameEl.querySelector('.vtm-alarm-overlay')?.remove()
    const el = this.frameEl.ownerDocument.createElement('div')
    el.className = 'vtm-alarm-overlay'
    el.innerHTML = `
      <div class="vtm-alarm-time">${esc(this._clockText())}</div>
      <div class="vtm-alarm-label"><i class="fa-solid fa-bell"></i> ${esc(alarm.label || L('clock.Alarm', 'Alarm'))}</div>
      <div class="vtm-alarm-actions">
        <button type="button" data-act="snooze">${esc(L('clock.Snooze', 'Snooze'))}</button>
        <button type="button" data-act="stop">${esc(L('clock.Stop', 'Stop'))}</button>
      </div>`
    this.frameEl.appendChild(el)
    const close = () => el.remove()
    el.querySelector('[data-act="stop"]').addEventListener('click', close)
    el.querySelector('[data-act="snooze"]').addEventListener('click', () => { this.phone.snoozeAlarm(alarm.id); close() })
    setTimeout(close, 60000)
  }

  // ===================================================== seized screen

  /** A seized phone shows "No SIM" to its owner until the GM gives it back. Returns true if shown. */
  V._renderIfSeized = function () {
    if (!this.isOwnView || !this.phone.isSeized(this.customizationIdentity)) return false
    this.activeAppId = null
    this.isLocked = true
    this._setHTML(`
      <div class="vtm-dead vtm-seized">
        <button type="button" class="vtm-phone-icon-btn vtm-lock-close" data-action="phone-close" title="Close"><i class="fa-solid fa-xmark"></i></button>
        <div class="vtm-seized-icon"><i class="fa-solid fa-sim-card"></i></div>
        <div class="vtm-seized-title">${esc(L('seized.Title', 'No SIM'))}</div>
        <div class="vtm-seized-body">${esc(L('seized.Body', "This phone isn't in your hands right now."))}</div>
      </div>`, 'dead')
    this.frameEl.querySelector('[data-action="phone-close"]')?.addEventListener('click', () => this.close())
    return true
  }
}
