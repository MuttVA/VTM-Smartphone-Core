// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

/**
 * VtM Chronicle Suite — Core 0.8.0: the SPC portrait picker
 *
 * One picker for every place in the suite that chooses a character picture
 * (the phone's picture sheet, Nightfeed's City accounts, the Forge, Mind's
 * Theater, Contacts). It shows the SPC portraits folder
 * (Data/tokenizer/npc-images/SPCs, the Forge's folder) and every subfolder:
 *
 *   const api = game.modules.get('vtm-chronicle-core').api
 *   const path  = await api.portraits.pick({ anchor: myWindowEl, title: 'Contact photo' })
 *   const paths = await api.portraits.pick({ anchor, multi: true })   // array, or null
 *
 * It docks beside `anchor` (a window) when there is room, else it opens in
 * the middle of the screen. Big thumbnails with a size slider, a preview of
 * the hovered or selected face (size, shape, date, who already wears it),
 * search (file name, folder, or the name of whoever wears it), folder chips,
 * an in use / unused filter, sorting (newest, oldest, largest, folder,
 * unused first, name) and crop / whole-picture thumbnails. Click selects,
 * double-click (or Enter, or the Use button) takes it; with `multi` clicks
 * pick several. Arrow keys move, / searches, Escape closes. "Other file…"
 * opens Foundry's own file picker. Faces can be dragged out onto a drop zone.
 *
 * Faces in use: actors' portraits and prototype tokens, tokens on scenes,
 * Mind's Theater suites, plus anything a module registers with
 * `api.portraits.registerUsed(() => [[src, name], ...])` (Nightfeed does,
 * for its city accounts). Only users who may browse files (the GM, usually)
 * can use it: check `api.portraits.available()` first.
 */

export const SPC_DIR = 'tokenizer/npc-images/SPCs'
const IMAGE_RE = /\.(png|jpe?g|webp|gif|avif)$/i
const HASHY = /^[0-9a-f]{16,}/i
const MIN_W = 540
const MAX_MULTI = 12
const SIZES = { min: 90, max: 280, step: 10, def: 150 }
const SORTS = [
  ['new', 'Newest added'],
  ['old', 'Oldest added'],
  ['big', 'Largest file'],
  ['unused', 'Unused first'],
  ['folder', 'By folder'],
  ['name', 'File name']
]

const FP = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker
const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const decode = s => { try { return decodeURIComponent(String(s)) } catch { return String(s) } }
const fileName = path => decode(String(path).split('/').pop())
const stem = path => fileName(path).replace(/\.[^.]+$/, '')
const store = {
  get: (k, d = '') => { try { return globalThis.localStorage?.getItem(`vtm-chronicle-core.portraits.${k}`) ?? d } catch { return d } },
  set: (k, v) => { try { globalThis.localStorage?.setItem(`vtm-chronicle-core.portraits.${k}`, String(v)) } catch { /* private window */ } }
}
const clamp = (n, a, b) => Math.max(a, Math.min(b, n))

/** A path compared loosely: decoded, no host or leading slash, lower case. */
export function pathKey (path) {
  return decode(String(path ?? '').trim()).replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '').toLowerCase()
}

/** Can this user read the folder? */
export function available () {
  try { return !!game.user?.isGM || !!game.user?.can?.('FILES_BROWSE') } catch { return false }
}

/* ---------------------------------------------------------------- faces in use */

const usedSources = new Set()
/** A module adds faces it uses: `fn` returns [[src, name], ...]. Returns a function that removes it. */
export function registerUsed (fn) {
  if (typeof fn !== 'function') return () => {}
  usedSources.add(fn)
  return () => usedSources.delete(fn)
}

function usedFaces (extra) {
  const used = new Map()
  const note = (src, name, actor = null) => {
    const k = pathKey(src)
    if (!k || k.endsWith('mystery-man.svg')) return
    const e = used.get(k) ?? { names: [], actor: null }
    if (name && !e.names.includes(name)) e.names.push(name)
    e.actor ??= actor
    used.set(k, e)
  }
  try {
    for (const a of chronicleActors()) {
      note(a.img, a.name, a)
      note(a.prototypeToken?.texture?.src, a.name, a)
      const suite = a.flags?.['minds-theater']?.portraits
      if (Array.isArray(suite)) for (const p of suite) if (p?.src) note(p.src, a.name, a)
    }
    for (const s of game.scenes ?? []) for (const t of s.tokens ?? []) note(t.texture?.src, t.name)
  } catch (err) { console.warn('vtm-chronicle-core | portraits in use', err) }
  for (const fn of [...usedSources, extra]) {
    if (typeof fn !== 'function') continue
    try { for (const [src, name] of fn() ?? []) note(src, name) } catch (err) { console.warn('vtm-chronicle-core | portraits in use (module)', err) }
  }
  return used
}

/* ---------------------------------------------------------------- the folder */
// Core 0.9.1: the list is no longer kept for the whole session. The picker
// re-reads the folder every time it opens (showing the last list at once),
// and faces() re-reads when the list is older than FRESH_MS, so pictures
// dropped into the SPC folder show up without reloading Foundry.
const FRESH_MS = 20000

let index = null // { files: [{ path, key, folder, name, i }], folders: Map(folder -> count), error, at }
let indexing = null
const meta = new Map() // path -> { size, mtime, w, h }
let probing = null

async function readIndex (force = false) {
  if (index && !force) return index
  if (indexing) return indexing
  indexing = (async () => {
    const files = []
    const folders = new Map()
    let error = ''
    const walk = async (dir, depth) => {
      let res
      try { res = await FP().browse('data', dir) } catch (err) {
        if (dir === SPC_DIR) error = `Couldn't read ${SPC_DIR}: ${err.message}`
        return
      }
      const rel = dir === SPC_DIR ? '' : decode(dir.slice(SPC_DIR.length + 1))
      const imgs = (res?.files ?? []).filter(f => IMAGE_RE.test(f))
      folders.set(rel, imgs.length)
      for (const f of imgs) files.push({ path: f, key: pathKey(f), folder: rel, name: fileName(f), i: files.length })
      if (depth < 3) for (const d of (res?.dirs ?? []).slice(0, 60)) await walk(d, depth + 1)
    }
    await walk(SPC_DIR, 0)
    index = { files, folders, error, at: Date.now() }
    indexing = null
    return index
  })()
  return indexing
}

/** Date and size of every file (HEAD requests, a few at a time). Resolves when done. */
function probeMeta (files, onDone) {
  if (probing) return probing.then(onDone)
  const todo = files.filter(f => !meta.get(f.path)?.probed)
  if (!todo.length) { onDone?.(); return Promise.resolve() }
  let at = 0
  const worker = async () => {
    while (at < todo.length) {
      const f = todo[at++]
      const m = meta.get(f.path) ?? {}
      try {
        const r = await fetch(f.path, { method: 'HEAD', cache: 'no-cache' })
        m.size = Number(r.headers.get('content-length')) || 0
        m.mtime = Date.parse(r.headers.get('last-modified') ?? '') || 0
      } catch { /* leave unknown */ }
      m.probed = true
      meta.set(f.path, m)
    }
  }
  probing = Promise.all(Array.from({ length: 6 }, worker)).then(() => { probing = null; onDone?.() })
  return probing
}

/**
 * Core 0.8.1: every picture in the SPC portraits folder, without opening the
 * picker. `{ unused: true }` leaves out faces already in use (see usedFaces;
 * `used` adds a module's own). Resolves to [{ path, folder, name }].
 */
export async function faces ({ unused = false, used = null } = {}) {
  if (!available()) return []
  const idx = await readIndex(!index || Date.now() - index.at > FRESH_MS)
  const taken = unused ? usedFaces(used) : null
  return idx.files.filter(f => !taken || !taken.has(f.key)).map(f => ({ path: f.path, folder: f.folder, name: f.name }))
}

/* ---------------------------------------------------------------- the picker */

let current = null

/** Close the open picker, if any (its pick resolves null). */
export function close () { current?.close(null) }

function zAbove (el) {
  let z = 0
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    const v = Number(getComputedStyle(n).zIndex)
    if (Number.isFinite(v)) z = Math.max(z, v)
  }
  return z + 1
}

function bytes (n) {
  if (!n) return ''
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`
  return `${Math.round(n / 1024)} KB`
}
function shapeOf (m) {
  if (!m?.w || !m?.h) return ''
  const r = m.w / m.h
  return r < 0.9 ? 'Portrait' : r > 1.12 ? 'Landscape' : 'Square'
}

/**
 * Open the picker. Resolves with the chosen path (an array with `multi`), or null when closed.
 * Options: anchor (element to dock beside), title, multi, dir (folder to start on, relative to
 * SPCs or a full path), used (() => [[src, name], ...] extra faces in use), onOther (() =>
 * Promise<path>) to replace Foundry's picker for "Other file…", confirm (the Use button's label).
 */
export function pick ({ anchor = null, title = 'SPC portraits', multi = false, dir = null, used = null, onOther = null, confirm = '' } = {}) {
  current?.close(null)
  return new Promise(resolve => {
    const startFolder = dir == null ? store.get('folder', '*') : String(dir).startsWith(SPC_DIR) ? decode(String(dir).slice(SPC_DIR.length + 1)) : String(dir)
    const v = {
      folder: startFolder,
      q: '',
      show: store.get('show', 'all'),
      sort: store.get('sort', 'new'),
      size: clamp(Number(store.get('size', SIZES.def)) || SIZES.def, SIZES.min, SIZES.max),
      fit: store.get('fit', 'crop'),
      selected: null,
      hover: null,
      picked: []
    }
    if (!SORTS.some(([id]) => id === v.sort)) v.sort = 'new'
    let faces = usedFaces(used)
    const tiles = new Map() // path -> element
    let shown = [] // files in view order
    let done = false
    let raf = 0
    let last = ''
    let width = clamp(Number(store.get('width', 820)) || 820, MIN_W, 1400)

    const el = document.createElement('section')
    el.className = 'vtmc-pk'
    el.setAttribute('role', 'dialog')
    el.setAttribute('aria-label', title)
    el.innerHTML = `
      <div class="vtmc-pk-grip" title="Drag to resize"></div>
      <header class="vtmc-pk-head">
        <span class="vtmc-pk-title"><i class="fa-solid fa-images"></i> ${esc(title)}</span>
        <span class="vtmc-pk-count"></span>
        <label class="vtmc-pk-size" title="Thumbnail size"><i class="fa-solid fa-image"></i><input type="range" min="${SIZES.min}" max="${SIZES.max}" step="${SIZES.step}" value="${v.size}" data-k="size"><i class="fa-solid fa-image fa-lg"></i></label>
        <button type="button" class="vtmc-pk-btn vtmc-pk-icon" data-act="refresh" title="Read the folder again"><i class="fa-solid fa-rotate"></i></button>
        <button type="button" class="vtmc-pk-btn vtmc-pk-icon" data-act="close" title="Close (Esc)"><i class="fa-solid fa-xmark"></i></button>
      </header>
      <div class="vtmc-pk-bar">
        <label class="vtmc-pk-search"><i class="fa-solid fa-magnifying-glass"></i><input type="search" data-k="q" placeholder="Search name, folder or who wears it  ( / )"></label>
        <select class="vtmc-pk-select" data-k="show" title="Show">
          <option value="all">All faces</option><option value="unused">Unused only</option><option value="used">In use only</option>
        </select>
        <select class="vtmc-pk-select" data-k="sort" title="Sort">${SORTS.map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select>
        <div class="vtmc-pk-seg" title="Thumbnails">
          <button type="button" class="vtmc-pk-btn" data-fit="crop" title="Fill the tile (faces cropped)"><i class="fa-solid fa-crop-simple"></i></button>
          <button type="button" class="vtmc-pk-btn" data-fit="whole" title="Show the whole picture"><i class="fa-solid fa-expand"></i></button>
        </div>
      </div>
      <nav class="vtmc-pk-folders"></nav>
      <div class="vtmc-pk-main">
        <div class="vtmc-pk-gridwrap"><div class="vtmc-pk-grid"></div><p class="vtmc-pk-msg"></p></div>
        <aside class="vtmc-pk-preview"></aside>
      </div>
      <footer class="vtmc-pk-foot">
        <span class="vtmc-pk-hint"></span>
        <button type="button" class="vtmc-pk-btn" data-act="other"><i class="fa-solid fa-folder-open"></i> Other file…</button>
        ${multi ? '<button type="button" class="vtmc-pk-btn" data-act="unpick">Clear</button>' : ''}
        <button type="button" class="vtmc-pk-btn is-primary" data-act="use" disabled></button>
      </footer>`
    document.body.appendChild(el)
    const $ = s => el.querySelector(s)
    const grid = $('.vtmc-pk-grid')
    const wrap = $('.vtmc-pk-gridwrap')
    $('[data-k="show"]').value = v.show
    $('[data-k="sort"]').value = v.sort

    const finish = value => {
      if (done) return
      done = true
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKey, true)
      el.remove()
      if (current === api) current = null
      resolve(value ?? null)
    }
    const api = { close: finish, element: el }
    current = api

    /* ------------------------------------------------ placement */
    const place = () => {
      raf = requestAnimationFrame(place)
      if (anchor && !anchor.isConnected) return finish(null)
      const r = anchor?.getBoundingClientRect?.()
      const vw = window.innerWidth
      const vh = window.innerHeight
      const key = [r?.left, r?.right, r?.top, r?.bottom, r?.width, vw, vh, width].map(n => Math.round(n ?? -1)).join(',')
      if (key === last) return
      last = key
      const live = r && r.width > 40 && r.height > 80
      let side = 'over'
      let left
      let w
      const gap = 6
      if (live) {
        const spaceR = vw - r.right - gap - 8
        const spaceL = r.left - gap - 8
        if (spaceR >= MIN_W) { side = 'right'; w = Math.min(width, spaceR); left = r.right + gap } else if (spaceL >= MIN_W) { side = 'left'; w = Math.min(width, spaceL); left = r.left - gap - w }
      }
      if (side === 'over') { w = Math.min(Math.max(width, 900), vw - 24); left = (vw - w) / 2 }
      const top = 16
      const h = vh - 32
      Object.assign(el.style, { left: `${Math.round(left)}px`, top: `${top}px`, width: `${Math.round(w)}px`, height: `${Math.round(h)}px`, zIndex: String(Math.max(anchor ? zAbove(anchor) : 0, 200)) })
      el.dataset.side = side
      el.classList.toggle('is-narrow', w < 700)
    }

    /* ------------------------------------------------ the grid */
    const tileFor = f => {
      let t = tiles.get(f.path)
      if (t) return t
      t = document.createElement('div')
      t.className = 'vtmc-pk-tile'
      t.dataset.path = f.path
      t.draggable = true
      t.innerHTML = `<img src="${esc(f.path)}" loading="lazy" decoding="async" alt="" draggable="false"><span class="vtmc-pk-badges"></span>${HASHY.test(f.name) ? '' : `<span class="vtmc-pk-name">${esc(stem(f.path))}</span>`}`
      t.querySelector('img').addEventListener('load', ev => {
        const m = meta.get(f.path) ?? {}
        m.w = ev.target.naturalWidth
        m.h = ev.target.naturalHeight
        meta.set(f.path, m)
        if (v.selected === f.path || v.hover === f.path) drawPreview()
      }, { once: true })
      tiles.set(f.path, t)
      return t
    }
    const paintBadges = (f, t) => {
      const who = faces.get(f.key)
      const n = v.picked.indexOf(f.path) + 1
      t.classList.toggle('is-used', !!who)
      t.classList.toggle('is-picked', !!n)
      t.classList.toggle('is-selected', v.selected === f.path)
      t.title = who ? `In use: ${who.names.slice(0, 5).join(', ')}${who.names.length > 5 ? ` +${who.names.length - 5}` : ''}` : ''
      t.querySelector('.vtmc-pk-badges').innerHTML =
        (who ? `<span class="vtmc-pk-used"><i class="fa-solid fa-user-check"></i>${who.names.length > 1 ? ` ${who.names.length}` : ''}</span>` : '') +
        (n && multi ? `<span class="vtmc-pk-n">${n}</span>` : '')
    }

    const view = () => {
      if (!index) return
      const q = v.q.trim().toLowerCase()
      const terms = q.split(/\s+/).filter(Boolean)
      let list = index.files.filter(f => {
        if (v.folder !== '*' && f.folder !== v.folder) return false
        const who = faces.get(f.key)
        if (v.show === 'used' && !who) return false
        if (v.show === 'unused' && who) return false
        if (!terms.length) return true
        const hay = `${f.name} ${f.folder} ${(who?.names ?? []).join(' ')}`.toLowerCase()
        return terms.every(t => hay.includes(t))
      })
      const m = f => meta.get(f.path) ?? {}
      const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })
      const sorts = {
        new: (a, b) => (m(b).mtime || 0) - (m(a).mtime || 0) || b.i - a.i,
        old: (a, b) => (m(a).mtime || Infinity) - (m(b).mtime || Infinity) || a.i - b.i,
        big: (a, b) => (m(b).size || 0) - (m(a).size || 0) || byName(a, b),
        unused: (a, b) => (faces.has(a.key) - faces.has(b.key)) || (m(b).mtime || 0) - (m(a).mtime || 0) || byName(a, b),
        folder: (a, b) => (a.folder ? 0 : 1) - (b.folder ? 0 : 1) || a.folder.localeCompare(b.folder) || byName(a, b),
        name: byName
      }
      list = list.sort(sorts[v.sort] ?? sorts.new)
      shown = list
      const els = list.map(f => { const t = tileFor(f); paintBadges(f, t); return t })
      grid.replaceChildren(...els)
      const total = v.folder === '*' ? index.files.length : (index.folders.get(v.folder) ?? 0)
      $('.vtmc-pk-count').textContent = list.length === total ? `${total}` : `${list.length} of ${total}`
      const msg = $('.vtmc-pk-msg')
      msg.hidden = list.length > 0
      msg.innerHTML = index.error ? esc(index.error) : !index.files.length ? `No pictures in <code>${SPC_DIR}</code> yet.` : 'Nothing matches. Try another folder, filter or search.'
      drawFolders()
    }

    const drawFolders = () => {
      if (!index) return
      const names = [...index.folders.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b))
      const chip = (id, label, n, icon) => `<button type="button" class="vtmc-pk-btn vtmc-pk-chip ${v.folder === id ? 'is-on' : ''}" data-folder="${esc(id)}"><i class="fa-solid ${icon}"></i> ${esc(label)} <em>${n}</em></button>`
      $('.vtmc-pk-folders').innerHTML =
        chip('*', 'All folders', index.files.length, 'fa-layer-group') +
        (names.length ? chip('', 'Top folder', index.folders.get('') ?? 0, 'fa-folder-open') : '') +
        names.map(n => chip(n, n, index.folders.get(n) ?? 0, 'fa-folder')).join('')
    }

    /* ------------------------------------------------ preview */
    const drawPreview = () => {
      const p = $('.vtmc-pk-preview')
      const path = v.hover ?? v.selected
      const f = path && index?.files.find(x => x.path === path)
      if (!f) {
        p.innerHTML = `<div class="vtmc-pk-pv-empty"><i class="fa-solid fa-image-portrait"></i><p>${multi ? 'Click faces to pick them.' : 'Click a face to preview it.'}<br>Double-click to use it straight away.</p></div>`
        return
      }
      const m = meta.get(f.path) ?? {}
      const who = faces.get(f.key)
      const isPicked = v.picked.includes(f.path)
      const facts = [
        m.w ? `${m.w} × ${m.h}` : '',
        shapeOf(m),
        bytes(m.size),
        m.mtime ? `added ${new Date(m.mtime).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}` : ''
      ].filter(Boolean)
      p.innerHTML = `
        <div class="vtmc-pk-pv-img"><img src="${esc(f.path)}" alt=""></div>
        <div class="vtmc-pk-pv-info">
          <strong title="${esc(f.name)}">${esc(HASHY.test(f.name) ? 'Unnamed picture' : stem(f.path))}</strong>
          <span class="vtmc-pk-pv-folder"><i class="fa-solid fa-folder"></i> ${esc(f.folder || 'Top folder')}</span>
          ${facts.length ? `<span class="vtmc-pk-pv-facts">${esc(facts.join(' · '))}</span>` : ''}
          ${who ? `<span class="vtmc-pk-pv-who"><i class="fa-solid fa-user-check"></i> In use by ${esc(who.names.slice(0, 6).join(', '))}${who.names.length > 6 ? ` and ${who.names.length - 6} more` : ''}</span>` : '<span class="vtmc-pk-pv-free"><i class="fa-solid fa-circle-check"></i> Not used by anyone yet</span>'}
        </div>
        ${v.hover && v.hover !== v.selected ? '' : `<div class="vtmc-pk-pv-act">${multi
          ? `<button type="button" class="vtmc-pk-btn ${isPicked ? '' : 'is-primary'}" data-act="toggle">${isPicked ? '<i class="fa-solid fa-minus"></i> Unpick' : '<i class="fa-solid fa-plus"></i> Pick'}</button>`
          : '<button type="button" class="vtmc-pk-btn is-primary" data-act="use"><i class="fa-solid fa-check"></i> Use this picture</button>'}</div>`}`
    }

    const drawFoot = () => {
      const n = v.picked.length
      const use = $('.vtmc-pk-foot [data-act="use"]')
      if (multi) {
        $('.vtmc-pk-hint').textContent = n ? `${n} picked` : 'Click faces to pick them (up to 12).'
        use.disabled = !n
        use.innerHTML = `<i class="fa-solid fa-check"></i> ${confirm || (n > 1 ? `Use ${n}` : 'Use')}`
        $('.vtmc-pk-foot [data-act="unpick"]').hidden = !n
      } else {
        $('.vtmc-pk-hint').textContent = v.selected ? 'Double-click or Enter to use it.' : 'Click a face to preview it.'
        use.disabled = !v.selected
        use.innerHTML = `<i class="fa-solid fa-check"></i> ${confirm || 'Use this picture'}`
      }
    }

    const repaint = () => { for (const f of shown) paintBadges(f, tiles.get(f.path)); drawPreview(); drawFoot() }
    const select = (path, { scroll = false } = {}) => {
      v.selected = path
      repaint()
      if (scroll) tiles.get(path)?.scrollIntoView({ block: 'nearest' })
    }
    const togglePick = path => {
      const i = v.picked.indexOf(path)
      if (i >= 0) v.picked.splice(i, 1)
      else if (v.picked.length < MAX_MULTI) v.picked.push(path)
      else ui.notifications?.info(`${MAX_MULTI} at a time.`)
    }
    const confirmPick = () => {
      if (multi) { if (v.picked.length) finish([...v.picked]) } else if (v.selected) finish(v.selected)
    }

    const setSize = n => {
      v.size = clamp(n, SIZES.min, SIZES.max)
      el.style.setProperty('--pk-size', `${v.size}px`)
      store.set('size', v.size)
    }
    const setFit = fit => {
      v.fit = fit === 'whole' ? 'whole' : 'crop'
      el.classList.toggle('is-whole', v.fit === 'whole')
      for (const b of el.querySelectorAll('[data-fit]')) b.classList.toggle('is-on', b.dataset.fit === v.fit)
      store.set('fit', v.fit)
    }

    // Opening shows the last list straight away, then reads the folder again
    // and redraws only if pictures were added, removed or moved.
    const sameFiles = (a, b) => a.files.length === b.files.length && a.files.every((f, i) => f.path === b.files[i].path)
    const reread = async () => {
      const before = index
      await readIndex(true)
      if (done || !before || sameFiles(before, index)) return
      if (v.folder !== '*' && !index.folders.has(v.folder)) v.folder = '*'
      const top = wrap.scrollTop
      view(); wrap.scrollTop = top
      drawPreview(); drawFoot()
      probeMeta(index.files, () => { if (!done && ['new', 'old', 'big', 'unused'].includes(v.sort)) { const t = wrap.scrollTop; view(); wrap.scrollTop = t } if (!done) drawPreview() })
    }
    const load = async (force = false) => {
      if (!force && index && !indexing) {
        if (v.folder !== '*' && !index.folders.has(v.folder)) v.folder = '*'
        view(); drawPreview(); drawFoot()
        probeMeta(index.files, () => { if (!done && ['new', 'old', 'big', 'unused'].includes(v.sort)) { const top = wrap.scrollTop; view(); wrap.scrollTop = top } if (!done) drawPreview() })
        return reread()
      }
      $('.vtmc-pk-msg').hidden = false
      $('.vtmc-pk-msg').innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Reading the folder…'
      grid.replaceChildren()
      if (force) { tiles.clear(); faces = usedFaces(used) }
      await readIndex(force)
      if (done) return
      if (v.folder !== '*' && !index.folders.has(v.folder)) v.folder = '*'
      view()
      drawPreview()
      drawFoot()
      // Dates and sizes arrive in the background; re-sort once they're in, if the sort needs them.
      probeMeta(index.files, () => { if (!done && ['new', 'old', 'big', 'unused'].includes(v.sort)) { const top = wrap.scrollTop; view(); wrap.scrollTop = top } if (!done) drawPreview() })
    }

    const other = async () => {
      el.classList.add('is-waiting')
      let path = null
      try {
        path = onOther
          ? await onOther()
          : await new Promise(res => { new (FP())({ type: 'image', current: `${SPC_DIR}/`, callback: p => res(p) }).render(true) })
      } finally { el.classList.remove('is-waiting') }
      if (path) finish(multi ? [path] : path)
    }

    /* ------------------------------------------------ events */
    el.addEventListener('pointerdown', ev => ev.stopPropagation())
    el.addEventListener('click', ev => {
      ev.stopPropagation()
      const t = ev.target.closest('.vtmc-pk-tile')
      if (t) {
        if (multi) togglePick(t.dataset.path)
        select(t.dataset.path)
        return
      }
      const chip = ev.target.closest('[data-folder]')
      if (chip) {
        v.folder = chip.dataset.folder
        store.set('folder', v.folder)
        wrap.scrollTop = 0
        return view()
      }
      const fit = ev.target.closest('[data-fit]')
      if (fit) return setFit(fit.dataset.fit)
      const act = ev.target.closest('[data-act]')
      if (!act || act.disabled) return
      switch (act.dataset.act) {
        case 'close': return finish(null)
        case 'refresh': return load(true)
        case 'use': return confirmPick()
        case 'other': return other()
        case 'unpick': v.picked = []; return repaint()
        case 'toggle': if (v.selected) togglePick(v.selected); return repaint()
      }
    })
    el.addEventListener('dblclick', ev => {
      const t = ev.target.closest('.vtmc-pk-tile')
      if (!t) return
      ev.preventDefault()
      if (!multi) return finish(t.dataset.path)
      if (!v.picked.includes(t.dataset.path)) togglePick(t.dataset.path)
      finish([...v.picked])
    })
    grid.addEventListener('mouseover', ev => {
      const t = ev.target.closest('.vtmc-pk-tile')
      const p = t?.dataset.path ?? null
      if (p !== v.hover) { v.hover = p; drawPreview() }
    })
    grid.addEventListener('mouseleave', () => { if (v.hover) { v.hover = null; drawPreview() } })
    let qTimer = 0
    el.addEventListener('input', ev => {
      const k = ev.target.dataset.k
      if (k === 'q') { v.q = ev.target.value; clearTimeout(qTimer); qTimer = setTimeout(view, 120) }
      if (k === 'size') setSize(Number(ev.target.value))
    })
    el.addEventListener('change', ev => {
      const k = ev.target.dataset.k
      if (k === 'show' || k === 'sort') { v[k] = ev.target.value; store.set(k, v[k]); wrap.scrollTop = 0; view() }
    })
    // Faces can be dragged out (onto an account's picture, a token, an actor sheet).
    el.addEventListener('dragstart', ev => {
      const t = ev.target.closest?.('.vtmc-pk-tile')
      if (!t) return
      ev.dataTransfer.setData('text/plain', JSON.stringify({ type: 'Tile', texture: { src: t.dataset.path }, src: t.dataset.path }))
      ev.dataTransfer.setData('text/uri-list', t.dataset.path)
      ev.dataTransfer.effectAllowed = 'copy'
    })
    // The grip on the outer edge resizes; the width is remembered.
    $('.vtmc-pk-grip').addEventListener('pointerdown', ev => {
      ev.preventDefault()
      const startX = ev.clientX
      const startW = el.getBoundingClientRect().width
      const sign = el.dataset.side === 'left' ? -1 : 1
      const move = e => { width = clamp(startW + sign * (e.clientX - startX), MIN_W, 1400); last = '' }
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); store.set('width', Math.round(width)) }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
    })
    const columns = () => {
      const first = grid.firstElementChild
      if (!first) return 1
      const top = first.offsetTop
      let n = 0
      for (const c of grid.children) { if (c.offsetTop !== top) break; n++ }
      return Math.max(1, n)
    }
    const onKey = ev => {
      if (done || el.hidden) return
      const typing = ev.target?.matches?.('input[type="search"]')
      if (ev.key === 'Escape') {
        ev.stopImmediatePropagation(); ev.preventDefault()
        if (typing && v.q) { ev.target.value = ''; v.q = ''; return view() }
        return finish(null)
      }
      if (!el.contains(document.activeElement) && document.activeElement !== document.body) return
      if (ev.key === '/' && !typing) { ev.preventDefault(); return $('[data-k="q"]').focus() }
      if (ev.key === 'Enter' && !ev.target?.matches?.('button, select')) { ev.preventDefault(); return confirmPick() }
      if (typing || ev.target?.matches?.('select, input[type="range"]')) return
      const moves = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns(), ArrowUp: -columns() }
      if (moves[ev.key] && shown.length) {
        ev.preventDefault()
        const i = shown.findIndex(f => f.path === v.selected)
        const next = shown[clamp(i < 0 ? 0 : i + moves[ev.key], 0, shown.length - 1)]
        select(next.path, { scroll: true })
      }
      if (ev.key === ' ' && multi && v.selected) { ev.preventDefault(); togglePick(v.selected); repaint() }
    }
    window.addEventListener('keydown', onKey, true)

    setSize(v.size)
    setFit(v.fit)
    drawPreview()
    drawFoot()
    place()
    load()
    setTimeout(() => { if (!done) $('[data-k="q"]')?.focus({ preventScroll: true }) }, 30)
  })
}

export const Portraits = { SPC_DIR, available, pick, close, registerUsed, faces }
