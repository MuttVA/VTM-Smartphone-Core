/**
 * VtM Chronicle Suite — Forge: the "Phone & city" fold-out and the Phone setup window (0.62.0)
 *
 * The fold-out sits under the Twitter one on the Create tab (SPC) and the Profile tab. It holds
 * the plan from a blueprint's `phone` block (see phone-plan.js): a number, caller ID, who has them
 * saved, map pins, Airbnb places and a Tinder profile. When the actor is created, phone-world.js
 * carries it out. The Phone setup window does the same for a character that already exists
 * (Roster button, api.phoneSetup), and holds the Undo.
 */

import { MODULE_ID } from './ai.js'
import { newPhone, phoneChosen, phoneLines, phoneSummary, phoneBlock, readPhoneBlock, dropPhoneEntry, PHONE_EXAMPLE } from './phone-plan.js'
import { phoneAppsOn, anyPhoneAppOn, applyPhone, undoPhone, phoneSetupOf } from './phone-world.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const APP_ICON = { calls: 'fa-solid fa-phone', contacts: 'fa-solid fa-address-book', places: 'fa-solid fa-map-location-dot', map: 'fa-solid fa-map-location-dot', airbnb: 'fa-brands fa-airbnb', tinder: 'fa-solid fa-fire-flame-curved' }
const APP_NAME = { calls: 'Calls', contacts: 'Contacts', map: 'Nocturne Maps', airbnb: 'Airbnb', tinder: 'Tinder' }

export { newPhone }

/** The plan to carry out, cleaned (the number checked, empty parts dropped), or null. */
export const phonePlanOf = state => readPhoneBlock(phoneBlock(state ?? newPhone())).plan

/** The fold-out's inside: number + caller ID, the list of what will happen, the JSON box. */
function panelBody (ph, { busy = false } = {}) {
  const dis = busy ? 'disabled' : ''
  const on = phoneAppsOn()
  const offList = Object.entries(on).filter(([, v]) => !v).map(([k]) => APP_NAME[k])
  const rows = phoneLines(ph).filter(l => l.app !== 'calls').map(l => `<li><i class="${APP_ICON[l.app]}"></i> ${esc(l.text)} <button type="button" class="vtm-forge-quiet-btn" data-ph-drop="${l.app}" data-i="${l.i ?? ''}" title="Leave this out" ${dis}>×</button></li>`).join('')
  const json = ph.jsonDraft ?? JSON.stringify(phoneBlockRest(ph), null, 2)
  return `<p class="vtm-forge-hint">What the phone apps know about them the moment they're created. Only what is here is set up: nothing is invented, and nothing is texted, rung or sent to a player. Undo it from the Roster's phone button.${offList.length ? ` <span class="vtm-forge-quiet">Off in this world: ${esc(offList.join(', '))} (those parts are skipped).</span>` : ''}</p>
    <div class="vtm-forge-row vtm-forge-phone-calls">
      <label class="vtm-forge-inline"><i class="fa-solid fa-phone"></i> Number <input type="text" data-ph-number value="${esc(ph.number)}" placeholder="(702) 555-0142" maxlength="20" ${dis}></label>
      <label class="vtm-forge-inline"><input type="checkbox" data-ph-hide ${ph.hideCallerId ? 'checked' : ''} ${dis}> No caller ID</label>
      <span class="vtm-forge-quiet">Blank: Calls hands them a number as usual.</span>
    </div>
    ${rows ? `<ul class="vtm-forge-phone-list">${rows}</ul>` : '<p class="vtm-forge-quiet">No contacts, pins, Airbnb places or Tinder profile yet. Add them in the JSON below, or import a blueprint with a "phone" block.</p>'}
    <details class="vtm-forge-phone-json" data-ph-json-fold ${ph.jsonOpen ? 'open' : ''}>
      <summary>Edit contacts, map pins, Airbnb and Tinder as JSON</summary>
      <textarea data-ph-json rows="10" spellcheck="false" ${dis}>${esc(json)}</textarea>
      ${ph.jsonError ? `<p class="vtm-forge-error">${esc(ph.jsonError)}</p>` : ''}
      <div class="vtm-forge-row"><button type="button" data-ph-json-apply ${dis}><i class="fa-solid fa-check"></i> Use this</button><button type="button" data-ph-example ${dis}><i class="fa-solid fa-lightbulb"></i> Show an example</button><span class="vtm-forge-quiet">The keys are in the Forge's docs/character-blueprint.md, under "phone".</span></div>
    </details>`
}

/** The JSON box holds everything but the number and caller ID (those have their own fields). */
function phoneBlockRest (ph) {
  const b = phoneBlock({ ...ph, number: '', hideCallerId: false })
  return { contacts: b.contacts ?? [], places: b.places ?? [], airbnb: b.airbnb ?? [], tinder: b.tinder ?? null }
}

/** The Create/Profile fold-out, or '' when none of the five apps is on. */
export function phonePanel (ph, opts = {}) {
  if (!anyPhoneAppOn()) return ''
  return `<details class="vtm-forge-brief vtm-forge-phone" data-ph-fold ${ph.open ? 'open' : ''}>
    <summary><i class="fa-solid fa-mobile-screen-button"></i> Phone &amp; city <span class="vtm-forge-quiet">${esc(phoneChosen(ph) ? phoneSummary(ph) : 'optional: their number, who has them saved, map pins, Airbnb places, a Tinder profile')}</span></summary>
    ${panelBody(ph, opts)}
  </details>`
}

/** Wire the fold-out (or the window's copy of it). `get` returns the plan being edited. */
export function bindPhone (get, on, redraw) {
  on('[data-ph-fold]', (e, n) => { get().open = n.open }, 'toggle')
  on('[data-ph-json-fold]', (e, n) => { get().jsonOpen = n.open }, 'toggle')
  on('[data-ph-number]', (e, n) => { get().number = n.value }, 'input')
  on('[data-ph-hide]', (e, n) => { get().hideCallerId = n.checked }, 'change')
  on('[data-ph-json]', (e, n) => { get().jsonDraft = n.value }, 'input')
  on('[data-ph-drop]', (e, n) => {
    const ph = get()
    dropPhoneEntry(ph, n.dataset.phDrop, n.dataset.i)
    ph.jsonDraft = null
    redraw()
  })
  on('[data-ph-example]', () => {
    const ph = get()
    const { number, hideCallerId, ...rest } = PHONE_EXAMPLE
    ph.jsonDraft = JSON.stringify(rest, null, 2)
    ph.jsonOpen = true
    ph.jsonError = ''
    redraw()
  })
  on('[data-ph-json-apply]', () => {
    const ph = get()
    const text = String(ph.jsonDraft ?? '').trim()
    let raw
    try { raw = text ? JSON.parse(text) : {} } catch (err) {
      ph.jsonError = `That isn't valid JSON: ${err.message}`
      return redraw()
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { ph.jsonError = 'Give one { … } object with contacts, places, airbnb and tinder.'; return redraw() }
    const warnings = []
    const { plan } = readPhoneBlock({ ...raw, number: ph.number || undefined, hideCallerId: ph.hideCallerId }, warnings)
    const p = plan ?? newPhone()
    Object.assign(ph, { contacts: p.contacts, places: p.places, airbnb: p.airbnb, tinder: p.tinder, jsonDraft: null, jsonError: warnings.join(' ') })
    redraw()
  })
}

/** The list of what a setup did, for the Create card, the Profile results and the window. */
export function phoneDoneHtml (lines) {
  if (!lines?.length) return ''
  return `<ul class="vtm-forge-phone-done">${lines.map(l => `<li class="${l.ok ? '' : 'is-skipped'}"><i class="${l.ok ? 'fa-solid fa-circle-check' : 'fa-solid fa-circle-exclamation'}"></i> <i class="${APP_ICON[l.app] ?? 'fa-solid fa-mobile'}"></i> ${esc(l.text)}</li>`).join('')}</ul>`
}

/** One sentence for the Profile tab's results list. */
export function phoneDoneText (lines) {
  const ok = lines.filter(l => l.ok).length
  const skipped = lines.length - ok
  return `Phone & city: ${ok} set up${skipped ? `, ${skipped} skipped` : ''}. ${lines.map(l => l.text).join(' ')}`
}

/**
 * Carry out a tab's plan on a just-made actor; never throws (a failed setup must not lose the actor).
 * Returns the lines, or [] when the tab had no plan.
 */
export async function setupNewActor (actor, ph, { coterieId = '' } = {}) {
  const warnings = []
  const plan = readPhoneBlock(phoneBlock(ph ?? newPhone()), warnings).plan
  if (!actor || !plan) return []
  try {
    const { lines } = await applyPhone(actor, plan, { coterieId })
    return [...lines, ...warnings.map(text => ({ ok: false, app: 'calls', text }))]
  } catch (err) {
    console.error(`${MODULE_ID} | phone setup`, err)
    return [{ ok: false, app: 'calls', text: `The phone setup stopped: ${err.message}` }]
  }
}

// ------------------------------------------------------------ the window

const { ApplicationV2 } = foundry.applications.api
const open = new Map()

/** Open (or bring forward) the Phone setup window for an actor. */
export function openPhoneSetup (actor) {
  if (!game.user.isGM) return ui.notifications.warn('Only the Storyteller can set up phones.')
  if (!actor) return null
  let app = open.get(actor.id)
  if (!app) {
    app = new PhoneSetupApp(actor)
    open.set(actor.id, app)
  }
  app.render(true)
  return app
}

class PhoneSetupApp extends ApplicationV2 {
  constructor (actor) {
    super({ id: `vtm-forge-phone-${actor.id}` })
    this.actor = actor
    const last = phoneSetupOf(actor)
    this.ph = { ...newPhone(), ...(last?.plan ?? {}), open: true }
    this.busy = ''
    this.note = ''
    this.error = ''
  }

  static DEFAULT_OPTIONS = {
    classes: ['vtmc-window', 'vtm-forge-phone-window'],
    tag: 'div',
    window: { title: 'Phone setup', icon: 'fa-solid fa-mobile-screen-button', resizable: true },
    position: { width: 560, height: 640 }
  }

  get title () { return `Phone & city: ${this.actor.name}` }

  async _renderHTML () {
    const last = phoneSetupOf(this.actor)
    const when = last?.at ? new Date(last.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
    return `<div class="vtm-forge-root vtm-forge-phone-body">
      ${anyPhoneAppOn() ? '' : '<p class="vtm-forge-error">None of Calls, Contacts, Nocturne Maps, Airbnb or Tinder is on in this world.</p>'}
      ${panelBody(this.ph, { busy: !!this.busy })}
      <div class="vtm-forge-row">
        <button type="button" class="vtm-forge-primary" data-act="ph-run" ${this.busy || !phoneChosen(this.ph) ? 'disabled' : ''}><i class="fa-solid fa-mobile-screen-button"></i> ${last ? 'Set up again' : 'Set up'}</button>
        ${last ? `<button type="button" data-act="ph-undo" ${this.busy ? 'disabled' : ''} title="Take back the number, saved contacts, pins, Airbnb places and Tinder profile the Forge set up"><i class="fa-solid fa-rotate-left"></i> Undo the setup</button>` : ''}
        ${this.busy ? `<span class="vtm-forge-quiet"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(this.busy)}</span>` : ''}
      </div>
      <p class="vtm-forge-quiet">Setting up again keeps what is already there and adds the rest.</p>
      ${this.error ? `<p class="vtm-forge-error">${esc(this.error)}</p>` : ''}
      ${this.note ? `<p class="vtm-forge-hint">${esc(this.note)}</p>` : ''}
      ${last?.done?.length ? `<h4>Last setup${when ? `, ${esc(when)}` : ''}</h4>${phoneDoneHtml(last.done)}` : ''}
    </div>`
  }

  _replaceHTML (result, content) {
    content.innerHTML = result
    const on = (sel, fn, ev = 'click') => content.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(e, n)))
    const redraw = () => this.render()
    bindPhone(() => this.ph, on, redraw)
    on('[data-act="ph-run"]', () => this.work('Setting up the phone apps…', async () => {
      const plan = phonePlanOf(this.ph)
      if (!plan) throw new Error('There is nothing to set up yet.')
      const { lines } = await applyPhone(this.actor, plan)
      const ok = lines.filter(l => l.ok).length
      this.note = `Done: ${ok} of ${lines.length} set up.`
    }))
    on('[data-act="ph-undo"]', () => this.work('Taking the setup back…', async () => {
      const undone = await undoPhone(this.actor)
      this.note = undone.length ? `Undone: ${undone.join(', ')}.` : 'Nothing was left to undo.'
    }))
  }

  async work (label, fn) {
    this.busy = label
    this.error = ''
    this.note = ''
    await this.render()
    try { await fn() } catch (err) {
      console.error(`${MODULE_ID} | phone setup`, err)
      this.error = err.message
    }
    this.busy = ''
    await this.render()
  }

  _onClose (options) {
    open.delete(this.actor.id)
    super._onClose?.(options)
  }
}
