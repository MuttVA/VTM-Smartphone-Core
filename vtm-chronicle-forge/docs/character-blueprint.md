# Forge character blueprint (schema version 1)

A character blueprint is a JSON file that fills the Forge's **Create** tab (a quick SPC) or **Profile** tab (a full character). You can write one by hand or have ChatGPT or another writing tool produce it. **Import JSON** shows what the file holds and what can't be used. Then it fills the form. Nothing is generated or created until you click Generate and Create yourself. **Export JSON** saves whatever is on the form as a blueprint, even before anything is generated.

Two examples sit next to this file: `character-blueprint.example.json` (Profile tab, a full character) and `quick-spc-blueprint.example.json` (Create tab, a quick SPC).

A full example is in [`character-blueprint.example.json`](character-blueprint.example.json). Every key is optional except where noted. Keys the Forge doesn't know are ignored. Values it can't use are listed as warnings in the import preview and are never silently replaced with something else.

```json
{
  "schemaVersion": 1,
  "format": "vtm-forge-character-blueprint",
  "generator": "profile",
  "metadata": {},
  "settings": {},
  "request": "",
  "brief": {},
  "character": {},
  "creation": {},
  "mechanics": {},
  "nightfeed": {},
  "phone": {},
  "assets": {}
}
```

## Top level

| Key | Meaning |
|---|---|
| `schemaVersion` | `1`. A newer version is refused; a missing one is read as 1 (with a warning). |
| `format` | `"vtm-forge-character-blueprint"`. Any other value is refused. |
| `generator` | `"create"` (quick SPC) or `"profile"` (full character). On the other tab, the preview offers to switch tabs, or to import it there anyway. |
| `metadata` | `title`, `author`, `description`, `chronicle`, `created`, `modified`. These are for organizing only. They're saved on the actor as a record. |
| `request` | The free-text description (the "Describe what you need" box). |

## `settings`

Each value can be given as the option's id or its label (for example `"strong"` or `"Strong"`). A value this world doesn't offer is left out, and the form keeps what it had.

- Create: `spcType` (mortal, ghoul, vampire, hunter, werewolf; thin-blood becomes vampire), `tier` (the Threat), `depth` (quick, standard, detailed), `coterie` (a coterie id or name, needs the Coteries module).
- Profile: `charType` (vampire, thinblood, ghoul, mortal, hunter, werewolf), `importance` (prince, major, notable, minor), `ageClass` (fledgling, neonate, ancilla, elder), `powerTier` (weak, average, strong, deadly), `coterie`.
- Both: `focus`: `life` (their whole life, the default), `balanced`, or `situation` (centred on what they are caught up in right now).

You can also split settings per generator: `"settings": { "create": {...}, "profile": {...} }`.

## `brief`: the Character brief

- `fields`: every Character brief box, keyed by its id, its label, or a common alias (the same names the paste box understands). A plain string is a **Must**. To make a field a **Lean**, give it as `{ "value": "...", "lean": true }`. Ids: name, clan, generation, sect, predator, sire, embraced, creed, cell, tribe, auspice, born, heritage, gender, look, role, turf, standing, cover, faction, concept, temperament, ambition, desire, conviction, secret, vice, powers, skills, signature, merits.
- `tones`: tone tags from the Forge's list. Unknown tones go into the notes.
- `ties`: `[{ "actorId": "...", "name": "...", "role": "sire", "note": "..." }]`. The role is one of the tie roles (sire, childe, domitor, ghoul, family, lover, ally, friend, mentor, protege, patron, servant, owes, owed, rival, enemy, victim, touchstone, coterie, other) or its label. Matching works like this:
  - The actor id is tried first, then an exact name.
  - If two or more actors share the name, the preview asks which one you mean.
  - If no one matches, the tie is kept and marked **not found in this world**. The AI still gets the name.
- `avoid`: a string or a list.
- `include` (also `mustInclude`): a list of details that must come through in the writing, such as a signature habit, a look, a custom technique. They show on the form as **Must include** (one per line). After the profile is written, the Forge checks them and has the AI add any that are missing. Revise checks them too.
- `notes`: a string or a list of lines. These are the background notes, treated as canon.

A field the brief doesn't have is not lost: its `label: value` goes into the notes.

## `character`: prose canon

- `canon`: a list of established facts.
- `history.mortal` and `history.kindred`.
- `personality`, `motivations`, `relationships`.

Each becomes a headed block in the background notes ("Established canon (never contradict)", "Mortal history", and so on), so you can see and edit it, and it reaches every step of generation.

## `creation`

- `mode`: `"guided"` or `"exact"`. This is the default for `mechanics.mode`.
- `startingXP`: a number.
- `instructions`: a list of creation rules ("Use standard fledgling creation", "Spend 25 additional XP").
- `xp.spent` (or `xpLog`): `[{ "trait": "Presence", "from": 2, "to": 3, "cost": 15, "note": "" }]`. An XP log that spends more than `startingXP` is flagged.

All of this is sent to the AI as **CREATION REQUIREMENTS**. It's also saved on the created actor as the `blueprint` flag.

## `mechanics`: guided or exact

- `mode: "guided"`: `sheet` (Profile) or `spc` (Create) is sent to the AI as suggested mechanics. The AI may adjust it.
- `mode: "exact"`: every value given is **locked**. The AI still writes whatever is missing. Its reply is then merged so each locked value wins, before the Forge's own clean-up runs. The finished sheet is then checked against every locked value.
  - Anything that still differs is listed in the preview. Examples: a Skill this world doesn't have, a Clan on a mortal, or a Health that isn't Stamina + 3.
  - Create waits until you tick "I've read these; create it anyway".
  - Nothing is changed silently. Revisions keep the locks. A hand edit of a locked value is yours to make, but it is listed too.
- `sheet` (Profile) has the same shape the Forge asks the AI for: `name`, `clan`, `sire`, `generation`, `bloodPotency`, `humanity`, `hunger`, `predatorType`, `ambition`, `desire`, `convictions` `[{conviction, touchstone}]`, `attributes` `{strength: 2, …}` (flat or grouped by physical/social/mental), `skills` `{brawl: 2, persuasion: {value: 4, specialties: ["…"]}}`, `disciplines` `[{discipline, dots, powers: ["…" or {name, level}]}]`, `advantages` `[{kind: "merit"|"background", name, points, source}]`, `flaws` `[{name, points, consequence}]`, `equipment`, `hunter` `{creed, drive, desperation, danger}`, `edges`, `werewolf` `{auspice, tribe, rage, renown}`, `gifts`.
  - Health and Willpower are always derived (Stamina + 3, Composure + Resolve). If you give them, they are checked, not set.
  - **A complete sheet skips the AI's sheet step.** If every Attribute of this world and at least one Skill are given, the AI writes only the prose around your sheet. Add `"complete": false` to make it fill in more anyway.
- `spc` (Create) has the SPC's shape: `standardPools` `{physical, social, mental}`, `exceptionalPools` `[{skill, value}]`, `health`, `willpower`, `generalDifficulty`, `disciplines`, `vampire` `{clan, generation, bloodPotency, hunger, humanity, predatorType, sire}`, `features`, `traits`, `gear`, `bio`.
- `closed`: a list of list names (for example `["disciplines", "skills"]`). These hold only the locked entries, and the AI adds nothing to them.

The other generator's block (for example `spc` in a Profile blueprint) is left out with a warning.

## `nightfeed`

`mode` (`auto`, `yes`, `none`), `history` (`none`, `few`, `some`, `lots`), `notes`. This fills the Nightfeed account fold-out. Nightfeed itself writes the account when the actor is created, as before. No account is made at import.

## `phone` (Forge 0.62.0)

What the phone apps know about the character the moment the actor is created: their number, who already has them saved, map pins, places they hold on Airbnb and a Tinder profile. It fills the **Phone & city** fold-out on the Create and Profile tabs. Only what you write here is set up. Nothing is invented, and nothing is texted, rung or sent to a player. Each part needs its app to be on; a part whose app is off is skipped and listed as skipped.

For a character that already exists, use the phone button on the Forge **Roster** (it opens the same form with a **Set up** button). The **Undo the setup** button there takes back everything the Forge made.

```json
"phone": {
  "number": "(702) 555-0142",
  "hideCallerId": false,
  "contacts": [
    { "who": "Delphine Okafor", "as": "Marco (Golden Calf)", "title": "pit boss", "note": "Owes her for 2019.", "favorite": true }
  ],
  "places": [
    { "label": "Golden Calf back room", "where": "Golden Calf Casino, Fremont Street", "kind": "business", "show": "everyone", "note": "Invite only" }
  ],
  "airbnb": [
    { "name": "Marco's condo", "type": "haven", "tenure": "rent", "where": "200 W Sahara Ave, Las Vegas", "rent": 1800, "livesHere": true, "havenText": "A gun safe behind the wardrobe." }
  ],
  "tinder": { "name": "Marc", "age": 49, "job": "Hospitality", "bio": "Old Vegas.", "intent": "Drinks, then we'll see", "for": ["Delphine Okafor"], "secret": "Reports every date back." }
}
```

- **Calls.** `number`: 7 or 10 digits, any punctuation. Leave it out and Calls hands them a random number as before. `hideCallerId: true` makes their calls show "No caller ID" (`unlisted` means the same).
- **Contacts.** `contacts`: one entry per character who already has them saved. `who` is that character's name (full name, or a first name only one character has). `as` is the name it's saved under (default: their real name). `title` and `note` show on the contact card. `favorite: true` stars them, in Calls too. A player character's entry goes into their player's phone.
- **Nocturne Maps.** `places`: pins. `where` is an address or place name, found with the map's own search, or the label of a pin that's already on the map. `kind` is one of pin, elysium, feeding, haven, heat, seen, business, nightlife, transit, watched, danger, kill. `show` is `gm` (only you, the default), `everyone`, or `coterie` (the coterie picked on the tab, else a coterie they're in).
- **Airbnb.** `airbnb` (or `holdings`): places they hold. `type`: haven, front, club or blood. `tenure`: own, rent, mortgage or squat. Also `where`, `area`, `blurb`, `haven` and `herd` dots (0-5), `price`, `rent`. If an Airbnb listing of that name exists and nobody holds it, that listing is used. Otherwise a new one is made, kept off the market. A haven has them sleeping there (`livesHere: false` to change that). `havenText` is what the haven is like inside. Airbnb puts its own pin on the map, so don't list the same place under `places` as well. No bills are added, and no Backgrounds are added to the sheet (the Forge already wrote those).
- **Tinder.** `tinder`: a profile on the deck that this character plays. Use it for bait, a cover, or a hunter's lure. `name` (default: their first name), `age`, `job`, `area`, `bio`, `intent`, `opener`, `prompts` `[{ "q", "a" }]` (up to 3), `photo` (default: their portrait), `resonance`, `interest` (0-100), `difficulty` (1-9), `secret` (only you see it), `for` (the characters it's shown to; leave it out for everyone), `hidden: true` (kept off the deck). AI replies speak in that character's voice without giving them away.
- Setting up a second time keeps what's already there and adds the rest. A Quick SPC made with copies gets the setup on the first actor only.

## `assets`

`portrait`: a path inside Foundry's data folder, for example `tokenizer/npc-images/SPCs/delphine.webp`.
- Web addresses, absolute paths, `..` and non-image files are refused.
- A path that isn't found is flagged.
- Nothing is ever downloaded.

When you edit an existing actor, its portrait is kept unless `"replacePortrait": true`. To use a picture on your computer, attach it with the paperclip or pick it with Browse SPC portraits. Don't put images in the JSON.

## Writing a blueprint (for ChatGPT or by hand)

The AI writes the most about whatever the blueprint mentions most. These habits keep the entry about the character, and keep invented detail out:

- **Name the current situation once.** Put a trial, captivity or mission in one sentence of `request`, or in one `canon` line. Don't repeat it in `role`, `standing`, `concept`, `desire`, `ambition`, `motivations`, the history or the notes. If six fields say "The Buy-In", the profile will be about The Buy-In.
- **Give life-level fields life-level answers.** `ambition`, `desire`, `concept` and `role` should say who the character is over years ("a hospital orderly who learned to read people", "to never be owned again"), not what they want this week in this scenario.
- **Say what is fixed about the scenario, and forbid the rest.** For example: canon "He was taken to the Buy-In site with seven others" plus `avoid` "Do not invent how he was taken, who runs the site, where it is, or who works there." Forge now has a standing rule against inventing scenario facts. Saying it in the blueprint as well makes it stronger.
- **Keep the scenario out of Avoid.** "Do not predetermine the outcome of The Buy-In" still puts The Buy-In in front of the AI again. Prefer "No fixed outcome for his current situation."
- **Use `settings.focus`.** Use `"life"` (the default) for a sourcebook entry. Use `"situation"` only when you want the entry centred on the scenario.
- **Ban motifs on the form, not only in the blueprint.** Words like ledger, audit, catalogue or "XP ledger" anywhere in the blueprint are picked up as imagery. Write "XP spent" instead. Put any words you never want used in **Keep out of the writing** on the Create or Profile tab, where Forge checks for them and has the AI rewrite any passage that slips.
- **The Forge asks first (0.67.0).** Before writing, it lists the names and facts the blueprint doesn't give and pauses. Fill in the boxes, or let each one be made up or left open.
- **Leave things open on purpose (0.65.0).** When a blueprint gives a character's history, the Forge no longer fills its gaps with new named people, birthplaces, exact dates, owners, leases, contracts or deals. A sire you don't name stays unnamed. Say what you want invented; ideas the AI has go to the Storyteller-only New lore list.
- **Put personality in `personality` and signature habits in `include`.** The profile now has a **Manner** bullet under Mask and Mien for how the character talks, jokes, flirts and behaves, and the quote is one short line in their voice.
- **Name custom powers (0.66.0).** Every custom technique and Blood Sorcery path the request, notes or `include` names is put on the sheet as a real power under its Discipline (paths under Blood Sorcery, using the Chronicle Library's path powers; a custom technique under the Discipline it is built on, with any second one as its amalgam), with the system you give. Custom powers are also saved under **Items › Forge Custom Powers › <Discipline>** for reuse. The stat note keeps a one-line quick reference. Give each its name, cost, roll, Difficulty, effect and limits, so nothing is guessed.
- **Ask for invention only where you want it.** "Invent his sire" is fine. Pair it with what the sire must *not* be tied to, such as "not involved in the Buy-In".

## Replace or merge

When the form already holds something, the preview asks how to import:

- **Replace**: the form becomes the blueprint. Attachments and a picked portrait stay.
- **Merge**: the blueprint's values win wherever it gives one, and everything else on the form stays.
  - Tones and ties are added without duplicates.
  - Notes and Avoid are appended, unless they're already there.
  - Nightfeed changes only the keys the blueprint gives.
  - Mechanics and creation rules replace the current ones only if the blueprint has them.
  - Importing the same blueprint twice duplicates nothing.

## Export

**Export JSON** saves:

- the settings
- the description
- every brief field with its Must/Lean
- tones and ties (unresolved ones are marked)
- avoid and notes
- Nightfeed
- the blueprint's creation rules and mechanics
- the picked portrait path

After generating, **Export with these mechanics locked** also writes the generated sheet (or SPC) as exact mechanics, so importing it rebuilds exactly that character.
