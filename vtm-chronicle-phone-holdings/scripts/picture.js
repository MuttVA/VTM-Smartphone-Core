/**
 * Holdings: the picture of a place.
 *
 * One block for every screen that sets a picture (the Storyteller's place editor and listing form,
 * the owner's own place page): a big preview you can drop a picture onto, and buttons for
 * a file on your computer, Foundry's file picker (GM), Scene Scout (GM), a link, or no picture.
 * A picture from the computer is shrunk to 1600 px and saved into the world's Holdings folder by the
 * lead GM (so players can do it too).
 */

import { heroHtml } from './player-view.js'
import { esc } from './store.js'

const MAX_SIDE = 1600

/** The picture block. `p` is a listing or a place; `gm` adds the file picker and Scout buttons. */
export function pictureHtml (p, { gm = false, scout = false } = {}) {
  return `<div class="hx-pic" data-pic>
    <div class="hx-pic-stage">
      ${heroHtml(p, 'hx-hero-big hx-pic-hero')}
      <div class="hx-pic-drop"><i class="fa-solid fa-cloud-arrow-up"></i><span>Drop the picture here</span></div>
      <div class="hx-pic-busy"><i class="fa-solid fa-spinner fa-spin"></i><span>Saving the picture…</span></div>
      ${p.img ? '' : '<div class="hx-pic-empty"><i class="fa-solid fa-image"></i><span>No picture yet. Drop one here, or pick one below.</span></div>'}
    </div>
    <input type="file" accept="image/*" hidden data-pic-file>
    <div class="hx-pic-btns">
      <button type="button" class="hx-btn hx-btn-sm" data-pic-act="upload"><i class="fa-solid fa-upload"></i> From my computer</button>
      ${gm ? '<button type="button" class="hx-btn hx-btn-sm" data-pic-act="browse"><i class="fa-solid fa-folder-open"></i> Foundry files</button>' : ''}
      ${gm && scout ? '<button type="button" class="hx-btn hx-btn-sm" data-pic-act="scout"><i class="fa-solid fa-binoculars"></i> Scene Scout</button>' : ''}
      <button type="button" class="hx-btn hx-btn-sm" data-pic-act="link"><i class="fa-solid fa-link"></i> A link</button>
      ${p.img ? '<button type="button" class="hx-btn hx-btn-sm hx-btn-ghost" data-pic-act="clear" aria-label="No picture"><i class="fa-solid fa-trash"></i></button>' : ''}
    </div>
  </div>`
}

/** Shrink a picture file to at most 1600 px on its longest side, as a JPEG data: URL (PNG keeps its transparency). */
export function readImage (file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) return reject(new Error('That isn\'t a picture.'))
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      try {
        const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
        const w = Math.max(1, Math.round(img.naturalWidth * scale))
        const h = Math.max(1, Math.round(img.naturalHeight * scale))
        const c = document.createElement('canvas')
        c.width = w; c.height = h
        c.getContext('2d').drawImage(img, 0, 0, w, h)
        const png = file.type === 'image/png'
        resolve(c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.86))
      } catch (err) { reject(err) } finally { URL.revokeObjectURL(url) }
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That picture couldn\'t be opened.')) }
    img.src = url
  })
}

/** A path or URL out of a drop: a link from a browser, or a Foundry tile / image dragged in. */
export function pathFromDrop (dt) {
  if (!dt) return ''
  const text = dt.getData?.('text/plain') ?? ''
  try {
    const o = JSON.parse(text)
    const src = o?.texture?.src ?? o?.src ?? o?.img ?? ''
    if (src) return String(src)
  } catch { /* not Foundry drag data */ }
  const uri = (dt.getData?.('text/uri-list') ?? '').split('\n').map(s => s.trim()).find(s => s && !s.startsWith('#'))
  if (uri && /^https?:\/\//i.test(uri)) return uri
  if (/^https?:\/\/\S+$/i.test(text.trim())) return text.trim()
  return ''
}

async function askLink (current = '') {
  const D = foundry.applications?.api?.DialogV2
  if (!D) return null
  try {
    return await D.prompt({
      window: { title: 'Picture from a link' },
      content: `<label style="display:flex;flex-direction:column;gap:4px">A web address or a Foundry file path<input type="text" name="v" value="${esc(current)}" placeholder="https://… or worlds/…/picture.jpg" autofocus></label>`,
      ok: { label: 'Use it', callback: (e, button) => button.form.elements.v.value.trim() },
      rejectClose: false
    })
  } catch { return null }
}

/**
 * Wire one picture block. `apply({ path } | { dataUrl })` saves it and resolves to the path it ended up
 * at ('' to clear, null when it failed); the block then shows it without redrawing the rest of the form.
 * Options: current() the path now, gm, scoutQuery() words for Scene Scout, scoutDir() the folder Scout saves to.
 */
export function bindPicture (block, { apply, current = () => '', gm = false, scoutQuery = () => '', scoutDir = () => '', toast = () => {} }) {
  if (!block || block.dataset.bound) return
  block.dataset.bound = '1'
  const stage = block.querySelector('.hx-pic-stage')
  const fileInput = block.querySelector('[data-pic-file]')
  const busy = (on) => block.classList.toggle('is-busy', !!on)
  const show = (path) => {
    const hero = block.querySelector('.hx-pic-hero')
    if (!hero) return
    hero.classList.toggle('has-img', !!path)
    hero.style.backgroundImage = path ? `url("${String(path).replace(/"/g, '%22')}")` : ''
    hero.querySelector('.hx-skyline')?.toggleAttribute('hidden', !!path)
    hero.querySelector('.hx-hero-icon')?.toggleAttribute('hidden', !!path)
    block.querySelector('.hx-pic-empty')?.toggleAttribute('hidden', !!path)
  }
  const run = async (what) => {
    busy(true)
    try {
      const path = await apply(what)
      if (path != null) show(path)
      return path
    } catch (err) {
      toast(`The picture didn't save: ${err?.message ?? err}`)
      return null
    } finally { busy(false) }
  }
  const takeFile = async (file) => {
    let dataUrl
    try { dataUrl = await readImage(file) } catch (err) { return toast(err.message) }
    return run({ dataUrl })
  }
  fileInput?.addEventListener('change', () => { const f = fileInput.files?.[0]; fileInput.value = ''; if (f) takeFile(f) })
  stage.addEventListener('dragover', (ev) => { ev.preventDefault(); block.classList.add('is-over') })
  stage.addEventListener('dragleave', (ev) => { if (!stage.contains(ev.relatedTarget)) block.classList.remove('is-over') })
  stage.addEventListener('drop', (ev) => {
    ev.preventDefault()
    ev.stopPropagation()
    block.classList.remove('is-over')
    const file = [...(ev.dataTransfer?.files ?? [])].find(f => /^image\//.test(f.type))
    if (file) return takeFile(file)
    const path = pathFromDrop(ev.dataTransfer)
    if (path) return run({ path })
    toast('Drop a picture file, or a picture dragged from a web page or from Foundry.')
  })
  stage.addEventListener('click', () => { if (!current()) fileInput?.click() })
  block.querySelector('.hx-pic-btns')?.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-pic-act]')
    if (!b) return
    ev.preventDefault()
    ev.stopPropagation()
    const act = b.dataset.picAct
    if (act === 'upload') return fileInput?.click()
    if (act === 'clear') return run({ path: '' })
    if (act === 'link') {
      const path = await askLink(current())
      if (path) return run({ path })
      return
    }
    if (act === 'browse' && gm) {
      const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker
      if (!FP) return
      try { new FP({ type: 'image', current: current() || scoutDir() || '', callback: (path) => run({ path }) }).render(true) } catch (err) { console.warn('Holdings | file picker failed', err) }
      return
    }
    if (act === 'scout' && gm) {
      game.modules.get('vtm-chronicle-scout')?.api?.search?.(scoutQuery())
      toast('Scene Scout is searching. Drag a picture from it onto this one, or save it and use Foundry files.')
    }
  })
}
