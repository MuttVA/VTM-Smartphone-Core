/**
 * VtM Chronicle Suite — Ambiance: mood data and playback
 *
 * A "mood" is a GM-defined preset (name, icon, accent color, one or more
 * audio tracks, an optional target scene darkness, a volume) stored as a
 * plain array in a world setting — there's no per-mood document, just data,
 * so the editor can add/reorder/delete freely without touching Foundry's
 * document layer at all.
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
 * Foundry's native per-client fade-in/fade-out on play/stop does the actual
 * crossfade — this leans on tested core behavior rather than a hand-rolled
 * volume-stepping loop. The one thing this can't fully verify from outside
 * a running world is whether scene darkness eases smoothly on its own or
 * needs to be nudged — `fadeDarkness` passes `animateDarkness` as a update
 * option for that reason; if a live test shows it snapping instead of
 * easing, that's the first thing to revisit.
 */

export const MODULE_ID = 'vtm-chronicle-ambiance'
const MANAGED_FLAG = 'managed'
const PLAYLIST_NAME = 'Chronicle Ambiance'
export const FADE_MS = 2500

export function emptyPreset () {
  return {
    id: foundry.utils.randomID(),
    name: 'New Mood',
    icon: 'fa-solid fa-music',
    color: '#c9a227',
    tracks: [],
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

export function getCurrentMoodId () {
  return game.settings.get(MODULE_ID, 'currentMood') || ''
}

/** Finds the module's own Playlist by flag (not by a fixed id, which wouldn't survive a world export/import), creating it once if it doesn't exist yet. SIMULTANEOUS mode disables Foundry's own auto-advance — this module decides exactly which sounds play, not the playlist itself. */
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

/** Ensures the playlist has a (silent, stopped) PlaylistSound for every track this preset references, and that each one's fade duration is set — creating whatever's missing, reusing whatever already exists by path so re-triggering a mood doesn't pile up duplicate sounds. */
async function ensureSounds (playlist, preset) {
  const byPath = new Map(playlist.sounds.map(s => [s.path, s]))
  const missing = preset.tracks.filter(path => !byPath.has(path))
  if (missing.length) {
    const created = await playlist.createEmbeddedDocuments('PlaylistSound', missing.map(path => ({
      name: path.split('/').pop() || path,
      path,
      playing: false,
      repeat: true,
      volume: 0,
      fade: FADE_MS
    })))
    for (const sound of created) byPath.set(sound.path, sound)
  }
  const stale = preset.tracks.map(path => byPath.get(path)).filter(s => s && s.fade !== FADE_MS)
  if (stale.length) await playlist.updateEmbeddedDocuments('PlaylistSound', stale.map(s => ({ _id: s.id, fade: FADE_MS })))
  return preset.tracks.map(path => byPath.get(path)).filter(Boolean)
}

/** Eases the current scene's darkness toward `target` — a no-op if there's no active scene or the preset leaves darkness alone (null/undefined). */
async function fadeDarkness (target) {
  if (target === null || target === undefined) return
  const scene = canvas?.scene
  if (!scene) return
  await scene.update({ darkness: target }, { animateDarkness: FADE_MS })
}

/**
 * The main trigger: brings in every track this mood references (fading in
 * to its configured volume) and stops anything from another mood that's
 * still playing (fading out) — both via each PlaylistSound's own `fade`
 * duration, all in one batched update per direction so every connected
 * client starts both transitions at the same moment. Also eases scene
 * darkness in parallel. GM-only in practice: only the GM-gated palette
 * calls this, since triggering playback requires owning the Playlist.
 */
export async function triggerMood (presetId) {
  const preset = getPresets().find(p => p.id === presetId)
  if (!preset) return

  const playlist = await ensurePlaylist()
  const incoming = await ensureSounds(playlist, preset)
  const incomingIds = new Set(incoming.map(s => s.id))

  const stopping = playlist.sounds.filter(s => s.playing && !incomingIds.has(s.id)).map(s => ({ _id: s.id, playing: false }))
  const starting = incoming.map(s => ({ _id: s.id, playing: true, volume: preset.volume ?? 0.5 }))
  const updates = [...stopping, ...starting]
  if (updates.length) await playlist.updateEmbeddedDocuments('PlaylistSound', updates)

  await Promise.all([fadeDarkness(preset.darkness), game.settings.set(MODULE_ID, 'currentMood', presetId)])
}

/** Fades out whatever the managed playlist is currently playing, without touching scene darkness (silence is about sound, not necessarily "reset the lighting too"). */
export async function silence () {
  const playlist = await ensurePlaylist()
  const stopping = playlist.sounds.filter(s => s.playing).map(s => ({ _id: s.id, playing: false }))
  if (stopping.length) await playlist.updateEmbeddedDocuments('PlaylistSound', stopping)
  await game.settings.set(MODULE_ID, 'currentMood', '')
}
