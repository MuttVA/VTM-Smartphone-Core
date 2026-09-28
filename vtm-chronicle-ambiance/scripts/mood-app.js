/**
 * VtM Chronicle Suite — Ambiance: the mood palette window
 *
 * One small GM-only window: a grid of mood buttons to trigger (the whole
 * point of the module — one click during play), and a collapsed-by-default
 * editor below it for defining/adjusting moods. Wired by hand in _onRender,
 * matching the rest of this suite's own convention rather than
 * ApplicationV2's `actions` dispatch shorthand.
 */

import {
  MODULE_ID,
  getPresets,
  addPreset,
  updatePreset,
  removePreset,
  getCurrentMoodId,
  triggerMood,
  skipTrack,
  silence
} from './mood-data.js'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

export class AmbianceApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-ambiance-app',
    tag: 'div',
    window: {
      title: 'vtm-chronicle-ambiance.WindowTitle',
      icon: 'fa-solid fa-music',
      resizable: true
    },
    position: {
      width: 460,
      height: 620
    }
  }

  static PARTS = {
    body: {
      template: `modules/${MODULE_ID}/templates/mood-app.hbs`
    }
  }

  /** The editor <details> re-renders closed every time unless its open state is captured before the DOM is replaced and restored after — same "preserve what the GM was doing across a redraw" approach Coteries uses for its own scroll position. */
  async render (options) {
    if (this.element) {
      this._editorOpen = this.element.querySelector('.vtm-amb-editor')?.open ?? false
    }
    return super.render(options)
  }

  async _prepareContext () {
    const currentId = getCurrentMoodId()
    const presets = getPresets().map(p => {
      const isActive = p.id === currentId
      return {
        ...p,
        isActive,
        hasDarkness: p.darkness !== null && p.darkness !== undefined,
        // Precomputed per-track "is this the one currently playing" flag, rather than
        // comparing @index to activeTrackIndex in the template — safer than relying on
        // a Handlebars helper (e.g. `eq`) being registered exactly as expected.
        trackRows: p.tracks.map((path, index) => ({ path, isCurrent: isActive && index === (p.activeTrackIndex ?? 0) }))
      }
    })
    const active = presets.find(p => p.isActive)
    return {
      presets,
      currentMoodId: currentId,
      currentMoodName: active?.name ?? '',
      canSkip: !!active && active.tracks.length > 1,
      trackPosition: active && active.tracks.length > 1 ? `Track ${(active.activeTrackIndex ?? 0) + 1} of ${active.tracks.length}` : '',
      hasPresets: presets.length > 0
    }
  }

  async _onRender () {
    const root = this.element

    if (this._editorOpen) {
      const details = root.querySelector('.vtm-amb-editor')
      if (details) details.open = true
    }

    root.querySelectorAll('[data-action="trigger-mood"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        await triggerMood(btn.dataset.presetId)
        this.render()
      })
    })

    root.querySelector('[data-action="silence"]')?.addEventListener('click', async () => {
      await silence()
      this.render()
    })

    root.querySelector('[data-action="skip-track"]')?.addEventListener('click', async (event) => {
      await skipTrack(event.currentTarget.dataset.presetId)
      this.render()
    })

    root.querySelector('[data-action="add-preset"]')?.addEventListener('click', async () => {
      await addPreset()
      this.render()
    })

    root.querySelectorAll('[data-action="delete-preset"]').forEach(btn => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation()
        const row = btn.closest('[data-preset-id]')
        const preset = getPresets().find(p => p.id === row.dataset.presetId)
        if (!confirm(`Delete the "${preset?.name ?? 'this'}" mood? This can't be undone.`)) return
        await removePreset(row.dataset.presetId)
        this.render()
      })
    })

    root.querySelectorAll('.vtm-amb-field').forEach(input => {
      input.addEventListener('change', async () => {
        const row = input.closest('[data-preset-id]')
        const field = input.dataset.field
        const value = (field === 'volume' || field === 'darkness') ? Number(input.value) : input.value
        await updatePreset(row.dataset.presetId, { [field]: value })
        this.render()
      })
    })

    root.querySelectorAll('.vtm-amb-darkness-toggle').forEach(cb => {
      cb.addEventListener('change', async () => {
        const row = cb.closest('[data-preset-id]')
        await updatePreset(row.dataset.presetId, { darkness: cb.checked ? 0.5 : null })
        this.render()
      })
    })

    root.querySelectorAll('.vtm-amb-loop-toggle').forEach(cb => {
      cb.addEventListener('change', async () => {
        const row = cb.closest('[data-preset-id]')
        await updatePreset(row.dataset.presetId, { loop: cb.checked })
        this.render()
      })
    })

    root.querySelectorAll('[data-action="add-track"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const presetId = btn.closest('[data-preset-id]').dataset.presetId
        new FilePicker({
          type: 'audio',
          callback: async path => {
            const preset = getPresets().find(p => p.id === presetId)
            if (!preset || preset.tracks.includes(path)) return
            await updatePreset(presetId, { tracks: [...preset.tracks, path] })
            this.render()
          }
        }).render(true)
      })
    })

    root.querySelectorAll('[data-action="remove-track"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const row = btn.closest('[data-preset-id]')
        const preset = getPresets().find(p => p.id === row.dataset.presetId)
        if (!preset) return
        const tracks = preset.tracks.filter(t => t !== btn.dataset.track)
        const activeTrackIndex = Math.min(preset.activeTrackIndex ?? 0, Math.max(0, tracks.length - 1))
        await updatePreset(row.dataset.presetId, { tracks, activeTrackIndex })
        this.render()
      })
    })
  }
}
