# VtM Chronicle Suite — Coteries

A chronicle-facing group dossier for a WoD5e chronicle (currently *Las Vegas by Night*) —
not a mechanical party sheet. Manages four kinds of group under one
"Coteries" window: **Coteries** (Kindred), **Cells** (Hunter), **Packs**
(Werewolf), and **Mortal Organizations**. It reads each member's live
Actor data (portrait, identity, mechanical stats, Health, Willpower)
directly from their character sheet, so nothing about a character ever
needs to be entered twice.

Requires **VtM Chronicle Suite — Core** and the **wod5e** game system.

## What it does

- A standalone window (the people-group button, top-left of the screen)
  listing every group you have at least **Known** visibility on,
  regardless of type. The GM sees and manages every group in the world,
  and picks a type (Coterie/Cell/Pack/Organization) when creating one.
- **Three-state visibility per player, per coterie** — built directly on
  Foundry's own Actor ownership levels, so a "Hidden" coterie behaves
  like any other document a player has no ownership on:
  - **Hidden** — doesn't appear at all.
  - **Known** — appears in the list with a sparse, external view.
  - **Member** — the full dashboard for their own coterie.
- GM controls to create, rename, delete, and set every player's
  visibility level on each coterie, plus drag-and-drop membership (drag
  an Actor from the sidebar onto the window).
- Each group is a real `wod5e` **Group Actor** (`system.groupType` set to
  `coterie`, `cell`, `pack`, or `organization`) under the hood —
  membership is a list of Actor UUIDs, not copied character data, so it
  stays live. An Actor can belong to more than one group at once, and a
  group's members aren't restricted to one Actor type (a Coterie can
  still hold a ghoul; a Cell's members are the system's own separate
  `hunter` Actor type).
- Large member cards read straight off each member's own Actor, tailored
  to their Actor type: vampires get portrait, Clan, Generation, Blood
  Potency, and Disciplines; hunters get Desperation, Danger, and their
  selected Edge; everyone else gets a simpler card. Health and Willpower
  (below) show for every type. Click a portrait to open that character
  sheet directly; click anywhere else on a card to expand/collapse the
  full dossier. A free-text Role per member, settable by the GM or the
  member.
- The GM can add, remove, and adjust a vampire member's Disciplines
  directly from the card — writes straight to the same Actor field the
  character sheet uses.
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

- **Domain & Politics**: a GM-authored panel (Sect, Territory, Rack,
  Haven, Masquerade Heat, Threats, Resources) that relabels itself per
  group type — a Cell sees Network/Hunting Ground/Safehouse/Scrutiny, a
  Pack sees Tribe & Auspices/Den/Notice, an Organization sees
  Affiliation/Turf/Headquarters/Scrutiny — over the same underlying
  fields, so nothing here needs to be restructured per type. Outsiders
  with only Known visibility see a small slice of it (Sect, Territory
  name, and a rumor blurb the GM writes for them).

- **Coteries can live in folders.** wod5e draws a group actor as a
  folder (members tucked inside) only at the root of the Actors sidebar,
  and always moves it to the top. This module draws a group that sits
  inside a Foundry folder the same way, in place, so coteries, cells,
  packs and organizations can be dragged into and between folders and
  still look like folders (0.4.3). It also makes a newly created group
  show as a folder without a reload.
- **One character, several groups.** A character who belongs to more
  than one coterie or organization shows under each of them in the
  Actors sidebar. The real row sits under one group and the others get a
  linked copy (italic, with a link icon) that opens the same sheet and
  drags like the real actor. Move the character between folders from
  the real row (0.4.4).
- **The Haven lives in Holdings.** When the phone's Holdings app is on and
  the coterie holds a place someone lives in, that place is the coterie's
  Haven: its picture, Haven dots, area and who sleeps there show at the top
  of the Haven section, and the Haven description and merits and flaws are
  read from and saved to Holdings, so the phone and this window always
  agree. Whatever the coterie had written before moves over the first time
  (GM, once). Without Holdings it works as before (0.4.6, not yet tried in
  Foundry).
- **Tidy group folders.** In the Actors sidebar every coterie,
  organization, cell and pack header looks like an ordinary folder: full
  width, left-aligned, the same height and colour whatever the group type
  or open/closed state, with nested groups indented under a guide line
  (0.4.7).

## Scope notes

Status, Boons, and Blood Bonds are deliberately not built — they're
future integration points for other modules, not part of this one.
Per-field (as opposed to per-group) visibility is also deferred to a
future version.

## Integration for future modules

```js
game.coteries.getCoterie(id)
game.coteries.getActorCoterie(actor)
game.coteries.getActorCoteries(actor)
game.coteries.getAllCoteries()
game.coteries.createCoterie(name, groupType) // groupType optional, defaults to "coterie"
game.coteries.getDomain(id)
game.coteries.updateDomain(id, partial)
game.coteries.addMember(coterieId, actorUuid)
game.coteries.removeMember(coterieId, actorUuid)
game.coteries.openCoterie(id)
game.coteries.setVisibility(coterieId, userId, 'hidden' | 'known' | 'member')
```

`groupType` is one of `"coterie"` (default), `"cell"`, `"pack"`, or
`"organization"`. The single-argument call other modules already use —
`createCoterie(name)` — is unaffected.

Hooks: `vtm-chronicle-coteries.memberAdded`, `.memberRemoved`, `.deleted`.

## Kept out of the Chronicle (0.4.8, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
