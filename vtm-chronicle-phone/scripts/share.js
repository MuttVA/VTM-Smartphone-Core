/**
 * VtM Chronicle Suite — Phone 0.30: screenshots, Show Screen, Find My
 * (location sharing) and the SOS panic button.
 *
 * All four live in the Control Center as one extra row of tiles.
 *
 * - Screenshot: draws the phone's screen into a picture (html2canvas,
 *   bundled in lib/html2canvas, MIT) and saves it in Photos.
 * - Show Screen: the same picture, held out to chosen players. It appears
 *   on their screens as a floating card.
 * - Find My: where a character is. The GM pins a scene to a real place on
 *   Maps, and everyone with a token in that scene is "there"; a player can
 *   also tap "I'm here" on Maps. Players choose to share it with the table.
 *   The GM sees every phone that isn't in airplane mode, dead or seized.
 * - SOS: an alarm on every other screen with your location, until you
 *   cancel it.
 *
 * Users can only write their own User flags, so each feature is a flag on
 * the sender (showing, sos, here, shareLocation, airplane) that every
 * other client watches.
 */

import { getDeviceState, esc } from './system-ui.js'
import { getBattery } from './device.js'
import { L } from './widgets.js'

const MODULE_ID = 'vtm-chronicle-phone'
const MAP_APP_ID = 'vtm-chronicle-phone-map'
const PHOTOS_APP_ID = 'vtm-phone-photos'
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms))

// --------------------------------------------------------------- capture

let html2canvasPromise = null
function loadHtml2canvas () {
  if (window.html2canvas) return Promise.resolve(window.html2canvas)
  html2canvasPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    const file = `modules/${MODULE_ID}/lib/html2canvas/html2canvas.min.js`
    script.src = foundry.utils.getRoute?.(file) ?? file
    script.onload = () => window.html2canvas ? resolve(window.html2canvas) : reject(new Error('html2canvas did not load'))
    script.onerror = () => { html2canvasPromise = null; reject(new Error('html2canvas failed to load')) }
    document.head.appendChild(script)
  })
  return html2canvasPromise
}

const SKIP_IN_CAPTURE = ['vtm-sys-sheet', 'vtm-sys-dim', 'vtm-sys-edge', 'vtm-sys-banners', 'vtm-shot-flash', 'vtm-shot-thumb']

/** The phone's screen (not its body) as a canvas, or null. */
export async function captureScreen (view) {
  const frame = view?.frameEl
  if (!frame) return null
  let h2c
  try { h2c = await loadHtml2canvas() } catch (err) {
    console.error(`${MODULE_ID} | screenshot library missing`, err)
    ui.notifications?.error(L('share.NoCapture', 'Screenshots aren\'t available (a file is missing). Re-copy the phone module.'))
    return null
  }
  const style = getComputedStyle(frame)
  const px = (v) => parseFloat(v) || 0
  const inset = {
    top: px(style.paddingTop) + px(style.borderTopWidth),
    left: px(style.paddingLeft) + px(style.borderLeftWidth),
    right: px(style.paddingRight) + px(style.borderRightWidth),
    bottom: px(style.paddingBottom) + px(style.borderBottomWidth)
  }
  const scale = 2
  const full = await h2c(frame, {
    backgroundColor: '#000',
    scale,
    logging: false,
    useCORS: true,
    ignoreElements: (el) => SKIP_IN_CAPTURE.some(c => el.classList?.contains(c)),
    // The frame is centered with a transform; render the copy in place.
    onclone: (doc) => {
      doc.querySelector('[data-vtm-shot="1"]')?.style.setProperty('transform', 'none')
      // html2canvas draws blurred box-shadows as dark slabs over the screen, and the glass/bezel overlay badly, so leave them out.
      const style = doc.createElement('style')
      style.textContent = '[data-vtm-shot="1"]::after, [data-vtm-shot="1"]::before { display: none !important; } [data-vtm-shot="1"], [data-vtm-shot="1"] * { box-shadow: none !important; animation: none !important; transition: none !important; }'
      doc.head.appendChild(style)
    }
  }).catch(err => { console.error(`${MODULE_ID} | screenshot failed`, err); return null })
  if (!full) return null
  const w = Math.max(1, Math.round((frame.offsetWidth - inset.left - inset.right) * scale))
  const h = Math.max(1, Math.round((frame.offsetHeight - inset.top - inset.bottom) * scale))
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  out.getContext('2d').drawImage(full, Math.round(inset.left * scale), Math.round(inset.top * scale), w, h, 0, 0, w, h)
  return out
}

function canvasToFile (canvas, name) {
  return new Promise((resolve) => canvas.toBlob(blob => resolve(blob ? new File([blob], name, { type: 'image/png' }) : null), 'image/png'))
}

function flash (view) {
  const el = document.createElement('div')
  el.className = 'vtm-shot-flash'
  view.frameEl.appendChild(el)
  setTimeout(() => el.remove(), 420)
}

function showThumb (phone, view, src) {
  view.frameEl.querySelector('.vtm-shot-thumb')?.remove()
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'vtm-shot-thumb'
  el.title = L('share.OpenPhotos', 'Open in Photos')
  el.innerHTML = `<img src="${esc(src)}" alt="">`
  el.addEventListener('click', (event) => {
    event.stopPropagation()
    el.remove()
    if (phone.apps.has(PHOTOS_APP_ID)) view.openApp(PHOTOS_APP_ID)
  })
  view.frameEl.appendChild(el)
  setTimeout(() => el.remove(), 4000)
}

/** Capture after the Control Center has slid away. */
async function captureClean (view) {
  view.system?.closeSheet?.()
  await wait(480)
  view.frameEl.dataset.vtmShot = '1'
  try { return await captureScreen(view) } finally { delete view.frameEl.dataset.vtmShot }
}

// ------------------------------------------------------------- overlays

function bodyCard (className, html) {
  const el = document.createElement('div')
  el.className = className
  el.innerHTML = html
  document.body.appendChild(el)
  return el
}

/** A small sheet over a phone, outside its re-rendered DOM. */
function phoneSheet (view, html) {
  document.querySelector('.vtm-share-sheet')?.remove()
  const rect = view.frameEl.getBoundingClientRect()
  const el = bodyCard('vtm-share-sheet', html)
  el.style.left = `${Math.round(rect.left + rect.width / 2)}px`
  el.style.top = `${Math.round(rect.top + rect.height / 2)}px`
  el.style.width = `${Math.round(Math.min(rect.width - 24, 280))}px`
  el.querySelector('[data-share="cancel"]')?.addEventListener('click', () => el.remove())
  return el
}

const playersExceptMe = () => game.users.filter(u => u.id !== game.user.id && !u.isGM)
const characterName = (user) => user?.character?.name ?? user?.name ?? ''

// ------------------------------------------------------------- install

export function installShare (ChroniclePhone, { uiSound = () => {} } = {}) {
  const P = ChroniclePhone.prototype

  // ---------------------------------------------------------- screenshot

  P.takeScreenshot = async function (view = this._focusView?.()) {
    if (!view) return null
    const canvas = await captureClean(view)
    if (!canvas) return null
    flash(view)
    uiSound('success')
    const file = await canvasToFile(canvas, 'screenshot.png')
    const path = file ? await this.uploadImageFile(file) : null
    if (!path) return null
    await this.addPhoto(view.customizationIdentity, path, { caption: L('share.Screenshot', 'Screenshot') })
    showThumb(this, view, path)
    return path
  }

  // ---------------------------------------------------------- show screen

  P.showScreen = async function (view = this._focusView?.()) {
    if (!view) return
    const canvas = await captureClean(view)
    if (!canvas) return
    const preview = canvas.toDataURL('image/jpeg', 0.7)
    const people = [...playersExceptMe(), ...game.users.filter(u => u.isGM && u.id !== game.user.id && u.active)]
    const sheet = phoneSheet(view, `
      <div class="vtm-share-title">${esc(L('share.ShowTo', 'Show your screen to…'))}</div>
      <img class="vtm-share-preview" src="${preview}" alt="">
      <div class="vtm-share-choices">
        <button type="button" class="is-primary" data-to="all"><i class="fa-solid fa-users"></i> ${esc(L('share.Everyone', 'Everyone at the table'))}</button>
        ${people.map(u => `<button type="button" data-to="${esc(u.id)}">${esc(u.isGM ? `${u.name} (GM)` : characterName(u))}</button>`).join('')}
      </div>
      <button type="button" class="vtm-share-cancel" data-share="cancel">${esc(L('share.Cancel', 'Cancel'))}</button>`)
    sheet.querySelectorAll('[data-to]').forEach(button => {
      button.addEventListener('click', async () => {
        sheet.remove()
        const file = await canvasToFile(canvas, 'shown-screen.png')
        const src = file ? await this.uploadImageFile(file) : null
        if (!src) return
        const to = button.dataset.to === 'all' ? 'all' : [button.dataset.to]
        await game.user.setFlag(MODULE_ID, 'showing', { id: foundry.utils.randomID(), src, to, at: Date.now(), name: characterName(game.user) })
        ui.notifications?.info(L('share.Shown', 'Your screen is showing.'))
      })
    })
  }

  P._onShowing = function (user) {
    if (user.id === game.user.id) return
    const showing = user.getFlag(MODULE_ID, 'showing')
    if (!showing?.src || Date.now() - (showing.at ?? 0) > 5 * 60 * 1000) return
    const forMe = showing.to === 'all' || (Array.isArray(showing.to) && showing.to.includes(game.user.id))
    if (!forMe) return
    document.querySelector(`.vtm-shown-screen[data-user-id="${user.id}"]`)?.remove()
    const card = bodyCard('vtm-shown-screen', `
      <div class="vtm-shown-head">
        <i class="fa-solid fa-mobile-screen"></i>
        <span>${esc(L('share.IsShowing', '{name} is showing you their phone').replace('{name}', showing.name || user.name))}</span>
        <button type="button" data-action="close" title="${esc(L('share.Close', 'Close'))}"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <img src="${esc(showing.src)}" alt="">`)
    card.dataset.userId = user.id
    card.querySelector('[data-action="close"]').addEventListener('click', () => card.remove())
    uiSound('open')
  }

  // ------------------------------------------------------------ location

  /** Where a player's character is: the newer of "I'm here" and their token's scene pin. */
  P.getLocation = function (user) {
    if (!user) return null
    const here = user.getFlag(MODULE_ID, 'here')
    let scenePin = null
    const actorId = user.character?.id
    if (actorId && game.scenes) {
      const scenes = game.scenes.filter?.(s => s.getFlag?.(MODULE_ID, 'mapLocation') && s.tokens?.some?.(t => t.actorId === actorId)) ?? []
      const scene = scenes.find(s => s.active) ?? scenes[0]
      if (scene) scenePin = { ...scene.getFlag(MODULE_ID, 'mapLocation'), source: 'scene' }
    }
    const pick = !here ? scenePin : !scenePin ? here : ((here.at ?? 0) >= (scenePin.at ?? 0) ? here : scenePin)
    return pick && Number.isFinite(pick.lat) && Number.isFinite(pick.lng) ? pick : null
  }

  P.setHere = async function (lat, lng, label = '') {
    await game.user.setFlag(MODULE_ID, 'here', { lat, lng, label: String(label ?? '').slice(0, 80), at: Date.now() })
  }

  /** GM: this scene happens at a real place; everyone with a token in it is there. */
  P.setSceneLocation = async function (scene, lat, lng, label = '') {
    if (!game.user.isGM || !scene) return
    await scene.setFlag(MODULE_ID, 'mapLocation', { lat, lng, label: String(label || scene.navName || scene.name || '').slice(0, 80), at: Date.now() })
  }

  P.isSharingLocation = function (user = game.user) { return !!user?.getFlag(MODULE_ID, 'shareLocation') }
  P.setSharingLocation = async function (on) { await game.user.setFlag(MODULE_ID, 'shareLocation', !!on) }

  /** A phone nobody can track: airplane mode, a dead battery, or taken away. */
  P.isOffGrid = function (user) {
    if (user.getFlag(MODULE_ID, 'airplane')) return true
    if (getBattery(user).level <= 0) return true
    return !!this.isSeized?.(user)
  }

  /** Everyone whose phone `viewer` can see on the map right now. */
  P.visibleLocations = function (viewer = game.user) {
    const out = []
    for (const user of game.users) {
      if (user.isGM) continue
      const mine = user.id === viewer.id
      if (!mine && this.isOffGrid(user)) continue
      if (!mine && !viewer.isGM && !this.isSharingLocation(user)) continue
      const loc = this.getLocation(user)
      if (!loc) continue
      const actor = user.character
      out.push({
        userId: user.id,
        name: actor?.name ?? user.name,
        img: (actor && (this.portraitOf?.(actor) || actor.img)) || '',
        mine,
        sharing: this.isSharingLocation(user),
        ...loc
      })
    }
    return out
  }

  // ----------------------------------------------------------------- SOS

  P.sendSOS = async function () {
    if (getDeviceState().airplane) {
      ui.notifications?.warn(L('share.SosAirplane', 'Airplane mode is on. Turn it off to send an SOS.'))
      return
    }
    await game.user.setFlag(MODULE_ID, 'sos', {
      id: foundry.utils.randomID(),
      at: Date.now(),
      name: characterName(game.user),
      location: this.getLocation(game.user)
    })
    uiSound('alert')
  }

  P.cancelSOS = async function () { await game.user.unsetFlag(MODULE_ID, 'sos') }
  P.activeSOS = function (user = game.user) { return user?.getFlag(MODULE_ID, 'sos') ?? null }

  P._onSOS = function (user) {
    if (user.id === game.user.id) return
    const sos = this.activeSOS(user)
    const existing = document.querySelector(`.vtm-sos-alert[data-user-id="${user.id}"]`)
    if (!sos) {
      if (existing) {
        existing.classList.add('is-cancelled')
        existing.querySelector('.vtm-sos-body').textContent = L('share.SosCancelled', 'They cancelled the SOS.')
        setTimeout(() => existing.remove(), 4000)
      }
      return
    }
    if (Date.now() - (sos.at ?? 0) > 60 * 60 * 1000) return
    existing?.remove()
    const where = sos.location?.label || (sos.location ? L('share.SosPinned', 'Location attached') : L('share.SosNoLocation', 'Location unknown'))
    const card = bodyCard('vtm-sos-alert', `
      <div class="vtm-sos-head"><i class="fa-solid fa-triangle-exclamation"></i> SOS</div>
      <div class="vtm-sos-name">${esc(sos.name || user.name)}</div>
      <div class="vtm-sos-body">${esc(L('share.SosBody', 'needs help.'))} <i class="fa-solid fa-location-dot"></i> ${esc(where)}</div>
      <div class="vtm-sos-actions">
        ${sos.location && this.apps.has(MAP_APP_ID) ? `<button type="button" data-action="map"><i class="fa-solid fa-map-location-dot"></i> ${esc(L('share.ShowOnMap', 'Show on map'))}</button>` : ''}
        <button type="button" data-action="dismiss">${esc(L('share.Dismiss', 'Dismiss'))}</button>
      </div>`)
    card.dataset.userId = user.id
    card.querySelector('[data-action="dismiss"]').addEventListener('click', () => card.remove())
    card.querySelector('[data-action="map"]')?.addEventListener('click', () => {
      card.remove()
      this.openMapAt(sos.location)
    })
    for (const ms of [0, 900, 1800]) setTimeout(() => uiSound('alert'), ms)
    this.pushNotification({
      title: `SOS: ${sos.name || user.name}`,
      body: where,
      icon: 'fa-solid fa-triangle-exclamation',
      appId: sos.location && this.apps.has(MAP_APP_ID) ? MAP_APP_ID : null,
      params: sos.location ? { focus: sos.location } : null
    }).catch(() => {})
  }

  /** Open Maps centered on a spot. */
  P.openMapAt = async function (location) {
    if (!this.apps.has(MAP_APP_ID)) return
    if (!this.isOpen) await this.open?.()
    const view = this.mainView
    if (view) await view.openApp(MAP_APP_ID, location ? { focus: location } : null)
  }

  // ------------------------------------------------- Control Center row

  P._ccExtraTilesHTML = function (view) {
    const own = !view.pinnedActor && view.viewingUser?.id === game.user.id
    const player = own && !game.user.isGM
    const tile = (key, icon, label, on = false, extra = '') =>
      `<button type="button" class="vtm-cc-tile vtm-cc-square ${on ? 'is-on' : ''} ${extra}" data-cc-extra="${key}" title="${esc(label)}"><i class="${icon}"></i><span>${esc(label)}</span></button>`
    const sos = this.activeSOS()
    return `<div class="vtm-cc-block vtm-cc-row vtm-cc-share">
      ${tile('screenshot', 'fa-solid fa-camera-retro', L('share.Screenshot', 'Screenshot'))}
      ${tile('show', 'fa-solid fa-display', L('share.ShowScreen', 'Show Screen'))}
      ${player ? tile('location', 'fa-solid fa-location-arrow', this.isSharingLocation() ? L('share.SharingOn', 'Sharing Location') : L('share.SharingOff', 'Share Location'), this.isSharingLocation()) : ''}
      ${player ? tile('sos', 'fa-solid fa-triangle-exclamation', sos ? L('share.SosCancel', 'Cancel SOS') : 'SOS', !!sos, 'vtm-cc-sos') : ''}
    </div>`
  }

  P._wireCcExtras = function (sheet, system) {
    const view = system.view
    sheet.querySelectorAll('[data-cc-extra]').forEach(button => {
      button.addEventListener('click', async () => {
        const key = button.dataset.ccExtra
        if (key === 'screenshot') return this.takeScreenshot(view)
        if (key === 'show') return this.showScreen(view)
        if (key === 'location') {
          await this.setSharingLocation(!this.isSharingLocation())
          system._renderControlCenter?.()
          return
        }
        if (key === 'sos') {
          if (this.activeSOS()) {
            await this.cancelSOS()
            system._renderControlCenter?.()
            return
          }
          system.closeSheet?.()
          const confirm = phoneSheet(view, `
            <div class="vtm-share-title vtm-share-title--sos"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(L('share.SosConfirm', 'Send an SOS?'))}</div>
            <p class="vtm-share-note">${esc(L('share.SosNote', 'Everyone at the table gets an alarm with your location until you cancel it.'))}</p>
            <div class="vtm-share-choices">
              <button type="button" class="is-danger" data-sos="send">${esc(L('share.SosSend', 'Send SOS'))}</button>
            </div>
            <button type="button" class="vtm-share-cancel" data-share="cancel">${esc(L('share.Cancel', 'Cancel'))}</button>`)
          confirm.querySelector('[data-sos="send"]').addEventListener('click', async () => {
            confirm.remove()
            await this.sendSOS()
          })
        }
      })
    })
  }
}

/** Watch other players' flags. Called once with the phone instance. */
export function installShareHooks (phone) {
  Hooks.on('updateUser', (user, changes) => {
    const flags = changes?.flags?.[MODULE_ID]
    if (!flags) return
    const keys = Object.keys(flags).join(' ')
    if (/showing/.test(keys)) phone._onShowing(user)
    if (/sos/.test(keys)) phone._onSOS(user)
    if (/here|shareLocation|airplane|battery|seized/.test(keys)) Hooks.callAll(`${MODULE_ID}.locationsChanged`)
  })
  Hooks.on('updateScene', (scene, changes) => {
    if (changes?.flags?.[MODULE_ID]?.mapLocation !== undefined || changes?.flags?.[MODULE_ID]?.['-=mapLocation'] !== undefined) Hooks.callAll(`${MODULE_ID}.locationsChanged`)
  })
  for (const hook of ['createToken', 'deleteToken']) Hooks.on(hook, () => Hooks.callAll(`${MODULE_ID}.locationsChanged`))
  // Airplane mode is a per-device setting; tell the table so trackers lose you.
  Hooks.on(`${MODULE_ID}.deviceState`, (state) => {
    if (!!game.user.getFlag(MODULE_ID, 'airplane') !== !!state?.airplane) game.user.setFlag(MODULE_ID, 'airplane', !!state?.airplane)
  })
  // Called at ready: catch up now.
  const state = getDeviceState()
  if (!!game.user.getFlag(MODULE_ID, 'airplane') !== !!state.airplane) game.user.setFlag(MODULE_ID, 'airplane', !!state.airplane)
  // An SOS still going when you log in.
  for (const user of game.users) if (user.id !== game.user.id && phone.activeSOS(user)) phone._onSOS(user)
}
