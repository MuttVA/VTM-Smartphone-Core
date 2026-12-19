/**
 * VtM Chronicle Suite — Forge: the Revise window (0.51.0)
 *
 * Opened from the Revise button in any character sheet's title bar (GM only).
 * Two modes: NEW CONCEPT rebuilds the whole character around a note; FINE-TUNE
 * changes only what the note names. The AI writes a new version of the sheet
 * and its Forge Profile; the window shows every section that changed side by
 * side, the Storyteller ticks what to take, and Save writes it onto the same
 * actor and its Forge Lore journal, after keeping a copy for Undo.
 */

import { MODULE_ID, chat, extractJson, getConnection, isConfigured } from './ai.js'
import { requestContext } from './context.js'
import { liveVocab } from './vocab.js'
import { withLibrary } from './library-menu.js'
import { sheetSystemPrompt, buildSheetRequest, profileSystemPrompt, buildProfileRequest, buildSheetPatch, buildProfilePatch, sheetForProse } from './prompts-profile.js'
import { spcSystemPrompt, buildSpcRequest } from './prompts.js'
import { buildPatchRevision } from './polish.js'
import { CHAR_TYPES, POWER_TIERS, normalizeSheet, checkSheet } from './spec-sheet.js'
import { SPC_TYPES, normalizeSpc } from './spec-spc.js'
import { DETAIL, profileTier, normalizeProfile } from './spec-profile.js'
import { mergePatch, mergeProfilePatch, patchIsEmpty } from './patch.js'
import { getMotifs } from './style-ui.js'
import { DEFAULT_FOCUS, spcMotifHits, changedProfileMotifHits, styleCheck, motifRewriteInstruction } from './style.js'
import { rulesSummary, rulesUsedHtml, keepRules } from './rules-ui.js'
import {
  SHEET_SECTIONS, SPC_SECTIONS, PROFILE_SECTIONS, diffSections, enforceLocks, enforceProfileLocks, combine, combineProfile,
  lockedSectionsText, keepLinesText, parseKeepLines, missingKeepLines, legality, xpCost, sheetChangeLines,
  newConceptSheetRequest, fineTuneRequest, profileRevisionExtras
} from './revise.js'
import { readCharacter, saveRevision, listRevisions, undoRevision } from './revise-world.js'
import { worldFactsFor, worldFixInstruction } from './places-facts.js'
import { chronicleCity } from './chronicle.js'
import { arrivalInstruction, includeInstruction } from './arrival.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const { ApplicationV2 } = foundry.applications.api
const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const open = new Map()

/** Open (or bring forward) the Revise window for one actor. */
export function openRevise (actor) {
  if (!game.user.isGM) return ui.notifications.warn('Only the Storyteller can revise characters.')
  let app = open.get(actor.id)
  if (!app) {
    app = new ReviseApp(actor)
    open.set(actor.id, app)
  }
  app.render(true)
  return app
}

/** The Revise button in a sheet's title bar (GM only), next to the other suite buttons. */
export function addReviseButton (app, element) {
  if (!game.user.isGM) return
  const actor = app?.document ?? app?.actor
  if (actor?.flags?.['vtm-chronicle-core']?.keptOut) return // Core 0.9.0: kept out of the Chronicle
  if (!actor || actor.documentName !== 'Actor' || !['vampire', 'ghoul', 'mortal', 'hunter', 'werewolf', 'spc'].includes(actor.type)) return
  const root = element instanceof HTMLElement ? element : element?.[0]
  const header = app.window?.header ?? root?.querySelector?.('.window-header') ?? root?.closest?.('.application')?.querySelector('.window-header')
  if (!header || header.querySelector('.vtm-forge-revise-btn')) return
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'header-control icon fa-solid fa-feather-pointed vtm-forge-revise-btn'
  btn.dataset.tooltip = 'Revise with the Forge'
  btn.setAttribute('aria-label', 'Revise with the Forge')
  btn.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    openRevise(actor)
  })
  const anchor = header.querySelector('[data-action="toggleControls"], [data-action="close"]')
  if (anchor) header.insertBefore(btn, anchor)
  else header.appendChild(btn)
}

const TYPE_LABEL = a => (a.type === 'spc' ? `SPC (${SPC_TYPES[a.system?.spcType] ?? 'Mortal'})` : CHAR_TYPES[a.type] ?? a.type)

class ReviseApp extends ApplicationV2 {
  constructor (actor) {
    super({ id: `vtm-forge-revise-${actor.id}` })
    this.actor = actor
    this.st = { mode: 'fine', note: '', locks: new Set(['name']), keep: '', tier: '', powerTier: '', rewriteNotes: null, makeJournal: true, busy: '', error: '', result: null, take: new Set(), saved: null, showSame: false }
  }

  static DEFAULT_OPTIONS = {
    classes: ['vtmc-window', 'vtm-forge-revise'],
    tag: 'div',
    window: { title: 'Revise character', icon: 'fa-solid fa-feather-pointed', resizable: true },
    position: { width: 860, height: 760 }
  }

  get title () { return `Revise: ${this.actor.name}` }

  async _renderHTML () {
    return this.body()
  }

  _replaceHTML (result, content) {
    const scroll = content.querySelector('.vtm-forge-revise-body')?.scrollTop ?? 0
    content.innerHTML = result
    const body = content.querySelector('.vtm-forge-revise-body')
    if (body) body.scrollTop = scroll
    this.bind(content)
  }

  _onClose (options) {
    open.delete(this.actor.id)
    super._onClose?.(options)
  }

  /** What the window knows about the character (read fresh each time nothing is running). */
  info () {
    if (this.st.busy && this._info) return this._info
    try {
      this._vocabSync ??= liveVocab()
      this._info = readCharacter(this.actor, this._vocabSync)
      this._infoError = ''
    } catch (err) {
      this._info = null
      this._infoError = err.message
    }
    return this._info
  }

  // ---------------------------------------------------------------- drawing

  body () {
    const a = this.actor
    const st = this.st
    const info = this.info()
    if (!info) return `<div class="vtm-forge-root vtm-forge-revise-body"><p class="vtm-forge-error">${esc(this._infoError)}</p></div>`
    if (st.rewriteNotes === null) st.rewriteNotes = info.kind === 'spc' || (info.forgeMade && !info.isPlayer)
    if (!st.tier) st.tier = profileTier(info.tier || 'notable')
    if (!st.powerTier) st.powerTier = info.before.powerTier || 'average'
    const badges = [
      `<span class="vtm-forge-chip">${esc(TYPE_LABEL(a))}</span>`,
      info.isPlayer ? `<span class="vtm-forge-chip vtm-forge-chip-warn"><i class="fa-solid fa-user"></i> Player character${info.players.length ? `: ${esc(info.players.join(', '))}` : ''}</span>` : '',
      `<span class="vtm-forge-chip">${info.forgeMade ? 'Made in the Forge' : 'Made by hand (read from the sheet)'}</span>`,
      info.kind === 'sheet' ? `<span class="vtm-forge-chip">${info.journal ? `<i class="fa-solid fa-book"></i> Forge Lore: ${esc(info.journal.name)}` : 'No Forge Lore journal yet'}</span>` : ''
    ].join(' ')
    const head = `<section class="vtm-forge-card vtm-forge-revise-head">
      <img src="${esc(a.img)}" alt="">
      <div><h3>${esc(a.name)}</h3><div class="vtm-forge-row">${badges}</div>
      ${a.getFlag(MODULE_ID, 'rulesUsed')?.line ? `<p class="vtm-forge-quiet" title="Which instruction presets wrote this character last (Forge 0.56.0 and later)"><i class="fa-solid fa-scroll"></i> Last written with: ${esc(a.getFlag(MODULE_ID, 'rulesUsed').line)}</p>` : ''}
      ${info.kind === 'spc' && !a.getFlag(MODULE_ID, 'convertedTo') ? '<p class="vtm-forge-hint"><button type="button" data-act="convert"><i class="fa-solid fa-arrow-up-right-dots"></i> Make a full profile instead</button> A complete sheet and book profile on the Profile tab; the new actor takes over every link this SPC has.</p>' : ''}
      ${info.isPlayer ? '<p class="vtm-forge-warn">This is a player\'s sheet. Nothing is saved until you press Save and confirm, Health and Willpower damage, Hunger and XP are left as they are, and the old version is kept so you can undo it.</p>' : ''}</div>
    </section>`
    const status = st.busy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(st.busy)}</p>` : ''
    const error = st.error ? `<p class="vtm-forge-error">${esc(st.error)}</p>` : ''
    const main = st.saved ? this.savedView() : st.result ? this.reviewView(info) : this.setupView(info)
    return `<div class="vtm-forge-root vtm-forge-revise-body">${head}${status}${error}${main}${this.historyView()}</div>`
  }

  setupView (info) {
    const st = this.st
    const busy = st.busy ? 'disabled' : ''
    const sections = info.kind === 'spc' ? SPC_SECTIONS : [...SHEET_SECTIONS, ...PROFILE_SECTIONS]
    const lockChips = sections.map(s => `<label class="vtm-forge-check vtm-forge-lock"><input type="checkbox" data-lock="${s.id}" ${st.locks.has(s.id) ? 'checked' : ''} ${busy}> ${esc(s.label)}</label>`).join('')
    const placeholder = st.mode === 'concept'
      ? 'Who should they be now? e.g. Make her a Ventrue ancilla who runs the Bellagio\'s high-roller suites for the Prince, older and colder, with Dominate 3 and a debt to Vincent Morello.'
      : 'What should change? e.g. Give her Discipline powers that fit, swap Obfuscate for Fortitude, add a Flaw (Prey Exclusion: the poor), and make the bio darker about the 1950s.'
    return `<section class="vtm-forge-card">
      <h3>How to revise</h3>
      <div class="vtm-forge-row vtm-forge-revise-modes">
        <button type="button" data-mode="fine" class="${st.mode === 'fine' ? 'vtm-forge-primary' : ''}" ${busy}><i class="fa-solid fa-sliders"></i> Fine-tune</button>
        <button type="button" data-mode="concept" class="${st.mode === 'concept' ? 'vtm-forge-primary' : ''}" ${busy}><i class="fa-solid fa-masks-theater"></i> New concept</button>
      </div>
      <p class="vtm-forge-hint">${st.mode === 'concept' ? 'Rebuilds the whole character around your note: clan, stats, powers, Merits, Flaws, gear and the full profile. Anything locked below stays exactly as it is.' : 'Changes only what your note names (stats, powers, Merits, the bio, a relationship...). Everything else stays as it is.'}</p>
      <textarea name="note" rows="4" placeholder="${esc(placeholder)}" ${busy}>${esc(st.note)}</textarea>
      <div class="vtm-forge-row">
        ${info.kind === 'sheet' ? `<label class="vtm-forge-check">Profile length <select name="tier" ${busy}>${Object.entries(DETAIL).map(([k, l]) => `<option value="${k}" ${st.tier === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>` : ''}
        ${info.kind === 'sheet' && st.mode === 'concept' ? `<label class="vtm-forge-check">Power <select name="powerTier" ${busy}>${Object.entries(POWER_TIERS).map(([k, t]) => `<option value="${k}" ${st.powerTier === k ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></label>` : ''}
      </div>
      <div class="vtm-forge-row">
        ${info.kind === 'sheet' ? `<label class="vtm-forge-check" title="The Biography and Appearance boxes on the sheet are what players with Limited access see"><input type="checkbox" name="rewriteNotes" ${st.rewriteNotes ? 'checked' : ''} ${busy}> Also rewrite the sheet's Biography and Appearance boxes</label>` : ''}
        ${info.kind === 'sheet' && !info.journal ? `<label class="vtm-forge-check"><input type="checkbox" name="makeJournal" ${st.makeJournal ? 'checked' : ''} ${busy}> Write a Forge Lore journal for them</label>` : ''}
      </div>
    </section>
    <section class="vtm-forge-card">
      <h3>Keep exactly as is</h3>
      <p class="vtm-forge-hint">Locked parts are shown to the AI as fixed and are put back afterwards whatever it writes. The portrait is never changed by a revision.</p>
      <div class="vtm-forge-revise-locks">${lockChips}</div>
      ${info.kind === 'sheet' ? `<label class="vtm-forge-label">Lore lines to keep word for word (one per line)</label>
      <textarea name="keep" rows="3" placeholder="Lines you wrote yourself that must survive the rewrite." ${busy}>${esc(st.keep)}</textarea>
      ${info.journal ? '<p class="vtm-forge-hint">Pages you added to the Forge Lore journal yourself are never touched; only its Book Profile and Storyteller Utility pages are rewritten.</p>' : ''}` : ''}
    </section>
    <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="run" ${busy || !isConfigured() ? 'disabled' : ''}><i class="fa-solid fa-feather-pointed"></i> ${st.mode === 'concept' ? 'Rebuild the character' : 'Revise'}</button>${isConfigured() ? '' : '<span class="vtm-forge-error">Set up the AI connection in the Forge first.</span>'}</div>`
  }

  reviewView (info) {
    const st = this.st
    const r = st.result
    const busy = st.busy ? 'disabled' : ''
    const changed = r.rows.filter(x => x.changed)
    const same = r.rows.filter(x => !x.changed)
    const row = x => `<div class="vtm-forge-revise-row ${st.take.has(x.id) ? 'taken' : ''}">
      <label class="vtm-forge-check"><input type="checkbox" data-take="${x.id}" ${st.take.has(x.id) ? 'checked' : ''} ${busy}> <strong>${esc(x.label)}</strong>${x.group === 'profile' ? ' <span class="vtm-forge-quiet">(profile and journal)</span>' : ''}</label>
      <div class="vtm-forge-revise-cols"><div><span class="vtm-forge-label">Now</span><pre>${esc(x.before) || '<em>(nothing)</em>'}</pre></div><div><span class="vtm-forge-label">Revised</span><pre>${esc(x.after) || '<em>(nothing)</em>'}</pre></div></div>
    </div>`
    const warn = this.reviewWarnings(info)
    return `<section class="vtm-forge-card">
      ${r.rules ? rulesUsedHtml(r.rules) : ''}
      <h3>${changed.length} part${changed.length === 1 ? '' : 's'} changed</h3>
      <p class="vtm-forge-hint">Ticked parts are saved; unticked ones stay as they are now. ${r.mode === 'concept' ? 'New concept' : 'Fine-tune'}: <em>${esc(r.note)}</em></p>
      <div class="vtm-forge-row"><button type="button" data-act="all" ${busy}>Tick all</button><button type="button" data-act="none" ${busy}>Untick all</button></div>
      ${changed.map(row).join('') || '<p class="vtm-forge-hint">The AI changed nothing. Try saying it another way.</p>'}
      ${same.length ? `<details ${st.showSame ? 'open' : ''}><summary class="vtm-forge-quiet">${same.length} part${same.length === 1 ? '' : 's'} unchanged</summary><p class="vtm-forge-hint">${same.map(x => esc(x.label)).join(', ')}</p></details>` : ''}
    </section>
    ${warn}
    <div class="vtm-forge-row">
      <button type="button" class="vtm-forge-primary" data-act="save" ${busy || !st.take.size ? 'disabled' : ''}><i class="fa-solid fa-floppy-disk"></i> Save ${st.take.size} part${st.take.size === 1 ? '' : 's'} to ${esc(this.actor.name)}</button>
      <button type="button" data-act="again" ${busy}><i class="fa-solid fa-rotate"></i> Try again</button>
      <button type="button" data-act="back" ${busy}><i class="fa-solid fa-pen"></i> Change the note</button>
      <button type="button" data-act="discard" ${busy}>Discard</button>
    </div>`
  }

  /** Rules and XP notes on what Save would write. */
  reviewWarnings (info) {
    const st = this.st
    const r = st.result
    const out = []
    if (info.kind === 'sheet') {
      const sheet = combine('sheet', info.before, r.after, st.take)
      out.push(...legality(sheet))
      out.push(...checkSheet(sheet, {}).filter(w => !/name|surname/i.test(w)))
      const missing = missingKeepLines(combineProfile(info.profile, r.profile, st.take), r.keepLines)
      if (missing.length) out.push(`${missing.length} lore line${missing.length === 1 ? '' : 's'} you asked to keep ${missing.length === 1 ? 'is' : 'are'} not in the profile word for word: ${missing.map(l => `"${l.slice(0, 60)}"`).join(', ')}.`)
      const xp = xpCost(info.before, sheet)
      if (info.isPlayer && (xp.cost || xp.lowered.length)) {
        const over = xp.cost > info.exp
        out.unshift(`XP: these changes would cost about ${xp.cost} XP under the V5 rules${info.exp ? `; ${esc(this.actor.name)} has ${info.exp} unspent` : ''}${over ? ' (more than they have)' : ''}.${xp.lowered.length ? ` Lowered (no refund): ${xp.lowered.join(', ')}.` : ''}`)
        if (xp.lines.length) out.push(`XP detail: ${xp.lines.slice(0, 12).join('; ')}${xp.lines.length > 12 ? '…' : ''}`)
      }
    }
    for (const w of r.warnings ?? []) out.push(w)
    const uniq = [...new Set(out)]
    return uniq.length ? `<section class="vtm-forge-card"><h3>Check before saving</h3><ul class="vtm-forge-revise-warn">${uniq.map(w => `<li>${esc(w)}</li>`).join('')}</ul><p class="vtm-forge-hint">Warnings only: you decide.</p></section>` : ''
  }

  savedView () {
    const s = this.st.saved
    return `<section class="vtm-forge-card">
      <h3>Saved</h3>
      <p>${esc(this.actor.name)} was updated (${s.parts} part${s.parts === 1 ? '' : 's'})${s.journal ? `, and the Forge Lore journal "${esc(s.journal.name)}" with it` : ''}. The old version is kept in the Forge Revisions folder.</p>
      <div class="vtm-forge-row">
        <button type="button" class="vtm-forge-primary" data-act="undo-last"><i class="fa-solid fa-rotate-left"></i> Undo this revision</button>
        ${s.journal ? '<button type="button" data-act="open-journal"><i class="fa-solid fa-book"></i> Open the journal</button>' : ''}
        <button type="button" data-act="more"><i class="fa-solid fa-feather-pointed"></i> Revise again</button>
      </div>
    </section>`
  }

  historyView () {
    const revs = listRevisions(this.actor.id)
    if (!revs.length) return ''
    const busy = this.st.busy ? 'disabled' : ''
    return `<details class="vtm-forge-card vtm-forge-revise-history"><summary><h3>Earlier versions (${revs.length})</h3></summary>
      <ul>${revs.map(j => {
        const f = j.flags[MODULE_ID] ?? {}
        const mode = f.mode === 'concept' ? 'before a new concept' : f.mode === 'undo' ? 'before an undo' : 'before a fine-tune'
        return `<li><span>${esc(new Date(f.at ?? 0).toLocaleString())}, ${mode}${f.note ? `: <em>${esc(String(f.note).slice(0, 90))}</em>` : ''}</span> <button type="button" data-undo="${j.id}" ${busy}><i class="fa-solid fa-rotate-left"></i> Restore</button></li>`
      }).join('')}</ul></details>`
  }

  // ---------------------------------------------------------------- binding

  bind (root) {
    const st = this.st
    const on = (sel, fn, ev = 'click') => root.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(e, n)))
    const keep = () => {
      const v = name => root.querySelector(`[name="${name}"]`)
      if (v('note')) st.note = v('note').value
      if (v('keep')) st.keep = v('keep').value
      if (v('tier')) st.tier = v('tier').value
      if (v('powerTier')) st.powerTier = v('powerTier').value
      if (v('rewriteNotes')) st.rewriteNotes = v('rewriteNotes').checked
      if (v('makeJournal')) st.makeJournal = v('makeJournal').checked
    }
    const redraw = () => { keep(); return this.render() }
    on('[data-mode]', (e, n) => { st.mode = n.dataset.mode; redraw() })
    on('[data-act="convert"]', () => { game.modules.get(MODULE_ID).api?.convert?.(this.actor); this.close() })
    on('[data-lock]', (e, n) => { n.checked ? st.locks.add(n.dataset.lock) : st.locks.delete(n.dataset.lock) }, 'change')
    on('[data-take]', (e, n) => { n.checked ? st.take.add(n.dataset.take) : st.take.delete(n.dataset.take); redraw() }, 'change')
    on('[data-act="all"]', () => { for (const r of st.result.rows) if (r.changed) st.take.add(r.id); redraw() })
    on('[data-act="none"]', () => { st.take.clear(); redraw() })
    on('[data-act="run"]', () => { keep(); this.run() })
    on('[data-act="again"]', () => this.run())
    on('[data-act="back"]', () => { st.result = null; redraw() })
    on('[data-act="discard"]', () => { st.result = null; st.note = ''; redraw() })
    on('[data-act="more"]', () => { st.saved = null; st.result = null; st.note = ''; redraw() })
    on('[data-act="save"]', () => this.save())
    on('[data-act="open-journal"]', () => st.saved?.journal?.sheet.render(true))
    on('[data-act="undo-last"]', () => this.undo(st.saved?.snapshot))
    on('[data-undo]', (e, n) => this.undo(game.journal.get(n.dataset.undo)))
    on('details.vtm-forge-revise-history', () => {}, 'toggle')
  }

  async step (label, fn) {
    this.st.busy = label
    this.st.error = ''
    await this.render()
    try {
      return await fn()
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      this.st.error = err.message
    } finally {
      this.st.busy = ''
      await this.render()
    }
  }

  /** A streamed AI reply with a live character count. */
  async ask (messages, { area = 'forge.profile.sheet', timeout = 240000 } = {}) {
    const base = this.st.busy
    const onProgress = text => {
      const line = this.element?.querySelector('.vtm-forge-status')
      if (line) line.lastChild.textContent = ` ${base}${text.length ? ` (${text.length.toLocaleString()} characters so far)` : ''}`
    }
    return chat(messages, { stream: true, timeout, onProgress, area })
  }

  // ------------------------------------------------------------------ work

  run () {
    const st = this.st
    if (!st.note.trim()) {
      st.error = st.mode === 'concept' ? 'Describe who they should be now.' : 'Say what should change.'
      return this.render()
    }
    return this.step('Reading the character…', async () => {
      const vocab = await withLibrary(liveVocab())
      this._vocabSync = vocab
      const info = this._info = readCharacter(this.actor, vocab)
      const locks = [...st.locks]
      // 0.56.0: everything sent from here on is this revision's, for the Rules used readout
      const since = Date.now()
      const locked = lockedSectionsText(info.kind, info.before, info.profile, locks)
      const base = (await requestContext({ about: [this.actor.name, st.note].join('\n') })).text
      // 0.51.1: the people this character (and the note) touch, with what their own sheets and journals say
      const people = worldFactsFor([st.note, JSON.stringify(info.before), info.profile ? JSON.stringify(info.profile) : '', info.notes].join('\n'), { selfName: this.actor.name, selfId: this.actor.id }).text
      const ctx = people ? `${base}\n\n${people}` : base
      const others = chronicleActors().filter(a => a.id !== this.actor.id).map(a => a.name)
      const warnings = []

      if (info.kind === 'spc') {
        const revised = await this.reviseSpc(info, vocab, ctx, locked, others)
        const { spc: after, check } = await this.cleanSpc(revised, info.before, vocab)
        const fixed = enforceLocks('spc', info.before, after, locks)
        const rows = diffSections('spc', info.before, fixed)
        st.result = { mode: st.mode, note: st.note.trim(), after: fixed, profile: null, rows, warnings: fixed.warnings ?? [], keepLines: [], rules: rulesSummary({ since, check }) }
        st.take = new Set(rows.filter(r => r.changed).map(r => r.id))
        return
      }

      // 1: the sheet
      this.st.busy = st.mode === 'concept' ? 'Step 1 of 2: rebuilding the sheet…' : 'Step 1 of 2: revising the sheet…'
      await this.render()
      const sheetJson = JSON.stringify(info.before)
      let after
      if (st.mode === 'concept') {
        const user = buildSheetRequest({
          request: newConceptSheetRequest({ note: st.note, sheetJson, charType: info.before.charType, notes: info.notes, locked }),
          charType: info.before.charType, ageClass: '', powerTier: st.powerTier, existingNames: others, context: ctx
        })
        const reply = await this.ask([{ role: 'system', content: sheetSystemPrompt(vocab, st.powerTier) }, { role: 'user', content: user }], { area: 'forge.profile.sheet' })
        after = normalizeSheet(extractJson(reply), vocab, { charType: info.before.charType, powerTier: st.powerTier })
      } else {
        const messages = [
          { role: 'system', content: sheetSystemPrompt(vocab, info.before.powerTier) },
          { role: 'user', content: `${ctx}\n\n${fineTuneRequest({ note: st.note, json: sheetJson, notes: info.notes, locked })}\n\nFirst, return the sheet exactly as it is now.` },
          { role: 'assistant', content: sheetJson },
          { role: 'user', content: buildSheetPatch([st.note.trim(), locked].filter(Boolean).join('\n\n')) }
        ]
        const patch = extractJson(await this.ask(messages, { area: 'forge.profile.sheet', timeout: 150000 }))
        after = patchIsEmpty(patch) ? info.before : normalizeSheet(mergePatch(info.before, patch), vocab, { charType: info.before.charType, powerTier: info.before.powerTier })
      }
      after = enforceLocks('sheet', info.before, after, locks)
      warnings.push(...(after.warnings ?? []))

      // 2: the profile
      this.st.busy = 'Step 2 of 2: writing the profile…'
      await this.render()
      const sheetRows = diffSections('sheet', info.before, after)
      const keepLines = parseKeepLines(st.keep)
      const extras = profileRevisionExtras({
        mode: st.mode,
        note: st.note,
        oldProfileText: info.profile && st.mode === 'concept' ? JSON.stringify(info.profile) : '',
        notes: info.notes,
        journalText: info.journalText,
        changes: sheetChangeLines(sheetRows),
        locked: lockedSectionsText('sheet', null, info.profile, locks.filter(l => l.startsWith('p.'))),
        keep: keepLinesText(keepLines)
      })
      const tier = st.tier
      let profile
      if (st.mode === 'fine' && info.profile) {
        const profileJson = JSON.stringify(info.profile)
        const messages = [
          { role: 'system', content: profileSystemPrompt(tier) },
          { role: 'user', content: `${ctx}\n\nHere is the locked character sheet and the existing profile to edit:\n${sheetForProse(info.before, vocab)}\n\nExisting profile:\n${profileJson}` },
          { role: 'assistant', content: profileJson },
          { role: 'user', content: buildProfilePatch(extras, sheetRows.some(r => r.changed) ? sheetForProse(after, vocab) : '') }
        ]
        const patch = extractJson(await this.ask(messages, { area: 'forge.profile.prose', timeout: 300000 }))
        profile = patchIsEmpty(patch) ? info.profile : normalizeProfile(mergeProfilePatch(info.profile, patch, { keepAll: false }))
      } else {
        const user = buildProfileRequest({ request: extras, detail: tier, sheetJson: sheetForProse(after, vocab), context: ctx, focus: DEFAULT_FOCUS, motifs: getMotifs('forge.profile.prose') })
        profile = normalizeProfile(extractJson(await this.ask([{ role: 'system', content: profileSystemPrompt(tier) }, { role: 'user', content: user }], { area: 'forge.profile.prose', timeout: 300000 })))
      }
      // 0.51.1: check what it now says about people already in the chronicle
      const check = worldFixInstruction(worldFactsFor(JSON.stringify(profile), { selfName: after.name, selfId: this.actor.id }))
      if (check) {
        this.st.busy = 'Checking what it says about people and places already in the chronicle…'
        await this.render()
        try {
          const pj = JSON.stringify(profile)
          const patch = extractJson(await this.ask([
            { role: 'system', content: profileSystemPrompt(tier) },
            { role: 'user', content: `Here is the locked character sheet and the profile to check:\n${sheetForProse(after, vocab)}\n\nProfile:\n${pj}` },
            { role: 'assistant', content: pj },
            { role: 'user', content: buildProfilePatch(check) }
          ], { area: 'forge.profile.prose', timeout: 240000 }))
          if (!patchIsEmpty(patch)) profile = normalizeProfile(mergeProfilePatch(profile, patch))
        } catch (err) {
          console.error(`${MODULE_ID} |`, err)
          warnings.push('Could not check what the profile says about other characters; read those parts yourself.')
        }
      }
      // 0.64.0: born outside the city but never brought to it; 0.65.0: and the must-include details
      const arrival = [arrivalInstruction(profile), includeInstruction(this.actor.getFlag?.(MODULE_ID, 'include'))].filter(Boolean).join('\n\n')
      if (arrival) {
        this.st.busy = 'Checking the move to the city and the must-include details…'
        await this.render()
        try {
          const pj = JSON.stringify(profile)
          const patch = extractJson(await this.ask([
            { role: 'system', content: profileSystemPrompt(tier) },
            { role: 'user', content: `Here is the locked character sheet and the profile to check:\n${sheetForProse(after, vocab)}\n\nProfile:\n${pj}` },
            { role: 'assistant', content: pj },
            { role: 'user', content: buildProfilePatch(arrival) }
          ], { area: 'forge.profile.prose', timeout: 240000 }))
          if (!patchIsEmpty(patch)) profile = normalizeProfile(mergeProfilePatch(profile, patch))
        } catch (err) {
          console.error(`${MODULE_ID} |`, err)
        }
      }
      const cleaned = await this.cleanProfile(profile, st.mode === 'fine' ? info.profile : null, after, tier, vocab)
      for (const h of cleaned.left) warnings.push(`${h.label} still uses a banned word or phrase (${h.hits.join(', ')}).`)
      profile = enforceProfileLocks(info.profile, cleaned.profile, locks)
      const rows = diffSections('sheet', info.before, after, { beforeProfile: info.profile, afterProfile: profile })
      st.result = { mode: st.mode, note: st.note.trim(), after, profile, rows, warnings, keepLines, tier, rules: rulesSummary({ since, check: cleaned.check }) }
      st.take = new Set(rows.filter(r => r.changed).map(r => r.id))
    })
  }

  async reviseSpc (info, vocab, ctx, locked, others) {
    const st = this.st
    const json = JSON.stringify(info.before)
    this.st.busy = st.mode === 'concept' ? 'Rebuilding the SPC…' : 'Revising the SPC…'
    await this.render()
    if (st.mode === 'concept') {
      const request = [`REVISION: NEW CONCEPT. Rebuild this EXISTING character around: ${st.note.trim()}`, `Keep what still fits from the character as they are now:\n${json}`, info.notes ? `What is written on their sheet now:\n${info.notes}` : '', locked, `Names already used by other actors (never reuse): ${others.slice(0, 150).join('; ')}`].filter(Boolean).join('\n\n')
      const reply = await this.ask([{ role: 'system', content: spcSystemPrompt(vocab) }, { role: 'user', content: buildSpcRequest({ request, spcType: info.before.spcType, tier: info.before.tier, context: ctx, focus: DEFAULT_FOCUS, motifs: getMotifs('forge.spc') }) }], { area: 'forge.spc' })
      return this.checkSpc(normalizeSpc(extractJson(reply), vocab, { spcType: info.before.spcType }), vocab)
    }
    const messages = [
      { role: 'system', content: spcSystemPrompt(vocab) },
      { role: 'user', content: `${ctx}\n\n${fineTuneRequest({ note: st.note, what: 'SPC', json, notes: info.notes, locked })}\n\nFirst, return the SPC exactly as it is now.` },
      { role: 'assistant', content: json },
      { role: 'user', content: buildPatchRevision([st.note.trim(), locked].filter(Boolean).join('\n\n'), 'the SPC above') }
    ]
    const patch = extractJson(await this.ask(messages, { area: 'forge.spc', timeout: 150000 }))
    return patchIsEmpty(patch) ? info.before : this.checkSpc(normalizeSpc(mergePatch(info.before, patch), vocab, { spcType: info.before.spcType }), vocab)
  }

  /**
   * 0.56.0: banned words and phrases (Keep out of the writing + the preset's and house rules' banned
   * list) in what this revision wrote are rewritten once; a fine-tune's untouched text is left alone.
   */
  async cleanSpc (spc, before, vocab) {
    const motifs = getMotifs('forge.spc')
    const except = this.st.mode === 'fine' ? before : null
    const hits = spcMotifHits(spc, motifs, { except })
    if (!hits.length) return { spc, check: styleCheck() }
    this.st.busy = 'Rewriting passages that use a banned word or phrase…'
    await this.render()
    let out = spc
    try {
      const json = JSON.stringify(spc)
      const patch = extractJson(await this.ask([
        { role: 'system', content: spcSystemPrompt(vocab) },
        { role: 'user', content: `Here is the SPC:\n${json}\n\nFirst, return it exactly as it is.` },
        { role: 'assistant', content: json },
        { role: 'user', content: buildPatchRevision(motifRewriteInstruction(hits, motifs), 'the SPC above') }
      ], { area: 'forge.spc', timeout: 150000 }))
      if (!patchIsEmpty(patch)) out = normalizeSpc(mergePatch(spc, patch), vocab, { spcType: spc.spcType })
    } catch (err) { console.error(`${MODULE_ID} |`, err) }
    const left = spcMotifHits(out, motifs, { except })
    if (left.length) out.warnings = [...(out.warnings ?? []), ...left.map(h => `${h.label} still uses a banned word or phrase (${h.hits.join(', ')}).`)]
    return { spc: out, check: styleCheck(hits, left) }
  }

  /** 0.56.0: the same for a profile (only the fields this revision changed, on a fine-tune). */
  async cleanProfile (profile, before, sheet, tier, vocab) {
    const motifs = getMotifs('forge.profile.prose')
    const hits = changedProfileMotifHits(profile, before, motifs)
    if (!hits.length) return { profile, check: styleCheck(), left: [] }
    this.st.busy = 'Rewriting passages that use a banned word or phrase…'
    await this.render()
    let out = profile
    try {
      const pj = JSON.stringify(profile)
      const patch = extractJson(await this.ask([
        { role: 'system', content: profileSystemPrompt(tier) },
        { role: 'user', content: `Here is the locked character sheet and the profile:\n${sheetForProse(sheet, vocab)}\n\nProfile:\n${pj}\n\nFirst, return the profile exactly as it is.` },
        { role: 'assistant', content: pj },
        { role: 'user', content: buildProfilePatch(motifRewriteInstruction(hits, motifs)) }
      ], { area: 'forge.profile.prose', timeout: 240000 }))
      if (!patchIsEmpty(patch)) out = normalizeProfile(mergeProfilePatch(profile, patch))
    } catch (err) { console.error(`${MODULE_ID} |`, err) }
    const left = changedProfileMotifHits(out, before, motifs)
    return { profile: out, check: styleCheck(hits, left), left }
  }

  /** 0.52.0: what a revised SPC says about people and places already in the chronicle is checked against them. */
  async checkSpc (spc, vocab) {
    const check = worldFixInstruction(worldFactsFor(JSON.stringify(spc), { selfName: spc.name, selfId: this.actor.id }))
    if (!check) return spc
    this.st.busy = 'Checking what it says about people and places already in the chronicle…'
    await this.render()
    try {
      const json = JSON.stringify(spc)
      const patch = extractJson(await this.ask([
        { role: 'system', content: spcSystemPrompt(vocab) },
        { role: 'user', content: `Here is the SPC to check:\n${json}\n\nFirst, return it exactly as it is.` },
        { role: 'assistant', content: json },
        { role: 'user', content: buildPatchRevision(check, 'the SPC above') }
      ], { area: 'forge.spc', timeout: 150000 }))
      return patchIsEmpty(patch) ? spc : normalizeSpc(mergePatch(spc, patch), vocab, { spcType: spc.spcType })
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      return spc
    }
  }

  async save () {
    const st = this.st
    const info = this._info ?? this.info()
    const r = st.result
    if (!r || !st.take.size) return
    if (info.isPlayer) {
      const ok = await foundry.applications.api.DialogV2.confirm({
        window: { title: `Overwrite ${this.actor.name}?` },
        content: `<p><strong>${esc(this.actor.name)}</strong> is a player's character${info.players.length ? ` (${esc(info.players.join(', '))})` : ''}. Saving rewrites the ${st.take.size} ticked part${st.take.size === 1 ? '' : 's'} of their sheet.</p><p>Damage, Hunger and XP are left alone, and the current version is kept in the Forge Revisions folder so you can undo it.</p>`,
        yes: { label: 'Overwrite their sheet', icon: 'fa-solid fa-floppy-disk' },
        no: { label: 'Cancel' }
      })
      if (!ok) return
    }
    await this.step('Saving the character…', async () => {
      const vocab = this._vocabSync ?? await withLibrary(liveVocab())
      const take = new Set(st.take)
      const opts = { take, vocab, note: r.note, mode: r.mode, rewriteNotes: !!st.rewriteNotes, makeJournal: !!st.makeJournal, model: getConnection().model }
      if (info.kind === 'spc') opts.spec = combine('spc', info.before, r.after, take)
      else {
        opts.sheet = combine('sheet', info.before, r.after, take)
        opts.profile = combineProfile(info.profile, r.profile, take)
        info.tier = r.tier || info.tier
      }
      const out = await saveRevision(this.actor, info, opts)
      if (r.rules) await keepRules(this.actor, r.rules)
      st.saved = { parts: take.size, journal: out.journal ?? null, snapshot: out.snapshot }
      st.result = null
      st.note = ''
      this._info = null
      ui.notifications.info(`${this.actor.name} revised. Undo is in the Revise window.`)
    })
  }

  async undo (entry) {
    if (!entry) return
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: 'Restore an earlier version?' },
      content: `<p>Put <strong>${esc(this.actor.name)}</strong> back the way they were ${esc(new Date(entry.getFlag(MODULE_ID, 'at') ?? 0).toLocaleString())}? The version you have now is saved first, so this can be undone too.</p>`
    })
    if (!ok) return
    await this.step('Restoring…', async () => {
      await undoRevision(entry)
      this.st.saved = null
      this.st.result = null
      this._info = null
      ui.notifications.info(`${this.actor.name} restored.`)
    })
  }
}
