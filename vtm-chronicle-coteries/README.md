# VtM Chronicle Suite — Coteries

A chronicle-facing coterie dossier for the *Miami by Night* WoD5e game —
not a mechanical party sheet. It reads a coterie's members' live
Vampire Actor data (portrait, Clan, Generation, Blood Potency,
Disciplines, Health, Willpower) directly from their character sheets, so
nothing about a character ever needs to be entered twice.

Requires **VtM Chronicle Suite — Core** and the **wod5e** game system.

## What V1 does

- A standalone window (the people-group button, top-left of the screen)
  listing every coterie you have at least **Known** visibility on. The
  GM sees and manages every coterie in the world.
- **Three-state visibility per player, per coterie** — built directly on
  Foundry's own Actor ownership levels, so a "Hidden" coterie behaves
  like any other document a player has no ownership on:
  - **Hidden** — doesn't appear at all.
  - **Known** — appears in the list with a sparse, external view.
  - **Member** — the full dashboard for their own coterie.
- GM controls to create, rename, delete, and set every player's
  visibility level on each coterie, plus drag-and-drop membership (drag
  an Actor from the sidebar onto the window).
- A coterie is a real `wod5e` **Group Actor** (`system.groupType:
  "coterie"`) under the hood — membership is a list of Actor UUIDs, not
  copied character data, so it stays live.

## What's coming next (already planned, not yet built)

Member Dashboard (rich member cards, Role tags, click-portrait-to-open-
sheet), the anatomical Health Doll and Willpower Eye, and the data-driven
Crippling Injury engine (which applies real, always-on penalties to a
member's own rolls via the system's native bonus mechanism — not a
second, module-only health system).

## Integration for future modules

```js
game.coteries.getCoterie(id)
game.coteries.getActorCoterie(actor)
game.coteries.addMember(coterieId, actorUuid)
game.coteries.removeMember(coterieId, actorUuid)
game.coteries.openCoterie(id)
game.coteries.setVisibility(coterieId, userId, 'hidden' | 'known' | 'member')
```

Hooks: `vtm-chronicle-coteries.memberAdded`, `.memberRemoved`, `.deleted`.
