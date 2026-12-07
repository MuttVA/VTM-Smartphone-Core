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

/** A path compared loosely: decoded, no host or leading slash, lower case. */
function pathKey (path) {
  let p = String(path ?? '').trim()
  try { p = decodeURIComponent(p) } catch { /* keep */ }
  return p.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '').toLowerCase()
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
      galleryOpen: !!this._picking,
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
        // 0.13.2: the suite's SPC portrait picker (Core 0.8), docked to this window
        return this._togglePicker()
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

  /* ------------------------------------------------------------ 0.13.2: the suite's SPC portrait picker */

  async close (options) {
    if (this._picking) game.modules.get('vtm-chronicle-core')?.api?.portraits?.close?.()
    return super.close(options)
  }

  /** Core's portrait picker, docked to this window: picked faces become accounts (an actor's face brings their name and bio). */
  async _togglePicker () {
    const portraits = game.modules.get('vtm-chronicle-core')?.api?.portraits
    if (this._picking) { portraits?.close?.(); return }
    if (!portraits?.pick) {
      const path = await this.ctl.pickImage({ view: {}, title: L('CityApp.FromPicture') })
      if (path) return this._makeFrom([{ path, name: '', notes: '' }])
      return
    }
    this._picking = true
    this.render()
    const accounts = () => this.ctl.roster().flatMap(a => [[a.avatar, `@${a.handle}`], ...(a.source ? [[a.source, `@${a.handle}`]] : [])])
    const paths = await portraits.pick({
      anchor: this.element,
      title: L('CityApp.Gallery.Title'),
      multi: true,
      confirm: L('CityApp.Gallery.MakeShort'),
      used: accounts,
      onOther: () => this.ctl.pickImage({ view: {}, title: L('CityApp.FromPicture') })
    })
    this._picking = false
    if (!this.rendered) return
    if (!paths?.length) return this.render()
    const byFace = new Map()
    for (const a of game.actors ?? []) for (const src of [a.img, a.prototypeToken?.texture?.src]) if (src) byFace.set(pathKey(src), a)
    return this._makeFrom(paths.map(path => {
      const actor = byFace.get(pathKey(path))
      return { path, name: actor?.name ?? '', notes: actor ? actorBio(actor) : '' }
    }))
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
