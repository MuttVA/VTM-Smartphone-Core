# VtM Chronicle Suite — Night Desk

The Storyteller's dashboard for running a night. GM only. Open it with the moon button (top left, under the Coteries button; drag it anywhere), **Shift+N**, or `game.modules.get('vtm-chronicle-nightdesk').api.open()`.

## The window

**Top bar.** The chronicle's name and night number, the in-character time, date and weather (from the Calendar and Weather apps, with jump-to-dusk/midnight/dawn), and each Coterie's Heat (from Coteries). Buttons for the night's flow:

- **Dusk** starts the next night: bumps the night counter, offers to clear last night's log, and posts a "Night N begins" card.
- **Frenzy test** calls a Frenzy test on anyone you pick (see The Beast).
- **Remorse** asks everyone with Stains to roll Remorse now.
- **Dawn** closes the night: the GM gets a summary card (Messy Criticals, Bestial Failures, Frenzies, Stains, Compulsions…), and everyone with Stains is asked to roll Remorse.

**Roster.** One card per player character (and anyone you pin), live:

- Hunger pips you can click to set, Blood Potency, the Humanity track with Stains filling from the right, Health and Willpower boxes (Superficial and Aggravated), and badges for Frenzy, an active Compulsion and Impaired. The owner's name shows with a dot that lights up when they're online.
- One-click Beast actions: Rouse, Slake, Frenzy test, Compulsion, Mark Stains, Remove a Stain, Remorse. Click the portrait for the sheet, click the Frenzy or Compulsion badge to end it.
- Drop any Actor on the roster to keep them on the desk tonight (an SPC the coterie is dealing with, a rival). Dropping one from a compendium imports a copy into the world first.

**Side panel.**

- **Clocks**: progress clocks of 4–12 segments for whatever is ticking (a rival's plan, a Masquerade breach, the Prince's patience). Click a segment to fill up to it.
- **Notes**: GM-only notes for the chronicle, saved when you click away.
- **Library**: fast search across the **Chronicle Library** compendiums (or every compendium in the world). Every word has to match the name or the folder path, so "celerity 3" or "toreador merit" work. Click to open; drag a result onto a sheet to add it.
- **Tonight**: the night log of Beast events (Messy Criticals, Bestial Failures, Frenzies, Stains, Remorse, Compulsions, Hunger changes).

## Works with

- **The Beast** (`vtm-chronicle-beast`) supplies every Beast action and the night log. Without it the roster still shows the tracks and you can set Hunger, but the action buttons and log are hidden.
- **Chronicle Library** (`vtm-chronicle-library`, your private compendium module) for the Library tab.
- **Calendar**, **Weather** and **Coteries** for the top bar. Each one is optional.

Untested in a live Foundry world so far.
