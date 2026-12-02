/**
 * VtM Chronicle Suite — Phone: built-in Photos and Camera apps (0.27).
 *
 * Photos is each phone's camera roll (the `photos` flag on the user, or on
 * an NPC/burner Actor): pictures taken with Camera, dropped or pasted onto
 * the phone, or sent by the GM. Camera "photographs" the scene as it looks
 * on screen right now.
 */

import { esc, relativeTime } from './system-ui.js'
import { L, PHOTOS_APP_ID } from './widgets.js'
import { CAMERA_APP_ID } from './extras.js'

const MODULE_ID = 'vtm-chronicle-phone'
const PREVIEW_MS = 2500

/** Which photo is open per screen element (so a refresh keeps it). */
const openPhoto = new WeakMap()

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  const identityOf = (context) => context.isNpcPhone ? context.actor : context.user

  // ---------------------------------------------------------------- Photos

  async function renderPhotos (contentEl, context) {
    const identity = identityOf(context)
    const view = phone._focusView()
    if (context.params?.photo && !openPhoto.has(contentEl)) {
      const match = phone.getPhotos(identity).find(p => p.src === context.params.photo)
      if (match) openPhoto.set(contentEl, match.id)
    }
    const photos = phone.getPhotos(identity)
    const openId = openPhoto.get(contentEl)
    const current = openId ? photos.find(p => p.id === openId) : null
    if (current) return renderViewer(contentEl, context, identity, photos, current)

    contentEl.innerHTML = `
      <div class="vtm-photos">
        <div class="vtm-photos-head">
          <div>
            <div class="vtm-photos-title">${esc(L('photos.Library', 'Library'))}</div>
            <div class="vtm-photos-count">${esc(photos.length === 1 ? L('photos.OnePhoto', '1 photo') : `${photos.length} ${L('photos.Photos', 'photos')}`)}</div>
          </div>
          <button type="button" class="vtm-photos-add" data-act="add" title="${esc(L('photos.Add', 'Add a photo'))}"><i class="fa-solid fa-plus"></i></button>
        </div>
        <div class="vtm-photos-grid">
          ${photos.map(p => `<button type="button" class="vtm-photos-thumb" data-id="${esc(p.id)}" style="background-image:url('${esc(p.src)}')" title="${esc(p.caption || '')}"></button>`).join('')}
        </div>
        ${photos.length ? '' : `<div class="vtm-photos-empty"><i class="fa-solid fa-images"></i><p>${esc(L('photos.Empty', 'Drag a picture onto the phone, paste one with Ctrl+V, or take one with Camera.'))}</p></div>`}
      </div>`

    const grid = contentEl.querySelector('.vtm-photos')
    phone.acceptImageDrops(grid, async (path) => { await phone.addPhoto(identity, path); renderPhotos(contentEl, context) }, { hint: L('media.AddToPhotos', 'Add to Photos') })
    grid.dataset.vtmImagePrimary = '1'
    contentEl.querySelector('[data-act="add"]')?.addEventListener('click', async () => {
      const path = await phone.pickImage({ view, title: L('photos.Add', 'Add a photo') })
      if (path) { await phone.addPhoto(identity, path); renderPhotos(contentEl, context) }
    })
    contentEl.querySelectorAll('.vtm-photos-thumb').forEach(btn => {
      btn.addEventListener('click', () => { openPhoto.set(contentEl, btn.dataset.id); renderPhotos(contentEl, context) })
    })
    trackRefresh(contentEl, context, renderPhotos)
  }

  function renderViewer (contentEl, context, identity, photos, photo) {
    const index = photos.indexOf(photo)
    const isOwnUser = !context.isNpcPhone && context.user.id === game.user.id
    contentEl.innerHTML = `
      <div class="vtm-photo-viewer">
        <div class="vtm-photo-viewer-top">
          <button type="button" data-act="back"><i class="fa-solid fa-chevron-left"></i> ${esc(L('photos.Library', 'Library'))}</button>
          <span>${esc(relativeTime(photo.at))}</span>
        </div>
        <div class="vtm-photo-stage">
          ${index > 0 ? '<button type="button" class="vtm-photo-nav is-prev" data-act="prev"><i class="fa-solid fa-chevron-left"></i></button>' : ''}
          <img src="${esc(photo.src)}" alt="" draggable="true">
          ${index < photos.length - 1 ? '<button type="button" class="vtm-photo-nav is-next" data-act="next"><i class="fa-solid fa-chevron-right"></i></button>' : ''}
        </div>
        <input type="text" class="vtm-photo-caption" value="${esc(photo.caption || '')}" placeholder="${esc(L('photos.Caption', 'Add a caption'))}" maxlength="120">
        ${photo.from ? `<div class="vtm-photo-from">${esc(L('photos.From', 'From'))} ${esc(photo.from)}</div>` : ''}
        <div class="vtm-photo-actions">
          <button type="button" data-act="show" title="${esc(L('photos.ShowTable', 'Show it to the table (chat)'))}"><i class="fa-solid fa-share-from-square"></i><span>${esc(L('photos.Show', 'Show'))}</span></button>
          ${game.modules.get('minds-theater')?.active && (game.user.isGM || game.settings.get('vtm-chronicle-phone', 'playersShowOnStage'))
            ? `<button type="button" data-act="stage" title="${esc(L('photos.StageTitle', "Put it on the Mind's Theater stage"))}"><i class="fa-solid fa-masks-theater"></i><span>${esc(L('photos.Stage', 'Stage'))}</span></button>`
            : ''}
          <button type="button" data-act="wallpaper" title="${esc(L('photos.SetWallpaper', 'Use as wallpaper'))}"><i class="fa-solid fa-mobile-screen"></i><span>${esc(L('photos.Wallpaper', 'Wallpaper'))}</span></button>
          <button type="button" data-act="full" title="${esc(L('photos.FullScreen', 'Full screen'))}"><i class="fa-solid fa-expand"></i><span>${esc(L('photos.View', 'View'))}</span></button>
          <button type="button" data-act="delete" class="is-danger" title="${esc(L('photos.Delete', 'Delete'))}"><i class="fa-solid fa-trash"></i><span>${esc(L('photos.Delete', 'Delete'))}</span></button>
        </div>
      </div>`
    const go = (p) => { openPhoto.set(contentEl, p.id); renderPhotos(contentEl, context) }
    contentEl.querySelector('img')?.addEventListener('dragstart', (event) => {
      event.dataTransfer?.setData('text/plain', JSON.stringify({ type: 'Image', src: photo.src }))
      event.dataTransfer?.setData('text/uri-list', photo.src)
    })
    contentEl.querySelector('.vtm-photo-caption')?.addEventListener('change', (event) => phone.updatePhoto(identity, photo.id, { caption: event.target.value.trim() }))
    contentEl.querySelector('.vtm-photo-viewer').addEventListener('click', async (event) => {
      const act = event.target.closest('[data-act]')?.dataset.act
      if (!act) return
      if (act === 'back') { openPhoto.delete(contentEl); renderPhotos(contentEl, context) }
      if (act === 'prev' && photos[index - 1]) go(photos[index - 1])
      if (act === 'next' && photos[index + 1]) go(photos[index + 1])
      if (act === 'full') phone.openImageViewer?.(photo.src)
      if (act === 'wallpaper') {
        await phone.setCustomization({ wallpaper: photo.src }, identity)
        if (context.isNpcPhone) phone.applyNpcCustomization(context.actor.id)
        ui.notifications.info(L('photos.WallpaperSet', 'Wallpaper set.'))
      }
      if (act === 'stage') await phone.showOnStage(photo.src, photo.caption || '')
      if (act === 'show') {
        const speaker = context.actor ? ChatMessage.getSpeaker({ actor: context.actor }) : ChatMessage.getSpeaker()
        await ChatMessage.create({
          speaker,
          content: `<div class="vtm-phone-chat-photo"><img src="${esc(photo.src)}" alt="">${photo.caption ? `<p>${esc(photo.caption)}</p>` : ''}</div>`
        })
      }
      if (act === 'delete') {
        const next = photos[index + 1] ?? photos[index - 1] ?? null
        await phone.removePhoto(identity, photo.id)
        if (next) openPhoto.set(contentEl, next.id)
        else openPhoto.delete(contentEl)
        renderPhotos(contentEl, context)
      }
    })
    if (!isOwnUser) contentEl.querySelector('[data-act="show"]')?.classList.toggle('hidden', !game.user.isGM && !context.actor)
    trackRefresh(contentEl, context, renderPhotos)
  }

  /** Re-render when this phone's photos change elsewhere (a GM sent one). */
  function trackRefresh (contentEl, context, render) {
    if (contentEl._vtmPhotosHook) return
    const id = Hooks.on(`${MODULE_ID}.photosChanged`, (view) => {
      if (!contentEl.isConnected) { Hooks.off(`${MODULE_ID}.photosChanged`, id); return }
      if (view.frameEl.contains(contentEl) && !contentEl.querySelector('.vtm-photo-viewer')) render(contentEl, context)
    })
    contentEl._vtmPhotosHook = id
  }

  phone.registerApp({
    id: PHOTOS_APP_ID,
    label: `${MODULE_ID}.photos.AppLabel`,
    icon: 'fa-solid fa-images',
    order: 35,
    color: 'linear-gradient(135deg, #ff9f0a, #ff375f 45%, #5e5ce6)',
    imageHint: `${MODULE_ID}.media.AddToPhotos`,
    onImage: async (path, { contentEl, view }) => {
      await phone.addPhoto(view.customizationIdentity, path)
      if (contentEl) openPhoto.delete(contentEl)
      return true
    },
    render: renderPhotos,
    wide: true, // Phone 0.32: own sideways layout (styles/wide.css)
  })

  // ---------------------------------------------------------------- Camera

  async function renderCamera (contentEl, context) {
    const identity = identityOf(context)
    const view = phone._focusView()
    const last = phone.getPhotos(identity)[0]
    const can = phone.canUseCamera()
    contentEl.innerHTML = `
      <div class="vtm-camera">
        <div class="vtm-camera-finder">
          ${can ? '<img class="vtm-camera-preview" alt="">' : `<div class="vtm-camera-off"><i class="fa-solid fa-camera"></i><p>${esc(L('camera.NoScene', 'There is no scene to take a picture of.'))}</p></div>`}
          <div class="vtm-camera-grid"></div>
          <div class="vtm-camera-flash"></div>
        </div>
        <div class="vtm-camera-mode">${esc(L('camera.Photo', 'PHOTO'))}</div>
        <div class="vtm-camera-bar">
          <button type="button" class="vtm-camera-last" data-act="library" ${last ? `style="background-image:url('${esc(last.src)}')"` : ''} title="${esc(L('photos.AppLabelPlain', 'Photos'))}"></button>
          <button type="button" class="vtm-camera-shutter" data-act="shoot" ${can ? '' : 'disabled'} title="${esc(L('camera.Shoot', 'Take photo'))}"><span></span></button>
          <button type="button" class="vtm-camera-import" data-act="import" title="${esc(L('photos.Add', 'Add a photo'))}"><i class="fa-solid fa-image"></i></button>
        </div>
      </div>`
    const preview = contentEl.querySelector('.vtm-camera-preview')
    const refresh = () => {
      if (!contentEl.isConnected || !contentEl.querySelector('.vtm-camera')) { clearInterval(timer); return }
      if (document.hidden) return
      const src = phone.cameraPreview()
      if (src && preview) preview.src = src
    }
    const timer = can ? setInterval(refresh, PREVIEW_MS) : null
    if (can) refresh()

    contentEl.querySelector('[data-act="library"]')?.addEventListener('click', () => context.openApp(PHOTOS_APP_ID))
    contentEl.querySelector('[data-act="import"]')?.addEventListener('click', async () => {
      const path = await phone.pickImage({ view, title: L('photos.Add', 'Add a photo') })
      if (path) { await phone.addPhoto(identity, path); renderCamera(contentEl, context) }
    })
    contentEl.querySelector('[data-act="shoot"]')?.addEventListener('click', async (event) => {
      const btn = event.currentTarget
      btn.disabled = true
      const flash = contentEl.querySelector('.vtm-camera-flash')
      flash?.classList.add('is-on')
      setTimeout(() => flash?.classList.remove('is-on'), 260)
      game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('tap', { volume: 0.6 })
      const path = await phone.capturePhoto({ view, save: true })
      btn.disabled = false
      const lastBtn = contentEl.querySelector('.vtm-camera-last')
      if (path && lastBtn) lastBtn.style.backgroundImage = `url('${path}')`
    })
  }

  phone.registerApp({
    id: CAMERA_APP_ID,
    label: `${MODULE_ID}.camera.AppLabel`,
    icon: 'fa-solid fa-camera',
    order: 34,
    color: 'linear-gradient(180deg, #8e8e93, #3a3a3c)',
    render: renderCamera,
    wide: true, // Phone 0.32: own sideways layout (styles/wide.css)
  })
})
