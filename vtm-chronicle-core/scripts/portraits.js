/**
 * VtM Chronicle Suite — Core 0.7.0: the SPC portraits drawer
 *
 * A side drawer, docked to whatever window asked for it, that shows the
 * SPC portraits folder (Data/tokenizer/npc-images/SPCs, the same folder the
 * Forge uses) and its subfolders as a grid of faces. Any suite module can
 * open it instead of Foundry's file picker when it wants a character picture:
 *
 *   const api = game.modules.get('vtm-chronicle-core').api
 *   const path = await api.portraits.pick({ anchor: myWindowEl, title: 'Contact photo' })
 *   const paths = await api.portraits.pick({ anchor, multi: true })   // array, or null
 *
 * `anchor`: the element to dock to (a window, a card). The drawer sits on its
 * right edge, or its left when the right has no room, and follows it while it
 * moves. "Other file…" inside the drawer opens Foundry's own file picker.
 * Faces an actor or token already wears get a badge (`used(path)` adds more).
 * Only users who may browse files (the GM, usually) can use it: check
 * `api.portraits.available()` first.
 */

export const SPC_DIR = 'tokenizer/npc-images/SPCs'
const IMAGE_RE = /\.(png|jpe?g|webp|gif|avif)$/i
const WIDTH = 340
const MAX_MULTI = 12

const FP = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker
const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const fileName = path => { try { return decodeURIComponent(String(path).split('/').pop()) } catch { return String(path).split('/').pop() } }
const store = {
  get: k => { try { return globalThis.localStorage?.getItem(`vtm-chronicle-core.portraits.${k}`) ?? '' } catch { return '' } },
  set: (k, v) => { try { globalThis.localStorage?.setItem(`vtm-chronicle-core.portraits.${k}`, v) } catch { /* private window */ } }
}

/** A path compared loosely: decoded, no host or leading slash, lower case. */
export function pathKey (path) {
  let p = String(path ?? '').trim()
  try { p = decodeURIComponent(p) } catch { /* keep */ }
  return p.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '').toLowerCase()
}

/** Can this user read the folder? */
export function available () {
  try { return !!game.user?.isGM || !!game.user?.can?.('FILES_BROWSE') } catch { return false }
}

/** Every face in use: path key -> { names, actor } (actors' portraits and prototype tokens, tokens on scenes). */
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
    for (const a of game.actors ?? []) { note(a.img, a.name, a); note(a.prototypeToken?.texture?.src, a.name, a) }
    for (const s of game.scenes ?? []) for (const t of s.tokens ?? []) note(t.texture?.src, t.name)
  } catch (err) { console.warn('vtm-chronicle-core | portraits in use', err) }
  if (typeof extra === 'function') {
    try { for (const [src, name] of extra() ?? []) note(src, name) } catch (err) { console.warn('vtm-chronicle-core | portraits in use (extra)', err) }
  }
  return used
}

/** The z-index to sit at: just above the anchor's stacking ancestors. */
function zAbove (el) {
  let z = 0
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    const v = Number(getComputedStyle(n).zIndex)
    if (Number.isFinite(v)) z = Math.max(z, v)
  }
  return z + 1
}

let current = null

/** Close the open drawer, if any (its pick resolves null). */
export function close () { current?.close(null) }

/**
 * Open the drawer. Resolves with the picked path (or an array with `multi`), or null when closed.
 * Options: anchor (element), title, multi, dir (start folder), used (() => [[src, name], ...]),
 * onOther (() => Promise<path>) to replace Foundry's file picker for "Other file…".
 */
export function pick ({ anchor = null, title = 'SPC portraits', multi = false, dir = '', used = null, onOther = null } = {}) {
  current?.close(null)
  return new Promise(resolve => {
    const saved = store.get('dir')
    const g = { dir: dir || (saved.startsWith(SPC_DIR) ? saved : SPC_DIR), files: null, dirs: [], error: '', filter: '', loading: false, picked: [], hideUsed: store.get('hideUsed') === '1', scroll: 0 }
    const el = document.createElement('aside')
    el.className = 'vtmc-pd'
    document.body.appendChild(el)
    let raf = 0
    let last = ''
    let done = false

    const finish = value => {
      if (done) return
      done = true
      cancelAnimationFrame(raf)
      document.removeEventListener('keydown', onKey, true)
      el.remove()
      if (current === api) current = null
      resolve(value ?? null)
    }
    const api = { close: finish, element: el }
    current = api

    // Dock to the anchor, every frame it moves.
    const place = () => {
      raf = requestAnimationFrame(place)
      if (anchor && !anchor.isConnected) return finish(null)
      const r = anchor?.getBoundingClientRect?.() ?? { left: window.innerWidth / 2 - WIDTH / 2, right: window.innerWidth / 2 - WIDTH / 2, top: 60, bottom: window.innerHeight - 60, width: 0, height: window.innerHeight - 120 }
      const vw = window.innerWidth
      const vh = window.innerHeight
      const key = [r.left, r.right, r.top, r.bottom, vw, vh].map(Math.round).join(',')
      if (key === last) return
      last = key
      const hidden = anchor && (r.width < 40 || r.height < 120)
      el.hidden = !!hidden
      if (hidden) return
      const w = Math.min(WIDTH, vw - 8)
      let left = r.right - 2
      let side = 'right'
      if (left + w > vw - 4) {
        if (r.left - w + 2 >= 4) { left = r.left - w + 2; side = 'left' } else { left = vw - w - 4; side = 'over' }
      }
      const top = Math.max(4, r.top + 12)
      const bottom = Math.min(vh - 4, Math.max(r.bottom - 12, top + 360))
      el.style.left = `${Math.round(left)}px`
      el.style.top = `${Math.round(top)}px`
      el.style.width = `${w}px`
      el.style.height = `${Math.round(bottom - top)}px`
      el.style.zIndex = String(anchor ? zAbove(anchor) : 100)
      el.dataset.side = side
    }

    const applyFilter = () => {
      const q = g.filter.trim().toLowerCase()
      let shown = 0
      for (const t of el.querySelectorAll('.vtmc-pd-tile')) { t.hidden = !!q && !t.dataset.name.includes(q); if (!t.hidden) shown++ }
      const none = el.querySelector('.vtmc-pd-nomatch')
      if (none) none.hidden = shown > 0 || !q
    }

    const draw = () => {
      const rel = g.dir.startsWith(SPC_DIR) ? g.dir.slice(SPC_DIR.length).replace(/^\//, '') : g.dir
      const crumbs = ['SPCs', ...rel.split('/').filter(Boolean)]
      const crumbHtml = crumbs.map((c, i) => i === crumbs.length - 1
        ? `<strong>${esc(c)}</strong>`
        : `<button type="button" class="vtmc-pd-crumb" data-dir="${esc([SPC_DIR, ...crumbs.slice(1, i + 1)].join('/'))}">${esc(c)}</button><i class="fa-solid fa-chevron-right"></i>`).join('')
      const folders = g.dirs.length ? `<div class="vtmc-pd-folders">${g.dirs.map(d => `<button type="button" data-dir="${esc(d)}"><i class="fa-solid fa-folder"></i> ${esc(fileName(d))}</button>`).join('')}</div>` : ''
      let body
      let usedCount = 0
      if (g.loading) body = '<p class="vtmc-pd-msg"><i class="fa-solid fa-spinner fa-spin"></i> Reading the folder…</p>'
      else if (g.error) body = `<p class="vtmc-pd-msg is-error">${esc(g.error)}</p>`
      else if (!g.files?.length) body = '<p class="vtmc-pd-msg">No pictures in this folder.</p>'
      else {
        const faces = usedFaces(used)
        body = `<div class="vtmc-pd-grid">${g.files.map(f => {
          const name = fileName(f)
          const who = faces.get(pathKey(f))
          if (who) usedCount++
          const n = g.picked.indexOf(f) + 1
          const tip = who?.names.length ? `${name}\nAlready used by ${who.names.slice(0, 4).join(', ')}${who.names.length > 4 ? ` and ${who.names.length - 4} more` : ''}` : name
          return `<button type="button" class="vtmc-pd-tile ${n ? 'is-picked' : ''} ${who ? 'is-used' : ''}" draggable="true" data-pick="${esc(f)}" data-name="${esc(name.toLowerCase())}" title="${esc(tip)}"><img src="${esc(f)}" loading="lazy" alt="">${n && multi ? `<span class="vtmc-pd-n">${n}</span>` : ''}${who ? '<span class="vtmc-pd-used"><i class="fa-solid fa-user-check"></i></span>' : ''}<span class="vtmc-pd-name">${esc(name.replace(/\.[^.]+$/, ''))}</span></button>`
        }).join('')}</div><p class="vtmc-pd-msg vtmc-pd-nomatch" hidden>Nothing matches.</p>`
      }
      const count = g.picked.length
      el.classList.toggle('hide-used', !!g.hideUsed)
      el.innerHTML = `<div class="vtmc-pd-in">
        <header class="vtmc-pd-head">
          <span class="vtmc-pd-title"><i class="fa-solid fa-images"></i> ${esc(title)}</span>
          ${g.files ? `<span class="vtmc-pd-count">${g.files.length}</span>` : ''}
          <button type="button" class="vtmc-pd-icon" data-act="refresh" title="Read the folder again"><i class="fa-solid fa-rotate"></i></button>
          <button type="button" class="vtmc-pd-icon" data-act="close" title="Close"><i class="fa-solid fa-xmark"></i></button>
        </header>
        <nav class="vtmc-pd-path">${crumbHtml}</nav>
        ${folders}
        <div class="vtmc-pd-tools">
          <input type="search" data-filter placeholder="Filter by file name" value="${esc(g.filter)}">
          ${usedCount ? `<label title="Faces with a badge already belong to an actor or a token"><input type="checkbox" data-hideused ${g.hideUsed ? 'checked' : ''}> Hide ${usedCount} in use</label>` : ''}
        </div>
        ${body}
        <footer class="vtmc-pd-foot">
          <small>${multi ? (count ? `${count} picked` : 'Click faces to pick them, double-click to take one right away.') : 'Click a face to use it.'}</small>
          <div class="vtmc-pd-actions">
            <button type="button" data-act="other"><i class="fa-solid fa-folder-open"></i> Other file…</button>
            ${multi && count ? '<button type="button" data-act="unpick">Clear</button>' : ''}
            ${multi ? `<button type="button" class="is-primary" data-act="use" ${count ? '' : 'disabled'}><i class="fa-solid fa-check"></i> ${count > 1 ? `Use ${count}` : 'Use'}</button>` : ''}
          </div>
        </footer>
      </div>`
      applyFilter()
      const grid = el.querySelector('.vtmc-pd-grid')
      if (grid && g.scroll) grid.scrollTop = g.scroll
    }

    const load = async (to = g.dir) => {
      g.dir = to
      g.loading = true
      g.error = ''
      g.scroll = 0
      draw()
      try {
        const res = await FP().browse('data', to)
        g.files = (res?.files ?? []).filter(f => IMAGE_RE.test(f)).sort((a, b) => fileName(a).localeCompare(fileName(b), undefined, { numeric: true }))
        g.dirs = (res?.dirs ?? []).slice().sort((a, b) => fileName(a).localeCompare(fileName(b)))
        store.set('dir', to)
      } catch (err) {
        console.warn('vtm-chronicle-core | SPC portraits', err)
        g.files = []
        g.dirs = []
        g.error = `Couldn't read ${to}: ${err.message}`
        // A saved subfolder that's gone: go back to the top once.
        if (to !== SPC_DIR) { g.loading = false; return load(SPC_DIR) }
      }
      g.loading = false
      draw()
    }

    const other = async () => {
      el.classList.add('is-waiting')
      let path = null
      try {
        path = onOther
          ? await onOther()
          : await new Promise(res => { new (FP())({ type: 'image', current: `${g.dir}/`, callback: p => res(p) }).render(true) })
      } finally { el.classList.remove('is-waiting') }
      if (path) finish(multi ? [path] : path)
    }

    el.addEventListener('pointerdown', ev => ev.stopPropagation())
    el.addEventListener('mousedown', ev => ev.stopPropagation())
    el.addEventListener('click', ev => {
      ev.stopPropagation()
      const dirBtn = ev.target.closest('[data-dir]')
      if (dirBtn) return load(dirBtn.dataset.dir || SPC_DIR)
      const tile = ev.target.closest('[data-pick]')
      if (tile) {
        const p = tile.dataset.pick
        if (!multi) return finish(p)
        const i = g.picked.indexOf(p)
        if (i >= 0) g.picked.splice(i, 1)
        else if (g.picked.length < MAX_MULTI) g.picked.push(p)
        else ui.notifications?.info(`${MAX_MULTI} at a time.`)
        return draw()
      }
      const act = ev.target.closest('[data-act]')?.dataset.act
      if (act === 'close') return finish(null)
      if (act === 'refresh') return load()
      if (act === 'unpick') { g.picked = []; return draw() }
      if (act === 'use' && g.picked.length) return finish([...g.picked])
      if (act === 'other') return other()
    })
    el.addEventListener('dblclick', ev => {
      const tile = ev.target.closest('[data-pick]')
      if (tile && multi) { ev.preventDefault(); finish([tile.dataset.pick]) }
    })
    el.addEventListener('input', ev => { if (ev.target.matches('[data-filter]')) { g.filter = ev.target.value; applyFilter() } })
    el.addEventListener('change', ev => {
      if (!ev.target.matches('[data-hideused]')) return
      g.hideUsed = ev.target.checked
      store.set('hideUsed', g.hideUsed ? '1' : '0')
      el.classList.toggle('hide-used', g.hideUsed)
    })
    el.addEventListener('scroll', ev => { if (ev.target.matches?.('.vtmc-pd-grid')) g.scroll = ev.target.scrollTop }, true)
    // Faces can also be dragged out (onto a token, an actor sheet, a drop zone).
    el.addEventListener('dragstart', ev => {
      const tile = ev.target.closest?.('[data-pick]')
      if (!tile) return
      ev.dataTransfer.setData('text/plain', JSON.stringify({ type: 'Tile', texture: { src: tile.dataset.pick }, src: tile.dataset.pick }))
      ev.dataTransfer.setData('text/uri-list', tile.dataset.pick)
      ev.dataTransfer.effectAllowed = 'copy'
    })
    const onKey = ev => { if (ev.key === 'Escape' && !el.hidden) { ev.stopPropagation(); finish(null) } }
    document.addEventListener('keydown', onKey, true)

    draw()
    place()
    load()
  })
}

export const Portraits = { SPC_DIR, available, pick, close }
