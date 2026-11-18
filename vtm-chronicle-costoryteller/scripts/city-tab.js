/**
 * VtM Chronicle Suite — Co-Storyteller: the City tab (the city build board)
 *
 * Ten areas down the side with their counts and gaps. The chosen area's
 * entries as tiles you can edit in place, agree to, ask about, or port to the
 * Forge. Interview me / Pitch three / Check the city start a conversation in
 * Talk with the board tools. Port to the Forge never writes by itself: it
 * puts the cards it would apply (Register, a new SPC or a GM note, a Forge
 * Lore place, Memory) at the top of the tab, and each one is applied only
 * when you press Apply.
 */

import { AREAS, areaName, boardGaps, sortArea, portPlan, interviewPrompt, pitchPrompt, auditPrompt, OFFICES, TRUTHS, STATUSES, normalizeEntry } from './board.js'
import { getBoard, putEntry, deleteEntry, readChronicle, pcNames } from './board-world.js'
import { blankCard, cardFromForm } from './cards.js'
import { applyCard } from './apply.js'
import { chronicleCity } from './forge-bridge.js'
import { escapeHtml as esc } from './markdown.js'
import { MODULE_ID } from './store.js'

const L = (k, data) => (data ? game.i18n.format(`${MODULE_ID}.${k}`, data) : game.i18n.localize(`${MODULE_ID}.${k}`))
const lc = s => String(s ?? '').toLowerCase().trim()

export function newCityState () {
  return { area: 'court', edit: '', draft: null, cards: [], busy: '', note: '', gapsOpen: false }
}

const statusChip = e => `<span class="vtm-cost-chip-s is-${e.status}">${esc(STATUSES.find(s => s[0] === e.status)?.[1] ?? e.status)}</span>`

function editForm (d) {
  const opt = (list, v) => list.map(o => `<option value="${esc(o)}" ${String(v) === String(o) ? 'selected' : ''}>${esc(o || '—')}</option>`).join('')
  const f = (key, label, html, wide = false) => `<label class="vtm-cost-field ${wide ? 'is-wide' : ''}"><span>${label}</span>${html}</label>`
  const input = (key, v) => `<input class="vtm-cost-input" type="text" data-e="${key}" value="${esc(v)}">`
  const area = (key, v, rows) => `<textarea class="vtm-cost-input" data-e="${key}" rows="${rows}">${esc(v)}</textarea>`
  return `<div class="vtm-cost-fields">
    ${f('name', L('City.Name'), input('name', d.name))}
    ${f('area', L('City.Area'), `<select class="vtm-cost-input" data-e="area">${AREAS.map(([id, label]) => `<option value="${id}" ${d.area === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`)}
    ${f('status', L('City.Status'), `<select class="vtm-cost-input" data-e="status">${STATUSES.map(([id, label]) => `<option value="${id}" ${d.status === id ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`)}
    ${d.area === 'court' ? f('office', L('City.Office'), `<select class="vtm-cost-input" data-e="office">${opt(['', ...OFFICES], d.office)}</select>`) : ''}
    ${d.area === 'timeline' ? f('when', L('City.When'), input('when', d.when)) : ''}
    ${d.area === 'rumors' ? f('truth', L('City.Truth'), `<select class="vtm-cost-input" data-e="truth">${opt(TRUTHS, d.truth)}</select>`) : ''}
    ${f('summary', L('City.Summary'), area('summary', d.summary, 2), true)}
    ${f('detail', L('City.Detail'), area('detail', d.detail, 6), true)}
    ${f('ties', L('City.Ties'), input('ties', d.ties.join(', ')), true)}
  </div>`
}

function tile (app, e) {
  const cs = app.city
  if (cs.edit === e.id) {
    return `<article class="vtm-cost-entry is-editing" data-entry="${e.id}">${editForm(cs.draft ?? e)}
      <footer><button type="button" class="vtm-cost-btn vtm-cost-primary" data-esave="${e.id}"><i class="fa-solid fa-check"></i> ${L('Save')}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-ecancel>${L('Cancel')}</button><span class="vtm-cost-grow"></span><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-edel="${e.id}" title="${L('Delete')}"><i class="fa-solid fa-trash"></i></button></footer></article>`
  }
  const prefix = [e.office, e.when].filter(Boolean).join(' · ')
  return `<article class="vtm-cost-entry is-${e.status}" data-entry="${e.id}">
    <header>${prefix ? `<span class="vtm-cost-entry-pre">${esc(prefix)}</span>` : ''}<strong>${esc(e.name)}</strong>${e.truth ? `<span class="vtm-cost-key">${esc(L(`City.TruthIs.${e.truth}`))}</span>` : ''}<span class="vtm-cost-grow"></span>${statusChip(e)}</header>
    ${e.summary ? `<p>${esc(e.summary)}</p>` : ''}
    ${e.detail ? `<details><summary>${L('City.More')}</summary><p class="vtm-cost-pre">${esc(e.detail)}</p></details>` : ''}
    ${e.ties.length ? `<div class="vtm-cost-keys">${e.ties.map(t => `<span class="vtm-cost-key">${esc(t)}</span>`).join('')}</div>` : ''}
    ${e.port ? `<p class="vtm-cost-card-result"><i class="fa-solid fa-link"></i> ${esc(e.port.result || L('City.InForge'))}${e.source ? ` · ${esc(L('City.From', { source: e.source }))}` : ''}</p>` : ''}
    <footer>
      <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-eedit="${e.id}"><i class="fa-solid fa-pen"></i> ${L('City.Edit')}</button>
      ${e.status === 'idea' ? `<button type="button" class="vtm-cost-btn vtm-cost-ghost" data-eagree="${e.id}"><i class="fa-solid fa-handshake-simple"></i> ${L('City.Agree')}</button>` : `<button type="button" class="vtm-cost-btn vtm-cost-ghost" data-eport="${e.id}"><i class="fa-solid fa-hammer"></i> ${L(e.port ? 'City.PortAgain' : 'City.Port')}</button>`}
      <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-eask="${e.id}"><i class="fa-solid fa-comments"></i> ${L('City.Ask')}</button>
    </footer>
  </article>`
}

export function drawCity (app) {
  const cs = app.city
  const city = chronicleCity()
  const board = getBoard()
  const gaps = boardGaps(board, { pcs: pcNames(), city })
  const count = id => board.filter(e => e.area === id).length
  const gapCount = id => gaps.filter(g => g.area === id && g.level === 'gap').length
  const areaGaps = gaps.filter(g => g.area === cs.area)
  const entries = sortArea(board.filter(e => e.area === cs.area), cs.area)
  const pending = cs.cards.filter(c => c.status === 'pending')
  const done = board.filter(e => e.status !== 'idea').length
  const nav = AREAS.map(([id, label, icon]) => `<button type="button" class="vtm-cost-areabtn ${cs.area === id ? 'is-active' : ''}" data-area="${id}"><i class="fa-solid ${icon}"></i><span>${esc(label)}</span><b>${count(id)}</b>${gapCount(id) ? `<em title="${esc(L('City.GapsHere', { n: gapCount(id) }))}"></em>` : ''}</button>`).join('')
  const newDraft = cs.edit === 'new' ? `<article class="vtm-cost-entry is-editing" data-entry="new">${editForm(cs.draft)}<footer><button type="button" class="vtm-cost-btn vtm-cost-primary" data-esave="new"><i class="fa-solid fa-check"></i> ${L('Save')}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-ecancel>${L('Cancel')}</button></footer></article>` : ''
  return `<div class="vtm-cost-city">
    <nav class="vtm-cost-areas">
      <div class="vtm-cost-progress" title="${esc(L('City.ProgressHint'))}"><span>${esc(L('City.Progress', { done, total: board.length }))}</span><div class="vtm-cost-meter"><span style="width:${board.length ? Math.round(100 * done / board.length) : 0}%"></span></div></div>
      ${nav}
    </nav>
    <section class="vtm-cost-scroll vtm-cost-areapane">
      <div class="vtm-cost-row vtm-cost-citybar">
        <button type="button" class="vtm-cost-btn" data-act="city-read" ${cs.busy ? 'disabled' : ''} title="${esc(L('City.ReadHint'))}"><i class="fa-solid fa-book-open-reader"></i> ${L('City.Read')}</button>
        <button type="button" class="vtm-cost-btn" data-act="city-audit" title="${esc(L('City.AuditHint'))}"><i class="fa-solid fa-scale-balanced"></i> ${L('City.Audit')}</button>
        <button type="button" class="vtm-cost-btn" data-act="city-portall" ${board.some(e => e.status === 'agreed' && !e.port) ? '' : 'disabled'} title="${esc(L('City.PortAllHint'))}"><i class="fa-solid fa-hammer"></i> ${L('City.PortAll')}</button>
        <span class="vtm-cost-grow"></span>
        <button type="button" class="vtm-cost-link" data-act="city-gaps">${esc(L('City.AllGaps', { n: gaps.length }))}</button>
      </div>
      ${cs.busy ? `<p class="vtm-cost-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(cs.busy)}</p>` : ''}
      ${cs.note ? `<p class="vtm-cost-status">${esc(cs.note)}</p>` : ''}
      ${cs.gapsOpen ? `<div class="vtm-cost-gaps"><ul>${gaps.map(g => `<li class="is-${g.level}">${g.area ? `<b>${esc(areaName(g.area))}:</b> ` : ''}${esc(g.text)}</li>`).join('') || `<li>${L('City.NoGaps')}</li>`}</ul></div>` : ''}
      ${pending.length ? `<div class="vtm-cost-waiting"><div class="vtm-cost-row"><h3><i class="fa-solid fa-layer-group"></i> ${esc(L('City.Waiting', { n: pending.length }))}</h3><span class="vtm-cost-grow"></span><button type="button" class="vtm-cost-btn vtm-cost-primary" data-act="city-applyall" ${cs.busy ? 'disabled' : ''}><i class="fa-solid fa-check-double"></i> ${L('City.ApplyAll')}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="city-dismissall">${L('City.DismissAll')}</button></div>${pending.map(c => `<p class="vtm-cost-quiet vtm-cost-for">${esc(L('City.For', { name: c.link?.label ?? '' }))}</p>${app.card(c, 'city')}`).join('')}</div>` : ''}
      <div class="vtm-cost-row vtm-cost-areahead">
        <h3>${esc(areaName(cs.area))}</h3>
        <span class="vtm-cost-grow"></span>
        <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="city-add" ${cs.edit ? 'disabled' : ''}><i class="fa-solid fa-plus"></i> ${L('City.Add')}</button>
        <button type="button" class="vtm-cost-btn" data-act="city-interview" title="${esc(L('City.InterviewHint'))}"><i class="fa-solid fa-microphone-lines"></i> ${L('City.Interview')}</button>
        <button type="button" class="vtm-cost-btn" data-act="city-pitch"><i class="fa-solid fa-lightbulb"></i> ${L('City.Pitch')}</button>
      </div>
      ${areaGaps.length ? `<ul class="vtm-cost-areagaps">${areaGaps.map(g => `<li class="is-${g.level}"><i class="fa-solid ${g.level === 'gap' ? 'fa-circle-exclamation' : 'fa-circle-dot'}"></i> ${esc(g.text)}</li>`).join('')}</ul>` : ''}
      ${newDraft}
      <div class="vtm-cost-entries">${entries.map(e => tile(app, e)).join('') || (newDraft ? '' : `<p class="vtm-cost-quiet">${L('City.Empty')}</p>`)}</div>
    </section>
  </div>`
}

/** The values of the entry form now on screen. */
function readForm (root, base) {
  const el = root.querySelector('.vtm-cost-entry.is-editing')
  const v = {}
  el?.querySelectorAll('[data-e]').forEach(f => { v[f.dataset.e] = f.value })
  return normalizeEntry({ ...base, ...v, ties: v.ties ?? base.ties })
}

/** The cards "port to the Forge" makes for one entry. */
function portCards (e, city) {
  const actorNamed = name => (game.actors?.contents ?? []).some(a => lc(a.name) === lc(name))
  return portPlan(e, { has: { actor: actorNamed }, city }).map(([type, data]) => blankCard(type, data, { why: game.i18n.format(`${MODULE_ID}.City.PortWhy`, { area: areaName(e.area) }), link: { boardId: e.id, label: e.name } }))
}

export function bindCity (app, on) {
  const cs = app.city
  const root = app.root
  const city = chronicleCity()
  const redraw = () => app.draw()
  const talk = async (prompt, { title = '', depth = '', fresh = true } = {}) => {
    if (app.busy) return ui.notifications.warn(L('City.Busy'))
    app.tab = 'talk'
    if (fresh) app.openConversation('', { draw: false })
    if (title && app.convo) app.convo.title = title
    if (depth) app.depth = depth
    app.send(prompt)
  }

  on('[data-area]', (e, n) => { cs.area = n.dataset.area; cs.edit = ''; cs.draft = null; redraw() })
  on('[data-act="city-gaps"]', () => { cs.gapsOpen = !cs.gapsOpen; redraw() })
  on('[data-act="city-add"]', () => { cs.edit = 'new'; cs.draft = normalizeEntry({ area: cs.area, name: '', status: 'agreed' }); cs.draft.name = ''; redraw() })
  on('[data-eedit]', (e, n) => { cs.edit = n.dataset.eedit; cs.draft = getBoard().find(x => x.id === cs.edit) ?? null; redraw() })
  on('[data-ecancel]', () => { cs.edit = ''; cs.draft = null; redraw() })
  // Changing the area of the form redraws it with that area's own fields (office, date, truth)
  root.querySelector('.vtm-cost-entry.is-editing [data-e="area"]')?.addEventListener('change', () => { cs.draft = readForm(root, cs.draft ?? {}); redraw() })
  on('[data-esave]', async (e, n) => {
    const d = readForm(root, cs.draft ?? {})
    if (!d.name || d.name === 'Unnamed') { cs.note = L('City.NeedName'); return redraw() }
    await putEntry({ ...d, id: n.dataset.esave === 'new' ? undefined : n.dataset.esave })
    cs.area = d.area
    cs.edit = ''
    cs.draft = null
    cs.note = ''
    redraw()
  })
  on('[data-edel]', async (e, n) => {
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('DeleteTitle') }, content: `<p>${L('City.DeleteConfirm')}</p>` })
    if (!ok) return
    await deleteEntry(n.dataset.edel)
    cs.edit = ''
    redraw()
  })
  on('[data-eagree]', async (e, n) => { await putEntry({ id: n.dataset.eagree, status: 'agreed' }); redraw() })
  on('[data-eport]', (e, n) => {
    const entry = getBoard().find(x => x.id === n.dataset.eport)
    if (!entry) return
    cs.cards = [...cs.cards.filter(c => c.link?.boardId !== entry.id || c.status !== 'pending'), ...portCards(entry, city)]
    redraw()
    root.querySelector('.vtm-cost-areapane')?.scrollTo?.({ top: 0 })
  })
  on('[data-act="city-portall"]', () => {
    const todo = getBoard().filter(e => e.status === 'agreed' && !e.port)
    const ids = new Set(todo.map(e => e.id))
    cs.cards = [...cs.cards.filter(c => !ids.has(c.link?.boardId) || c.status !== 'pending'), ...todo.flatMap(e => portCards(e, city))]
    cs.note = L('City.PortAllNote', { n: todo.length })
    redraw()
  })
  on('[data-eask]', (e, n) => {
    const entry = getBoard().find(x => x.id === n.dataset.eask)
    if (!entry) return
    app.tab = 'talk'
    app.draft = L('City.AskAbout', { name: entry.name, area: areaName(entry.area).toLowerCase() })
    app.draw({ toBottom: true })
  })
  on('[data-act="city-interview"]', () => talk(interviewPrompt(cs.area, city), { title: L('City.InterviewTitle', { area: areaName(cs.area) }) }))
  on('[data-act="city-pitch"]', () => talk(pitchPrompt(cs.area, city), { title: L('City.PitchTitle', { area: areaName(cs.area) }) }))
  on('[data-act="city-audit"]', () => talk(auditPrompt(city), { title: L('City.AuditTitle'), depth: 'deep' }))
  on('[data-act="city-read"]', async () => {
    cs.busy = L('City.Reading')
    redraw()
    try {
      const { added, linked } = await readChronicle()
      cs.note = L('City.ReadDone', { added, linked })
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      cs.note = err.message
    }
    cs.busy = ''
    redraw()
  })

  // ---- the waiting cards (port to the Forge)
  const find = ref => cs.cards.find(c => c.id === String(ref).split(':')[1])
  const readCard = (el, c) => {
    const values = {}
    el.querySelectorAll('[data-f]').forEach(f => { values[f.dataset.f] = f.value })
    return cardFromForm(c, values)
  }
  root.querySelectorAll('.vtm-cost-waiting [data-f]').forEach(f => f.addEventListener('change', () => {
    const el = f.closest('[data-card]')
    const c = find(el.dataset.card)
    if (c) c.data = readCard(el, c).data
  }))
  const apply = async c => {
    c.applying = true
    c.error = ''
    try {
      c.result = await applyCard(c)
      c.status = 'applied'
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      c.error = err.message
    }
    c.applying = false
  }
  on('.vtm-cost-waiting [data-apply]', async (e, n) => {
    const c = find(n.dataset.apply)
    if (!c || c.applying) return
    c.data = readCard(n.closest('[data-card]'), c).data
    await apply(c)
    redraw()
  })
  on('.vtm-cost-waiting [data-dismiss]', (e, n) => { const c = find(n.dataset.dismiss); if (c) c.status = 'dismissed'; redraw() })
  on('[data-act="city-dismissall"]', () => { for (const c of cs.cards) if (c.status === 'pending') c.status = 'dismissed'; redraw() })
  on('[data-act="city-applyall"]', async () => {
    root.querySelectorAll('.vtm-cost-waiting [data-card]').forEach(el => { const c = find(el.dataset.card); if (c) c.data = readCard(el, c).data })
    const list = cs.cards.filter(c => c.status === 'pending')
    let i = 0
    for (const c of list) {
      cs.busy = L('City.Applying', { i: ++i, n: list.length })
      redraw()
      await apply(c)
    }
    cs.busy = ''
    const failed = list.filter(c => c.status === 'pending').length
    cs.note = failed ? L('City.ApplyFailed', { n: failed }) : L('City.ApplyDone', { n: list.length })
    redraw()
  })
}
