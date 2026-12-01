// The GM's Soundboard window: category tabs of pads, a "who hears it" row, a Now Playing strip, a side editor for one pad, and the Cues tab.
// Plain ApplicationV2 with hand-built HTML (no template file), in the suite's Chronicle UI glass. Every change is saved straight to the
// world settings; the window redraws when they change, so two GMs see the same board.

import { MODULE_ID, activePads, applyClientVolume } from './audio.js'
import { board, loops, cues, saveBoard, saveCues, playPad, stopPad, stopAll, padById, restoreStarter } from './board.js'
import { CUE_EVENTS, STOP_ALL, testCue } from './cues.js'

const { ApplicationV2 } = foundry.applications.api
const FilePicker = () => foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker
const UPLOAD_DIR = 'assets/Sound Clips/Soundboard'
const AUDIO_EXT = /\.(ogg|oga|mp3|wav|flac|m4a|aac|webm|opus)$/i

export const ICONS = [
  'fa-volume-high', 'fa-bell', 'fa-mobile-screen', 'fa-phone', 'fa-tower-broadcast', 'fa-truck-medical', 'fa-car', 'fa-car-burst', 'fa-taxi',
  'fa-helicopter', 'fa-dice', 'fa-coins', 'fa-users', 'fa-martini-glass', 'fa-wine-glass', 'fa-music', 'fa-wind', 'fa-cloud-bolt', 'fa-cloud-rain',
  'fa-dog', 'fa-crow', 'fa-paw', 'fa-door-open', 'fa-door-closed', 'fa-lock', 'fa-shoe-prints', 'fa-burst', 'fa-explosion', 'fa-gun',
  'fa-person-falling', 'fa-hand', 'fa-handcuffs', 'fa-skull', 'fa-ghost', 'fa-droplet', 'fa-heart-pulse', 'fa-ear-listen', 'fa-eye', 'fa-mask',
  'fa-moon', 'fa-sun', 'fa-fire', 'fa-bolt', 'fa-church', 'fa-hourglass', 'fa-camera'
]

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const fileName = (src) => decodeURIComponent(String(src).split('/').pop() ?? '')
const prettyName = (src) => fileName(src).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^./, c => c.toUpperCase())
const setting = (k, d) => { try { return game.settings.get(MODULE_ID, k) ?? d } catch { return d } }

let app = null

export class SoundboardApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: 'vtm-chronicle-soundboard',
    classes: ['vtmc-window', 'vtm-soundboard'],
    window: { title: 'Soundboard', icon: 'fa-solid fa-sliders', resizable: true },
    position: { width: 760, height: 600 }
  }

  /** The window's own state; the tab and the "who hears" pick are remembered per GM. */
  edit = null
  editing = false
  addingCat = false

  #tab = setting('tab', '')
  #target = setting('target', null)

  get tab () {
    const t = this.#tab
    const cats = board().cats
    return t === 'cues' || cats.some(c => c.id === t) ? t : (cats[0]?.id ?? 'cues')
  }

  set tab (v) { this.#tab = v; game.settings.set(MODULE_ID, 'tab', v) }

  get target () {
    const t = this.#target
    return t?.mode ? t : { mode: 'all', users: [] }
  }

  set target (v) { this.#target = v; game.settings.set(MODULE_ID, 'target', v); this.render() }

  /** The `users` value for a pad press, from the "who hears" row. */
  audience () {
    const t = this.target
    if (t.mode === 'gm') return []
    if (t.mode === 'users') return t.users.filter(id => game.users.get(id))
    return null
  }

  async _prepareContext () { return {} }
  async _renderHTML () { return this.#html() }

  _replaceHTML (result, content) {
    const scroll = content.querySelector('.sb-grid')?.scrollTop ?? 0
    content.innerHTML = result
    const grid = content.querySelector('.sb-grid')
    if (grid) grid.scrollTop = scroll
    this.#wire(content.querySelector('.sb-root'))
  }

  _onRender () {
    this.#playingHook ??= Hooks.on(`${MODULE_ID}.playing`, () => this.#markPlaying())
  }

  _onClose () {
    if (this.#playingHook) Hooks.off(`${MODULE_ID}.playing`, this.#playingHook)
    this.#playingHook = null
  }

  #playingHook = null

  /** Only the glow changes while sounds start and stop, so the pads aren't redrawn for it. */
  #markPlaying () {
    const root = this.element
    if (!root) return
    const on = activePads()
    const running = loops()
    for (const el of root.querySelectorAll('.sb-pad[data-pad]')) {
      el.classList.toggle('is-playing', on.has(el.dataset.pad))
      el.classList.toggle('is-looping', !!running[el.dataset.pad])
    }
  }

  /* ---------------- drawing ---------------- */

  #html () {
    const b = board()
    const tab = this.tab
    return `<div class="sb-root${this.editing ? ' is-editing' : ''}${this.edit ? ' has-editor' : ''}">
      ${this.#top()}
      ${this.#tabs(b, tab)}
      <div class="sb-body">
        ${tab === 'cues' ? this.#cues(b) : this.#grid(b, tab)}
        ${this.edit && tab !== 'cues' ? this.#editor(b) : ''}
      </div>
      ${this.#now(b)}
    </div>`
  }

  #top () {
    const t = this.target
    const players = game.users.filter(u => !u.isGM)
    const chip = (on, act, label, extra = '', title = '') =>
      `<button type="button" class="sb-chip${on ? ' is-on' : ''}" data-act="${act}" ${extra} title="${esc(title)}">${label}</button>`
    const vol = Math.round(Number(setting('volume', 80)))
    return `<header class="sb-top">
      <div class="sb-who">
        <span class="sb-eyebrow">Who hears</span>
        ${chip(t.mode === 'all', 'who-all', '<i class="fa-solid fa-users"></i> Everyone')}
        ${chip(t.mode === 'gm', 'who-gm', '<i class="fa-solid fa-user-secret"></i> Only me', '', 'Plays on GM screens only, as a preview')}
        ${players.map(u => chip(t.mode === 'users' && t.users.includes(u.id), 'who-user',
          `<span class="sb-dot" style="background:${esc(u.color?.css ?? u.color ?? '#888')}"></span>${esc(u.name)}`,
          `data-user="${u.id}"${u.active ? '' : ' data-offline'}`, u.active ? 'Only this player (and you) hears it. Pick several if you like.' : 'Offline')).join('')}
      </div>
      <div class="sb-tools">
        <label class="sb-vol" title="Your own Soundboard volume (each player has their own in Configure Settings)">
          <i class="fa-solid fa-volume-low"></i><input type="range" min="0" max="100" step="1" value="${vol}" data-act="volume">
        </label>
        <button type="button" class="vtmc-btn vtmc-btn--ghost sb-edit-toggle${this.editing ? ' is-on' : ''}" data-act="editing" title="Arrange pads: drag to reorder, click to edit, rename or add categories">
          <i class="fa-solid fa-pen"></i> ${this.editing ? 'Done' : 'Arrange'}
        </button>
        <button type="button" class="vtmc-btn vtmc-btn--danger sb-stop" data-act="stop-all" title="Stop every sound on every screen (Alt+0)">
          <i class="fa-solid fa-stop"></i> Stop all
        </button>
      </div>
    </header>`
  }

  #tabs (b, tab) {
    const running = loops()
    const tabs = b.cats.map(c => {
      const n = b.pads.filter(p => p.cat === c.id).length
      const live = b.pads.some(p => p.cat === c.id && running[p.id])
      return `<button type="button" class="sb-tab${tab === c.id ? ' is-active' : ''}" data-act="tab" data-tab="${c.id}" draggable="${this.editing}">
        ${c.icon ? `<i class="fa-solid ${esc(c.icon)}"></i>` : ''}<span class="sb-tab-name">${esc(c.name)}</span>
        <span class="sb-count">${n}</span>${live ? '<span class="sb-live" title="A loop is running here"></span>' : ''}
        ${this.editing ? `<span class="sb-tab-x" data-act="cat-del" data-cat="${c.id}" title="Delete this category (its pads move to the first one)"><i class="fa-solid fa-xmark"></i></span>` : ''}
      </button>`
    }).join('')
    const add = this.editing
      ? (this.addingCat
          ? '<input class="vtmc-input sb-newcat" placeholder="New category, Enter to add" data-act="cat-new">'
          : '<button type="button" class="sb-tab sb-tab-add" data-act="cat-add" title="Add a category"><i class="fa-solid fa-plus"></i></button>')
      : ''
    const nCues = Object.values(cues()).filter(c => c?.pad).length
    return `<nav class="sb-tabs">${tabs}${add}<span class="sb-spacer"></span>
      <button type="button" class="sb-tab sb-tab-cues${tab === 'cues' ? ' is-active' : ''}" data-act="tab" data-tab="cues" title="Pads that fire by themselves when something happens">
        <i class="fa-solid fa-wand-magic-sparkles"></i><span class="sb-tab-name">Auto cues</span><span class="sb-count">${nCues}</span>
      </button></nav>`
  }

  #grid (b, tab) {
    const pads = b.pads.filter(p => p.cat === tab)
    const on = activePads()
    const running = loops()
    const tiles = pads.map((p, i) => {
      const takes = (p.files ?? []).length
      const cls = ['sb-pad', on.has(p.id) ? 'is-playing' : '', running[p.id] ? 'is-looping' : '', takes ? '' : 'is-empty', this.edit === p.id ? 'is-selected' : ''].filter(Boolean).join(' ')
      return `<button type="button" class="${cls}" data-pad="${p.id}" draggable="${this.editing}" ${Number(p.hue) ? `style="--sb-tint:hsl(${Number(p.hue)} 85% 58%)"` : ''}>
        ${i < 9 ? `<span class="sb-key" title="Alt+${i + 1}">${i + 1}</span>` : ''}
        <i class="fa-solid ${esc(p.icon || 'fa-volume-high')} sb-icon"></i>
        <span class="sb-name">${esc(p.name)}</span>
        <span class="sb-badges">
          ${p.loop ? '<i class="fa-solid fa-repeat" title="Loop: press to start, press again to stop"></i>' : ''}
          ${takes > 1 ? `<span title="${takes} takes, one at random">×${takes}</span>` : ''}
          ${p.duck ? '<i class="fa-solid fa-arrow-down-wide-short" title="The Jukebox dips under it"></i>' : ''}
          ${takes ? '' : '<span>empty</span>'}
        </span>
        <span class="sb-wave"><i></i><i></i><i></i><i></i></span>
      </button>`
    }).join('')
    return `<section class="sb-grid vtmc-scroll" data-drop="grid">
      ${tiles}
      <button type="button" class="sb-pad sb-pad-add" data-act="pad-add" title="Add a pad: pick a file, or drop audio files anywhere on the board">
        <i class="fa-solid fa-plus sb-icon"></i><span class="sb-name">Add a pad</span><span class="sb-hint">or drop audio files here</span>
      </button>
    </section>`
  }

  #editor (b) {
    const p = b.pads.find(x => x.id === this.edit)
    if (!p) return ''
    const files = (p.files ?? []).map((f, i) => `<li><span title="${esc(f)}">${esc(fileName(f))}</span>
      <button type="button" class="vtmc-btn vtmc-btn--icon vtmc-btn--ghost" data-act="file-play" data-i="${i}" title="Hear it (only you)"><i class="fa-solid fa-play"></i></button>
      <button type="button" class="vtmc-btn vtmc-btn--icon vtmc-btn--ghost" data-act="file-del" data-i="${i}" title="Remove"><i class="fa-solid fa-trash"></i></button></li>`).join('')
    const catOpts = b.cats.map(c => `<option value="${c.id}"${c.id === p.cat ? ' selected' : ''}>${esc(c.name)}</option>`).join('')
    const icons = ICONS.map(ic => `<button type="button" class="sb-ic${ic === p.icon ? ' is-on' : ''}" data-act="icon" data-icon="${ic}"><i class="fa-solid ${ic}"></i></button>`).join('')
    return `<aside class="sb-editor vtmc-form vtmc-scroll" data-drop="pad" data-pad="${p.id}">
      <div class="sb-ed-head"><span class="sb-eyebrow">Edit pad</span>
        <button type="button" class="vtmc-btn vtmc-btn--icon vtmc-btn--ghost" data-act="ed-close" title="Close"><i class="fa-solid fa-xmark"></i></button></div>
      <label>Name <input class="vtmc-input" data-field="name" value="${esc(p.name)}"></label>
      <label>Category <select class="vtmc-input" data-field="cat">${catOpts}</select></label>
      <div class="sb-row">
        <label class="sb-check"><input type="checkbox" data-field="loop"${p.loop ? ' checked' : ''}> Loop</label>
        <label class="sb-check" title="The Jukebox music dips while this plays"><input type="checkbox" data-field="duck"${p.duck ? ' checked' : ''}> Duck the music</label>
      </div>
      <label>Volume <span class="sb-num">${Math.round((p.volume ?? 0.8) * 100)}%</span>
        <input type="range" min="0" max="150" step="5" value="${Math.round((p.volume ?? 0.8) * 100)}" data-field="volume"></label>
      <label>Colour <span class="sb-faint">(far left = your accent)</span> <input type="range" min="0" max="360" step="5" value="${Number(p.hue) || 0}" data-field="hue" class="sb-hue"></label>
      <div class="sb-eyebrow">Sounds ${p.files?.length > 1 ? '(one at random each press)' : ''}</div>
      <ul class="sb-files">${files || '<li class="sb-faint">No sound yet. Add a file, or drop one here.</li>'}</ul>
      <button type="button" class="vtmc-btn" data-act="file-add"><i class="fa-solid fa-folder-open"></i> Add a file</button>
      <div class="sb-eyebrow">Icon</div>
      <div class="sb-icons">${icons}</div>
      <div class="sb-ed-foot">
        <button type="button" class="vtmc-btn vtmc-btn--ghost" data-act="pad-dup"><i class="fa-solid fa-clone"></i> Duplicate</button>
        <button type="button" class="vtmc-btn vtmc-btn--danger" data-act="pad-del"><i class="fa-solid fa-trash"></i> Delete pad</button>
      </div>
    </aside>`
  }

  #cues (b) {
    const c = cues()
    const on = setting('cuesOn', true)
    const hasWire = !!game.modules.get('vtm-chronicle-core')?.api?.wire
    const padOpts = (sel) => {
      const groups = b.cats.map(cat => {
        const ps = b.pads.filter(p => p.cat === cat.id)
        if (!ps.length) return ''
        return `<optgroup label="${esc(cat.name)}">${ps.map(p => `<option value="${p.id}"${p.id === sel ? ' selected' : ''}>${esc(p.name)}${p.loop ? ' (loop)' : ''}</option>`).join('')}</optgroup>`
      }).join('')
      return `<option value="">Nothing</option><option value="${STOP_ALL}"${sel === STOP_ALL ? ' selected' : ''}>Stop every sound</option>${groups}`
    }
    let group = ''
    const rows = CUE_EVENTS.map(e => {
      const cue = c[e.type] ?? {}
      const head = e.group !== group ? `<div class="sb-cue-group sb-eyebrow">${esc((group = e.group))}</div>` : ''
      const who = `<select class="vtmc-input" data-cue="${e.type}" data-cue-field="to">
        <option value="all"${!cue.to || cue.to === 'all' ? ' selected' : ''}>Everyone</option>
        ${e.actor ? `<option value="actor"${cue.to === 'actor' ? ' selected' : ''}>That character's player</option>` : ''}
        <option value="gm"${cue.to === 'gm' ? ' selected' : ''}>Only the GM</option></select>`
      return `${head}<div class="sb-cue${cue.pad ? ' is-set' : ''}">
        <span class="sb-cue-name">${esc(e.label)}</span>
        <select class="vtmc-input" data-cue="${e.type}" data-cue-field="pad">${padOpts(cue.pad)}</select>
        ${who}
        <button type="button" class="vtmc-btn vtmc-btn--icon vtmc-btn--ghost" data-act="cue-test" data-cue="${e.type}" title="Try it now"${cue.pad ? '' : ' disabled'}><i class="fa-solid fa-play"></i></button>
      </div>`
    }).join('')
    return `<section class="sb-cues vtmc-form vtmc-scroll">
      <div class="sb-cue-top">
        <label class="sb-check"><input type="checkbox" data-act="cues-on"${on ? ' checked' : ''}> Auto cues on</label>
        <span class="sb-faint">${hasWire
          ? 'When one of these happens anywhere in the suite, its pad plays by itself. The same cue waits 3 seconds before it can fire again.'
          : 'Auto cues need VtM Chronicle Suite Core (the Chronicle Wire). Turn it on to use them.'}</span>
      </div>
      ${rows}
      <div class="sb-cue-foot"><button type="button" class="vtmc-btn vtmc-btn--ghost" data-act="restore"><i class="fa-solid fa-box-open"></i> Put back any missing starter pads</button></div>
    </section>`
  }

  #now (b) {
    const running = loops()
    const ids = Object.keys(running).filter(id => b.pads.some(p => p.id === id))
    const chips = ids.map(id => {
      const p = padById(id)
      const who = Array.isArray(running[id].users) ? ` · ${running[id].users.length ? running[id].users.map(u => game.users.get(u)?.name).filter(Boolean).join(', ') : 'GM only'}` : ''
      return `<span class="vtmc-chip vtmc-chip--accent sb-loopchip"><i class="fa-solid fa-repeat"></i> ${esc(p.name)}${esc(who)}
        <button type="button" data-act="loop-stop" data-pad="${id}" title="Stop this loop"><i class="fa-solid fa-xmark"></i></button></span>`
    }).join('')
    return `<footer class="sb-now"><span class="sb-eyebrow">Looping</span>${chips || '<span class="sb-faint">Nothing. Loop pads keep going until you press them again.</span>'}
      <span class="sb-spacer"></span><span class="sb-faint sb-help">Click a pad to play · right-click to edit · Alt+1-9 fire this tab's first nine</span></footer>`
  }

  /* ---------------- events ---------------- */

  #wire (root) {
    root.addEventListener('click', (ev) => this.#onClick(ev))
    root.addEventListener('contextmenu', (ev) => {
      const pad = ev.target.closest('.sb-pad[data-pad]')
      if (!pad) return
      ev.preventDefault()
      this.edit = pad.dataset.pad
      this.render()
    })
    root.addEventListener('change', (ev) => this.#onChange(ev))
    root.addEventListener('input', (ev) => {
      if (ev.target.dataset.act === 'volume') {
        game.settings.set(MODULE_ID, 'volume', Number(ev.target.value)).then(applyClientVolume)
      }
      if (ev.target.dataset.field === 'volume') ev.target.closest('label').querySelector('.sb-num').textContent = `${ev.target.value}%`
    })
    root.addEventListener('keydown', (ev) => {
      if (ev.target.dataset.act === 'cat-new') {
        if (ev.key === 'Enter') { ev.preventDefault(); this.#addCat(ev.target.value) }
        if (ev.key === 'Escape') { this.addingCat = false; this.render() }
      }
    })
    root.querySelector('.sb-newcat')?.focus()
    for (const name of root.querySelectorAll('.is-editing .sb-tab[data-tab] .sb-tab-name')) {
      if (name.closest('.sb-tab-cues')) continue
      name.addEventListener('dblclick', () => this.#renameCat(name))
    }
    this.#wireDrag(root)
  }

  async #onClick (ev) {
    const el = ev.target.closest('[data-act], .sb-pad[data-pad]')
    if (!el) return
    const act = el.dataset.act
    const b = board()
    if (!act && el.dataset.pad) {
      if (this.editing) { this.edit = this.edit === el.dataset.pad ? null : el.dataset.pad; return this.render() }
      return playPad(el.dataset.pad, { users: this.audience() })
    }
    switch (act) {
      case 'tab': this.tab = el.dataset.tab; if (el.dataset.tab === 'cues') this.edit = null; return this.render()
      case 'who-all': this.target = { mode: 'all', users: [] }; return
      case 'who-gm': this.target = { mode: 'gm', users: [] }; return
      case 'who-user': {
        const t = this.target
        const users = new Set(t.mode === 'users' ? t.users : [])
        if (users.has(el.dataset.user)) users.delete(el.dataset.user); else users.add(el.dataset.user)
        this.target = users.size ? { mode: 'users', users: [...users] } : { mode: 'all', users: [] }
        return
      }
      case 'stop-all': return stopAll()
      case 'loop-stop': return stopPad(el.dataset.pad)
      case 'editing': this.editing = !this.editing; this.addingCat = false; return this.render()
      case 'cat-add': this.addingCat = true; return this.render()
      case 'cat-del': ev.stopPropagation(); return this.#deleteCat(el.dataset.cat)
      case 'pad-add': return this.#pickFiles(null)
      case 'ed-close': this.edit = null; return this.render()
      case 'file-add': return this.#pickFiles(this.edit)
      case 'file-play': {
        const p = padById(this.edit)
        const { playLocal } = await import('./audio.js')
        return playLocal({ key: `preview:${foundry.utils.randomID()}`, padId: p.id, src: p.files[Number(el.dataset.i)], volume: p.volume ?? 0.8 })
      }
      case 'file-del': return this.#updatePad(this.edit, p => { p.files.splice(Number(el.dataset.i), 1) })
      case 'icon': return this.#updatePad(this.edit, p => { p.icon = el.dataset.icon })
      case 'pad-dup': {
        const p = padById(this.edit)
        const copy = { ...foundry.utils.deepClone(p), id: foundry.utils.randomID(), name: `${p.name} (copy)` }
        b.pads.splice(b.pads.findIndex(x => x.id === p.id) + 1, 0, copy)
        this.edit = copy.id
        return saveBoard(b)
      }
      case 'pad-del': {
        const id = this.edit
        await stopPad(id)
        b.pads = b.pads.filter(p => p.id !== id)
        this.edit = null
        const c = cues()
        for (const k of Object.keys(c)) if (c[k]?.pad === id) c[k] = { ...c[k], pad: '' }
        await saveCues(c)
        return saveBoard(b)
      }
      case 'cue-test': return testCue(el.dataset.cue)
      case 'restore': await restoreStarter(); return ui.notifications.info('Soundboard: starter pads are back.')
    }
  }

  #onChange (ev) {
    const t = ev.target
    if (t.dataset.act === 'cues-on') return game.settings.set(MODULE_ID, 'cuesOn', t.checked)
    if (t.dataset.cue) {
      const c = cues()
      c[t.dataset.cue] = { ...(c[t.dataset.cue] ?? {}), [t.dataset.cueField]: t.value }
      return saveCues(c)
    }
    const field = t.dataset.field
    if (!field || !this.edit) return
    this.#updatePad(this.edit, p => {
      if (field === 'loop' || field === 'duck') p[field] = t.checked
      else if (field === 'volume') p.volume = Number(t.value) / 100
      else if (field === 'hue') p.hue = Number(t.value)
      else if (field === 'name') p.name = t.value.trim() || p.name
      else p[field] = t.value
    })
  }

  async #updatePad (id, fn) {
    const b = board()
    const p = b.pads.find(x => x.id === id)
    if (!p) return
    p.files = [...(p.files ?? [])]
    const wasLoop = p.loop
    fn(p)
    if (wasLoop !== p.loop) await stopPad(id)
    return saveBoard(b)
  }

  /* ---------------- categories ---------------- */

  #addCat (name) {
    name = String(name ?? '').trim()
    this.addingCat = false
    if (!name) return this.render()
    const b = board()
    const id = foundry.utils.randomID()
    b.cats.push({ id, name, icon: '' })
    this.tab = id
    return saveBoard(b)
  }

  #renameCat (span) {
    const id = span.closest('[data-tab]').dataset.tab
    const input = document.createElement('input')
    input.className = 'vtmc-input sb-newcat'
    input.value = span.textContent
    span.replaceWith(input)
    input.focus()
    input.select()
    input.addEventListener('click', e => e.stopPropagation())
    const done = (save) => {
      const b = board()
      const c = b.cats.find(x => x.id === id)
      if (save && c && input.value.trim()) { c.name = input.value.trim(); saveBoard(b) } else this.render()
    }
    input.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false) })
    input.addEventListener('blur', () => done(true), { once: true })
  }

  async #deleteCat (id) {
    const b = board()
    if (b.cats.length <= 1) return ui.notifications.warn('Soundboard: keep at least one category.')
    const cat = b.cats.find(c => c.id === id)
    const n = b.pads.filter(p => p.cat === id).length
    b.cats = b.cats.filter(c => c.id !== id)
    for (const p of b.pads) if (p.cat === id) p.cat = b.cats[0].id
    if (n) ui.notifications.info(`Soundboard: ${n} pad${n === 1 ? '' : 's'} from "${cat?.name}" moved to "${b.cats[0].name}".`)
    return saveBoard(b)
  }

  /* ---------------- adding sounds ---------------- */

  /** Foundry's file browser, audio only. With a pad id the file is added to that pad; without one it becomes a new pad. */
  #pickFiles (padId) {
    const FP = FilePicker()
    const current = padById(padId)?.files?.at(-1) ?? `${UPLOAD_DIR}/`
    new FP({
      type: 'audio',
      current,
      callback: (path) => padId ? this.#updatePad(padId, p => { p.files.push(path) }) : this.#newPads([path])
    }).render(true)
  }

  async #newPads (paths, cat = null) {
    const b = board()
    cat ??= this.tab === 'cues' ? b.cats[0]?.id : this.tab
    const made = paths.map(src => ({ id: foundry.utils.randomID(), name: prettyName(src) || 'New pad', icon: 'fa-volume-high', cat, files: [src], loop: false, volume: 0.8, duck: false, hue: 0 }))
    b.pads.push(...made)
    if (made.length === 1) this.edit = made[0].id
    return saveBoard(b)
  }

  /** Files dropped from the computer go up to Data/assets/Sound Clips/Soundboard first. A Playlist sound dragged from the sidebar is used where it is. */
  async #dropped (ev, padId) {
    const out = []
    const files = [...(ev.dataTransfer?.files ?? [])].filter(f => AUDIO_EXT.test(f.name))
    if (files.length) {
      const FP = FilePicker()
      try { await FP.createDirectory('data', 'assets/Sound Clips', {}) } catch { /* already there */ }
      try { await FP.createDirectory('data', UPLOAD_DIR, {}) } catch { /* already there */ }
      for (const f of files) {
        try {
          const res = await FP.upload('data', UPLOAD_DIR, f, {}, { notify: false })
          const path = res?.path ?? `${UPLOAD_DIR}/${f.name}`
          out.push(path)
        } catch (err) { ui.notifications.error(`Soundboard: couldn't upload ${f.name}.`); console.error(MODULE_ID, err) }
      }
    } else {
      let data = null
      try { data = JSON.parse(ev.dataTransfer?.getData('text/plain') || 'null') } catch { /* not ours */ }
      if (data?.type === 'PlaylistSound' && data.uuid) {
        const s = await fromUuid(data.uuid)
        if (s?.path) out.push(s.path)
      } else if (data?.type === 'Playlist' && data.uuid) {
        const pl = await fromUuid(data.uuid)
        for (const s of pl?.sounds ?? []) if (s.path) out.push(s.path)
      }
    }
    if (!out.length) return
    if (padId) return this.#updatePad(padId, p => { p.files.push(...out) })
    return this.#newPads(out)
  }

  #wireDrag (root) {
    let dragId = null
    let dragCat = null
    root.addEventListener('dragstart', (ev) => {
      const pad = ev.target.closest?.('.sb-pad[data-pad]')
      const tab = ev.target.closest?.('.sb-tab[data-tab]')
      if (pad && this.editing) { dragId = pad.dataset.pad; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', '') }
      else if (tab && this.editing && tab.dataset.tab !== 'cues') { dragCat = tab.dataset.tab; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', '') }
    })
    root.addEventListener('dragend', () => { dragId = dragCat = null; root.querySelectorAll('.is-drop').forEach(e => e.classList.remove('is-drop')) })
    root.addEventListener('dragover', (ev) => {
      ev.preventDefault()
      root.querySelectorAll('.is-drop').forEach(e => e.classList.remove('is-drop'))
      const over = ev.target.closest('.sb-pad[data-pad], .sb-tab[data-tab], .sb-editor, .sb-grid')
      over?.classList.add('is-drop')
    })
    root.addEventListener('drop', async (ev) => {
      ev.preventDefault()
      root.querySelectorAll('.is-drop').forEach(e => e.classList.remove('is-drop'))
      const onPad = ev.target.closest('.sb-pad[data-pad]')
      const onTab = ev.target.closest('.sb-tab[data-tab]')
      const b = board()
      // Reorder a pad, or move it to another category by dropping it on that tab.
      if (dragId) {
        const from = b.pads.findIndex(p => p.id === dragId)
        if (from < 0) return
        if (onTab && onTab.dataset.tab !== 'cues') { b.pads[from].cat = onTab.dataset.tab; return saveBoard(b) }
        if (onPad && onPad.dataset.pad !== dragId) {
          const [moved] = b.pads.splice(from, 1)
          b.pads.splice(b.pads.findIndex(p => p.id === onPad.dataset.pad), 0, moved)
          return saveBoard(b)
        }
        return
      }
      if (dragCat) {
        if (!onTab || onTab.dataset.tab === dragCat || onTab.dataset.tab === 'cues') return
        const from = b.cats.findIndex(c => c.id === dragCat)
        const [moved] = b.cats.splice(from, 1)
        b.cats.splice(b.cats.findIndex(c => c.id === onTab.dataset.tab), 0, moved)
        return saveBoard(b)
      }
      // Sounds from outside: onto a pad (or the open editor) adds takes to it, anywhere else makes new pads.
      const target = onPad?.dataset.pad ?? ev.target.closest('.sb-editor')?.dataset.pad ?? null
      return this.#dropped(ev, target)
    })
  }
}

export function openBoard () {
  if (!game.user.isGM) return
  app ??= new SoundboardApp()
  if (app.rendered) app.bringToFront?.()
  return app.render(true)
}

export function toggleBoard () {
  if (app?.rendered) return app.close()
  return openBoard()
}

export const boardApp = () => app
