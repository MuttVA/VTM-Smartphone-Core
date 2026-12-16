# VtM Chronicle Suite — Jukebox

(Called "Ambiance" before 0.10.2. Only the name changed: the module id is still
`vtm-chronicle-ambiance`, so settings, playlists, Venues and macros carry over.)

Two music tools in one window: a GM-triggered **mood engine** for ambient
scene audio, and a **Jukebox** — a standalone prop window (no Foundry
title bar; it's its own thing, draggable and resizable by its own custom
header and corner handle) for queuing up actual songs. Paste a YouTube
link, build playlists, skip through them, loop them, drag-reorder the
queue — synced for everyone at the table, with six complete visual
presets and a Car Radio layout where players get full control.

Requires **VtM Chronicle Suite — Core** and the **wod5e** game system.

## Moods

- A small floating button (draggable, position remembered) opens the mood
  palette — GM-only, same as the Forge toggle.
- Click a mood and its first track fades in while whatever was playing
  fades out, and the scene's darkness eases toward that mood's target
  level (if it has one). **Silence** fades everything out without touching
  the lighting.
- A mood's tracks are a rotation, not layers — only one plays at a time.
  While a mood is active, **Skip Track** in the header advances it to the
  next track in its list (wrapping back to the first), so a mood with
  several tracks doesn't loop the exact same clip all night. Each mood
  also has its own **Loop** toggle: on, the current track repeats forever;
  off, it plays through once and stops.
- Moods are entirely GM-defined: name, an icon (any Font Awesome class),
  an accent color, an ordered list of audio tracks (picked with Foundry's
  own file browser), loop on/off, a volume, and an optional target
  darkness.
- Playback runs on a real Foundry Playlist the module owns behind the
  scenes (named "Chronicle Ambiance" in the Playlists sidebar) — not an
  ad-hoc local sound — because that's what keeps every player's actual
  audio in sync automatically, the same way any other Foundry playlist
  does. Each track's fade duration is set on the `PlaylistSound` itself,
  so the audio crossfade uses Foundry's own per-client fade behavior
  rather than a hand-rolled one.
- Scene darkness easing, on the other hand, **is** hand-rolled: an earlier
  version assumed Foundry would smooth a `darkness` change passed with the
  `animateDarkness` update option, but that didn't actually transition
  smoothly in practice. It now eases in 20 explicit steps over the same
  ~2.5s the audio crossfade takes, driven entirely by this module.

## Jukebox

- Opens as a three-column layout: **Playlists** (search, covers taken
  from each playlist's first track) on the left, **Now Playing** (big
  art, title, an animated equalizer, a click-and-drag seek bar, Shuffle /
  Previous / Back 10s / Play / Forward 10s / Next / Loop, volume) in the
  center, and **Up Next** (the current queue, drag-and-drop reorderable,
  with "Add from YouTube" at the bottom) on the right. A status bar along
  the bottom shows who's driving, whether requests are open, how many
  players are connected, and the current preset.
- Paste a YouTube link into the queue box and it's added to whichever
  playlist you're browsing — title, channel and thumbnail come from
  YouTube's own public lookup automatically; a duplicate already in that
  playlist is caught before it's even submitted. No playlist to browse
  yet? That's fine — the first link you paste with none selected lands in
  an auto-created "Quick Queue" playlist instead of asking you to set one
  up first; rename or organize it later if you want to.
- Playback is genuinely synced: whoever presses Play, everyone connected
  hears the same track at (roughly) the same position — it's not a local
  preview. Every client runs its own hidden YouTube player and a shared
  "now playing" state keeps them all pointed at the same video and
  position; there's no video window, just the title, channel, a
  YouTube-sourced thumbnail, and an animated equalizer.
- **Ten complete visual presets** (gear icon, top right — GM-only, so
  that icon isn't shown to players at all) — each one
  restyles the whole interface (background, panels, borders, glow,
  scanlines, radius, typography), not just an accent color. Four are
  Las Vegas: **Strip Marquee** (casino-sign gold and magenta, a ring of
  chasing marquee bulbs), **Fremont Neon** (old downtown tube lettering
  that buzzes now and then), **Lounge Act** (velvet, brass and slow
  drifting smoke) and **Desert Highway** (an amber car-stereo display on
  the road out of town, made for Car Radio). The rest:
  **Neon Nights** (90s Las Vegas synthwave), **Blood Opera** (a dark, gilded
  nightclub), **Second Inquisition** (functional surveillance-gear
  green/amber), **The Blue Room** (a contemporary cobalt nightclub),
  **Shadowlands** (desaturated, faintly decayed, a slow flicker), and
  **Meridian Clinical** (a frosted-glass, clinical, light theme — the one
  preset that isn't dark). The lightbulb icon next to it turns off every
  decorative effect (scanlines, glow, motion) at once, for a client that
  wants it plain; the window also respects your OS's reduced-motion
  setting automatically.
- **Jukebox / Car Radio** (the pill switch in the header, GM-only):
  **Jukebox** is the three-column layout above. **Car Radio** reshapes
  the same window into a horizontal dashboard — a wide LCD-style display,
  a rotary volume knob, playlists as a row of preset chips — and ALSO
  hands players full control of the current queue: adding tracks,
  skipping, going back, reordering, pausing, looping, all of it. Creating,
  naming or deleting whole playlists stays GM-only in either layout —
  that's table prep, not something a passenger reaches over and changes.
  "Full control" is real Foundry document ownership, not a GM relay —
  switching to Car Radio grants every player OWNER permission on the
  journal the Jukebox stores its data in (the same mechanism that lets a
  player edit their own character sheet), so their actions write directly
  and work the instant they take effect, with no dependency on any
  particular client being online to shepherd them through.
- Per-client volume and mute (bottom of the Now Playing column) — not
  synced, since everyone's own speakers are their own call. If your
  browser blocked autoplay for this session, a small "click to enable
  audio" prompt appears; one click unsticks it.
- The window itself is a standalone prop, not a Foundry dialog: it's a
  plain element appended straight to the page (the same technique
  vtm-chronicle-phone and the DnD Slate modules use for their own shells,
  not a Foundry ApplicationV2 window at all — an ApplicationV2 attempt at
  this kept opening pinned off-screen and wasn't fixable from the outside).
  Drag it by its own header, resize it from the corner handle, close it
  with its own ✕ — there's no Foundry title bar anywhere.

## New in 0.13.3

- **Dips under the Stage.** While a performance on the Stage (vtm-chronicle-stage)
  plays with "Lower the Jukebox" ticked, the music drops on each screen and comes
  back when it stops. The Soundboard and the Stage each keep their own dip and the
  lower one wins, so a sting ending mid-routine no longer brings the music back up.
  Not yet tried in Foundry.

## New in 0.13.1

- **Ducks under the Soundboard.** While a Soundboard pad marked "Duck the
  music" plays (a gunshot, a dread sting), the Jukebox drops to about a third
  of its volume on that screen and comes back when the sound ends. Not yet
  tried in Foundry.

## New in 0.13.0

- **For other modules:** `api.jukebox` has `playlists()`, `nowPlaying()`, `play(playlistId, index)` and `stop()` (pauses). Mind's Theater 0.27.0 uses it to start a backdrop's music when the backdrop goes up. Nothing changes in the Jukebox window. Not yet tried in Foundry.

## New in 0.12.1

- **Seeking works again.** Dragging the progress bar or pressing the 10s
  buttons now moves everyone's music right away. Before, a seek was treated
  like drift and could be ignored for up to 15 seconds after a sync fix, and a
  10s rewind never landed for a player on a slow connection. Not yet tried in
  Foundry.

## New in 0.12.0

- **A deeper Beast muffle.** At Hunger 5 and in Frenzy (Frenzy is stronger) the
  music drops further, a low "through the wall" rumble comes in under it, and
  every heartbeat briefly pushes the music down so the pulse bleeds through the
  song. Works with Beast's own heartbeat too (the music pulses to it). A true
  low-pass on YouTube audio is impossible in a browser; this is the closest
  honest fake. The player also gets a one-line notice when it starts, so the
  drop reads as the Beast and not as the Jukebox cutting out.
- **Who's listening, for real.** The footer now says "2 of 3 listening"; hover
  it to see each person: listening, muted, paused for them, or blocked by their
  browser (they need to click once in Foundry). The dot turns red when someone
  is blocked. Stored as a flag on each user's own User.
- **The music keeps going without the GM.** With no GM online, the first
  connected player's client moves the queue on when a song ends, in GM Control
  mode too. For that, players are now always owners of the Jukebox journal;
  GM Control still locks their buttons, but it's a UI lock, not a server one.
- **Car Radio knob:** the mute icon now sits on the knob as designed (a CSS
  class name didn't match).
- **Style button on the mini player** (palette icon): steps through the styles,
  for your own window as a player, for everyone as the GM.

## New in 0.11.0

- **Players pick their own look.** The palette button at the top of a
  player's Jukebox window chooses any of the ten styles for their window only.
  "Same as the table" follows the GM's style (and Venues) again. The GM's gear
  still sets the table's style for everyone who hasn't picked their own.
- The gear/palette menu no longer draws underneath the Up Next column (which
  also made the Style dropdown impossible to click).
- **Your own pause and mute, which the GM can't undo.** Every listener gets a
  "Pause just for me" button (under the song title, and the headphones icon on
  the mini player). Players who can't drive the Jukebox (GM Control mode) also
  get a working Play/Pause button again: it pauses the music on their own
  computer only. Rejoining jumps back to where the table is. A personal pause
  lasts until you rejoin or reload; mute is remembered. Before, the sync loop
  restarted a paused player within 4 seconds.
- **Mute that stays muted.** Mute is now enforced every few seconds (volume 0
  plus YouTube's mute), so a new song or YouTube resetting itself can't bring
  the sound back. The old first-click "audio unlock" un-muted anyone who had
  muted before reloading; it's gone. In Car Radio, one tap on the knob could
  toggle mute twice (on, then straight back off); that's fixed too.
- **Fewer cut-outs.** Causes found and fixed:
  - Slow connections got stuck in a seek loop: drift correction seeked, the
    seek re-buffered, the player fell behind again and was seeked again. Now
    corrections have a 15 s cooldown and a client that keeps drifting gets a
    10 s leash instead of more seeks.
  - Loop One (and Loop All on a one-song playlist) went silent at the end of
    the song for everyone: the same song "restarting" looked like no change.
    Each start now carries its own token, so it really restarts.
  - Reordering or removing a song above the one playing switched everyone to a
    different song (now-playing was stored by position). It's now pinned by the
    song's id.
  - The first click in Foundry paused whatever was playing for a few seconds
    (the old audio unlock). Clicks now just re-apply your volume and resync.
- Still by design: at Hunger 5 or in Frenzy your music drops to about a third
  (Beast muffle). Your own pause/mute also silences the muffle heartbeat when
  no Mood is playing.

## New in 0.10.2

- Renamed from Ambiance to Jukebox everywhere a player or GM sees it (window,
  button tooltip, module list, Core's suite list). Ids, settings, the API and the
  "Chronicle Ambiance" playlist that Moods play through are unchanged.

## New in 0.10.0

- **A cleaner, more immersive window.** The current song's artwork,
  blurred and tinted, fills the background, so the Jukebox changes colour
  with every track. Glass cards with room between them replace the ruled
  grid; the artwork is the centrepiece; transport is quiet icon buttons
  around one bold play button; the progress knob only shows when you
  reach for it (and now actually follows the song). The status bar is one
  quiet line.
- **Playlists rail.** In Jukebox mode the playlists column is a slim
  strip of covers that opens over the window on hover or keyboard focus.
- **Mini player.** The shrink button in the header (each person's own
  choice) collapses the window to a small floating bar: artwork, title,
  venue or Beast note, progress, previous / play / next, mute.
- **Skins feel physical.** Strip Marquee's bulbs sit in a dark band round
  the frame; Fremont Neon's frame and cover are lit glass tubes; Lounge
  Act gets a brass rail.

## New in 0.9.0

- **Everyone stays on the same beat.** Every client now checks its own
  player against the shared state every few seconds and pulls itself back
  if it has wandered more than 2 seconds. Timing uses Foundry's server
  clock rather than each computer's own, which differ. Seeks (the bar,
  ±10s) now reach every player; before, only the person seeking moved.
- **Auto-advance no longer needs the GM's player to hear the end.** The
  lead GM moves the queue on; if its player never reported "ended"
  (autoplay blocked, a stall), its clock check does it anyway. With no GM
  online in Car Radio mode, the first connected player takes over.
- **Import a whole YouTube playlist.** Paste a playlist page link
  (`youtube.com/playlist?list=...`). A GM gets a new Jukebox playlist
  named after it; a player in Car Radio adds the songs to the playlist
  they're browsing. No API key: a throwaway hidden player reads the list
  (YouTube caps that at about 200 songs). A link to one song inside a
  playlist still queues just that song, with a hint.
- **Venues.** One click (the Venues strip under the header, GM only)
  sets a Jukebox playlist, an ambient bed under it (any Mood, at its own
  lower "bed level", or fade the ambience out) and a look, together.
  "Add the Vegas starter set" makes Casino Floor, The Lounge, Fremont
  Dive Bar, Elysium Penthouse, Desert Highway and Haven with their looks
  set; link your own playlists and moods to them. Everyone sees "Playing
  in ..." under the song until a different playlist is played.
- **Car Radio stations.** Each playlist gets its own made-up FM frequency
  and K-call letters on the Car Radio display.
- **The Beast muffles the music.** When the Kindred a player is playing
  (a controlled token they own, else their assigned character) reaches
  Hunger 5 or goes into Frenzy, that player's music goes far away: the
  Jukebox drops to about a third (a fifth in Frenzy), the ambient bed is
  low-passed to a dull thud, a soft heartbeat plays under it, and the
  window blurs red. Only that player hears it; the GM never does. The
  Jukebox itself can't be truly filtered (browsers don't let a page touch
  a YouTube iframe's audio), so it's volume plus everything around it.
  Module settings: "Muffle the Jukebox at Hunger 5 or Frenzy" (world) and
  "Heartbeat under muffled music" (each player).

## Scope notes

- The Mood tab is GM-only (reachable from the gear-icon settings menu,
  since the header's Jukebox/Car Radio switch is a different thing — the
  Jukebox's own layout, not which tool you're in). The Jukebox itself is
  NOT GM-only — the toggle is visible to every connected player (if
  Car Radio mode is off, it's a read-only "what's playing" view; Car
  Radio is what gives them actual controls).
- The Jukebox's shared data lives on a JournalEntry named "Chronicle
  Jukebox (do not delete)" that the module creates for itself the first
  time it's needed. It'll show up in everyone's Journal sidebar (document
  ownership controls who can read/write it, not whether it's listed) —
  deleting it would lose every playlist, so it's named accordingly; the
  module recreates an empty one if it's ever gone.
- Deliberately **not** built in this pass, to keep the rebuild itself
  solid rather than spreading thin across a dozen features at once:
  a request-approval/voting pipeline for Car Radio (it's full-control or
  nothing, there's no "Locked / Requests / Pass the Aux / Vote" tiering),
  JSON export/import
  with schema migration or undo, pop-out/mini-player window tiers, and
  per-track metadata beyond what's needed to display it (tags, notes,
  custom overrides, start/end trim points). "Listeners" in the status bar
  means currently-connected Foundry users, not an opt-in listener roster.
  Auto-advance is always on (not a toggle).
- No macro/hotbar shortcut is built yet, but the public API below makes one
  easy to add.

## Integration for macros or other modules

```js
const api = game.modules.get('vtm-chronicle-ambiance').api
api.open()                    // opens the window (Moods tab for a GM, Jukebox for a player)
api.getPresets()              // [{ id, name, icon, color, tracks, activeTrackIndex, loop, darkness, volume }, ...]
api.triggerMood(presetId)     // crossfades to that mood, starting at its first track
api.skipTrack(presetId)       // advances that mood to its next track, if it's the one currently playing
api.silence()                 // fades everything out
api.getVenues()               // [{ id, name, icon, color, playlistId, start, moodId, bedLevel, skin }, ...]
api.triggerVenue(venueId)     // look + playlist + ambient bed in one go
```

## Kept out of the Chronicle (0.13.2, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
