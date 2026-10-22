# VtM Chronicle Suite — Combat FX

Auto-plays a [Sequencer](https://github.com/fantasycalendar/FoundryVTT-Sequencer)
effect (typically from [JB2A](https://www.jb2a.com)) from attacker to
target whenever a weapon, Discipline, Gift or Edge roll succeeds — a
sword swing, a muzzle flash and bullet, a burst of supernatural energy,
whatever a GM-editable rule table says for that roll.

Requires **VtM Chronicle Suite — Core**, the **wod5e** game system, and
**Sequencer** (active in this world). An effects pack — JB2A or otherwise
— isn't a hard requirement of this module itself, but without one there's
nothing for a rule's effect paths to actually point at.

## How it decides what to play

This is the part worth understanding before configuring anything: **wod5e
has no attack-specific data at all.** There's no "attack roll" type
distinct from any other roll, no hook that fires on a weapon use, no
flag recording which item was used, and no record of who was targeted —
confirmed by reading the system's own source, not assumed. Every roll
(a weapon, a Discipline power, a Gift, a skill check, anything) goes
through the exact same generic pipeline.

So this module reconstructs what it needs from what little the chat
message *does* carry:

- **What was rolled** — the roll's title, which wod5e sets to literally
  the item's name. This module name-matches that title against the
  rolling actor's own items to find the actual Item document (and
  handles the one wrinkle: a Rouse-check sub-roll prefixes the title with
  a localized label, e.g. "Rouse the Blood - Claws" — the part after the
  last " - " is tried as a fallback).
- **Who the target is** — wod5e doesn't record one, so this reads
  Foundry's own targeting (`game.user.targets`) at the moment the roll
  resolves. That only works on the client that actually made the roll
  (a player's targets aren't visible to the GM's client), which is why
  every connected client runs this check on every chat message, each
  only acting on messages it authored itself.
- **Hit or miss** — wod5e computes this for display but never stores the
  boolean anywhere, so it's recomputed the same way: `total > 0 AND
  (total >= difficulty OR difficulty is 0)`.

None of this is 100% foolproof — if two items on the same actor happen to
share a name, or a sub-roll's title gets decorated in some way this
hasn't seen, the item lookup can fail silently (logged to console as a
debug line, not an error) and no effect plays for that roll. In practice
this should be the rare exception, not the common case.

## Rules

Open **Combat FX Rules** from Game Settings → Configure Settings (or
`game.modules.get('vtm-chronicle-combat-fx').api.openRulesConfig()`).
Each rule has:

- **Match Type / Match Value** — match by a weapon's type (melee /
  ranged / supernatural), an item's type (weapon / power / gift /
  edgepool), or one exact item name. Checked top to bottom; the first
  rule that matches wins, so put more specific rules (an exact weapon
  name) above more general ones (a weapon type).
- **Effects** — one Sequencer database path per line (e.g.
  `jb2a.sword.melee.01.white`); if a rule lists more than one, a random
  one plays each time for variety.
- **Miss Effects** (optional) — played instead, using Sequencer's own
  built-in miss offset, when the roll failed. Leave blank for "nothing
  plays on a miss," which is also the default.
- **Scale** — a size multiplier for the effect.

Every effect path is checked live against **your actual installed
Sequencer database** (`Sequencer.Database.entryExists`) and shown with a
✓ or ✗ right under the field — a renamed or missing effect shows up as a
visible warning instead of just silently never playing. **Open Sequencer
Database** (top of the editor) opens Sequencer's own built-in browser for
finding and copying exact paths from whatever you actually have
installed.

### About the seeded default rules

The module seeds six starting rules (ranged/melee/supernatural weapons,
Disciplines, Gifts, Hunter Edges) with a best-effort guess at common
JB2A paths for each — **these are starting points, not guaranteed-correct
paths.** JB2A's exact effect library is enormous and has shifted names
across versions; check the ✓/✗ indicators after installing and swap
anything that shows red for something you find in the Database Viewer.

## Scope notes

- One target only — if multiple tokens are targeted, only the first is
  used. A rule with no target (nothing targeted when the roll was made)
  still plays, anchored at just the attacker's own token.
- GM-only to configure; every client (GM and players alike) needs the
  module active to each independently detect and play their own rolls'
  effects, per the targeting explanation above.
- Not built here: multi-target effects, a UI for live keystroke-by-
  keystroke validation (it validates on blur, not every keypress),
  per-player enable/disable, and anything about initiative/turn order —
  this only reacts to the roll itself.
