# VtM Chronicle Suite — The Beast

Hunger, Frenzy, Stains and Compulsions, played out at the table instead of tracked by hand. It sits on top of the fields wod5e already keeps on the sheet (Hunger, Humanity and Stains, Willpower, the Frenzy switch), so nothing here fights the system: it reads what happens and adds the consequences.

`wod5e-impairment` still handles Impaired penalties. This module covers the parts around it.

## Fixed in 0.2.2

- Rouse checks are recognised again. wod5e titles them "Rousing Blood", which the old check missed, so a failed Rouse with a 1 on the die was carded as a Bestial Failure, and the "Rouse failed at Hunger 5" card never showed.

## What it does on its own

- **Messy Criticals and Bestial Failures.** Every vampire roll with Hunger dice is read on the GM's side. A crit with a Hunger 10 posts a *Messy Critical* card, and a failure with a Hunger 1 posts a *Bestial Failure* card. Each has a **Roll Compulsion** button for the GM (or set it to roll on its own).
- **Hunger 5.** When a character reaches Hunger 5 the GM gets a card with a **Call Hunger Frenzy test** button. A Rouse that fails while already at 5 gets the same (or sends the test straight to the player, if you turn that on).
- **The player's own screen.** As their character's Hunger climbs, the edges of the screen darken and redden; at 5 they beat like a pulse, and they flash once whenever Hunger changes. Each level is drawn one step lighter than its number, so Hunger 1 is barely there. Each player also hears the Beast (its own setting, *Hunger sounds*): a stomach rumble at Hunger 1-2, a guttural growl at 3, an animal snarl at 4 and a monstrous roar at 5, then a heartbeat that loops on their client at Hunger 5 or in Frenzy (faster) until it drops, and a bite and drink when Hunger goes down, since that always means feeding. The GM hears none of it. Clips are trimmed public-domain or freely licensed recordings, credited in `sounds/CREDITS.md`, at the suite UI sound volume. An active Compulsion or Frenzy shows as a banner at the top of the screen; the player clears the Compulsion from it when it's resolved. Each player can switch the vignette off in their own settings. It follows a controlled token they own first, then their assigned character.

## What the GM (or the Night Desk) can call

| Call | What happens |
|---|---|
| **Frenzy test** | Pick characters, the trigger (Fury, Terror, Hunger) and the Difficulty. Each player gets a prompt on their own screen: **Resist** rolls Willpower + a third of Humanity, or **Let it out**. A loss turns on Frenzy on the sheet, with an **End Frenzy** button on the card. Offline characters' prompts come to the GM. |
| **Stains** | Pick how many and which Chronicle Tenet (or a Conviction). Stains that don't fit in the empty Humanity boxes become Degeneration: a card, and one Aggravated Willpower per overflowing Stain (switchable). |
| **Remorse** | At the end of the night, everyone with Stains is asked to roll: one die per empty, unstained Humanity box, any success keeps Humanity. Either way the Stains clear. |
| **Compulsion** | d10 on the Compulsion table: Hunger, Dominance, Harm, Paranoia, or the Clan Compulsion (named from the character's Clan). Stored on the character until resolved. |
| **Rouse / Slake** | Rouse goes through wod5e's own Rouse flow (same card, same Blood Potency rerolls); Slake lowers Hunger and posts a card. |

Every card is logged to a **night log** (the Night Desk shows it). Cards go to the GM and the character's owners by default, or to everyone.

## Settings

Who sees Beast cards · roll Compulsions automatically · Hunger Frenzy test automatically · Degeneration deals Willpower damage · log every Hunger change · Chronicle Tenets (one per line) · Hunger vignette (per player).

## For macros

```js
const beast = game.modules.get('vtm-chronicle-beast').api
beast.openFrenzyCaller()                 // the GM's call window
beast.callFrenzy(actor, { trigger: 'terror', difficulty: 4, reason: 'The car is on fire.' })
beast.openStainDialog(actor)
beast.applyStains(actor, 2, { tenet: 'Keep the Masquerade.' })
beast.callRemorse()                      // everyone with Stains
beast.rollCompulsion(actor)
beast.rouse(actor); beast.slake(actor, 2)
```

## Notes

- All the words on the cards are this suite's own. The rules followed are the VtM 5e core mechanics (Frenzy pool, Remorse pool, the Compulsion table's ranges).
- Dice are read from wod5e's stored roll (regular dice in `terms[0]`, Hunger dice in `terms[2]`), the same layout Battle Mode's reroll already relies on. If a wod5e update changes that, the roll watcher simply stops posting cards; nothing breaks.
- Untested in a live Foundry world so far.

## Kept out of the Chronicle (0.2.3, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
