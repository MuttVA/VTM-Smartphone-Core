/**
 * VtM Chronicle Suite — Forge: the "attach reference material" control
 *
 * A drop-in file picker + chip list, shared by the Create, Profile and Lore
 * tabs. Attachments live on the tab's own state as `state.attachments` (an
 * array from attachments.js's readAttachment); this module only draws and
 * binds the control.
 */

import { readAttachment } from './attachments.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const words = text => text.split(/\s+/).filter(Boolean).length

function chip (a, i, busy) {
  if (a.error) {
    return `<li class="vtm-forge-chip bad" title="${esc(a.error)}"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(a.name)} <button type="button" data-detach="${i}" ${busy}><i class="fa-solid fa-xmark"></i></button></li>`
  }
  const icon = a.kind === 'image' ? 'fa-image' : a.kind === 'pdf' ? 'fa-file-pdf' : a.name.toLowerCase().endsWith('.json') ? 'fa-file-code' : 'fa-file-lines'
  const note = a.kind === 'image' ? 'image — needs a vision-capable model' : `${words(a.text).toLocaleString()} words sent as reference text${a.truncated ? ', truncated' : ''}`
  return `<li class="vtm-forge-chip" title="${esc(note)}"><i class="fa-solid ${icon}"></i> ${esc(a.name)} <span class="vtm-forge-quiet">${esc(note)}</span> <button type="button" data-detach="${i}" ${busy}><i class="fa-solid fa-xmark"></i></button></li>`
}

/** The control's HTML. `state` is the tab's own state object; it must have an `attachments` array. */
export function attachRow (state, busy = false) {
  const dis = busy ? 'disabled' : ''
  const chips = state.attachments.map((a, i) => chip(a, i, dis)).join('')
  return `<div class="vtm-forge-attach">
    <label class="vtm-forge-filepick ${busy ? 'disabled' : ''}"><i class="fa-solid fa-paperclip"></i> Attach a PDF, text, JSON or image file for reference<input type="file" name="attach" accept=".pdf,.txt,.md,.markdown,.json,image/*" multiple ${dis}></label>
    ${chips ? `<ul class="vtm-forge-chiplist">${chips}</ul>` : ''}
  </div>`
}

/** Wires the picker and the chips' remove buttons. Call once alongside the tab's other bindings. */
export function bindAttach (state, on, redraw) {
  on('[name="attach"]', async (e, n) => {
    const files = [...n.files]
    n.value = ''
    if (!files.length) return
    for (const file of files) state.attachments.push(await readAttachment(file))
    redraw()
  }, 'change')
  on('[data-detach]', (e, n) => {
    state.attachments.splice(Number(n.dataset.detach), 1)
    redraw()
  })
}
