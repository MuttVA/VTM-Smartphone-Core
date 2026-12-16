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
- Each ticked Actor's JSON is written directly into a **`vtm-chronicle-exports`**
  folder inside this world's Data directory, via Foundry's own FilePicker
  upload API — not a browser download. Same data Foundry's own right-click
  "Export Data" would give you (the actor's full source data, via the
  stable `Document#toObject`, with world-specific folder/sort/ownership
  stripped), same filename pattern (`fvtt-Actor-<name>-<id>.json`), just
  looped over your whole selection and dropped straight into a folder
  instead of one Actor at a time.
- **An earlier version of this module called Foundry's own
  `Actor#exportToJSON` directly, which triggers a browser-style file
  download per Actor. In Foundry's desktop app that opens a native Save-As
  window per file, and firing a whole batch of those in a row crashed
  Foundry.** This version never triggers a download or any OS dialog at
  all — it's a normal server-side file write, so nothing pops up and
  nothing piles up.
- Find the folder at `Data/vtm-chronicle-exports/` under wherever this
  world's Data directory lives (for a local install, that's your
  `FoundryVTT/Data/vtm-chronicle-exports/` folder on disk — fully
  Explorer-browsable). On a hosted server, it's in that server's Data
  directory instead; use Foundry's own file browser (or the server's file
  manager) to reach it there.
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

## Kept out of the Chronicle (0.2.1, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
