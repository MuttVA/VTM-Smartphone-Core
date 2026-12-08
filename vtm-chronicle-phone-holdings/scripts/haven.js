/**
 * Holdings: the haven side of a place (the Haven Manager).
 *
 * For any place someone sleeps in: who sleeps there, the haven's own merits and flaws, what it's
 * like, and the owners' private notes. The owners edit it on the place's page; the Storyteller in the
 * place editor. A coterie's haven is the one the Coteries app shows as the coterie's Haven.
 */

import { HAVEN_TRAIT_NAMES } from './rules.js'
import { esc, sleeperChoices } from './store.js'

const dots = (n) => (n ? '●'.repeat(n) : '')

function actorChip (a) {
  return `<span class="hx-sleeper"><span class="hx-sleeper-img"${a.img ? ` style="background-image:url('${esc(a.img)}')"` : ''}>${a.img ? '' : esc((a.name ?? '?').slice(0, 1))}</span>${esc(a.name)}</span>`
}

/** The haven panel as people read it. `canEdit` shows the Edit button. */
export function havenViewHtml (p, { canEdit = false, showNotes = true } = {}) {
  const sleepers = p.sleepers.map(id => game.actors.get(id)).filter(Boolean)
  const traits = p.traits
  const came = p.comes ?? []
  const empty = !sleepers.length && !traits.length && !came.length && !p.havenText && !(showNotes && p.ownerNotes)
  return `<section class="hx-haven">
    <div class="hx-haven-head"><span><i class="fa-solid fa-house-chimney-window"></i> The haven</span>
      ${canEdit ? '<button class="hx-btn hx-btn-sm" data-hx="havenEdit"><i class="fa-solid fa-pen"></i> Edit</button>' : ''}</div>
    ${empty ? `<p class="hx-hint">Nothing written yet.${canEdit ? ' Say who sleeps here, what it\'s like, and its merits and flaws.' : ''}</p>` : ''}
    ${sleepers.length ? `<div class="hx-haven-k">Who sleeps here</div><div class="hx-sleepers">${sleepers.map(actorChip).join('')}</div>` : ''}
    ${p.havenText ? `<p class="hx-haven-text">${esc(p.havenText)}</p>` : ''}
    ${traits.length || came.length ? `<div class="hx-haven-k">Merits and flaws</div><div class="hx-traits">
      ${came.map(c => `<div class="hx-trait hx-trait-${c.kind === 'flaw' ? 'flaw' : 'merit'}"><span class="hx-trait-name">${esc(c.name)}</span><span class="hx-trait-dots">${dots(c.dots)}</span><span class="hx-trait-tag" title="Came with the place; it's on the sheet">Sheet</span>${c.note ? `<span class="hx-trait-note">${esc(c.note)}</span>` : ''}</div>`).join('')}
      ${traits.map(t => `<div class="hx-trait hx-trait-${t.kind}"><span class="hx-trait-name">${esc(t.name)}</span><span class="hx-trait-dots">${dots(t.dots)}</span><span class="hx-trait-tag">${t.kind === 'flaw' ? 'Flaw' : 'Merit'}</span>${t.note ? `<span class="hx-trait-note">${esc(t.note)}</span>` : ''}</div>`).join('')}
    </div>` : ''}
    ${showNotes && p.ownerNotes ? `<div class="hx-haven-k"><i class="fa-solid fa-lock"></i> Private notes</div><p class="hx-haven-text hx-haven-notes">${esc(p.ownerNotes)}</p>` : ''}
  </section>`
}

export function traitRow (t = { kind: 'merit', name: '', dots: 1, note: '', id: '' }) {
  return `<div class="hx-trait-edit" data-trait data-id="${esc(t.id ?? '')}">
    <div class="hx-trait-edit-top">
      <input type="text" data-tf="name" list="hx-haven-names" value="${esc(t.name)}" placeholder="Name, e.g. Postern">
      <button type="button" class="hx-icon-btn hx-icon-sm" data-trait-drop aria-label="Remove"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="hx-trait-edit-mid">
      <select data-tf="kind"><option value="merit"${t.kind !== 'flaw' ? ' selected' : ''}>Merit</option><option value="flaw"${t.kind === 'flaw' ? ' selected' : ''}>Flaw</option></select>
      <select data-tf="dots">${[0, 1, 2, 3, 4, 5].map(n => `<option value="${n}"${Number(t.dots) === n ? ' selected' : ''}>${n ? `${n} dot${n === 1 ? '' : 's'}` : 'No dots'}</option>`).join('')}</select>
    </div>
    <input type="text" data-tf="note" value="${esc(t.note)}" placeholder="What it means here (optional)">
  </div>`
}

/** The haven fields as a form (owners and the Storyteller use the same one). */
export function havenEditHtml (p, { gm = false } = {}) {
  const choices = gm ? game.actors.filter(a => a.type !== 'group' && (a.hasPlayerOwner || p.sleepers.includes(a.id))) : sleeperChoices(p)
  return `<div class="hx-haven-form" data-haven-form>
    <span class="hx-ed-lbl">Who sleeps here</span>
    <div class="hx-sleepers hx-sleepers-pick">${choices.length ? choices.map(a => `<label class="hx-sleeper hx-sleeper-opt${p.sleepers.includes(a.id) ? ' on' : ''}"><input type="checkbox" data-sleeper="${esc(a.id)}" ${p.sleepers.includes(a.id) ? 'checked' : ''}><span class="hx-sleeper-img"${a.img ? ` style="background-image:url('${esc(a.img)}')"` : ''}></span>${esc(a.name)}</label>`).join('') : '<span class="hx-hint">No one to pick.</span>'}</div>
    <label class="hx-field"><span>What it's like</span><textarea data-hf="havenText" rows="3" placeholder="Two rooms over the laundromat, blackout foil on the windows, a mattress in the bathtub…">${esc(p.havenText)}</textarea></label>
    <span class="hx-ed-lbl">Merits and flaws</span>
    ${(p.comes ?? []).length ? `<p class="hx-hint">Came with it (already on the sheet): ${(p.comes).map(c => `${esc(c.name)} ${dots(c.dots)}`).join(', ')}</p>` : ''}
    <datalist id="hx-haven-names">${HAVEN_TRAIT_NAMES.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="hx-traits-edit">${p.traits.map(traitRow).join('')}</div>
    <button type="button" class="hx-btn hx-btn-sm" data-trait-add><i class="fa-solid fa-plus"></i> Add a merit or flaw</button>
    <label class="hx-field"><span><i class="fa-solid fa-lock"></i> Private notes (the owners${gm ? ' and you' : ' and the Storyteller'} see them)</span><textarea data-hf="ownerNotes" rows="3" placeholder="Spare key under the third brick. The neighbor in 4B owes us.">${esc(p.ownerNotes)}</textarea></label>
  </div>`
}

/** Read the haven form inside `root` into a patch for setHaven. */
export function readHavenForm (root) {
  const form = root.querySelector('[data-haven-form]')
  if (!form) return null
  return {
    sleepers: [...form.querySelectorAll('[data-sleeper]')].filter(x => x.checked).map(x => x.dataset.sleeper),
    havenText: form.querySelector('[data-hf="havenText"]')?.value ?? '',
    ownerNotes: form.querySelector('[data-hf="ownerNotes"]')?.value ?? '',
    traits: [...form.querySelectorAll('[data-trait]')].map(row => ({
      id: row.dataset.id || undefined,
      kind: row.querySelector('[data-tf="kind"]').value,
      name: row.querySelector('[data-tf="name"]').value,
      dots: Number(row.querySelector('[data-tf="dots"]').value) || 0,
      note: row.querySelector('[data-tf="note"]').value
    })).filter(t => t.name.trim())
  }
}

/** Wire the add / remove / pick controls of a haven form (no redraws). */
export function bindHavenForm (root) {
  const form = root.querySelector('[data-haven-form]')
  if (!form || form.dataset.bound) return
  form.dataset.bound = '1'
  form.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-trait-add]')) { ev.preventDefault(); form.querySelector('.hx-traits-edit').insertAdjacentHTML('beforeend', traitRow()); form.querySelector('.hx-traits-edit [data-trait]:last-child [data-tf="name"]')?.focus(); return }
    const drop = ev.target.closest('[data-trait-drop]')
    if (drop) { ev.preventDefault(); drop.closest('[data-trait]')?.remove() }
  })
  form.addEventListener('change', (ev) => {
    const box = ev.target.closest('[data-sleeper]')
    if (box) box.closest('label')?.classList.toggle('on', box.checked)
  })
}
