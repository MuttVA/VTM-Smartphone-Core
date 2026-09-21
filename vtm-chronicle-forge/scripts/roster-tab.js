/**
 * VtM Chronicle Suite — Forge: the Roster tab
 *
 * Every SPC in the world (Forge-made first) and every item the Forge has made,
 * one click from the sheet, with "make more" for groups of identical SPCs.
 * Also where the compendium index can be rescanned after adding a pack.
 */

import { MODULE_ID } from './ai.js'
import { makeCopies } from './build-spc.js'
import { resetIndex } from './packs.js'
import { SPC_TYPES } from './spec-spc.js'
import { ITEM_KINDS } from './spec-item.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

export const newRosterState = () => ({ filter: '', copyFor: '', copyCount: 3, note: '' })

const generated = doc => !!doc.getFlag(MODULE_ID, 'generated')

export function drawRoster (app) {
  const rs = app.st.roster
  const q = rs.filter.trim().toLowerCase()
  const spcs = game.actors.filter(a => a.type === 'spc' && (!q || a.name.toLowerCase().includes(q)))
    .sort((a, b) => (generated(b) ? 1 : 0) - (generated(a) ? 1 : 0) || a.name.localeCompare(b.name))
  const items = game.items.filter(i => generated(i) && (!q || i.name.toLowerCase().includes(q)))
    .sort((a, b) => a.name.localeCompare(b.name))

  return `<section class="vtm-forge-card">
    <div class="vtm-forge-row"><input type="text" name="filter" value="${esc(rs.filter)}" placeholder="Search…"><span class="vtm-forge-quiet">${spcs.length} SPC${spcs.length === 1 ? '' : 's'} · ${items.length} item${items.length === 1 ? '' : 's'}</span>
      <button type="button" data-act="rescan" title="Re-read every compendium (after adding or removing a pack)"><i class="fa-solid fa-rotate"></i> Rescan compendiums</button></div>
    ${rs.note ? `<p class="vtm-forge-status">${esc(rs.note)}</p>` : ''}
    <h4>SPCs</h4>
    <ul class="vtm-forge-roster">${spcs.map(a => `<li class="vtm-forge-npc">
        <img src="${esc(a.img)}" alt="">
        <div class="vtm-forge-npc-text"><strong>${esc(a.name)}</strong><small>${esc(SPC_TYPES[a.system?.spcType] ?? 'SPC')}${generated(a) ? ' · <span class="vtm-forge-ai">Forge</span>' : ''}</small></div>
        <button type="button" data-act="open-actor" data-id="${a.id}" title="Open the sheet"><i class="fa-solid fa-file-lines"></i></button>
        <button type="button" data-act="copy-toggle" data-id="${a.id}" title="Make more of this SPC"><i class="fa-solid fa-clone"></i></button>
      </li>${rs.copyFor === a.id ? `<li class="vtm-forge-copyform"><label class="vtm-forge-inline">Make <input type="number" name="copyCount" min="1" max="50" value="${rs.copyCount}"> more of ${esc(a.name)}</label><button type="button" class="vtm-forge-primary" data-act="copy-go" data-id="${a.id}"><i class="fa-solid fa-clone"></i> Make copies</button><button type="button" data-act="copy-toggle" data-id="${a.id}">Cancel</button></li>` : ''}`).join('') || '<li class="vtm-forge-quiet">No SPCs yet.</li>'}</ul>
    <h4>Items made by the Forge</h4>
    <ul class="vtm-forge-roster">${items.map(i => `<li class="vtm-forge-npc">
        <img src="${esc(i.img)}" alt="">
        <div class="vtm-forge-npc-text"><strong>${esc(i.name)}</strong><small>${esc(ITEM_KINDS[i.getFlag(MODULE_ID, 'kind')] ?? i.type)}</small></div>
        <button type="button" data-act="open-item" data-id="${i.id}" title="Open the item"><i class="fa-solid fa-file-lines"></i></button>
      </li>`).join('') || '<li class="vtm-forge-quiet">Nothing yet.</li>'}</ul>
  </section>`
}

export function bindRoster (app, root, on, val) {
  const rs = app.st.roster
  const redraw = () => app.draw()

  on('[data-act="open-actor"]', (e, n) => game.actors.get(n.dataset.id)?.sheet.render(true))
  on('[data-act="open-item"]', (e, n) => game.items.get(n.dataset.id)?.sheet.render(true))
  on('[data-act="copy-toggle"]', (e, n) => {
    rs.copyFor = rs.copyFor === n.dataset.id ? '' : n.dataset.id
    redraw()
  })
  on('[data-act="copy-go"]', async (e, n) => {
    const actor = game.actors.get(n.dataset.id)
    const count = Math.max(1, Math.floor(Number(val('copyCount'))) || 1)
    rs.copyCount = count
    try {
      const made = await makeCopies(actor, count, { numberFirst: true })
      rs.note = `Made ${made.length} more of ${actor.name.replace(/\s+\d+$/, '')}: ${made.map(m => m.name).join(', ')}.`
      rs.copyFor = ''
    } catch (err) {
      rs.note = `Couldn't make copies: ${err.message}`
    }
    redraw()
  })
  on('[data-act="rescan"]', () => {
    resetIndex()
    rs.note = 'Compendiums will be re-read the next time something is generated.'
    redraw()
  })
  on('[name="filter"]', (e, n) => {
    rs.filter = n.value
    redraw().then?.(() => root.querySelector('[name="filter"]')?.focus())
  }, 'change')
}
