/**
 * VtM Chronicle Suite — Co-Storyteller: a panel of waiting cards
 *
 * The City tab's "Port to the Forge" and the Prep tab's "Make the missing
 * documents" both put out a stack of cards outside any conversation. This
 * draws them (with the window's own card()) and binds Apply, Dismiss, Apply
 * all and Dismiss all. Nothing is written until a card is applied.
 */

import { applyCard } from './apply.js'
import { cardFromForm } from './cards.js'
import { escapeHtml as esc } from './markdown.js'
import { MODULE_ID } from './store.js'

const L = (k, data) => (data ? game.i18n.format(`${MODULE_ID}.${k}`, data) : game.i18n.localize(`${MODULE_ID}.${k}`))

/** The panel for `cards` (only the pending ones show). `ref` keys the panel ('city', 'prep'). */
export function panelHtml (app, cards, ref, { busy = false } = {}) {
  const pending = cards.filter(c => c.status === 'pending')
  if (!pending.length) return ''
  return `<div class="vtm-cost-waiting" data-panel="${ref}"><div class="vtm-cost-row"><h3><i class="fa-solid fa-layer-group"></i> ${esc(L('City.Waiting', { n: pending.length }))}</h3><span class="vtm-cost-grow"></span><button type="button" class="vtm-cost-btn vtm-cost-primary" data-panelall="${ref}" ${busy ? 'disabled' : ''}><i class="fa-solid fa-check-double"></i> ${L('City.ApplyAll')}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-paneldismiss="${ref}">${L('City.DismissAll')}</button></div>${pending.map(c => `${c.link?.label ? `<p class="vtm-cost-quiet vtm-cost-for">${esc(L('City.For', { name: c.link.label }))}</p>` : ''}${app.card(c, ref)}`).join('')}</div>`
}

/**
 * Bind the panel. `state` holds { cards, busy, note }; `redraw()` draws the window; `after(card)` runs after each card
 * is applied (to save a draft, say).
 */
export function bindPanel (app, ref, state, { redraw, after = async () => {} }) {
  const root = app.root?.querySelector(`[data-panel="${ref}"]`)
  if (!root) return
  const on = (sel, fn) => root.querySelectorAll(sel).forEach(n => n.addEventListener('click', e => fn(e, n)))
  const find = id => state.cards.find(c => c.id === String(id).split(':')[1])
  const readCard = (el, c) => {
    const values = {}
    el.querySelectorAll('[data-f]').forEach(f => { values[f.dataset.f] = f.value })
    return cardFromForm(c, values)
  }
  const keepAll = () => root.querySelectorAll('[data-card]').forEach(el => { const c = find(el.dataset.card); if (c) c.data = readCard(el, c).data })
  root.querySelectorAll('[data-f]').forEach(f => f.addEventListener('change', () => { const el = f.closest('[data-card]'); const c = find(el.dataset.card); if (c) c.data = readCard(el, c).data }))
  const apply = async c => {
    c.applying = true
    c.error = ''
    try {
      c.result = await applyCard(c)
      c.status = 'applied'
      await after(c)
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      c.error = err.message
    }
    c.applying = false
  }
  on('[data-apply]', async (e, n) => {
    const c = find(n.dataset.apply)
    if (!c || c.applying) return
    c.data = readCard(n.closest('[data-card]'), c).data
    await apply(c)
    if (c.status === 'applied') game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('success')
    redraw()
  })
  on('[data-dismiss]', (e, n) => { const c = find(n.dataset.dismiss); if (c) c.status = 'dismissed'; redraw() })
  on('[data-paneldismiss]', () => { keepAll(); for (const c of state.cards) if (c.status === 'pending') c.status = 'dismissed'; redraw() })
  on('[data-panelall]', async () => {
    keepAll()
    const list = state.cards.filter(c => c.status === 'pending')
    let i = 0
    for (const c of list) {
      state.busy = L('City.Applying', { i: ++i, n: list.length })
      redraw()
      await apply(c)
    }
    state.busy = ''
    const failed = list.filter(c => c.status === 'pending').length
    state.note = failed ? L('City.ApplyFailed', { n: failed }) : L('City.ApplyDone', { n: list.length })
    redraw()
  })
}
