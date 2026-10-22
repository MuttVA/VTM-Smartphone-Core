/**
 * VtM Chronicle Suite — Ambiance: the window
 *
 * A frameless ApplicationV2 — `window.frame: false` strips Foundry's own
 * title bar/border entirely, so this is a genuinely standalone prop
 * instead of a form sitting inside Foundry's window chrome. That means
 * this file owns everything the frame used to give for free: dragging
 * (via the custom header, `_bindWindowChrome`), resizing (the corner
 * handle), and closing (the header's own ✕).
 *
 * Two tabs share the window: the original Mood palette (unchanged — see
 * mood-data.js) and the Jukebox (see jukebox-data.js for the shared,
 * cross-client state this tab is just a view onto). Both tab panels are
 * always in the DOM; switching tabs only toggles which one is visible, so
 * nothing here ever touches the persistent hidden YouTube player — that
 * lives entirely outside this app and keeps playing/syncing whether this
 * window is open or closed.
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
  isDuplicateTrack,
  playlistCover,
  requestAction
} from './jukebox-data.js'

import { getYouTubePlayer } from './youtube-player.js'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

const MIN_WIDTH = 760
const MIN_HEIGHT = 560
const DRAG_THRESHOLD = 4

function fmtTime (seconds) {
  const s = Math.max(0, Math.floor(seconds || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export class AmbianceApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-ambiance-app',
    tag: 'div',
    window: {
      frame: false,
      positioned: true,
      title: 'vtm-chronicle-ambiance.WindowTitle',
      icon: 'fa-solid fa-music'
    },
    position: {
      width: 980,
      height: 640
    }
  }

  static PARTS = {
    body: {
      template: `modules/${MODULE_ID}/templates/ambiance-app.hbs`
    }
  }

  tab = 'jukebox'
  _jbActivePlaylistId = null
  _progressTimer = null
  _seeking = false
  _draggedTrackId = null
  _positioned = false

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
      this._playlistSearch = this.element.querySelector('.vtm-jbx-playlist-search')?.value ?? ''
      this._settingsOpen = !this.element.querySelector('.vtm-jbx-settings-pop')?.hidden
    }
    const result = await super.render(options)
    // Applied AFTER super.render() fully resolves, deliberately — a first attempt
    // set this from inside _onRender and it got overwritten anyway, which only
    // makes sense if Foundry's own position handling runs sometime after that
    // hook fires. Checked (not just set-once) on every render, since a resize or
    // some later step could, in principle, shove it back off-screen again too.
    // The extra requestAnimationFrame call is a second attempt at the same fix,
    // in case whatever is clobbering it runs on a later frame than this one.
    this._clampToViewport()
    requestAnimationFrame(() => this._clampToViewport())
    return result
  }

  /** window.frame:false means Foundry's own auto-centering (which leans on the frame it no longer renders) doesn't apply — left alone the window was landing pinned to the right edge with its left column off-canvas. Re-centers only when the window is mostly off-screen, so a GM's own deliberate drag near an edge is left alone. */
  _clampToViewport () {
    const width = this.position.width || 980
    const height = this.position.height || 640
    const left = this.position.left ?? 0
    const top = this.position.top ?? 0
    const offscreen = (left + width) < 80 || left > (window.innerWidth - 80) || (top + height) < 40 || top > (window.innerHeight - 40)
    if (this._positioned && !offscreen) return
    this._positioned = true
    this.setPosition({
      left: Math.max(8, Math.round((window.innerWidth - width) / 2)),
      top: Math.max(8, Math.round((window.innerHeight - height) / 2))
    })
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
    const isCarRadio = mode === 'carRadio'
    const canOp = canOperate()
    const presetId = getPreset()

    if (this._jbActivePlaylistId === null || !playlists.some(p => p.id === this._jbActivePlaylistId)) {
      this._jbActivePlaylistId = now.playlistId || playlists[0]?.id || null
    }
    const activePlaylist = playlists.find(p => p.id === this._jbActivePlaylistId) ?? null

    const tracks = (activePlaylist?.tracks ?? []).map((t, index) => ({
      ...t,
      index,
      position: index + 1,
      current: activePlaylist?.id === now.playlistId && index === now.trackIndex
    }))
    const currentTrack = tracks.find(t => t.current)

    return {
      canOperate: canOp,
      canAddTrack: canOp,
      canEditQueue: canOp,
      hasActivePlaylist: !!activePlaylist,
      activePlaylistName: activePlaylist?.name ?? 'No playlist selected',
      playlists: playlists.map(p => ({ id: p.id, name: p.name, count: p.tracks.length, cover: playlistCover(p), active: p.id === activePlaylist?.id, nowPlaying: p.id === now.playlistId })),
      tracks,
      title: currentTrack?.title ?? (now.trackIndex >= 0 ? 'Loading...' : 'Nothing queued'),
      author: currentTrack?.author ?? '',
      art: currentTrack?.thumbnail ?? '',
      currentUrl: currentTrack?.url ?? '',
      playIcon: now.isPlaying ? 'fa-pause' : 'fa-play',
      loopLabel: { off: '', all: 'ALL', one: '1' }[now.loopMode] ?? '',
      shuffle: !!now.shuffle,
      isPlaying: now.isPlaying,
      modeClass: isCarRadio ? 'car-radio' : 'jukebox',
      isJukeboxMode: !isCarRadio,
      isCarRadioMode: isCarRadio,
      modeIcon: isCarRadio ? 'fa-car' : 'fa-crown',
      modeStatusLabel: isCarRadio ? 'CAR RADIO' : 'GM CONTROL',
      requestsLabel: isCarRadio ? 'ON' : 'OFF',
      listenerCount: game.users.filter(u => u.active).length,
      preset: presetId,
      presetName: JUKEBOX_PRESETS.find(p => p.id === presetId)?.name ?? '',
      presetOptions: JUKEBOX_PRESETS,
      fxOn: game.settings.get(MODULE_ID, 'jukeboxFxOn') ?? true,
      muteIcon: game.settings.get(MODULE_ID, 'jukeboxMuted') ? 'fa-volume-xmark' : 'fa-volume-high',
      chronicleName: game.world.title || 'This Chronicle'
    }
  }

  async _onRender (context) {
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

    if (this._playlistSearch) {
      const search = root.querySelector('.vtm-jbx-playlist-search')
      if (search) search.value = this._playlistSearch
    }

    if (this._settingsOpen) {
      const pop = root.querySelector('.vtm-jbx-settings-pop')
      if (pop) pop.hidden = false
    }

    this._applyTabVisibility(root)
    this._bindWindowChrome(root, context)
    this._bindMoods(root)
    this._bindJukebox(root)
    this._startProgressTimer(root)
    this._applyFilter(root)
  }

  _applyTabVisibility (root) {
    root.querySelectorAll('.vtm-amb-tab-panel').forEach(panel => { panel.style.display = panel.dataset.tab === this.tab ? '' : 'none' })
  }

  _switchTab (tab) {
    this.tab = tab
    this._applyTabVisibility(this.element)
  }

  // --------------------------------------------------------- window chrome
  // Everything the Foundry frame used to provide for free, hand-rolled
  // because `window.frame: false` removes it — same draggable-via-
  // pointer-capture pattern already used for the toggle buttons, just
  // driving ApplicationV2#setPosition instead of raw CSS.

  _bindWindowChrome (root, context) {
    const header = root.querySelector('.vtm-jbx-header')
    if (header && !header.dataset.vtmBound) {
      header.dataset.vtmBound = '1'
      header.addEventListener('pointerdown', (event) => {
        if (event.target.closest('button, select, input, a')) return
        event.preventDefault()
        const pointerId = event.pointerId
        header.setPointerCapture(pointerId)
        const startX = event.clientX
        const startY = event.clientY
        const originLeft = this.position.left
        const originTop = this.position.top

        const onMove = (moveEvent) => {
          this.setPosition({ left: originLeft + (moveEvent.clientX - startX), top: originTop + (moveEvent.clientY - startY) })
        }
        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          header.releasePointerCapture(pointerId)
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
      })
    }

    const handle = root.querySelector('.vtm-jbx-resize-handle')
    if (handle && !handle.dataset.vtmBound) {
      handle.dataset.vtmBound = '1'
      handle.addEventListener('pointerdown', (event) => {
        event.preventDefault()
        const pointerId = event.pointerId
        handle.setPointerCapture(pointerId)
        const startX = event.clientX
        const startY = event.clientY
        const originWidth = this.position.width
        const originHeight = this.position.height

        const onMove = (moveEvent) => {
          this.setPosition({
            width: Math.max(MIN_WIDTH, originWidth + (moveEvent.clientX - startX)),
            height: Math.max(MIN_HEIGHT, originHeight + (moveEvent.clientY - startY))
          })
        }
        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          handle.releasePointerCapture(pointerId)
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
      })
    }

    root.querySelector('[data-action="close-app"]')?.addEventListener('click', () => this.close())

    root.querySelectorAll('[data-action="set-mode"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (!game.user.isGM) return
        await setMode(btn.dataset.mode)
        this.render()
      })
    })

    root.querySelector('[data-action="toggle-fx"]')?.addEventListener('click', async () => {
      await game.settings.set(MODULE_ID, 'jukeboxFxOn', !(game.settings.get(MODULE_ID, 'jukeboxFxOn') ?? true))
      this.render()
    })

    const settingsWrap = root.querySelector('.vtm-jbx-settings-wrap')
    root.querySelector('[data-action="toggle-settings"]')?.addEventListener('click', (event) => {
      event.stopPropagation()
      const pop = settingsWrap?.querySelector('.vtm-jbx-settings-pop')
      if (!pop) return
      pop.hidden = !pop.hidden
      if (!pop.hidden) {
        const onOutside = (e) => {
          if (!settingsWrap.contains(e.target)) { pop.hidden = true; document.removeEventListener('pointerdown', onOutside) }
        }
        document.addEventListener('pointerdown', onOutside)
      }
    })

    root.querySelector('[data-action="open-moods"]')?.addEventListener('click', () => this._switchTab('moods'))
    root.querySelector('[data-action="back-to-jukebox"]')?.addEventListener('click', () => this._switchTab('jukebox'))

    const openYoutubeBtn = root.querySelector('[data-action="open-youtube"]')
    if (openYoutubeBtn) {
      openYoutubeBtn.dataset.url = context.jukebox.currentUrl
      openYoutubeBtn.addEventListener('click', (event) => {
        const url = event.currentTarget.dataset.url
        if (url) window.open(url, '_blank', 'noopener')
      })
    }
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
    const search = root.querySelector('.vtm-jbx-playlist-search')
    search?.addEventListener('input', () => this._applyFilter(root))

    root.querySelectorAll('[data-action="select-playlist"]').forEach(el => {
      el.addEventListener('click', () => {
        this._jbActivePlaylistId = el.dataset.playlistId
        this.render()
      })
    })

    root.querySelector('[data-action="new-playlist"]')?.addEventListener('click', async () => {
      const name = prompt('Name this playlist:', 'New Playlist')
      if (name === null) return
      await createPlaylist(name.trim() || 'New Playlist')
      this.render()
    })

    root.querySelectorAll('[data-action="rename-playlist"]').forEach(btn => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation()
        const playlist = getPlaylists().find(p => p.id === btn.dataset.playlistId)
        const name = prompt('Rename this playlist:', playlist?.name ?? '')
        if (!name) return
        await renamePlaylist(btn.dataset.playlistId, name.trim())
        this.render()
      })
    })

    root.querySelectorAll('[data-action="delete-playlist"]').forEach(btn => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation()
        const playlist = getPlaylists().find(p => p.id === btn.dataset.playlistId)
        if (!confirm(`Delete the playlist "${playlist?.name ?? 'this one'}"? This can't be undone.`)) return
        await deletePlaylist(btn.dataset.playlistId)
        if (this._jbActivePlaylistId === btn.dataset.playlistId) this._jbActivePlaylistId = null
        this.render()
      })
    })

    root.querySelector('[data-action="add-track-form"]')?.addEventListener('submit', async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const input = form.querySelector('.vtm-jb-add-input')
      const message = form.parentElement.querySelector('.vtm-jb-add-message')
      const showMessage = (text, isError) => { message.textContent = text; message.classList.toggle('is-error', !!isError); message.hidden = !text }

      const videoId = parseYouTubeId(input.value)
      if (!videoId) { showMessage("That doesn't look like a YouTube link.", true); return }
      if (!this._jbActivePlaylistId) { showMessage('Pick or create a playlist first.', true); return }
      if (isDuplicateTrack(this._jbActivePlaylistId, videoId)) { showMessage('Already queued in this playlist.', true); return }

      const button = form.querySelector('.vtm-jb-add-btn')
      button.disabled = true
      showMessage('Looking up...', false)
      const meta = await fetchYouTubeMeta(videoId)
      await requestAction('addTrack', { playlistId: this._jbActivePlaylistId, videoId, meta, addedBy: game.user.name })
      input.value = ''
      this.render()
    })

    root.querySelectorAll('[data-action="jump-track"]').forEach(el => {
      el.addEventListener('click', async () => {
        await requestAction('jumpToTrack', { playlistId: this._jbActivePlaylistId, trackIndex: Number(el.dataset.index) })
      })
    })

    root.querySelectorAll('[data-action="remove-track"]').forEach(btn => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation()
        await requestAction('removeTrack', { playlistId: this._jbActivePlaylistId, trackId: btn.dataset.trackId })
      })
    })

    this._bindDragReorder(root)

    root.querySelector('[data-action="toggle-play"]')?.addEventListener('click', () => requestAction('togglePlayPause', { playlistId: this._jbActivePlaylistId }))
    root.querySelector('[data-action="prev"]')?.addEventListener('click', () => requestAction('prev'))
    root.querySelector('[data-action="next"]')?.addEventListener('click', () => requestAction('next'))
    root.querySelector('[data-action="cycle-loop"]')?.addEventListener('click', () => requestAction('cycleLoop'))
    root.querySelector('[data-action="toggle-shuffle"]')?.addEventListener('click', () => requestAction('toggleShuffle'))

    root.querySelector('[data-action="seek-back"]')?.addEventListener('click', () => this._seekRelative(-10))
    root.querySelector('[data-action="seek-forward"]')?.addEventListener('click', () => this._seekRelative(10))
    this._bindSeekBar(root)

    root.querySelector('[data-action="toggle-mute"]')?.addEventListener('click', async () => {
      const muted = !(game.settings.get(MODULE_ID, 'jukeboxMuted') ?? false)
      await game.settings.set(MODULE_ID, 'jukeboxMuted', muted)
      const player = getYouTubePlayer()
      if (muted) player?.mute?.(); else player?.unMute?.()
      this.render()
    })

    const presetSelect = root.querySelector('.vtm-jb-preset-select')
    if (presetSelect) {
      presetSelect.value = getPreset()
      presetSelect.addEventListener('change', async () => { await setPreset(presetSelect.value); this.render() })
    }

    const volume = root.querySelector('.vtm-jb-volume-slider')
    const volumeRow = root.querySelector('.vtm-jb-volume-row')
    if (volume) {
      volume.value = game.settings.get(MODULE_ID, 'jukeboxVolume') ?? 70
      volumeRow?.style.setProperty('--vol-percent', `${volume.value}%`)
      volume.addEventListener('input', () => {
        const v = Number(volume.value)
        getYouTubePlayer()?.setVolume?.(v)
        game.settings.set(MODULE_ID, 'jukeboxVolume', v)
        volumeRow?.style.setProperty('--vol-percent', `${v}%`)
      })
    }

    root.querySelector('.vtm-jbx-enable-audio')?.addEventListener('click', () => {
      const player = getYouTubePlayer()
      try { player?.playVideo?.() } catch { /* still blocked — nothing more we can do from here */ }
    })
  }

  _applyFilter (root) {
    const q = (root.querySelector('.vtm-jbx-playlist-search')?.value ?? '').trim().toLowerCase()
    root.querySelectorAll('.vtm-jb-playlist-row').forEach(row => {
      row.style.display = !q || (row.dataset.name ?? '').toLowerCase().includes(q) ? '' : 'none'
    })
  }

  _bindDragReorder (root) {
    const rows = root.querySelectorAll('.vtm-jb-track-row[draggable="true"]')
    rows.forEach(row => {
      row.addEventListener('dragstart', (event) => {
        this._draggedTrackId = row.dataset.trackId
        row.classList.add('is-dragging')
        event.dataTransfer.effectAllowed = 'move'
      })
      row.addEventListener('dragend', () => row.classList.remove('is-dragging'))
      row.addEventListener('dragover', (event) => {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        row.classList.add('is-drop-target')
      })
      row.addEventListener('dragleave', () => row.classList.remove('is-drop-target'))
      row.addEventListener('drop', async (event) => {
        event.preventDefault()
        row.classList.remove('is-drop-target')
        if (!this._draggedTrackId || this._draggedTrackId === row.dataset.trackId) return
        await requestAction('reorderTrackTo', { playlistId: this._jbActivePlaylistId, trackId: this._draggedTrackId, toIndex: Number(row.dataset.index) })
        this._draggedTrackId = null
      })
    })
  }

  _seekRelative (deltaSeconds) {
    const player = getYouTubePlayer()
    const duration = player?.getDuration?.() ?? 0
    if (!duration) return
    const current = player?.getCurrentTime?.() ?? 0
    requestAction('seek', { seconds: Math.max(0, Math.min(duration, current + deltaSeconds)) })
  }

  _bindSeekBar (root) {
    const bar = root.querySelector('.vtm-jb-progress')
    if (!bar) return
    const track = bar.querySelector('.vtm-jb-progress-track')
    const fill = bar.querySelector('.vtm-jb-progress-fill')

    const fractionAt = (clientX) => {
      const rect = track.getBoundingClientRect()
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    }

    bar.addEventListener('pointerdown', (event) => {
      const duration = getYouTubePlayer()?.getDuration?.() ?? 0
      if (!duration) return
      this._seeking = true
      bar.setPointerCapture(event.pointerId)
      fill.style.width = `${fractionAt(event.clientX) * 100}%`

      const onMove = (moveEvent) => { fill.style.width = `${fractionAt(moveEvent.clientX) * 100}%` }
      const onUp = (upEvent) => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        this._seeking = false
        requestAction('seek', { seconds: fractionAt(upEvent.clientX) * duration })
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })

    bar.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') this._seekRelative(-5)
      else if (event.key === 'ArrowRight') this._seekRelative(5)
    })
  }

  /** Cosmetic only — the actual synced state never includes live playback position, so this just polls the local hidden player for a smooth-looking progress bar and elapsed/total time, and shows the "click to enable audio" prompt if this client's player is still stuck paused despite the shared state saying it should be playing. */
  _startProgressTimer (root) {
    if (this._progressTimer) clearInterval(this._progressTimer)
    const fill = root.querySelector('.vtm-jb-progress-fill')
    const elapsedEl = root.querySelector('.vtm-jb-time-elapsed')
    const totalEl = root.querySelector('.vtm-jb-time-total')
    const prompt = root.querySelector('.vtm-jbx-enable-audio')
    if (!fill) return

    this._progressTimer = setInterval(() => {
      const player = getYouTubePlayer()
      const duration = player?.getDuration?.() ?? 0
      const current = player?.getCurrentTime?.() ?? 0
      if (!this._seeking) fill.style.width = duration > 0 ? `${Math.min(100, (current / duration) * 100)}%` : '0%'
      if (elapsedEl) elapsedEl.textContent = fmtTime(current)
      if (totalEl) totalEl.textContent = fmtTime(duration)

      if (prompt) {
        const shouldBePlaying = getNowPlaying().isPlaying
        const stuck = shouldBePlaying && player?.getPlayerState?.() !== 1 // 1 = YT.PlayerState.PLAYING
        prompt.hidden = !stuck
      }
    }, 500)
  }
}
