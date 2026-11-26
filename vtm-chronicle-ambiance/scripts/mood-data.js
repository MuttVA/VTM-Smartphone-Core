/**
 * VtM Chronicle Suite — Ambiance: mood data and playback
 *
 * A "mood" is a GM-defined preset (name, icon, accent color, an ordered
 * list of audio tracks, a loop setting, an optional target scene darkness,
 * a volume) stored as a plain array in a world setting — there's no
 * per-mood document, just data, so the editor can add/reorder/delete
 * freely without touching Foundry's document layer at all.
 *
 * Only ONE of a mood's tracks plays at a time (`activeTrackIndex`, part of
 * the preset itself) — a mood's track list is a rotation to skip through
 * during play, not layers meant to play simultaneously. Triggering a mood
 * fresh from the palette always starts at track 0; `skipTrack` advances
 * the currently-active mood to the next one, wrapping around.
 *
 * Playback is built on a real Foundry Playlist the module owns (flagged
 * `managed: true` so it's found again after a reload without depending on
 * a fixed id) with one PlaylistSound per track. That's deliberate: a real
 * Playlist/PlaylistSound is a normal Foundry document, and Foundry's own
 * client-side audio layer already keeps every connected player's actual
 * playback in sync with that document's state — an ad-hoc client-side
 * Sound object would only ever play for whoever called .play() locally.
 *
 * Each PlaylistSound's own `fade` field (milliseconds) is set once, so
 * Foundry's native per-client fade-in/fade-out on play/stop does the audio
 * crossfade — this leans on tested core behavior rather than a hand-rolled
 * one. Scene darkness is NOT handled the same way: a first version passed
 * `animateDarkness` as an update option assuming Foundry would ease it
 * natively, but that didn't actually transition smoothly in practice, so
 * `fadeDarkness` below now drives it manually in small steps instead —
 * fully within this module's control, not a guess about core behavior.
 */

export const MODULE_ID = 'vtm-chronicle-ambiance'
const MANAGED_FLAG = 'managed'
const PLAYLIST_NAME = 'Chronicle Ambiance'
export const FADE_MS = 2500
const DARKNESS_STEPS = 20

export function emptyPreset () {
  return {
    id: foundry.utils.randomID(),
    name: 'New Mood',
    icon: 'fa-solid fa-music',
    color: '#c9a227',
    tracks: [],
    activeTrackIndex: 0,
    loop: true,
    darkness: null,
    volume: 0.5
  }
}

export function getPresets () {
  return game.settings.get(MODULE_ID, 'presets') ?? []
}

async function savePresets (presets) {
  await game.settings.set(MODULE_ID, 'presets', presets)
}

export async function addPreset () {
  await savePresets([...getPresets(), emptyPreset()])
}

export async function updatePreset (id, patch) {
  await savePresets(getPresets().map(p => (p.id === id ? { ...p, ...patch } : p)))
}

export async function removePreset (id) {
  await savePresets(getPresets().filter(p => p.id !== id))
}

/**
 * How loud the current mood plays relative to its own volume. A Venue
 * (venue-data.js) that layers a mood UNDER a Jukebox playlist sets this
 * below 1, so the casino floor murmurs under the song instead of fighting
 * it; triggering a mood straight from the palette puts it back to 1.
 */
export function getBedScale () {
  const v = Number(game.settings.get(MODULE_ID, 'bedScale'))
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1
}

export function getCurrentMoodId () {
  return game.settings.get(MODULE_ID, 'currentMood') || ''
}

/** Finds the module's own Playlist by flag (not by a fixed id, which wouldn't survive a world export/import), creating it once if it doesn't exist yet. SIMULTANEOUS mode disables Foundry's own auto-advance — this module decides exactly which single sound plays, not the playlist itself. */
export async function ensurePlaylist () {
  const existing = game.playlists.find(p => p.getFlag(MODULE_ID, MANAGED_FLAG) === true)
  if (existing) return existing
  return Playlist.create({
    name: PLAYLIST_NAME,
    mode: CONST.PLAYLIST_MODES.SIMULTANEOUS,
    playing: true,
    flags: { [MODULE_ID]: { [MANAGED_FLAG]: true } }
  })
}

/** Ensures the playlist has a (silent, stopped) PlaylistSound for every track this preset references, and that each one's fade duration and repeat (loop) setting are current — creating whatever's missing, reusing whatever already exists by path so re-triggering a mood doesn't pile up duplicate sounds. */
async function ensureSounds (playlist, preset) {
  const byPath = new Map(playlist.sounds.map(s => [s.path, s]))
  const missing = preset.tracks.filter(path => !byPath.has(path))
  if (missing.length) {
    const created = await playlist.createEmbeddedDocuments('PlaylistSound', missing.map(path => ({
      name: path.split('/').pop() || path,
      path,
      playing: false,
      repeat: preset.loop ?? true,
      volume: 0,
      fade: FADE_MS
    })))
    for (const sound of created) byPath.set(sound.path, sound)
  }
  const stale = preset.tracks.map(path => byPath.get(path))
    .filter(s => s && (s.fade !== FADE_MS || s.repeat !== (preset.loop ?? true)))
  if (stale.length) await playlist.updateEmbeddedDocuments('PlaylistSound', stale.map(s => ({ _id: s.id, fade: FADE_MS, repeat: preset.loop ?? true })))
  return preset.tracks.map(path => byPath.get(path)).filter(Boolean)
}

/**
 * Eases the current scene's darkness toward `target` in DARKNESS_STEPS
 * increments over FADE_MS — driven entirely by this module (see the file
 * header on why this replaced an assumption about native easing that
 * didn't hold up). Every step is a real Scene#update, so every connected
 * client sees the same staged transition, not just a local visual effect.
 * Deliberately not awaited by its caller — the mood is already "triggered"
 * (audio started, currentMood set) before darkness finishes easing.
 */
async function fadeDarkness (target) {
  if (target === null || target === undefined) return
  const scene = canvas?.scene
  if (!scene) return
  const start = scene.darkness ?? 0
  if (start === target) return
  const stepMs = FADE_MS / DARKNESS_STEPS
  for (let i = 1; i <= DARKNESS_STEPS; i++) {
    const darkness = start + (target - start) * (i / DARKNESS_STEPS)
    await scene.update({ darkness })
    if (i < DARKNESS_STEPS) await new Promise(resolve => setTimeout(resolve, stepMs))
  }
}

/** Stops every sound in the managed playlist except (optionally) one, and starts that one at the preset's configured volume — the shared core of both triggerMood and skipTrack, since both ultimately just mean "play this one track instead of whatever's playing now." */
async function playTrackAt (playlist, preset, index) {
  const sounds = await ensureSounds(playlist, preset)
  const target = sounds[index]

  const updates = playlist.sounds
    .filter(s => s.playing && s.id !== target?.id)
    .map(s => ({ _id: s.id, playing: false }))
  if (target) updates.push({ _id: target.id, playing: true, volume: (preset.volume ?? 0.5) * getBedScale() })
  if (updates.length) await playlist.updateEmbeddedDocuments('PlaylistSound', updates)
}

/**
 * The main trigger: starts this mood's first track (fading in) and stops
 * whatever else was playing (fading out), both via each PlaylistSound's
 * own `fade` duration so every connected client hears the same crossfade
 * at the same moment. Also eases scene darkness in the background. GM-only
 * in practice: only the GM-gated palette and Venues call this.
 * `volumeScale` (0-1) is the Venue's ambient-bed level; see getBedScale.
 */
export async function triggerMood (presetId, { volumeScale = 1 } = {}) {
  const preset = getPresets().find(p => p.id === presetId)
  if (!preset) return

  if (getBedScale() !== volumeScale) await game.settings.set(MODULE_ID, 'bedScale', volumeScale)

  const playlist = await ensurePlaylist()
  await playTrackAt(playlist, preset, 0)
  await updatePreset(presetId, { activeTrackIndex: 0 })

  await game.settings.set(MODULE_ID, 'currentMood', presetId)
  fadeDarkness(preset.darkness).catch(err => console.error(`${MODULE_ID} |`, err))
}

/** Advances the currently-active mood to its next track, wrapping around — a no-op if that mood isn't the one currently playing, or has fewer than two tracks to skip between. Leaves darkness and currentMood untouched; this only changes which track is heard. */
export async function skipTrack (presetId) {
  const preset = getPresets().find(p => p.id === presetId)
  if (!preset || presetId !== getCurrentMoodId() || preset.tracks.length < 2) return

  const nextIndex = ((preset.activeTrackIndex ?? 0) + 1) % preset.tracks.length
  const playlist = await ensurePlaylist()
  await playTrackAt(playlist, preset, nextIndex)
  await updatePreset(presetId, { activeTrackIndex: nextIndex })
}

/** Fades out whatever the managed playlist is currently playing, without touching scene darkness (silence is about sound, not necessarily "reset the lighting too"). */
export async function silence () {
  const playlist = await ensurePlaylist()
  const stopping = playlist.sounds.filter(s => s.playing).map(s => ({ _id: s.id, playing: false }))
  if (stopping.length) await playlist.updateEmbeddedDocuments('PlaylistSound', stopping)
  await game.settings.set(MODULE_ID, 'currentMood', '')
}
