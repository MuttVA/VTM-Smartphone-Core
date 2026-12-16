/**
 * Nightfeed: the "Nightfeed account" window and the button that opens it
 * from a character sheet.
 *
 * The window asks the Storyteller how a character's account is set up:
 * whether they're on Nightfeed at all, a free-text note ("a private finsta,
 * 300 followers, moody casino photos") and how much post history to write.
 * It opens by itself when the GM makes an SPC by hand (unless they switched
 * that off), and from the moon button in any character sheet's title bar.
 * The work itself (AI or built-in) is done by feed.js through onSubmit.
 */

import { normalizeSetup, NOTES_MAX } from './history.js'

const MODULE_ID = 'vtm-chronicle-phone-feed'
const L = (key, data) => data ? game.i18n.format(`${MODULE_ID}.${key}`, data) : game.i18n.localize(`${MODULE_ID}.${key}`)
const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

/** What the form holds right now. */
function readForm (form) {
  const el = form?.elements
  if (!el) return null
  return {
    setup: normalizeSetup({ mode: el.mode?.value, notes: el.notes?.value, history: el.history?.value }),
    dontAsk: !!el.dontAsk?.checked
  }
}

function content ({ actor, setup, status, fresh, aiReady }) {
  const s = normalizeSetup(setup)
  const mode = (id, icon) => `<label class="nf-setup-mode"><input type="radio" name="mode" value="${id}" ${s.mode === id ? 'checked' : ''}><span><i class="${icon}"></i> ${L(`Setup.Mode.${id}`)}</span></label>`
  const sizes = ['none', 'few', 'some', 'lots'].map(id => `<option value="${id}" ${s.history === id ? 'selected' : ''}>${L(`Setup.History.${id}`)}</option>`).join('')
  const statusLine = status?.social === 'none'
    ? `<i class="fa-solid fa-user-slash"></i> ${L('Setup.Status.None')}`
    : status?.handle
      ? `<i class="fa-solid fa-circle-check"></i> ${L('Setup.Status.Has', { handle: esc(status.handle), followers: esc(status.followers), posts: esc(status.posts) })}`
      : `<i class="fa-regular fa-circle"></i> ${L('Setup.Status.New')}`
  return `<div class="nf-setup">
    <header class="nf-setup-head">
      <span class="nf-setup-logo"><i class="fa-solid fa-moon"></i></span>
      <div><strong>${esc(actor.name)}</strong><small>${statusLine}</small></div>
    </header>
    <div class="nf-setup-modes" role="radiogroup" aria-label="${L('Setup.ModeLabel')}">
      ${mode('auto', 'fa-solid fa-wand-magic-sparkles')}
      ${mode('yes', 'fa-solid fa-user-check')}
      ${mode('none', 'fa-solid fa-user-slash')}
    </div>
    <label class="nf-setup-field"><span>${L('Setup.NotesLabel')}</span>
      <textarea name="notes" rows="5" maxlength="${NOTES_MAX}" placeholder="${esc(L('Setup.NotesPlaceholder'))}">${esc(s.notes)}</textarea>
    </label>
    <label class="nf-setup-field nf-setup-inline"><span><i class="fa-solid fa-clock-rotate-left"></i> ${L('Setup.HistoryLabel')}</span>
      <select name="history">${sizes}</select>
    </label>
    <p class="nf-setup-hint"><i class="fa-solid ${aiReady ? 'fa-circle-info' : 'fa-triangle-exclamation'}"></i> ${L(aiReady ? 'Setup.HintAi' : 'Setup.HintNoAi')}</p>
    ${fresh ? `<label class="nf-setup-check"><input type="checkbox" name="dontAsk"> ${L('Setup.DontAsk')}</label>` : ''}
  </div>`
}

/**
 * Opens the window for one Actor.
 * @param {object} opts
 * @param {Actor} opts.actor
 * @param {object} [opts.setup] - what was chosen last time
 * @param {object} [opts.status] - {social, handle, followers, posts} of their current account
 * @param {boolean} [opts.fresh] - opened because the GM just made this SPC
 * @param {boolean} [opts.aiReady] - the Forge's AI can write it
 * @param {(choice: {setup: object, dontAsk: boolean, historyOnly: boolean}) => any} opts.onSubmit
 */
export async function openSetupWindow ({ actor, setup = null, status = null, fresh = false, aiReady = false, onSubmit }) {
  const Dialog = foundry.applications?.api?.DialogV2
  if (!Dialog || !actor) return null
  const hasAccount = !!status?.handle && status.social !== 'none'
  const choose = historyOnly => (event, button) => {
    const read = readForm(button.form)
    return read ? { ...read, historyOnly } : null
  }
  const buttons = [
    { action: 'skip', label: L(fresh ? 'Setup.Skip' : 'Setup.Cancel'), icon: 'fa-solid fa-xmark', callback: (event, button) => (fresh && button.form?.elements?.dontAsk?.checked ? { dontAsk: true, skipped: true } : null) },
    ...(hasAccount ? [{ action: 'history', label: L('Setup.HistoryOnly'), icon: 'fa-solid fa-clock-rotate-left', callback: choose(true) }] : []),
    { action: 'go', label: L(hasAccount ? 'Setup.Rewrite' : 'Setup.Go'), icon: 'fa-solid fa-moon', default: true, callback: choose(false) }
  ]
  let choice = null
  try {
    choice = await Dialog.wait({
      window: { title: L('Setup.Title'), icon: 'fa-solid fa-moon' },
      classes: ['nf-setup-app', 'vtmc-window'],
      position: { width: 440 },
      content: content({ actor, setup, status, fresh, aiReady }),
      buttons,
      rejectClose: false
    })
  } catch (err) {
    return null
  }
  if (!choice) return null
  return onSubmit?.(choice)
}

/**
 * Puts a moon button in a character sheet's title bar (GM only), once per
 * window. Called from the render hook of every Actor sheet.
 */
export function addSheetButton (app, element, onClick) {
  if (!game.user.isGM) return
  const actor = app?.document ?? app?.actor
  if (!actor || actor.documentName !== 'Actor' || actor.type === 'group') return
  if (actor.flags?.['vtm-chronicle-core']?.keptOut) return // Core 0.9.0: kept out of the Chronicle
  const root = element instanceof HTMLElement ? element : element?.[0]
  const header = app.window?.header ?? root?.querySelector?.('.window-header') ?? root?.closest?.('.application')?.querySelector('.window-header')
  if (!header || header.querySelector('.nf-sheet-btn')) return
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = 'header-control icon fa-solid fa-moon nf-sheet-btn'
  btn.dataset.tooltip = L('Setup.SheetButton')
  btn.setAttribute('aria-label', L('Setup.SheetButton'))
  btn.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    onClick(actor)
  })
  const anchor = header.querySelector('[data-action="toggleControls"], [data-action="close"]')
  if (anchor) header.insertBefore(btn, anchor)
  else header.appendChild(btn)
}
