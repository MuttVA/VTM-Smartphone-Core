/**
 * VtM Chronicle Suite — Ambiance: the window
 *
 * One ApplicationV2 window with two tabs: the original Mood palette
 * (unchanged — see mood-data.js) and the new Jukebox (see jukebox-data.js
 * for the shared, cross-client state this tab is just a view onto). Both
 * tab panels are always in the DOM; switching tabs only toggles which one
 * is visible, so nothing here ever touches the persistent hidden YouTube
 * player — that lives entirely outside this app and keeps playing/syncing
 * whether this window is open or closed.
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

import {
  PRESETS as JUKEBOX_PRESETS,
  getPlaylists,
  getNowPlaying,
  getMode,
  getPreset,
  canOperate,
  createPlaylist,
  renamePlaylist,
  deletePlaylist,
  setMode,
  setPreset,
  parseYouTubeId,
  fetchYouTubeMeta,
  requestAction
} from './jukebox-data.js'

import { getYouTubePlayer } from './youtube-player.js'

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
      width: 560,
      height: 720
    }
  }

  static PARTS = {
    body: {
      template: `modules/${MODULE_ID}/templates/ambiance-app.hbs`
    }
  }

  tab = 'moods'
  _jbActivePlaylistId = null
  _progressTimer = null

  /**
   * The editor <details> re-renders closed, and the "paste a link" input
   * re-renders empty, unless captured before the DOM is replaced and
   * restored after — same "preserve what the GM was doing across a
   * redraw" approach Coteries uses for its own scroll position. The add-
   * track input matters more here than it did for moods: with shared
   * Jukebox state, a re-render can land at any moment because of someone
   * ELSE's action (another player queuing a song, a track just ending),
   * not only this client's own.
   */
  async render (options) {
    if (this.element) {
      this._editorOpen = this.element.querySelector('.vtm-amb-editor')?.open ?? false
      const addInput = this.element.querySelector('.vtm-jb-add-input')
      this._addInputValue = addInput?.value ?? ''
      this._addInputFocused = document.activeElement === addInput
    }
    return super.render(options)
  }

  async close (options) {
    if (this._progressTimer) { clearInterval(this._progressTimer); this._progressTimer = null }
    return super.close(options)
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
      isGM: game.user.isGM,
      presets,
      currentMoodId: currentId,
      currentMoodName: active?.name ?? '',
      canSkip: !!active && active.tracks.length > 1,
      trackPosition: active && active.tracks.length > 1 ? `Track ${(active.activeTrackIndex ?? 0) + 1} of ${active.tracks.length}` : '',
      hasPresets: presets.length > 0,
      jukebox: this._buildJukeboxContext()
    }
  }

  _buildJukeboxContext () {
    const playlists = getPlaylists()
    const now = getNowPlaying()
    const mode = getMode()
    const isGM = game.user.isGM
    const canOp = canOperate()

    if (!this._jbActivePlaylistId || !playlists.some(p => p.id === this._jbActivePlaylistId)) {
      this._jbActivePlaylistId = now.playlistId || playlists[0]?.id || null
    }
    const activePlaylist = playlists.find(p => p.id === this._jbActivePlaylistId) ?? null

    const tracks = (activePlaylist?.tracks ?? []).map((t, index) => ({
      ...t,
      index,
      current: activePlaylist?.id === now.playlistId && index === now.trackIndex
    }))
    const currentTrack = tracks.find(t => t.current)

    return {
      isGM,
      canOperate: canOp,
      canAddTrack: canOp,
      canEditQueue: canOp,
      hasActivePlaylist: !!activePlaylist,
      activePlaylistName: activePlaylist?.name ?? 'No playlist selected',
      playlists: playlists.map(p => ({ id: p.id, name: p.name, count: p.tracks.length, active: p.id === activePlaylist?.id, nowPlaying: p.id === now.playlistId })),
      tracks,
      title: currentTrack?.title ?? (now.trackIndex >= 0 ? 'Loading...' : 'Nothing queued'),
      author: currentTrack?.author ?? '',
      art: currentTrack?.thumbnail ?? '',
      playIcon: now.isPlaying ? 'fa-pause' : 'fa-play',
      loopLabel: { off: '', all: 'ALL', one: '1' }[now.loopMode] ?? '',
      isPlaying: now.isPlaying,
      modeClass: mode === 'carRadio' ? 'car-radio' : 'jukebox',
      preset: getPreset(),
      presetOptions: JUKEBOX_PRESETS
    }
  }

  async _onRender () {
    const root = this.element

    if (this._editorOpen) {
      const details = root.querySelector('.vtm-amb-editor')
      if (details) details.open = true
    }

    if (this._addInputValue) {
      const addInput = root.querySelector('.vtm-jb-add-input')
      if (addInput) {
        addInput.value = this._addInputValue
        if (this._addInputFocused) addInput.focus()
      }
    }

    this._bindTabs(root)
    this._bindMoods(root)
    this._bindJukebox(root)
    this._startProgressTimer(root)
  }

  // --------------------------------------------------------------- tabs

  _bindTabs (root) {
    // Players never see the Mood tab (it's GM-only, see ambiance-app.hbs), so
    // force them onto Jukebox regardless of whatever tab was last active.
    if (!game.user.isGM) this.tab = 'jukebox'

    const showTab = (tab) => {
      this.tab = tab
      root.querySelectorAll('.vtm-amb-tab-btn').forEach(btn => btn.classList.toggle('is-active', btn.dataset.tab === tab))
      root.querySelectorAll('.vtm-amb-tab-panel').forEach(panel => { panel.style.display = panel.dataset.tab === tab ? '' : 'none' })
    }

    root.querySelectorAll('.vtm-amb-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => showTab(btn.dataset.tab))
    })

    showTab(this.tab)
  }

  // -------------------------------------------------------------- moods
  // Unchanged from the original single-tab app.

  _bindMoods (root) {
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

  // ------------------------------------------------------------ jukebox

  _bindJukebox (root) {
    const panel = root.querySelector('.vtm-jb-panel')
    if (!panel) return

    panel.querySelectorAll('[data-action="select-playlist"]').forEach(el => {
      el.addEventListener('click', () => {
        this._jbActivePlaylistId = el.dataset.playlistId
        this.render()
      })
    })

    panel.querySelector('[data-action="new-playlist"]')?.addEventListener('click', async () => {
      const name = prompt('Name this playlist:', 'New Playlist')
      if (name === null) return
      await createPlaylist(name.trim() || 'New Playlist')
      this.render()
    })

    panel.querySelectorAll('[data-action="rename-playlist"]').forEach(btn => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation()
        const playlist = getPlaylists().find(p => p.id === btn.dataset.playlistId)
        const name = prompt('Rename this playlist:', playlist?.name ?? '')
        if (!name) return
        await renamePlaylist(btn.dataset.playlistId, name.trim())
        this.render()
      })
    })

    panel.querySelectorAll('[data-action="delete-playlist"]').forEach(btn => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation()
        const playlist = getPlaylists().find(p => p.id === btn.dataset.playlistId)
        if (!confirm(`Delete the playlist "${playlist?.name ?? 'this one'}"? This can't be undone.`)) return
        await deletePlaylist(btn.dataset.playlistId)
        if (this._jbActivePlaylistId === btn.dataset.playlistId) this._jbActivePlaylistId = null
        this.render()
      })
    })

    panel.querySelector('[data-action="add-track-form"]')?.addEventListener('submit', async (event) => {
      event.preventDefault()
      const input = event.currentTarget.querySelector('.vtm-jb-add-input')
      const videoId = parseYouTubeId(input.value)
      if (!videoId) { ui.notifications.warn('That doesn\'t look like a YouTube link.'); return }
      if (!this._jbActivePlaylistId) { ui.notifications.warn('Pick or create a playlist first.'); return }

      const button = event.currentTarget.querySelector('.vtm-jb-add-btn')
      button.disabled = true
      const meta = await fetchYouTubeMeta(videoId)
      await requestAction('addTrack', { playlistId: this._jbActivePlaylistId, videoId, meta, addedBy: game.user.name })
      input.value = ''
      this.render()
    })

    panel.querySelectorAll('[data-action="jump-track"]').forEach(el => {
      el.addEventListener('click', async () => {
        await requestAction('jumpToTrack', { playlistId: this._jbActivePlaylistId, trackIndex: Number(el.dataset.index) })
      })
    })

    panel.querySelectorAll('[data-action="move-track"]').forEach(btn => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation()
        await requestAction('reorderTrack', { playlistId: this._jbActivePlaylistId, trackId: btn.dataset.trackId, direction: Number(btn.dataset.direction) })
      })
    })

    panel.querySelectorAll('[data-action="remove-track"]').forEach(btn => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation()
        await requestAction('removeTrack', { playlistId: this._jbActivePlaylistId, trackId: btn.dataset.trackId })
      })
    })

    panel.querySelector('[data-action="toggle-play"]')?.addEventListener('click', () => requestAction('togglePlayPause', { playlistId: this._jbActivePlaylistId }))
    panel.querySelector('[data-action="prev"]')?.addEventListener('click', () => requestAction('prev'))
    panel.querySelector('[data-action="next"]')?.addEventListener('click', () => requestAction('next'))
    panel.querySelector('[data-action="cycle-loop"]')?.addEventListener('click', () => requestAction('cycleLoop'))

    const presetSelect = panel.querySelector('.vtm-jb-preset-select')
    if (presetSelect) {
      presetSelect.value = getPreset()
      presetSelect.addEventListener('change', async () => { await setPreset(presetSelect.value); this.render() })
    }

    const modeSelect = panel.querySelector('.vtm-jb-mode-select')
    if (modeSelect) {
      modeSelect.value = getMode()
      modeSelect.addEventListener('change', async () => { await setMode(modeSelect.value); this.render() })
    }

    const volume = panel.querySelector('.vtm-jb-volume-slider')
    if (volume) {
      volume.value = game.settings.get(MODULE_ID, 'jukeboxVolume') ?? 70
      volume.addEventListener('input', () => {
        const v = Number(volume.value)
        getYouTubePlayer()?.setVolume?.(v)
        game.settings.set(MODULE_ID, 'jukeboxVolume', v)
      })
    }
  }

  /** Cosmetic only — the actual synced state never includes live playback position, so this just polls the local hidden player for a smooth-looking progress bar while this tab is open. */
  _startProgressTimer (root) {
    if (this._progressTimer) clearInterval(this._progressTimer)
    const fill = root.querySelector('.vtm-jb-progress-fill')
    if (!fill) return
    this._progressTimer = setInterval(() => {
      const player = getYouTubePlayer()
      const duration = player?.getDuration?.() ?? 0
      const current = player?.getCurrentTime?.() ?? 0
      fill.style.width = duration > 0 ? `${Math.min(100, (current / duration) * 100)}%` : '0%'
    }, 500)
  }
}
