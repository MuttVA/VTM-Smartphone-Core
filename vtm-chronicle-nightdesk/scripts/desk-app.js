// Night Desk: the GM's window. Three parts, re-rendered separately so a Hunger change on one character redraws the roster without touching the notes the GM is typing:
// `night` (the command bar), `roster` (one card per character), and `side` (tabs: City, Clocks, Notes, Who's here, Library, Tonight).
// 0.5.0: the command bar's chips open small panels that survive a redraw, the roster has find-by-name, a floating group bar and a brief glow on whatever
// just changed, the side tabs carry unread counts, and the window has keys: / find, 1-6 tabs, Esc closes a panel or unticks.

import {
  MODULE_ID, FORGE_ID, beast, getDesk, updateDesk, addClock, setClock, removeClock, postClock, coterieChoices, clockSlices, readRoster, pin, unpin, readNight, readLog, summarizeLog,
  search, hasLibrary, getView, setView, changeTrack, openRoll, showImage, changeWeather, stepTime, readCast,
  wire, links, readCity, CITY_FILTER_IDS, openMap, changeMasquerade, buildRecapFacts, forgeCanWrite, forgeCanSave, writeRecap, saveRecap, quickNpc, quickNpcBlocker,
  unreadCounts
} from './desk-data.js'
import { bindCards, popOutCard, CARD_DRAG } from './card-window.js'
import { readInbox, openInboxItem, hasInboxApps } from './inbox.js'
import { readDrops, dropDialog, removeDrop, clearSent, checkDrops } from './drops.js'

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api

const FILTER_IDS = ['all', 'pcs', 'npcs', 'kindred', 'trouble']
const SORT_IDS = ['kindred', 'name', 'hunger', 'hurt']
// 0.6: Tonight (the Co-Storyteller's running night), Inbox (everything in the phone apps waiting on the Storyteller) and Drops (timed texts, calls,
// posts and charges). The Beast's log keeps its old id 'log' so saved views still open it.
const TAB_IDS = ['tonight', 'inbox', 'city', 'clocks', 'drops', 'notes', 'cast', 'library', 'log']
const TAB_ICONS = { tonight: 'fa-masks-theater', inbox: 'fa-inbox', city: 'fa-city', clocks: 'fa-clock', drops: 'fa-paper-plane', notes: 'fa-feather', cast: 'fa-people-group', library: 'fa-book', log: 'fa-paw' }
const COST_ID = 'vtm-chronicle-costoryteller'
const tonightApi = () => (game.modules.get(COST_ID)?.active ? game.modules.get(COST_ID)?.api?.tonight ?? null : null)
const HELP_ICONS = { describe: 'fa-eye', ruling: 'fa-dice-d10', complication: 'fa-bolt', improv: 'fa-user-plus', offscript: 'fa-route', pace: 'fa-stopwatch' }
const HELP_LABELS = { describe: 'Describe', ruling: 'Ruling', complication: 'Complication', improv: 'Improvise an SPC', offscript: 'Off script', pace: 'Pace check' }
const timeOf = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '')

const setListApi = () => (game.modules.get('minds-theater')?.active ? game.modules.get('minds-theater')?.api?.setList ?? null : null)

/** 0.6.1: Mind's Theater's set list (the backdrops planned for tonight), for the top of the Tonight tab. */
function readSetList () {
  const api = setListApi()
  if (!api) return null
  let l = null
  try { l = api.get() } catch (err) { console.warn(`${MODULE_ID} | set list`, err) }
  if (!l?.items?.length) return null
  const nextAt = l.at < 0 ? 0 : l.at + 1
  return {
    items: l.items.map((it, i) => ({ i, name: it.name, on: i === l.at, next: i === nextAt })),
    hasPrev: l.at > 0,
    nextName: l.items[nextAt]?.name ?? ''
  }
}

/** The night as the Tonight tab shows it, or { running: false } when no night is running in the Co-Storyteller. */
function readTonight () {
  const api = tonightApi()
  if (!api) return { available: false }
  let s = null
  try { s = api.state() } catch (err) { console.warn(`${MODULE_ID} | Tonight`, err) }
  if (!s) return { available: true, running: false }
  const p = s.pace
  return {
    available: true,
    running: true,
    title: s.title,
    beat: s.beat,
    paceText: `${p.elapsed} of ${p.total || '?'} min${p.drift > 10 ? ` · ${p.drift} behind` : p.drift < -10 ? ` · ${-p.drift} ahead` : ' · on time'}`,
    paceClass: p.drift > 10 ? 'behind' : p.drift < -10 ? 'ahead' : 'on',
    paceLine: p.line,
    alerts: s.alerts.map(a => ({ ...a, when: timeOf(a.at) })),
    short: s.spotlight.filter(x => x.short),
    spcs: s.spcs,
    canHelp: s.canHelp,
    help: api.kinds().map(k => ({ id: k, icon: HELP_ICONS[k] ?? 'fa-wand-magic-sparkles', label: HELP_LABELS[k] ?? k }))
  }
}

/** What a card shows, per track, so a redraw can tell which rows just changed and glow them for a moment. */
const signature = (c) => ({
  hunger: String(c.hunger),
  humanity: `${c.humanity}/${c.stains}`,
  health: c.health?.boxes?.join(',') ?? '',
  willpower: c.willpower?.boxes?.join(',') ?? '',
  money: c.money ? `${c.money.dots}/${c.money.balanceText}/${c.money.strain}/${c.money.waiting}` : ''
})
const isTyping = (t) => !!t?.closest?.('input, textarea, select, [contenteditable]')

const L = (k, data) => (data ? game.i18n.format(`${MODULE_ID}.${k}`, data) : game.i18n.localize(`${MODULE_ID}.${k}`))

export class NightDeskApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-nightdesk',
    classes: ['vtm-nightdesk', 'vtmc-window'],
    tag: 'div',
    window: { title: 'vtm-chronicle-nightdesk.WindowTitle', icon: 'fa-solid fa-moon', resizable: true },
    position: { width: 1120, height: 720 }
  }

  static PARTS = {
    night: { template: `modules/${MODULE_ID}/templates/night.hbs` },
    roster: { template: `modules/${MODULE_ID}/templates/roster.hbs`, scrollable: ['.nd-roster'] },
    side: { template: `modules/${MODULE_ID}/templates/side.hbs`, scrollable: ['.nd-side-body'] }
  }

  query = ''
  scope = 'library'
  results = []
  place = ''
  cityFilter = 'all'
  /** the Quick NPC box: its text while the Forge works, and whether it is working */
  quick = { busy: false, text: '' }
  /** uuids of the cards ticked for a group action (this window only, cleared on close) */
  selected = new Set()
  /** find-by-name text over the roster (filters in place, no redraw) */
  find = ''
  /** whether the Quick NPC line is showing */
  quickOpen = false
  /** the command-bar panel that is open ('time', 'weather', 'masq', 'heat', 'beast'), kept open across redraws */
  menu = null
  /** each card's last drawn values, to glow what changed */
  lastSeen = new Map()

  constructor (options = {}) {
    const saved = game.settings.get(MODULE_ID, 'windowPosition')
    const position = saved?.width ? { width: saved.width, height: saved.height, ...(saved.left != null ? { left: saved.left, top: saved.top } : {}) } : {}
    super(foundry.utils.mergeObject({ position }, options))
  }

  get tab () { return TAB_IDS.includes(getView().tab) ? getView().tab : 'clocks' }

  /** Remember where and how big the GM left the window (debounced: dragging fires this constantly). */
  _onPosition (position) {
    super._onPosition?.(position)
    clearTimeout(this._posTimer)
    this._posTimer = setTimeout(() => {
      const { left, top, width, height } = this.position
      if (width && height) game.settings.set(MODULE_ID, 'windowPosition', { left, top, width, height })
    }, 600)
  }

  _onClose (options) {
    super._onClose?.(options)
    this.selected.clear()
    this.menu = null
    this.lastSeen.clear()
    if (this._docDown) document.removeEventListener('pointerdown', this._docDown, true)
    if (this._docKey) document.removeEventListener('keydown', this._docKey, true)
    this._docDown = this._docKey = null
  }

  /**
   * Window-wide keys and click-away for the command bar's panels, bound once per opening. Keys go through the document because a redraw
   * takes focus away from the button that was clicked; they only count while the GM's last click was on the desk.
   */
  _onFirstRender (context, options) {
    super._onFirstRender?.(context, options)
    this._docDown = (e) => {
      this.engaged = !!this.element?.contains(e.target)
      if (!this.menu) return
      const open = this.element?.querySelector(`[data-pop-key="${this.menu}"]`)
      if (open && open.contains(e.target)) return
      this.setMenu(null)
    }
    this._docKey = (e) => {
      if (!this.rendered || !this.engaged) return
      // typing somewhere else (chat, a sheet) is never ours
      if (isTyping(e.target) && !this.element.contains(e.target)) return
      this._onKey(e)
    }
    document.addEventListener('pointerdown', this._docDown, true)
    document.addEventListener('keydown', this._docKey, true)
    this.engaged = true
  }

  _onKey (e) {
    if (e.key === 'Escape') {
      if (this.menu) { this.setMenu(null); e.stopPropagation(); return }
      const open = this.element.querySelector('.nd-menu-wrap.open')
      if (open) { open.classList.remove('open', 'up', 'fixed'); e.stopPropagation(); return }
      if (e.target?.classList?.contains('nd-find-input') && e.target.value) { e.target.value = ''; this.applyFind(''); e.stopPropagation(); return }
      if (this.selected.size) { this.selected.clear(); this.render({ parts: ['roster'] }); e.stopPropagation() }
      return
    }
    if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.key === '/') {
      // stopPropagation: Foundry's own keys (the macro hotbar's 1-0) shouldn't fire while the desk has focus
      e.preventDefault(); e.stopPropagation()
      this.element.querySelector('.nd-find-input')?.focus()
      return
    }
    const n = Number(e.key)
    if (e.key.length === 1 && n >= 1 && n <= TAB_IDS.length) { e.preventDefault(); e.stopPropagation(); this.showTab(TAB_IDS[n - 1]) }
  }

  async showTab (tab) {
    await setView({ tab })
    this.render({ parts: ['side'] })
  }

  /** Open (or close, with null) one of the command bar's panels. */
  setMenu (key) {
    this.menu = key
    for (const w of this.element?.querySelectorAll('[data-pop-key]') ?? []) w.classList.toggle('open', w.dataset.popKey === key)
  }

  /** Hide the cards whose name doesn't contain the find text. In place: no redraw, so typing stays smooth. */
  applyFind (text = this.find) {
    this.find = text
    const q = String(text ?? '').trim().toLowerCase()
    const root = this.element?.querySelector('.nd-roster')
    if (!root) return
    let shown = 0
    let total = 0
    for (const card of root.querySelectorAll('.nd-card[data-uuid]')) {
      total++
      const hit = !q || (card.dataset.name ?? '').toLowerCase().includes(q)
      card.hidden = !hit
      if (hit) shown++
    }
    const none = root.querySelector('.nd-find-none')
    if (none) none.hidden = !(q && total && !shown)
    this.element.querySelector('.nd-find')?.classList.toggle('active', !!q)
  }

  /** The counts on the side tabs, updated in place (a redraw would cost the GM their place in the notes). */
  updateBadges () {
    const counts = this.badgeCounts()
    for (const id of ['tonight', 'inbox', 'city', 'log']) {
      const badge = this.element?.querySelector(`[data-tab-badge="${id}"]`)
      if (!badge) continue
      const { n, alert } = counts[id]
      const show = n > 0 && this.tab !== id
      badge.hidden = !show
      badge.textContent = n > 99 ? '99+' : String(n)
      badge.classList.toggle('alert', show && alert)
    }
  }

  seen () { return getView().seen ?? {} }

  /** City and Beast: new since last looked at. Tonight: the night's alerts since last looked at. Inbox: everything still waiting (it empties as the GM answers). */
  badgeCounts () {
    const seen = this.seen()
    const counts = unreadCounts(seen)
    let tonight = { n: 0, alert: false }
    try {
      const alerts = (tonightApi()?.state()?.alerts ?? []).filter(a => (Number(a.at) || 0) > (Number(seen.tonight) || 0))
      tonight = { n: alerts.length, alert: alerts.some(a => a.severity === 'danger') }
    } catch { /* no night */ }
    let inbox = { n: 0, alert: false }
    try { inbox = { n: hasInboxApps() ? readInbox().length : 0, alert: false } } catch { /* an app changed shape */ }
    return { ...counts, tonight, inbox }
  }

  /** Something new on the wire or in the Beast's log: redraw the tab that shows it, or just bump its badge. */
  onFeed (tab) {
    if (!this.rendered) return
    if (this.tab === tab) this.render({ parts: ['side'] })
    else this.updateBadges()
  }

  _onRender (context, options) {
    super._onRender?.(context, options)
    this.element.classList.toggle('nd-no-side', !getView().side)
    const parts = options?.parts ?? ['night', 'roster', 'side']
    if (parts.includes('night') && this.menu) {
      const w = this.element.querySelector(`[data-pop-key="${this.menu}"]`)
      if (w) { w.classList.add('open', 'no-anim'); requestAnimationFrame(() => w.classList.remove('no-anim')) } else this.menu = null
    }
    if (parts.includes('roster')) this.applyFind()
    if (parts.includes('side')) {
      // looking at City, Tonight or the Beast's log marks it read
      if (['city', 'log', 'tonight'].includes(this.tab)) setView({ seen: { ...this.seen(), [this.tab]: Date.now() } }).then(() => this.updateBadges())
      else this.updateBadges()
    }
  }

  async _prepareContext (options) {
    const desk = getDesk()
    const b = beast()
    const view = getView()
    // a ticked card that left the desk (unpinned, deleted) stops counting
    const everyone = readRoster().cards
    const live = new Set(everyone.map(c => c.uuid))
    for (const u of this.selected) if (!live.has(u)) this.selected.delete(u)
    const picked = everyone.filter(c => this.selected.has(c.uuid))
    const { cards, counts, total } = readRoster({ filter: view.filter, sort: view.sort, selected: this.selected })
    // glow the rows that changed since the roster was last drawn (only when the roster itself is being drawn)
    const drawingRoster = !options?.parts || options.parts.includes('roster')
    if (drawingRoster) {
      for (const c of cards) {
        const now = signature(c)
        const was = this.lastSeen.get(c.uuid)
        if (was) c.flash = Object.fromEntries(Object.keys(now).map(k => [k, now[k] !== was[k]]))
        this.lastSeen.set(c.uuid, now)
      }
    }
    const tab = this.tab
    const unread = this.badgeCounts()
    // the inbox rows, kept so a click can find the one it means
    this._inboxRows = tab === 'inbox' && hasInboxApps() ? readInbox() : []
    const cots = new Map(coterieChoices().map(c => [c.id, c.name]))
    return {
      hasBeast: !!b,
      view,
      night: readNight(),
      roster: cards,
      rosterTotal: total,
      filters: FILTER_IDS.map(id => ({ id, label: L(`filter.${id}`), hint: L(`filter.${id}Hint`), count: counts[id] ?? 0, active: view.filter === id, hot: id === 'trouble' && (counts[id] ?? 0) > 0 })),
      sorts: SORT_IDS.map(id => ({ id, label: L(`sort.${id}`), active: view.sort === id })),
      selection: { count: picked.length, kindred: picked.some(c => c.kindred) },
      quick: this.quick,
      quickOpen: this.quickOpen || this.quick.busy || !!this.quick.text,
      find: this.find,
      tab,
      tabs: TAB_IDS.map((id, i) => ({
        id,
        label: L(`tabs.${id}`),
        icon: TAB_ICONS[id],
        key: i + 1,
        active: tab === id,
        badge: tab !== id && unread[id]?.n ? (unread[id].n > 99 ? '99+' : unread[id].n) : 0,
        alert: tab !== id && !!unread[id]?.alert
      })),
      isClocks: tab === 'clocks',
      isNotes: tab === 'notes',
      isCast: tab === 'cast',
      isLibrary: tab === 'library',
      isLog: tab === 'log',
      isCity: tab === 'city',
      isTonight: tab === 'tonight',
      tonight: tab === 'tonight' ? readTonight() : null,
      setList: tab === 'tonight' ? readSetList() : null,
      isInbox: tab === 'inbox',
      inbox: tab === 'inbox' ? { rows: this._inboxRows.map((r, i) => ({ ...r, index: i })), hasApps: hasInboxApps() } : null,
      isDrops: tab === 'drops',
      drops: tab === 'drops' ? readDrops() : null,
      city: tab === 'city' ? readCity({ filter: this.cityFilter }) : null,
      cityFilters: CITY_FILTER_IDS.map(id => ({ id, label: L(`city.filter.${id}`), active: this.cityFilter === id })),
      cast: tab === 'cast' ? readCast({ place: this.place }) : null,
      clocks: desk.clocks.map(c => ({ ...c, slices: clockSlices(c.size, c.filled), done: c.filled >= c.size, heatName: c.heat ? cots.get(c.heat) ?? '' : '' })),
      notes: desk.notes,
      query: this.query,
      scopeLibrary: this.scope === 'library',
      hasLibrary: hasLibrary(),
      results: this.results,
      searched: !!this.query,
      log: readLog()
    }
  }

  /** Bound per part (not in _onRender), so a part that wasn't redrawn never gets its listeners twice. */
  _attachPartListeners (partId, el, options) {
    super._attachPartListeners(partId, el, options)
    const on = (sel, type, fn) => el.querySelectorAll(sel).forEach(n => n.addEventListener(type, fn))
    const b = beast()

    /* ---- night bar ---- */
    on('[data-nd=dusk]', 'click', () => this.beginNight())
    on('[data-nd=dawn]', 'click', () => this.closeNight())
    on('[data-nd=frenzy-all]', 'click', () => { this.setMenu(null); b?.openFrenzyCaller() })
    on('[data-nd=remorse-all]', 'click', () => { this.setMenu(null); b?.callRemorse() })
    on('[data-menu]', 'click', (e) => { const k = e.currentTarget.dataset.menu; this.setMenu(this.menu === k ? null : k) })
    on('[data-nd=wx]', 'click', (e) => changeWeather({ condition: e.currentTarget.dataset.condition }))
    on('[data-nd=jump]', 'click', (e) => game.modules.get('vtm-chronicle-phone-calendar')?.api?.advanceToHour(Number(e.currentTarget.dataset.hour)))
    on('[data-nd=step]', 'click', (e) => stepTime(e.currentTarget.dataset.step))
    on('[data-nd=temp]', 'click', (e) => changeWeather({ tempBy: Number(e.currentTarget.dataset.by) }))
    on('[data-nd=masq]', 'click', (e) => changeMasquerade(Number(e.currentTarget.dataset.by)))
    on('[data-nd=toggle-side]', 'click', async () => { await setView({ side: !getView().side }); this.element.classList.toggle('nd-no-side', !getView().side) })

    /* ---- roster: toolbar, selection, cards ---- */
    on('[data-filter]', 'click', async (e) => { await setView({ filter: e.currentTarget.dataset.filter }); this.render({ parts: ['roster'] }) })
    on('.nd-sort', 'change', async (e) => { await setView({ sort: e.currentTarget.value }); this.render({ parts: ['roster'] }) })
    on('[data-nd=compact]', 'click', async () => { await setView({ compact: !getView().compact }); this.render({ parts: ['roster'] }) })
    on('[data-nd=quick-toggle]', 'click', () => {
      if (this.quick.busy) return
      this.quickOpen = !(this.quickOpen || !!this.quick.text)
      if (!this.quickOpen) this.quick = { busy: false, text: '' }
      this.quickFocus = this.quickOpen
      this.render({ parts: ['roster'] })
    })
    const find = el.querySelector('.nd-find-input')
    if (find) {
      find.addEventListener('input', () => this.applyFind(find.value))
      find.addEventListener('keydown', (e) => {
        // Enter on a single match opens its sheet
        if (e.key !== 'Enter') return
        const hits = [...el.querySelectorAll('.nd-card[data-uuid]:not([hidden])')]
        if (hits.length === 1) fromUuidSync(hits[0].dataset.uuid)?.sheet?.render(true)
      })
      if (this.findFocus) { find.focus(); this.findFocus = false }
    }
    on('[data-nd=select-all]', 'click', () => {
      const shown = [...el.querySelectorAll('.nd-card[data-uuid]')].map(n => n.dataset.uuid)
      const all = shown.every(u => this.selected.has(u))
      for (const u of shown) all ? this.selected.delete(u) : this.selected.add(u)
      this.render({ parts: ['roster'] })
    })
    on('[data-group]', 'click', (e) => this.groupAction(e.currentTarget.dataset.group))
    bindCards(el, {
      onSelect: (actor) => {
        this.selected.has(actor.uuid) ? this.selected.delete(actor.uuid) : this.selected.add(actor.uuid)
        this.render({ parts: ['roster'] })
      },
      onUnpin: (actor) => { this.selected.delete(actor.uuid); unpin(actor.uuid) }
    })
    // Drag a card out of the desk and let go anywhere outside it: the card opens in its own small window there.
    on('.nd-card[draggable]', 'dragstart', (e) => {
      if (e.target.closest('button, input, select')) return
      e.dataTransfer.setData('text/plain', JSON.stringify({ type: CARD_DRAG, uuid: e.currentTarget.dataset.uuid }))
      e.dataTransfer.effectAllowed = 'move'
      e.currentTarget.classList.add('dragging')
    })
    on('.nd-card[draggable]', 'dragend', (e) => {
      e.currentTarget.classList.remove('dragging')
      const r = this.element?.getBoundingClientRect()
      const { clientX: x, clientY: y } = e
      if (!r || (x === 0 && y === 0)) return
      const outside = x < r.left || x > r.right || y < r.top || y > r.bottom
      if (outside) popOutCard(e.currentTarget.dataset.uuid, { x, y })
    })

    /* ---- quick NPC ---- */
    const quick = el.querySelector('.nd-quick')
    if (quick) {
      quick.addEventListener('submit', (e) => { e.preventDefault(); this.runQuickNpc(quick.elements.quick.value) })
      quick.elements.quick.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !this.quick.busy) { e.stopPropagation(); this.quickOpen = false; this.quick = { busy: false, text: '' }; this.render({ parts: ['roster'] }) } })
      if (this.quickFocus) { quick.elements.quick.focus(); this.quickFocus = false }
    }

    // Drop an Actor (from the sidebar or a compendium) on the roster to pin it there for the night: an SPC the coterie is dealing with, a rival, a ghoul.
    const roster = el.querySelector('.nd-roster')
    if (roster) {
      roster.addEventListener('dragover', (e) => { e.preventDefault(); roster.classList.add('drop') })
      roster.addEventListener('dragleave', () => roster.classList.remove('drop'))
      roster.addEventListener('drop', async (e) => {
        e.preventDefault()
        roster.classList.remove('drop')
        let data
        try { data = JSON.parse(e.dataTransfer.getData('text/plain')) } catch { return }
        if (data?.type !== 'Actor' || !data.uuid) return
        let uuid = data.uuid
        if (uuid.startsWith('Compendium.')) {
          const doc = await fromUuid(uuid)
          if (!doc) return
          const made = await Actor.implementation.create(doc.toObject())
          uuid = made.uuid
        }
        pin(uuid)
      })
    }

    /* ---- side tabs ---- */
    on('[data-tab]', 'click', (e) => this.showTab(e.currentTarget.dataset.tab))

    /* ---- who's here ---- */
    const personOf = (node) => fromUuidSync(node.closest('[data-uuid]')?.dataset.uuid)
    on('[data-cast]', 'click', async (e) => {
      const act = e.currentTarget.dataset.cast
      if (act === 'pin-scene') {
        for (const n of el.querySelectorAll('.nd-people')[0]?.querySelectorAll('.nd-person:not(.on-desk)') ?? []) await pin(n.dataset.uuid)
        return
      }
      if (act === 'register') {
        const j = game.journal?.find(x => x.getFlag(FORGE_ID, 'isRegister'))
        return j?.sheet?.render(true)
      }
      const actor = personOf(e.currentTarget)
      if (!actor) return
      if (act === 'sheet') return actor.sheet?.render(true)
      if (act === 'show') return showImage(actor.img, actor.name)
      if (act === 'pin') return pin(actor.uuid)
    })
    on('.nd-person', 'dragstart', (e) => e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'Actor', uuid: e.currentTarget.dataset.uuid })))
    on('.nd-place', 'change', (e) => { this.place = e.currentTarget.value; this.render({ parts: ['side'] }) })
    on('.nd-orgs li[data-page]', 'click', async (e) => {
      const page = await fromUuid(e.currentTarget.dataset.page)
      page?.parent?.sheet?.render(true, { pageId: page.id })
    })

    /* ---- the city (Chronicle Wire) ---- */
    on('[data-city-filter]', 'click', (e) => { this.cityFilter = e.currentTarget.dataset.cityFilter; this.render({ parts: ['side'] }) })
    on('.nd-city li [data-city=map]', 'click', (e) => {
      const d = e.currentTarget.closest('li').dataset
      openMap({ lat: Number(d.lat), lng: Number(d.lng), label: d.place || '' })
    })
    on('.nd-city [data-city-act]', 'click', async (e) => {
      const b = e.currentTarget
      b.disabled = true
      const ok = await links()?.run?.(b.dataset.event, b.dataset.cityAct)
      if (!ok) { b.disabled = false; ui.notifications.warn(L('city.ActionFailed')) }
      this.render({ parts: ['side'] })
    })
    on('.nd-city li [data-city=sheet]', 'click', (e) => fromUuidSync(e.currentTarget.closest('li').dataset.uuid)?.sheet?.render(true))
    on('[data-nd=clear-city]', 'click', async () => {
      const ok = await DialogV2.confirm({ window: { title: L('city.ClearTitle') }, content: `<p>${L('city.ClearBody')}</p>`, rejectClose: false })
      if (ok) await wire()?.clear()
      this.render({ parts: ['side'] })
    })

    /* ---- 0.6.2: Dead Drop's jobs at the top of Tonight (the jobs module draws and runs them) ---- */
    el.querySelectorAll('.nd-jobs-slot').forEach(slot => {
      const jobs = game.modules.get('vtm-chronicle-phone-jobs')
      if (jobs?.active && typeof jobs.api?.mountDesk === 'function') jobs.api.mountDesk(slot)
      else slot.remove()
    })

    /* ---- 0.6: Tonight (the Co-Storyteller's night) ---- */
    on('[data-tonight=help]', 'click', (e) => tonightApi()?.help(e.currentTarget.dataset.kind))
    on('[data-tonight=spc]', 'change', (e) => { const v = e.currentTarget.value; if (v) tonightApi()?.help('spc', { spc: v }); e.currentTarget.value = '' })
    on('[data-tonight=alert-help]', 'click', (e) => tonightApi()?.help('alert', { alertId: e.currentTarget.closest('[data-alert]').dataset.alert }))
    on('[data-tonight=dismiss]', 'click', (e) => tonightApi()?.dismiss(e.currentTarget.closest('[data-alert]').dataset.alert))
    on('[data-tonight=spot]', 'click', (e) => tonightApi()?.spotlight(e.currentTarget.dataset.actor))
    on('[data-tonight=open]', 'click', () => tonightApi()?.openWindow())
    on('[data-setlist]', 'click', (e) => {
      const api = setListApi()
      const what = e.currentTarget.dataset.setlist
      if (!api) return
      if (what === 'next') return api.next()
      if (what === 'prev') return api.prev()
      if (what === 'open') return api.open()
      if (what === 'go') return api.go(Number(e.currentTarget.dataset.i))
    })

    /* ---- 0.6: the Storyteller's inbox ---- */
    on('[data-inbox]', 'click', async (e) => {
      const row = this._inboxRows?.[Number(e.currentTarget.dataset.inbox)]
      const ok = await openInboxItem(row)
      if (!ok) ui.notifications.warn(L('inbox.CantOpen'))
    })

    /* ---- 0.6: timed drops ---- */
    on('[data-drop=new]', 'click', async () => { if (await dropDialog()) this.render({ parts: ['side'] }) })
    on('[data-drop=now]', 'click', (e) => checkDrops({ force: e.currentTarget.closest('[data-drop-id]').dataset.dropId }))
    on('[data-drop=remove]', 'click', (e) => removeDrop(e.currentTarget.closest('[data-drop-id]').dataset.dropId))
    on('[data-drop=clear]', 'click', () => clearSent())

    on('[data-nd=add-clock]', 'click', () => this.clockDialog())
    on('.nd-slice', 'click', (e) => {
      const id = e.currentTarget.closest('[data-clock]').dataset.clock
      const n = Number(e.currentTarget.dataset.n)
      const c = getDesk().clocks.find(x => x.id === id)
      if (c) setClock(id, { filled: c.filled === n ? n - 1 : n })
    })
    on('[data-clock-act]', 'click', (e) => {
      const id = e.currentTarget.closest('[data-clock]').dataset.clock
      const act = e.currentTarget.dataset.clockAct
      const c = getDesk().clocks.find(x => x.id === id)
      if (!c) return
      if (act === 'plus') setClock(id, { filled: c.filled + 1 })
      if (act === 'minus') setClock(id, { filled: c.filled - 1 })
      if (act === 'remove') removeClock(id)
      if (act === 'share') postClock(id)
    })
    on('.nd-clock-name', 'change', (e) => setClock(e.currentTarget.closest('[data-clock]').dataset.clock, { name: e.currentTarget.value.trim() || 'Clock' }))

    on('.nd-notes', 'change', (e) => updateDesk({ notes: e.currentTarget.value }))

    const input = el.querySelector('.nd-search')
    if (input) {
      let timer = null
      input.addEventListener('input', () => {
        clearTimeout(timer)
        timer = setTimeout(() => this.runSearch(input.value), 220)
      })
      if (this.tab === 'library' && partId === 'side' && this.query) {
        input.focus()
        input.setSelectionRange(input.value.length, input.value.length)
      }
    }
    on('[data-scope]', 'click', (e) => { this.scope = e.currentTarget.dataset.scope; this.runSearch(this.query) })
    on('.nd-hit', 'click', async (e) => { const doc = await fromUuid(e.currentTarget.dataset.uuid); doc?.sheet?.render(true) })
    on('.nd-hit', 'dragstart', (e) => {
      const n = e.currentTarget
      e.dataTransfer.setData('text/plain', JSON.stringify({ type: n.dataset.doc, uuid: n.dataset.uuid }))
    })
    on('[data-nd=clear-log]', 'click', async () => {
      const ok = await DialogV2.confirm({ window: { title: L('log.ClearTitle') }, content: `<p>${L('log.ClearBody')}</p>`, rejectClose: false })
      if (ok) b?.clearLog()
    })
  }

  /** One action for every ticked card. Beast actions only reach the Kindred among them. */
  async groupAction (act) {
    const actors = [...this.selected].map(u => fromUuidSync(u)).filter(a => a?.documentName === 'Actor')
    if (act === 'clear') { this.selected.clear(); return this.render({ parts: ['roster'] }) }
    if (!actors.length) return
    const b = beast()
    const kindred = actors.filter(a => a.type === 'vampire' || (a.type === 'spc' && a.system?.spcType === 'vampire'))
    if (act === 'rouse' && b) { for (const a of kindred) await b.rouse(a); return }
    if (act === 'frenzy' && b) return b.openFrenzyCaller(kindred)
    if (act === 'remorse' && b) return b.callRemorse(kindred)
    if (act === 'pin') {
      const pinned = new Set(getDesk().pinned)
      for (const a of actors) if (pinned.has(a.uuid)) { this.selected.delete(a.uuid); await unpin(a.uuid) }
      return
    }
    if (act === 'damage') {
      const res = await DialogV2.prompt({
        window: { title: L('group.DamageTitle', { count: actors.length }), icon: 'fa-solid fa-heart-crack' },
        classes: ['vtm-beast-dialog'],
        content: `<div class="vtm-beast-form">
          <label>${L('group.Amount')} <input type="number" name="n" value="1" min="1" max="10" autofocus></label>
          <label>${L('group.Kind')} <select name="kind"><option value="sup">${L('roster.Superficial')}</option><option value="agg">${L('roster.Aggravated')}</option></select></label>
          <label>${L('group.Track')} <select name="track"><option value="health">Health</option><option value="willpower">Willpower</option></select></label>
          <label class="check"><input type="checkbox" name="halve" checked> ${L('group.Halve')}</label></div>`,
        ok: {
          label: L('group.Apply'),
          callback: (e, btn) => { const f = btn.form.elements; return { n: Math.max(1, Number(f.n.value) || 1), kind: f.kind.value, track: f.track.value, halve: f.halve.checked } }
        },
        rejectClose: false
      })
      if (!res) return
      for (const a of actors) {
        // V5: Superficial damage to Kindred halves (rounded up), unless the GM says otherwise; mortals take it whole
        const vamp = kindred.includes(a)
        const n = res.halve && res.kind === 'sup' && res.track === 'health' && vamp ? Math.ceil(res.n / 2) : res.n
        await changeTrack(a, res.track, res.kind, n)
      }
    }
  }

  async runSearch (q) {
    this.query = q ?? ''
    this.results = await search(this.query, { scope: this.scope })
    this.render({ parts: ['side'] })
  }

  /** Dawn: offer to save tonight's recap to the Chronicle History (the AI writes it when the Forge is set up). */
  async recapDialog () {
    const desk = getDesk()
    const facts = buildRecapFacts()
    const canAi = forgeCanWrite()
    const where = forgeCanSave() ? L('recap.ToForge') : L('recap.ToJournal')
    const res = await DialogV2.prompt({
      window: { title: L('recap.Title', { night: desk.night }), icon: 'fa-solid fa-book-open' },
      classes: ['vtm-beast-dialog', 'nd-recap-dialog'],
      position: { width: 560 },
      content: `<div class="vtm-beast-form nd-recap">
        <p class="nd-hint">${foundry.utils.escapeHTML(where)}</p>
        <label>${L('recap.TitleField')} <input type="text" name="title" value="${foundry.utils.escapeHTML(L('recap.DefaultTitle', { night: desk.night }))}"></label>
        <textarea name="facts" rows="12">${foundry.utils.escapeHTML(facts)}</textarea>
        ${canAi ? `<label class="check"><input type="checkbox" name="ai" checked> ${L('recap.UseAi')}</label>` : `<p class="nd-hint">${L('recap.NoAi')}</p>`}
      </div>`,
      ok: { label: L('recap.Save'), icon: 'fa-solid fa-floppy-disk', callback: (e, btn) => ({ title: btn.form.elements.title.value.trim(), facts: btn.form.elements.facts.value, ai: !!btn.form.elements.ai?.checked }) },
      rejectClose: false
    })
    if (!res) return
    let text = res.facts.trim()
    if (res.ai) {
      ui.notifications.info(L('recap.Writing'))
      try {
        const prose = await writeRecap(text)
        if (prose) text = `${prose}\n\n---\n${text}`
      } catch (err) {
        console.warn(`${MODULE_ID} | AI recap failed; saving the facts as they are`, err)
        ui.notifications.warn(L('recap.AiFailed', { error: err.message }))
      }
    }
    const went = await saveRecap(res.title || L('recap.DefaultTitle', { night: desk.night }), text)
    ui.notifications.info(L(went === 'forge' ? 'recap.SavedForge' : 'recap.SavedJournal'))
  }

  async clockDialog () {
    const cots = coterieChoices()
    const res = await DialogV2.prompt({
      window: { title: L('clocks.New'), icon: 'fa-solid fa-clock' },
      classes: ['vtm-beast-dialog'],
      content: `<div class="vtm-beast-form"><label>${L('clocks.Name')} <input type="text" name="name" placeholder="The Sheriff's patience" autofocus></label>
        <label>${L('clocks.Size')} <select name="size"><option>4</option><option selected>6</option><option>8</option><option>10</option><option>12</option></select></label>
        ${cots.length ? `<label>${L('clocks.Heat')} <select name="heat"><option value="">${L('clocks.NoHeat')}</option>${cots.map(c => `<option value="${c.id}">${foundry.utils.escapeHTML?.(c.name) ?? c.name}</option>`).join('')}</select></label>` : ''}</div>`,
      ok: { label: L('clocks.Add'), callback: (e, btn) => ({ name: btn.form.elements.name.value.trim(), size: Number(btn.form.elements.size.value), heat: btn.form.elements.heat?.value ?? '' }) },
      rejectClose: false
    })
    if (res) addClock(res)
  }

  /** The Quick NPC box: one line to the Forge, which writes and builds a statted SPC; it lands on the desk, pinned. */
  async runQuickNpc (text) {
    text = String(text ?? '').trim()
    if (!text || this.quick.busy) return
    const why = quickNpcBlocker()
    if (why) return ui.notifications.warn(L(`quick.${why}`))
    this.quick = { busy: true, text }
    this.render({ parts: ['roster'] })
    try {
      const made = await quickNpc(text)
      if (made.length) {
        ui.notifications.info(L('quick.Made', { name: made.map(a => a.name).join(', ') }))
        game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('success')
      }
      this.quick = { busy: false, text: '' }
    } catch (err) {
      console.error(`${MODULE_ID} | Quick NPC`, err)
      ui.notifications.error(L('quick.Failed', { error: err?.message ?? String(err) }))
      this.quick = { busy: false, text }
    }
    this.quickFocus = true
    this.render({ parts: ['roster'] })
  }

  /** Dusk: a new night. Bumps the counter, offers to clear last night's log, and posts a short card. */
  async beginNight () {
    const desk = getDesk()
    const night = desk.night + 1
    const b = beast()
    const clear = (b?.getLog?.() ?? []).length
      ? await DialogV2.confirm({ window: { title: L('night.DuskTitle', { night }) }, content: `<p>${L('night.DuskClear')}</p>`, rejectClose: false })
      : false
    if (clear) await b.clearLog()
    await updateDesk({ night, duskAt: Date.now() })
    wire()?.emit('night.dusk', { title: L('night.Begins', { night }), source: MODULE_ID, severity: 'info', data: { night } })
    if (b) await b.postCard({ kind: 'night', title: L('night.Begins', { night }), quote: 'The sun is down. The city is yours again, for a while.', gmOnly: false })
  }

  /** Dawn: everyone with Stains rolls Remorse, and the GM gets a summary of the night's Beast events. */
  async closeNight () {
    const b = beast()
    const desk = getDesk()
    await this.recapDialog()
    wire()?.emit('night.dawn', { title: L('night.Ends', { night: desk.night }), source: MODULE_ID, severity: 'info', data: { night: desk.night } })
    if (!b) return
    const counts = summarizeLog()
    const label = { messy: 'Messy Criticals', bestial: 'Bestial Failures', frenzy: 'Frenzies', stain: 'Stain cards', compulsion: 'Compulsions', remorse: 'Remorse rolls', degeneration: 'Degenerations' }
    const lines = Object.entries(label).filter(([k]) => counts[k]).map(([k, v]) => `<strong>${v}</strong> ${counts[k]}`)
    await b.postCard({
      kind: 'night',
      title: L('night.Ends', { night: desk.night }),
      quote: 'Dawn is close. Everyone find a dark place.',
      lines: lines.length ? lines : [L('night.Quiet')],
      gmOnly: true
    })
    await b.callRemorse()
  }
}
