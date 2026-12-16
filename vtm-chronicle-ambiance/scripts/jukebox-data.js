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

// The Vegas four come first: they're this chronicle's own look. `tagline`
// replaces "Connected" under the JUKEBOX title, so each skin has a voice.
export const PRESETS = [
  { id: 'strip-marquee', name: 'Strip Marquee', tagline: 'Live on the Strip' },
  { id: 'fremont-neon', name: 'Fremont Neon', tagline: 'Downtown · Open all night' },
  { id: 'lounge-act', name: 'Lounge Act', tagline: 'Two drink minimum' },
  { id: 'desert-highway', name: 'Desert Highway', tagline: 'Out past the last exit' },
  { id: 'neon-nights', name: 'Neon Nights — 90s Vegas Synthwave', tagline: 'Connected' },
  { id: 'blood-opera', name: 'Blood Opera', tagline: 'Connected' },
  { id: 'second-inquisition', name: 'Second Inquisition', tagline: 'Signal intercepted' },
  { id: 'the-blue-room', name: 'The Blue Room', tagline: 'Connected' },
  { id: 'shadowlands', name: 'Shadowlands', tagline: 'Connected' },
  { id: 'meridian-clinical', name: 'Meridian Clinical', tagline: 'Connected' }
]

/**
 * Every timestamp in the shared now-playing state is SERVER time, not this
 * computer's clock: two players' clocks can easily disagree by several
 * seconds, which used to show up as everyone hearing the same song a few
 * seconds apart. Foundry keeps a ping-corrected estimate of the server
 * clock on every client.
 */
export function nowMs () {
  const t = game.time?.serverTime
  return Number.isFinite(t) && t > 0 ? t : Date.now()
}

const YOUTUBE_ID_RE = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/

/** Pulls an 11-character video id out of any common YouTube URL shape, or null if it doesn't look like one. */
export function parseYouTubeId (input) {
  const text = String(input ?? '').trim()
  const match = text.match(YOUTUBE_ID_RE)
  if (match) return match[1]
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text
  return null
}

const PLAYLIST_ID_RE = /[?&]list=([A-Za-z0-9_-]{10,64})/

/**
 * A YouTube playlist id, when the link should import a whole playlist: a
 * playlist page link (`/playlist?list=...`), or any link that has a list
 * but no single video. A "watch?v=...&list=..." link (what you get copying
 * one song out of a playlist) still queues just that song; the caller
 * shows a hint about pasting the playlist page instead.
 */
export function parseYouTubePlaylistId (input) {
  const text = String(input ?? '').trim()
  const match = text.match(PLAYLIST_ID_RE)
  if (!match) return null
  if (/\/playlist\b/.test(text) || !parseYouTubeId(text)) return match[1]
  return null
}

/** Whether a link carries a playlist alongside its single video ("watch?v=X&list=Y"). */
export function hasPlaylistAlongsideVideo (input) {
  const text = String(input ?? '')
  return PLAYLIST_ID_RE.test(text) && !!parseYouTubeId(text)
}

/** The playlist's own title via oEmbed, which accepts playlist links too; null if it can't be read. */
export async function fetchYouTubePlaylistTitle (listId) {
  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/playlist?list=${listId}`)}&format=json`
    const res = await fetch(url)
    if (!res.ok) return null
    const data = await res.json()
    return data.title ?? null
  } catch { return null }
}

/**
 * Runs `fn` over `items` a few at a time, reporting progress. Used for the
 * per-track title lookups of a playlist import, so a 60-song playlist
 * doesn't fire 60 requests at once.
 */
export async function mapLimited (items, limit, fn, onProgress) {
  const out = new Array(items.length)
  let next = 0
  let done = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
      onProgress?.(++done, items.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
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
// Players are always OWNER on the journal now, in both modes. In GM Control
// the buttons stay locked for them (canOperate), but their client can still
// move the queue on when a song ends and no GM is online, so the music no
// longer stops after one song when the Storyteller steps away.
// The lock in GM Control is the UI's, not the server's.
function ownershipLevelForMode () {
  return CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER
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

// trackId pins the song itself (trackIndex alone pointed at a different
// song the moment anyone reordered or removed a track above it), and
// playToken changes on every fresh start, so "play the same song again"
// (Loop One, or Loop All on a one-song playlist) is told apart from
// "keep playing" and actually restarts it.
function emptyNowPlaying () {
  return { playlistId: '', trackIndex: -1, trackId: '', playToken: '', seekToken: '', isPlaying: false, positionMs: 0, startedAt: 0, loopMode: 'off', shuffle: false, venueId: '' }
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

/** The look this window uses: a player's own pick if they made one, otherwise the table's. */
export function getPreset () {
  const mine = getMyPreset()
  return mine || getTablePreset()
}

/** The table's look: the GM's pick (a Venue sets it too). */
export function getTablePreset () {
  const stored = game.settings.get(MODULE_ID, 'jukeboxPreset')
  return PRESETS.some(p => p.id === stored) ? stored : PRESETS[0].id
}

/** This player's own look, or '' when they follow the table's. GMs always use the table's. */
export function getMyPreset () {
  if (game.user.isGM) return ''
  let mine = ''
  try { mine = game.settings.get(MODULE_ID, 'jukeboxMyPreset') || '' } catch { /* older client */ }
  return PRESETS.some(p => p.id === mine) ? mine : ''
}

/** Players' own look: only their window changes. '' goes back to following the table. */
export async function setMyPreset (preset) {
  await game.settings.set(MODULE_ID, 'jukeboxMyPreset', PRESETS.some(p => p.id === preset) ? preset : '')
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
  const track = makeTrack(videoId, meta, addedBy)
  await savePlaylists(playlists.map(p => (p.id === playlist.id ? { ...p, tracks: [...p.tracks, track] } : p)))
}

function makeTrack (videoId, meta, addedBy) {
  return {
    id: foundry.utils.randomID(),
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: meta?.title ?? videoId,
    author: meta?.author ?? '',
    thumbnail: meta?.thumbnail ?? '',
    addedBy: addedBy ?? ''
  }
}

/**
 * A whole imported YouTube playlist in ONE journal write (not one per
 * song). `newPlaylistName` (GM only, since only a GM makes playlists)
 * puts the songs in a fresh Jukebox playlist named after the YouTube one;
 * otherwise they're appended to `playlistId` (or the Quick Queue), the
 * same way a single pasted link is. Songs already in the target are
 * skipped. Returns the target playlist's id and how many were added.
 */
async function addTracks (playlistId, items, addedBy, newPlaylistName) {
  let playlists = getPlaylists()
  let playlist
  if (newPlaylistName && game.user.isGM) {
    playlist = emptyPlaylist(newPlaylistName)
    playlists = [...playlists, playlist]
  } else {
    playlist = playlists.find(p => p.id === playlistId)
    if (!playlist) {
      playlist = playlists.find(p => p.default) ?? { ...emptyPlaylist(DEFAULT_PLAYLIST_NAME), default: true }
      if (!playlists.some(p => p.id === playlist.id)) playlists = [...playlists, playlist]
    }
  }
  const seen = new Set(playlist.tracks.map(t => t.videoId))
  const fresh = []
  for (const item of items ?? []) {
    if (!item?.videoId || seen.has(item.videoId)) continue
    seen.add(item.videoId)
    fresh.push(makeTrack(item.videoId, item.meta, addedBy))
  }
  await savePlaylists(playlists.map(p => (p.id === playlist.id ? { ...p, tracks: [...p.tracks, ...fresh] } : p)))
  return { playlistId: playlist.id, added: fresh.length }
}

async function removeTrack (playlistId, trackId) {
  const wasCurrent = getNowPlaying().playlistId === playlistId && currentTrack()?.id === trackId
  const playlists = getPlaylists()
  await savePlaylists(playlists.map(p => (p.id === playlistId ? { ...p, tracks: p.tracks.filter(t => t.id !== trackId) } : p)))
  if (wasCurrent) await stopAll()
  else await repinIndex()
}

/** Keeps trackIndex pointing at the same song after the list around it moved (older clients still read the index). */
async function repinIndex () {
  const now = getNowPlaying()
  const index = currentTrackIndex(now)
  if (index >= 0 && index !== now.trackIndex) await saveNowPlaying({ trackIndex: index })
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
  await repinIndex()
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
  await repinIndex()
}

async function play (playlistId, trackIndex) {
  const playlist = getPlaylists().find(p => p.id === playlistId)
  if (!playlist?.tracks[trackIndex]) return
  // Playing anything other than a Venue's own playlist means that Venue is no longer "where the music is coming from".
  const venueId = playlistId === getNowPlaying().playlistId ? getNowPlaying().venueId : ''
  await saveNowPlaying({ playlistId, trackIndex, trackId: playlist.tracks[trackIndex].id, playToken: foundry.utils.randomID(), isPlaying: true, positionMs: 0, startedAt: nowMs(), venueId })
}

/** A Venue starting its playlist (see venue-data.js): same as play(), but marks the Venue so every client can show where the music is coming from. GM only, like every Venue action. */
export async function playForVenue (playlistId, trackIndex, venueId) {
  if (!game.user.isGM) return
  const playlist = getPlaylists().find(p => p.id === playlistId)
  if (!playlist?.tracks[trackIndex]) return
  await saveNowPlaying({ playlistId, trackIndex, trackId: playlist.tracks[trackIndex].id, playToken: foundry.utils.randomID(), isPlaying: true, positionMs: 0, startedAt: nowMs(), venueId })
}

/** Marks a Venue as current without touching what's playing (a Venue with no playlist of its own). */
export async function markVenue (venueId) {
  if (!game.user.isGM) return
  await saveNowPlaying({ venueId: venueId ?? '' })
}

async function resume () {
  const now = getNowPlaying()
  if (now.isPlaying || now.trackIndex < 0) return
  await saveNowPlaying({ isPlaying: true, startedAt: nowMs() })
}

async function pause () {
  const now = getNowPlaying()
  if (!now.isPlaying) return
  await saveNowPlaying({ isPlaying: false, positionMs: (now.positionMs ?? 0) + (nowMs() - now.startedAt) })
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
  const pinned = currentTrackIndex(now)
  const from = pinned >= 0 ? pinned : now.trackIndex

  if (now.shuffle && count > 1) {
    let nextIndex = from
    while (nextIndex === from) nextIndex = Math.floor(Math.random() * count)
    await play(now.playlistId, nextIndex)
    return
  }

  const atEnd = direction > 0 && from === count - 1
  if (atEnd && now.loopMode === 'off') { await stopAll(); return }
  const nextIndex = (from + direction + count) % count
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
  // seekToken tells every client this jump was on purpose, so it skips the
  // drift-correction cooldown and loose tolerance (see syncPlayerToState).
  const seekToken = foundry.utils.randomID()
  await saveNowPlaying(now.isPlaying ? { positionMs, startedAt: nowMs(), seekToken } : { positionMs, seekToken })
}

/**
 * Exactly one client decides what plays next when a song ends, or the
 * queue skips twice (every client's player hits "ended" at about the same
 * moment). That's the lead GM (Core's Chronicle Wire picks the same one
 * for world events). With no GM online, the first connected player takes
 * it over in either mode, so the music doesn't stop when the GM steps away.
 */
export function isPlaybackLeader () {
  const gmOnline = game.users.some(u => u.isGM && u.active)
  if (gmOnline) {
    if (!game.user.isGM) return false
    const wire = game.modules.get('vtm-chronicle-core')?.api?.wire
    if (typeof wire?.isLeadGM === 'function') return wire.isLeadGM()
    return game.users.activeGM ? game.users.activeGM.id === game.user.id : true
  }
  // No GM online: the first connected player keeps the queue moving, in either mode.
  const first = game.users.filter(u => u.active && !u.isGM).sort((a, b) => a.id.localeCompare(b.id))[0]
  return first?.id === game.user.id
}

/** Where the now-playing song sits in its playlist right now: found by its id when the state has one, so a reorder never swaps the song; -1 if it's gone. */
export function currentTrackIndex (now = getNowPlaying()) {
  const playlist = getPlaylists().find(p => p.id === now.playlistId)
  if (!playlist) return -1
  if (now.trackId) return playlist.tracks.findIndex(t => t.id === now.trackId)
  return playlist.tracks[now.trackIndex] ? now.trackIndex : -1
}

/** The track the shared state points at, or null. */
function currentTrack () {
  const now = getNowPlaying()
  const index = currentTrackIndex(now)
  return index >= 0 ? getPlaylists().find(p => p.id === now.playlistId)?.tracks[index] ?? null : null
}

/**
 * Called when a song is over: by the hidden player's "ended" event, or by
 * the leader's own clock check (see the sync loop below) when its player
 * never got there (muted by autoplay rules, a stalled buffer). `videoId`
 * is the song that ended; if the shared state has already moved on (someone
 * pressed Next, or another path got here first), this does nothing.
 */
async function handleTrackEnded (videoId) {
  if (!isPlaybackLeader()) return
  const now = getNowPlaying()
  if (!now.isPlaying) return
  if (videoId && currentTrack()?.videoId !== videoId) return
  if (now.loopMode === 'one') { await play(now.playlistId, currentTrackIndex(now)); return }
  await advance(1)
}

const ACTIONS = {
  addTrack: ({ playlistId, videoId, meta, addedBy }) => addTrack(playlistId, videoId, meta, addedBy),
  addTracks: ({ playlistId, items, addedBy, newPlaylistName }) => addTracks(playlistId, items, addedBy, newPlaylistName),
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
    const result = await handler(payload ?? {})
    return { ok: true, ...(result && typeof result === 'object' ? result : {}) }
  } catch (err) {
    console.error(`${MODULE_ID} | Jukebox action "${type}" failed`, err)
    ui.notifications.warn('That didn\'t go through — see the browser console for details.')
    return { ok: false, reason: 'error' }
  }
}

// ------------------------------------------------------------ player sync

// How far a client's player may wander from where the shared state says
// the song is before it's pulled back. Every pull-back is a seek, and a
// seek on a slow connection means a few seconds of re-buffering, which
// used to land that player behind again and trigger the next seek: the
// music kept cutting out for exactly the people with the worst internet.
// Now a correction waits out a cooldown, and a client that keeps needing
// them gets a much looser leash instead of more seeks.
const DRIFT_TOLERANCE_S = 3
const LOOSE_DRIFT_TOLERANCE_S = 10
const CORRECTION_COOLDOWN_MS = 15000
const CORRECTION_WINDOW_MS = 90000
// After loading a new video, give it this long to buffer before judging drift.
const SETTLE_MS = 6000
// The leader's backstop for a song that should be over but never fired "ended".
const OVERRUN_S = 4
const SYNC_INTERVAL_MS = 4000

const YT_STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 }
let loadedAt = 0
let corrections = []

function driftTolerance () {
  const since = Date.now() - CORRECTION_WINDOW_MS
  corrections = corrections.filter(t => t > since)
  return corrections.length >= 2 ? LOOSE_DRIFT_TOLERANCE_S : DRIFT_TOLERANCE_S
}

function mayCorrect () {
  const last = corrections[corrections.length - 1] ?? 0
  return Date.now() - last > CORRECTION_COOLDOWN_MS
}

function correctTo (player, seconds) {
  corrections.push(Date.now())
  player.seekTo(seconds, true)
}

/** Where the song should be right now, in seconds, per the shared state. */
export function expectedPositionSeconds (now = getNowPlaying()) {
  const elapsedMs = now.isPlaying ? nowMs() - (now.startedAt || nowMs()) : 0
  return Math.max(0, ((now.positionMs ?? 0) + elapsedMs) / 1000)
}

// ------------------------------------------------------- this listener only
// Pause and mute here are the person's own, on their own computer. Nothing
// the GM (or Car Radio) does to the shared state can switch them back:
// every sync pass reads them before touching the player. Pause lasts for
// this session (a reload rejoins the music); mute is remembered.

export const LOCAL_AUDIO_HOOK = `${MODULE_ID}.localAudioChanged`
let localPaused = false

export function isLocallyPaused () {
  return localPaused
}

export function setLocallyPaused (paused) {
  localPaused = !!paused
  syncPlayerToState()
  Hooks.callAll(LOCAL_AUDIO_HOOK)
  reportListenStatus()
}

export function isLocallyMuted () {
  try { return !!game.settings.get(MODULE_ID, 'jukeboxMuted') } catch { return false }
}

export async function setLocallyMuted (muted) {
  await game.settings.set(MODULE_ID, 'jukeboxMuted', !!muted)
  applyJukeboxVolume()
  Hooks.callAll(LOCAL_AUDIO_HOOK)
  reportListenStatus()
}

/**
 * Points this client's hidden player at the shared state: the right song,
 * playing or paused, and at the right SPOT. Runs on every journal change
 * and every few seconds (see initJukebox). A person's own pause wins over
 * the shared "playing".
 */
export function syncPlayerToState () {
  const player = getYouTubePlayer()
  if (!player?.loadVideoById) return

  const now = getNowPlaying()
  const track = currentTrack()

  if (!track) {
    if (player.vtmVideoId) { player.stopVideo(); player.vtmVideoId = null; player.vtmPlayToken = null }
    return
  }

  const target = expectedPositionSeconds(now)
  const wantPlaying = now.isPlaying && !localPaused
  const freshStart = !!now.playToken && player.vtmPlayToken !== now.playToken

  if (player.vtmVideoId !== track.videoId || freshStart) {
    player.vtmVideoId = track.videoId
    player.vtmPlayToken = now.playToken || null
    player.vtmSeekToken = now.seekToken || null
    loadedAt = Date.now()
    corrections = []
    if (wantPlaying) player.loadVideoById({ videoId: track.videoId, startSeconds: target })
    else player.cueVideoById({ videoId: track.videoId, startSeconds: target })
    applyJukeboxVolume()
    return
  }

  const state = player.getPlayerState?.()
  const duration = player.getDuration?.() ?? 0
  const current = player.getCurrentTime?.() ?? 0
  const settled = Date.now() - loadedAt > SETTLE_MS

  // A deliberate seek (progress bar, +/-10s) always lands, at once. Before
  // 0.12.1 it went through the drift check, so it was ignored for 15s after
  // any correction, and a 10s rewind never landed on a loose-leash client.
  const seekToken = now.seekToken || null
  if (seekToken && player.vtmSeekToken !== seekToken) {
    player.vtmSeekToken = seekToken
    player.seekTo(target, true)
    if (wantPlaying && state !== YT_STATE.PLAYING && state !== YT_STATE.BUFFERING) player.playVideo()
    if (!wantPlaying && (state === YT_STATE.PLAYING || state === YT_STATE.BUFFERING)) player.pauseVideo()
    return
  }

  if (wantPlaying) {
    if (state === YT_STATE.ENDED) {
      // Normally a song that ran out here waits for the leader to move the
      // queue on. But if the shared clock says we're well inside the song
      // (it was restarted), start it again instead of sitting silent.
      if (duration > 0 && target < duration - 8) { correctTo(player, target); player.playVideo() }
      return
    }
    const pastEnd = duration > 0 && target >= duration - 0.5
    if (settled && state === YT_STATE.PLAYING && !pastEnd && mayCorrect() && Math.abs(current - target) > driftTolerance()) {
      correctTo(player, target)
    }
    if (state !== YT_STATE.PLAYING && state !== YT_STATE.BUFFERING) {
      // Coming back from a pause (shared or personal): rejoin where everyone else is.
      if (settled && !pastEnd && Math.abs(current - target) > DRIFT_TOLERANCE_S) correctTo(player, target)
      player.playVideo()
    }
  } else {
    if (state === YT_STATE.PLAYING || state === YT_STATE.BUFFERING) player.pauseVideo()
    // Only the shared pause needs the player parked at the shared spot; a personal pause just waits.
    if (!localPaused && settled && Math.abs(current - target) > 1) player.seekTo(target, true)
  }
}

// ------------------------------------------------------- who's listening
// Each client reports what it actually hears as a flag on its own User
// (players may write their own User), only when that changes. The window's
// footer lists everyone, so the GM can see who's muted, paused, or blocked
// by their browser instead of guessing.

const BLOCKED_AFTER_MS = 8000
let notPlayingSince = 0
let reportedStatus = null
let reportTimer = null

/** What this client hears right now: listening, muted, paused, blocked or idle. */
export function myListenStatus () {
  const now = getNowPlaying()
  if (!now.isPlaying || !currentTrack()) { notPlayingSince = 0; return 'idle' }
  if (localPaused) { notPlayingSince = 0; return 'paused' }
  if (isLocallyMuted()) return 'muted'
  const state = getYouTubePlayer()?.getPlayerState?.()
  if (state === YT_STATE.PLAYING || state === YT_STATE.BUFFERING) { notPlayingSince = 0; return 'listening' }
  if (!notPlayingSince) notPlayingSince = Date.now()
  return Date.now() - notPlayingSince > BLOCKED_AFTER_MS ? 'blocked' : 'listening'
}

function reportListenStatus () {
  const status = myListenStatus()
  if (status === reportedStatus) return
  reportedStatus = status
  if (reportTimer) clearTimeout(reportTimer)
  // A short wait, so a skip (a second of "not playing") doesn't write twice.
  reportTimer = setTimeout(() => {
    reportTimer = null
    if (game.user.getFlag?.(MODULE_ID, 'listen') === reportedStatus) return
    game.user.setFlag?.(MODULE_ID, 'listen', reportedStatus)?.catch?.(() => { /* can't write own user: footer just shows less */ })
  }, 1500)
}

export const LISTEN_LABELS = {
  listening: { label: 'Listening', icon: 'fa-headphones', tone: 'ok' },
  muted: { label: 'Muted', icon: 'fa-volume-xmark', tone: 'off' },
  paused: { label: 'Paused for them', icon: 'fa-pause', tone: 'off' },
  blocked: { label: 'Blocked by their browser (needs a click)', icon: 'fa-triangle-exclamation', tone: 'warn' },
  idle: { label: 'Nothing playing', icon: 'fa-circle', tone: 'off' },
  unknown: { label: 'Older Jukebox (reload)', icon: 'fa-circle-question', tone: 'off' }
}

/** Everyone connected and what they hear, for the window's footer. */
export function listeners () {
  return game.users.filter(u => u.active).map(u => {
    const status = u.id === game.user.id ? myListenStatus() : (u.getFlag?.(MODULE_ID, 'listen') ?? 'unknown')
    return { id: u.id, name: u.name, isGM: u.isGM, status, ...(LISTEN_LABELS[status] ?? LISTEN_LABELS.unknown) }
  })
}

/** The leader's clock check: the song's time is up (per the shared clock) but its player never said "ended". */
function checkOverrun () {
  if (!isPlaybackLeader()) return
  const now = getNowPlaying()
  const track = currentTrack()
  const player = getYouTubePlayer()
  if (!now.isPlaying || !track || player?.vtmVideoId !== track.videoId) return
  const duration = player.getDuration?.() ?? 0
  if (duration > 0 && expectedPositionSeconds(now) > duration + OVERRUN_S) {
    handleTrackEnded(track.videoId).catch(err => console.error(`${MODULE_ID} |`, err))
  }
}

/** Starts the persistent hidden player for this client and resolves the shared journal — called once at module ready, independent of whether the Jukebox window is even open, so background playback survives the GM closing the app. */
export async function initJukebox () {
  await ensureJournal()
  await ensureYouTubePlayer({
    onEnded: () => handleTrackEnded(getYouTubePlayer()?.vtmVideoId).catch(err => console.error(`${MODULE_ID} |`, err)),
    // Any click in Foundry: the browser allows sound now, so make sure this
    // person's own volume/mute is in force and the song is where it should be.
    onGesture: () => { applyJukeboxVolume(); syncPlayerToState() }
  })
  applyJukeboxVolume()
  Hooks.on('updateJournalEntry', (doc) => {
    if (doc.id === journal?.id) syncPlayerToState()
  })
  syncPlayerToState()
  setInterval(() => {
    try {
      if (getNowPlaying().isPlaying) syncPlayerToState()
      applyJukeboxVolume() // YouTube can reset volume/mute by itself; this person's choice is re-applied every tick
      checkOverrun()
      reportListenStatus()
    } catch (err) { console.warn(`${MODULE_ID} | sync tick failed`, err) }
  }, SYNC_INTERVAL_MS)
  // A tab that was in the background (timers throttled) catches up the moment it's looked at again.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncPlayerToState() })
}

// ------------------------------------------------------------ volume

// Things that lower this client's Jukebox volume on top of the person's own
// slider: the Beast's muffle (muffle.js), and the Soundboard ducking the music
// under a loud sting (its own hook, so neither module imports the other). 1 = untouched.
let volumeScale = 1
let duckScale = 1

/**
 * The person's own volume times whatever is ducking it right now, and their
 * own mute: the one place the hidden player's sound is set from. Mute is
 * enforced twice over (volume 0 AND YouTube's mute), because YouTube can
 * un-mute itself on a new video, and the old first-click "unlock" used to
 * un-mute it too.
 */
export function applyJukeboxVolume (baseOverride) {
  const player = getYouTubePlayer()
  if (!player?.setVolume) return
  const base = Number(baseOverride ?? game.settings.get(MODULE_ID, 'jukeboxVolume') ?? 70)
  const muted = isLocallyMuted()
  try {
    player.setVolume(muted ? 0 : Math.round(Math.max(0, Math.min(100, base * volumeScale * duckScale))))
    if (muted) { if (!player.isMuted?.()) player.mute?.() } else if (player.isMuted?.()) player.unMute?.()
  } catch { /* player not ready yet: the next tick tries again */ }
}

/**
 * Other modules lower the music with a hook that passes a depth (0.3) while they need it, and 1 when they are done:
 * vtm-chronicle-soundboard under a loud sting, vtm-chronicle-stage while a performance plays. Each keeps its own depth
 * and the lowest wins, so a sting ending does not bring the music back up in the middle of a routine.
 */
const duckDepths = new Map()
for (const source of ['vtm-chronicle-soundboard', 'vtm-chronicle-stage']) {
  Hooks.on(`${source}.duck`, (depth) => {
    const d = Math.max(0, Math.min(1, Number(depth) || 1))
    if (d >= 1) duckDepths.delete(source)
    else duckDepths.set(source, d)
    duckScale = duckDepths.size ? Math.min(...duckDepths.values()) : 1
    applyJukeboxVolume()
  })
}

export function setJukeboxVolumeScale (scale) {
  volumeScale = Math.max(0, Math.min(1, Number(scale) || 0))
  applyJukeboxVolume()
}

/**
 * For other modules (Mind's Theater plays a backdrop's music with it): the playlists ({ id, name, tracks: [{ id, title }] }), what is playing now, play(playlistId, index) and
 * stop() (pauses, so Play picks the song up again). GM only for play and stop, like the Venues.
 */
export const jukeboxApi = {
  playlists: () => getPlaylists().map(p => ({ id: p.id, name: p.name, tracks: (p.tracks ?? []).map(t => ({ id: t.id, title: t.title })) })),
  nowPlaying: () => {
    const now = getNowPlaying()
    return { playlistId: now.playlistId ?? '', trackId: now.trackId ?? '', isPlaying: !!now.isPlaying }
  },
  play: async (playlistId, index = 0) => { if (game.user.isGM) await play(playlistId, Number(index) || 0) },
  stop: async () => { if (game.user.isGM) await pause() }
}
