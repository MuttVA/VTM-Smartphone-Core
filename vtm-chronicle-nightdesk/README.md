# VtM Chronicle Suite — Night Desk

The Storyteller's dashboard for running a night. GM only. Open it with the moon button (top left, under the Coteries button; drag it anywhere), **Shift+N**, or `game.modules.get('vtm-chronicle-nightdesk').api.open()`.

## The window

**Top bar.** The chronicle's name and night number, the in-character time and date with **+10m, +30m, +1h** and jump-to-dusk/midnight/dawn (Calendar), the weather with a condition picker and warmer/colder buttons (Weather), each Coterie's Heat (Coteries), and a **Mood** strip with one button per Ambiance preset plus Silence (Ambiance). The column button hides or shows the side panel. Buttons for the night's flow:

- **Dusk** starts the next night: bumps the night counter, offers to clear last night's log, and posts a "Night N begins" card.
- **Frenzy test** calls a Frenzy test on anyone you pick (see The Beast).
- **Remorse** asks everyone with Stains to roll Remorse now.
- **Dawn** closes the night: the GM gets a summary card (Messy Criticals, Bestial Failures, Frenzies, Stains, Compulsions…), and everyone with Stains is asked to roll Remorse.

**Roster.** One card per player character (and anyone you pin), live.

- **Toolbar**: filter chips with counts (All, PCs, Pinned, Kindred, and **Trouble**: Hunger 4+, Frenzy, a Compulsion, Impaired or Stains), a sort (Kindred first, Name, Hunger, Most hurt), tick-all, and **Compact** cards (name, Hunger and tracks; actions on hover).
- **Damage on the card**: the S and A buttons beside Health and Willpower mark one Superficial or Aggravated, the minus heals one Superficial (Shift: Aggravated). Clicking the track itself does the same (Shift-click for Aggravated, right-click to heal). Damage follows V5: on a full track a new point turns a Superficial box Aggravated.
- **Roll** (the d10 button) opens wod5e's own dice pool dialog for that character. **Show** (the eye) shares the portrait with every player.
- **Group actions**: tick cards with the box by the portrait. A bar appears to Rouse each ticked Kindred, call a Frenzy test for them, ask the stained ones for Remorse, apply damage to all of them (Superficial Health damage to Kindred is halved, rounded up, unless you untick that), or take pinned ones off the desk.
- Hunger pips you can click to set, Blood Potency, the Humanity track with Stains filling from the right, Health and Willpower boxes (Superficial and Aggravated), and badges for Frenzy, an active Compulsion and Impaired. The owner's name shows with a dot that lights up when they're online.
- One-click Beast actions: Rouse, Slake, Frenzy test, Compulsion, Mark Stains, Remove a Stain, Remorse. Click the portrait for the sheet, click the Frenzy or Compulsion badge to end it.
- Drop any Actor on the roster to keep them on the desk tonight (an SPC the coterie is dealing with, a rival). Dropping one from a compendium imports a copy into the world first.

**Side panel.**

- **Clocks**: progress clocks of 4–12 segments for whatever is ticking (a rival's plan, a Masquerade breach, the Prince's patience). Click a segment to fill up to it. The speech-bubble button shows the clock to the players as a chat card. A clock can be linked to a coterie's **Heat** when you make it: when it fills, that coterie's Heat goes up by one, the GM gets a whisper, and the clock starts again.
- **Who's here**: the people on the scene you're viewing (pin one or everyone to the desk, show a portrait, drag them anywhere). With the **Forge**: pick a place to see who the Cast puts there, with their stance; the Register's open threads, the boons still owed or called in, and each faction's standing and clock, the ones tied to the picked place first. Click a faction to open its Register page. Read only: change them in the Forge.
- **Notes**: GM-only notes for the chronicle, saved when you click away.
- **Library**: fast search across the **Chronicle Library** compendiums (or every compendium in the world). Every word has to match the name or the folder path, so "celerity 3" or "toreador merit" work. Click to open; drag a result onto a sheet to add it.
- **Tonight**: the night log of Beast events (Messy Criticals, Bestial Failures, Frenzies, Stains, Remorse, Compulsions, Hunger changes).

## Works with

- **The Beast** (`vtm-chronicle-beast`) supplies every Beast action and the night log. Without it the roster still shows the tracks and you can set Hunger, but the action buttons and log are hidden.
- **Chronicle Library** (`vtm-chronicle-library`, your private compendium module) for the Library tab.
- **Calendar**, **Weather**, **Coteries** and **Ambiance** for the top bar. Each one is optional.
- **Forge** (`vtm-chronicle-forge`, 0.27+ for the Cast, 0.29+ for threads) for Who's here. Without it the tab shows the scene's people only.

The desk remembers, per GM: the tab, filter, sort, compact cards, whether the side panel is open, and the window's size and place.

Untested in a live Foundry world so far.

## 0.3.0 (2026-11-18): the city on the desk

- **City tab**: tonight's events from every suite module, live, through
  Core 0.4's Chronicle Wire: SOS calls, location shares and check-ins,
  Nightfeed breaches, exposure posts, breaking news and Masquerade Heat,
  frenzies and other big Beast moments, coterie Heat. Filter by Phones,
  Nightfeed, Beast or Heat; a pin button opens your phone's Maps on the spot.
  It starts fresh at Dusk.
- **Masquerade Heat** from Nightfeed sits in the top bar with − and +.
- Character cards show a pulsing **SOS** badge and a **sharing location**
  badge; click either to see where they are. SOS counts as Trouble.
- **Dawn writes a recap.** It gathers the night's facts (your notes, the
  city's events, the Beast tally, clocks, Heat), lets you edit them, has the
  Forge's AI write them up as prose if it is set up, and saves the recap to
  the Forge's Chronicle History so later AI requests remember the night.
  Without the Forge it goes to a GM-only "Night Desk recaps" journal. Dawn now
  works without The Beast too.
- **Not checked:** in Foundry (mocked harness only).
