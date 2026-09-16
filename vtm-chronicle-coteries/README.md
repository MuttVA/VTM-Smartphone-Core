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
  copied character data, so it stays live. An Actor can belong to more
  than one coterie at once.
- Large member cards reading portrait, Clan, Generation, Blood Potency,
  Disciplines, Health, and Willpower live off each member's own Actor.
  Click a portrait to open that character sheet directly; click
  anywhere else on a card to expand/collapse the full dossier. A
  free-text Coterie Role per member, settable by the GM or the member.
- The GM can add, remove, and adjust member Disciplines directly from
  the card — writes straight to the same Actor field the character
  sheet uses.
- **Health Doll** and **Willpower Eye**: a small anatomical figure and a
  stylized eye that visually grade from healthy/calm through increasing
  distress, driven entirely by the member's real `system.health` /
  `system.willpower` — including VtM5e's actual Impaired (full
  Superficial) vs. Torpor (full Aggravated) distinction for Health,
  which most simple implementations collapse into one state. A standard
  superficial "/" / aggravated "X" box track and an exact-numbers hover
  tooltip sit alongside both, so the visual style never replaces the
  real numbers.
- **Injury Engine**: the GM can apply a Crippling Injury to a body
  region (Head, Torso, Left/Right Arm, Left/Right Leg) with a
  configurable name, dice penalty, and target (Physical/Social/Mental or
  a custom selector), either always-on or as an optional toggle the
  player can enable per-roll. Every injury is a real embedded Item on
  the member's own Actor using wod5e's own situational-modifier
  mechanism — the penalty applies on that character's own sheet too,
  not only inside Coteries. "Mark Healed" archives an injury (with an
  optional narrative Scar) rather than deleting it, so injury history
  stays visible later. wod5e has no native "GM must adjudicate this
  roll" hook, so that option isn't offered — it would just do nothing.

## Scope notes for V1

Domains, Havens, Status, Boons, Blood Bonds, and Masquerade Heat are
deliberately not built — they're future integration points for other
modules, not part of this one. Per-field (as opposed to per-coterie)
visibility is also deferred to a future version.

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
