/**
 * VtM Chronicle Suite — Forge: the Summarize tab
 *
 * Adds an EXISTING character (a PC, an established SPC like Mack) to the
 * Chronicle Memory as a compact summary — paste a backstory, an exported
 * character sheet, or attach a file, and the AI compresses it faithfully
 * (it never invents; see prompts-charsum.js). Unlike every other generator,
 * this one writes only to Memory: no actor or journal is created.
 */

import { MODULE_ID, chat, extractJson, getConnection, isConfigured } from './ai.js'
import { getSections, addSection, updateSection } from './memory.js'
import { requestContext } from './context.js'
import { charSummarySystemPrompt, buildCharSummaryRequest } from './prompts-charsum.js'
import { buildRevision } from './prompts.js'
import { normalizeCharSummary } from './spec-charsum.js'
import { withAttachments } from './attachments.js'
import { attachRow, bindAttach } from './attach-ui.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')

const PLACEHOLDER = "Paste their backstory, session notes — anything that describes who they are. Or attach a file below instead, including a Foundry actor's own \"Export Data\" .json file directly."

export function newCharSumState () {
  return { request: '', attachments: [], busy: '', error: '', history: [], prepared: null, note: '' }
}

const reset = cs => {
  cs.prepared = null
  cs.history = []
  cs.error = ''
}

/** A Chronicle Memory section already covering this character, if one exists (by exact title match). */
const findExisting = name => getSections().find(sec => sec.title.toLowerCase() === `character: ${name}`.toLowerCase())

// ------------------------------------------------------------------- drawing

function preview (cs) {
  const s = cs.prepared
  const busy = cs.busy ? 'disabled' : ''
  const existing = findExisting(s.name)
  return `<section class="vtm-forge-card vtm-forge-preview">
    <div class="vtm-forge-head"><div class="vtm-forge-headtext"><h3>${esc(s.name)}</h3></div></div>
    <div class="vtm-forge-book">${paragraphs(s.summary)}</div>
    ${existing ? `<p class="vtm-forge-hint"><i class="fa-solid fa-circle-info"></i> "${esc(existing.title)}" already exists in the Chronicle Memory — saving will update it in place, not create a duplicate.</p>` : ''}
    <div class="vtm-forge-refine"><label class="vtm-forge-label"><i class="fa-solid fa-wand-magic-sparkles"></i> Not quite right?</label>
      <p class="vtm-forge-hint">Describe the change in plain words — everything else stays the same.</p>
      <div class="vtm-forge-row"><input type="text" name="revise" placeholder="e.g. add that she's the Prince's informant, trim the mortal years" ${busy}><button type="button" data-act="revise" ${busy}><i class="fa-solid fa-pen-to-square"></i> Revise</button></div></div>
    <div class="vtm-forge-row vtm-forge-actions">
      <button type="button" class="vtm-forge-primary" data-act="save-memory" ${busy}><i class="fa-solid fa-brain"></i> ${existing ? 'Update in Memory' : 'Add to Memory'}</button>
      <button type="button" data-act="regenerate" ${busy}><i class="fa-solid fa-dice"></i> Try again</button>
      <button type="button" data-act="discard">Discard</button>
    </div>
    ${cs.note ? `<p class="vtm-forge-status">${esc(cs.note)}</p>` : ''}
  </section>`
}

export function drawCharSum (app) {
  const cs = app.st.charsum
  const configured = isConfigured()
  const disabled = cs.busy ? 'disabled' : ''
  return `
    ${configured ? '' : '<p class="vtm-forge-warn"><i class="fa-solid fa-triangle-exclamation"></i> Set up the AI connection first. <button type="button" data-tab="connection">Open Connection</button></p>'}
    <section class="vtm-forge-card">
      <p class="vtm-forge-hint">Add an existing character — a PC, an established SPC like Mack — to the Chronicle Memory as a compact summary. This compresses what you give it faithfully: it never invents new history, relationships or secrets, only condenses what's actually in the material.</p>
      <label class="vtm-forge-label">Their material</label>
      <textarea name="request" rows="8" placeholder="${esc(PLACEHOLDER)}" ${disabled}>${esc(cs.request)}</textarea>
      ${attachRow(cs, !!cs.busy)}
      <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="generate" ${cs.busy || !configured ? 'disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i> ${cs.prepared ? 'Start over' : 'Summarize'}</button></div>
      ${cs.busy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(cs.busy)}</p>` : ''}
      ${cs.error ? `<p class="vtm-forge-error">${esc(cs.error)}</p>` : ''}
    </section>
    ${cs.prepared ? preview(cs) : ''}`
}

// ------------------------------------------------------------------ behaviour

async function run (app, label, work) {
  const cs = app.st.charsum
  cs.busy = label
  cs.error = ''
  await app.draw()
  try {
    await work()
  } catch (err) {
    console.error(`${MODULE_ID} |`, err)
    cs.error = err.message
  }
  cs.busy = ''
  await app.draw()
}

export function bindCharSum (app, root, on, val) {
  const cs = app.st.charsum
  const keep = () => { const v = val('request'); if (v !== undefined) cs.request = v }
  const redraw = () => {
    keep()
    return app.draw()
  }

  bindAttach(cs, on, redraw)

  const generate = () => {
    keep()
    if (!cs.request.trim() && !cs.attachments.length) {
      cs.error = 'Paste their backstory or sheet, or attach a file, first.'
      return redraw()
    }
    return run(app, 'Reading and summarizing…', async () => {
      const { text: context } = await requestContext({ about: cs.request.slice(0, 4000) })
      const user = buildCharSummaryRequest({ text: cs.request, context })
      const messages = [{ role: 'system', content: charSummarySystemPrompt() }, { role: 'user', content: withAttachments(user, cs.attachments) }]
      const reply = await chat(messages, { area: 'forge.charsum' })
      reset(cs)
      cs.prepared = normalizeCharSummary(extractJson(reply))
      cs.history = [...messages, { role: 'assistant', content: reply }]
      cs.note = ''
    })
  }
  on('[data-act="generate"]', generate)
  on('[data-act="regenerate"]', generate)

  on('[data-act="revise"]', () => {
    keep()
    const instruction = val('revise')?.trim()
    if (!instruction) {
      cs.error = 'Say what to change first.'
      return redraw()
    }
    return run(app, 'Revising…', async () => {
      const messages = [...cs.history, { role: 'user', content: buildRevision(instruction, 'the character summary above') }]
      const reply = await chat(messages, { area: 'forge.charsum' })
      cs.prepared = normalizeCharSummary(extractJson(reply))
      cs.history = [...messages, { role: 'assistant', content: reply }]
    })
  })

  on('[data-act="save-memory"]', () => run(app, 'Saving to the Chronicle Memory…', async () => {
    const s = cs.prepared
    const title = `Character: ${s.name}`
    const existing = findExisting(s.name)
    if (existing) {
      await updateSection(existing.id, { text: s.summary })
      cs.note = `Updated the existing "${existing.title}" section in the Chronicle Memory.`
    } else {
      const page = await addSection(title)
      await updateSection(page.id, { text: s.summary })
      cs.note = `Added "${title}" to the Chronicle Memory. Edit or switch it off any time in the Memory tab.`
    }
  }))

  on('[data-act="discard"]', () => {
    reset(cs)
    redraw()
  })
}
