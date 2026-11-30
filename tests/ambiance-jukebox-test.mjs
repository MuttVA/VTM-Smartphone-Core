// Ambiance 0.9.0 Jukebox logic, outside Foundry: link parsing, the drift
// re-sync, who auto-advances, the bulk playlist import, Venues and the
// Beast muffle. Stubs only the few Foundry globals these files touch.
// Run: node tests/ambiance-jukebox-test.mjs
import assert from 'node:assert/strict'

const hooks = new Map()
globalThis.Hooks = {
  on: (name, fn) => { if (!hooks.has(name)) hooks.set(name, []); hooks.get(name).push(fn) },
  once: (name, fn) => globalThis.Hooks.on(name, fn),
  callAll: (name, ...args) => { for (const fn of hooks.get(name) ?? []) fn(...args) }
}
let idn = 0
globalThis.foundry = {
  utils: {
    randomID: () => `id${++idn}`,
    hasProperty: (o, path) => path.split('.').reduce((a, k) => (a && k in a ? a[k] : undefined), o) !== undefined
  }
}
globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { OBSERVER: 2, OWNER: 3 } }

const settings = new Map(Object.entries({
  'vtm-chronicle-ambiance.jukeboxMode': 'jukebox',
  'vtm-chronicle-ambiance.jukeboxPreset': 'strip-marquee',
  'vtm-chronicle-ambiance.jukeboxVolume': 80,
  'vtm-chronicle-ambiance.jukeboxMuted': false,
  'vtm-chronicle-ambiance.jukeboxPlaylists': [],
  'vtm-chronicle-ambiance.jukeboxNowPlaying': {},
  'vtm-chronicle-ambiance.venues': [],
  'vtm-chronicle-ambiance.presets': [{ id: 'm1', name: 'Slots', tracks: ['a.ogg'], volume: 0.6, loop: true }],
  'vtm-chronicle-ambiance.currentMood': '',
  'vtm-chronicle-ambiance.bedScale': 1,
  'vtm-chronicle-ambiance.muffleOnHunger': true,
  'vtm-chronicle-ambiance.muffleHeartbeat': false
}))

class FakeJournal {
  constructor (data) { this.id = 'J1'; this.flags = data.flags; this.ownership = data.ownership }
  getFlag (scope, key) { return this.flags[scope]?.[key] }
  async setFlag (scope, key, value) { this.flags[scope][key] = structuredClone(value); Hooks.callAll('updateJournalEntry', this) }
  async update () {}
}
const journals = []
globalThis.JournalEntry = { create: async (data) => { const j = new FakeJournal(data); journals.push(j); return j } }

let serverTime = 1_000_000
const gm = { id: 'aGM', isGM: true, active: true, name: 'GM' }
const p1 = { id: 'bP1', isGM: false, active: true, name: 'Ana', character: null }
const p2 = { id: 'cP2', isGM: false, active: true, name: 'Bo', character: null }
const users = [gm, p1, p2]
globalThis.game = {
  user: gm,
  users: Object.assign(users, { activeGM: gm }),
  time: { get serverTime () { return serverTime } },
  journal: { has: (id) => journals.some(j => j.id === id), find: (fn) => journals.find(fn) },
  playlists: { find: () => null },
  modules: new Map([['vtm-chronicle-core', { api: { wire: { isLeadGM: () => game.user === gm } } }]]),
  settings: {
    get: (m, k) => settings.get(`${m}.${k}`),
    set: async (m, k, v) => { settings.set(`${m}.${k}`, v); Hooks.callAll('updateSetting', { key: `${m}.${k}` }) }
  }
}
globalThis.canvas = { tokens: { controlled: [] } }
globalThis.document = { addEventListener () {}, hidden: false }

// The hidden YouTube player, faked: records what sync asks of it.
const calls = []
const fakePlayer = {
  vtmVideoId: null, state: -1, time: 0, duration: 200, volume: null,
  loadVideoById (o) { calls.push(['load', o.videoId, Math.round(o.startSeconds)]); this.state = 1; this.time = o.startSeconds },
  cueVideoById (o) { calls.push(['cue', o.videoId]); this.state = 5 },
  stopVideo () { calls.push(['stop']) },
  playVideo () { calls.push(['play']); this.state = 1 },
  pauseVideo () { calls.push(['pause']); this.state = 2 },
  seekTo (t) { calls.push(['seek', Math.round(t)]); this.time = t },
  getPlayerState () { return this.state },
  getCurrentTime () { return this.time },
  getDuration () { return this.duration },
  setVolume (v) { this.volume = v },
  mute () {}
}
globalThis.ui = { notifications: { info () {}, warn () {} } }
globalThis.window = { YT: { Player: function (_id, opts) { setTimeout(() => opts.events.onReady(), 0); return fakePlayer } } }
globalThis.document.getElementById = () => null
globalThis.document.createElement = () => ({})
globalThis.document.body = { appendChild () {} }

const yt = await import('../vtm-chronicle-ambiance/scripts/youtube-player.js')
const jb = await import('../vtm-chronicle-ambiance/scripts/jukebox-data.js')

// ---------------------------------------------------------------- parsing
assert.equal(jb.parseYouTubeId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ')
assert.equal(jb.parseYouTubePlaylistId('https://www.youtube.com/playlist?list=PLabcdefghij123'), 'PLabcdefghij123')
assert.equal(jb.parseYouTubePlaylistId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghij123'), null, 'a song copied out of a playlist queues just the song')
assert.equal(jb.hasPlaylistAlongsideVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghij123'), true)
assert.equal(jb.parseYouTubePlaylistId('https://youtu.be/dQw4w9WgXcQ'), null)

// ------------------------------------------------------------ the journal
await jb.createPlaylist('Lounge')
assert.equal(journals.length, 1)
const lounge = jb.getPlaylists()[0].id

// Bulk import: one write, dedupes against itself and the target.
let writes = 0
Hooks.on('updateJournalEntry', () => writes++)
const items = ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'aaaaaaaaaaa', 'ccccccccccc'].map(videoId => ({ videoId, meta: { title: `T-${videoId[0]}` } }))
const before = writes
let r = await jb.requestAction('addTracks', { playlistId: lounge, items, addedBy: 'GM' })
assert.equal(r.ok, true); assert.equal(r.added, 3); assert.equal(writes - before, 1, 'one journal write for the whole import')
r = await jb.requestAction('addTracks', { playlistId: lounge, items, addedBy: 'GM' })
assert.equal(r.added, 0, 'already there')
r = await jb.requestAction('addTracks', { items: items.slice(0, 1), addedBy: 'GM', newPlaylistName: 'Rat Pack Hits' })
assert.equal(jb.getPlaylists().find(p => p.id === r.playlistId).name, 'Rat Pack Hits')

// ----------------------------------------------------------- server clock
await jb.requestAction('jumpToTrack', { playlistId: lounge, trackIndex: 0 })
assert.equal(jb.getNowPlaying().startedAt, serverTime, 'timestamps are server time')

// ------------------------------------------------------------- drift sync
// youtube-player keeps its player private; ensureYouTubePlayer builds ours from window.YT.Player.
await yt.ensureYouTubePlayer()
fakePlayer.vtmVideoId = null
calls.length = 0
jb.syncPlayerToState()
assert.deepEqual(calls[0], ['load', 'aaaaaaaaaaa', 0])

// 30 s later (shared clock), this client is stuck at 3 s: pulled forward once settled.
serverTime += 30_000
fakePlayer.time = 3
const realNow = Date.now
Date.now = () => realNow() + 10_000 // past the settle window
calls.length = 0
jb.syncPlayerToState()
assert.deepEqual(calls.find(c => c[0] === 'seek'), ['seek', 30], 'drifted client is pulled back to the shared spot')

// Within tolerance: left alone.
fakePlayer.time = 29
calls.length = 0
jb.syncPlayerToState()
assert.equal(calls.some(c => c[0] === 'seek'), false)

// A seek by someone else now reaches every client (it didn't before 0.9.0).
await jb.requestAction('seek', { seconds: 120 })
jb.syncPlayerToState()
assert.equal(Math.round(fakePlayer.time), 120)

// 0.12.1: a deliberate seek lands even right after a drift correction (the
// cooldown used to swallow it), and only once: the next pass leaves it be.
calls.length = 0
jb.syncPlayerToState()
assert.equal(calls.some(c => c[0] === 'seek'), false, 'a seek is applied once')

// An ended song near its end isn't restarted while waiting for the leader.
fakePlayer.state = 0
fakePlayer.duration = 125
calls.length = 0
jb.syncPlayerToState()
assert.equal(calls.length, 0)
// ...but one the shared clock says is well inside the song starts again.
fakePlayer.duration = 200
jb.syncPlayerToState()
assert.deepEqual(calls.map(c => c[0]), ['seek', 'play'], 'restarted song rejoins the shared spot')
fakePlayer.state = 1

// ------------------------------------------------------- who auto-advances
assert.equal(jb.isPlaybackLeader(), true, 'lead GM')
game.user = p1
assert.equal(jb.isPlaybackLeader(), false, 'a player, GM online')
gm.active = false; game.users.activeGM = null
// 0.12.0: players own the Jukebox journal, so the first one keeps the queue moving in either mode.
assert.equal(jb.isPlaybackLeader(), true, 'Jukebox mode, no GM: first connected player')
settings.set('vtm-chronicle-ambiance.jukeboxMode', 'carRadio')
assert.equal(jb.isPlaybackLeader(), true, 'Car Radio, no GM: first connected player')
game.user = p2
assert.equal(jb.isPlaybackLeader(), false)
game.user = gm; gm.active = true; game.users.activeGM = gm
settings.set('vtm-chronicle-ambiance.jukeboxMode', 'jukebox')

// ------------------------------------------------------------------ venues
const vd = await import('../vtm-chronicle-ambiance/scripts/venue-data.js')
await vd.addStarterVenues()
await vd.addStarterVenues()
assert.equal(vd.getVenues().length, 6, 'starter set is not doubled')
const lv = vd.getVenues().find(v => v.name === 'The Lounge')
// Moods need a real Playlist to trigger; stub the mood trigger path by giving the world one.
const sounds = []
const fakeAmbPlaylist = {
  sounds,
  getFlag: () => true,
  createEmbeddedDocuments: async (_t, data) => data.map(d => { const s = { ...d, id: `s${sounds.length}` }; sounds.push(s); return s }),
  updateEmbeddedDocuments: async (_t, ups) => { for (const u of ups) Object.assign(sounds.find(s => s.id === u._id), u) }
}
game.playlists = { find: (fn) => (fn(fakeAmbPlaylist) ? fakeAmbPlaylist : null) }
await vd.updateVenue(lv.id, { playlistId: lounge, moodId: 'm1', bedLevel: 0.4 })
await vd.triggerVenue(lv.id)
assert.equal(settings.get('vtm-chronicle-ambiance.jukeboxPreset'), 'lounge-act', 'skin applied')
assert.equal(jb.getNowPlaying().playlistId, lounge)
assert.equal(jb.getNowPlaying().venueId, lv.id)
assert.equal(vd.getCurrentVenue().name, 'The Lounge')
assert.ok(Math.abs(sounds[0].volume - 0.6 * 0.4) < 1e-9, 'mood plays as a bed under the music')
// Playing another playlist leaves the venue.
const other = jb.getPlaylists().find(p => p.name === 'Rat Pack Hits').id
await jb.requestAction('jumpToTrack', { playlistId: other, trackIndex: 0 })
assert.equal(jb.getNowPlaying().venueId, '')
// Next within the venue playlist keeps it.
await vd.triggerVenue(lv.id)
await jb.requestAction('next')
assert.equal(jb.getNowPlaying().venueId, lv.id)

// ------------------------------------------------------------------ muffle
const mf = await import('../vtm-chronicle-ambiance/scripts/muffle.js')
const kindred = { type: 'vampire', name: 'Rosa', isOwner: true, system: { hunger: { value: 4 }, frenzyActive: false } }
p1.character = kindred
game.user = p1
mf.refreshMuffle()
assert.equal(mf.muffleState().on, false)
kindred.system.hunger.value = 5
mf.refreshMuffle()
assert.deepEqual([mf.muffleState().on, mf.muffleState().reason], [true, 'hunger'])
kindred.system.frenzyActive = true
mf.refreshMuffle()
assert.equal(mf.muffleState().reason, 'frenzy')
await new Promise(res => setTimeout(res, 1600))
assert.equal(fakePlayer.volume, Math.round(80 * 0.16), 'Jukebox ducked to the frenzy level (0.12.0 deeper muffle)')
kindred.system.frenzyActive = false; kindred.system.hunger.value = 3
mf.refreshMuffle()
await new Promise(res => setTimeout(res, 1600))
assert.equal(fakePlayer.volume, 80, 'back to their own volume')
game.user = gm
gm.character = kindred; kindred.system.hunger.value = 5
mf.refreshMuffle()
assert.equal(mf.muffleState().on, false, 'the GM is never muffled')

Date.now = realNow
console.log('ambiance jukebox: all checks passed')
process.exit(0)
