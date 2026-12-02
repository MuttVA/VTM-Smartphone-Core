/**
 * Nightfeed 0.13 — the "City accounts" window (GM).
 *
 * Accounts tab: every account the city posts from (the starter cast, the
 * After Dark cast and the GM's own), with name, handle, kind of account,
 * followers, how often it posts, bio, personality for the AI, profile
 * picture and banner. Drop pictures (files, or actors and tiles from
 * Foundry) on the window and the AI makes an account and first posts for
 * each. Schedule tab: how often the city posts on its own, Fill the feed,
 * scheduled posts and the list of what's coming.
 *
 * All storage and posting goes through the controller feed.js passes in.
 */

import { VOICES, VOICE_IDS } from './city-voices.js'

const MODULE_ID = 'vtm-chronicle-phone-feed'
const L = (key, data) => data ? game.i18n.format(`${MODULE_ID}.${key}`, data) : game.i18n.localize(`${MODULE_ID}.${key}`)

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

/** "How often it posts" maps onto the account's weight (and active flag). */
const OFTEN = [
  { id: 'off', weight: 0 },
  { id: 'rarely', weight: 0.4 },
  { id: 'normal', weight: 1 },
  { id: 'often', weight: 2.5 }
]
const oftenOf = acc => acc.active === false || acc.weight === 0 ? 'off' : acc.weight < 0.7 ? 'rarely' : acc.weight > 1.6 ? 'often' : 'normal'

const AVATAR_CROP = { aspectRatio: 1, shape: 'circle', outputWidth: 320 }
const BANNER_CROP = { aspectRatio: 3, shape: 'rect', outputWidth: 900 }

/** 0.13.1: the SPC portraits folder the side drawer opens on (Data/tokenizer/npc-images/SPCs), as in the Forge. */
const SPC_DIR = 'tokenizer/npc-images/SPCs'
const IMAGE_RE = /\.(png|jpe?g|webp|gif|avif)$/i
const DRAWER_W = 340
const FP = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker
const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const fileName = path => { try { return decodeURIComponent(String(path).split('/').pop()) } catch { return String(path).split('/').pop() } }
/** A path compared loosely: decoded, no host or leading slash, lower case. */
function pathKey (path) {
  let p = String(path ?? '').trim()
  try { p = decodeURIComponent(p) } catch { /* keep */ }
  return p.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '').toLowerCase()
}
const store = {
  get: k => { try { return globalThis.localStorage?.getItem(`${MODULE_ID}.${k}`) ?? '' } catch { return '' } },
  set: (k, v) => { try { globalThis.localStorage?.setItem(`${MODULE_ID}.${k}`, v) } catch { /* private window */ } }
}
const actorBio = doc => String(doc?.system?.biography ?? doc?.system?.details?.biography?.value ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600)

function compact (n) {
  n = Number(n) || 0
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e4 ? 0 : 1)}K`
  return String(n)
}

function whenLabel (ms) {
  const d = new Date(ms)
  const day = d.toLocaleDateString([], { weekday: 'short' })
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const mins = Math.round((ms - Date.now()) / 60000)
  const rel = mins < 60 ? `in ${Math.max(1, mins)} min` : mins < 48 * 60 ? `in ${Math.round(mins / 60)} h` : `in ${Math.round(mins / 1440)} days`
  return { abs: `${day} ${time}`, rel }
}

export class CityManager extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'nf-city-manager',
    tag: 'div',
    classes: ['nf-city-app', 'vtmc-window'],
    window: {
      title: `${MODULE_ID}.CityApp.Title`,
      icon: 'fa-solid fa-city',
      resizable: true
    },
    position: { width: 760, height: 720 }
  }

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/city-manager.hbs` }
  }

  constructor (options = {}) {
    super(options)
    this.ctl = options.controller
    this.tab = options.tab === 'schedule' ? 'schedule' : 'accounts'
    this.filter = { q: '', voice: '' }
    this.open = new Set()
    this.busy = ''
    this.status = ''
    this.dropNotes = ''
    this.dropPosts = 3
    this.fill = { count: 10, hours: 6, source: 'ai', theme: '' }
    this.sched = { count: 20, hours: 24, source: 'builtin', theme: '' }
    const dir = store.get('galleryDir')
    this.gallery = { open: false, dir: dir.startsWith(SPC_DIR) ? dir : SPC_DIR, files: null, dirs: [], error: '', filter: '', loading: false, picked: [], hideUsed: store.get('galleryHideUsed') === '1', scroll: 0 }
  }

  async _prepareContext () {
    const ctl = this.ctl
    const aiReady = ctl.aiReady()
    const roster = ctl.roster()
    const q = this.filter.q.trim().toLowerCase()
    const shown = roster
      .filter(a => !this.filter.voice || a.voice === this.filter.voice)
      .filter(a => !q || `${a.name} ${a.handle} ${a.bio} ${VOICES[a.voice]?.label ?? ''}`.toLowerCase().includes(q))
    const voiceOptions = sel => VOICE_IDS.map(id => ({ id, label: VOICES[id].label, selected: id === sel }))
    const upcoming = ctl.upcoming()
    return {
      tab: this.tab,
      isAccounts: this.tab === 'accounts',
      isSchedule: this.tab === 'schedule',
      count: roster.length,
      upcomingCount: upcoming.length,
      aiReady,
      busy: this.busy,
      status: this.status,
      hidden: ctl.hiddenCount(),
      dropNotes: this.dropNotes,
      galleryOpen: this.gallery.open,
      dropPosts: [0, 1, 2, 3, 4, 5].map(n => ({ n, selected: n === this.dropPosts })),
      filter: this.filter,
      filterVoices: [{ id: '', label: L('CityApp.AllKinds'), selected: !this.filter.voice }, ...voiceOptions(this.filter.voice)],
      accounts: shown.map(a => ({
        ...a,
        open: this.open.has(a.id),
        initials: a.name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(),
        voiceLabel: VOICES[a.voice]?.label ?? a.voice,
        voiceIcon: VOICES[a.voice]?.icon ?? 'fa-solid fa-user',
        voices: voiceOptions(a.voice),
        followersLabel: compact(a.followers),
        often: OFTEN.map(o => ({ id: o.id, label: L(`CityApp.Often.${o.id}`), selected: o.id === oftenOf(a) })),
        isOff: oftenOf(a) === 'off'
      })),
      pulse: ['off', 'slow', 'normal', 'lively'].map(id => ({ id, label: L(`Settings.CityPulse.${id}`), selected: id === ctl.getSetting('cityPulse') })),
      share: ['none', 'little', 'normal', 'lots'].map(id => ({ id, label: L(`Settings.AfterDarkShare.${id}`), selected: id === ctl.getSetting('afterDarkShare') })),
      fill: {
        ...this.fill,
        counts: [6, 10, 15, 20, 30].map(n => ({ n, selected: n === this.fill.count })),
        spans: [2, 6, 12, 24].map(h => ({ h, label: L('CityApp.LastHours', { hours: h }), selected: h === this.fill.hours })),
        ai: aiReady && this.fill.source === 'ai'
      },
      sched: {
        ...this.sched,
        counts: [5, 10, 20, 30, 50, 80].map(n => ({ n, selected: n === this.sched.count })),
        spans: [[3, 'Next3h'], [12, 'Next12h'], [24, 'Next24h'], [72, 'Next3d'], [168, 'Next7d']].map(([h, k]) => ({ h, label: L(`CityApp.${k}`), selected: h === this.sched.hours })),
        ai: aiReady && this.sched.source === 'ai'
      },
      upcoming: upcoming.slice(0, 120).map(p => ({ ...p, when: whenLabel(p.at), initials: String(p.name).slice(0, 2).toUpperCase() })),
      moreUpcoming: Math.max(0, upcoming.length - 120)
    }
  }

  _onRender (context, options) {
    super._onRender?.(context, options)
    const root = this.element
    // The window's outer element lives across renders: wire it once.
    if (!this._wired) {
      this._wired = true
      root.addEventListener('click', this._onClick.bind(this))
      root.addEventListener('change', this._onChange.bind(this))
    }
    root.querySelector('[data-field="q"]')?.addEventListener('input', ev => {
      this.filter.q = ev.currentTarget.value
      clearTimeout(this._qTimer)
      this._qTimer = setTimeout(() => this._rerenderKeepFocus('[data-field="q"]'), 250)
    })
    if (this._drawer) { this._drawDrawer(); this._placeDrawer() }
    // Pictures dropped anywhere on the Accounts tab become accounts.
    if (this.tab === 'accounts') {
      const zone = root.querySelector('.nf-cm-body') ?? root
      zone.addEventListener('dragover', ev => { ev.preventDefault(); root.querySelector('.nf-cm-drop')?.classList.add('is-over') })
      zone.addEventListener('dragleave', ev => { if (!zone.contains(ev.relatedTarget)) root.querySelector('.nf-cm-drop')?.classList.remove('is-over') })
      zone.addEventListener('drop', ev => this._onDrop(ev))
    }
  }

  async _rerenderKeepFocus (selector) {
    await this.render()
    const el = this.element?.querySelector(selector)
    if (el) { el.focus(); const v = el.value; el.value = ''; el.value = v }
  }

  async _run (label, fn) {
    if (this.busy) return
    this.busy = label
    this.status = ''
    this.render()
    try {
      const msg = await fn()
      this.status = msg ?? ''
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      this.status = L('CityApp.Failed', { error: err.message })
    } finally {
      this.busy = ''
      this.render()
    }
  }

  async _onClick (ev) {
    const btn = ev.target.closest('[data-act]')
    if (!btn || btn.disabled) return
    ev.preventDefault()
    const id = btn.closest('[data-id]')?.dataset.id
    const ctl = this.ctl
    switch (btn.dataset.act) {
      case 'tab':
        this.tab = btn.dataset.tab
        this.status = ''
        return this.render()
      case 'toggle':
        if (this.open.has(id)) this.open.delete(id)
        else this.open.add(id)
        return this.render()
      case 'new': {
        await ctl.ensureStore()
        const acc = await ctl.create({})
        if (acc) { this.open.add(acc.id); this.filter = { q: '', voice: '' } }
        this.render()
        // Jump to the new card.
        setTimeout(() => this.element?.querySelector(`[data-id="${acc?.id}"] [data-field="name"]`)?.select(), 60)
        return
      }
      case 'avatar':
      case 'banner': {
        const isBanner = btn.dataset.act === 'banner'
        // view: {} opens the picker floating over this window instead of inside an open phone.
        const path = await ctl.pickImage({ view: {}, title: L(isBanner ? 'CityApp.Banner' : 'CityApp.Avatar'), crop: isBanner ? BANNER_CROP : AVATAR_CROP })
        if (path) { await ctl.save(id, { [btn.dataset.act]: path }); this.render() }
        return
      }
      case 'clear-banner':
        await ctl.save(id, { banner: '' })
        return this.render()
      case 'post':
        return this._run(L('CityApp.Posting'), async () => { await ctl.postNow(id); return L('CityApp.Posted') })
      case 'remove': {
        const acc = ctl.roster().find(a => a.id === id)
        if (!acc) return
        const ok = await foundry.applications.api.DialogV2.confirm({
          window: { title: L('CityApp.RemoveTitle') },
          content: `<p>${L(acc.builtin ? 'CityApp.HideConfirm' : 'CityApp.DeleteConfirm', { name: foundry.utils.escapeHTML(acc.name) })}</p>`
        }).catch(() => false)
        if (ok) { await ctl.remove(id); this.render() }
        return
      }
      case 'restore':
        await ctl.restore()
        return this.render()
      case 'browse':
        // 0.13.1: the SPC portraits drawer, docked to this window's side
        return this._toggleDrawer()
      case 'fill':
        this._readForm()
        return this._run(L('CityApp.Filling'), async () => {
          await ctl.ensureStore()
          const n = await ctl.fill({ count: this.fill.count, hours: this.fill.hours, source: this.fill.source === 'ai' && ctl.aiReady() ? 'ai' : 'builtin', theme: this.fill.theme })
          return L('CityApp.Filled', { count: n })
        })
      case 'schedule':
        this._readForm()
        return this._run(L('CityApp.Scheduling'), async () => {
          await ctl.ensureStore()
          const n = await ctl.schedule({ count: this.sched.count, hours: this.sched.hours, source: this.sched.source === 'ai' && ctl.aiReady() ? 'ai' : 'builtin', theme: this.sched.theme })
          return L('CityApp.Scheduled', { count: n })
        })
      case 'cancel':
        await ctl.cancel(btn.dataset.post)
        return this.render()
      case 'publish':
        await ctl.publish(btn.dataset.post)
        return this.render()
      case 'clear': {
        const ok = await foundry.applications.api.DialogV2.confirm({
          window: { title: L('CityApp.ClearTitle') },
          content: `<p>${L('CityApp.ClearConfirm')}</p>`
        }).catch(() => false)
        if (ok) { const n = await ctl.clear(); this.status = L('CityApp.Cleared', { count: n }); this.render() }
      }
    }
  }

  /** Keeps what's typed in the Schedule tab's forms. */
  _readForm () {
    const v = sel => this.element?.querySelector(sel)?.value
    if (this.tab !== 'schedule') return
    this.fill = { count: Number(v('[data-field="fill-count"]')) || 10, hours: Number(v('[data-field="fill-hours"]')) || 6, source: v('[data-field="fill-source"]') || 'builtin', theme: v('[data-field="fill-theme"]') ?? '' }
    this.sched = { count: Number(v('[data-field="sched-count"]')) || 20, hours: Number(v('[data-field="sched-hours"]')) || 24, source: v('[data-field="sched-source"]') || 'builtin', theme: v('[data-field="sched-theme"]') ?? '' }
  }

  async _onChange (ev) {
    const el = ev.target
    const field = el.dataset.field
    if (!field) return
    const id = el.closest('[data-id]')?.dataset.id
    const ctl = this.ctl
    if (field === 'voice-filter') { this.filter.voice = el.value; return this.render() }
    if (field === 'drop-notes') { this.dropNotes = el.value; return }
    if (field === 'drop-posts') { this.dropPosts = Number(el.value) || 0; return }
    if (field === 'pulse') return ctl.setSetting('cityPulse', el.value)
    if (field === 'share') return ctl.setSetting('afterDarkShare', el.value)
    if (field.startsWith('fill-') || field.startsWith('sched-')) { this._readForm(); if (field.endsWith('-source')) this.render(); return }
    if (!id) return
    let patch
    switch (field) {
      case 'name': case 'handle': case 'bio': case 'personality': case 'voice':
        patch = { [field]: el.value }
        break
      case 'followers':
        patch = { followers: Number(String(el.value).replace(/[^0-9.kKmM]/g, '').replace(/k$/i, 'e3').replace(/m$/i, 'e6')) || 0 }
        break
      case 'verified':
        patch = { verified: el.checked }
        break
      case 'often': {
        const o = OFTEN.find(x => x.id === el.value) ?? OFTEN[2]
        patch = { weight: o.weight || 1, active: o.id !== 'off' }
        break
      }
      default:
        return
    }
    await ctl.save(id, patch)
    // A text box keeps its place; anything that changes the card's look redraws it.
    if (['voice', 'often', 'followers', 'handle', 'name'].includes(field)) this.render()
  }

  /** Files from the computer, or actors, tiles and images dragged from Foundry. */
  async _onDrop (ev) {
    ev.preventDefault()
    this.element?.querySelector('.nf-cm-drop')?.classList.remove('is-over')
    const dt = ev.dataTransfer
    if (!dt) return
    const items = []
    // Dropped on a card's picture or banner: set that instead of making a new account.
    const slot = ev.target.closest?.('[data-act="avatar"], [data-act="banner"]')
    const slotId = slot?.closest('[data-id]')?.dataset.id
    const files = [...(dt.files ?? [])].filter(f => f.type?.startsWith('image/'))
    if (files.length) {
      this.busy = L('CityApp.Uploading')
      this.render()
      for (const file of files.slice(0, 12)) {
        const path = await this.ctl.upload(file)
        if (path) items.push({ path, name: '', notes: '' })
      }
      this.busy = ''
    } else {
      const raw = dt.getData('text/plain')
      let data = null
      try { data = JSON.parse(raw) } catch (err) { data = null }
      if (data?.uuid || data?.type) {
        const doc = data.uuid ? await fromUuid(data.uuid).catch(() => null) : null
        if (doc?.documentName === 'Actor') {
          items.push({ path: this.ctl.portraitOf(doc), name: doc.name, notes: actorBio(doc) })
        } else if (doc?.texture?.src || data.texture?.src || data.src) {
          items.push({ path: doc?.texture?.src ?? data.texture?.src ?? data.src, name: '', notes: '' })
        }
      } else if (/^(https?:|data:|[\w/-]+\.(png|jpe?g|webp|gif))/i.test(raw.trim())) {
        items.push({ path: raw.trim(), name: '', notes: '' })
      }
    }
    if (slotId && items.length) {
      const key = slot.dataset.act
      const cropped = await this.ctl.crop(items[0].path, key === 'banner' ? BANNER_CROP : AVATAR_CROP)
      if (cropped) await this.ctl.save(slotId, { [key]: cropped })
      return this.render()
    }
    if (items.length) return this._makeFrom(items)
    this.render()
  }

  /* ------------------------------------------------------------ 0.13.1: the SPC portraits drawer */

  async close (options) {
    this._removeDrawer()
    return super.close(options)
  }

  async _toggleDrawer (open = !this.gallery.open) {
    const g = this.gallery
    g.open = open
    if (!open) { this._placeDrawer(); return this.render() }
    this._ensureDrawer()
    this._drawDrawer()
    this._placeDrawer()
    this.render()
    if (!g.files) await this._loadGallery()
  }

  async _loadGallery (dir = this.gallery.dir) {
    const g = this.gallery
    g.dir = dir
    g.loading = true
    g.error = ''
    g.scroll = 0
    this._drawDrawer()
    try {
      const res = await FP().browse('data', dir)
      g.files = (res?.files ?? []).filter(f => IMAGE_RE.test(f)).sort((a, b) => fileName(a).localeCompare(fileName(b), undefined, { numeric: true }))
      g.dirs = (res?.dirs ?? []).slice().sort((a, b) => fileName(a).localeCompare(fileName(b)))
      store.set('galleryDir', dir)
    } catch (err) {
      console.warn(`${MODULE_ID} | SPC portraits`, err)
      g.files = []
      g.dirs = []
      g.error = L('CityApp.Gallery.ReadFailed', { dir, error: err.message })
    }
    g.loading = false
    this._drawDrawer()
  }

  /** Pictures already in use: path key -> who wears it (city accounts and actors). */
  _usedPictures () {
    const used = new Map()
    const note = (src, who, actor = null) => {
      const k = pathKey(src)
      if (!k || k.endsWith('mystery-man.svg')) return
      const e = used.get(k) ?? { names: [], account: false, actor: null }
      if (who && !e.names.includes(who)) e.names.push(who)
      if (!actor) e.account = true
      else e.actor ??= actor
      used.set(k, e)
    }
    try {
      for (const a of this.ctl.roster()) { note(a.avatar, `@${a.handle}`); if (a.source) note(a.source, `@${a.handle}`) }
      for (const a of globalThis.game?.actors ?? []) { note(a.img, a.name, a); note(a.prototypeToken?.texture?.src, a.name, a) }
    } catch (err) { console.warn(`${MODULE_ID} | pictures in use`, err) }
    return used
  }

  _ensureDrawer () {
    if (this._drawer) return this._drawer
    const d = document.createElement('aside')
    d.className = 'nf-city-app nf-cm-drawer'
    d.hidden = true
    document.body.appendChild(d)
    this._drawer = d
    d.addEventListener('pointerdown', () => this.bringToFront?.())
    d.addEventListener('click', ev => this._onDrawerClick(ev))
    d.addEventListener('dblclick', ev => {
      const tile = ev.target.closest('[data-gal-pick]')
      if (tile && !this.busy) { ev.preventDefault(); this.gallery.picked = [tile.dataset.galPick]; this._makeFromGallery() }
    })
    d.addEventListener('input', ev => {
      if (!ev.target.matches('[data-gal-filter]')) return
      this.gallery.filter = ev.target.value
      this._applyFilter()
    })
    d.addEventListener('change', ev => {
      if (!ev.target.matches('[data-gal-hideused]')) return
      this.gallery.hideUsed = ev.target.checked
      store.set('galleryHideUsed', ev.target.checked ? '1' : '0')
      d.classList.toggle('hide-used', ev.target.checked)
    })
    d.addEventListener('scroll', ev => { if (ev.target.matches?.('.nf-cm-gal-grid')) this.gallery.scroll = ev.target.scrollTop }, true)
    // A tile dragged onto an account's picture or banner sets it (City accounts' own drop handler).
    d.addEventListener('dragstart', ev => {
      const tile = ev.target.closest?.('[data-gal-pick]')
      if (!tile) return
      ev.dataTransfer.setData('text/plain', JSON.stringify({ type: 'NightfeedImage', src: tile.dataset.galPick }))
      ev.dataTransfer.effectAllowed = 'copy'
    })
    // Follow the window: moved, resized, minimised, brought to the front.
    const el = this.element
    if (el && globalThis.MutationObserver) {
      this._drawerObs = new MutationObserver(() => this._placeDrawer())
      this._drawerObs.observe(el, { attributes: true, attributeFilter: ['style', 'class'] })
    }
    this._onWinResize = () => this._placeDrawer()
    window.addEventListener('resize', this._onWinResize)
    return d
  }

  _removeDrawer () {
    this._drawerObs?.disconnect()
    this._drawerObs = null
    if (this._onWinResize) window.removeEventListener('resize', this._onWinResize)
    this._drawer?.remove()
    this._drawer = null
    this.gallery.open = false
  }

  /** Dock the drawer to the window's right edge, or its left when there is no room on the right. */
  _placeDrawer () {
    const d = this._drawer
    const el = this.element
    if (!d) return
    const r = el?.getBoundingClientRect?.()
    const show = this.gallery.open && el?.isConnected && !el.classList.contains('minimized') && r && r.width > 0 && r.height > 120
    d.hidden = !show
    if (!show) return
    const vw = window.innerWidth
    const w = Math.min(DRAWER_W, vw - 8)
    let left = r.right - 2
    let side = 'right'
    if (left + w > vw - 4) {
      if (r.left - w + 2 >= 4) { left = r.left - w + 2; side = 'left' } else left = vw - w - 4
    }
    const top = Math.max(4, r.top + 14)
    d.style.left = `${Math.round(left)}px`
    d.style.top = `${Math.round(top)}px`
    d.style.width = `${w}px`
    d.style.height = `${Math.round(Math.max(240, Math.min(r.bottom - 14, window.innerHeight - 4) - top))}px`
    const z = Number(getComputedStyle(el).zIndex)
    d.style.zIndex = Number.isFinite(z) ? String(z) : ''
    d.classList.toggle('is-left', side === 'left')
  }

  _applyFilter () {
    const q = String(this.gallery.filter ?? '').trim().toLowerCase()
    const d = this._drawer
    if (!d) return
    let shown = 0
    for (const tile of d.querySelectorAll('.nf-cm-gal-tile')) { tile.hidden = !!q && !tile.dataset.name.includes(q); if (!tile.hidden) shown++ }
    const none = d.querySelector('.nf-cm-gal-nomatch')
    if (none) none.hidden = shown > 0 || !q
  }

  _drawDrawer () {
    const d = this._drawer
    if (!d) return
    const g = this.gallery
    const busy = !!this.busy
    const dis = busy ? 'disabled' : ''
    const rel = g.dir.startsWith(SPC_DIR) ? g.dir.slice(SPC_DIR.length).replace(/^\//, '') : g.dir
    const crumbs = ['SPCs', ...rel.split('/').filter(Boolean)]
    const crumbHtml = crumbs.map((c, i) => {
      const to = [SPC_DIR, ...crumbs.slice(1, i + 1)].join('/')
      return i === crumbs.length - 1 ? `<strong>${esc(c)}</strong>` : `<button type="button" class="nf-cm-gal-crumb" data-gal-dir="${esc(to)}">${esc(c)}</button><i class="fa-solid fa-chevron-right"></i>`
    }).join('')
    const folders = g.dirs.length ? `<div class="nf-cm-gal-folders">${g.dirs.map(x => `<button type="button" data-gal-dir="${esc(x)}"><i class="fa-solid fa-folder"></i> ${esc(fileName(x))}</button>`).join('')}</div>` : ''
    let body
    let usedCount = 0
    if (g.loading) body = `<p class="nf-cm-gal-msg"><i class="fa-solid fa-spinner fa-spin"></i> ${L('CityApp.Gallery.Reading')}</p>`
    else if (g.error) body = `<p class="nf-cm-gal-msg is-error">${esc(g.error)}</p>`
    else if (!g.files?.length) body = `<p class="nf-cm-gal-msg">${L('CityApp.Gallery.Empty')}</p>`
    else {
      const used = this._usedPictures()
      body = `<div class="nf-cm-gal-grid">${g.files.map(f => {
        const name = fileName(f)
        const who = used.get(pathKey(f))
        if (who) usedCount++
        const n = g.picked.indexOf(f) + 1
        const title = who?.names.length ? `${name}\n${L('CityApp.Gallery.UsedBy', { names: who.names.slice(0, 4).join(', ') })}` : name
        return `<button type="button" class="nf-cm-gal-tile ${n ? 'is-picked' : ''} ${who ? 'is-used' : ''}" draggable="true" data-gal-pick="${esc(f)}" data-name="${esc(name.toLowerCase())}" title="${esc(title)}" ${dis}><img src="${esc(f)}" loading="lazy" alt="">${n ? `<span class="nf-cm-gal-n">${n}</span>` : ''}${who ? `<span class="nf-cm-gal-used"><i class="fa-solid ${who.account ? 'fa-at' : 'fa-user-check'}"></i></span>` : ''}<span class="nf-cm-gal-name">${esc(name.replace(/\.[^.]+$/, ''))}</span></button>`
      }).join('')}</div><p class="nf-cm-gal-msg nf-cm-gal-nomatch" hidden>${L('CityApp.Gallery.NoMatch')}</p>`
    }
    const count = g.picked.length
    d.classList.toggle('hide-used', !!g.hideUsed)
    d.innerHTML = `<div class="nf-cm nf-cm-gal">
      <header class="nf-cm-gal-head">
        <span class="nf-cm-gal-title"><i class="fa-solid fa-images"></i> ${L('CityApp.Gallery.Title')}</span>
        ${g.files ? `<span class="nf-cm-gal-count">${g.files.length}</span>` : ''}
        <button type="button" class="nf-cm-gal-icon" data-gal="refresh" title="${L('CityApp.Gallery.Refresh')}" ${dis}><i class="fa-solid fa-rotate"></i></button>
        <button type="button" class="nf-cm-gal-icon" data-gal="close" title="${L('CityApp.Gallery.Close')}"><i class="fa-solid fa-xmark"></i></button>
      </header>
      <nav class="nf-cm-gal-path">${crumbHtml}</nav>
      ${folders}
      <div class="nf-cm-gal-tools">
        <input type="search" data-gal-filter placeholder="${L('CityApp.Gallery.Filter')}" value="${esc(g.filter)}">
        ${usedCount ? `<label class="nf-cm-inline" title="${L('CityApp.Gallery.HideUsedHint')}"><input type="checkbox" data-gal-hideused ${g.hideUsed ? 'checked' : ''}> ${L('CityApp.Gallery.HideUsed', { count: usedCount })}</label>` : ''}
      </div>
      ${body}
      <footer class="nf-cm-gal-foot">
        <small>${count ? L('CityApp.Gallery.Picked', { count }) : L('CityApp.Gallery.Tip')}</small>
        <div class="nf-cm-gal-actions">
          <button type="button" data-gal="other" ${dis}><i class="fa-solid fa-folder-open"></i> ${L('CityApp.Gallery.Other')}</button>
          ${count ? `<button type="button" data-gal="unpick" ${dis}>${L('CityApp.Gallery.Unpick')}</button>` : ''}
          <button type="button" class="is-primary" data-gal="make" ${count && !busy ? '' : 'disabled'}><i class="fa-solid fa-wand-magic-sparkles"></i> ${L(count > 1 ? 'CityApp.Gallery.MakeN' : 'CityApp.Gallery.Make', { count })}</button>
        </div>
      </footer>
    </div>`
    this._applyFilter()
    const grid = d.querySelector('.nf-cm-gal-grid')
    if (grid && g.scroll) grid.scrollTop = g.scroll
  }

  async _onDrawerClick (ev) {
    const g = this.gallery
    const dir = ev.target.closest('[data-gal-dir]')
    if (dir) return this._loadGallery(dir.dataset.galDir || SPC_DIR)
    const tile = ev.target.closest('[data-gal-pick]')
    if (tile) {
      if (tile.disabled) return
      const path = tile.dataset.galPick
      const i = g.picked.indexOf(path)
      if (i >= 0) g.picked.splice(i, 1)
      else if (g.picked.length < 12) g.picked.push(path)
      else ui.notifications?.info(L('CityApp.Gallery.Max'))
      return this._drawDrawer()
    }
    const btn = ev.target.closest('[data-gal]')
    if (!btn || btn.disabled) return
    switch (btn.dataset.gal) {
      case 'close': return this._toggleDrawer(false)
      case 'refresh': return this._loadGallery()
      case 'unpick': g.picked = []; return this._drawDrawer()
      case 'make': return this._makeFromGallery()
      case 'other': {
        const path = await this.ctl.pickImage({ view: {}, title: L('CityApp.FromPicture') })
        if (path) return this._makeFrom([{ path, name: '', notes: '' }])
      }
    }
  }

  /** The picked portraits become accounts; one an actor already wears brings that actor's name and bio. */
  async _makeFromGallery () {
    const g = this.gallery
    if (!g.picked.length || this.busy) return
    const used = this._usedPictures()
    const items = g.picked.map(path => {
      const actor = used.get(pathKey(path))?.actor
      return { path, name: actor?.name ?? '', notes: actor ? actorBio(actor) : '' }
    })
    g.picked = []
    await this._makeFrom(items)
    this._drawDrawer()
  }

  _makeFrom (items) {
    const notes = this.element?.querySelector('[data-field="drop-notes"]')?.value ?? this.dropNotes
    this.dropNotes = notes
    return this._run(L('CityApp.Making', { count: items.length }), async () => {
      await this.ctl.ensureStore()
      const made = await this.ctl.fromImages(items, {
        notes,
        posts: this.dropPosts,
        onProgress: (i, n) => {
          const line = this.element?.querySelector('.nf-cm-busy span')
          if (line && i < n) line.textContent = L('CityApp.MakingN', { n: i + 1, count: n })
        }
      })
      for (const acc of made) this.open.add(acc.id)
      this.filter = { q: '', voice: '' }
      return L('CityApp.Made', { names: made.map(a => a.name).join(', ') || '—' })
    })
  }
}
