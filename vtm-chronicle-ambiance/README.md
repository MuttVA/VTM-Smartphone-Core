# VtM Chronicle Suite — Ambiance

Two music tools in one window: a GM-triggered **mood engine** for ambient
scene audio, and a **Jukebox** for queuing up actual songs — paste a
YouTube link, build playlists, skip through them, loop them — synced for
everyone at the table, with four visual presets and an optional Car Radio
mode where players get to drive.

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

- A second tab in the same window. Paste a YouTube link into the queue box
  and it's added to whichever playlist you're browsing — title, channel
  and thumbnail come from YouTube's own public lookup automatically.
- Transport controls (Previous / Play-Pause / Next / Loop) work exactly
  like any media player. **Loop** cycles Off → All → One. Clicking any
  track in the queue jumps straight to it.
- Playback is genuinely synced: whoever presses Play, everyone connected
  hears the same track at (roughly) the same position — it's not a local
  preview. Under the hood, every client runs its own hidden YouTube
  player and a shared "now playing" state keeps them all pointed at the
  same video and position; there's no video window, just the title,
  channel, a YouTube-sourced thumbnail, and an animated VU-meter-style
  display.
- **Four visual presets** (GM-only, in the settings row at the bottom of
  the Jukebox tab): **Neon Nights** (90s synthwave, Miami-at-night neon),
  **Elysium Lounge** (a dark, gilded nightclub), **Static & Shadows**
  (desaturated, a flicker of found-footage paranoia), and **Underground
  Pulse** (acid-green industrial club pulse).
- **Layout** (also GM-only) switches between **Jukebox** (a tall cabinet
  with a sidebar of playlists) and **Car Radio** (a horizontal dashboard
  with playlists as a row of preset buttons) — and Car Radio mode also
  hands players full control of the queue: adding tracks, skipping,
  going back, reordering, pausing, looping, all of it. Creating/naming/
  deleting whole playlists stays GM-only in either layout — that's table
  prep, not something a passenger reaches over and changes.
- Volume is per-client (top right of the transport row) — not synced,
  since everyone's own speakers are their own call.
- A browser only allows audio to start playing programmatically after
  that browser tab has seen a real click; this module primes the player
  on your first click anywhere in the window, which covers the common
  case, but if audio doesn't start on a fresh session, one more click
  anywhere in Foundry should unstick it.

## Scope notes

- The Mood tab, and the toggle it needs to reach the window, is GM-only,
  same as Forge. The Jukebox tab is NOT — the toggle is visible to every
  connected player (if they have nothing to do there, it's just a
  read-only "what's playing" view; Car Radio mode is what gives them
  actual controls).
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
```
