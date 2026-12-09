# VtM Chronicle Suite

A set of Foundry VTT modules for running Vampire: The Masquerade 5th Edition
chronicles on the **WoD5e** system, built for Foundry V14+, plus a
system-agnostic theater-of-the-mind staging tool and its WoD5e combat
companion.

Each module lives in its own folder here and installs into Foundry
separately.

## The Phone

A persistent in-character smartphone HUD, built app-by-app on top of a shared
shell and app registry. Install `vtm-chronicle-core`, then
`vtm-chronicle-phone`, then whichever apps you want.

| Module | What it's for |
|---|---|
| [vtm-chronicle-core](vtm-chronicle-core/README.md) | Shared API, module registry, and settings the rest of the suite builds on — including a shared "hide every floating button" toggle, and **Chronicle UI**, the one look (fonts, glass, accent, motion, sounds) every module shares ([DESIGN.md](vtm-chronicle-core/DESIGN.md)) |
| [vtm-chronicle-phone](vtm-chronicle-phone/README.md) | The phone shell: lock screen (PIN, notifications), drag-to-reorder home screen with widgets, pop-out browser, drag-and-paste pictures, Photos, Camera, Clock, burner and seized phones, signal by scene |
| [vtm-chronicle-phone-calendar](vtm-chronicle-phone-calendar/README.md) | In-character chronicle date/time (GM-controlled, independent of real time), drives the phone's clock; Tonight agenda from sunset to sunrise with private events and reminders |
| [vtm-chronicle-phone-weather](vtm-chronicle-phone-weather/README.md) | Las Vegas desert weather (dust storms, extreme heat, monsoon storms, flash floods…), temperature that follows the clock, hour by hour until sunrise, real sunset/sunrise, moon, warnings, roll-the-weather, ambient sound via Playlists |
| [vtm-chronicle-phone-contacts](vtm-chronicle-phone-contacts/README.md) | Contacts app, linked to Actors the player can see |
| [vtm-chronicle-phone-notes](vtm-chronicle-phone-notes/README.md) | Notes app: checklists, pinned notes, folders, search, and Storyteller handouts sent to players' phones |
| [vtm-chronicle-phone-messages](vtm-chronicle-phone-messages/README.md) | Live texting between characters and NPCs — images/video, emotes, group chats, typing indicators |
| [vtm-chronicle-phone-calls](vtm-chronicle-phone-calls/README.md) | Live Calls app — ringing, accept/decline, connected-call timer, voicemail; every character has a Vegas phone number the keypad really dials, numbers nobody has ring the Storyteller, and a Storyteller Lines tab for numbers, hidden caller ID and wiretaps |
| [vtm-chronicle-phone-map](vtm-chronicle-phone-map/README.md) | Shared live map — pins and labeled routes/territories, synced instantly, free OSM tiles |
| [vtm-chronicle-phone-feed](vtm-chronicle-phone-feed/README.md) | Nightfeed — the city's in-character social network: profiles, follows, reposts, a simulated audience and fame tiers; GM posts as any outlet, Boosts posts, moderates, and drives a public Masquerade heat meter |
| [vtm-chronicle-phone-bank](vtm-chronicle-phone-bank/README.md) | Mojave Mutual, a realistic banking app whose money follows Resources: pay, send, a "verify this payment" Finance + Resources roll, and a Storyteller desk with an inbox, charges, restrictions and payday |
| [vtm-chronicle-heat](vtm-chronicle-heat/README.md) | Heat, a wanted meter for the night: 0 to 5 glowing fangs per character on screen and in a phone app, raised by being seen, sprees, Nightfeed and blown jobs, drained by laying low and dawn; a Storyteller board of everyone |
| [vtm-chronicle-phone-dating](vtm-chronicle-phone-dating/README.md) | Tinder (formerly Bleedr and Nightcap), a swipe-dating app for hunting vessels: Resonance shows as profile vibes, Hunger changes the app, a set date unlocks a hunt roll, and the Storyteller writes (or Forge-generates) profiles, answers as them and resolves the feeding. 0.4.0: looks and works like Tinder by default (stack, stamps, Rewind/Boost, Explore, Top Picks, It's a Match), game details behind a droplet button |
| [vtm-chronicle-phone-holdings](vtm-chronicle-phone-holdings/README.md) | Holdings 0.4.4 (shown as "Airbnb"), a property app and Haven Manager: rent, mortgage (with a Finance roll) or buy havens, fronts, clubs and blood sources around Vegas; live in, run or rent out; listings add merits and flaws to the sheet; bills through Lifestyle, Heat raids, laundering, AI-made listings for the Storyteller, a For sale map, an Empire view and pictures on every place (not yet tried in Foundry) |
| [vtm-chronicle-phone-jobs](vtm-chronicle-phone-jobs/README.md) | Dead Drop 0.2.1 (Hustle before), mission jobs: SPCs text offers or post them on an open board, players take them, the spot lands on their map and the crew gets a chat; the Storyteller writes a job in three quick steps and settles it Clean/Messy/Bonus/Blown from the phone or the Night Desk; trust per SPC, follow-up chains, Holdings places, finish card (not yet tried in Foundry) |
| [vtm-chronicle-phone-lifestyle](vtm-chronicle-phone-lifestyle/README.md) | Lifestyle 0.2.1, recurring bills and an optional payday (off unless the Storyteller sets a day and amounts): rent, mortgage, car payment, insurance, utilities, phone, staff, people on the payroll, drawn from the Bank on the chronicle date they fall due; missed payments owed with a late fee, final notices, Resources starting sets for the Storyteller (not yet tried in Foundry) |

## Beyond the phone

| Module | What it's for |
|---|---|
| [vtm-chronicle-clock](vtm-chronicle-clock/README.md) | A small floating pill, independent of the Phone, always showing the chronicle's time/date/weather — jump time, set weather, set the date; bridges to FXMaster for on-map weather |
| [vtm-chronicle-ambiance](vtm-chronicle-ambiance/README.md) | GM-triggered mood engine (crossfading ambient audio + scene darkness via real Playlists) plus a standalone Jukebox prop window with six visual presets |
| [vtm-chronicle-soundboard](vtm-chronicle-soundboard/README.md) | GM soundboard: category tabs of sound-effect pads (one-shots, loops, random takes) played to everyone, the GM only or chosen players, drop files to add, Alt+1-9, Stop all, the Jukebox ducks under stings, and auto cues that fire pads from the Chronicle Wire (Messy Critical, Frenzy, SOS, dusk, dawn). Ships a CC0 Vegas-night starter kit |
| [vtm-chronicle-coteries](vtm-chronicle-coteries/README.md) | Live chronicle-facing group dossier for Coteries/Cells/Packs/Organizations — not a party sheet |
| [vtm-chronicle-combat-fx](vtm-chronicle-combat-fx/README.md) | Auto-plays a Sequencer/JB2A effect attacker→target on a successful weapon/Discipline/Gift/Edge roll, via a GM-editable rule table |
| [vtm-chronicle-forge](vtm-chronicle-forge/README.md) | GM-only AI content generator — describe an SPC/power/merit/item in plain words (or just attach a portrait), it writes it using an editable Chronicle Memory |
| [vtm-chronicle-scout](vtm-chronicle-scout/README.md) | GM-only scene backdrop finder: describe a place and time ("Fremont Street at 3 AM"), it searches photo sources for wide night shots, scores them for a VtM night, crops to 16:9, upscales to 4K and makes a scene; Higgsfield restyles daytime photos to 3 AM or generates missing places. Needs its local helper (helper/Start Scene Scout.bat) |
| [vtm-chronicle-export](vtm-chronicle-export/README.md) | Batch-export Actors to native Foundry Actor JSON via a checklist UI |
| [vtm-chronicle-beast](vtm-chronicle-beast/README.md) | Hunger, Frenzy, Stains and Compulsions at the table: Messy Critical / Bestial Failure cards, GM-called Frenzy tests on the player's own screen, Stains against your Tenets with Degeneration, end-of-night Remorse, a Hunger vignette on each player's screen |
| [vtm-chronicle-nightdesk](vtm-chronicle-nightdesk/README.md) | The Storyteller's night dashboard: live roster with one-click Beast actions, dusk-to-dawn flow, date/weather/Heat, progress clocks, notes, Chronicle Library search, the night's log |
| [vtm-chronicle-costoryteller](vtm-chronicle-costoryteller/README.md) | The Storyteller's AI partner, built on the Forge: its own workspace with an opinionated, editable persona, Quick/Normal/Deep depth, saved conversations, a reference library it reads and remembers, tools that look up Memory, sheets, Register, boons, threads, history, journals and rules, an approve card for every change it wants to make, a City tab that builds the city brick by brick and ports decisions into the Forge, a Prep tab that builds each session as a checked run sheet and sends it to the Forge's Session tab, and a Tonight tab that runs the night from it, watching rolls, sheets and the Wire, with one-tap help, one-click pushes and a Dawn recap |

## Mind's Theater

A separate, system-agnostic theater-of-the-mind staging tool — full-screen
cut-outs/Shadow Boxes, spotlighting, entrance styles, grouping, lighting/
mist/time-of-day, title cards, saved presets — plus an optional WoD5e combat
companion.

| Module | What it's for |
|---|---|
| [minds-theater](minds-theater/README.md) | The theater-of-the-mind stage itself |
| [minds-theater-wod5e](minds-theater-wod5e/README.md) | "Battle Mode" (0.23.0) — noir turn strip, sides (Coterie/Opposition/Bystander), resource dock with editable pools, Brawl/knife/gun strikes with sounds and result words, Discipline auras, V5 contests with a Willpower standoff before they land, for WoD5e |

## Not started / lower priority

- **Chronicle compendium** — your own NPCs/coterie/locations (rules content
  like Clans/Disciplines is already covered by the
  `vampire-the-masquerade-5e-compendium` module you have installed)

## A note on this repo's layout

This repo is the source of truth for every module above, but the *live*
Foundry install (`FoundryVTT/Data/modules/...`) is a separate, manually
synced copy — pulling this repo doesn't update a running game by itself.
