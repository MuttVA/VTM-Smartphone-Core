/**
 * VtM Chronicle Suite — Forge: the Hooks tab
 *
 * Quick Storyteller inspiration — hooks, encounters and scenes grounded in
 * the Chronicle Memory. Not a generate/preview/create flow like Create or
 * Lore: there's nothing to build, just a batch of short ideas to read, run,
 * or (one click) keep by saving the good ones into Memory. "Give me more"
 * appends to what's already shown rather than replacing it, since the point
 * is picking through options, not committing to one.
 */

import { MODULE_ID, chat, extractJson, getConnection, isConfigured } from './ai.js'
import { coteriesList, coterieBlock } from './memory.js'
import { requestContext } from './context.js'
import { encounterSystemPrompt, buildEncounterRequest, buildMoreEncountersRequest } from './prompts-encounter.js'
import { ENCOUNTER_KINDS, normalizeEncounterBatch, encounterRequestText, summarizeEncounterItem } from './spec-encounter.js'
import { addThread } from './register-world.js'
import { saveEncounterItemToMemory } from './build-encounter.js'
import { startSession } from './session-tab.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

const KIND_ICON = { hook: 'fa-link', encounter: 'fa-bolt', scene: 'fa-masks-theater' }
const MAX_SHOWN = 12

export function newEncounterState () {
  return { request: '', coterieId: '', busy: '', error: '', history: [], items: [] }
}

// ------------------------------------------------------------------- drawing

function itemCard (it, disabled) {
  return `<div class="vtm-forge-feature" data-uid="${esc(it.uid)}">
    <strong><i class="fa-solid ${KIND_ICON[it.kind]}"></i> ${esc(ENCOUNTER_KINDS[it.kind])}: ${esc(it.title)}</strong>
    ${it.location ? `<p class="vtm-forge-quiet"><i class="fa-solid fa-location-dot"></i> ${esc(it.location)}</p>` : ''}
    ${it.pitch ? `<p class="vtm-forge-summary">${esc(it.pitch)}</p>` : ''}
    ${it.setup ? `<p>${esc(it.setup)}</p>` : ''}
    ${it.complication ? `<p><strong>Complication:</strong> ${esc(it.complication)}</p>` : ''}
    ${it.tieIn ? `<p class="vtm-forge-quiet"><strong>Ties to:</strong> ${esc(it.tieIn)}</p>` : ''}
    <div class="vtm-forge-row">
      <button type="button" data-act="save-item" data-uid="${esc(it.uid)}" ${it.saved ? 'disabled' : disabled}><i class="fa-solid fa-brain"></i> ${it.saved ? 'Saved to Memory' : 'Save to Memory'}</button>
      <button type="button" data-act="keep-thread" data-uid="${esc(it.uid)}" ${it.kept ? 'disabled' : disabled} title="Keep it in the Register as a dormant thread: every request then knows it, and the AI may plant a small sign of it, until you mark it open"><i class="fa-solid fa-route"></i> ${it.kept ? 'Kept as a thread' : 'Keep as a thread'}</button>
      <button type="button" data-act="expand-item" data-uid="${esc(it.uid)}" ${disabled} title="Switches to the Session tab and writes a full outline — branches, secrets, rolls, dialogue — built around this ${esc(ENCOUNTER_KINDS[it.kind].toLowerCase())}"><i class="fa-solid fa-scroll"></i> Expand into full outline</button>
    </div>
  </div>`
}

export function drawEncounter (app) {
  const es = app.st.encounter
  const configured = isConfigured()
  const where = coteriesList()
  const disabled = es.busy ? 'disabled' : ''
  return `
    ${configured ? '' : '<p class="vtm-forge-warn"><i class="fa-solid fa-triangle-exclamation"></i> Set up the AI connection first. <button type="button" data-tab="connection">Open Connection</button></p>'}
    <section class="vtm-forge-card">
      <p class="vtm-forge-hint">Quick Storyteller inspiration grounded in your Chronicle Memory — not a prepared document. Read it, run it cold, save the ones worth keeping, or expand one into a full session.</p>
      <label class="vtm-forge-label">Describe what you need (optional)</label>
      <textarea name="request" rows="3" placeholder="e.g. something involving the Second Inquisition, or leave blank for a surprise" ${disabled}>${esc(es.request)}</textarea>
      ${where.length ? `<div class="vtm-forge-row"><label class="vtm-forge-inline">Where <select name="coterieId" ${disabled}><option value="">Anywhere</option>${where.map(c => `<option value="${esc(c.id)}" ${c.id === es.coterieId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label></div>` : ''}
      <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="generate" ${es.busy || !configured ? 'disabled' : ''}><i class="fa-solid fa-dice"></i> ${es.items.length ? 'Give me more' : 'Generate'}</button>${es.items.length ? '<button type="button" data-act="discard">Discard all</button>' : ''}</div>
      ${es.busy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(es.busy)}</p>` : ''}
      ${es.error ? `<p class="vtm-forge-error">${esc(es.error)}</p>` : ''}
    </section>
    ${es.items.length ? `<section class="vtm-forge-card vtm-forge-preview">${es.items.map(it => itemCard(it, disabled)).join('')}</section>` : ''}`
}

// ------------------------------------------------------------------ behaviour

async function run (app, label, work) {
  const es = app.st.encounter
  es.busy = label
  es.error = ''
  await app.draw()
  try {
    await work()
  } catch (err) {
    console.error(`${MODULE_ID} |`, err)
    es.error = err.message
  }
  es.busy = ''
  await app.draw()
}

export function bindEncounter (app, root, on, val) {
  const es = app.st.encounter

  const keep = () => {
    for (const f of ['request', 'coterieId']) {
      const v = val(f)
      if (v !== undefined) es[f] = v
    }
  }
  const redraw = () => {
    keep()
    return app.draw()
  }

  on('[data-act="generate"]', () => {
    keep()
    return run(app, es.items.length ? 'Dreaming up a few more…' : 'Dreaming something up…', async () => {
      const messages = es.history.length
        ? [...es.history, { role: 'user', content: buildMoreEncountersRequest() }]
        : [{ role: 'system', content: encounterSystemPrompt() }, { role: 'user', content: buildEncounterRequest({ request: es.request, context: (await requestContext({ about: es.request, place: coterieBlock(es.coterieId) })).text }) }]
      const reply = await chat(messages, { area: 'forge.encounter' })
      const batch = normalizeEncounterBatch(extractJson(reply))
      const fresh = batch.items.map(it => ({ ...it, uid: foundry.utils.randomID(), saved: false }))
      es.items = [...es.items, ...fresh].slice(-MAX_SHOWN)
      es.history = [...messages, { role: 'assistant', content: reply }]
    })
  })

  on('[data-act="save-item"]', (e, n) => {
    const item = es.items.find(it => it.uid === n.dataset.uid)
    if (!item) return
    return run(app, 'Saving to the Chronicle Memory…', async () => {
      await saveEncounterItemToMemory(item)
      item.saved = true
    })
  })

  on('[data-act="keep-thread"]', (e, n) => {
    const item = es.items.find(it => it.uid === n.dataset.uid)
    if (!item) return
    return run(app, 'Keeping it as a thread…', async () => {
      await addThread({ title: item.title, status: 'dormant', detail: summarizeEncounterItem(item).slice(0, 1500), ties: [item.location, item.tieIn].filter(Boolean), source: 'the Hooks tab' })
      item.kept = true
    })
  })

  on('[data-act="expand-item"]', (e, n) => {
    const item = es.items.find(it => it.uid === n.dataset.uid)
    if (!item) return
    startSession(app.st.session, { request: encounterRequestText(item), coterieId: es.coterieId })
    app.st.tab = 'session'
    app.draw({ resetScroll: true })
  })

  on('[data-act="discard"]', () => {
    es.items = []
    es.history = []
    es.error = ''
    redraw()
  })
}
