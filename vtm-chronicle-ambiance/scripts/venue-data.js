/**
 * VtM Chronicle Suite — Ambiance: Venues
 *
 * A Venue is "where the music is coming from tonight": one GM click that
 * sets three things together, so the Storyteller doesn't juggle a mood, a
 * playlist and a skin while players are talking:
 *
 *   - a Jukebox playlist to start (from its first song, or a random one),
 *   - an ambient bed: one of the existing Moods, played UNDER the music at
 *     the Venue's bed level (casino floor chatter under a lounge set), or
 *     "Silence" to fade the ambience out, or "Keep" to leave it alone,
 *   - a Jukebox skin, or "Keep" to leave the look alone.
 *
 * Any of the three can be left out: a Venue with no playlist just changes
 * the room tone and the look. Venues are GM data in a world setting (like
 * Moods); every client reads them only to show "Playing in ..." next to
 * the song. The current Venue lives on the shared now-playing state
 * (jukebox-data.js `venueId`), and drops off as soon as anyone plays a
 * different playlist, so it never claims a room the music has left.
 */

import { MODULE_ID, getPresets as getMoods, triggerMood, silence } from './mood-data.js'
import { PRESETS as SKINS, getPlaylists, getNowPlaying, playForVenue, markVenue, setPreset } from './jukebox-data.js'

export const BED_KEEP = ''
export const BED_SILENCE = '__silence__'
export const SKIN_KEEP = ''

export function emptyVenue (patch = {}) {
  return {
    id: foundry.utils.randomID(),
    name: 'New Venue',
    icon: 'fa-solid fa-location-dot',
    color: '#ffcf5a',
    playlistId: '',
    start: 'first',
    moodId: BED_KEEP,
    bedLevel: 0.35,
    skin: SKIN_KEEP,
    ...patch
  }
}

/** Six places a Las Vegas night tends to pass through. Names and looks only: the GM links their own playlists and moods. */
export const STARTER_VENUES = [
  { name: 'Casino Floor', icon: 'fa-solid fa-dice', color: '#ffcf5a', skin: 'strip-marquee' },
  { name: 'The Lounge', icon: 'fa-solid fa-martini-glass-citrus', color: '#d4a85a', skin: 'lounge-act' },
  { name: 'Fremont Dive Bar', icon: 'fa-solid fa-beer-mug-empty', color: '#3ff0ff', skin: 'fremont-neon' },
  { name: 'Elysium Penthouse', icon: 'fa-solid fa-building', color: '#c9a227', skin: 'blood-opera' },
  { name: 'Desert Highway', icon: 'fa-solid fa-road', color: '#ffb347', skin: 'desert-highway', start: 'random' },
  { name: 'Haven', icon: 'fa-solid fa-door-closed', color: '#a89bc4', skin: 'shadowlands' }
]

export function getVenues () {
  return game.settings.get(MODULE_ID, 'venues') ?? []
}

async function saveVenues (venues) {
  await game.settings.set(MODULE_ID, 'venues', venues)
}

export async function addVenue () {
  if (!game.user.isGM) return
  await saveVenues([...getVenues(), emptyVenue()])
}

/** Adds whichever starter Venues aren't already there (matched by name), so pressing it twice doesn't double them up. */
export async function addStarterVenues () {
  if (!game.user.isGM) return
  const venues = getVenues()
  const have = new Set(venues.map(v => v.name.toLowerCase()))
  const fresh = STARTER_VENUES.filter(v => !have.has(v.name.toLowerCase())).map(v => emptyVenue(v))
  if (fresh.length) await saveVenues([...venues, ...fresh])
}

export async function updateVenue (id, patch) {
  if (!game.user.isGM) return
  await saveVenues(getVenues().map(v => (v.id === id ? { ...v, ...patch } : v)))
}

export async function removeVenue (id) {
  if (!game.user.isGM) return
  await saveVenues(getVenues().filter(v => v.id !== id))
}

export function getCurrentVenue () {
  const id = getNowPlaying().venueId
  return id ? getVenues().find(v => v.id === id) ?? null : null
}

/** One click: skin, playlist, ambient bed — in that order, so the window has its new look by the time the song lands. */
export async function triggerVenue (id) {
  if (!game.user.isGM) return
  const venue = getVenues().find(v => v.id === id)
  if (!venue) return

  if (venue.skin && SKINS.some(s => s.id === venue.skin)) await setPreset(venue.skin)

  const playlist = getPlaylists().find(p => p.id === venue.playlistId && p.tracks.length)
  if (playlist) {
    const index = venue.start === 'random' ? Math.floor(Math.random() * playlist.tracks.length) : 0
    await playForVenue(playlist.id, index, venue.id)
  } else {
    await markVenue(venue.id)
  }

  if (venue.moodId === BED_SILENCE) {
    await silence()
  } else if (venue.moodId && getMoods().some(m => m.id === venue.moodId)) {
    // Under a playlist the mood is a bed; on its own it plays at full volume.
    const level = Number(venue.bedLevel)
    await triggerMood(venue.moodId, { volumeScale: playlist ? (Number.isFinite(level) ? level : 0.35) : 1 })
  }

  game.modules.get('vtm-chronicle-core')?.api?.ui?.toast?.(`Now: ${venue.name}`, { icon: venue.icon, tone: 'accent', duration: 2500 })
}
