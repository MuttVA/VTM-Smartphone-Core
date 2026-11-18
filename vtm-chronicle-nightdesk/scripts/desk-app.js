// Night Desk: the GM's window. Three parts, re-rendered separately so a Hunger change on one character redraws the roster without touching the notes the GM is typing:
// `night` (the top bar), `roster` (one card per character), and `side` (tabs: Clocks, Notes, Library, Log).

import {
  MODULE_ID, FORGE_ID, beast, getDesk, updateDesk, addClock, setClock, removeClock, postClock, coterieChoices, clockSlices, readRoster, pin, unpin, readNight, readLog, summarizeLog,
  search, hasLibrary, getView, setView, changeTrack, openRoll, showImage, changeWeather, stepTime, readCast,
  wire, readCity, CITY_FILTER_IDS, openMap, changeMasquerade, buildRecapFacts, forgeCanWrite, forgeCanSave, writeRecap, saveRecap, quickNpc, quickNpcBlocker
} from './desk-data.js'
import { bindCards, popOutCard, CARD_DRAG } from './card-window.js'

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api

const FILTER_IDS = ['all', 'pcs', 'npcs', 'kindred', 'trouble']
const SORT_IDS = ['kindred', 'name', 'hunger', 'hurt']
const TAB_IDS = ['city', 'clocks', 'notes', 'cast', 'library', 'log']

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
  }

  _onRender (context, options) {
    super._onRender?.(context, options)
    this.element.classList.toggle('nd-no-side', !getView().side)
  }

  async _prepareContext () {
    const desk = getDesk()
    const b = beast()
    const view = getView()
    // a ticked card that left the desk (unpinned, deleted) stops counting
    const everyone = readRoster().cards
    const live = new Set(everyone.map(c => c.uuid))
    for (const u of this.selected) if (!live.has(u)) this.selected.delete(u)
    const picked = everyone.filter(c => this.selected.has(c.uuid))
    const { cards, counts, total } = readRoster({ filter: view.filter, sort: view.sort, selected: this.selected })
    const tab = this.tab
    const cots = new Map(coterieChoices().map(c => [c.id, c.name]))
    return {
      hasBeast: !!b,
      view,
      night: readNight(),
      roster: cards,
      rosterTotal: total,
      filters: FILTER_IDS.map(id => ({ id, label: L(`filter.${id}`), hint: L(`filter.${id}Hint`), count: counts[id] ?? 0, active: view.filter === id })),
      sorts: SORT_IDS.map(id => ({ id, label: L(`sort.${id}`), active: view.sort === id })),
      selection: { count: picked.length, kindred: picked.some(c => c.kindred) },
      quick: this.quick,
      tab,
      tabs: TAB_IDS.map(id => ({ id, label: L(`tabs.${id}`), active: tab === id })),
      isClocks: tab === 'clocks',
      isNotes: tab === 'notes',
      isCast: tab === 'cast',
      isLibrary: tab === 'library',
      isLog: tab === 'log',
      isCity: tab === 'city',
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
    on('[data-nd=frenzy-all]', 'click', () => b?.openFrenzyCaller())
    on('[data-nd=remorse-all]', 'click', () => b?.callRemorse())
    on('[data-nd=jump]', 'click', (e) => game.modules.get('vtm-chronicle-phone-calendar')?.api?.advanceToHour(Number(e.currentTarget.dataset.hour)))
    on('[data-nd=step]', 'click', (e) => stepTime(e.currentTarget.dataset.step))
    on('[data-nd=temp]', 'click', (e) => changeWeather({ tempBy: Number(e.currentTarget.dataset.by) }))
    on('.nd-wx', 'change', (e) => changeWeather({ condition: e.currentTarget.value }))
    on('[data-nd=masq]', 'click', (e) => changeMasquerade(Number(e.currentTarget.dataset.by)))
    on('[data-nd=toggle-side]', 'click', async () => { await setView({ side: !getView().side }); this.element.classList.toggle('nd-no-side', !getView().side) })

    /* ---- roster: toolbar, selection, cards ---- */
    on('[data-filter]', 'click', async (e) => { await setView({ filter: e.currentTarget.dataset.filter }); this.render({ parts: ['roster'] }) })
    on('.nd-sort', 'change', async (e) => { await setView({ sort: e.currentTarget.value }); this.render({ parts: ['roster'] }) })
    on('[data-nd=compact]', 'click', async () => { await setView({ compact: !getView().compact }); this.render({ parts: ['roster'] }) })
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
    on('[data-tab]', 'click', async (e) => { await setView({ tab: e.currentTarget.dataset.tab }); this.render({ parts: ['side'] }) })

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
    on('.nd-city li [data-city=sheet]', 'click', (e) => fromUuidSync(e.currentTarget.closest('li').dataset.uuid)?.sheet?.render(true))
    on('[data-nd=clear-city]', 'click', async () => {
      const ok = await DialogV2.confirm({ window: { title: L('city.ClearTitle') }, content: `<p>${L('city.ClearBody')}</p>`, rejectClose: false })
      if (ok) await wire()?.clear()
      this.render({ parts: ['side'] })
    })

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
