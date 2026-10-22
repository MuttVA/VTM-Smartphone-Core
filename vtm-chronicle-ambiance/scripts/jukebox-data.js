/**
 * VtM Chronicle Suite — Ambiance: the Jukebox's shared state
 *
 * Unlike moods (mood-data.js), which only the GM ever triggers, Car Radio
 * mode means a plain player's click has to be able to change shared state
 * — and Foundry only lets the GM write a world-scope setting directly. So
 * every mutating action goes through `requestAction`: a GM applies it
 * straight away, a player instead emits it on the module's own socket
 * channel, and ANY connected GM client applies it there and lets the
 * resulting setting change replicate back to everyone — including the
 * player who asked for it. (An earlier version gated this on Foundry's
 * `activeGM` election, same as the auto-advance case below — but that
 * election can resolve in ways that don't match "the GM who's actually
 * sitting at the keyboard" closely enough to risk it blocking a player's
 * request entirely. Worth revisiting if a table regularly runs two GMs
 * online at once, since without that gate a single request could in
 * principle get double-applied by both.)
 *
 * Auto-advancing a track that just ended is different: EVERY client's
 * local hidden player reaches "ended" at roughly the same moment, so that
 * one specifically still needs the activeGM gate — otherwise two GMs
 * online would each independently advance the queue, skipping twice.
 *
 * Playback itself is a hidden per-client YouTube IFrame player (see
 * youtube-player.js) kept in sync by watching this module's own
 * `jukeboxNowPlaying` world setting — not a real Foundry Playlist, since
 * nothing here is a local audio file Foundry's audio layer can serve.
 */

import { MODULE_ID } from './mood-data.js'
import { ensureYouTubePlayer, getYouTubePlayer } from './youtube-player.js'

const SOCKET = `module.${MODULE_ID}`

export const PRESETS = [
  { id: 'neon-nights', name: 'Neon Nights — 90s Miami Synthwave' },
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

// --------------------------------------------------------------- settings

export function getPlaylists () {
  return game.settings.get(MODULE_ID, 'jukeboxPlaylists') ?? []
}

async function savePlaylists (playlists) {
  await game.settings.set(MODULE_ID, 'jukeboxPlaylists', playlists)
}

function emptyNowPlaying () {
  return { playlistId: '', trackIndex: -1, isPlaying: false, positionMs: 0, startedAt: 0, loopMode: 'off', shuffle: false }
}

export function getNowPlaying () {
  return { ...emptyNowPlaying(), ...(game.settings.get(MODULE_ID, 'jukeboxNowPlaying') ?? {}) }
}

async function saveNowPlaying (patch) {
  await game.settings.set(MODULE_ID, 'jukeboxNowPlaying', { ...getNowPlaying(), ...patch })
}

export function getMode () {
  return game.settings.get(MODULE_ID, 'jukeboxMode') || 'jukebox'
}

export function getPreset () {
  const stored = game.settings.get(MODULE_ID, 'jukeboxPreset')
  return PRESETS.some(p => p.id === stored) ? stored : PRESETS[0].id
}

/** Whether the CURRENT client is allowed to drive playback/queue — always the GM, and everyone else only once the GM has switched to Car Radio mode. */
export function canOperate () {
  return game.user.isGM || getMode() === 'carRadio'
}

// ------------------------------------------------------- GM-only structure
// Creating, naming and deleting whole playlists stays GM-only even in Car
// Radio mode — that's table prep, not something a passenger reaches over
// and changes. "Full radio control" is about the queue that's already
// playing, not the library behind it.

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

export async function setMode (mode) {
  if (!game.user.isGM) return
  await game.settings.set(MODULE_ID, 'jukeboxMode', mode)
}

export async function setPreset (preset) {
  if (!game.user.isGM) return
  await game.settings.set(MODULE_ID, 'jukeboxPreset', preset)
}

// ------------------------------------------------------- shared mutations
// Everything below is reachable by a plain player in Car Radio mode, so
// it's always called through requestAction rather than directly.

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

/** Called back by the hidden player when a track finishes. Only the elected activeGM client acts on it — every client's player reaches "ended" at roughly the same moment, so only one of them should actually decide what's next (unlike the player-relay socket listener below, which deliberately has no such gate — see the file header). */
async function handleTrackEnded () {
  if (game.users.activeGM?.id !== game.userId) return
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

async function applyAction (type, payload) {
  const handler = ACTIONS[type]
  if (!handler) { console.warn(`${MODULE_ID} | Unknown jukebox action "${type}"`); return }
  await handler(payload ?? {})
}

const ACK_TIMEOUT_MS = 4000
const pendingAcks = new Map() // requestId -> resolver, only ever populated on the requesting (non-GM) client

/**
 * The single entry point the UI calls for every queue/transport action. A
 * GM applies it immediately; anyone else (only reachable at all when Car
 * Radio mode is on — see canOperate) relays it over the socket instead,
 * for whichever GM client is currently elected to actually apply it.
 *
 * Foundry's own sockets have no return value and fail completely silently
 * if no GM happens to be connected at that moment — which is exactly what
 * made a player's queued track just quietly never show up, with nothing
 * telling them why. This now waits (briefly) for the applying GM to send
 * an acknowledgement back over the same channel, and warns the player
 * directly if none arrives in time, instead of leaving them guessing.
 */
export async function requestAction (type, payload = {}) {
  if (!canOperate()) {
    ui.notifications.warn('Car Radio isn\'t open for requests right now — ask the GM to switch to it.')
    return { ok: false, reason: 'not-permitted' }
  }
  if (game.user.isGM) { await applyAction(type, payload); return { ok: true } }

  const requestId = foundry.utils.randomID()
  console.debug(`${MODULE_ID} | Jukebox: sending "${type}" request ${requestId} over the socket`)
  game.socket.emit(SOCKET, { kind: 'request', type, payload, requestId })

  const result = await new Promise((resolve) => {
    const timer = setTimeout(() => { pendingAcks.delete(requestId); resolve({ ok: false, reason: 'no-gm' }) }, ACK_TIMEOUT_MS)
    pendingAcks.set(requestId, (ok) => { clearTimeout(timer); resolve({ ok }) })
  })

  if (!result.ok) {
    console.warn(`${MODULE_ID} | Jukebox: request ${requestId} got no acknowledgement within ${ACK_TIMEOUT_MS}ms`)
    ui.notifications.warn('No GM appears to be connected right now, so that didn\'t go through — ask them to open Foundry and try again.')
  }
  return result
}

function registerSocketListener () {
  game.socket.on(SOCKET, (message) => {
    if (message.kind === 'ack') {
      console.debug(`${MODULE_ID} | Jukebox: received ack for request ${message.requestId} (ok: ${message.ok})`)
      pendingAcks.get(message.requestId)?.(message.ok)
      pendingAcks.delete(message.requestId)
      return
    }

    if (!game.user.isGM) return
    console.debug(`${MODULE_ID} | Jukebox: applying relayed "${message.type}" request ${message.requestId} from the socket`)
    applyAction(message.type, message.payload)
      .then(() => game.socket.emit(SOCKET, { kind: 'ack', requestId: message.requestId, ok: true }))
      .catch(err => {
        console.error(`${MODULE_ID} | Jukebox action from socket failed`, err)
        game.socket.emit(SOCKET, { kind: 'ack', requestId: message.requestId, ok: false })
      })
  })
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

/** Starts the persistent hidden player and the socket relay for this client — called once at module ready, independent of whether the Jukebox window is even open, so background playback (and Car Radio relaying) survives the GM closing the app. */
export async function initJukebox () {
  registerSocketListener()
  const player = await ensureYouTubePlayer({ onEnded: () => handleTrackEnded().catch(err => console.error(`${MODULE_ID} |`, err)) })
  player.setVolume?.(game.settings.get(MODULE_ID, 'jukeboxVolume') ?? 70)
  if (game.settings.get(MODULE_ID, 'jukeboxMuted')) player.mute?.()
  Hooks.on('updateSetting', (setting) => {
    if (setting.key === `${MODULE_ID}.jukeboxNowPlaying`) syncPlayerToState()
  })
  syncPlayerToState()
}
