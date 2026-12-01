/**
 * VtM Chronicle Suite — Combat FX: the rule editor
 *
 * A normal FRAMED ApplicationV2 settings sheet in the suite's glass frame
 * (vtmc-window). 0.3.0: per-rule on/off, Test buttons, match value
 * suggestions, the selected match type actually shows (it always showed the
 * first option before), checks paths as you type, two-click delete/reset
 * instead of the browser's confirm(), and the Battle Mode setting up top.
 */

import { MODULE_ID, MATCH_TYPES, MATCH_VALUES, emptyRule, defaultRules, getRules, saveRules } from './rules.js'
import { validateEffectPath, previewRule } from './play-effect.js'
import { battleModeStatus } from './battle-mode.js'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

const SHORT_TYPE = { weaponType: 'Weapon type', itemType: 'Item type', itemName: 'Item' }
const MODE_LABELS = {
  defer: 'Let Battle Mode handle its own rolls',
  fights: 'Quiet during Battle Mode fights',
  always: 'Always play'
}
const MODE_HINTS = {
  defer: 'Strikes, defenses and Disciplines rolled from its dock play on the stage only. Rolls from a character sheet still play here.',
  fights: 'Nothing plays on the canvas while a fight is running.',
  always: 'Battle Mode\'s rolls also play here, so dock strikes show twice.'
}

const chron = () => game.modules.get('vtm-chronicle-core')?.api?.ui
const splitLines = (text) => String(text ?? '').split('\n').map(s => s.trim()).filter(Boolean)

export class RulesConfig extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-combat-fx-rules',
    // vtmc-window: the suite's shared glass frame from Chronicle Suite Core (harmless without it).
    classes: ['vtmc-window', 'vtm-cfx-window'],
    tag: 'div',
    window: {
      title: `${MODULE_ID}.RulesMenu.Name`,
      icon: 'fa-solid fa-explosion',
      resizable: true
    },
    position: {
      width: 760,
      height: 680
    }
  }

  static PARTS = {
    body: {
      template: `modules/${MODULE_ID}/templates/rules-config.hbs`,
      scrollable: ['']
    }
  }

  async _prepareContext () {
    const rules = getRules()
    const battle = battleModeStatus()
    return {
      enabled: game.settings.get(MODULE_ID, 'enabled'),
      hasSequencer: !!game.modules.get('sequencer')?.active,
      battle: battle && {
        ...battle,
        hint: MODE_HINTS[battle.mode] ?? '',
        modes: Object.entries(MODE_LABELS).map(([id, label]) => ({ id, label, selected: id === battle.mode }))
      },
      rules: rules.map((r, i) => {
        const effects = r.effects ?? []
        const misses = r.missEffects ?? []
        return {
          ...r,
          on: r.enabled !== false,
          order: i + 1,
          first: i === 0,
          last: i === rules.length - 1,
          summary: `${SHORT_TYPE[r.matchType] ?? r.matchType}: ${r.matchValue || '?'} · ${effects.length} hit${effects.length === 1 ? '' : 's'}${misses.length ? ` · ${misses.length} miss` : ''}`,
          matchTypes: MATCH_TYPES.map(t => ({ ...t, selected: t.id === r.matchType })),
          valueOptions: MATCH_VALUES[r.matchType] ?? [],
          valuePlaceholder: r.matchType === 'itemName' ? 'The item\'s exact name' : (MATCH_VALUES[r.matchType] ?? []).join(', '),
          effectsText: effects.join('\n'),
          missEffectsText: misses.join('\n')
        }
      })
    }
  }

  async _onRender () {
    const root = this.element

    root.querySelector('[data-action="open-database"]')?.addEventListener('click', () => {
      try { Sequencer.DatabaseViewer.show() } catch (err) { ui.notifications.warn('Sequencer isn\'t active.') }
    })

    root.querySelector('[data-action="add-rule"]')?.addEventListener('click', async () => {
      await saveRules([...getRules(), emptyRule()])
      chron()?.sound?.('tap')
      await this.render()
      const last = this.element.querySelector('.vtm-cfx-rule:last-of-type .vtm-cfx-name')
      last?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      last?.select()
    })

    const resetBtn = root.querySelector('[data-action="reset-rules"]')
    this._twoClick(resetBtn, 'Click again to reset', async () => {
      await saveRules(defaultRules())
      chron()?.toast?.('Rules reset to the six starting rules.', { title: 'Combat FX' })
    })

    root.querySelectorAll('[data-setting]').forEach(input => {
      input.addEventListener('change', async () => {
        const key = input.dataset.setting
        await game.settings.set(MODULE_ID, key, input.type === 'checkbox' ? input.checked : input.value)
      })
    })

    root.querySelectorAll('[data-action="delete-rule"]').forEach(btn => {
      const id = btn.closest('[data-rule-id]').dataset.ruleId
      this._twoClick(btn, null, async () => {
        await saveRules(getRules().filter(r => r.id !== id))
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
      })
    })

    root.querySelectorAll('[data-action="test-rule"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.closest('[data-rule-id]').dataset.ruleId
        const rule = getRules().find(r => r.id === id)
        if (!rule) return
        const problem = await previewRule(rule, { missed: btn.dataset.missed === '1' })
        if (problem) ui.notifications.warn(`Combat FX: ${problem}`)
      })
    })

    root.querySelectorAll('[data-field]').forEach(input => {
      input.addEventListener('change', async () => {
        const id = input.closest('[data-rule-id]').dataset.ruleId
        const field = input.dataset.field
        let value = input.type === 'checkbox' ? input.checked : input.value
        if (field === 'scale') value = Number(value) || 1
        if (field === 'effects' || field === 'missEffects') value = splitLines(value)
        const patch = { [field]: value }
        // A new match type makes the old value meaningless; suggest that type's first value.
        if (field === 'matchType') patch.matchValue = (MATCH_VALUES[value] ?? [])[0] ?? ''
        // Typing in one field and tabbing to the next shouldn't redraw the window under the cursor; only changes that alter the layout redraw it.
        this.holdRender = !(field === 'matchType' || field === 'enabled')
        try {
          await saveRules(getRules().map(r => (r.id === id ? { ...r, ...patch } : r)))
        } finally {
          this.holdRender = false
        }
      })
    })

    root.querySelectorAll('[data-field="effects"], [data-field="missEffects"]').forEach(textarea => {
      this._showValidation(textarea)
      let timer = null
      textarea.addEventListener('input', () => {
        clearTimeout(timer)
        timer = setTimeout(() => this._showValidation(textarea), 250)
      })
    })
  }

  /** A button that asks for a second click within 3 seconds instead of a confirm() box. */
  _twoClick (btn, armedText, action) {
    if (!btn) return
    const label = btn.querySelector('[data-label]')
    const original = label?.textContent
    let armed = null
    btn.addEventListener('click', async () => {
      if (armed) {
        clearTimeout(armed)
        armed = null
        btn.classList.remove('is-armed')
        await action()
        return
      }
      btn.classList.add('is-armed')
      if (label && armedText) label.textContent = armedText
      armed = setTimeout(() => {
        armed = null
        btn.classList.remove('is-armed')
        if (label) label.textContent = original
      }, 3000)
    })
  }

  _showValidation (textarea) {
    const field = textarea.dataset.field
    const statusEl = textarea.closest('.vtm-cfx-rule')?.querySelector(`.vtm-cfx-validation[data-for="${field}"]`)
    if (!statusEl) return
    const paths = splitLines(textarea.value)
    statusEl.replaceChildren(...paths.map(p => {
      const ok = validateEffectPath(p)
      const chip = document.createElement('span')
      chip.className = `vtm-cfx-path ${ok ? 'is-ok' : 'is-bad'}`
      chip.title = ok ? 'Found in your Sequencer database' : 'Not in your Sequencer database: check the path, or that the pack is active'
      chip.textContent = `${ok ? '✓' : '✗'} ${p}`
      return chip
    }))
    statusEl.classList.toggle('has-error', paths.some(p => !validateEffectPath(p)))
  }
}
