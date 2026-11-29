/**
 * VtM Chronicle Suite — Ambiance: the window
 *
 * NOT an ApplicationV2. Two attempts at an ApplicationV2 with
 * `window.frame: false` both still opened pinned off-screen — something in
 * Foundry's own position handling doesn't cooperate with a frameless app,
 * and fighting it with setPosition() overrides after the fact didn't hold
 * up. This follows the pattern this suite's own sibling project
 * (vtm-chronicle-phone) and the DnD Slate modules both already use for a
 * genuinely standalone window: a plain `<div>` appended straight to
 * `document.body`, positioned with CSS (`left/top: 50%` +
 * `transform: translate(-50%, -50%)` to center by default, swapped for
 * explicit pixel values the moment it's actually dragged or resized — the
 * same "cancel the centering transform" trick those shells use), rendered
 * with Foundry's own `renderTemplate()` (the same renderer
 * HandlebarsApplicationMixin uses internally, just called directly) rather
 * than through the Application lifecycle at all.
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
  setMyPreset,
  getMyPreset,
  getTablePreset,
  parseYouTubeId,
  fetchYouTubeMeta,
  isDuplicateTrack,
  playlistCover,
  requestAction,
  parseYouTubePlaylistId,
  hasPlaylistAlongsideVideo,
  fetchYouTubePlaylistTitle,
  mapLimited,
  applyJukeboxVolume,
  currentTrackIndex,
  isLocallyPaused,
  setLocallyPaused,
  isLocallyMuted,
  setLocallyMuted,
  listeners
} from './jukebox-data.js'

import { getYouTubePlayer, readYouTubePlaylist } from './youtube-player.js'

import {
  BED_KEEP,
  BED_SILENCE,
  SKIN_KEEP,
  getVenues,
  addVenue,
  addStarterVenues,
  updateVenue,
  removeVenue,
  getCurrentVenue,
  triggerVenue
} from './venue-data.js'

import { muffleState } from './muffle.js'

const TEMPLATE_PATH = `modules/${MODULE_ID}/templates/ambiance-app.hbs`
const MIN_WIDTH = 760
const MIN_HEIGHT = 560

/** A playlist's made-up radio station for the Car Radio dial: a stable FM frequency (88.1 to 107.9, odd tenths like real US stations) and K-call letters (west of the Mississippi), both derived from the playlist's id so they never change. */
function stationFor (playlist) {
  if (!playlist) return { freq: '--.-', call: 'SCAN' }
  let h = 2166136261
  for (const ch of String(playlist.id)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0 }
  const freq = (88.1 + (h % 100) * 0.2).toFixed(1)
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const call = 'K' + [0, 1, 2].map(i => letters[(h >>> (i * 5 + 7)) % 26]).join('')
  return { freq, call }
}

const MUFFLE_LABELS = {
  hunger: 'Hunger 5: the music is far away',
  frenzy: 'Frenzy: you can barely hear it'
}

function fmtTime (seconds) {
  const s = Math.max(0, Math.floor(seconds || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export class AmbianceApp {
  el = null
  tab = 'jukebox'
  _jbActivePlaylistId = null
  _progressTimer = null
  _seeking = false
  _draggedTrackId = null

  get isOpen () {
    return !!this.el && !this.el.hidden
  }

  /** Creates the permanent frame element once — appended straight to document.body, never recreated or removed, exactly like the hidden YouTube player and the toggle button. Only its *contents* (via render()) and its hidden attribute (via open()/close()) ever change after this. */
  _ensureCreated () {
    if (this.el) return
    this.el = document.createElement('div')
    this.el.id = 'vtm-ambiance-frame'
    this.el.hidden = true
    document.body.appendChild(this.el)

    const savedPos = game.settings.get(MODULE_ID, 'jukeboxWindowPos')
    if (savedPos?.left && savedPos?.top) {
      this.el.style.left = savedPos.left
      this.el.style.top = savedPos.top
      this.el.style.transform = 'none'
    }
    const savedSize = game.settings.get(MODULE_ID, 'jukeboxWindowSize')
    if (savedSize?.width && savedSize?.height) {
      this.el.style.width = savedSize.width
      this.el.style.height = savedSize.height
    }

    this._bindFrameChrome()
  }

  /**
   * Dragging (from the header, excluding its own buttons/inputs/selects)
   * and resizing (from the corner handle) — bound ONCE, directly on the
   * permanent frame element via delegation, rather than re-bound on every
   * render like the rest of this file's listeners. The header and resize
   * handle both get torn down and recreated by every render() (same as
   * everything else in the template), so binding on the stable parent is
   * what keeps a drag or resize gesture from being cut off mid-motion by a
   * sync update landing at the wrong moment.
   */
  _bindFrameChrome () {
    let mode = null // 'drag' | 'resize'
    let startX, startY, originLeft, originTop, originWidth, originHeight, pointerId

    this.el.addEventListener('pointerdown', (event) => {
      const onHandle = event.target.closest('.vtm-jbx-resize-handle')
      const onHeader = event.target.closest('.vtm-jbx-header, .vtm-jbx-mini-drag')
      if (!onHandle && !onHeader) return
      if (onHeader && event.target.closest('button, select, input, a')) return
      // The mini player is a fixed size; only the full window resizes.
      if (onHandle && this.el.classList.contains('is-mini')) return

      mode = onHandle ? 'resize' : 'drag'
      event.preventDefault()
      pointerId = event.pointerId
      this.el.setPointerCapture(pointerId)

      // First real drag/resize cancels the CSS-centered default (left/top:
      // 50% + transform: translate(-50%, -50%)) in favor of explicit pixel
      // values, from wherever it actually currently sits on screen.
      const rect = this.el.getBoundingClientRect()
      this.el.style.left = `${rect.left}px`
      this.el.style.top = `${rect.top}px`
      this.el.style.transform = 'none'

      startX = event.clientX
      startY = event.clientY
      originLeft = rect.left
      originTop = rect.top
      originWidth = rect.width
      originHeight = rect.height

      const onMove = (moveEvent) => {
        if (mode === 'drag') {
          this.el.style.left = `${originLeft + (moveEvent.clientX - startX)}px`
          this.el.style.top = `${originTop + (moveEvent.clientY - startY)}px`
        } else {
          this.el.style.width = `${Math.max(MIN_WIDTH, originWidth + (moveEvent.clientX - startX))}px`
          this.el.style.height = `${Math.max(MIN_HEIGHT, originHeight + (moveEvent.clientY - startY))}px`
        }
      }
      const onUp = async () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        this.el.releasePointerCapture(pointerId)
        if (mode === 'drag') await game.settings.set(MODULE_ID, 'jukeboxWindowPos', { left: this.el.style.left, top: this.el.style.top })
        else await game.settings.set(MODULE_ID, 'jukeboxWindowSize', { width: this.el.style.width, height: this.el.style.height })
        mode = null
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    })
  }

  /** Re-centers only if the frame is mostly off-screen (e.g. a saved position from a since-resized display) — a GM's own deliberate drag near an edge is left alone. */
  _clampToViewport () {
    const rect = this.el.getBoundingClientRect()
    const offscreen = rect.right < 80 || rect.left > window.innerWidth - 80 || rect.bottom < 40 || rect.top > window.innerHeight - 40
    if (!offscreen) return
    this.el.style.left = `${Math.max(8, Math.round((window.innerWidth - rect.width) / 2))}px`
    this.el.style.top = `${Math.max(8, Math.round((window.innerHeight - rect.height) / 2))}px`
    this.el.style.transform = 'none'
  }

  async open () {
    this._ensureCreated()
    if (this.el.hidden) game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('open')
    this.el.hidden = false
    this._clampToViewport()
    await this.render()
  }

  close () {
    if (this._progressTimer) { clearInterval(this._progressTimer); this._progressTimer = null }
    if (this.el && !this.el.hidden) game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('close')
    if (this.el) this.el.hidden = true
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

    // Venue editor rows. Select values are set from data-value after render
    // (see _bindVenues), not with an equality helper in the template.
    const playlists = getPlaylists()
    const venueRows = getVenues().map(v => ({
      ...v,
      bedLevel: Number.isFinite(Number(v.bedLevel)) ? Number(v.bedLevel) : 0.35,
      bedPercent: Math.round((Number(v.bedLevel) || 0) * 100)
    }))

    return {
      isGM: game.user.isGM,
      presets,
      currentMoodId: currentId,
      currentMoodName: active?.name ?? '',
      canSkip: !!active && active.tracks.length > 1,
      trackPosition: active && active.tracks.length > 1 ? `Track ${(active.activeTrackIndex ?? 0) + 1} of ${active.tracks.length}` : '',
      hasPresets: presets.length > 0,
      venueRows,
      hasVenues: venueRows.length > 0,
      venuePlaylistOptions: playlists.map(p => ({ id: p.id, name: p.name })),
      venueMoodOptions: presets.map(p => ({ id: p.id, name: p.name })),
      venueSkinOptions: JUKEBOX_PRESETS,
      BED_KEEP,
      BED_SILENCE,
      SKIN_KEEP,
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

    const nowIndex = currentTrackIndex(now)
    const listenerRows = listeners()
    const localPaused = isLocallyPaused()
    const tracks = (activePlaylist?.tracks ?? []).map((t, index) => ({
      ...t,
      index,
      position: index + 1,
      current: activePlaylist?.id === now.playlistId && index === nowIndex
    }))
    const currentTrack = tracks.find(t => t.current)
    const venue = getCurrentVenue()
    const station = stationFor(playlists.find(p => p.id === now.playlistId) ?? activePlaylist)
    const muffle = muffleState()
    const presetMeta = JUKEBOX_PRESETS.find(p => p.id === presetId)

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
      // Someone who can't drive the shared Jukebox still gets a working play/pause: it pauses the music on their own computer only.
      playIcon: (now.isPlaying && !localPaused) ? 'fa-pause' : 'fa-play',
      playTitle: localPaused ? 'Rejoin the music' : (canOp ? 'Play / Pause for everyone' : 'Pause / play just for you'),
      localPaused,
      hearsMusic: now.isPlaying && !localPaused,
      loopLabel: { off: '', all: 'ALL', one: '1' }[now.loopMode] ?? '',
      shuffle: !!now.shuffle,
      isPlaying: now.isPlaying && !localPaused,
      modeClass: isCarRadio ? 'car-radio' : 'jukebox',
      isJukeboxMode: !isCarRadio,
      isCarRadioMode: isCarRadio,
      modeIcon: isCarRadio ? 'fa-car' : 'fa-crown',
      modeStatusLabel: isCarRadio ? 'CAR RADIO' : 'GM CONTROL',
      modeStatusText: isCarRadio ? 'Car Radio: everyone drives' : 'Storyteller at the decks',
      mini: !!game.settings.get(MODULE_ID, 'jukeboxMini'),
      requestsLabel: isCarRadio ? 'ON' : 'OFF',
      listenerCount: listenerRows.filter(l => l.status === 'listening').length,
      listenerTotal: listenerRows.length,
      listenerRows,
      listenerWarn: listenerRows.some(l => l.tone === 'warn'),
      preset: presetId,
      presetName: presetMeta?.name ?? '',
      tagline: presetMeta?.tagline ?? 'Connected',
      venues: game.user.isGM ? getVenues().map(v => ({ id: v.id, name: v.name, icon: v.icon, color: v.color, isActive: v.id === venue?.id })) : [],
      venueName: venue?.name ?? '',
      venueIcon: venue?.icon ?? 'fa-solid fa-location-dot',
      stationFreq: station.freq,
      stationCall: station.call,
      muffled: muffle.on,
      muffleReason: muffle.reason,
      muffleLabel: MUFFLE_LABELS[muffle.reason] ?? '',
      presetOptions: JUKEBOX_PRESETS,
      tablePresetName: JUKEBOX_PRESETS.find(p => p.id === getTablePreset())?.name ?? '',
      fxOn: game.settings.get(MODULE_ID, 'jukeboxFxOn') ?? true,
      muteIcon: isLocallyMuted() ? 'fa-volume-xmark' : 'fa-volume-high',
      muted: isLocallyMuted(),
      chronicleName: game.world.title || 'This Chronicle'
    }
  }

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
  async render () {
    if (!this.el) return
    const root = this.el

    this._editorOpen = root.querySelector('.vtm-amb-editor')?.open ?? false
    const addInput = root.querySelector('.vtm-jb-add-input')
    this._addInputValue = addInput?.value ?? ''
    this._addInputFocused = document.activeElement === addInput
    this._playlistSearch = root.querySelector('.vtm-jbx-playlist-search')?.value ?? ''
    // Only a pop that exists and is showing stays open (the first render has none, and used to open it).
    const settingsPop = root.querySelector('.vtm-jbx-settings-pop')
    this._settingsOpen = !!settingsPop && !settingsPop.hidden

    const context = await this._prepareContext()
    root.innerHTML = await foundry.applications.handlebars.renderTemplate(TEMPLATE_PATH, context)
    root.classList.toggle('is-mini', !!context.jukebox.mini)

    if (this._editorOpen) {
      const details = root.querySelector('.vtm-amb-editor')
      if (details) details.open = true
    }

    if (this._addInputValue) {
      const freshInput = root.querySelector('.vtm-jb-add-input')
      if (freshInput) {
        freshInput.value = this._addInputValue
        if (this._addInputFocused) freshInput.focus()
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
    this._bindVenues(root)
    this._bindJukebox(root)
    this._startProgressTimer(root)
    this._applyFilter(root)
  }

  _applyTabVisibility (root) {
    root.querySelectorAll('.vtm-amb-tab-panel').forEach(panel => { panel.style.display = panel.dataset.tab === this.tab ? '' : 'none' })
  }

  _switchTab (tab) {
    this.tab = tab
    this._applyTabVisibility(this.el)
  }

  // --------------------------------------------------------- window chrome
  // Drag and resize are bound once in _bindFrameChrome (see above) — only
  // the simple one-shot actions below get rebound on every render, same as
  // the rest of this file.

  _bindWindowChrome (root, context) {
    root.querySelector('[data-action="close-app"]')?.addEventListener('click', () => this.close())

    root.querySelector('[data-action="toggle-mini"]')?.addEventListener('click', async () => {
      const mini = !game.settings.get(MODULE_ID, 'jukeboxMini')
      await game.settings.set(MODULE_ID, 'jukeboxMini', mini)
      if (mini) this.tab = 'jukebox'
      await this.render()
      this._clampToViewport()
    })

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
    root.querySelectorAll('[data-action="back-to-jukebox"]').forEach(btn => btn.addEventListener('click', () => this._switchTab('jukebox')))
    root.querySelectorAll('[data-action="open-venues"]').forEach(btn => btn.addEventListener('click', () => {
      const pop = root.querySelector('.vtm-jbx-settings-pop')
      if (pop) pop.hidden = true
      this._switchTab('venues')
    }))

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

  // ------------------------------------------------------------- venues

  _bindVenues (root) {
    root.querySelectorAll('[data-action="trigger-venue"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        btn.disabled = true
        try { await triggerVenue(btn.dataset.venueId) } finally { this.render() }
      })
    })

    if (!game.user.isGM) return

    root.querySelectorAll('.vtm-venue-row select[data-value]').forEach(sel => { sel.value = sel.dataset.value })

    root.querySelector('[data-action="add-venue"]')?.addEventListener('click', async () => { await addVenue(); this.render() })
    root.querySelector('[data-action="add-starter-venues"]')?.addEventListener('click', async () => { await addStarterVenues(); this.render() })

    root.querySelectorAll('[data-action="delete-venue"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const row = btn.closest('[data-venue-id]')
        const venue = getVenues().find(v => v.id === row.dataset.venueId)
        if (!confirm(`Delete the "${venue?.name ?? 'this'}" venue? Its playlist and mood are kept.`)) return
        await removeVenue(row.dataset.venueId)
        this.render()
      })
    })

    root.querySelectorAll('.vtm-venue-field').forEach(input => {
      input.addEventListener('change', async () => {
        const row = input.closest('[data-venue-id]')
        const field = input.dataset.field
        const value = field === 'bedLevel' ? Number(input.value) : input.value
        await updateVenue(row.dataset.venueId, { [field]: value })
        this.render()
      })
    })

    root.querySelectorAll('[data-action="test-venue"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        await triggerVenue(btn.closest('[data-venue-id]').dataset.venueId)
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

      const listId = parseYouTubePlaylistId(input.value)
      if (listId) { await this._importPlaylist(listId, form, input, showMessage); return }

      const videoId = parseYouTubeId(input.value)
      if (!videoId) { showMessage("That doesn't look like a YouTube link.", true); return }
      const mixedLink = hasPlaylistAlongsideVideo(input.value)
      // No playlist picked yet? addTrack below finds-or-creates a default
      // "Quick Queue" rather than requiring playlist admin before a first song.
      if (this._jbActivePlaylistId && isDuplicateTrack(this._jbActivePlaylistId, videoId)) { showMessage('Already queued in this playlist.', true); return }

      const button = form.querySelector('.vtm-jb-add-btn')
      button.disabled = true
      showMessage('Looking up...', false)
      const meta = await fetchYouTubeMeta(videoId)
      const result = await requestAction('addTrack', { playlistId: this._jbActivePlaylistId, videoId, meta, addedBy: game.user.name })
      if (result?.ok === false) {
        // requestAction already popped a ui.notifications warning for this —
        // leave what they typed in place so they aren't stuck retyping it.
        button.disabled = false
        showMessage('', false)
        return
      }
      input.value = ''
      this._addInputValue = ''
      if (mixedLink) {
        this._flash = 'Queued that one song. To bring in the whole playlist, paste the playlist page link (youtube.com/playlist?list=...).'
      }
      await this.render()
      this._showFlash(root)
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

    root.querySelectorAll('[data-action="toggle-play"]').forEach(btn => btn.addEventListener('click', () => {
      // A personal pause is lifted first, by anyone; only then does the button drive the shared Jukebox (if this person may).
      if (isLocallyPaused()) { setLocallyPaused(false); return }
      if (canOperate()) requestAction('togglePlayPause', { playlistId: this._jbActivePlaylistId })
      else setLocallyPaused(true)
    }))
    // Mini player: one button steps through the styles (players: their own window; GM: the table's).
    root.querySelector('[data-action="cycle-style"]')?.addEventListener('click', async () => {
      const ids = JUKEBOX_PRESETS.map(p => p.id)
      if (game.user.isGM) {
        await setPreset(ids[(ids.indexOf(getPreset()) + 1) % ids.length])
      } else {
        const cycle = ['', ...ids]
        await setMyPreset(cycle[(cycle.indexOf(getMyPreset()) + 1) % cycle.length])
      }
      this.render()
    })
    root.querySelectorAll('[data-action="toggle-local-pause"]').forEach(btn => btn.addEventListener('click', (event) => {
      event.stopPropagation()
      setLocallyPaused(!isLocallyPaused())
    }))
    root.querySelector('[data-action="prev"]')?.addEventListener('click', () => requestAction('prev'))
    root.querySelector('[data-action="next"]')?.addEventListener('click', () => requestAction('next'))
    root.querySelector('[data-action="cycle-loop"]')?.addEventListener('click', () => requestAction('cycleLoop'))
    root.querySelector('[data-action="toggle-shuffle"]')?.addEventListener('click', () => requestAction('toggleShuffle'))

    root.querySelector('[data-action="seek-back"]')?.addEventListener('click', () => this._seekRelative(-10))
    root.querySelector('[data-action="seek-forward"]')?.addEventListener('click', () => this._seekRelative(10))
    this._bindSeekBar(root)

    // One press can reach this twice in Car Radio (the knob's own click handling plus the button's), which used to mute and
    // immediately un-mute again; a second call within a moment is ignored.
    const toggleMute = async () => {
      const t = Date.now()
      if (t - (this._lastMuteToggle ?? 0) < 400) return
      this._lastMuteToggle = t
      await setLocallyMuted(!isLocallyMuted())
      this.render()
    }
    root.querySelectorAll('[data-action="toggle-mute"]').forEach(btn => btn.addEventListener('click', toggleMute))

    const presetSelect = root.querySelector('.vtm-jb-preset-select')
    if (presetSelect) {
      // The GM sets the table's look; a player only ever changes their own window.
      presetSelect.value = game.user.isGM ? getPreset() : getMyPreset()
      presetSelect.addEventListener('change', async () => {
        if (game.user.isGM) await setPreset(presetSelect.value)
        else await setMyPreset(presetSelect.value)
        this.render()
      })
    }

    const volume = root.querySelector('.vtm-jb-volume-slider')
    const volumeRow = root.querySelector('.vtm-jb-volume-row')
    if (volume) {
      volume.value = game.settings.get(MODULE_ID, 'jukeboxVolume') ?? 70
      volumeRow?.style.setProperty('--vol-percent', `${volume.value}%`)
      volume.addEventListener('input', () => {
        const v = Number(volume.value)
        applyJukeboxVolume(v) // keeps any Beast muffle on top of the new level
        game.settings.set(MODULE_ID, 'jukeboxVolume', v)
        volumeRow?.style.setProperty('--vol-percent', `${v}%`)
      })

      // Car Radio's volume control is a rotary-styled knob only ~40px
      // across — dragging the native range input's own (horizontal) drag
      // axis inside that tiny circle was the "finicky" part, since a
      // couple of pixels of horizontal movement swings the whole 0-100
      // range. A vertical drag anywhere on the knob computes the new value
      // instead (push up to raise it, like a fader), then just sets
      // .value and fires the same 'input' handling above. The real
      // <input> stays in the tab order for keyboard/screen-reader use —
      // only pointer dragging is rerouted (see the matching pointer-events
      // rule in ambiance.css) — and a drag short enough to look like a
      // plain click still toggles mute, same as clicking the icon does
      // outside Car Radio.
      if (volumeRow) {
        volumeRow.addEventListener('pointerdown', (event) => {
          if (root.querySelector('.vtm-jbx-body')?.dataset.mode !== 'car-radio') return
          event.preventDefault()
          volumeRow.setPointerCapture(event.pointerId)
          const startY = event.clientY
          const startValue = Number(volume.value)
          let moved = false

          const onMove = (moveEvent) => {
            const dy = startY - moveEvent.clientY
            if (Math.abs(dy) > 3) moved = true
            volume.value = Math.max(0, Math.min(100, Math.round(startValue + dy / 1.5)))
            volume.dispatchEvent(new Event('input', { bubbles: true }))
          }
          const onUp = () => {
            window.removeEventListener('pointermove', onMove)
            window.removeEventListener('pointerup', onUp)
            volumeRow.releasePointerCapture(event.pointerId)
            if (!moved) toggleMute()
          }
          window.addEventListener('pointermove', onMove)
          window.addEventListener('pointerup', onUp)
        })
      }
    }

    root.querySelector('.vtm-jbx-enable-audio')?.addEventListener('click', () => {
      const player = getYouTubePlayer()
      try { player?.playVideo?.() } catch { /* still blocked — nothing more we can do from here */ }
    })
  }

  /** A message that has to survive the re-render a successful add causes. */
  _showFlash (root) {
    if (!this._flash) return
    const message = this.el?.querySelector('.vtm-jb-add-message')
    if (message) { message.textContent = this._flash; message.classList.remove('is-error'); message.hidden = false }
    this._flash = null
  }

  /**
   * A pasted playlist link: read its song ids with a throwaway hidden
   * player, look each title up a few at a time, then write them all at
   * once. A GM gets a new Jukebox playlist named after the YouTube one; a
   * player in Car Radio adds the songs to the playlist being browsed.
   */
  async _importPlaylist (listId, form, input, showMessage) {
    const button = form.querySelector('.vtm-jb-add-btn')
    button.disabled = true
    input.disabled = true
    try {
      showMessage('Reading the playlist from YouTube...', false)
      const [ids, title] = await Promise.all([readYouTubePlaylist(listId), game.user.isGM ? fetchYouTubePlaylistTitle(listId) : null])
      if (!ids.length) { showMessage("Couldn't read that playlist. It may be private, empty, or a YouTube Mix.", true); return }
      const items = await mapLimited(ids, 5, async (videoId) => ({ videoId, meta: await fetchYouTubeMeta(videoId) }),
        (done, total) => showMessage(`Looking up songs: ${done} of ${total}...`, false))
      const result = await requestAction('addTracks', {
        playlistId: this._jbActivePlaylistId,
        items,
        addedBy: game.user.name,
        newPlaylistName: game.user.isGM ? (title || 'Imported Playlist') : null
      })
      if (result?.ok === false) return
      if (result.playlistId) this._jbActivePlaylistId = result.playlistId
      input.value = ''
      this._addInputValue = ''
      const skipped = items.length - (result.added ?? 0)
      this._flash = `Added ${result.added ?? 0} song${result.added === 1 ? '' : 's'}${game.user.isGM ? ` as "${title || 'Imported Playlist'}"` : ''}.${skipped ? ` ${skipped} already there.` : ''}`
      await this.render()
      this._showFlash(this.el)
    } catch (err) {
      console.error(`${MODULE_ID} | playlist import failed`, err)
      showMessage('That import failed. See the browser console for details.', true)
    } finally {
      button.disabled = false
      input.disabled = false
    }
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
        const shouldBePlaying = getNowPlaying().isPlaying && !isLocallyPaused()
        const stuck = shouldBePlaying && player?.getPlayerState?.() !== 1 // 1 = YT.PlayerState.PLAYING
        prompt.hidden = !stuck
      }
    }, 500)
  }
}
