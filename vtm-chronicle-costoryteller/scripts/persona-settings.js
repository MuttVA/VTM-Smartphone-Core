/**
 * VtM Chronicle Suite — Co-Storyteller 1.0: her settings
 *
 * One small window, opened from Configure Settings -> Co-Storyteller ("Persona and settings") or the
 * gear in the Co-Storyteller window: her name, her persona (the built-in one, Vesper, until changed),
 * Quiet table, how tools are called, and Start fresh. The persona is used by Talk and by the Session
 * Runner alike. {name} and {city} in it are filled in; {city} follows the chronicle.
 */

import { DEFAULT_NAME, DEFAULT_PERSONA } from './persona.js'
import { escapeHtml as esc } from './markdown.js'
import { MODULE_ID } from './store.js'
import { PARTS, DEFAULT_PARTS, whatIsThere, startFresh, lastArchive, restoreLast } from './reset.js'
import { goQuiet, goLoud } from './runner-world.js'
import { getConnection } from './forge-bridge.js'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api
const L = (k, data) => (data ? game.i18n.format(`${MODULE_ID}.${k}`, data) : game.i18n.localize(`${MODULE_ID}.${k}`))
const setting = (k, fallback) => { try { return game.settings.get(MODULE_ID, k) } catch { return fallback } }

export class PersonaSettingsApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-costoryteller-persona',
    classes: ['vtmc-window', 'vtm-cost-window', 'vtm-co-settings'],
    tag: 'div',
    window: { title: `${MODULE_ID}.Settings.Title`, icon: 'fa-solid fa-gear', resizable: true },
    position: { width: 720, height: 760 }
  }

  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/app.hbs` } }

  async _prepareContext () { return {} }

  async _onRender () {
    this.root = this.element.querySelector('.vtm-cost-root')
    this.draw()
  }

  draw () {
    const root = this.root
    if (!root) return
    const there = whatIsThere()
    const last = lastArchive()
    const mode = setting('toolMode', 'auto')
    const persona = setting('persona', '') || DEFAULT_PERSONA
    root.innerHTML = `<div class="vtm-cost-scroll vtm-cost-form vtm-co-settingsbody">
      <h3><i class="fa-solid fa-heart"></i> ${L('Settings.Who')}</h3>
      <label class="vtm-cost-field is-wide"><span>${L('PersonaName')}</span><input class="vtm-cost-input" type="text" name="personaName" value="${esc(setting('personaName', ''))}" placeholder="${esc(DEFAULT_NAME)}"></label>
      <label class="vtm-cost-field is-wide"><span>${L('PersonaText')}</span><textarea class="vtm-cost-input vtm-cost-persona" name="persona" rows="18">${esc(persona)}</textarea></label>
      <p class="vtm-cost-hint">${L('Settings.PersonaHint')}</p>
      <div class="vtm-cost-row"><button type="button" class="vtm-cost-btn vtm-cost-primary" data-act="save"><i class="fa-solid fa-check"></i> ${L('Save')}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="default">${L('Settings.BackToDefault')}</button></div>
      <hr>
      <label class="vtm-cost-switch"><input type="checkbox" name="quiet" ${setting('quietTable', true) ? 'checked' : ''}> <b>${L('Runner.Quiet')}</b></label>
      <p class="vtm-cost-hint">${L('Runner.QuietHint')}</p>
      <label class="vtm-cost-switch is-wrap"><input type="checkbox" name="warmStart" ${setting('warmStart', true) ? 'checked' : ''}> ${L('Runner.WarmStart')}</label>
      <label class="vtm-cost-switch is-wrap"><input type="checkbox" name="beastWatch" ${setting('beastWatch', true) ? 'checked' : ''}> ${L('Runner.BeastWatch')}</label>
      <hr>
      <details class="vtm-cost-advanced"><summary>${L('Advanced')}</summary>
        <label class="vtm-cost-field"><span>${L('ToolModeLabel')}</span><select class="vtm-cost-input" name="toolMode">${['auto', 'native', 'json'].map(m => `<option value="${m}" ${mode === m ? 'selected' : ''}>${L(`ToolMode.${m}`)}</option>`).join('')}</select></label>
        <p class="vtm-cost-hint">${L('ToolModeHint')}</p>
        <label class="vtm-cost-switch"><input type="checkbox" name="includeTable" ${setting('includeTable', true) ? 'checked' : ''}> ${L('IncludeTable')}</label>
        <p class="vtm-cost-hint">${L('ConnectionHint', { model: esc(getConnection('costoryteller.chat').model || L('NoModel')) })}</p>
      </details>
      <hr>
      <section class="vtm-cost-fresh">
        <h3><i class="fa-solid fa-broom"></i> ${L('Fresh.Title')}</h3>
        <p class="vtm-cost-hint">${L('Fresh.Hint')}</p>
        ${Object.entries(PARTS).map(([id, [, label]]) => `<label class="vtm-cost-switch"><input type="checkbox" name="fresh-${id}" ${DEFAULT_PARTS.includes(id) ? 'checked' : ''}> ${esc(label)} <span class="vtm-cost-quiet">(${there[id] ? esc(L(`Fresh.Count.${id}`, { n: there[id] })) : L('Fresh.Empty')})</span></label>`).join('')}
        <p class="vtm-cost-hint">${L('Fresh.Kept')}</p>
        <div class="vtm-cost-row"><button type="button" class="vtm-cost-btn" data-act="fresh-start"><i class="fa-solid fa-broom"></i> ${L('Fresh.Go')}</button>${last ? `<button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="fresh-restore" title="${esc(last.name)}"><i class="fa-solid fa-clock-rotate-left"></i> ${L('Fresh.Restore')}</button>` : ''}</div>
      </section>
    </div>`
    const on = (sel, fn, ev = 'click') => root.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(e, n)))
    const val = name => root.querySelector(`[name="${name}"]`)?.value ?? ''
    on('[data-act="save"]', async () => {
      const text = String(val('persona')).trim()
      await game.settings.set(MODULE_ID, 'personaName', String(val('personaName')).trim())
      // the built-in persona is stored as '' so a later update to it still reaches this world
      await game.settings.set(MODULE_ID, 'persona', text === DEFAULT_PERSONA.trim() ? '' : text)
      ui.notifications.info(L('PersonaSaved'))
      Hooks.callAll(`${MODULE_ID}.persona`)
      this.draw()
    })
    on('[data-act="default"]', () => { const t = root.querySelector('[name="persona"]'); if (t) t.value = DEFAULT_PERSONA })
    on('[name="quiet"]', async (e, n) => { await (n.checked ? goQuiet() : goLoud()); ui.notifications.info(L(n.checked ? 'Runner.QuietOn' : 'Runner.QuietOff')) }, 'change')
    on('[name="toolMode"]', async (e, n) => { await game.settings.set(MODULE_ID, 'toolMode', n.value) }, 'change')
    on('[name="includeTable"]', async (e, n) => { await game.settings.set(MODULE_ID, 'includeTable', n.checked) }, 'change')
    on('[name="warmStart"]', async (e, n) => { await game.settings.set(MODULE_ID, 'warmStart', n.checked) }, 'change')
    on('[name="beastWatch"]', async (e, n) => { await game.settings.set(MODULE_ID, 'beastWatch', n.checked) }, 'change')
    on('[data-act="fresh-start"]', async () => {
      const parts = Object.keys(PARTS).filter(id => root.querySelector(`[name="fresh-${id}"]`)?.checked)
      if (!parts.length) return ui.notifications.warn(L('Fresh.NonePicked'))
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('Fresh.Title') }, content: `<p>${esc(L('Fresh.Confirm', { parts: parts.map(id => PARTS[id][1]).join('; ') }))}</p>` })
      if (!ok) return
      try {
        const a = await startFresh(parts)
        ui.notifications.info(L('Fresh.Done', { name: a.name }))
        Hooks.callAll(`${MODULE_ID}.fresh`)
        this.draw()
      } catch (err) { console.error(`${MODULE_ID} |`, err); ui.notifications.error(err.message) }
    })
    on('[data-act="fresh-restore"]', async () => {
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('Fresh.Restore') }, content: `<p>${esc(L('Fresh.RestoreConfirm', { name: lastArchive()?.name ?? '' }))}</p>` })
      if (!ok) return
      try {
        const { back, skipped } = await restoreLast()
        ui.notifications.info(L('Fresh.Restored', { back: back.join(', ') || '—' }))
        if (skipped.length) ui.notifications.warn(L('Fresh.Skipped', { skipped: skipped.join(', ') }))
        Hooks.callAll(`${MODULE_ID}.fresh`)
        this.draw()
      } catch (err) { console.error(`${MODULE_ID} |`, err); ui.notifications.error(err.message) }
    })
  }
}

let app = null
export function openPersonaSettings () {
  if (!game.user?.isGM) return
  if (!app) app = new PersonaSettingsApp()
  app.render(true)
  return app
}

/** Configure Settings -> Co-Storyteller -> "Persona and settings". Called from init. */
export function registerPersonaSettings () {
  game.settings.registerMenu(MODULE_ID, 'personaMenu', {
    name: `${MODULE_ID}.Settings.MenuName`,
    label: `${MODULE_ID}.Settings.MenuLabel`,
    hint: `${MODULE_ID}.Settings.MenuHint`,
    icon: 'fa-solid fa-heart',
    type: PersonaSettingsApp,
    restricted: true
  })
}
