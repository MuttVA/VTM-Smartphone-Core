# VtM Chronicle Suite — Export

A GM tool for batch-exporting Actors. Foundry already has a built-in
"Export Data" command (right-click an Actor in the sidebar), but it's
strictly one actor at a time. This module puts the same export behind a
checklist, so backing up or archiving a dozen SPCs — or your whole party —
is one click instead of a dozen.

Requires **VtM Chronicle Suite — Core** and the **wod5e** game system.

## What it does

- A small floating button (draggable, position remembered) opens a
  checklist of every Actor in the world, grouped by folder, GM-only — same
  pattern as the Forge and Ambiance toggles.
- Tick whichever Actors you want (or **Select All Shown** after filtering
  by name, folder or type), then **Export Selected**.
- Each ticked Actor is exported exactly the way Foundry's own right-click
  "Export Data" exports it — real `Actor#exportToJSON`, same file format,
  same filename pattern — just looped over your whole selection instead of
  one Actor. Downloads are staggered slightly so the browser doesn't treat
  a burst of files as something to block.
- Where the files land is up to your browser's download settings, not this
  module (Foundry runs in a browser even when hosted locally, so a module
  can't pick an arbitrary folder on its own) — **put it in a folder** by
  pointing your browser's download location at the folder you want before
  exporting, or by batch-moving them afterward. If your browser is set to
  "ask where to save each file," it'll ask once per Actor; turning that off
  (Chrome: Settings → Downloads) lets a whole batch land together with no
  prompts.
- The exported JSON is a real Foundry Actor file — reimport any of them
  with Foundry's own "Import Data" on an Actor, or with a World's Actors
  tab import, the same as a file you'd exported by hand.

## Notes

- This exports world Actors only (not tokens or compendium entries).
  Deleted/unlinked actors in the list simply won't appear since the
  checklist is read live from `game.actors`.
- The type badge next to each Actor's name comes from the active system's
  own declared Actor type labels (`CONFIG.Actor.typeLabels`), so it reads
  correctly for whatever actor types wod5e (or any other system) defines —
  nothing here is hardcoded to vampire/ghoul/mortal/hunter/werewolf/spc.
