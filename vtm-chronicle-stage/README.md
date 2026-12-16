# VtM Chronicle Suite — Stage

A background video window for performances. Velvet's routine, Astraea's song: the video plays in a small movable
window on every screen at the same moment, **in front of the scene and behind the portraits**, so the scene stays
the focus and the performance is going on behind it. When the moment comes, **bloom** it up to the centre.

GM only. Open the panel from the **Stage** button under the Playlists tab, with **Alt+V**, or by typing `/stage`.

## Routines

A routine is one video plus its **cuts**: the parts with the choreography. Only the cuts play, back to back, and
every screen jumps to the next cut together.

- **Video**: a YouTube link (any form: `youtu.be/…`, `watch?v=…`, Shorts) or a video file in Foundry (the folder
  button opens Foundry's file picker; MP4 with H.264, or WebM, play everywhere). Some YouTube videos are blocked
  from playing outside YouTube by their owner; the window says so. Download those and use the file.
- **Cuts**: one per line, `start-end label`, for example

  ```
  1:12-2:40 Pole intro
  3:05-3:50 Floor work
  4:30- Finale
  ```

  An open end (`4:30-`) runs to the end of the video. Leave the box empty to play the whole video. `1:02:03`,
  `75`, `1m15s` all work.
- **Performer**: pick the character (their portrait shows on the routine card and their name on the window's tag),
  or type any name.
- **Loop the cuts**, **Lower the Jukebox while it plays** (needs Jukebox 0.13.3; how low is a world setting,
  *Jukebox level during a performance*, 20% by default) and the routine's **volume**.

### Finding the timestamps

In the editor, **Preview the whole video** plays it in the Stage window on **your screen only** (a gold
"Preview, only you" badge shows). Scrub with the slider or ±10s, and press **Mark in** where a part starts and
**Mark out** where it ends: each press writes into the cuts box. **Preview the cuts** plays the cuts as the table
will see them. Ending the preview, saving or cancelling closes it. While you preview, your own screen shows the
preview in place of anything that is on stage; the players keep watching the live show.

## On stage

Press ▶ on a routine (or **Save and put on stage**). Everyone's window loads it, waits a beat so every screen is
ready, then plays in step. Each screen checks itself four times a second and corrects if it drifts.

- **Where it sits**: with Mind's Theater up, inside the Theater's stage between the backdrop and the portraits
  (it moves with the Theater's camera, like a screen in the room). Without the Theater, just above the map and
  under Foundry's sidebar and menus. If the Theater opens or closes mid-routine, the window moves with it and
  picks up where the show is.
- **Move** it by dragging; **resize** from the bottom-right corner. The GM's move is shared with everyone.
  A player can drag their own copy somewhere else; the next GM move resets it.
- **Bloom**: double-click the window, press the expand button, **Alt+B** or `/stage bloom`. It glides to the
  centre at about three quarters of the screen and dims everything behind it. The portraits stay in front.
  Do it again to send it back. A player can bloom their own copy too.
- **GM controls** on the window (hover) and in the panel: play/pause, previous/next cut, from the top, bloom,
  name tag on/off, off stage. The panel lists the cuts; click one to jump there.
- **Everyone** gets mute (just them), hide (just them; a "Show the Stage" chip brings it back) and their own
  **Stage volume** under Configure Settings.
- Browsers sometimes refuse to start a video with sound until the page was clicked. Then the video starts muted
  with a **Click for sound** button.

## For macros

`game.modules.get('vtm-chronicle-stage').api`:
`open()`, `play(idOrName)`, `playVideo({ src, title, cuts, performerId })`, `toggle()`, `bloom(on?)`, `stop()`,
`show()`, `routines()`. Hook `vtm-chronicle-stage.duck` (depth 0-1) fires on each screen when the music should dip.

## Changelog

- **0.1.0** (2026-12-16): first version. Routines with cuts, synced background window (Theater-aware layer),
  bloom, GM-only preview with Mark in / Mark out, Jukebox dip. Not yet tried in a real Foundry game.
