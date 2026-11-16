// Night Desk: the GM's window. Three parts, re-rendered separately so a Hunger change on one character redraws the roster without touching the notes the GM is typing:
// `night` (the top bar), `roster` (one card per character), and `side` (tabs: Clocks, Notes, Library, Log).

import {
  MODULE_ID, beast, getDesk, updateDesk, addClock, setClock, removeClock, clockSlices, readRoster, pin, unpin, readNight, readLog, summarizeLog, search, hasLibrary
} from './desk-data.js'

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api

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

  tab = 'clocks'
  query = ''
  scope = 'library'
  results = []

  async _prepareContext () {
    const desk = getDesk()
    const b = beast()
    return {
      hasBeast: !!b,
      night: readNight(),
      roster: readRoster(),
      tab: this.tab,
      tabs: ['clocks', 'notes', 'library', 'log'].map(id => ({ id, label: L(`tabs.${id}`), active: this.tab === id })),
      isClocks: this.tab === 'clocks',
      isNotes: this.tab === 'notes',
      isLibrary: this.tab === 'library',
      isLog: this.tab === 'log',
      clocks: desk.clocks.map(c => ({ ...c, slices: clockSlices(c.size, c.filled), done: c.filled >= c.size })),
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
    const actorOf = (node) => fromUuidSync(node.closest('[data-uuid]')?.dataset.uuid)
    const b = beast()

    /* ---- night bar ---- */
    on('[data-nd=dusk]', 'click', () => this.beginNight())
    on('[data-nd=dawn]', 'click', () => this.closeNight())
    on('[data-nd=frenzy-all]', 'click', () => b?.openFrenzyCaller())
    on('[data-nd=remorse-all]', 'click', () => b?.callRemorse())
    on('[data-nd=jump]', 'click', (e) => game.modules.get('vtm-chronicle-phone-calendar')?.api?.advanceToHour(Number(e.currentTarget.dataset.hour)))

    /* ---- roster ---- */
    on('.nd-pip', 'click', (e) => {
      const actor = actorOf(e.currentTarget)
      if (!actor) return
      const n = Number(e.currentTarget.dataset.n)
      const cur = actor.system?.hunger?.value ?? 0
      actor.update({ 'system.hunger.value': cur === n ? n - 1 : n })
    })
    on('[data-act]', 'click', (e) => {
      const actor = actorOf(e.currentTarget)
      if (!actor) return
      const act = e.currentTarget.dataset.act
      if (act === 'sheet') return actor.sheet.render(true)
      if (act === 'unpin') return unpin(actor.uuid)
      if (!b) return
      if (act === 'rouse') return b.rouse(actor)
      if (act === 'slake') return this.slakeDialog(actor)
      if (act === 'frenzy') return b.openFrenzyCaller([actor])
      if (act === 'end-frenzy') return b.endFrenzy(actor)
      if (act === 'stain') return b.openStainDialog(actor)
      if (act === 'unstain') return b.removeStains(actor, 1)
      if (act === 'remorse') return b.rollRemorse(actor)
      if (act === 'compulsion') return b.rollCompulsion(actor, { cause: 'Called by the Storyteller' })
      if (act === 'clear-compulsion') return b.resolveCompulsion(actor)
    })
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
    on('[data-tab]', 'click', (e) => { this.tab = e.currentTarget.dataset.tab; this.render({ parts: ['side'] }) })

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

  async runSearch (q) {
    this.query = q ?? ''
    this.results = await search(this.query, { scope: this.scope })
    this.render({ parts: ['side'] })
  }

  async clockDialog () {
    const res = await DialogV2.prompt({
      window: { title: L('clocks.New'), icon: 'fa-solid fa-clock' },
      classes: ['vtm-beast-dialog'],
      content: `<div class="vtm-beast-form"><label>${L('clocks.Name')} <input type="text" name="name" placeholder="The Sheriff's patience" autofocus></label>
        <label>${L('clocks.Size')} <select name="size"><option>4</option><option selected>6</option><option>8</option><option>10</option><option>12</option></select></label></div>`,
      ok: { label: L('clocks.Add'), callback: (e, btn) => ({ name: btn.form.elements.name.value.trim(), size: Number(btn.form.elements.size.value) }) },
      rejectClose: false
    })
    if (res) addClock(res)
  }

  async slakeDialog (actor) {
    const n = await DialogV2.prompt({
      window: { title: L('slake.Title', { name: actor.name }), icon: 'fa-solid fa-droplet' },
      classes: ['vtm-beast-dialog'],
      content: `<div class="vtm-beast-form"><label>${L('slake.Amount')} <input type="number" name="n" value="1" min="1" max="5"></label>
        <label>${L('slake.Source')} <input type="text" name="src" placeholder="A tourist behind the club"></label></div>`,
      ok: { label: L('slake.Ok'), callback: (e, btn) => ({ n: Number(btn.form.elements.n.value) || 1, src: btn.form.elements.src.value.trim() }) },
      rejectClose: false
    })
    if (n) beast()?.slake(actor, n.n, { source: n.src })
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
    await updateDesk({ night })
    if (b) await b.postCard({ kind: 'night', title: L('night.Begins', { night }), quote: 'The sun is down. The city is yours again, for a while.', gmOnly: false })
  }

  /** Dawn: everyone with Stains rolls Remorse, and the GM gets a summary of the night's Beast events. */
  async closeNight () {
    const b = beast()
    if (!b) return
    const desk = getDesk()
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
