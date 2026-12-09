/**
 * VtM Chronicle Suite — Forge: the Co-GM tab
 *
 * A running chat thread for live play, not a generate/preview/create flow:
 * the Storyteller asks anything, the reply streams in as plain prose, and
 * each answer carries two actions — Save to Memory (files it as a new
 * Chronicle Memory section) and Turn into NPC (hands it to Create's SPC
 * generator, the same handoff Profile's cast list already uses). No table
 * state (tokens/combat/HP) is gathered — this chronicle rarely uses combat,
 * and Chronicle Memory plus the conversation itself is context enough.
 */

import { MODULE_ID, chat, getConnection, isConfigured } from './ai.js'
import { coteriesList, coterieBlock, addSection, updateSection } from './memory.js'
import { requestContext, followUpContext } from './context.js'
import { presentNames } from './cast-world.js'
import { tableSnapshot } from './table-world.js'
import { tableText, tableChanges, TABLE_PARTS, TABLE_DEFAULTS } from './table.js'
import { cogmSystemPrompt, buildCoGmRequest } from './prompts-cogm.js'
import { startSpc } from './create-tab.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).map(t => t.trim()).filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('')

const PLACEHOLDER = 'e.g. What would Sylas do if the coterie confronted him about the ledger right now?'

export function newCoGmState () {
  return { history: [], message: '', coterieId: '', busy: '', error: '', streamingReply: '', notes: [], table: { ...TABLE_DEFAULTS }, lastTable: '', showTable: false }
}

const options = (list, selected, any) => `${any ? `<option value="">${any}</option>` : ''}${list.map(([v, l]) => `<option value="${esc(v)}" ${String(selected) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}`

function bubble (entry, i) {
  if (entry.role !== 'assistant') {
    return `<div class="vtm-forge-cogm-msg vtm-forge-cogm-user"><strong>You</strong><p>${esc(entry.display ?? entry.content)}</p></div>`
  }
  return `<div class="vtm-forge-cogm-msg vtm-forge-cogm-assistant">
    <strong>Co-GM</strong>
    <div class="vtm-forge-book">${paragraphs(entry.content)}</div>
    <div class="vtm-forge-row vtm-forge-cogm-actions">
      <button type="button" data-act="cogm-save-memory" data-idx="${i}" ${entry.saved ? 'disabled' : ''}><i class="fa-solid fa-brain"></i> ${entry.saved ? 'Saved to Memory' : 'Save to Memory'}</button>
      <button type="button" data-act="cogm-to-npc" data-idx="${i}"><i class="fa-solid fa-user-secret"></i> Turn into NPC</button>
    </div>
  </div>`
}

export function drawCoGm (app) {
  const cs = app.st.cogm
  const configured = isConfigured()
  const where = coteriesList()
  const thread = cs.history.map(bubble).join('')
  const streaming = cs.busy && cs.streamingReply
    ? `<div class="vtm-forge-cogm-msg vtm-forge-cogm-assistant vtm-forge-streaming"><strong>Co-GM <i class="fa-solid fa-spinner fa-spin vtm-forge-quiet"></i></strong><div class="vtm-forge-book">${paragraphs(cs.streamingReply)}</div></div>`
    : ''

  return `
    ${configured ? '' : '<p class="vtm-forge-warn"><i class="fa-solid fa-triangle-exclamation"></i> Set up the AI connection first. <button type="button" data-tab="connection">Open Connection</button></p>'}
    <section class="vtm-forge-card">
      <p class="vtm-forge-hint">Ask anything useful during play — a quick NPC, a rules ruling, a complication, a line of dialogue. Answers stay consistent with your Chronicle Memory. This is a running conversation: follow-up questions remember what you already asked.</p>
      ${tablePanel(app)}
      ${where.length ? `<label class="vtm-forge-inline">Where <select name="coterieId" ${cs.history.length ? 'disabled title="Set before the first question — start a New Conversation to change it"' : ''}>${options(where.map(c => [c.id, c.name]), cs.coterieId, 'Anywhere')}</select></label>` : ''}
    </section>
    <section class="vtm-forge-card vtm-forge-cogm-thread">
      ${thread || streaming ? `${thread}${streaming}` : '<p class="vtm-forge-quiet">Nothing asked yet.</p>'}
    </section>
    <section class="vtm-forge-card">
      <textarea name="message" rows="2" placeholder="${esc(PLACEHOLDER)}" ${cs.busy ? 'disabled' : ''}>${esc(cs.message)}</textarea>
      <div class="vtm-forge-row">
        <button type="button" class="vtm-forge-primary" data-act="cogm-ask" ${cs.busy || !configured ? 'disabled' : ''}><i class="fa-solid fa-paper-plane"></i> Ask</button>
        ${cs.history.length ? `<button type="button" data-act="cogm-new" ${cs.busy ? 'disabled' : ''}>New Conversation</button>` : ''}
      </div>
      ${cs.busy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(cs.busy)}</p>` : ''}
      ${cs.error ? `<p class="vtm-forge-error">${esc(cs.error)}</p>` : ''}
    </section>`
}

/** The table text for the next message, with the parts the GM chose. */
function tableNow (app) {
  const cs = app.st.cogm
  try {
    return tableText(tableSnapshot({ coterieId: cs.coterieId, sessionJournalId: app.st.session?.journalId ?? '', parts: cs.table }), cs.table)
  } catch (err) {
    console.warn(`${MODULE_ID} | table`, err)
    return ''
  }
}

function tablePanel (app) {
  const cs = app.st.cogm
  const preview = cs.showTable ? tableNow(app) : ''
  return `<details class="vtm-forge-table" ${cs.showTable ? 'open' : ''}><summary><i class="fa-solid fa-eye"></i> What the Co-GM sees at the table</summary>
    <p class="vtm-forge-quiet">Read fresh with every question: after the first, only what changed is sent. Leave out a part with its box.</p>
    <div class="vtm-forge-checks">${TABLE_PARTS.map(([k, label]) => `<label class="vtm-forge-check"><input type="checkbox" data-table="${k}" ${cs.table[k] ? 'checked' : ''}> ${esc(label)}</label>`).join('')}</div>
    ${cs.showTable ? `<pre class="vtm-forge-trial">${esc(preview || '(nothing to see yet: no calendar, scene, stage, players\' characters or chat)')}</pre>` : ''}
  </details>`
}

// ------------------------------------------------------------------ behaviour

async function run (app, work) {
  const cs = app.st.cogm
  cs.busy = 'Thinking it through…'
  cs.error = ''
  cs.streamingReply = ''
  await app.draw()
  try {
    await work()
  } catch (err) {
    console.error(`${MODULE_ID} |`, err)
    cs.error = err.message
  }
  cs.busy = ''
  cs.streamingReply = ''
  await app.draw()
}

export function bindCoGm (app, root, on, val) {
  const cs = app.st.cogm
  const redraw = () => app.draw()

  const keep = () => {
    const m = val('message')
    if (m !== undefined) cs.message = m
    const c = val('coterieId')
    if (c !== undefined) cs.coterieId = c
  }

  on('[name="coterieId"]', () => keep(), 'change')

  const ask = () => {
    keep()
    const message = cs.message.trim()
    if (!message) {
      cs.error = 'Ask something first.'
      return redraw()
    }
    return run(app, async () => {
      const isFirst = cs.history.length === 0
      // The first message carries the world; each later one carries only what newly bears on it
      // (passages not sent before), so a long conversation stays consistent without resending everything
      cs.sentKeys ??= new Set()
      // the people on the scene you're looking at come along (once each in a conversation)
      const present = presentNames()
      const got = isFirst
        ? await requestContext({ about: message, place: coterieBlock(cs.coterieId), present, pressures: true })
        : await followUpContext({ about: [message, cs.history.filter(m => m.role === 'user').slice(-2).map(m => m.display).join('\n')].join('\n'), skip: cs.sentKeys, present, pressures: true })
      for (const k of got.keys) cs.sentKeys.add(k)
      // 0.30.0: the table as it stands; after the first message, only what changed
      const table = tableNow(app)
      const tableSend = isFirst ? table : tableChanges(cs.lastTable, table)
      cs.lastTable = table
      const content = buildCoGmRequest(message, [got.text, tableSend].filter(Boolean).join('\n\n'), { followUp: !isFirst })
      // The system prompt is resent every turn (not just the first) — cs.history only ever holds
      // user/assistant turns, so a conversation that's grown past turn 1 would otherwise lose the
      // model's instructions entirely after the opening exchange.
      const messages = [
        { role: 'system', content: cogmSystemPrompt() },
        ...cs.history.map(({ display, saved, ...m }) => m),
        { role: 'user', content }
      ]
      cs.history.push({ role: 'user', content, display: message })
      cs.message = ''

      const progress = text => {
        cs.streamingReply = text
        const line = app.root?.querySelector('.vtm-forge-status')
        if (line) line.lastChild.textContent = ` Thinking it through… (${text.length.toLocaleString()} characters so far)`
      }
      const reply = await chat(messages, { json: false, stream: true, timeout: 120000, onProgress: progress, area: 'forge.cogm' })
      cs.history.push({ role: 'assistant', content: reply, saved: false })
    })
  }
  on('[data-act="cogm-ask"]', ask)

  on('[data-table]', (e, n) => {
    keep()
    cs.table = { ...cs.table, [n.dataset.table]: n.checked }
    redraw()
  }, 'change')
  root.querySelector('.vtm-forge-table')?.addEventListener('toggle', e => {
    if (cs.showTable === e.target.open) return
    keep()
    cs.showTable = e.target.open
    redraw()
  })

  on('[data-act="cogm-new"]', () => {
    cs.history = []
    cs.sentKeys = new Set()
    cs.lastTable = ''
    cs.error = ''
    redraw()
  })

  on('[data-act="cogm-save-memory"]', async (e, n) => {
    const entry = cs.history[Number(n.dataset.idx)]
    if (!entry || entry.role !== 'assistant') return
    const question = cs.history[Number(n.dataset.idx) - 1]?.display ?? 'Co-GM note'
    const title = `Co-GM: ${question.length > 60 ? `${question.slice(0, 60)}…` : question}`
    const page = await addSection(title)
    await updateSection(page.id, { text: entry.content })
    entry.saved = true
    redraw()
  })

  on('[data-act="cogm-to-npc"]', (e, n) => {
    const entry = cs.history[Number(n.dataset.idx)]
    if (!entry || entry.role !== 'assistant') return
    startSpc(app.st.create, { request: entry.content, coterieId: cs.coterieId })
    app.st.tab = 'create'
    app.draw({ resetScroll: true })
  })
}
