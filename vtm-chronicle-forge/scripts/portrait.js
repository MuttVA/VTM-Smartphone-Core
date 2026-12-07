/**
 * VtM Chronicle Suite — Forge: the character's portrait (0.42.0)
 *
 * Shared by the Create tab (SPCs) and the Profile tab. Which image a new
 * actor gets, in order:
 *   1. one the Storyteller picked (the SPC portraits browser, or Foundry's file picker);
 *   2. otherwise, the first image attached for the AI to read: the source image
 *      becomes the portrait by default (uploaded into the SPC portraits folder
 *      at create time, or reused if that exact file is already there);
 *   3. otherwise Foundry's default silhouette ("Use default" forces this).
 * When editing an existing actor and none of that applies, its own image is kept.
 *
 * The browser lists the SPC portraits folder (Data/tokenizer/npc-images/SPCs)
 * and its subfolders as a scrolling grid of thumbnails, filtered by file name.
 *
 * State it uses on the tab's own state object: portraitPath, portraitOff,
 * currentImg (an edited actor's image, shown only), attachments, prepared
 * (whether anything is generated yet) and `portraitGallery` (the browser).
 */

import { MODULE_ID } from './ai.js'
import { readAttachment } from './attachments.js'

export const SPC_PORTRAIT_DIR = 'tokenizer/npc-images/SPCs'
const DEFAULT_IMG = 'icons/svg/mystery-man.svg'
/** Chronicle Core 0.8's SPC portrait picker, when it's there and this user may browse files; null = the Forge's own grid. */
const corePicker = () => {
  const api = game.modules.get('vtm-chronicle-core')?.active ? game.modules.get('vtm-chronicle-core')?.api?.portraits : null
  return api?.available?.() && typeof api.pick === 'function' && api.registerUsed ? api : null
}
const IMAGE_RE = /\.(png|jpe?g|webp|gif|avif|svg)$/i

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const FP = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker
const fileName = path => { try { return decodeURIComponent(String(path).split('/').pop()) } catch { return String(path).split('/').pop() } }

/** The first image attached for the AI (the "source image"), or null. */
const sourceImage = state => (state.attachments ?? []).find(a => a.kind === 'image' && (a.dataUrl || a.path)) ?? null

/** What the portrait currently is: { src (to show), from: 'picked' | 'attached' | 'current' | 'default', label }. */
export function portraitChoice (state) {
  if (state.portraitOff) return { src: DEFAULT_IMG, from: 'default', label: 'Default silhouette' }
  if (state.portraitPath) return { src: state.portraitPath, from: 'picked', label: fileName(state.portraitPath) }
  const att = sourceImage(state)
  if (att) return { src: att.path || att.dataUrl, from: 'attached', label: `From the attached image (${att.name})` }
  if (state.currentImg) return { src: state.currentImg, from: 'current', label: 'Keeps the current portrait' }
  return { src: DEFAULT_IMG, from: 'default', label: 'Default silhouette' }
}

export const newGallery = () => ({ open: false, dir: SPC_PORTRAIT_DIR, files: null, dirs: [], error: '', filter: '', loading: false })

/** A path compared loosely: decoded, no leading slash or host, lower case. */
export function portraitKey (path) {
  let p = String(path ?? '').trim()
  try { p = decodeURIComponent(p) } catch { /* keep as is */ }
  return p.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '').toLowerCase()
}

/** Every image in use: portrait key -> the names wearing it (actors' portraits and prototype tokens, and tokens placed on scenes). */
export function usedPortraits () {
  const used = new Map()
  const note = (src, name) => {
    const k = portraitKey(src)
    if (!k || k === portraitKey(DEFAULT_IMG)) return
    const list = used.get(k) ?? []
    if (name && !list.includes(name)) list.push(name)
    used.set(k, list)
  }
  try {
    for (const a of globalThis.game?.actors ?? []) {
      note(a.img, a.name)
      note(a.prototypeToken?.texture?.src, a.name)
    }
    for (const s of globalThis.game?.scenes ?? []) for (const t of s.tokens ?? []) note(t.texture?.src, t.name)
  } catch (err) { console.warn(`${MODULE_ID} | portraits in use`, err) }
  return used
}

function galleryHtml (g, state, busy) {
  if (!g?.open) return ''
  const dis = busy ? 'disabled' : ''
  const chosen = state.portraitPath
  const rel = g.dir.startsWith(SPC_PORTRAIT_DIR) ? g.dir.slice(SPC_PORTRAIT_DIR.length).replace(/^\//, '') : g.dir
  const crumbs = `<span class="vtm-forge-quiet"><i class="fa-solid fa-folder-open"></i> SPCs${rel ? ` / ${esc(fileName(rel))}` : ''}</span>`
  const up = g.dir !== SPC_PORTRAIT_DIR ? `<button type="button" data-portrait-dir="${esc(g.dir.split('/').slice(0, -1).join('/'))}" ${dis}><i class="fa-solid fa-arrow-up"></i> Up</button>` : ''
  const dirs = g.dirs.map(d => `<button type="button" data-portrait-dir="${esc(d)}" ${dis}><i class="fa-solid fa-folder"></i> ${esc(fileName(d))}</button>`).join('')
  let body = ''
  if (g.loading) body = '<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> Reading the folder…</p>'
  else if (g.error) body = `<p class="vtm-forge-error">${esc(g.error)}</p>`
  else if (!g.files?.length) body = '<p class="vtm-forge-quiet">No images in this folder.</p>'
  let usedCount = 0
  if (!body) {
    // 0.43.0: a face some actor (or a token on a scene) already wears is dimmed, with who has it
    const used = usedPortraits()
    body = `<div class="vtm-forge-gallery-grid">${g.files.map(f => {
      const name = fileName(f)
      const who = used.get(portraitKey(f))
      if (who) usedCount++
      const title = who ? `${name}\nAlready used by ${who.slice(0, 4).join(', ')}${who.length > 4 ? ` and ${who.length - 4} more` : ''}` : name
      return `<button type="button" class="vtm-forge-gallery-tile ${f === chosen ? 'chosen' : ''} ${who ? 'used' : ''}" data-portrait-pick="${esc(f)}" data-name="${esc(name.toLowerCase())}" title="${esc(title)}" ${dis}><img src="${esc(f)}" loading="lazy" alt="">${who ? '<span class="vtm-forge-gallery-used"><i class="fa-solid fa-user-check"></i></span>' : ''}</button>`
    }).join('')}</div>`
  }
  const toAi = state.prepared ? '' : `<label class="vtm-forge-check" title="The AI reads the picked portrait and writes their appearance from it"><input type="checkbox" data-portrait-toai ${state.portraitToAi === false ? '' : 'checked'} ${dis}> The AI writes their looks from this portrait</label>`
  const hideUsed = usedCount ? `<label class="vtm-forge-check" title="Dimmed faces already belong to an actor or a token"><input type="checkbox" data-portrait-hideused ${g.hideUsed ? 'checked' : ''}> Hide the ${usedCount} already used</label>` : ''
  return `<div class="vtm-forge-gallery ${g.hideUsed ? 'hide-used' : ''}">
    <div class="vtm-forge-row">${crumbs}${up}${dirs}<input type="search" data-portrait-filter placeholder="Filter by file name" value="${esc(g.filter)}">${g.files ? `<span class="vtm-forge-quiet">${g.files.length} image${g.files.length === 1 ? '' : 's'}${usedCount ? `, ${usedCount} in use` : ''}</span>` : ''}${hideUsed}</div>
    ${body}
    <div class="vtm-forge-row">${toAi}<button type="button" data-portrait-refresh ${dis}><i class="fa-solid fa-rotate"></i> Refresh</button></div>
  </div>`
}

/** The portrait thumbnail, its buttons, and (when open) the browser. `compact`: the smaller row for the request form. */
export function portraitPanel (state, { busy = false, compact = false } = {}) {
  const dis = busy ? 'disabled' : ''
  const c = portraitChoice(state)
  const g = state.portraitGallery
  const swapBack = c.from === 'picked' && sourceImage(state) ? `<button type="button" data-act="portrait-use-attached" ${dis}><i class="fa-solid fa-paperclip"></i> Use the attached image</button>` : ''
  return `<div class="vtm-forge-portrait-picker ${compact ? 'compact' : ''}">
    <img class="vtm-forge-portrait-thumb" src="${esc(c.src)}" alt="" title="${esc(c.label)}">
    <div class="vtm-forge-portrait-actions">
      <span class="vtm-forge-quiet vtm-forge-portrait-label">${compact ? 'Portrait: ' : ''}${esc(c.label)}</span>
      <button type="button" data-act="portrait-browse" ${dis}><i class="fa-solid fa-images"></i> ${g?.open && !corePicker() ? 'Hide SPC portraits' : 'Browse SPC portraits'}</button>
      <button type="button" data-act="pick-portrait" ${dis}><i class="fa-solid fa-folder-open"></i> Other file…</button>
      ${swapBack}
      ${corePicker() && !state.prepared ? `<label class="vtm-forge-check" title="The AI reads the picked portrait and writes their appearance from it"><input type="checkbox" data-portrait-toai ${state.portraitToAi === false ? '' : 'checked'} ${dis}> The AI writes their looks from it</label>` : ''}
      ${c.from !== 'default' ? `<button type="button" data-act="clear-portrait" ${dis}>Use default</button>` : ''}
      ${state.prepared && c.from !== 'default' ? `<button type="button" data-act="portrait-describe" class="${state.portraitChanged ? 'vtm-forge-primary' : ''}" ${dis} title="Have the AI rewrite only their appearance so it matches this portrait"><i class="fa-solid fa-eye"></i> Describe looks from this portrait</button>` : ''}
    </div>
  </div>${galleryHtml(g, state, busy)}`
}

async function loadGallery (g) {
  g.loading = true
  g.error = ''
  try {
    const res = await FP().browse('data', g.dir)
    g.files = (res.files ?? []).filter(f => IMAGE_RE.test(f)).sort((a, b) => fileName(a).localeCompare(fileName(b)))
    g.dirs = res.dirs ?? []
  } catch (err) {
    console.warn(`${MODULE_ID} | portrait browser`, err)
    g.files = []
    g.dirs = []
    g.error = `Couldn't read ${g.dir}: ${err.message}`
  }
  g.loading = false
}

/** An image already in Foundry's data folder, as an image attachment for the AI. */
async function attachmentFromPath (path) {
  const blob = await (await fetch(path)).blob()
  const att = await readAttachment(new File([blob], fileName(path), { type: blob.type || 'image/jpeg' }))
  att.path = path
  att.fromGallery = true
  return att
}

/* ------------------------------------------------ 0.48.0: the portrait writes the looks */

/**
 * The image the AI should read as this character's portrait, or null: the picked one (unless
 * "Also show the picked image to the AI" is off), the attached source image, or an edited actor's
 * own portrait. `force`: ignore that checkbox (the "Describe from the portrait" button).
 */
export async function portraitForAi (state, { force = false } = {}) {
  const c = portraitChoice(state)
  if (c.from === 'default') return null
  if (c.from === 'attached') return sourceImage(state)
  if (c.from === 'picked' && state.portraitToAi === false && !force) return null
  const have = (state.attachments ?? []).find(a => a.kind === 'image' && a.dataUrl && a.path && portraitKey(a.path) === portraitKey(c.src))
  if (have) return have
  if (/\.svg$/i.test(c.src) || portraitKey(c.src) === portraitKey(DEFAULT_IMG)) return null
  try { return await attachmentFromPath(c.src) } catch (err) {
    console.warn(`${MODULE_ID} | reading the portrait for the AI`, err)
    return null
  }
}

/**
 * What a generation sends: the portrait first (when there is one), then the other attachments.
 * A gallery image that is no longer the portrait is left out. Returns { attachments, portrait }.
 */
export async function aiAttachments (state, opts = {}) {
  const p = await portraitForAi(state, opts)
  const rest = (state.attachments ?? []).filter(a => a !== p && !a.fromGallery && !(p?.path && a.path && portraitKey(a.path) === portraitKey(p.path)))
  return { attachments: p ? [p, ...rest] : rest, portrait: !!p }
}

/** The request line that ties the looks to the portrait. `field`: where the looks go in the reply. */
export function portraitLine (field) {
  return `PORTRAIT: the first attached image is this character's portrait. Write ${field} from it: apparent age, build, skin, hair, face, clothes and anything they wear or carry, as the picture shows them. Never contradict it; where it shows nothing (height, voice, scent), invent details that fit it. Describe the person, not the picture: no "in the photo", framing, camera or lighting talk. Everything else about them may draw on the picture too, but the request and brief come first.`
}

/** The revision instruction for the "Describe from the portrait" button. */
export function describeFromPortrait (field, also = '') {
  return `Rewrite ${field} so it matches the attached portrait exactly, which is now this character's face: apparent age, build, skin, hair, face, clothes and what they wear or carry, as the picture shows them. Where it shows nothing, keep or invent details that fit. Describe the person, not the picture. ${also}Change nothing else.`
}

/** Wire the panel. `on` and `redraw` are the tab's own. */
export function bindPortrait (state, on, redraw) {
  const pick = async path => {
    if (state.prepared && path !== state.portraitPath) state.portraitChanged = true
    state.portraitPath = path
    state.portraitOff = false
    // Before anything is generated, the picked image is the character's source: the AI sees it too
    if (!state.prepared && state.portraitToAi !== false) {
      try {
        const att = await attachmentFromPath(path)
        state.attachments = [...(state.attachments ?? []).filter(a => !a.fromGallery), att]
      } catch (err) { console.warn(`${MODULE_ID} | attaching the picked portrait`, err) }
    }
    redraw()
  }
  on('[data-act="portrait-browse"]', async (e, n) => {
    // 0.48.2: the suite's SPC portrait picker (Chronicle Core 0.8), docked to the Forge window
    const core = corePicker()
    if (core) {
      if (state.portraitGallery) state.portraitGallery.open = false
      const path = await core.pick({ anchor: n?.closest?.('.application, .app') ?? null, title: 'Portrait', dir: state.portraitPath && String(state.portraitPath).startsWith(SPC_PORTRAIT_DIR) ? String(state.portraitPath).split('/').slice(0, -1).join('/') : null })
      if (path) await pick(path)
      return
    }
    const g = (state.portraitGallery ??= newGallery())
    g.open = !g.open
    if (g.open && !g.files) {
      g.loading = true
      redraw()
      await loadGallery(g)
    }
    redraw()
  })
  on('[data-portrait-dir]', async (e, n) => {
    const g = (state.portraitGallery ??= newGallery())
    g.dir = n.dataset.portraitDir || SPC_PORTRAIT_DIR
    g.files = null
    g.scroll = 0
    g.loading = true
    redraw()
    await loadGallery(g)
    redraw()
  })
  on('[data-portrait-refresh]', async () => {
    const g = (state.portraitGallery ??= newGallery())
    g.loading = true
    redraw()
    await loadGallery(g)
    redraw()
  })
  // Filtering hides tiles in place, so typing never loses focus to a redraw
  on('[data-portrait-filter]', (e, n) => {
    const g = (state.portraitGallery ??= newGallery())
    g.filter = n.value
    const q = n.value.trim().toLowerCase()
    for (const tile of n.closest('.vtm-forge-gallery')?.querySelectorAll('.vtm-forge-gallery-tile') ?? []) tile.hidden = !!q && !tile.dataset.name.includes(q)
  }, 'input')
  on('[data-portrait-toai]', (e, n) => { state.portraitToAi = n.checked }, 'change')
  // hiding the used ones is a class on the browser, so the grid isn't redrawn
  on('[data-portrait-hideused]', (e, n) => {
    if (state.portraitGallery) state.portraitGallery.hideUsed = n.checked
    n.closest('.vtm-forge-gallery')?.classList.toggle('hide-used', n.checked)
  }, 'change')
  on('.vtm-forge-gallery-grid', (e, n) => { if (state.portraitGallery) state.portraitGallery.scroll = n.scrollTop }, 'scroll')
  on('[data-portrait-pick]', (e, n) => pick(n.dataset.portraitPick))
  on('[data-act="pick-portrait"]', () => {
    new (FP())({
      type: 'image',
      current: state.portraitPath || `${SPC_PORTRAIT_DIR}/`,
      callback: path => pick(path)
    }).render(true)
  })
  on('[data-act="clear-portrait"]', () => {
    state.portraitPath = ''
    state.portraitOff = true
    redraw()
  })
  on('[data-act="portrait-use-attached"]', () => {
    if (state.prepared) state.portraitChanged = true
    state.portraitPath = ''
    state.portraitOff = false
    redraw()
  })
}

/** After a redraw: apply the saved filter and scroll the grid back to where it was. */
export function restoreGallery (root, state) {
  const g = state.portraitGallery
  if (!g?.open) return
  const q = String(g.filter ?? '').trim().toLowerCase()
  if (q) for (const tile of root.querySelectorAll('.vtm-forge-gallery-tile')) tile.hidden = !tile.dataset.name.includes(q)
  const grid = root.querySelector('.vtm-forge-gallery-grid')
  if (grid && g.scroll) grid.scrollTop = g.scroll
}

const slug = name => String(name).replace(/\.[^.]+$/, '').normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'portrait'

async function ensureDir (path) {
  let at = ''
  for (const part of path.split('/')) {
    at = at ? `${at}/${part}` : part
    try { await FP().browse('data', at) } catch { try { await FP().createDirectory('data', at) } catch (err) { if (!/exists/i.test(err.message)) throw err } }
  }
}

/** Upload an attached image into the SPC portraits folder, reusing a same-named, same-sized file already there. */
async function uploadAttachment (att) {
  const original = att.file ?? null
  const blob = original ?? await (await fetch(att.dataUrl)).blob()
  const ext = original ? (/\.[a-z0-9]+$/i.exec(original.name)?.[0] ?? '.jpg').toLowerCase() : '.jpg'
  await ensureDir(SPC_PORTRAIT_DIR)
  const existing = (await FP().browse('data', SPC_PORTRAIT_DIR)).files ?? []
  let name = `${slug(att.name)}${ext}`
  const same = existing.find(f => fileName(f).toLowerCase() === name.toLowerCase())
  if (same) {
    try {
      const size = Number((await fetch(same, { method: 'HEAD' })).headers.get('content-length'))
      if (original && size === original.size) return same
    } catch { /* fall through to a new name */ }
    name = `${slug(att.name)}-${Date.now().toString(36)}${ext}`
  }
  const file = new File([blob], name, { type: blob.type || 'image/jpeg' })
  const res = await FP().upload('data', SPC_PORTRAIT_DIR, file, {}, { notify: false })
  const path = res?.path ?? (typeof res === 'string' ? res : '')
  if (!path) throw new Error(res?.message || 'the upload returned no path')
  return path
}

/**
 * The image path to write on the actor ('' = leave an edited actor's image alone; a new
 * actor then gets the default). Uploads an attached source image the first time it's needed.
 */
export async function resolvePortrait (state) {
  if (state.portraitOff) return state.currentImg ? DEFAULT_IMG : ''
  if (state.portraitPath) return state.portraitPath
  const att = sourceImage(state)
  if (!att) return ''
  if (!att.path) {
    try {
      att.path = await uploadAttachment(att)
    } catch (err) {
      console.error(`${MODULE_ID} | saving the portrait`, err)
      ui.notifications?.warn(`Couldn't save the attached image as the portrait (${err.message}). The actor gets the default image; pick one with Browse SPC portraits.`)
      return ''
    }
  }
  return att.path
}
