# VtM Chronicle Suite — Ambiance

A GM-triggered mood engine for the *Miami by Night* WoD5e game. Pick a
mood — Tense Negotiation, Combat, Haven, Street, Ritual, or anything you
define — and it crossfades ambient audio and eases the scene's darkness to
match, synced for every connected player.

Requires **VtM Chronicle Suite — Core** and the **wod5e** game system.

## What it does

- A small floating button (draggable, position remembered) opens the mood
  palette — GM-only, same as the Forge toggle.
- Click a mood and its assigned track(s) fade in while whatever was
  playing fades out, and the scene's darkness eases toward that mood's
  target level (if it has one). **Silence** fades everything out without
  touching the lighting.
- Moods are entirely GM-defined: name, an icon (any Font Awesome class),
  an accent color, one or more audio tracks (picked with Foundry's own
  file browser), a volume, and an optional target darkness.
- Playback runs on a real Foundry Playlist the module owns behind the
  scenes (named "Chronicle Ambiance" in the Playlists sidebar) — not an
  ad-hoc local sound — because that's what keeps every player's actual
  audio in sync automatically, the same way any other Foundry playlist
  does. Each track's fade duration is set on the `PlaylistSound` itself,
  so the crossfade uses Foundry's own per-client fade behavior rather than
  a hand-rolled one.

## Scope notes

- This is a GM tool: the toggle and window don't appear for players at
  all, matching Forge.
- Scene darkness easing depends on Foundry correctly smoothing a `darkness`
  change passed with the `animateDarkness` update option. If a live test
  shows it snapping instantly instead of easing, that's the first thing to
  revisit — everything else (the crossfade, the sync) doesn't depend on it.
- No macro/hotbar shortcut is built yet, but the public API below makes one
  easy to add.

## Integration for macros or other modules

```js
const api = game.modules.get('vtm-chronicle-ambiance').api
api.open()                    // opens the mood palette
api.getPresets()              // [{ id, name, icon, color, tracks, darkness, volume }, ...]
api.triggerMood(presetId)     // crossfades to that mood
api.silence()                 // fades everything out
```
