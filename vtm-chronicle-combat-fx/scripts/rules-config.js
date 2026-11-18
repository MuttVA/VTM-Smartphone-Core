/**
 * VtM Chronicle Suite — Combat FX: the rule editor
 *
 * A normal FRAMED ApplicationV2 settings sheet (unlike the Ambiance
 * Jukebox, this has no reason to be a standalone prop — it's a one-off GM
 * config dialog, exactly what ApplicationV2's own window chrome is built
 * for, so there's nothing to fight here).
 */

import { MODULE_ID, MATCH_TYPES, emptyRule, getRules, saveRules } from './rules.js'
import { validateEffectPath } from './play-effect.js'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

export class RulesConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-combat-fx-rules',
    // vtmc-window: the suite's shared glass frame from Chronicle Suite Core (harmless without it).
    classes: ['vtmc-window'],
    tag: 'div',
    window: {
      title: `${MODULE_ID}.RulesMenu.Name`,
      icon: 'fa-solid fa-explosion',
      resizable: true
    },
    position: {
      width: 720,
      height: 640
    }
  }

  static PARTS = {
    body: {
      template: `modules/${MODULE_ID}/templates/rules-config.hbs`
    }
  }

  async _prepareContext () {
    return {
      rules: getRules().map(r => ({
        ...r,
        matchTypeLabel: MATCH_TYPES.find(t => t.id === r.matchType)?.label ?? r.matchType,
        effectsText: (r.effects ?? []).join('\n'),
        missEffectsText: (r.missEffects ?? []).join('\n')
      })),
      matchTypes: MATCH_TYPES
    }
  }

  async _onRender () {
    const root = this.element

    root.querySelector('[data-action="open-database"]')?.addEventListener('click', () => {
      Sequencer.DatabaseViewer.show()
    })

    root.querySelector('[data-action="add-rule"]')?.addEventListener('click', async () => {
      await saveRules([...getRules(), emptyRule()])
      this.render()
    })

    root.querySelectorAll('[data-action="delete-rule"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.closest('[data-rule-id]').dataset.ruleId
        if (!confirm('Delete this rule?')) return
        await saveRules(getRules().filter(r => r.id !== id))
        this.render()
      })
    })

    root.querySelectorAll('[data-action="move-rule"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.closest('[data-rule-id]').dataset.ruleId
        const direction = Number(btn.dataset.direction)
        const rules = getRules()
        const i = rules.findIndex(r => r.id === id)
        const j = i + direction
        if (i < 0 || j < 0 || j >= rules.length) return
        const reordered = rules.slice()
        ;[reordered[i], reordered[j]] = [reordered[j], reordered[i]]
        await saveRules(reordered)
        this.render()
      })
    })

    root.querySelectorAll('[data-field]').forEach(input => {
      input.addEventListener('change', async () => {
        const id = input.closest('[data-rule-id]').dataset.ruleId
        const field = input.dataset.field
        let value = input.value
        if (field === 'scale') value = Number(value) || 1
        if (field === 'effects' || field === 'missEffects') value = value.split('\n').map(s => s.trim()).filter(Boolean)
        await saveRules(getRules().map(r => (r.id === id ? { ...r, [field]: value } : r)))
        if (field === 'effects' || field === 'missEffects') this._showValidation(input, value)
      })
    })

    root.querySelectorAll('[data-field="effects"], [data-field="missEffects"]').forEach(textarea => {
      const lines = textarea.value.split('\n').map(s => s.trim()).filter(Boolean)
      this._showValidation(textarea, lines)
    })
  }

  _showValidation (textarea, paths) {
    const field = textarea.dataset.field
    const statusEl = textarea.closest('.vtm-cfx-rule')?.querySelector(`.vtm-cfx-validation[data-for="${field}"]`)
    if (!statusEl) return
    if (!paths.length) { statusEl.textContent = ''; return }
    const results = paths.map(p => `${validateEffectPath(p) ? '✓' : '✗'} ${p}`)
    statusEl.textContent = results.join('  ·  ')
    statusEl.classList.toggle('has-error', results.some(r => r.startsWith('✗')))
  }
}
