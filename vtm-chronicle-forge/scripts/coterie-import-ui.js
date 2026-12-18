/**
 * VtM Chronicle Suite — Forge: the Register's "Import coterie" panel (0.63.0)
 *
 * Paste or open a coterie file (or a plain write-up, which the AI sorts into
 * one without rewriting it), see everything it will make, import it in one
 * click, and Undo any earlier import. coterie-plan.js reads the file,
 * coterie-world.js writes the world.
 */

import { MODULE_ID, isConfigured } from './ai.js'
import { parseCoterieText, previewLines, GROUP_TYPES, MEMBER_KINDS, COTERIE_EXAMPLE, CHATGPT_PROMPT } from './coterie-plan.js'
import { previewOf, importCoterie, undoImport, getImports, sortWriteUp } from './coterie-world.js'
import { coteriesAvailable } from './memory.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

export const newImportState = () => ({ text: '', plan: null, warnings: [], errors: [], busy: '', error: '', note: '', result: null, sorted: false })

function planCard (imp) {
  const p = imp.plan
  let pre
  try { pre = previewOf(p) } catch (err) { console.error(`${MODULE_ID} | coterie preview`, err); return `<p class="vtm-forge-error">Couldn't read the world: ${esc(err.message)}</p>` }
  const busy = imp.busy ? 'disabled' : ''
  const rows = pre.rows.map(r => `<tr><th>${esc(r.member.name)}</th><td>${esc(r.member.role)}</td><td>${esc([r.member.clan || (r.member.kind !== 'vampire' ? MEMBER_KINDS[r.member.kind] : ''), r.member.concept].filter(Boolean).join(', '))}</td>
    <td>${r.how === 'existing' ? `<i class="fa-solid fa-link"></i> ${esc(r.actorName)}` : '<i class="fa-solid fa-user-plus"></i> New light character'}${r.note ? `<br><small>${esc(r.note)}</small>` : ''}${r.member.phone ? '<br><small><i class="fa-solid fa-mobile-screen"></i> phone setup</small>' : ''}</td></tr>`).join('')
  const texts = [['Their thing', p.thing], ['Public face', p.publicFace], ['Purpose', p.goals], ['Territory', p.territory], ['History', p.history]].filter(([, t]) => t)
  return `<section class="vtm-forge-card vtm-forge-preview">
    <div class="vtm-forge-head"><div class="vtm-forge-headtext"><h3>${esc(p.name)}</h3><small>${esc(GROUP_TYPES[p.type])}${p.aliases.length ? ` · also ${esc(p.aliases.join(', '))}` : ''}${imp.sorted ? ' · sorted by the AI from your write-up, check it' : ''}</small></div></div>
    ${p.summary ? `<p class="vtm-forge-summary">${esc(p.summary)}</p>` : ''}
    ${imp.warnings.length ? `<ul class="vtm-forge-warnlist">${imp.warnings.map(w => `<li><i class="fa-solid fa-triangle-exclamation"></i> ${esc(w)}</li>`).join('')}</ul>` : ''}
    ${texts.map(([t, x]) => `<h4>${esc(t)}</h4><p>${esc(x.length > 600 ? `${x.slice(0, 600)}…` : x)}</p>`).join('')}
    ${p.members.length ? `<h4>Members (${p.members.length})</h4><table class="vtm-forge-reg-rows"><thead><tr><th>Name</th><th>Role</th><th>What</th><th>In the world</th></tr></thead><tbody>${rows}</tbody></table>` : ''}
    <h4>Importing will</h4><ul class="vtm-forge-items">${previewLines(p, pre.rows, { coterieExists: !!pre.coterie, orgExists: !!pre.org }).map(l => `<li>${esc(l)}</li>`).join('')}</ul>
    <p class="vtm-forge-quiet">No AI, no stats, nothing sent to players. Undo takes all of it back out.</p>
    <div class="vtm-forge-row vtm-forge-actions">
      <button type="button" class="vtm-forge-primary" data-ract="imp-go" ${busy || !coteriesAvailable() ? 'disabled' : ''}><i class="fa-solid fa-people-group"></i> Import ${esc(p.name)}</button>
      <button type="button" data-ract="imp-clear" ${busy}>Discard</button>
    </div>
    ${coteriesAvailable() ? '' : '<p class="vtm-forge-warn"><i class="fa-solid fa-triangle-exclamation"></i> Turn on the Coteries module (and reload) to import a coterie.</p>'}
  </section>`
}

function resultCard (imp) {
  const r = imp.result
  return `<section class="vtm-forge-card"><h3><i class="fa-solid fa-circle-check"></i> ${esc(r.name)} is in the world</h3>
    <ul class="vtm-forge-results">${r.lines.map(l => `<li><i class="fa-solid ${l.ok ? 'fa-circle-check' : 'fa-triangle-exclamation'}"></i> ${esc(l.text)}</li>`).join('')}</ul>
    <div class="vtm-forge-row vtm-forge-actions">
      ${r.coterieId ? `<button type="button" data-ract="imp-open-coterie" data-id="${esc(r.coterieId)}"><i class="fa-solid fa-people-group"></i> Open in Coteries</button>` : ''}
      ${r.orgId ? `<button type="button" data-org="${esc(r.orgId)}"><i class="fa-solid fa-landmark"></i> Open the Register record</button>` : ''}
      <button type="button" data-imp-undo="${esc(r.id)}"><i class="fa-solid fa-rotate-left"></i> Undo this import</button>
      <button type="button" data-ract="imp-clear">Import another</button>
    </div></section>`
}

export function drawImport (rs) {
  const imp = rs.imp
  const busy = imp.busy ? 'disabled' : ''
  const past = getImports()
  return `<div class="vtm-forge-reg-writer">
    <div class="vtm-forge-row"><button type="button" data-ract="imp-back" ${busy}><i class="fa-solid fa-arrow-left"></i> Back</button><h3>Import a coterie</h3></div>
    <p class="vtm-forge-quiet">Bring a group into the world as you wrote it: the group, its thing, its history and secrets, and its members. Members already in the world are matched by name; the rest become light characters (name, portrait, story, no stats) that Revise can turn into full sheets later.</p>
    ${imp.result ? resultCard(imp) : imp.plan ? planCard(imp) : `
    <textarea data-if="text" rows="10" placeholder="Paste a coterie file (JSON), or a plain write-up of the group and its members" ${busy}>${esc(imp.text)}</textarea>
    <div class="vtm-forge-row">
      <button type="button" class="vtm-forge-primary" data-ract="imp-read" ${busy}><i class="fa-solid fa-file-import"></i> Read it</button>
      <label class="vtm-forge-inline vtm-forge-filebtn"><i class="fa-solid fa-folder-open"></i> Open a file <input type="file" data-if="file" accept=".json,.txt,.md,application/json,text/plain" hidden ${busy}></label>
      <button type="button" data-ract="imp-sort" ${busy || !isConfigured() ? 'disabled' : ''} title="For a write-up that isn't a coterie file: the AI moves your sentences into the file's fields, word for word, and invents nothing"><i class="fa-solid fa-wand-magic-sparkles"></i> Sort a write-up with AI</button>
    </div>
    <div class="vtm-forge-row">
      <button type="button" data-ract="imp-example" ${busy}><i class="fa-solid fa-file-code"></i> Show an example</button>
      <button type="button" data-ract="imp-prompt" ${busy} title="A prompt for ChatGPT or another writing tool that makes it write a coterie file"><i class="fa-solid fa-copy"></i> Copy a ChatGPT prompt</button>
    </div>`}
    ${imp.busy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(imp.busy)}</p>` : ''}
    ${imp.error ? `<p class="vtm-forge-error">${esc(imp.error)}</p>` : ''}
    ${imp.errors.length ? `<ul class="vtm-forge-warnlist">${imp.errors.map(w => `<li><i class="fa-solid fa-circle-xmark"></i> ${esc(w)}</li>`).join('')}</ul>` : ''}
    ${imp.note ? `<p class="vtm-forge-hint">${esc(imp.note)}</p>` : ''}
    ${past.length ? `<h4>Earlier imports</h4><ul class="vtm-forge-items">${past.map(r => `<li><strong>${esc(r.name)}</strong> <span class="vtm-forge-quiet">${esc(new Date(r.at).toLocaleString())}</span> <button type="button" data-imp-undo="${esc(r.id)}" ${busy}><i class="fa-solid fa-rotate-left"></i> Undo</button></li>`).join('')}</ul>` : ''}
  </div>`
}

export function bindImport (root, on, rs, redraw) {
  const imp = () => rs.imp
  const keepText = () => { const t = root.querySelector('[data-if="text"]'); if (t && imp()) imp().text = t.value }
  const run = async (label, work) => {
    const s = imp()
    if (!s || s.busy) return
    keepText()
    Object.assign(s, { busy: label, error: '', note: '' })
    redraw()
    try { await work(s) } catch (err) { console.error(`${MODULE_ID} | coterie import`, err); s.error = err.message }
    s.busy = ''
    redraw()
  }
  const take = (s, got, { sorted = false } = {}) => {
    s.errors = got.errors ?? []
    s.warnings = got.warnings ?? []
    s.plan = got.plan ?? null
    s.sorted = sorted && !!got.plan
  }

  on('[data-ract="imp-open"]', () => { rs.imp = newImportState(); rs.gen = null; rs.selected = ''; redraw() })
  on('[data-ract="imp-back"]', () => { rs.imp = null; redraw() })
  on('[data-ract="imp-clear"]', () => { const t = imp()?.text ?? ''; rs.imp = { ...newImportState(), text: imp()?.result ? '' : t }; redraw() })
  on('[data-if="text"]', keepText, 'change')
  on('[data-ract="imp-read"]', () => run('Reading…', async s => {
    if (!s.text.trim()) throw new Error('Paste a coterie file or a write-up first.')
    const got = parseCoterieText(s.text)
    if (!got.json) {
      s.errors = []
      throw new Error(got.parseError ? `That looks like JSON but can't be read (${got.parseError}). Fix it, or use Sort a write-up with AI.` : 'That isn\'t a coterie file. If it is a plain write-up, use Sort a write-up with AI.')
    }
    take(s, got)
  }))
  on('[data-if="file"]', (e, n) => {
    const file = n.files?.[0]
    if (!file) return
    run(`Reading ${file.name}…`, async s => {
      s.text = await file.text()
      const got = parseCoterieText(s.text)
      if (got.json) take(s, got)
      else s.note = `${file.name} isn't a coterie file. It is in the box; use Sort a write-up with AI if it is a write-up.`
    })
  }, 'change')
  on('[data-ract="imp-sort"]', () => run('Sorting your write-up into a coterie file (your words kept)…', async s => {
    if (!s.text.trim()) throw new Error('Paste the write-up first.')
    const got = await sortWriteUp(s.text)
    take(s, got, { sorted: true })
    if (got.json) s.text = JSON.stringify(got.json, null, 2)
  }))
  on('[data-ract="imp-example"]', () => { keepText(); imp().text = JSON.stringify(COTERIE_EXAMPLE, null, 2); imp().note = 'An example coterie file. Change it, or Read it to see what it would make.'; redraw() })
  on('[data-ract="imp-prompt"]', async () => {
    keepText()
    try { await navigator.clipboard.writeText(CHATGPT_PROMPT); imp().note = 'Copied. Paste it into ChatGPT, add your coterie at the end, then paste its answer here.' } catch { imp().text = CHATGPT_PROMPT; imp().note = 'Your clipboard is blocked, so the prompt is in the box. Copy it from there.' }
    redraw()
  })
  on('[data-ract="imp-go"]', () => run('Importing…', async s => {
    const { lines, record } = await importCoterie(s.plan, { onStep: t => { s.busy = t; redraw() } })
    s.result = { id: record.id, name: record.name, coterieId: record.made.coterieId, orgId: record.made.orgId, lines }
    s.plan = null
    ui.notifications.info(`${record.name} imported.`)
  }))
  on('[data-ract="imp-open-coterie"]', (e, n) => game.coteries?.openCoterie?.(n.dataset.id))
  on('[data-imp-undo]', (e, n) => run('Undoing…', async s => {
    const name = getImports().find(r => r.id === n.dataset.impUndo)?.name ?? 'The import'
    const done = await undoImport(n.dataset.impUndo)
    if (s.result?.id === n.dataset.impUndo) s.result = null
    s.note = done.length ? `${name} undone: ${done.join(', ')}.` : `${name} had nothing left to undo.`
  }))
}
