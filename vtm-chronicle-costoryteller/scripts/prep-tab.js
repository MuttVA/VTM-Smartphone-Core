/**
 * VtM Chronicle Suite — Co-Storyteller: the Prep tab (session prep in depth)
 *
 * Down the side: the player characters tonight (Hunger, Humanity and Stains,
 * Ambition, Convictions, boons) and what is ripe, each one a checkbox. In the
 * pane: what the session should be about, its length and depth, then Build.
 * The run sheet comes back checked (spotlight, pacing, pools, fail-forward,
 * hunger) with buttons to revise it in words, fix what the checks found,
 * continue a cut-off reply, talk it through, make the missing documents and
 * handouts as cards, and send it to the Forge's Session tab to run live.
 */

import { scoutAvailable, mapAvailable, scoutPlace } from './suite.js'
import { coteriesList, isConfigured } from './forge-bridge.js'
import { tablePcs, ripeNow, chronicleHas, castNames, listDrafts, loadDraft, saveDraft, deleteDraft, buildRunSheet, reviseRunSheet, continueRunSheet, sendToSession, openInForge } from './prep-world.js'
import { LENGTHS, pcLine, checkRunSheet, documentCards, runSheetHtml, runSheetSummary, fixChange, passageAt } from './prep.js'
import { DEPTHS } from './persona.js'
import { blankCard } from './cards.js'
import { panelHtml, bindPanel } from './card-panel.js'
import { escapeHtml as esc } from './markdown.js'
import { MODULE_ID } from './store.js'
import { getNight } from './live-world.js'
import { useSeeds } from './loop-world.js'
import { runOn } from './overview-tab.js'

const L = (k, data) => (data ? game.i18n.format(`${MODULE_ID}.${k}`, data) : game.i18n.localize(`${MODULE_ID}.${k}`))
const RIPE_DEFAULT = 6

export function newPrepState () {
  return { draft: null, seeded: false, request: '', minutes: 240, depth: 'deep', coterieId: '', feeding: true, handouts: true, off: [], ripeOn: null, change: '', busy: '', error: '', note: '', cards: [], abort: null }
}

function chips (p) {
  const hungerClass = p.hunger >= 4 ? 'is-hot' : p.hunger >= 3 ? 'is-warm' : ''
  return `<span class="vtm-cost-chip-s ${hungerClass}" title="${esc(L('Prep.Hunger'))}"><i class="fa-solid fa-droplet"></i> ${p.hunger}</span><span class="vtm-cost-chip-s" title="${esc(L('Prep.Humanity'))}"><i class="fa-solid fa-heart"></i> ${p.humanity}${p.stains ? `<em>−${p.stains}</em>` : ''}</span>${p.willpower ? `<span class="vtm-cost-chip-s" title="${esc(L('Prep.Willpower'))}"><i class="fa-solid fa-brain"></i> ${esc(p.willpower)}</span>` : ''}`
}

function side (ps, pcs, ripe) {
  const on = ripeIds(ps, ripe)
  return `<aside class="vtm-cost-prepside">
    <h4>${L('Prep.Table')}</h4>
    ${pcs.map(p => `<label class="vtm-cost-pc ${ps.off.includes(p.id) ? 'is-off' : ''}" title="${esc(pcLine(p).replace(/\*\*/g, ''))}">
      <input type="checkbox" data-pc="${p.id}" ${ps.off.includes(p.id) ? '' : 'checked'} ${ps.draft ? 'disabled' : ''}>
      <span class="vtm-cost-pc-body"><b>${esc(p.name)}</b>${p.clan ? ` <span class="vtm-cost-quiet">${esc(p.clan)}</span>` : ''}<span class="vtm-cost-pc-chips">${chips(p)}</span>${p.ambition ? `<span class="vtm-cost-quiet">${esc(p.ambition.slice(0, 90))}</span>` : ''}${p.owes.length + p.owed.length ? `<span class="vtm-cost-quiet"><i class="fa-solid fa-scale-unbalanced"></i> ${esc(L('Prep.Boons', { owes: p.owes.length, owed: p.owed.length }))}</span>` : ''}</span>
    </label>`).join('') || `<p class="vtm-cost-quiet">${L('Prep.NoPcs')}</p>`}
    <h4>${L('Prep.Ripe')}</h4>
    ${ripe.map(r => `<label class="vtm-cost-ripe"><input type="checkbox" data-ripe="${esc(r.id)}" ${on.includes(r.id) ? 'checked' : ''} ${ps.draft ? 'disabled' : ''}><span><span class="vtm-cost-key">${esc(L(`Prep.Kind.${r.kind}`))}</span> ${esc(r.text)} <span class="vtm-cost-quiet">${esc(r.why)}</span></span></label>`).join('') || `<p class="vtm-cost-quiet">${L('Prep.NothingRipe')}</p>`}
  </aside>`
}

const ripeIds = (ps, ripe) => ps.ripeOn ?? ripe.slice(0, RIPE_DEFAULT).map(r => r.id)

function setup (ps) {
  const drafts = listDrafts()
  const where = coteriesList()
  return `<div class="vtm-cost-form">
    <p class="vtm-cost-hint">${L('Prep.Hint')}</p>
    <label class="vtm-cost-field is-wide"><span>${L('Prep.About')}</span><textarea class="vtm-cost-input" name="prepRequest" rows="5" placeholder="${esc(L('Prep.AboutPlaceholder'))}">${esc(ps.request)}</textarea></label>
    <div class="vtm-cost-row">
      <label class="vtm-cost-field"><span>${L('Prep.Length')}</span><select class="vtm-cost-input" name="prepMinutes">${LENGTHS.map(m => `<option value="${m}" ${ps.minutes === m ? 'selected' : ''}>${L('Prep.Hours', { h: m / 60 })}</option>`).join('')}</select></label>
      ${where.length ? `<label class="vtm-cost-field"><span>${L('Prep.Coterie')}</span><select class="vtm-cost-input" name="prepCoterie"><option value="">${L('Anywhere')}</option>${where.map(c => `<option value="${esc(c.id)}" ${ps.coterieId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : ''}
      <div class="vtm-cost-field"><span>${L('Prep.Depth')}</span><div class="vtm-cost-depth">${Object.entries(DEPTHS).map(([id, d]) => `<button type="button" class="${ps.depth === id ? 'is-active' : ''}" data-prepdepth="${id}"><i class="fa-solid ${d.icon}"></i> ${L(`Depth.${id}`)}</button>`).join('')}</div></div>
    </div>
    <p class="vtm-cost-hint">${L(`Prep.DepthHint.${ps.depth}`)}</p>
    <div class="vtm-cost-row">
      <label class="vtm-cost-switch"><input type="checkbox" name="prepFeeding" ${ps.feeding ? 'checked' : ''}> ${L('Prep.Feeding')}</label>
      <label class="vtm-cost-switch"><input type="checkbox" name="prepHandouts" ${ps.handouts ? 'checked' : ''}> ${L('Prep.Handouts')}</label>
    </div>
    <div class="vtm-cost-row"><button type="button" class="vtm-cost-btn vtm-cost-primary" data-act="prep-build" ${ps.busy || !isConfigured() ? 'disabled' : ''}><i class="fa-solid fa-clapperboard"></i> ${L('Prep.Build')}</button>${isConfigured() ? '' : `<span class="vtm-cost-quiet">${L('NotConfigured')}</span>`}</div>
    ${drafts.length ? `<hr><h4>${L('Prep.Drafts')}</h4><ul class="vtm-cost-drafts">${drafts.map(d => `<li><button type="button" class="vtm-cost-link" data-draft="${d.id}">${esc(d.session?.title ?? L('Prep.Untitled'))}</button> <span class="vtm-cost-quiet">${new Date(d.updated).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · ${L('Prep.Hours', { h: d.minutes / 60 })}${d.journalId ? ` · ${L('Prep.Sent')}` : ''}</span> <button type="button" class="vtm-cost-link" data-draftdel="${d.id}" title="${L('Delete')}"><i class="fa-solid fa-trash"></i></button></li>`).join('')}</ul>` : ''}
  </div>`
}

function sheetView (app, ps) {
  const d = ps.draft
  const checks = checkRunSheet(d, { pcs: d.pcs, minutes: d.minutes, castNames: castNames(), cutOff: d.cutOff })
  const problems = checks.filter(c => c.level === 'problem')
  const docs = documentCards(d, { has: chronicleHas() })
  const sent = d.journalId && game.journal.get(d.journalId)
  return `<div class="vtm-cost-row vtm-cost-citybar">
      <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="prep-back" ${ps.busy ? 'disabled' : ''}><i class="fa-solid fa-arrow-left"></i> ${L('Prep.Back')}</button>
      <span class="vtm-cost-grow"></span>
      <button type="button" class="vtm-cost-btn" data-act="prep-talk" ${ps.busy ? 'disabled' : ''}><i class="fa-solid fa-comments"></i> ${L('Prep.Talk')}</button>
      <button type="button" class="vtm-cost-btn" data-act="prep-docs" ${ps.busy || !docs.length ? 'disabled' : ''} title="${esc(L('Prep.DocsHint'))}"><i class="fa-solid fa-file-circle-plus"></i> ${L('Prep.Docs', { n: docs.length })}</button>
      <button type="button" class="vtm-cost-btn vtm-cost-primary" data-act="prep-send" ${ps.busy || !d.session.beats.length ? 'disabled' : ''}><i class="fa-solid fa-clapperboard"></i> ${L(sent ? 'Prep.Update' : 'Prep.Send')}</button>
      ${sent ? `<button type="button" class="vtm-cost-btn" data-act="prep-open"><i class="fa-solid fa-up-right-from-square"></i> ${L('Prep.Open')}</button>` : ''}
      ${sent ? (getNight()?.journalId === d.journalId ? `<button type="button" class="vtm-cost-btn vtm-cost-primary" data-tab="live"><i class="fa-solid fa-moon"></i> ${L('Prep.BackToTable')}</button>` : `<button type="button" class="vtm-cost-btn vtm-cost-primary" data-act="prep-run" ${ps.busy ? 'disabled' : ''} title="${esc(L('Prep.RunHint'))}"><i class="fa-solid fa-moon"></i> ${L('Prep.Run')}</button>`) : ''}
    </div>
    ${panelHtml(app, ps.cards, 'prep', { busy: !!ps.busy })}
    <div class="vtm-cost-row vtm-cost-revise">
      <input type="text" class="vtm-cost-input" name="prepChange" value="${esc(ps.change)}" placeholder="${esc(L('Prep.RevisePlaceholder'))}" ${ps.busy ? 'disabled' : ''}>
      <button type="button" class="vtm-cost-btn" data-act="prep-revise" ${ps.busy ? 'disabled' : ''}><i class="fa-solid fa-pen-nib"></i> ${L('Prep.Revise')}</button>
      ${problems.length ? `<button type="button" class="vtm-cost-btn" data-act="prep-fix" ${ps.busy ? 'disabled' : ''}><i class="fa-solid fa-wrench"></i> ${L('Prep.Fix', { n: problems.length })}</button>` : ''}
      ${d.cutOff ? `<button type="button" class="vtm-cost-btn vtm-cost-primary" data-act="prep-continue" ${ps.busy ? 'disabled' : ''}><i class="fa-solid fa-forward"></i> ${L('Prep.Continue')}</button>` : ''}
    </div>
    ${runSheetHtml(d, { live: true, checks, tools: { scout: scoutAvailable(), map: mapAvailable() } })}`
}

export function drawPrep (app) {
  const ps = app.prep
  const pcs = tablePcs()
  const ripe = ripeNow(pcs)
  return `<div class="vtm-cost-prep">
    ${side(ps, ps.draft?.pcs ?? pcs, ripe)}
    <section class="vtm-cost-scroll vtm-cost-preppane">
      ${ps.busy ? `<p class="vtm-cost-status vtm-cost-prepstatus"><i class="fa-solid fa-spinner fa-spin"></i> <span>${esc(ps.busy)}</span> <button type="button" class="vtm-cost-link" data-act="prep-stop">${L('Stop')}</button></p>` : ''}
      ${ps.error ? `<p class="vtm-cost-error">${esc(ps.error)}</p>` : ''}
      ${ps.note ? `<p class="vtm-cost-status">${esc(ps.note)}</p>` : ''}
      ${ps.draft ? sheetView(app, ps) : setup(ps)}
    </section>
  </div>`
}

export function bindPrep (app, on) {
  const ps = app.prep
  const root = app.root
  const redraw = () => app.draw()
  const val = name => root.querySelector(`[name="${name}"]`)
  const keep = () => {
    if (val('prepRequest')) ps.request = val('prepRequest').value
    if (val('prepChange')) ps.change = val('prepChange').value
  }
  const status = text => {
    ps.busy = text
    const el = app.root?.querySelector('.vtm-cost-prepstatus span')
    if (el) el.textContent = text
    else redraw()
  }
  const work = async (fn, done = '') => {
    if (ps.busy) return
    keep()
    ps.error = ''
    ps.note = ''
    ps.abort = new AbortController()
    status(L('Prep.Working'))
    try {
      await fn(ps.abort.signal)
      if (ps.draft) await saveDraft(ps.draft)
      ps.note = done
      game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('message')
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      ps.error = ps.abort?.signal.aborted ? L('Prep.Stopped') : err.message
    }
    ps.busy = ''
    ps.abort = null
    redraw()
  }

  // ---- setup
  on('[data-pc]', (e, n) => { keep(); ps.off = n.checked ? ps.off.filter(x => x !== n.dataset.pc) : [...ps.off, n.dataset.pc]; redraw() }, 'change')
  on('[data-ripe]', (e, n) => {
    keep()
    const pcs = tablePcs()
    const current = ripeIds(ps, ripeNow(pcs))
    ps.ripeOn = n.checked ? [...current, n.dataset.ripe] : current.filter(x => x !== n.dataset.ripe)
  }, 'change')
  on('[name="prepRequest"]', (e, n) => { ps.request = n.value }, 'input')
  on('[name="prepMinutes"]', (e, n) => { ps.minutes = Number(n.value) || 240 }, 'change')
  on('[name="prepCoterie"]', (e, n) => { ps.coterieId = n.value }, 'change')
  on('[name="prepFeeding"]', (e, n) => { ps.feeding = n.checked }, 'change')
  on('[name="prepHandouts"]', (e, n) => { ps.handouts = n.checked }, 'change')
  on('[data-prepdepth]', (e, n) => { keep(); ps.depth = n.dataset.prepdepth; redraw() })
  on('[data-act="prep-stop"]', () => ps.abort?.abort())
  on('[data-act="prep-build"]', () => {
    const pcs = tablePcs()
    const ripe = ripeNow(pcs)
    const picked = ripeIds(ps, ripe)
    keep()
    const draft = { id: '', created: Date.now(), request: ps.request, minutes: ps.minutes, depth: ps.depth, coterieId: ps.coterieId, feeding: ps.feeding, handouts: ps.handouts, pcs: pcs.filter(p => !ps.off.includes(p.id)), ripe: ripe.filter(r => picked.includes(r.id)), cards: [] }
    return work(async signal => {
      await buildRunSheet(draft, { signal, onStatus: status })
      ps.draft = draft
      ps.cards = []
      if (ps.seeded) {
        await saveDraft(draft)
        await useSeeds(draft.id)
        ps.seeded = false
      }
    }, L('Prep.Built'))
  })
  on('[data-draft]', (e, n) => { const d = loadDraft(n.dataset.draft); if (d) { ps.draft = d; ps.cards = d.cards ?? []; ps.error = ''; ps.note = '' } redraw() })
  on('[data-draftdel]', async (e, n) => {
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('DeleteTitle') }, content: `<p>${L('Prep.DeleteConfirm')}</p>` })
    if (!ok) return
    await deleteDraft(n.dataset.draftdel)
    redraw()
  })

  // ---- the run sheet
  const d = ps.draft
  if (!d) return
  on('[data-act="prep-back"]', () => { keep(); ps.draft = null; ps.cards = []; ps.note = ''; ps.error = ''; redraw() })
  on('[name="prepChange"]', (e, n) => { ps.change = n.value }, 'input')
  root.querySelector('[name="prepChange"]')?.addEventListener('keydown', e => { if (e.key === 'Enter') root.querySelector('[data-act="prep-revise"]')?.click() })
  on('[data-act="prep-revise"]', () => {
    keep()
    if (!ps.change.trim()) return
    const change = ps.change
    return work(async signal => { await reviseRunSheet(d, change, { signal, onStatus: status }); ps.change = '' }, L('Prep.Revised'))
  })
  on('[data-act="prep-fix"]', () => {
    const problems = checkRunSheet(d, { pcs: d.pcs, minutes: d.minutes, castNames: castNames(), cutOff: false }).filter(c => c.level === 'problem')
    return work(signal => reviseRunSheet(d, fixChange(problems), { signal, onStatus: status }), L('Prep.Revised'))
  })
  on('[data-act="prep-continue"]', () => work(signal => continueRunSheet(d, { signal, onStatus: status }), L('Prep.Continued')))
  on('[data-act="prep-send"]', () => work(async () => {
    const j = await sendToSession(d)
    openInForge(j.id)
  }, L('Prep.SentNote')))
  on('[data-act="prep-open"]', () => openInForge(d.journalId))
  on('[data-act="prep-run"]', async () => {
    const n = getNight()
    if (n && n.journalId !== d.journalId) {
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('Loop.SwitchTitle') }, content: `<p>${esc(L('Loop.SwitchConfirm', { title: n.title }))}</p>` })
      if (!ok) return
    }
    try { await runOn(app, d.journalId) } catch (err) { ps.error = err.message }
    redraw()
  })
  on('[data-act="prep-docs"]', () => {
    const made = documentCards(d, { has: chronicleHas() })
    const why = L('Prep.DocWhy', { title: d.session.title })
    const keepOthers = ps.cards.filter(c => c.status === 'pending' && (c.type === 'chat' || c.type === 'pin'))
    ps.cards = [...keepOthers, ...made.map(([type, data, label]) => blankCard(type, data, { why, link: { label } }))]
    d.cards = ps.cards
    saveDraft(d)
    redraw()
    root.querySelector('.vtm-cost-preppane')?.scrollTo?.({ top: 0 })
  })
  on('[data-prepchat]', (e, n) => {
    const text = passageAt(d, n.dataset.prepchat)
    if (!text) return
    ps.cards = [...ps.cards, blankCard('chat', { text, to: 'everyone' }, { why: L('Prep.ChatWhy'), link: { label: d.session.title } })]
    redraw()
    root.querySelector('.vtm-cost-preppane')?.scrollTo?.({ top: 0 })
  })
  // 0.8: a beat's place in Scout, or on the map as a card
  on('[data-prepscout]', (e, n) => { const b = d.session.beats[Number(n.dataset.prepscout)]; if (b?.location?.name) scoutPlace(b.location.name, b.location.description) })
  on('[data-preppin]', (e, n) => {
    const b = d.session.beats[Number(n.dataset.preppin)]
    if (!b?.location?.name) return
    const text = `${b.location.name} ${b.location.description ?? ''}`
    const kind = /elysi/i.test(text) ? 'elysium' : /haven/i.test(text) ? 'haven' : /club|bar|lounge|casino/i.test(text) ? 'nightlife' : /feed|hunting/i.test(text) ? 'feeding' : 'pin'
    ps.cards = [...ps.cards, blankCard('pin', { label: b.location.name, where: b.location.name, kind, vis: 'gm', description: b.location.description ?? '' }, { why: L('Prep.PinWhy', { beat: b.title }), link: { label: d.session.title } })]
    redraw()
    root.querySelector('.vtm-cost-preppane')?.scrollTo?.({ top: 0 })
  })
  on('[data-act="prep-talk"]', () => {
    if (app.busy) return ui.notifications.warn(L('City.Busy'))
    app.tab = 'talk'
    app.openConversation('', { draw: false })
    if (app.convo) { app.convo.title = L('Prep.TalkTitle', { title: d.session.title }); app.convo.coterieId = d.coterieId }
    app.send(`${L('Prep.TalkPrompt')}\n\n${runSheetSummary(d)}`)
  })
  bindPanel(app, 'prep', ps, { redraw, after: async () => { d.cards = ps.cards; await saveDraft(d) } })
}
