# VtM Chronicle Suite — Soundboard

The Storyteller's sound effects: a board of pads for everything between the songs. Sirens going past on the Strip, a slot machine paying out, a whisper only one player hears, glass breaking, a body hitting the floor, a dread sting when the truth lands. Music stays in the Jukebox; this is the rest.

GM only. Open it from the **Soundboard** button under the Playlists tab, or with **Alt+S**.

## The board

- **Tabs** are categories. The starter kit has *Strip & Streets*, *Kindred*, *Violence* and *Stings*. Add, rename (double-click), reorder (drag) or delete them in **Arrange** mode.
- **Pads** come in two kinds:
  - **One-shot**: plays once. A pad with several files plays one at random each press (never the same take twice in a row), so three gunshots never sound like a loop.
  - **Loop**: press to start, press again to stop. Running loops show in the *Looping* strip along the bottom, and a dot on their tab. Loops are saved with the world, so a player who reloads or joins late hears whatever is looping right now.
- **Who hears it**, along the top: *Everyone* (the default), *Only me* (GM screens only, to preview), or click player names to play only to them. Pick several players if you like. GMs always hear what goes out, so you know what you sent.
- **Stop all** (or **Alt+0**) fades out every sound on every screen and ends every loop.
- **Alt+1 to Alt+9** fire the first nine pads of the tab the board last showed, even with the board closed. The number sits in each pad's corner. All the keys can be changed under *Configure Controls*.
- A pad glows and shows a small equalizer while it sounds.

## Adding sounds

- **Drop audio files** from your computer anywhere on the board: each becomes a new pad in the current tab. They are uploaded to `Data/assets/Sound Clips/Soundboard/`.
- **Drop a file onto a pad** (or onto the open editor) to add it as another take.
- **Drag a Playlist or a sound from the Playlists sidebar** onto the board to make pads from files you already have in Foundry.
- **Add a pad** opens Foundry's file browser.
- **Right-click a pad** (or click it in Arrange mode) to edit it: name, category, loop, volume (up to 150%), colour, icon, its files (with a preview button that plays only for you), duplicate or delete.
- **Duck the music**: while that pad plays, the Jukebox drops to about a third of its volume on each screen that hears it, then comes back. Needs Jukebox 0.12.2 or later.

## Auto cues

The **Auto cues** tab lets a pad fire by itself when something happens in the suite. It listens to the Chronicle Wire (vtm-chronicle-core), so it needs Core; the lead GM's screen does the playing, so each cue plays once for the table.

| Event | From |
|---|---|
| Messy Critical, Bestial Failure, Frenzy, Compulsion, Degeneration | The Beast |
| Fight begins, someone goes down, fight ends | Battle Mode (Mind's Theater) |
| SOS from a phone, Masquerade breach, exposure post, Heat changes, coterie Heat | Phone, Nightfeed, Coteries |
| Night begins (dusk), night ends (dawn) | Night Desk |

For each one, pick a pad (or *Stop every sound*, handy on *Fight ends*) and who hears it: *Everyone*, *That character's player* (for events about a character) or *Only the GM*. A loop pad picked for a cue only starts; it doesn't stop if it's already running. The same cue waits 3 seconds before it can fire again. The play button next to each row tries it.

The starter cues: a dramatic hit on a Messy Critical, a horror sting on a Bestial Failure, the riser on Frenzy (to that character's player only), a phone buzz on an SOS, a body fall when someone goes down, crows at dusk and the bell at dawn. Battle Mode already plays its own sound on a Bestial Failure during a strike, so you may want to clear that cue if fights feel crowded.

## Volume

Each person has their own **Soundboard volume** in *Configure Settings* (0 turns the board off for them). The GM also has a slider on the board. Each pad has its own level on top.

## For macros

```js
const sb = game.modules.get('vtm-chronicle-soundboard').api
sb.open()
sb.play('Sirens')                         // by name or id, to everyone
sb.play('Whispers', { users: [someUserId] })
sb.play('Dread drone', { start: true })   // a loop: only start it
sb.stop(padId); sb.stopAll()
sb.pads()
```

## Starter kit

Every starter clip is a CC0 recording from Freesound, trimmed, faded and re-encoded to Ogg Vorbis. Sources are listed in `sounds/CREDITS.md`. **Arrange → Auto cues → Put back any missing starter pads** restores starter pads you deleted.

## Notes

- Not yet tried in a live Foundry game. It was checked in a mocked browser harness only.
- Sounds play through each screen's own Web Audio, like the Beast's Hunger sounds, not through Foundry's Playlists, so they never touch your playlists.
- A browser keeps audio locked until the person clicks once on the page, so a player who has just loaded and not clicked yet won't hear pads until they do.

## Changelog

- **0.1.0**: first version. Pads, categories, loops, random takes, who-hears targeting, drop-to-add, Alt hotkeys, Stop all, Jukebox ducking, auto cues from the Chronicle Wire, CC0 starter kit.
