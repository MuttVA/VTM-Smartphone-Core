# VtM Chronicle Suite — Night Desk

The Storyteller's dashboard for running a night. GM only. Open it with the moon button (top left, under the Coteries button; drag it anywhere), **Shift+N**, or `game.modules.get('vtm-chronicle-nightdesk').api.open()`.

## The window

**Command bar.** The chronicle's name and night number; the in-character time (click it for **+10m, +30m, +1h** and jump-to-dusk/midnight/dawn, with Calendar); chips for the weather (condition and warmer/colder, with Weather), Masquerade Heat (Nightfeed) and each Coterie's Heat (Coteries), each opening a small panel. The column button hides or shows the side panel. Buttons for the night's flow (Frenzy test and Remorse are in the **Beast** menu):

- **Dusk** starts the next night: bumps the night counter, offers to clear last night's log, and posts a "Night N begins" card.
- **Frenzy test** calls a Frenzy test on anyone you pick (see The Beast).
- **Remorse** asks everyone with Stains to roll Remorse now.
- **Dawn** closes the night: the GM gets a summary card (Messy Criticals, Bestial Failures, Frenzies, Stains, Compulsions…), and everyone with Stains is asked to roll Remorse.

**Roster.** One card per player character (and anyone you pin), live.

- **Quick NPC** (needs the Forge, 0.35+, with its AI connection set up): type a line like `bouncer, ghoul, hostile` and press Make. Parts that are a type (mortal, ghoul, vampire, hunter, werewolf), a tier (minor, competent, dangerous, elite), a stance (hostile, wary, neutral, friendly, ally) or a count (`x3`) are read as such; the rest is the description. The Forge writes it with the Chronicle Memory and Cast as context, builds a statted SPC (a quick sketch), sets its stance and token disposition, and it lands on the desk pinned.
- **Pop-out cards**: drag a card out of the desk and let go anywhere outside it, or click the small arrow on its top right. The card opens in its own small window with every control live. In that window's header menu, **Move to its own browser window** puts it in a separate browser window you can drag to a second screen; it stays live while Foundry is open (allow pop-ups for Foundry if the browser blocks it; dialogs such as Slake still open in the main Foundry window).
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
- **Calendar**, **Weather** and **Coteries** for the top bar. Each one is optional.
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

## 0.6.2 (2026-12-08): jobs on Tonight

With Dead Drop (the jobs module, 0.2.0+) on, the top of the Tonight tab lists the jobs that are out
and running, with Settle right there (Clean, Messy, Bonus, Blown, and who showed up), so a job can
be closed without picking up the phone. The jobs module draws that panel; the desk only leaves room for it.

## 0.6.1 (2026-11-30): Tonight's set list

The top of the **Tonight** tab shows Mind's Theater's set list (the backdrops planned for tonight, 0.26.0), with Back, Next and the list;
click one to make it the Theater's backdrop. Shown only when the list has something on it.

## 0.6.0 (2026-11-29): one board for the night

Three new side tabs (keys 1 to 9 now), and the Beast's log tab is called **Beast**:

- **Tonight**: the night running in the Co-Storyteller, on the desk. The beat you're in and its stakes, the pace against the run sheet, the
  calls to make (messy criticals, bestial failures, Hunger 4+, Stains, frenzy, breaches, fights and people going down) with **Help** and
  dismiss, who is short on the spotlight, and one-tap help (describe, ruling, complication, improvise an SPC, off script, pace check, an SPC
  reacts). Help is answered in the Co-Storyteller window. Its badge counts new calls. Hunger, Heat and clocks stay on the desk, so the
  Co-Storyteller's Tonight tab no longer repeats them when the Night Desk is on.
- **Inbox**: everything in the phone apps waiting on the Storyteller, in one list, newest first. Texts a player character sent an NPC that
  the NPC hasn't read (Messages; an NPC phone a player is holding doesn't count), Nightfeed DMs to a persona or an NPC, Bleedr likes,
  date invites, messages and hunt rolls, and bank payments to approve. Click a row to open the phone that answers it: the NPC's own phone
  on that thread for Messages, your phone on the right app for the rest. The badge is how many are waiting, and it empties as you answer.
- **Drops**: queue something to happen on the players' phones by itself. A **text** or a **call** from an NPC (a missed call leaves your
  words as a voicemail), a **Nightfeed post** by an NPC or a persona, or a **bank charge** or **deposit**. It goes out when the chronicle
  clock reaches its time (Phone: Calendar; moving the clock forward counts) or when a chosen scene is activated. **Send now** fires one
  early. Drops fire once, from the lead GM's screen, and each one goes on the City feed.

Fights from Mind's Theater's Battle Mode (0.19) now show in the City feed, and the Dawn recap keeps the fight summaries but leaves out
the blow-by-blow hits.

## 0.5.0 (2026-11-24): smoother, sleeker, easier

A redesign of the whole window. Everything it did before still works; the
controls moved to where you'd look for them.

- **One-line command bar.** The night and the city on the left; a big clock
  (click it for +10m, +30m, +1h and jumps to dusk, midnight or dawn); chips for
  the weather, Masquerade Heat and coterie Heat that each open a small panel to
  change them (the panel stays open while you click, so +10m three times is
  three clicks); Dusk and Dawn on the right, and Frenzy test and Remorse for
  everyone in a **Beast** menu. On a narrow window the chips move to a second row.
- **Cleaner cards.** Four labelled actions (Roll, Rouse, Slake, Frenzy; Roll
  and Show for mortals), and a **⋯ menu** for Compulsion, Mark Stains, Remove a
  Stain, Remorse, Open the sheet, Show the portrait, Open their account, Pop out
  and Send to another screen, and Take off the desk. The tick box appears on
  hover (and stays while anything is ticked). A green dot on the portrait means
  the player is online. Hovering the Hunger drops previews the level a click
  would set. **Whatever just changed glows for a moment** (Hunger, Humanity,
  money, Health, Willpower), so you can see what a roll or a player did.
- **One-row roster toolbar.** **Find** a character by name (press **/**; Enter
  opens the sheet of a single match; Esc clears), the filters as one segmented
  control (Trouble's count turns red when anyone is in trouble), sort,
  Roomy/Compact, tick all, and **+ NPC**, which opens the Quick NPC line only
  when you want it.
- **The group bar floats** at the bottom of the roster instead of pushing every
  card down. Esc unticks everyone.
- **Side tabs** are icons, with the open tab's name showing. City and Tonight
  show **unread counts** (red when something serious happened, like an SOS or a
  frenzy), and a new event no longer redraws the tab you're on, so typing in
  Notes is never interrupted.
- **Keys** while you're working in the desk: **/** find, **1-6** switch tabs,
  **Esc** closes a panel or menu, clears the find, or unticks. They stop as soon
  as you click outside the desk, so the macro bar's number keys still work.
- **Polish.** One control size throughout, focus rings for the keyboard, soft
  entrance motion that switches off with Reduce motion, and friendlier empty
  states.
- **Not checked:** in Foundry (mocked browser harness only).

## 0.6.3 (2026-12-09): presets per area

With Forge 0.50.0, the Dawn recap names the **Night Desk Dawn recap** preset area, so the preset picked for it on the Forge's Connection tab writes it. Not yet tried in Foundry.

## Kept out of the Chronicle (0.6.4, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
