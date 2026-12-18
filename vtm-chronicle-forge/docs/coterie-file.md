# Forge coterie file (schema version 1)

A coterie file brings a whole group into the world as you wrote it: the group, its thing, its history and secrets, its haven, and its members. It has **no stats**. Open it in the Forge: **Register** tab, **Import coterie**. The preview shows everything it will make before anything is made, and **Undo** takes the whole import back out.

You can also paste a plain write-up there and press **Sort a write-up with AI**: the AI moves your sentences into the file's fields word for word and invents nothing. Check the preview, then import. **Copy a ChatGPT prompt** gives you a prompt that makes ChatGPT write a file for you.

An example sits next to this file: [`coterie-file.example.json`](coterie-file.example.json).

## What importing makes

- **The group** in the Coteries module (coterie, cell, pack or organization) with its Domain & Politics, member roles, and who can see it. A group of that name you already have is used instead; then only its empty Domain & Politics fields are filled.
- **A Register record** (wants, public face, secrets, standing, next move, ties, members and ranks, holdings). A record of that name is updated instead; Undo puts it back as it was.
- **A journal** in the Forge Lore folder with your text word for word. Secrets, hooks, current moves and members' secrets go on a second page only you can see.
- **A Chronicle Memory section**, "Coterie: <name>", so the Forge and Vesper know about them.
- **Members.** Someone already in the world is matched by exact name (or by `existing`) and only placed in the group. Everyone else becomes a **light character**: an SPC with a name, portrait, concept, story, appearance and GM notes, and no dots. They're in a folder named for the coterie. Revise or a Quick SPC can turn one into a full sheet later.
- **The haven** in Airbnb, held by the group, with the members sleeping there.
- **Each member's phone block**, the same block a character blueprint takes (Calls, Contacts, Nocturne Maps, Airbnb, Tinder).

Nothing is texted, posted or sent to a player.

## Keys

Top level: `format` (`"vtm-forge-coterie"`), `schemaVersion` (`1`), `coterie` and `members`. Every key is optional except `coterie.name`. Keys the Forge doesn't know are ignored. Values it can't use are listed as warnings in the preview.

### `coterie`

| Key | Meaning |
|---|---|
| `name` | The group's name. Required. |
| `aliases` | Other names it goes by. |
| `type` | `coterie`, `cell`, `pack` or `organization` (gang, crew and family read as coterie; cult, faction and court as organization). |
| `summary` | One line. |
| `thing` | Their "thing": what they are and do. |
| `publicFace`, `goals`, `structure`, `territory`, `history`, `customs` | Text, word for word. |
| `notes` | `[{ "title", "text" }]`: anything else, each its own journal section. |
| `secrets` | Only you see these. |
| `hooks`, `currentMoves` | Lists of lines (GM page). The first current move becomes the Register's next-move clock. |
| `standing` | How they stand with the players' coterie: -3 to 3, or Hunted, Hostile, Cold, Unknown, Noticed, Trusted, Sworn. |
| `allies`, `rivals`, `enemies` | `[{ "name", "note" }]` or names. |
| `ties` | `[{ "name", "relation", "note" }]`, relation one of ally, friend, pact, wary, rival, war. |
| `resources` | `[{ "name", "note" }]` or names. |
| `domain` | The Coteries module's Domain & Politics: `sect`, `territoryName`, `territoryDescription`, `rack`, `havenDescription`, `havenTraits` `[{name, type: merit/flaw, dots, description}]`, `threats` `[{name, status: Monitoring/Active/Resolved, description}]`, `resources`, `knownRumors`. |
| `haven` | An Airbnb place held by the group: `name`, `where` (address or place), `type` (haven, front, club, blood), `tenure` (own, rent, mortgage, squat), `rent`, `price`, `area`, `blurb`, `havenText`, and `livesHere` (`true` = every member, `false`, or a list of names). |
| `seenBy` | Who can see the group in Coteries: `gm` (the default), `members` (players who own a member), `everyone`. Only for a group the import makes. |

### `members`

A list. Each one is a name, or:

| Key | Meaning |
|---|---|
| `name` | Required. |
| `existing` | An actor's exact name or id, when the name in the file differs from the one in Foundry. |
| `role` | Their place in the group (shown in Coteries and the Register). |
| `kind` | `vampire` (the default), `ghoul`, `mortal`, `hunter`, `werewolf`. |
| `clan`, `concept`, `sire`, `generation`, `ambition`, `desire` | Header lines of the light character. |
| `appearance`, `bio` | Their look and story, word for word. |
| `secrets` | The light character's GM notes, and the journal's GM page. |
| `portrait` | An image path in Foundry's data folder, or a URL. |
| `ties` | `[{ "name", "relation", "note" }]`, written into their story. |
| `phone` | A phone block, as in [character-blueprint.md](character-blueprint.md). |

An existing member's sheet is never changed; only light characters get the text.

## API

`game.modules.get('vtm-chronicle-forge').api.importCoterie(file)` resolves to `{ lines, importId }`. `undoCoterieImport(importId)` takes it back out. `coterieImports()` lists them.
