/**
 * VtM Chronicle Suite — Forge: item preview
 *
 * What the GM sees before powers, merits, boons or gear are created: each
 * item as it will be built, a note if something with the same name already
 * exists (so duplicates are a choice, not an accident), a Discipline picker
 * on every power, and — when several options were requested — a checkbox to
 * choose which to keep.
 */

import { ITEM_KINDS, summarizeItem } from './spec-item.js'
import { sourceLabel } from './packs.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')

function itemCard (item, hit, i, vocab, { multiple, kept }) {
  const disciplinePicker = item.kind === 'power'
    ? `<label class="vtm-forge-inline">Discipline <select data-item-discipline="${i}"><option value="">— choose —</option>${vocab.disciplines.map(d => `<option value="${esc(d.id)}" ${d.id === item.discipline ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}</select></label>`
    : ''
  const extras = item.kind === 'power'
    ? [['Duration', item.duration], ['Amalgam', item.amalgam], ['Prerequisite', item.prerequisite]].filter(([, v]) => v).map(([l, v]) => `<span><strong>${l}:</strong> ${esc(v)}</span>`).join(' ')
    : ''
  const body = item.kind === 'power' ? [item.system, item.description].filter(Boolean).join('\n\n') : item.description
  return `<div class="vtm-forge-feature vtm-forge-item">
    <div class="vtm-forge-item-head">
      ${multiple ? `<label class="vtm-forge-check" title="Keep this one"><input type="checkbox" data-keep="${i}" ${kept ? 'checked' : ''}></label>` : ''}
      <strong>${esc(item.name)}</strong> <span class="vtm-forge-kind">${ITEM_KINDS[item.kind]}</span>
      ${disciplinePicker}
    </div>
    <div class="vtm-forge-mech">${esc(summarizeItem(item, vocab))}</div>
    ${item.warnings.length ? `<ul class="vtm-forge-warnlist">${item.warnings.map(w => `<li><i class="fa-solid fa-triangle-exclamation"></i> ${esc(w)}</li>`).join('')}</ul>` : ''}
    ${hit ? `<p class="vtm-forge-dupe"><i class="fa-solid fa-circle-info"></i> Something called "${esc(hit.name)}" already exists in ${esc(sourceLabel(hit))}. Creating this adds another.</p>` : ''}
    ${item.flavor ? `<p class="vtm-forge-flavor">${esc(item.flavor)}</p>` : ''}
    ${paragraphs(body)}
    ${extras ? `<p class="vtm-forge-extras">${extras}</p>` : ''}
  </div>`
}

/**
 * @param {object[]} items      prepared item specs
 * @param {object[]} hits       existing-entry match (or null) per item
 * @param {Set<number>} kept    indexes chosen to keep
 * @param {{id, name}[]} actors actors a new item can also be added to
 */
export function itemsPreview (items, hits, vocab, { kept, actors = [], addTo = '', busy = false } = {}) {
  const multiple = items.length > 1
  const keptCount = multiple ? kept.size : items.length
  return `<section class="vtm-forge-card vtm-forge-preview">
    ${items.map((item, i) => itemCard(item, hits[i], i, vocab, { multiple, kept: kept.has(i) })).join('')}
    <div class="vtm-forge-refine"><label class="vtm-forge-label">Change something</label>
      <div class="vtm-forge-row"><input type="text" name="revise" placeholder="e.g. make it cost two Rouse checks, add a Wits + Awareness pool, raise it to level 4" ${busy ? 'disabled' : ''}><button type="button" data-act="revise" ${busy ? 'disabled' : ''}><i class="fa-solid fa-pen-to-square"></i> Revise</button></div></div>
    <div class="vtm-forge-row vtm-forge-actions">
      <label class="vtm-forge-inline">Also add to <select name="addTo"><option value="">— nobody —</option>${actors.map(a => `<option value="${esc(a.id)}" ${a.id === addTo ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <button type="button" class="vtm-forge-primary" data-act="create" ${busy || !keptCount ? 'disabled' : ''}><i class="fa-solid fa-plus"></i> Create ${multiple ? `${keptCount} selected` : 'item'}</button>
      <button type="button" data-act="regenerate" ${busy ? 'disabled' : ''}><i class="fa-solid fa-dice"></i> Try a different one</button>
      <button type="button" data-act="discard">Discard</button>
    </div>
  </section>`
}
