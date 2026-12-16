# Mind's Theater — Battle Mode

A restrained, noir combat companion for [Mind's Theater](../minds-theater), for **World of Darkness 5e** (`wod5e`): Vampire, Werewolf and Hunter.

Tested against **Foundry VTT 14 (Build 360)** and **wod5e 5.3.16**. Field paths and internal roll entry points were verified by reading that exact installed source — a different wod5e release may change them; the native-roll call (`rollItem`) falls back to opening the Item's own sheet if its internal path ever moves.

## New in 0.24: Fire damage (house rule)

- The damage picker has a fourth choice, **Fire**. Roll to hit as usual. If the attack hits, the margin doesn't count: the weapon deals its rating as flat Aggravated damage. A +4 shotgun loaded with dragon's breath deals 4 Aggravated, whether it wins by 1 or by 7. Works for counters too, and it is applied, reported to the Wire and checked for Frenzy as Aggravated.

## Fixed in 0.23.1: Blood Surge no longer zeroes a strike or defense

- When a vampire rolled with Blood Surge (or a Power that costs a Rouse), wod5e posts the Rouse check as its own roll, titled "Rousing Blood - Punch", and it lands in chat just before the real roll. Battle Mode took that Rouse check (no normal dice, one Hunger die) as the strike or the defense, so the contest card showed "Punch 0" or "Dodge 0" and the real roll was ignored. Rouse checks are now skipped and the real roll counts. Same fix for Discipline auras.

## New in 0.23: Willpower before it lands, grapples, weapon dice

- **Standoff.** Once both the attack and the defense are rolled, the contest no longer lands at once. A small card (top right) shows both numbers to the attacker's player, the defender's player and the Storytellers. Each side can **Reroll** (1 Willpower, up to three dice, once per roll, same as wod5e's own chat-menu reroll, which also counts) or **Stand**. It lands when both stand, when the timer runs out, or when a Storyteller presses **Settle now** (also on the turn strip line). A reroll gives the other side at least 15 more seconds to answer. A side with nothing to reroll or no Willpower left stands by itself, so fights where nobody can reroll go exactly as before. World setting *Battle Mode: Willpower window before a contest lands*: Off, 20, 45 (default) or 90 seconds, or until both stand.
- **A Grapple does no damage.** Whatever the margin, a winning Grapple (or a Counter: Grapple) only grapples the target. The card says "Grappled. A hold does no damage", nothing is applied, and the pool editor and defense panel no longer offer damage for it.
- **Weapons stop rolling a lone Hunger die.** wod5e weapons start with an empty dice pool, and wod5e turns a 0-dice roll into one Hunger die whenever the character has Hunger (every vampire-line character starts at Hunger 1, ghouls too). A weapon with no pool now rolls its V5 pool from the dock and the defense panel: guns Dexterity + Firearms, supernatural weapons Strength + Brawl, everything else Strength + Melee. The pool editor says so and has **Save to weapon**, which writes that pool onto the weapon so the sheet rolls it too.
- **Ghouls never roll Hunger dice, from anywhere.** wod5e only spares the full Ghoul actor type, so ghoul Quick SPCs rolled Hunger dice from their own sheet. Battle Mode now wraps wod5e's one roll call: a vampire-line character who isn't Kindred rolls normal dice only, and never 0 dice. Kindred, mortals, hunters and werewolves are untouched, and so are Rouse checks. World setting *Ghouls never roll Hunger dice* (on by default).

## New in 0.22: plays nicely with Combat FX

- Battle Mode now tells other modules which rolls it is already animating on the stage (`game.modules.get("minds-theater-wod5e").api.handlesRoll(message)`). Combat FX 0.3.0 uses it, so a strike, defense or Discipline rolled from the dock no longer also fires a Combat FX effect on the canvas. Rolls made straight from a character sheet still get Combat FX as before.

## New in 0.21: smoother fights

- **Waiting on…** While someone is choosing a defense, a line under the turn strip says who everyone is waiting on ("Waiting on Sushi to defend Velvet from Soldier 3"). The GM's **Resolve** button settles it at once: the attack lands as undefended and the defender's prompt closes.
- **Damage applies itself.** A contest's damage goes straight onto the hurt character's Health track (the lead GM's screen writes it; the card says "Applied by Battle Mode"). Turn it off with the world setting *Battle Mode: apply damage automatically* to go back to the Apply button.
- **Wounds on the nameplate.** A full Health track shows **Impaired** (−2 dice on physical pools); every box Aggravated shows **Torpor** on a Kindred and **Down** on anyone else.
- **Several attackers.** V5's rule: each attacker after the first on the same target in a round costs the defender a die. The defense prompt says so and the roll takes it off.
- **Mob attacks.** When the GM rolls a strike for a fighter with a target, the pool editor lists their side-mates on the stage ("Mob: also attack with", or **All**). Each picked one rolls the same move on its own pool, no dialog, a beat apart; the defender answers them one by one, a die down each time.
- **Practice fight.** The flask button on the GM's turn strip: the GM answers every defense on their own screen (players' characters too), rolls go out as GM rolls, contest cards are whispered to GMs, nothing is sent to players' screens, no damage is applied and nothing goes on the Chronicle Wire. Click it again to stop (the roll mode goes back).

## Fixed in 0.20: defense prompts, Quick SPCs, Hunger

- **Defenders get their prompt again.** Battle Mode's manifest never switched on its network channel, so Foundry silently dropped every message it sent: the Incoming / Dodge / Counter panel never reached the defender (a player's PC hit by an SPC, or an SPC hit by a player), a player's Target never reached the GM, and strikes only animated on the roller's screen. Messages now travel on Mind's Theater's channel, which is already on, so players only need to reload (F5). The manifest now asks for its own channel too.
- **Defenses can't get lost.** When nobody plays the target, every connected GM gets the prompt and the first to answer takes it (with two Storytellers it used to go only to whichever GM Foundry listed first). Two attacks on one defender queue up instead of the second wiping the first, and if the defense roll never happens (its dialog closed), the attack lands as undefended after 3 minutes instead of hanging.
- **Quick SPCs roll their own pools.** A Quick SPC has no Attributes or Skills, so Strength + Brawl, Dodge and every weapon rolled nothing. Battle Mode now rolls what the SPC sheet would: its exceptional pool for the skill (Brawl 6), else its Physical, Social or Mental pool. The pool editor says which. The dock's Roll button opens the SPC's sheet, where each pool rolls with one click.
- **Only Kindred show Hunger.** wod5e files ghouls under the vampire game line, so ghouls and ghoul Quick SPCs showed Hunger dots and Hunger looks, rolled Hunger dice, could get Messy Criticals, halved Superficial damage and were offered Rouse/Frenzy. Now only real vampires (Vampire actors and vampire Quick SPCs) do. Ghouls keep their Disciplines.

## New in 0.19: fights go on the record

With **VtM Chronicle Suite — Core** active, every fight now posts to the Chronicle Wire, so the Night Desk's City tab, the Co-Storyteller and the Dawn recap hear about it. Posted once, by the lead GM's client:

- **A fight breaks out** when the round goes from 0 to 1, naming who is on the stage.
- **A hits B** for every contest that draws blood (a Messy Critical or Aggravated hit is a warning).
- **B is down / falls into Torpor** when someone on the stage fills their Health track mid-fight (Torpor: a Kindred with every box Aggravated).
- **The fight is over** when the GM ends it, with rounds, hits, Messy Criticals and who went down.

With **The Beast** active, a contest card that hurts a Kindred gets a GM-only **Test for Frenzy** button: Terror for Aggravated damage, Fury for any hit at Hunger 4 or more. It sends the Beast's own Frenzy prompt to that character's player. Nothing rolls on its own. Messy Criticals and Bestial Failures were already caught by the Beast from any wod5e roll, fights included.

## What this is (0.11)

- **Turn strip.** One bar across the top: the round number, the fighters (Coterie and Opposition) as small round portraits in turn order, **Next**/**Begin** and an end-fight button for the GM, and the ON/OFF switch. The GM drags a portrait onto another to reorder. **Begin** first lines the stage up: each side stands in its own neat grid (up to 3 per row, rows stepping back): the Coterie centered a quarter of the way across, the Opposition three quarters across, Bystanders in a narrower grid at the back of the middle (only positions change; drag anyone anywhere after). Next passes the turn; wrapping past the last fighter starts a new round. Bystanders never get a turn.
- **Sides in one click.** Click any portrait (on stage or in the strip) to open its dock. The GM gets a Coterie / Opposition / Bystander switch at the top of the dock, plus an hourglass to hand someone the turn out of order. Sides show as the ring color in the strip and the line under each nameplate: pale gold for the Coterie, blood red for the Opposition.
- **Noir spotlight.** While someone has the turn, every other portrait fades toward black-and-white and a soft vignette closes in. The current target stays half-lit with a red ring.
- **The dock** reads each Actor's real resources (Health/Willpower boxes, Hunger, Rage and form, Desperation/Despair/Cell Danger) and is privacy-aware: only the owner and the GM see numbers. **Attack** and **Disciplines/Gifts/Edges** open an editable dice-pool flyout, then roll through wod5e's own `_rollItem` and native roll dialog. Custom named attacks, **Actions** (Rouse, Frenzy, Werewolf forms), **Reroll Willpower** and **Open sheet** are all there as before. **Target** works from the dock: click it, then click a portrait or a chip in the strip.
- **Brawl strikes (0.11).** In the dock's Attack menu, Unarmed is four moves: **Punch**, **Claw**, **Grapple** and **Bite** (Bite for Vampires and Werewolves). Each rolls Strength + Brawl through wod5e as usual (the roll is titled with the move). Once the roll resolves, every screen sees the attacker's portrait lunge to its target: on a hit, a thud/tear/bite sound, one impact frame, a small screen shake and the target jolting back; on a miss, a whoosh and the target slipping aside. Claw leaves three red rakes, Bite holds on while the target pales and drips. A result word appears under the target: Hit, Torn, Grappled, Bitten, Miss, Critical, and red **Messy Critical** / **Bestial Failure** read straight off the Hunger dice (with a growl for Bestial). A landed **Grapple** really moves the attacker onto the target and keeps it there (nameplates read Grappling/Grappled) until **Release** in the dock sends it back. Saved custom attacks play as a punch. Needs a target set in the dock. Volume: Module Settings → "Battle Mode: strike volume"; Reduce motion skips the movement and keeps the sound and words. Sounds: `sounds/CREDITS.md`.
- **Discipline auras.** A successful Discipline/Gift/Edge roll from the dock leaves a ring on the portrait in that Discipline's color, until the owner or GM clicks it off in the dock.
- **Link or create.** Dropping an unlinked portrait on the stage offers to link it to an Actor or create one (Vampire is the default type).

0.10 removed the attack-animation system (presets, Effect Library, JB2A clips and their settings) and the three side columns. Old saved effect assignments on weapons are simply ignored.

- **Hunger looks (0.18.0).** A vampire's portrait shows their Hunger in every scene, not only in fights: a faint red edge at Hunger 2, a slow breath at 3, a heartbeat at 4, a racing heartbeat with the picture running red at 5, and the Beast in a frenzy. Module Settings → "Hunger looks on portraits": Always, Only in fights, or Off.

## What this is **not** (yet)

- Saved pool edits: every pool edit is for that roll only.
- Damage is not applied automatically: wod5e's roll doesn't know the target, so the Storyteller marks damage on the sheet.
- Weapons and guns don't play a strike yet (planned next), nor do blood on portraits, Hunger/Frenzy looks or a fight ticker.

## Requirements

- Mind's Theater (this world's installed version or newer) and the `wod5e` system, both already active — Battle Mode stays dormant otherwise and says so in the console.

## Kept out of the Chronicle (0.24.1, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
