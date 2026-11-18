/**
 * VtM Chronicle Suite — Ambiance: the Jukebox's shared state
 *
 * Playlists and now-playing state live as flags on a real Foundry
 * JournalEntry this module owns, NOT a world Setting — unlike moods
 * (mood-data.js, GM-only by convention), Car Radio mode means a plain
 * player's click has to be able to change this data, and Foundry's world
 * Settings can only ever be written by a GM, full stop, with no exception.
 * A real Document's ownership, on the other hand, is exactly the
 * mechanism Foundry already uses to let a player edit their own character
 * — so `setMode('carRadio')` grants every player OWNER on this journal,
 * and `setMode('jukebox')` drops them back to read-only OBSERVER. Once
 * that's in place, a player's write is a completely normal, directly-
 * applied Document update, checked and allowed by Foundry's own server —
 * nothing routed through the GM's client at all.
 *
 * An earlier version routed a player's action through the GM's client
 * over a socket (since that's the only thing a plain Setting allows), but
 * raw Foundry sockets have no return value and fail completely silently
 * if the relaying GM doesn't end up applying it for any reason — which
 * is exactly what made a player's queued track just quietly never show
 * up. Moving the data itself off Settings and onto a document a player
 * can legitimately own removes the need for a relay (and that failure
 * mode) entirely.
 *
 * Auto-advancing a track that just ended is a different problem: EVERY
 * client's local hidden player reaches "ended" at roughly the same
 * moment, so exactly one of them needs to be the one that acts on it, or
 * the queue skips twice. That's plain `game.user.isGM` now (this suite
 * assumes one GM at a table) rather than Foundry's `activeGM` election,
 * which turned out not to reliably resolve to "the GM who's actually
 * here" in practice — worth revisiting with a steadier signal if a table
 * ever regularly runs two GMs online at once.
 *
 * Playback itself is a hidden per-client YouTube IFrame player (see
 * youtube-player.js) kept in sync by watching this journal — not a real
 * Foundry Playlist, since nothing here is a local audio file Foundry's
 * audio layer can serve.
 */

import { MODULE_ID } from './mood-data.js'
import { ensureYouTubePlayer, getYouTubePlayer } from './youtube-player.js'

const JOURNAL_FLAG = 'jukeboxStore'
const JOURNAL_NAME = 'Chronicle Jukebox (do not delete)'

export const PRESETS = [
  { id: 'neon-nights', name: 'Neon Nights — 90s Vegas Synthwave' },
  { id: 'blood-opera', name: 'Blood Opera' },
  { id: 'second-inquisition', name: 'Second Inquisition' },
  { id: 'the-blue-room', name: 'The Blue Room' },
  { id: 'shadowlands', name: 'Shadowlands' },
  { id: 'meridian-clinical', name: 'Meridian Clinical' }
]

const YOUTUBE_ID_RE = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/

/** Pulls an 11-character video id out of any common YouTube URL shape, or null if it doesn't look like one. */
export function parseYouTubeId (input) {
  const text = String(input ?? '').trim()
  const match = text.match(YOUTUBE_ID_RE)
  if (match) return match[1]
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text
  return null
}

/** Title/thumbnail/channel via YouTube's public, keyless oEmbed endpoint — falls back to the raw id and YouTube's predictable thumbnail CDN path if the lookup fails (e.g. offline, or the video's gone private). */
export async function fetchYouTubeMeta (videoId) {
  const fallback = { title: videoId, author: '', thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` }
  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`
    const res = await fetch(url)
    if (!res.ok) return fallback
    const data = await res.json()
    return {
      title: data.title ?? fallback.title,
      author: data.author_name ?? '',
      thumbnail: data.thumbnail_url ?? fallback.thumbnail
    }
  } catch (err) {
    console.warn(`${MODULE_ID} | YouTube oEmbed lookup failed for ${videoId}`, err)
    return fallback
  }
}

// ------------------------------------------------------------- the store

let journal = null

/** True once this client has resolved (or created) the shared journal — reads before that return empty defaults rather than guessing. */
export function isJukeboxReady () {
  return !!journal
}

/**
 * Finds the module's own JournalEntry by flag (not a fixed id, so it
 * survives a world export/import — same pattern mood-data.js uses for its
 * managed Playlist). Only a GM ever creates it (players can't create
 * world documents by default), so a player connecting before the GM ever
 * has just sees empty state until the GM's own client creates it — which
 * in practice means "the GM loaded the world first," true for every real
 * session. If an existing `jukeboxPlaylists`/`jukeboxNowPlaying` world
 * setting has data from before this module stored things this way, that
 * data is migrated into the new journal once, on creation, so testing
 * done under the old storage isn't lost.
 */
function ownershipLevelForMode (mode) {
  return mode === 'carRadio' ? CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER : CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER
}

/**
 * Corrects the journal's ownership if it doesn't match the current mode
 * setting, GM-only (only a GM can actually write ownership). This is what
 * actually grants/revokes a player's write access — setMode() just calls
 * it after flipping the setting. It's ALSO called every time ensureJournal
 * resolves the journal, which matters for exactly one real scenario: the
 * journal is new (this module didn't store things this way before), but
 * the mode setting might not be — if Car Radio was already switched on
 * before this version shipped, the setting still correctly says "carRadio"
 * and the UI shows it as already active, so there's no reason for the GM
 * to click it again and no other trigger for setMode() to ever re-run.
 * Without this, a table in that exact situation would create a journal
 * that defaults to read-only forever, with nothing visibly wrong in the
 * UI to explain why player writes still don't work.
 */
async function reconcileOwnership () {
  if (!game.user.isGM || !journal) return
  const level = ownershipLevelForMode(getMode())
  if (journal.ownership.default !== level) await journal.update({ 'ownership.default': level })
}

async function ensureJournal () {
  if (journal?.id && game.journal?.has(journal.id)) {
    await reconcileOwnership()
    return journal
  }
  const existing = game.journal.find(j => j.getFlag(MODULE_ID, JOURNAL_FLAG) === true)
  if (existing) {
    journal = existing
    await reconcileOwnership()
    return journal
  }
  if (!game.user.isGM) return null

  const legacyPlaylists = game.settings.get(MODULE_ID, 'jukeboxPlaylists')
  const legacyNowPlaying = game.settings.get(MODULE_ID, 'jukeboxNowPlaying')

  journal = await JournalEntry.create({
    name: JOURNAL_NAME,
    ownership: { default: ownershipLevelForMode(getMode()) },
    flags: {
      [MODULE_ID]: {
        [JOURNAL_FLAG]: true,
        playlists: Array.isArray(legacyPlaylists) && legacyPlaylists.length ? legacyPlaylists : [],
        nowPlaying: legacyNowPlaying ?? emptyNowPlaying()
      }
    }
  })
  return journal
}

// A player's client may finish initializing before the GM's has created
// the journal — this picks it up the moment it does appear, instead of
// that player being stuck on empty state until their next reload.
Hooks.on('createJournalEntry', (doc) => {
  if (!journal && doc.getFlag(MODULE_ID, JOURNAL_FLAG) === true) journal = doc
})

/** Whether `doc` is this module's own shared journal — exported so ambiance.js can tell a generic `updateJournalEntry` hook apart from any other journal in the world without reaching into this module's own module-private `journal` variable. */
export function isJukeboxJournal (doc) {
  return doc?.getFlag(MODULE_ID, JOURNAL_FLAG) === true
}

export function getPlaylists () {
  return journal?.getFlag(MODULE_ID, 'playlists') ?? []
}

async function savePlaylists (playlists) {
  const j = await ensureJournal()
  if (!j) return
  await j.setFlag(MODULE_ID, 'playlists', playlists)
}

function emptyNowPlaying () {
  return { playlistId: '', trackIndex: -1, isPlaying: false, positionMs: 0, startedAt: 0, loopMode: 'off', shuffle: false }
}

export function getNowPlaying () {
  return { ...emptyNowPlaying(), ...(journal?.getFlag(MODULE_ID, 'nowPlaying') ?? {}) }
}

async function saveNowPlaying (patch) {
  const j = await ensureJournal()
  if (!j) return
  await j.setFlag(MODULE_ID, 'nowPlaying', { ...getNowPlaying(), ...patch })
}

export function getMode () {
  return game.settings.get(MODULE_ID, 'jukeboxMode') || 'jukebox'
}

export function getPreset () {
  const stored = game.settings.get(MODULE_ID, 'jukeboxPreset')
  return PRESETS.some(p => p.id === stored) ? stored : PRESETS[0].id
}

/** Whether the CURRENT client is allowed to drive playback/queue — always the GM, and everyone else only once the GM has switched to Car Radio mode (which is also what actually grants them OWNER on the journal — this is a UI-gating convenience, not the real security boundary; Foundry's own document ownership is). */
export function canOperate () {
  return game.user.isGM || getMode() === 'carRadio'
}

// ------------------------------------------------------- GM-only structure
// Creating, naming and deleting whole playlists stays GM-only even in Car
// Radio mode — that's table prep, not something a passenger reaches over
// and changes. "Full radio control" is about the queue that's already
// playing, not the library behind it. (Everyone keeps OBSERVER on the
// journal even in Jukebox mode, which is why these functions still work
// for a GM reading it, but not why a GM can WRITE to it — the GM bypasses
// ownership checks entirely, same as for any document in the world.)

/** Whether this video is already queued in this playlist — checked client-side before even asking, so the UI can warn instead of silently no-op-ing. */
export function isDuplicateTrack (playlistId, videoId) {
  return getPlaylists().find(p => p.id === playlistId)?.tracks.some(t => t.videoId === videoId) ?? false
}

/** A playlist's "cover" for the library list — its first track's thumbnail, since playlists don't have their own art. */
export function playlistCover (playlist) {
  return playlist?.tracks[0]?.thumbnail ?? ''
}

const DEFAULT_PLAYLIST_NAME = 'Quick Queue'

export function emptyPlaylist (name = 'New Playlist') {
  return { id: foundry.utils.randomID(), name, tracks: [] }
}

export async function createPlaylist (name) {
  if (!game.user.isGM) return
  await savePlaylists([...getPlaylists(), emptyPlaylist(name || 'New Playlist')])
}

export async function renamePlaylist (playlistId, name) {
  if (!game.user.isGM || !name) return
  await savePlaylists(getPlaylists().map(p => (p.id === playlistId ? { ...p, name } : p)))
}

export async function deletePlaylist (playlistId) {
  if (!game.user.isGM) return
  await savePlaylists(getPlaylists().filter(p => p.id !== playlistId))
  if (getNowPlaying().playlistId === playlistId) await stopAll()
}

/** Also grants/revokes every player's write access to the journal — Car Radio's "players get full control" is enforced here, by Foundry's own document ownership, not by anything client-side. */
export async function setMode (mode) {
  if (!game.user.isGM) return
  await game.settings.set(MODULE_ID, 'jukeboxMode', mode)
  await ensureJournal() // reconciles ownership against the new mode as part of resolving it
}

export async function setPreset (preset) {
  if (!game.user.isGM) return
  await game.settings.set(MODULE_ID, 'jukeboxPreset', preset)
}

// ------------------------------------------------------- shared mutations
// Everything below is reachable by a plain player once Car Radio mode has
// granted them OWNER on the journal (see setMode) — requestAction is just
// a thin wrapper now, not a GM/player fork, since the actual permission
// check happens server-side on the document write itself.

/**
 * Queuing a track has never actually needed a playlist to already exist —
 * if `playlistId` doesn't resolve to one (nothing was selected/created
 * yet), this reuses or auto-creates a "Quick Queue" playlist instead of
 * refusing, so pasting a link is never gated behind playlist admin first.
 * `default: true` marks it (not its name, which the GM is free to rename)
 * so this keeps finding the same one on later calls.
 */
async function addTrack (playlistId, videoId, meta, addedBy) {
  let playlists = getPlaylists()
  let playlist = playlists.find(p => p.id === playlistId)
  if (!playlist) {
    playlist = playlists.find(p => p.default) ?? { ...emptyPlaylist(DEFAULT_PLAYLIST_NAME), default: true }
    if (!playlists.some(p => p.id === playlist.id)) playlists = [...playlists, playlist]
  }
  if (playlist.tracks.some(t => t.videoId === videoId)) return
  const track = {
    id: foundry.utils.randomID(),
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: meta?.title ?? videoId,
    author: meta?.author ?? '',
    thumbnail: meta?.thumbnail ?? '',
    addedBy: addedBy ?? ''
  }
  await savePlaylists(playlists.map(p => (p.id === playlist.id ? { ...p, tracks: [...p.tracks, track] } : p)))
}

async function removeTrack (playlistId, trackId) {
  const playlists = getPlaylists()
  const playlist = playlists.find(p => p.id === playlistId)
  const removedIndex = playlist?.tracks.findIndex(t => t.id === trackId) ?? -1
  await savePlaylists(playlists.map(p => (p.id === playlistId ? { ...p, tracks: p.tracks.filter(t => t.id !== trackId) } : p)))
  const now = getNowPlaying()
  if (now.playlistId === playlistId && removedIndex === now.trackIndex) await stopAll()
}

async function reorderTrack (playlistId, trackId, direction) {
  await savePlaylists(getPlaylists().map(p => {
    if (p.id !== playlistId) return p
    const i = p.tracks.findIndex(t => t.id === trackId)
    const j = i + direction
    if (i < 0 || j < 0 || j >= p.tracks.length) return p
    const tracks = p.tracks.slice()
    ;[tracks[i], tracks[j]] = [tracks[j], tracks[i]]
    return { ...p, tracks }
  }))
}

/** Drag-and-drop's version of reorderTrack — moves a track to an absolute position rather than swapping with one neighbor. */
async function reorderTrackTo (playlistId, trackId, toIndex) {
  await savePlaylists(getPlaylists().map(p => {
    if (p.id !== playlistId) return p
    const from = p.tracks.findIndex(t => t.id === trackId)
    if (from < 0) return p
    const tracks = p.tracks.slice()
    const [moved] = tracks.splice(from, 1)
    tracks.splice(Math.max(0, Math.min(toIndex, tracks.length)), 0, moved)
    return { ...p, tracks }
  }))
}

async function play (playlistId, trackIndex) {
  const playlist = getPlaylists().find(p => p.id === playlistId)
  if (!playlist?.tracks[trackIndex]) return
  await saveNowPlaying({ playlistId, trackIndex, isPlaying: true, positionMs: 0, startedAt: Date.now() })
}

async function resume () {
  const now = getNowPlaying()
  if (now.isPlaying || now.trackIndex < 0) return
  await saveNowPlaying({ isPlaying: true, startedAt: Date.now() })
}

async function pause () {
  const now = getNowPlaying()
  if (!now.isPlaying) return
  await saveNowPlaying({ isPlaying: false, positionMs: (now.positionMs ?? 0) + (Date.now() - now.startedAt) })
}

async function stopAll () {
  await saveNowPlaying(emptyNowPlaying())
}

async function togglePlayPause (fallbackPlaylistId) {
  const now = getNowPlaying()
  if (now.isPlaying) return pause()
  if (now.trackIndex >= 0 && now.playlistId) return resume()
  const playlists = getPlaylists()
  const playlist = playlists.find(p => p.id === fallbackPlaylistId && p.tracks.length) ?? playlists.find(p => p.tracks.length)
  if (playlist) await play(playlist.id, 0)
}

/** Next/previous within the now-playing playlist. Shuffle (if on) just picks a different random track, ignoring direction entirely — "off" loop only stops rather than wrapping when advancing PAST the last track in sequential order, so manual next/prev still feel free to use. */
async function advance (direction) {
  const now = getNowPlaying()
  const playlist = getPlaylists().find(p => p.id === now.playlistId)
  if (!playlist?.tracks.length) return
  const count = playlist.tracks.length

  if (now.shuffle && count > 1) {
    let nextIndex = now.trackIndex
    while (nextIndex === now.trackIndex) nextIndex = Math.floor(Math.random() * count)
    await play(now.playlistId, nextIndex)
    return
  }

  const atEnd = direction > 0 && now.trackIndex === count - 1
  if (atEnd && now.loopMode === 'off') { await stopAll(); return }
  const nextIndex = (now.trackIndex + direction + count) % count
  await play(now.playlistId, nextIndex)
}

async function cycleLoop () {
  const order = ['off', 'all', 'one']
  const now = getNowPlaying()
  await saveNowPlaying({ loopMode: order[(order.indexOf(now.loopMode) + 1) % order.length] })
}

async function toggleShuffle () {
  await saveNowPlaying({ shuffle: !getNowPlaying().shuffle })
}

/** Jumps to an absolute position in the current track — the progress bar's click/drag, and the rewind/forward-10s buttons, both resolve to this. Clamping to the track's actual duration happens in ambiance-app.js, the only place that knows it (this module never talks to the player directly). */
async function seek (seconds) {
  const now = getNowPlaying()
  if (now.trackIndex < 0) return
  const positionMs = Math.max(0, seconds) * 1000
  await saveNowPlaying(now.isPlaying ? { positionMs, startedAt: Date.now() } : { positionMs })
}

/** Called back by the hidden player when a track finishes. Only the GM's client acts on it — every client's player reaches "ended" at roughly the same moment, so exactly one of them needs to decide what's next, or the queue skips twice. */
async function handleTrackEnded () {
  if (!game.user.isGM) return
  const now = getNowPlaying()
  if (now.loopMode === 'one') { await play(now.playlistId, now.trackIndex); return }
  await advance(1)
}

const ACTIONS = {
  addTrack: ({ playlistId, videoId, meta, addedBy }) => addTrack(playlistId, videoId, meta, addedBy),
  removeTrack: ({ playlistId, trackId }) => removeTrack(playlistId, trackId),
  reorderTrack: ({ playlistId, trackId, direction }) => reorderTrack(playlistId, trackId, direction),
  reorderTrackTo: ({ playlistId, trackId, toIndex }) => reorderTrackTo(playlistId, trackId, toIndex),
  jumpToTrack: ({ playlistId, trackIndex }) => play(playlistId, trackIndex),
  togglePlayPause: ({ playlistId }) => togglePlayPause(playlistId),
  next: () => advance(1),
  prev: () => advance(-1),
  cycleLoop: () => cycleLoop(),
  toggleShuffle: () => toggleShuffle(),
  seek: ({ seconds }) => seek(seconds)
}

/**
 * The single entry point the UI calls for every queue/transport action.
 * Used to fork between a direct GM write and a socket relay for anyone
 * else — now it's just a permission-UX check plus a direct write for
 * everyone, since Car Radio mode grants a player real document ownership
 * (see setMode) rather than routing through the GM's client at all.
 */
export async function requestAction (type, payload = {}) {
  if (!canOperate()) {
    ui.notifications.warn('Car Radio isn\'t open for requests right now — ask the GM to switch to it.')
    return { ok: false, reason: 'not-permitted' }
  }
  const handler = ACTIONS[type]
  if (!handler) { console.warn(`${MODULE_ID} | Unknown jukebox action "${type}"`); return { ok: false, reason: 'unknown-action' } }
  try {
    await handler(payload ?? {})
    return { ok: true }
  } catch (err) {
    console.error(`${MODULE_ID} | Jukebox action "${type}" failed`, err)
    ui.notifications.warn('That didn\'t go through — see the browser console for details.')
    return { ok: false, reason: 'error' }
  }
}

// ------------------------------------------------------------ player sync

function syncPlayerToState () {
  const player = getYouTubePlayer()
  if (!player?.loadVideoById) return

  const now = getNowPlaying()
  const playlist = getPlaylists().find(p => p.id === now.playlistId)
  const track = playlist?.tracks[now.trackIndex]

  if (!track) {
    if (player.vtmVideoId) { player.stopVideo(); player.vtmVideoId = null }
    return
  }

  const elapsedMs = now.isPlaying ? Date.now() - now.startedAt : 0
  const startSeconds = Math.max(0, ((now.positionMs ?? 0) + elapsedMs) / 1000)

  if (player.vtmVideoId !== track.videoId) {
    player.vtmVideoId = track.videoId
    if (now.isPlaying) player.loadVideoById({ videoId: track.videoId, startSeconds })
    else player.cueVideoById({ videoId: track.videoId, startSeconds })
    return
  }

  if (now.isPlaying) player.playVideo()
  else player.pauseVideo()
}

/** Starts the persistent hidden player for this client and resolves the shared journal — called once at module ready, independent of whether the Jukebox window is even open, so background playback survives the GM closing the app. */
export async function initJukebox () {
  await ensureJournal()
  const player = await ensureYouTubePlayer({ onEnded: () => handleTrackEnded().catch(err => console.error(`${MODULE_ID} |`, err)) })
  player.setVolume?.(game.settings.get(MODULE_ID, 'jukeboxVolume') ?? 70)
  if (game.settings.get(MODULE_ID, 'jukeboxMuted')) player.mute?.()
  Hooks.on('updateJournalEntry', (doc) => {
    if (doc.id === journal?.id) syncPlayerToState()
  })
  syncPlayerToState()
}
