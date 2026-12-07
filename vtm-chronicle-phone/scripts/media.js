/**
 * VtM Chronicle Suite — Phone: getting pictures into the phone (0.27).
 *
 * Players can drag an image file, a picture from a web page, or a Foundry
 * document (an Actor, Item, Tile or image Journal page) onto the phone, or
 * press Ctrl+V with an image on the clipboard. The image is shrunk to a
 * sensible size, uploaded into the world's photo folder, and handed to
 * whatever on screen asked for it: an avatar, a message, a post. If nothing
 * on screen wants a picture, it lands in Photos.
 *
 * Apps opt in by marking an element (or calling phone.acceptImageDrops):
 *   phone.acceptImageDrops(el, path => use(path), { hint: 'Set photo' })
 * and can open the shared picker (Photos, Files, paste or drop):
 *   const path = await phone.pickImage({ title: 'Profile photo', crop: { aspectRatio: 1, shape: 'circle' } })
 */

import { esc } from './system-ui.js'
import { L } from './widgets.js'

const MODULE_ID = 'vtm-chronicle-phone'
const MAX_DIMENSION = 1920
const MAX_UNTOUCHED_BYTES = 1.5 * 1024 * 1024
const FALLBACK_DIMENSION = 900
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|avif|bmp|svg)(\?.*)?$/i

export const photoDirectory = () => `vtm-phone-photos/${game.world.id}`

/** Drop handlers per element, so the phone-wide paste router can find the one on screen. */
const handlers = new WeakMap()

function filePickerImpl () {
  return foundry.applications?.apps?.FilePicker?.implementation ?? foundry.applications?.apps?.FilePicker ?? globalThis.FilePicker
}

/** Cheap check while dragging (contents can't be read until the drop). */
export function mightHoldImage (dt) {
  if (!dt) return false
  const types = [...(dt.types ?? [])]
  return types.includes('Files') || types.includes('text/uri-list') || types.includes('text/html') || types.includes('text/plain')
}

async function srcFromFoundryData (raw) {
  let data
  try { data = JSON.parse(raw) } catch { return null }
  if (!data || typeof data !== 'object') return null
  if (typeof data.src === 'string') return data.src
  if (typeof data.texture?.src === 'string') return data.texture.src
  if (data.uuid && typeof fromUuid === 'function') {
    try {
      const doc = await fromUuid(data.uuid)
      const src = doc?.src ?? doc?.img ?? doc?.texture?.src ?? doc?.thumb ?? null
      if (src && !String(src).includes('mystery-man')) return src
    } catch { /* not resolvable */ }
  }
  return null
}

function srcFromHTML (html) {
  if (!html) return null
  const match = html.match(/<img[^>]+src=["']([^"']+)["']/i)
  return match ? match[1].replace(/&amp;/g, '&') : null
}

function looksLikeImageURL (text) {
  if (!text) return false
  const t = text.trim()
  if (/^data:image\//i.test(t)) return true
  if (/\s/.test(t)) return false
  return IMAGE_EXT.test(t) && (/^https?:\/\//i.test(t) || !t.includes(':'))
}

/**
 * What image (if any) a drop or paste carries: { file } for real image
 * data, { url } for a link or a Foundry path. Resolves null if none.
 */
export async function imageFromTransfer (dt) {
  if (!dt) return null
  const files = [...(dt.files ?? [])].filter(f => f.type?.startsWith('image/'))
  if (files.length) return { file: files[0] }
  for (const item of [...(dt.items ?? [])]) {
    if (item.kind === 'file' && item.type?.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) return { file }
    }
  }
  const plain = dt.getData?.('text/plain') ?? ''
  if (plain.trim().startsWith('{')) {
    const src = await srcFromFoundryData(plain)
    if (src) return { url: src }
  }
  const fromHtml = srcFromHTML(dt.getData?.('text/html'))
  if (fromHtml) return { url: fromHtml }
  const uri = (dt.getData?.('text/uri-list') ?? '').split('\n').find(l => l && !l.startsWith('#'))
  if (looksLikeImageURL(uri)) return { url: uri.trim() }
  if (looksLikeImageURL(plain)) return { url: plain.trim() }
  return null
}

function loadBitmap (file) {
  if (globalThis.createImageBitmap) return createImageBitmap(file)
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = URL.createObjectURL(file)
  })
}

/** Big photos are scaled down and re-encoded; small ones, GIFs and SVGs are left alone. */
export async function shrinkImage (file, { maxDimension = MAX_DIMENSION, type = 'image/webp', quality = 0.9, force = false } = {}) {
  if (/gif|svg/i.test(file.type)) return file
  let bitmap
  try { bitmap = await loadBitmap(file) } catch { return file }
  const w = bitmap.width
  const h = bitmap.height
  const scale = Math.min(1, maxDimension / Math.max(w, h))
  if (!force && scale === 1 && file.size <= MAX_UNTOUCHED_BYTES) return file
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise(resolve => canvas.toBlob(resolve, type, quality))
  if (!blob) return file
  const ext = type === 'image/png' ? 'png' : (type === 'image/jpeg' ? 'jpg' : 'webp')
  return new File([blob], `${(file.name || 'photo').replace(/\.[^.]+$/, '')}.${ext}`, { type })
}

function dataURLToFile (dataURL) {
  const [head, body] = dataURL.split(',')
  const mime = head.match(/data:([^;]+)/)?.[1] ?? 'image/png'
  const bin = atob(body)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return new File([bytes], `pasted.${mime.split('/')[1] || 'png'}`, { type: mime })
}

function fileToDataURL (file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

let warnedFallback = false

/**
 * Uploads an image file into the world's photo folder and returns its
 * path. A player who isn't allowed to upload files still gets the picture,
 * stored as a small embedded copy instead (and a one-time hint to ask the
 * GM for upload permission).
 */
export async function uploadImageFile (phone, file) {
  const FP = filePickerImpl()
  const prepared = await shrinkImage(file)
  const safe = (prepared.name || 'photo.webp').replace(/[^a-zA-Z0-9_.-]/g, '_')
  const named = new File([prepared], `${foundry.utils.randomID()}-${safe}`, { type: prepared.type })
  const dir = photoDirectory()
  const tryUpload = async () => {
    const result = await FP.upload('data', dir, named, {}, { notify: false })
    return result?.path ?? null
  }
  try {
    const path = await tryUpload()
    if (path) return path
  } catch (err) {
    console.warn(`${MODULE_ID} | photo upload failed, retrying`, err)
  }
  if (game.user.isGM) {
    try {
      await phone.ensureDirectoryChain(FP, dir)
      const path = await tryUpload()
      if (path) return path
    } catch (err) {
      console.error(`${MODULE_ID} | photo upload failed`, err)
    }
  }
  // No upload permission (or no folder yet): keep a small embedded copy.
  try {
    const small = await shrinkImage(file, { maxDimension: FALLBACK_DIMENSION, type: 'image/jpeg', quality: 0.82, force: true })
    if (!warnedFallback) {
      warnedFallback = true
      ui.notifications.info(L('media.EmbeddedFallback', 'You can\'t upload files here, so the picture is kept as a small copy inside the phone. Ask your GM for the "Upload New Files" permission for full-size pictures.'))
    }
    return await fileToDataURL(small)
  } catch (err) {
    console.error(`${MODULE_ID} | could not keep the picture`, err)
    ui.notifications.error(L('media.UploadFailed', 'Could not keep that picture.'))
    return null
  }
}

/** Turns what a drop/paste carried into a usable path (uploading real image data). */
export async function storeTransferredImage (phone, found) {
  if (!found) return null
  if (found.file) return uploadImageFile(phone, found.file)
  if (found.url?.startsWith('data:')) return uploadImageFile(phone, dataURLToFile(found.url))
  return found.url ?? null
}

// ------------------------------------------------------------ drop targets

/**
 * Lets an element take dropped images. `onImage(path, { source })` gets the
 * stored path. Returns a function that unwires it.
 */
export function acceptImageDrops (phone, el, onImage, { hint = '' } = {}) {
  if (!el) return () => {}
  el.dataset.vtmImageDrop = hint || '1'
  handlers.set(el, onImage)
  let depth = 0
  const over = (event) => {
    if (!mightHoldImage(event.dataTransfer)) return
    event.preventDefault()
    event.stopPropagation()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  }
  const enter = (event) => {
    if (!mightHoldImage(event.dataTransfer)) return
    depth++
    el.classList.add('is-image-target')
  }
  const leave = () => {
    depth = Math.max(0, depth - 1)
    if (!depth) el.classList.remove('is-image-target')
  }
  const drop = async (event) => {
    depth = 0
    el.classList.remove('is-image-target')
    const dt = event.dataTransfer
    if (!mightHoldImage(dt)) return
    event.preventDefault()
    event.stopPropagation()
    event.vtmHandled = true
    const found = await imageFromTransfer(dt)
    if (!found) return
    const path = await withBusy(el, () => storeTransferredImage(phone, found))
    if (path) await onImage(path, { source: 'drop' })
  }
  el.addEventListener('dragenter', enter)
  el.addEventListener('dragover', over)
  el.addEventListener('dragleave', leave)
  el.addEventListener('drop', drop)
  return () => {
    el.removeEventListener('dragenter', enter)
    el.removeEventListener('dragover', over)
    el.removeEventListener('dragleave', leave)
    el.removeEventListener('drop', drop)
    handlers.delete(el)
    delete el.dataset.vtmImageDrop
  }
}

export function handlerFor (el) {
  return handlers.get(el) ?? null
}

async function withBusy (el, fn) {
  el?.classList?.add('is-image-busy')
  try { return await fn() } finally { el?.classList?.remove('is-image-busy') }
}

/**
 * Where a paste (or a drop that missed every target) should go in this
 * view: the focused or hovered target first, then the only visible one.
 */
export function pasteTargetIn (root, hintEl = null) {
  const nearest = hintEl?.closest?.('[data-vtm-image-drop]')
  if (nearest && handlers.has(nearest)) return nearest
  const visible = [...root.querySelectorAll('[data-vtm-image-drop]')]
    .filter(el => handlers.has(el) && el.offsetParent !== null)
  // Prefer the one marked as the screen's main target (a compose box), else the first.
  return visible.find(el => el.dataset.vtmImagePrimary) ?? visible[0] ?? null
}

// ------------------------------------------------------------ the picker

/**
 * The shared "choose a picture" sheet: recent Photos, Browse files, and a
 * drop/paste zone. Resolves a path (cropped if `crop` is given) or null.
 */
/** Core 0.7's SPC portraits drawer, when it's there and this user may browse files (the GM). */
function spcPortraits () {
  const api = game.modules.get('vtm-chronicle-core')?.api?.portraits
  return api?.available?.() ? api : null
}

export function openImagePicker (phone, view, { title = '', crop = null, current = '', portraitsOf = null } = {}) {
  return new Promise((resolve) => {
    const frame = view?.frameEl
    const doc = frame?.ownerDocument ?? document
    const identity = view?.customizationIdentity ?? game.user
    const photos = phone.getPhotos(identity).slice(0, 24)
    // Phone 0.28: portraits (the sheet picture and the Mind's Theater suite) of
    // whoever the picker is for (a contact being edited), and of the phone's owner.
    const portraitActors = []
    for (const a of [].concat(portraitsOf ?? [], view?.pinnedActor ?? view?.viewingUser?.character ?? [])) {
      const actor = typeof a === 'string' ? game.actors.get(a) : a
      if (actor && !portraitActors.includes(actor)) portraitActors.push(actor)
    }
    const portraitRows = portraitActors
      .map(actor => ({ actor, list: phone.portraitChoices?.(actor) ?? [] }))
      .filter(r => r.list.length)
    const overlay = doc.createElement('div')
    overlay.className = 'vtm-picker'
    overlay.innerHTML = `
      <div class="vtm-picker-card" role="dialog">
        <div class="vtm-picker-head">
          <span>${esc(title || L('media.ChoosePhoto', "Choose a picture"))}</span>
          <button type="button" class="vtm-picker-x" data-act="cancel" aria-label="Cancel"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="vtm-picker-drop" tabindex="0">
          <i class="fa-solid fa-images"></i>
          <span>${esc(L('media.DropOrPaste', "Drop a picture here, or press Ctrl+V"))}</span>
        </div>
        ${portraitRows.map(r => `<div class="vtm-picker-label">${esc(L('media.Portraits', 'Portraits'))} · ${esc(r.actor.name)}</div>
             <div class="vtm-picker-grid vtm-picker-grid--portraits">${r.list.map(p => `<button type="button" class="vtm-picker-photo vtm-picker-portrait" data-src="${esc(p.src)}" title="${esc(p.name)}" style="background-image:url('${esc(p.src)}')"></button>`).join('')}</div>`).join('')}
        ${photos.length
          ? `<div class="vtm-picker-label">${esc(L('media.FromPhotos', "Photos"))}</div>
             <div class="vtm-picker-grid">${photos.map(p => `<button type="button" class="vtm-picker-photo" data-src="${esc(p.src)}" style="background-image:url('${esc(p.src)}')"></button>`).join('')}</div>`
          : ''}
        <div class="vtm-picker-actions">
          ${spcPortraits() ? `<button type="button" data-act="spc"><i class="fa-solid fa-images"></i> ${esc(L('media.SpcPortraits', "SPC portraits"))}</button>` : ''}
          <button type="button" data-act="browse"><i class="fa-solid fa-folder-open"></i> ${esc(L('media.BrowseFiles', "Files"))}</button>
          ${phone.canUseCamera?.() ? `<button type="button" data-act="camera"><i class="fa-solid fa-camera"></i> ${esc(L('media.TakePhoto', "Camera"))}</button>` : ''}
        </div>
      </div>`
    ;(frame ?? doc.body).appendChild(overlay)
    if (!frame) overlay.classList.add('is-floating')

    let done = false
    let drawer = null
    const finish = async (path) => {
      if (done) return
      done = true
      if (drawer) { drawer = null; spcPortraits()?.close() }
      doc.removeEventListener('paste', onPaste, true)
      doc.removeEventListener('keydown', onKey, true)
      overlay.remove()
      if (path && crop) {
        const cropped = await phone.openImageCropper(path, { aspectRatio: crop.aspectRatio ?? 1, shape: crop.shape ?? 'rect', outputWidth: crop.outputWidth ?? 480 })
        resolve(cropped)
        return
      }
      resolve(path ?? null)
    }
    const dropZone = overlay.querySelector('.vtm-picker-drop')
    acceptImageDrops(phone, dropZone, (path) => finish(path))
    const onPaste = async (event) => {
      const found = await peekClipboard(event)
      if (!found) return
      const path = await withBusy(dropZone, () => storeTransferredImage(phone, found))
      if (path) finish(path)
    }
    const onKey = (event) => { if (event.key === 'Escape') { event.stopPropagation(); finish(null) } }
    doc.addEventListener('paste', onPaste, true)
    doc.addEventListener('keydown', onKey, true)
    dropZone.focus({ preventScroll: true })

    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) return finish(null)
      const btn = event.target.closest('button')
      if (!btn) return
      if (btn.dataset.act === 'cancel') return finish(null)
      if (btn.dataset.src) return finish(btn.dataset.src)
      if (btn.dataset.act === 'spc') {
        // Phone 0.34: the SPC portraits drawer (Core 0.7), docked to the phone (or this sheet when it floats)
        const api = spcPortraits()
        if (!api) return
        if (drawer) { drawer = null; api.close(); btn.classList.remove('is-active'); return }
        btn.classList.add('is-active')
        const anchor = frame ? (frame.closest('.application, .app') ?? frame) : overlay.querySelector('.vtm-picker-card')
        drawer = api.pick({ anchor, title: title || L('media.SpcPortraits', 'SPC portraits') })
        drawer.then(path => {
          if (done) return
          drawer = null
          btn.classList.remove('is-active')
          if (path) finish(path)
        })
        return
      }
      if (btn.dataset.act === 'browse') {
        const FP = filePickerImpl()
        new FP({ type: 'image', current: current && !current.startsWith('data:') && !current.startsWith('builtin:') ? current : '', callback: (path) => finish(path) }).render(true)
        overlay.classList.add('is-waiting')
      }
      if (btn.dataset.act === 'camera') {
        phone.capturePhoto({ view, save: true }).then(path => { if (path) finish(path) })
      }
    })
  })
}

/** Reads an image out of a paste event, or null (leaves plain-text pastes alone). */
export async function peekClipboard (event) {
  const cd = event.clipboardData
  if (!cd) return null
  const hasFile = [...(cd.items ?? [])].some(i => i.kind === 'file' && i.type?.startsWith('image/'))
  const text = cd.getData('text/plain')
  const htmlImg = srcFromHTML(cd.getData('text/html'))
  if (!hasFile && !looksLikeImageURL(text) && !htmlImg) return null
  event.preventDefault()
  event.stopPropagation()
  return imageFromTransfer(cd)
}
