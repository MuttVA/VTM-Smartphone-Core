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
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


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
    this.tab = ['schedule', 'x', 'crowd'].includes(options.tab) ? options.tab : 'accounts'
    this.crowdQ = ''
    this.crowdKind = ''
    this.crowdShare = 0.5
    this.crowdShown = 60
    this.xText = ''
    this.xHours = 3
    this.xHelper = null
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
    const xList = ctl.x.list()
    if (this.tab === 'x' && this.xHelper === null) {
      this.xHelper = false
      ctl.x.helper().then(on => { if (on) { this.xHelper = true; if (this.rendered && this.tab === 'x') this.render() } })
    }
    return {
      tab: this.tab,
      isAccounts: this.tab === 'accounts',
      isSchedule: this.tab === 'schedule',
      isX: this.tab === 'x',
      isCrowd: this.tab === 'crowd',
      crowdCount: ctl.crowd.list().length,
      crowd: this.tab === 'crowd' ? this._crowdView() : null,
      xCount: xList.length,
      xAuthorCount: this.tab === 'x' ? ctl.xAuthors().length : 0,
      xText: this.xText,
      xHelper: this.xHelper,
      xHours: [1, 3, 6, 12, 24].map(h => ({ h, label: L('XQueue.LaterHours', { hours: h }), selected: h === this.xHours })),
      xItems: this.tab === 'x' ? xList.map(it => this._xView(it, roster)) : [],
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

  /** 0.15: the Crowd tab. */
  _crowdView () {
    const c = this.ctl.crowd
    const list = c.list()
    const personas = c.personas()
    const counts = c.comments()
    const q = this.crowdQ.trim().toLowerCase()
    const match = list.filter(m => (!this.crowdKind || (this.crowdKind === 'regular' ? m.regular : this.crowdKind === 'pictured' ? !!m.img : m.persona === this.crowdKind)) &&
      (!q || `${m.name} ${m.handle} ${m.bio} ${m.area}`.toLowerCase().includes(q)))
    const st = c.state()
    return {
      q: this.crowdQ,
      total: list.length,
      pictured: list.filter(m => m.img).length,
      regulars: list.filter(m => m.regular).length,
      removed: Object.keys(st.removed ?? {}).length,
      heard: list.filter(m => counts.get(m.id)).length,
      kinds: [
        { id: '', label: L('Crowd.AllKinds'), selected: !this.crowdKind },
        { id: 'regular', label: L('Crowd.Regulars'), selected: this.crowdKind === 'regular' },
        { id: 'pictured', label: L('Crowd.WithPictures'), selected: this.crowdKind === 'pictured' },
        ...c.mix().map(p => ({ id: p.id, label: `${p.label} (${p.n})`, selected: this.crowdKind === p.id }))
      ],
      facesDir: this.crowdDir ?? st.facesDir ?? '',
      shares: [[0.25, '25%'], [0.5, '50%'], [0.75, '75%'], [1, '100%']].map(([v, label]) => ({ v, label, selected: v === this.crowdShare })),
      members: match.slice(0, this.crowdShown).map(m => ({
        id: m.id,
        name: m.name,
        handle: m.handle,
        bio: m.bio,
        img: m.img || '',
        hue: m.hue,
        initials: m.name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).map(w => w[0] ?? '').join('').slice(0, 2).toUpperCase() || '?',
        regular: m.regular,
        said: counts.get(m.id) ?? 0,
        kinds: Object.entries(personas).map(([id, p]) => ({ id, label: p.label, selected: id === m.persona }))
      })),
      more: Math.max(0, match.length - this.crowdShown)
    }
  }

  async _onCrowdClick (act, btn) {
    const c = this.ctl.crowd
    const id = btn.closest('[data-crowd]')?.dataset.crowd
    switch (act) {
      case 'crowd-add':
        await c.add(50)
        this.status = L('Crowd.Added', { count: 50 })
        return this.render()
      case 'crowd-more':
        this.crowdShown += 60
        return this.render()
      case 'crowd-fetch':
        return this._run(L('Crowd.Fetching'), async () => {
          const r = await c.fetchPictures(this.crowdShare)
          if (r.reason === 'needs-helper') return L('Crowd.NeedsHelper')
          if (r.reason === 'no-unsplash-key') return L('Crowd.NoUnsplashKey')
          if (r.reason === 'enough') return L('Crowd.Enough')
          if (r.reason) return L('Crowd.FetchFailed', { error: r.reason })
          const parts = [L('Crowd.Pictured', { count: r.given })]
          if (r.limited) parts.push(L('Crowd.Limited'))
          else if (r.short) parts.push(L('Crowd.Short'))
          return parts.join(' ')
        })
      case 'crowd-browse': {
        const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker?.implementation ?? globalThis.FilePicker
        const current = this.crowdDir ?? c.state().facesDir ?? ''
        new FP({ type: 'folder', current, callback: path => { this.crowdDir = String(path ?? '').replace(/\/+$/, ''); this.render() } }).render(true)
        return
      }
      case 'crowd-folder':
        return this._run(L('Crowd.Picturing'), async () => {
          const dir = (this.crowdDir ?? c.state().facesDir ?? '').trim()
          const r = await c.folderPictures(this.crowdShare, dir)
          if (r.reason === 'no-folder') return L('Crowd.NoFolder')
          if (r.reason === 'empty') return L('Crowd.FolderEmpty', { dir })
          if (r.reason === 'all-used') return L('Crowd.FolderUsed')
          if (!r.given) return L('Crowd.Enough')
          return [L('Crowd.Pictured', { count: r.given }), r.short ? L('Crowd.FolderShort') : ''].filter(Boolean).join(' ')
        })
      case 'crowd-nopics': {
        const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('Crowd.NoPicsTitle') }, content: `<p>${L('Crowd.NoPicsConfirm')}</p>` }).catch(() => false)
        if (ok) { await c.clearPictures(); this.render() }
        return
      }
      case 'crowd-restore':
        await c.restore()
        return this.render()
      case 'crowd-rebuild': {
        const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('Crowd.RebuildTitle') }, content: `<p>${L('Crowd.RebuildConfirm')}</p>` }).catch(() => false)
        if (ok) { await c.rebuild(); this.status = L('Crowd.Rebuilt'); this.render() }
        return
      }
      case 'crowd-regular': {
        const m = c.list().find(x => x.id === id)
        if (m) { await c.edit(id, { regular: !m.regular }); this.render() }
        return
      }
      case 'crowd-remove':
        if (id) { await c.remove(id); this.render() }
        return
      case 'crowd-pic': {
        const path = await this.ctl.pickImage({ view: {}, title: L('CityApp.Avatar'), crop: AVATAR_CROP })
        if (path && id) { await c.edit(id, { img: path, imgId: '', imgCredit: '' }); this.render() }
        return
      }
      case 'crowd-unpic':
        if (id) { await c.edit(id, { img: '', imgId: '', imgCredit: '' }); this.render() }
    }
  }

  /** One queued post as the "From X" tab shows it. */
  _xView (it, roster) {
    const who = it.name || (it.handle ? `@${it.handle}` : L('XQueue.Unknown'))
    const accounts = [
      ...(it.name || it.handle ? [{ id: 'asis', label: L('XQueue.AsIs', { name: who }) }] : []),
      { id: 'auto', label: L('XQueue.Auto') },
      ...roster.filter(a => a.active !== false).map(a => ({ id: a.id, label: `${a.name} (@${a.handle})` }))
    ].map(o => ({ ...o, selected: o.id === it.account }))
    const notes = { 'posted-before': 'PostedBefore', 'photos-need-helper': 'PhotosNeedHelper', 'photos-failed': 'PhotosFailed', video: 'Video', 'read-failed': 'ReadFailed', 'no-ai': 'NoAi' }
    return {
      ...it,
      isShot: it.kind === 'shot',
      initials: String(it.name || it.handle || '?').slice(0, 2).toUpperCase(),
      likesLabel: it.likes === null || it.likes === undefined ? '' : compact(it.likes),
      when: Number.isFinite(Date.parse(it.when)) && /\d{4}-\d\d-\d\dT/.test(it.when ?? '') ? new Date(it.when).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : (it.when || ''),
      showOriginal: !!it.text && it.text.trim() !== String(it.draft ?? '').trim(),
      hasMedia: (it.photos ?? []).length > 0 || !!it.video?.path,
      videoLabel: it.video?.gif ? 'GIF' : (it.video?.secs ? `${Math.floor(it.video.secs / 60)}:${String(Math.round(it.video.secs % 60)).padStart(2, '0')}` : L('XQueue.VideoShort')),
      photos: (it.photos ?? []).map((src, i) => ({ src, i })),
      noteText: notes[it.note] ? L(`XQueue.Note.${notes[it.note]}`) : '',
      accounts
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
    root.querySelector('[data-field="crowd-q"]')?.addEventListener('input', ev => {
      this.crowdQ = ev.currentTarget.value
      this.crowdShown = 60
      clearTimeout(this._qTimer)
      this._qTimer = setTimeout(() => this._rerenderKeepFocus('[data-field="crowd-q"]'), 250)
    })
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
    // 0.14: links and screenshots dropped (or pasted) on the From X tab join the queue.
    if (this.tab === 'x') {
      const zone = root.querySelector('.nf-cm-body') ?? root
      const drop = root.querySelector('[data-x-drop]')
      zone.addEventListener('dragover', ev => { ev.preventDefault(); drop?.classList.add('is-over') })
      zone.addEventListener('dragleave', ev => { if (!zone.contains(ev.relatedTarget)) drop?.classList.remove('is-over') })
      zone.addEventListener('drop', ev => { drop?.classList.remove('is-over'); this._onXDrop(ev) })
    }
    if (!this._pasteWired) {
      this._pasteWired = true
      root.addEventListener('paste', ev => {
        if (this.tab !== 'x') return
        const files = [...(ev.clipboardData?.files ?? [])].filter(f => f.type?.startsWith('image/'))
        if (files.length) { ev.preventDefault(); return this._xShots(files) }
        // Links pasted anywhere but the link box go straight in.
        const text = ev.clipboardData?.getData('text/plain') ?? ''
        if (!ev.target.closest?.('[data-field="x-links"], .nf-x-draft') && /(x|twitter)\.com\/\w+\/status/i.test(text)) { ev.preventDefault(); this._xLinks(text) }
      })
    }
  }

  /* ------------------------------------------------------------ 0.14: From X */

  async _onXDrop (ev) {
    ev.preventDefault()
    const dt = ev.dataTransfer
    if (!dt) return
    const files = [...(dt.files ?? [])].filter(f => f.type?.startsWith('image/'))
    if (files.length) return this._xShots(files)
    const text = [dt.getData('text/uri-list'), dt.getData('text/plain')].filter(Boolean).join('\n')
    if (/(x|twitter)\.com\/\w+\/status/i.test(text)) return this._xLinks(text)
    let data = null
    try { data = JSON.parse(dt.getData('text/plain')) } catch { data = null }
    const src = data?.texture?.src ?? data?.src
    if (src) return this._xAddShotPaths([src])
  }

  _xLinks (text) {
    return this._run(L('XQueue.Reading'), async () => {
      const r = await this.ctl.x.addLinks(text, (i, n) => {
        const line = this.element?.querySelector('.nf-cm-busy span')
        if (line && n > 1) line.textContent = L('XQueue.ReadingN', { n: i + 1, count: n })
      })
      if (!r.found) return L('XQueue.NoLinks')
      this.xText = ''
      const parts = [L('XQueue.Added', { count: r.added })]
      if (r.dupes) parts.push(L('XQueue.Dupes', { count: r.dupes }))
      if (r.failed.length) parts.push(L('XQueue.Failed', { count: r.failed.length, error: r.failed[0].error }))
      return parts.join(' ')
    })
  }

  async _xShots (files) {
    this.busy = L('CityApp.Uploading')
    this.render()
    const paths = []
    for (const file of files.slice(0, 12)) {
      const path = await this.ctl.upload(file)
      if (path) paths.push(path)
    }
    this.busy = ''
    return this._xAddShotPaths(paths)
  }

  _xAddShotPaths (paths) {
    if (!paths.length) return this.render()
    return this._run(L('XQueue.ReadingShot'), async () => {
      const r = await this.ctl.x.addShots(paths, (i, n) => {
        const line = this.element?.querySelector('.nf-cm-busy span')
        if (line && n > 1) line.textContent = L('XQueue.ReadingShotN', { n: i + 1, count: n })
      })
      return r.failed.length ? L('XQueue.ShotFailed', { count: r.failed.length, error: r.failed[0].error }) : L('XQueue.Added', { count: r.added })
    })
  }

  /** What happened with the author's real X profile, in words (empty when nothing to say). */
  _profileLine (p) {
    if (!p || p.fresh) return ''
    if (p.ok) return L('XQueue.ProfileSynced', { count: p.count })
    const why = { 'needs-helper': L('XQueue.WhyHelper'), 'old-helper': L('XQueue.WhyOldHelper') }[p.reason] ?? p.reason
    return L('XQueue.ProfileFailed', { reason: why })
  }

  /** The draft as typed right now (a change event may not have fired yet). */
  async _xSaveDraft (id) {
    const box = this.element?.querySelector(`[data-x="${id}"] .nf-x-draft`)
    if (box) await this.ctl.x.update(id, { draft: box.value })
  }

  async _onXClick (act, btn) {
    const id = btn.closest('[data-x]')?.dataset.x
    const x = this.ctl.x
    switch (act) {
      case 'x-add': {
        const text = this.element?.querySelector('[data-field="x-links"]')?.value ?? this.xText
        this.xText = text
        return this._xLinks(text)
      }
      case 'x-file': {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = 'image/*'
        input.multiple = true
        input.addEventListener('change', () => { const files = [...(input.files ?? [])]; if (files.length) this._xShots(files) })
        input.click()
        return
      }
      case 'x-clear': {
        const ok = await foundry.applications.api.DialogV2.confirm({
          window: { title: L('XQueue.ClearTitle') },
          content: `<p>${L('XQueue.ClearConfirm')}</p>`
        }).catch(() => false)
        if (ok) { await x.clear(); this.render() }
        return
      }
      case 'x-skip':
        await x.skip(id)
        return this.render()
      case 'x-profiles':
        return this._run(L('XQueue.Refreshing'), async () => {
          const authors = this.ctl.xAuthors()
          let ok = 0
          let last = null
          for (const [i, a] of authors.entries()) {
            const line = this.element?.querySelector('.nf-cm-busy span')
            if (line) line.textContent = L('XQueue.RefreshingN', { n: i + 1, count: authors.length, name: a.name || a.handle })
            last = await x.syncProfile({ id: `x_${a.handle}`, handle: a.handle, name: a.name, avatar: '' }, a.xHandle, { force: true })
            if (last?.ok) ok++
          }
          return ok === authors.length ? L('XQueue.Refreshed', { count: ok }) : [L('XQueue.Refreshed', { count: ok }), this._profileLine(last?.ok ? null : last)].join(' ')
        })
      case 'x-unphoto': {
        const it = x.list().find(i => i.id === id)
        if (!it) return
        await this._xSaveDraft(id)
        await x.update(id, { photos: it.photos.filter((p, i) => i !== Number(btn.dataset.i)) })
        return this.render()
      }
      case 'x-unvideo':
        await this._xSaveDraft(id)
        await x.update(id, { video: null })
        return this.render()
      case 'x-wholeshot': {
        const it = x.list().find(i => i.id === id)
        if (!it?.shot) return
        await this._xSaveDraft(id)
        await x.update(id, { photos: [it.shot] })
        return this.render()
      }
      case 'x-rewrite':
        await this._xSaveDraft(id)
        return this._run(L('XQueue.Rewriting'), async () => {
          const it = x.list().find(i => i.id === id)
          if (it?.account === 'asis') await x.update(id, { account: 'auto' })
          await x.rewrite(id)
          return L('XQueue.Rewritten')
        })
      case 'x-post':
      case 'x-later': {
        await this._xSaveDraft(id)
        const later = act === 'x-later'
        return this._run(L('CityApp.Posting'), async () => {
          await this.ctl.ensureStore()
          const r = await x.post(id, { later, hours: this.xHours })
          const done = later ? L('XQueue.Scheduled', { hours: this.xHours }) : L('CityApp.Posted')
          return [done, this._profileLine(r?.profile)].filter(Boolean).join(' ')
        })
      }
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
    if (btn.dataset.act.startsWith('x-')) return this._onXClick(btn.dataset.act, btn)
    if (btn.dataset.act.startsWith('crowd-')) return this._onCrowdClick(btn.dataset.act, btn)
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
    if (field === 'x-links') { this.xText = el.value; return }
    if (field === 'x-hours') { this.xHours = Number(el.value) || 3; return }
    if (field === 'x-draft' || field === 'x-account') {
      const xid = el.closest('[data-x]')?.dataset.x
      if (!xid) return
      await ctl.x.update(xid, field === 'x-draft' ? { draft: el.value } : { account: el.value })
      if (field === 'x-account') this.render()
      return
    }
    if (field === 'share') return ctl.setSetting('afterDarkShare', el.value)
    if (field === 'crowd-kind') { this.crowdKind = el.value; this.crowdShown = 60; return this.render() }
    if (field === 'crowd-share') { this.crowdShare = Number(el.value) || 0.5; return }
    if (field === 'crowd-dir') { this.crowdDir = el.value.trim(); return }
    if (field.startsWith('crowd-m-')) {
      const cid = el.closest('[data-crowd]')?.dataset.crowd
      const f = field.slice(8)
      if (!cid || !['name', 'handle', 'bio', 'persona'].includes(f)) return
      const value = f === 'handle' ? el.value.replace(/^@/, '').replace(/[^A-Za-z0-9._]/g, '').slice(0, 24) : el.value.trim().slice(0, f === 'bio' ? 160 : 40)
      if (!value) return this.render()
      await ctl.crowd.edit(cid, { [f]: value })
      return
    }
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
    for (const a of chronicleActors()) for (const src of [a.img, a.prototypeToken?.texture?.src]) if (src) byFace.set(pathKey(src), a)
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
