/**
 * VtM Chronicle Suite — Forge: the Lore tab
 *
 * Generates chronicle lore — locations, organizations and coteries, webs of
 * relationships — with the same describe -> generate -> preview -> revise
 * flow as the Create tab. A result can become a GM-only journal, a section of
 * the Chronicle Memory (so later generations know about it), and, for a
 * coterie, a real Coterie with its Domain & Politics filled in.
 */

import { MODULE_ID, chat, extractJson, getConnection, isConfigured } from './ai.js'
import { coteriesList, coterieBlock, coteriesAvailable } from './memory.js'
import { requestContext } from './context.js'
import { loreSystemPrompt, buildLoreRequest } from './prompts-lore.js'
import { buildRevision } from './prompts.js'
import { buildPatchRevision, buildDeepen, lastJson, applyPatch, compactHistory, changedLine, nameClashes } from './polish.js'
import { nameRegistry } from './polish-world.js'
import { LORE_KINDS, SUBTYPES, normalizeLore } from './spec-lore.js'
import { createLoreJournal, saveLoreToMemory, markLoreSavedToMemory, createCoterieFromLore } from './build-lore.js'
import { withAttachments } from './attachments.js'
import { attachRow, bindAttach } from './attach-ui.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')

const KIND_ICON = { location: 'fa-location-dot', organization: 'fa-people-roof', relationships: 'fa-diagram-project' }

const PLACEHOLDER = {
  location: 'e.g. A dive bar off Fremont Street that doubles as neutral ground between the Anarchs and the Prince\'s people, run by someone who owes everyone a favor.',
  organization: 'e.g. A coterie of Nosferatu information brokers who operate out of a shuttered casino\'s service tunnels and sell secrets to all sides.',
  relationships: 'e.g. Who is entangled with the Prince\'s sheriff, and what do the rest of the city\'s Kindred quietly know about it?'
}

export function newLoreState () {
  return { kind: 'location', request: '', subtype: '', coterieId: '', busy: '', error: '', history: [], prepared: null, prompt: '', place: '', results: [], attachments: [] }
}

const reset = ls => {
  ls.note = ''
  ls.clashes = []
  ls.prepared = null
  ls.history = []
  ls.results = []
  ls.error = ''
}

// ------------------------------------------------------------------- drawing

function entriesHtml (entries) {
  return entries.map(e => `<h4>${esc(e.title)}</h4><ul class="vtm-forge-items">${e.items.map(i => `<li><strong>${esc(i.label)}</strong>${i.text ? `: ${esc(i.text)}` : ''}</li>`).join('')}</ul>`).join('')
}

function domainHtml (d) {
  const rows = [
    ['Sect', d.sect], ['Territory', [d.territoryName, d.territoryDescription].filter(Boolean).join(' — ')], ['Rack', d.rack], ['Haven', d.havenDescription],
    ['Haven merits & flaws', d.havenTraits.map(t => `${t.name} (${t.type}${t.dots ? ` ${t.dots}` : ''})`).join('; ')],
    ['Threats', d.threats.map(t => `${t.name} [${t.status}]`).join('; ')], ['Resources', d.resources.map(r => r.name).join('; ')], ['Word on the street', d.knownRumors]
  ].filter(([, v]) => v)
  return `<h4>Domain &amp; Politics <span class="vtm-forge-quiet">(used if you create it as a Coterie)</span></h4><ul class="vtm-forge-items">${rows.map(([l, v]) => `<li><strong>${l}:</strong> ${esc(v)}</li>`).join('')}</ul>`
}

function preview (ls) {
  const s = ls.prepared
  const busy = ls.busy ? 'disabled' : ''
  const done = key => ls.results.some(r => r.key === key)
  const g = s.gm
  const hasGm = g.secrets || g.hooks.length || g.entries.length
  const canCoterie = coteriesAvailable() && s.kind === 'organization' && (s.domain || s.subtype === 'coterie')
  return `<section class="vtm-forge-card vtm-forge-preview">
    <div class="vtm-forge-head"><div class="vtm-forge-headtext"><h3>${esc(s.name)}</h3><small>${esc(LORE_KINDS[s.kind])}${s.subtype ? ` · ${esc(s.subtype)}` : ''}</small></div></div>
    ${s.summary ? `<p class="vtm-forge-summary">${esc(s.summary)}</p>` : ''}
    ${ls.clashes?.length ? `<ul class="vtm-forge-warnlist">${ls.clashes.map(w => `<li><i class="fa-solid fa-triangle-exclamation"></i> ${esc(w)}</li>`).join('')}</ul>` : ''}
    ${ls.note ? `<p class="vtm-forge-hint">${esc(ls.note)}</p>` : ''}
    ${s.sections.map(x => `<h4>${esc(x.title)}</h4>${paragraphs(x.text)}`).join('')}
    ${entriesHtml(s.entries)}
    ${s.domain ? domainHtml(s.domain) : ''}
    ${hasGm ? `<div class="vtm-forge-gm"><h4><i class="fa-solid fa-lock"></i> GM only</h4>
      ${g.secrets ? `<h4>Secrets</h4>${paragraphs(g.secrets)}` : ''}${entriesHtml(g.entries)}
      ${g.hooks.length ? `<h4>Hooks</h4><ul class="vtm-forge-items">${g.hooks.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}</div>` : ''}
    ${ls.results.length ? `<ul class="vtm-forge-results">${ls.results.map(r => `<li><i class="fa-solid fa-circle-check"></i> ${esc(r.text)}${r.action ? ` <button type="button" data-act="${r.action}" data-id="${esc(r.id)}"><i class="fa-solid fa-arrow-up-right-from-square"></i> Open</button>` : ''}</li>`).join('')}</ul>` : ''}
    <div class="vtm-forge-refine"><label class="vtm-forge-label"><i class="fa-solid fa-wand-magic-sparkles"></i> Not quite right?</label>
      <p class="vtm-forge-hint">Describe the change in plain words — everything else stays the same.</p>
      <div class="vtm-forge-row"><input type="text" name="revise" placeholder="e.g. make the owner a Toreador, add a rival across the street, tone down the violence" ${busy}><button type="button" data-act="revise" ${busy}><i class="fa-solid fa-pen-to-square"></i> Revise</button></div>
      <div class="vtm-forge-row"><button type="button" data-act="deepen" ${busy} title="A second pass that adds to it and keeps what is written: ${s.kind === 'location' ? 'areas, more people, rumors, weaknesses and a secret' : s.kind === 'organization' ? 'more members, its fractures, current moves, resources and a secret' : 'more ties, tensions and a hook'}"><i class="fa-solid fa-layer-group"></i> Deepen</button><span class="vtm-forge-quiet">Adds ${s.kind === 'location' ? 'areas, people, rumors and secrets' : s.kind === 'organization' ? 'members, fractures and current moves' : 'ties and tensions'} without rewriting what is here.</span></div></div>
    <div class="vtm-forge-row vtm-forge-actions">
      <button type="button" class="vtm-forge-primary" data-act="create-journal" ${busy || done('journal') ? 'disabled' : ''}><i class="fa-solid fa-book"></i> ${done('journal') ? 'Journal created' : 'Create journal'}</button>
      <button type="button" data-act="save-memory" ${busy || done('memory') ? 'disabled' : ''} title="Add a compact summary (names, one clause per entry) to the Chronicle Memory — not the full write-up, so it stays cheap to send with every request"><i class="fa-solid fa-brain"></i> ${done('memory') ? 'Saved to Memory' : 'Save to Memory'}</button>
      ${canCoterie ? `<button type="button" data-act="create-coterie" ${busy || done('coterie') ? 'disabled' : ''}><i class="fa-solid fa-people-group"></i> ${done('coterie') ? 'Coterie created' : 'Create as Coterie'}</button>` : ''}
      <button type="button" data-act="regenerate" ${busy}><i class="fa-solid fa-dice"></i> Try a different one</button>
      <button type="button" data-act="discard">Discard</button>
    </div>
  </section>`
}

export function drawLore (app) {
  const ls = app.st.lore
  if (ls.kind === 'organization' && !ls.prepared) ls.kind = 'location' // 0.40.0: organizations are the Register's
  const configured = isConfigured()
  const subtypes = SUBTYPES[ls.kind]
  const where = coteriesList()
  const disabled = ls.busy ? 'disabled' : ''
  const options = (list, selected, any) => `<option value="">${any}</option>${list.map(([v, l]) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(l)}</option>`).join('')}`
  return `
    ${configured ? '' : '<p class="vtm-forge-warn"><i class="fa-solid fa-triangle-exclamation"></i> Set up the AI connection first. <button type="button" data-tab="connection">Open Connection</button></p>'}
    <section class="vtm-forge-card">
      <div class="vtm-forge-modes">${Object.entries(LORE_KINDS).filter(([id]) => id !== 'organization').map(([id, label]) => `<button type="button" class="vtm-forge-mode ${ls.kind === id ? 'active' : ''}" data-lore-kind="${id}" ${disabled}><i class="fa-solid ${KIND_ICON[id]}"></i> ${label}</button>`).join('')}</div>
      <p class="vtm-forge-quiet">Organizations and coteries are made in the Register: <button type="button" data-lore-register>Generate organization</button> (it can also write the long journal and make a coterie). Organization journals you made here before can be adopted there.</p>
      <label class="vtm-forge-label">Describe what you need</label>
      <textarea name="request" rows="4" placeholder="${esc(PLACEHOLDER[ls.kind])}" ${disabled}>${esc(ls.request)}</textarea>
      <div class="vtm-forge-row">
        ${subtypes.length ? `<label class="vtm-forge-inline">Kind <select name="subtype" ${disabled}>${options(subtypes.map(t => [t, t[0].toUpperCase() + t.slice(1)]), ls.subtype, 'Any')}</select></label>` : ''}
        ${where.length ? `<label class="vtm-forge-inline">Centered on <select name="coterieId" ${disabled}>${options(where.map(c => [c.id, c.name]), ls.coterieId, 'Nobody in particular')}</select></label>` : ''}
      </div>
      ${attachRow(ls, !!ls.busy)}
      <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="generate" ${ls.busy || !configured ? 'disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i> ${ls.prepared ? 'Start over' : 'Generate'}</button></div>
      ${ls.busy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(ls.busy)}</p>` : ''}
      ${ls.error ? `<p class="vtm-forge-error">${esc(ls.error)}</p>` : ''}
    </section>
    ${ls.prepared ? preview(ls) : ''}`
}

// ------------------------------------------------------------------ behaviour

async function run (app, label, work) {
  const ls = app.st.lore
  ls.busy = label
  ls.error = ''
  await app.draw()
  try {
    await work()
  } catch (err) {
    console.error(`${MODULE_ID} |`, err)
    ls.error = err.message
  }
  ls.busy = ''
  await app.draw()
}

/** A name the world already has, or nearly (0.31.0). */
const clashes = spec => {
  try { return nameClashes(spec.name, nameRegistry()) } catch (err) { console.warn(`${MODULE_ID} | name check`, err); return [] }
}

const placeName = ls => coteriesList().find(c => c.id === ls.coterieId)?.name ?? ''

export function bindLore (app, root, on, val) {
  const ls = app.st.lore

  const keep = () => {
    for (const f of ['request', 'subtype', 'coterieId']) {
      const v = val(f)
      if (v !== undefined) ls[f] = v
    }
  }
  const redraw = () => {
    keep()
    return app.draw()
  }
  const meta = () => ({ prompt: ls.prompt, model: getConnection().model, place: ls.place })

  bindAttach(ls, on, redraw)

  on('[data-lore-register]', () => {
    const rs = app.st.register
    rs.view = 'orgs'
    rs.selected = ''
    rs.gen = { mode: 'new', orgId: '', request: ls.request ?? '', place: '', detail: 'standard', steer: '', rename: false, busy: '', error: '', note: '', draft: null, rows: [], history: [], dup: null, dropped: [] }
    app.st.tab = 'register'
    app.draw({ resetScroll: true })
  })
  on('[data-lore-kind]', (e, n) => {
    keep()
    ls.kind = n.dataset.loreKind
    ls.subtype = ''
    reset(ls)
    redraw()
  })

  const generate = () => {
    keep()
    if (!ls.request.trim()) {
      ls.error = 'Describe what you need first.'
      return redraw()
    }
    return run(app, `Writing the ${LORE_KINDS[ls.kind].toLowerCase()}…`, async () => {
      const c = getConnection()
      const { text: context } = await requestContext({ about: [ls.request, LORE_KINDS[ls.kind], ls.subtype].filter(Boolean).join('\n'), place: coterieBlock(ls.coterieId), notes: c.notes })
      const user = buildLoreRequest({ request: ls.request, subtype: ls.subtype, context })
      const messages = [{ role: 'system', content: loreSystemPrompt(ls.kind) }, { role: 'user', content: withAttachments(user, ls.attachments) }]
      const reply = await chat(messages, { area: 'forge.lore' })
      const prepared = normalizeLore(extractJson(reply), ls.kind)
      reset(ls)
      ls.prepared = prepared
      ls.clashes = clashes(prepared)
      ls.history = [...messages, { role: 'assistant', content: reply }]
      ls.prompt = ls.request
      ls.place = placeName(ls)
    })
  }
  on('[data-act="generate"]', generate)
  on('[data-act="regenerate"]', generate)

  on('[data-act="revise"]', () => {
    keep()
    const instruction = val('revise')?.trim()
    if (!instruction) {
      ls.error = 'Say what to change first.'
      return redraw()
    }
    return run(app, 'Revising…', () => patchRun(buildPatchRevision(instruction, 'the lore above'), buildRevision(instruction, 'the lore above')))
  })
  on('[data-act="deepen"]', () => {
    keep()
    return run(app, 'Deepening…', () => patchRun(buildDeepen(ls.kind)))
  })

/**
   * 0.31.0: a revision or a Deepen pass comes back as only the fields that change, merged into what is
   * on screen. If the first draft can't be read back, the old full revision is used instead.
   */
  async function patchRun (patchAsk, fullAsk) {
    const base = lastJson(ls.history, extractJson)
    if (!base && fullAsk) {
      const messages = [...ls.history, { role: 'user', content: fullAsk }]
      const reply = await chat(messages, { area: 'forge.lore' })
      ls.prepared = normalizeLore(extractJson(reply), ls.kind)
      ls.history = [...messages, { role: 'assistant', content: reply }]
      ls.note = ''
    } else {
      if (!base) throw new Error("Couldn't read back the draft to add to. Try a different one.")
      const reply = await chat([...ls.history, { role: 'user', content: patchAsk }], { area: 'forge.lore' })
      const { merged, fields } = applyPatch(base, extractJson(reply))
      ls.prepared = normalizeLore(merged, ls.kind)
      ls.history = compactHistory(ls.history, merged)
      ls.note = changedLine(fields)
    }
    ls.clashes = clashes(ls.prepared)
    ls.results = [] // the content changed, so earlier "created" marks no longer apply
  }

  on('[data-act="create-journal"]', () => run(app, 'Creating the journal…', async () => {
    const journal = await createLoreJournal(ls.prepared, meta())
    if (ls.results.some(r => r.key === 'memory')) await markLoreSavedToMemory(journal)
    ls.results.push({ key: 'journal', text: `Journal "${journal.name}" created in the Forge Lore folder (GM only).`, action: 'open-journal', id: journal.id })
  }))
  on('[data-act="save-memory"]', () => run(app, 'Saving to the Chronicle Memory…', async () => {
    await saveLoreToMemory(ls.prepared)
    const journalId = ls.results.find(r => r.key === 'journal')?.id
    if (journalId) await markLoreSavedToMemory(game.journal.get(journalId))
    ls.results.push({ key: 'memory', text: 'Saved a compact summary to the Chronicle Memory as a new section — names and one clipped clause per entry, not the full write-up. Edit or switch it off in the Memory tab.' })
  }))
  on('[data-act="create-coterie"]', () => run(app, 'Creating the coterie…', async () => {
    const coterie = await createCoterieFromLore(ls.prepared)
    ls.results.push({ key: 'coterie', text: `Coterie "${coterie.name}" created with its Domain & Politics filled in. Add members and set who can see it in Coteries.`, action: 'open-coterie', id: coterie.id })
  }))

  on('[data-act="open-journal"]', (e, n) => game.journal.get(n.dataset.id)?.sheet.render(true))
  on('[data-act="open-coterie"]', (e, n) => game.coteries?.openCoterie(n.dataset.id))
  on('[data-act="discard"]', () => {
    reset(ls)
    redraw()
  })
}
