/**
 * Holdings: the haven side of a place (the Haven Manager).
 *
 * For any place someone sleeps in: who sleeps there, the haven's own merits and flaws, what it's
 * like, and the owners' private notes. The owners edit it on the place's page; the Storyteller in the
 * place editor. A coterie's haven is the one the Coteries app shows as the coterie's Haven.
 */

import { HAVEN_TRAIT_NAMES, havenSecurity, effectiveHaven, UPGRADES, shortUsd } from './rules.js'
import { esc, sleeperChoices } from './store.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const dots = (n) => (n ? '●'.repeat(n) : '')

const SEC_ICON = { shutters: 'fa-solid fa-sun', security: 'fa-solid fa-video', postern: 'fa-solid fa-door-open', watchmen: 'fa-solid fa-user-shield' }
const SEC_ON = { shutters: 'Sealed', security: 'Armed', postern: 'Ready', watchmen: 'Awake' }
const SEC_OFF = { shutters: 'Not sealed', security: 'None', postern: 'No way out', watchmen: 'Nobody' }

/** One Home-app tile: an icon, a name and its state; lit when on. */
function tile (icon, name, state, { on = false, cls = '', wide = false, attrs = '' } = {}) {
  const tag = attrs ? 'button' : 'div'
  return `<${tag} class="hx-tile${on ? ' on' : ''}${wide ? ' hx-tile-wide' : ''}${attrs ? ' is-tap' : ''} ${cls}"${attrs}><span class="hx-tile-ic"><i class="${icon}"></i></span><span class="hx-tile-text"><strong>${name}</strong><span>${state}</span></span></${tag}>`
}

/**
 * The haven panel as people read it, laid out like a smart-home app: who's home, then tiles for
 * the locks and the haven's merits and flaws, then what it's like. `canEdit` shows the Edit button.
 */
export function havenViewHtml (p, { canEdit = false, showNotes = true, upgradable = [], asked = [] } = {}) {
  const sleepers = p.sleepers.map(id => game.actors.get(id)).filter(Boolean)
  const came = p.comes ?? []
  const sec = havenSecurity(p)
  const level = effectiveHaven(p)
  const traitTile = (t, fromSheet) => tile(t.kind === 'flaw' ? 'fa-solid fa-triangle-exclamation' : 'fa-solid fa-star', esc(t.name),
    `${t.dots ? `<b class="hx-tile-dots">${dots(t.dots)}</b> ` : ''}${fromSheet ? 'On the sheet' : t.kind === 'flaw' ? 'Flaw' : 'Merit'}`,
    { on: t.kind !== 'flaw', cls: t.kind === 'flaw' ? 'is-flaw' : 'is-merit' })
  const traits = [...came.map(c => ({ ...c, kind: c.kind === 'flaw' ? 'flaw' : 'merit' })).map(t => traitTile(t, true)), ...p.traits.map(t => traitTile(t, false))]
  const notes = [...came, ...p.traits].filter(t => t.note)
  return `<section class="hx-home">
    <div class="hx-home-bg"${p.img ? ` style="background-image:url('${esc(p.img)}')"` : ''}></div>
    <div class="hx-home-head">
      <span class="hx-home-title"><strong>Haven</strong><span>${esc(sec.word)}</span></span>
      ${canEdit ? '<button class="hx-home-edit" data-hx="havenEdit" aria-label="Edit the haven"><i class="fa-solid fa-ellipsis"></i></button>' : ''}
    </div>
    <div class="hx-home-who">
      ${sleepers.length ? `<span class="hx-home-faces">${sleepers.slice(0, 5).map(a => `<span class="hx-face"${a.img ? ` style="background-image:url('${esc(a.img)}')"` : ''}>${a.img ? '' : esc((a.name ?? '?').slice(0, 1))}</span>`).join('')}</span>
        <span class="hx-home-names"><strong>${sleepers.length === 1 ? `${esc(sleepers[0].name)} sleeps here` : `${sleepers.length} sleep here`}</strong><span>${esc(sleepers.map(a => a.name).join(', '))}</span></span>`
        : `<span class="hx-face hx-face-none"><i class="fa-solid fa-bed"></i></span><span class="hx-home-names"><strong>Nobody sleeps here</strong><span>${canEdit ? 'Tap ••• to say who does.' : 'Not yet.'}</span></span>`}
    </div>
    <div class="hx-home-k">Security</div>
    <div class="hx-tiles">
      ${tile('fa-solid fa-house-chimney-window', 'Haven', level ? `<b class="hx-tile-dots">${dots(level)}</b>${p.damaged ? ' · down a dot' : ''}` : 'No dots', { on: level > 0, cls: p.damaged ? 'is-flaw' : '' })}
      ${sec.items.map(i => {
        // a dark lock you can buy: tap it to ask for that upgrade (0.4.0)
        const canAsk = !i.on && canEdit && upgradable.includes(i.id)
        const pending = !i.on && asked.includes(i.id)
        const state = i.on ? SEC_ON[i.id] ?? 'On' : pending ? 'Asked for' : canAsk ? `<b>Add · ${shortUsd(UPGRADES[i.id]?.cost ?? 0)}</b>` : SEC_OFF[i.id] ?? 'Off'
        return tile(SEC_ICON[i.id] ?? 'fa-solid fa-lock', esc(i.label), state, { on: i.on, cls: pending ? 'is-pending' : '', attrs: canAsk && !pending ? ` data-hx="upgrade" data-id="${esc(p.id)}" data-up="${esc(i.id)}" title="Ask for this upgrade"` : '' })
      }).join('')}
    </div>
    ${traits.length ? `<div class="hx-home-k">Merits and flaws</div><div class="hx-tiles">${traits.join('')}</div>` : ''}
    ${p.havenText ? `<div class="hx-home-card"><span class="hx-home-card-k"><i class="fa-solid fa-moon"></i> What it's like</span><p>${esc(p.havenText)}</p></div>` : ''}
    ${notes.length ? `<div class="hx-home-card"><span class="hx-home-card-k"><i class="fa-solid fa-circle-info"></i> What they mean here</span>${notes.map(t => `<p><b>${esc(t.name)}</b> ${esc(t.note)}</p>`).join('')}</div>` : ''}
    ${showNotes && p.ownerNotes ? `<div class="hx-home-card hx-home-notes"><span class="hx-home-card-k"><i class="fa-solid fa-lock"></i> Private notes</span><p>${esc(p.ownerNotes)}</p></div>` : ''}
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
  const choices = gm ? chronicleActors().filter(a => a.type !== 'group' && (a.hasPlayerOwner || p.sleepers.includes(a.id))) : sleeperChoices(p)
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
