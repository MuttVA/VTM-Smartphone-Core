# VtM Chronicle Suite — Ambiance

A GM-triggered mood engine for the *Miami by Night* WoD5e game. Pick a
mood — Tense Negotiation, Combat, Haven, Street, Ritual, or anything you
define — and it crossfades ambient audio and eases the scene's darkness to
match, synced for every connected player.

Requires **VtM Chronicle Suite — Core** and the **wod5e** game system.

## What it does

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

## Scope notes

- This is a GM tool: the toggle and window don't appear for players at
  all, matching Forge.
- No macro/hotbar shortcut is built yet, but the public API below makes one
  easy to add.

## Integration for macros or other modules

```js
const api = game.modules.get('vtm-chronicle-ambiance').api
api.open()                    // opens the mood palette
api.getPresets()              // [{ id, name, icon, color, tracks, activeTrackIndex, loop, darkness, volume }, ...]
api.triggerMood(presetId)     // crossfades to that mood, starting at its first track
api.skipTrack(presetId)       // advances that mood to its next track, if it's the one currently playing
api.silence()                 // fades everything out
```
