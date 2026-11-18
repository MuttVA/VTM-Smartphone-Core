/**
 * Nightfeed — Settings → "AI prompts": the GM rewrites what the AI is told
 * for each job. One list of jobs on the left, the prompt on the right, with
 * its {placeholders}, a live preview, the fixed reply format and "Try it".
 */

import { JOBS, DEFAULTS, FORMATS, SAMPLES, MEMORY_DEFAULTS, promptText, isCustom, usesMemory, buildPrompt, unknownVars } from './prompts.js'
import { forgeReady, promptOverrides, memoryChoices, tryPrompt } from './forge-link.js'

const MODULE_ID = 'vtm-chronicle-phone-feed'
const L = (key, data) => data ? game.i18n.format(`${MODULE_ID}.${key}`, data) : game.i18n.localize(`${MODULE_ID}.${key}`)

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

export class PromptEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'nf-prompt-editor',
    tag: 'div',
    // vtmc-window: the suite's shared glass frame (Chronicle Suite Core 0.3+, harmless without it).
    classes: ['nf-prompts-app', 'vtmc-window'],
    window: {
      title: `${MODULE_ID}.Prompts.Title`,
      icon: 'fa-solid fa-pen-nib',
      resizable: true
    },
    position: { width: 860, height: 680 }
  }

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/prompt-editor.hbs` }
  }

  constructor (options = {}) {
    super(options)
    const saved = promptOverrides()
    this.drafts = Object.fromEntries(JOBS.map(j => [j.id, promptText(j.id, saved)]))
    const choices = memoryChoices()
    this.memory = Object.fromEntries(JOBS.map(j => [j.id, usesMemory(j.id, choices)]))
    this.current = options.job && DEFAULTS[options.job] ? options.job : 'voice'
    this.tryOutput = ''
    this.tryError = ''
    this.busy = false
    this.dirty = false
  }

  async _prepareContext () {
    const id = this.current
    const job = JOBS.find(j => j.id === id)
    const text = this.drafts[id]
    const unknown = unknownVars(id, text)
    return {
      jobs: JOBS.map(j => ({
        id: j.id,
        icon: j.icon,
        label: L(`Prompts.Job.${j.id}.Label`),
        active: j.id === id,
        custom: isCustom(j.id, this.drafts, this.memory)
      })),
      job: {
        id,
        label: L(`Prompts.Job.${id}.Label`),
        hint: L(`Prompts.Job.${id}.Hint`),
        text,
        custom: isCustom(id, this.drafts, this.memory),
        memory: this.memory[id],
        canMemory: id !== 'voice',
        vars: Object.entries(job.vars).map(([name, about]) => ({ name, about, used: text.includes(`{${name}}`) })),
        format: FORMATS[id],
        preview: id === 'voice' ? text : buildPrompt(id, SAMPLES[id], this.drafts),
        unknown: unknown.length ? unknown.map(v => `{${v}}`).join(', ') : ''
      },
      dirty: this.dirty,
      busy: this.busy,
      canTry: forgeReady(),
      tryOutput: this.tryOutput,
      tryError: this.tryError
    }
  }

  /** Keeps what's typed when the editor re-renders. */
  _capture () {
    const area = this.element?.querySelector('[data-field="prompt"]')
    if (area && area.value !== this.drafts[this.current]) {
      this.drafts[this.current] = area.value
      this.dirty = true
    }
  }

  async _onRender () {
    const root = this.element
    const area = root.querySelector('[data-field="prompt"]')

    root.querySelector('[data-field="memory"]')?.addEventListener('change', (event) => {
      this._capture()
      this.memory[this.current] = event.currentTarget.checked
      this.dirty = true
      this.render()
    })

    area?.addEventListener('input', () => {
      this.drafts[this.current] = area.value
      this.dirty = true
      root.querySelector('.nf-pe-save')?.removeAttribute('disabled')
      // Refresh the preview without losing the cursor.
      const pre = root.querySelector('.nf-pe-preview pre')
      if (pre) pre.textContent = this.current === 'voice' ? area.value : buildPrompt(this.current, SAMPLES[this.current], this.drafts)
    })

    root.querySelectorAll('[data-job]').forEach(btn => btn.addEventListener('click', () => {
      this._capture()
      this.current = btn.dataset.job
      this.tryOutput = ''
      this.tryError = ''
      this.render()
    }))

    root.querySelectorAll('[data-var]').forEach(chip => chip.addEventListener('click', () => {
      if (!area) return
      const token = `{${chip.dataset.var}}`
      const start = area.selectionStart ?? area.value.length
      const end = area.selectionEnd ?? start
      area.setRangeText(token, start, end, 'end')
      area.dispatchEvent(new Event('input'))
      area.focus()
    }))

    root.querySelector('[data-action="pe-reset"]')?.addEventListener('click', () => {
      this.drafts[this.current] = DEFAULTS[this.current]
      this.memory[this.current] = !!MEMORY_DEFAULTS[this.current]
      this.dirty = true
      this.render()
    })

    root.querySelector('[data-action="pe-reset-all"]')?.addEventListener('click', async () => {
      const ok = await foundry.applications.api.DialogV2.confirm({
        window: { title: L('Prompts.ResetAll') },
        content: `<p>${L('Prompts.ResetAllConfirm')}</p>`
      })
      if (!ok) return
      for (const j of JOBS) { this.drafts[j.id] = DEFAULTS[j.id]; this.memory[j.id] = !!MEMORY_DEFAULTS[j.id] }
      this.dirty = true
      this.render()
    })

    root.querySelector('[data-action="pe-save"]')?.addEventListener('click', () => this._save())

    root.querySelector('[data-action="pe-try"]')?.addEventListener('click', async () => {
      this._capture()
      this.busy = true
      this.tryOutput = ''
      this.tryError = ''
      this.render()
      try {
        this.tryOutput = await tryPrompt(this.current, this.drafts[this.current], SAMPLES[this.current], this.drafts.voice, this.memory[this.current])
      } catch (err) {
        this.tryError = err?.message ?? String(err)
      } finally {
        this.busy = false
        this.render()
      }
    })
  }

  async _save () {
    this._capture()
    // Only store what differs from the default, so future default improvements still reach untouched jobs.
    const out = {}
    for (const j of JOBS) {
      const text = String(this.drafts[j.id] ?? '').trim()
      if (text && text !== DEFAULTS[j.id].trim()) out[j.id] = text
    }
    await game.settings.set(MODULE_ID, 'aiPrompts', out)
    const memory = {}
    for (const j of JOBS) if (this.memory[j.id] !== !!MEMORY_DEFAULTS[j.id]) memory[j.id] = this.memory[j.id]
    await game.settings.set(MODULE_ID, 'aiMemory', memory)
    this.dirty = false
    ui.notifications.info(L('Prompts.Saved'))
    this.render()
  }
}

/** Opens the editor (GM only), optionally on one job. */
export function openPromptEditor (job = null) {
  if (!game.user.isGM) return null
  const existing = foundry.applications.instances.get('nf-prompt-editor')
  if (existing) {
    if (job && DEFAULTS[job]) { existing._capture(); existing.current = job }
    existing.render({ force: true })
    existing.bringToFront?.()
    return existing
  }
  const app = new PromptEditor({ job })
  app.render({ force: true })
  return app
}
