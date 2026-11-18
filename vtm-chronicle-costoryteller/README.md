# VtM Chronicle Suite — Co-Storyteller

A Storyteller's partner for the chronicle (Las Vegas by Night, or whichever city the Forge's Connection tab names). GM only. Built on the **Forge**: it uses the Forge's AI connection, Chronicle Memory, Cast, Register, threads, Chronicle History, Lore and Rules libraries and attachment reader directly, so nothing is kept twice. It replaces the Forge's old Co-GM tab: with this module on, that tab opens the Co-Storyteller.

Open it with its floating button (the masks, below the Forge's), **Ctrl+Shift+K**, the Forge's Co-Storyteller tab, or `game.modules.get('vtm-chronicle-costoryteller').api.open({ message, tab })`.

## Step 1: the workspace and its hands (0.1.0)

### The workspace
- **Its own window**: saved conversations down the side (search, pin, rename by clicking the title, delete), and three tabs: Talk, Library, Persona.
- **Saved conversations**: every conversation is kept in the GM-only journal *VtM Co-Storyteller Conversations (GM only)*, one page each, with a readable transcript. Reopen any of them and carry on: it remembers what it was sent before and only sends what's new.
- **Depth**: Quick (a fast answer, at most 2 rounds of lookups), Normal (looks up what bears on it, up to 5 rounds), Deep (digs through everything, cross-checks for gaps and contradictions, up to 10 rounds, a structured answer with options and a recommendation). Pick it per message; the default is in Persona.
- **Starters** on an empty conversation: What's ripe right now, Find the gaps, Pitch me three, Poke holes in my plan.
- **Save what we decided**: asks it to go back over the whole conversation and put every decision on cards, updating what exists instead of duplicating it.

### The persona
Persona tab: a name and the persona text. The default is opinionated: it pitches ideas without being asked, argues once (with its reason and a better version) when an idea contradicts canon, breaks V5 rules, steals a player's spotlight or lets the Masquerade off lightly, and then respects your call. `{name}` and `{city}` are filled in. The rules about what it can do (look things up, never change anything without a card) are always added after the persona, so an edited persona can't switch them off.

### The reference library
Library tab: drop in PDFs, text, markdown, JSON or images. Each file is kept whole in *VtM Co-Storyteller Library (GM only)*, and read once to remember it: dense notes and keywords (a long PDF is read in parts and merged). You can edit what it remembers, switch an item off, or have it read again. Every conversation is told what the library holds, and `search_library` finds the passages. Images are saved to `worlds/<world>/costoryteller/` and described by the model, so they need a vision model. A file attached to one message (the paperclip) can be kept in the library from its chip. This journal carries the module's flag, so the Forge's Lore library leaves it out.

### Its hands: lookups
It looks up instead of guessing: `search_memory`, `search_cast`, `read_character` (the whole sheet: Hunger, Humanity and Stains, Health, Willpower, Convictions and Touchstones, ambition and desire, Attributes, Skills, Disciplines, powers, merits and flaws, biography and GM notes), `list_register`, `read_org`, `list_boons`, `list_threads`, `search_history`, `search_journals`, `read_journal`, `search_rules` (the Chronicle Library), `search_library` and `table_now`. Each reply shows what it looked up.

The first message of a conversation also carries the Forge's usual context (the Memory, the story so far, cast, Register, threads and pressures, journals, rules) and, if Persona → "Send what's happening at the table" is on, the table now; later messages carry only what changed.

### Cards: nothing changes until you apply it
Every change comes as a card in the reply. Edit any field, then **Apply** or **Dismiss**:
- **Memory**: append to, replace, or start a Chronicle Memory section.
- **Thread**: a new story thread, or an update to one (by id or title).
- **Register**: a new organization, or an update (by name; notes are added, standing steps by one, a new clock label starts at 0).
- **Boon**: a new boon, or a change of status to a live one between the same two.
- **GM note**: a line at the end of a character's GM notes.
- **New SPC**: the Forge's Quick NPC builds a full statted sheet (detailed depth) from the description.
- **Journal**: a new GM-only journal or page, or replacing or adding to one.
- **To chat**: read-aloud narration, an SPC's line, or a whisper to one player. This is the only card that reaches the players, and only when you press Post it. Every read-aloud passage in a reply has a **Send to chat** button, which only opens one of these cards.

Each reply also has buttons to put the whole answer on a Memory card or a New SPC card. The next message tells it what you applied and dismissed, so it doesn't propose the same thing again. Applying emits `costoryteller.applied` on the Chronicle Wire.

### Tool calls and the JSON fallback
Persona → Tool calls: **Automatic** (default) uses native tool calls, and if the service refuses them, or the model writes its calls as text, it switches that model to plain JSON and remembers it (Forget clears that). **Always plain JSON** does the same work through the reply text: each step the model answers with `{"lookups": [...]}` or `{"reply": "...", "cards": [...]}`. Native calls stream the answer as it's written; JSON shows a character count while it writes.

## Notes
- Requires Core 0.4.0 and Forge 0.36.0. It reads the Forge's files by relative path (`scripts/forge-bridge.js` is the only file that does), so both modules must sit side by side in `Data/modules`.
- Costs: every lookup round is one more request. Quick is the cheapest. With a Claude model the Forge's cache marks are used, so a long conversation reuses its beginning.
- Untested in Foundry at release: checked with `node --check`, import/export cross-checks and Node tests of the pure parts (`tests/costoryteller-test.mjs`).

## Coming next (the plan)
2. Build Las Vegas by Night brick by brick: a city build board (court, sects, domains, havens, Elysia, hunting grounds, SPCs, threats, timeline, rumors) that flags gaps and contradictions and ports decisions into the Forge.
3. Session prep in depth, out to the Forge's Session tab as a run sheet.
4. The live table: a run-the-night view that watches chat and rolls, calls out Hunger 4+, messy criticals and spotlight, gives one-tap help, and writes the Dawn recap.
