# VtM Chronicle Suite — Co-Storyteller

A Storyteller's partner for the chronicle (Las Vegas by Night, or whichever city the Forge's Connection tab names). GM only. Built on the **Forge**: it uses the Forge's AI connection, Chronicle Memory, Cast, Register, threads, Chronicle History, Lore and Rules libraries and attachment reader directly, so nothing is kept twice. It replaces the Forge's old Co-GM tab: with this module on, that tab opens the Co-Storyteller.

Since 1.0.0 it is one window with two tabs, **Run session** and **Talk**, plus a gear for Settings (see 1.0.0 at the end). Open it with its floating button (the masks), **Ctrl+Shift+K**, **Alt+Shift+R** (straight to Run session) or the Forge's Co-Storyteller tab. The step-by-step history below describes tabs that 1.0.0 removed; their data is still kept.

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

## Step 2: build the city brick by brick (0.2.0)

### The City tab
A fourth tab, **City**, is the city build board. Ten areas run down the side: the court and the Prince, sects and factions, domains, havens, Elysia, hunting grounds, SPCs, threats, the timeline and rumors. Each shows how many entries it has and a gold dot when something is missing. The meter at the top counts what is settled (agreed or already in the Forge) out of everything on the board.

Each entry is a tile you can edit in place: a name, a one-line summary, the detail, ties to other names, and its status (**Idea**, **Agreed**, **In the Forge**). Court entries carry an office (Prince, Seneschal, Sheriff, Keeper of Elysium, Harpy, Scourge, Primogen, Baron, Hound), timeline entries a date, and rumors whether they are true, half true or false. Agree turns an idea into a decision. Ask about it drops a question about that entry into Talk.

The board lives in a GM-only journal, "VtM Co-Storyteller City (GM only)", with a readable "City bible" page that is rewritten on every change.

### Gaps
The board checks itself as you build: no Prince or Baron, a missing court office or Primogen, an area with fewer entries than it usually needs, a player character with no haven, hunting grounds that never say what they risk, rumors none of which are marked true or false, SPCs that are only a name, ideas not decided, and agreed entries not yet in the Forge. Each area lists its own; **All gaps** shows them all.

### Read the chronicle
**Read the chronicle** fills the board from what the Forge already holds: Register organizations (sects, or threats for hunters and enemies), the cast (anyone whose role names a court office goes to the court, other SPCs to SPCs), Forge Lore places (havens, Elysia, hunting grounds, domains) and open threat threads. It matches by name, fills only blanks, and never overwrites what you wrote.

### Interview me, Pitch three, Check the city
These start a conversation in Talk. **Interview me** asks about the chosen area one question at a time and records each answer as a board card. **Pitch three** pitches three entries for the area that grow out of what is established. **Check the city** is a Deep pass over the whole board and the chronicle for gaps and contradictions, most important first. The Co-Storyteller always sees a short index of the board and can read it in full with `read_city_board`. It changes it only with `propose_board` cards. **Save what we decided** now includes board entries and Forge Lore places.

### Port to the Forge
**Port to the Forge** on an agreed entry, or **Port everything agreed**, puts the cards it would apply at the top of the tab. Nothing is written until you press Apply (or Apply all):
- A court member or SPC becomes a new SPC through the Forge's quick SPC (elite for a Prince, Seneschal or Primogen), or a GM note if their sheet already exists. A court member also gets their line in the Memory section "The court of Las Vegas".
- Sects and threats become Register organizations (hunters for a Second Inquisition cell and the like).
- Domains, havens, Elysia and hunting grounds become Forge Lore location journals with a Memory section, updated in place if the journal already exists.
- Timeline entries and rumors become lines in the Memory sections "Las Vegas: the timeline" and "Las Vegas: rumors on the street", with each rumor's truth kept for the Storyteller. Porting again replaces that line instead of adding it twice.

Once applied, the entry is marked In the Forge with what it became.

## Step 3: session prep in depth (0.3.0)

### The Prep tab
A fifth tab, **Prep**, builds the next session as a run sheet.

Down the side:
- **At the table tonight**: every player character with their Hunger, Humanity and Stains, Willpower left, Ambition and boons. Untick anyone who isn't playing.
- **What is ripe**: Register clocks more than half full, open threads tied to a character, boons called in or owed by a character, and characters at Hunger 3+ or carrying Stains, best first. The top six are ticked; tick what you want tonight to bear on.

In the pane, say what tonight is about (or leave it blank and let it pick from what is ripe), choose the length (2 to 5 hours) and the depth, and press **Build the run sheet**:
- **Quick** writes it in one call from what is on the left and the Forge's chronicle context.
- **Normal** and **Deep** first look things up with the same tools as Talk (sheets, threads, boons, SPCs, places, the last sessions) and write prep notes, then write the run sheet from them. Deep is the one for a paid table.

### The run sheet
It is a Forge session outline (the dashboard, what is really going on, beats with stakes, read-alouds, branches with dice pools and fail-forward exits, SPC dossiers, clocks, endings, hooks) plus:
- **Spotlight**: each character's moment tonight, the pressure on them, and the beats where it happens.
- **Pacing**: minutes for the opening, each beat and the ending, drawn as a bar.
- **Feeding**: who feeds, where, on whom, with the Predator-type pool, the complication and the Masquerade risk.
- **Masquerade pressure** and **complications in reserve**.
- **Handouts and phone messages**, written in full.
- **Not in the chronicle yet**: the SPCs, places, organizations and threads it uses that don't exist.

The checks at the top flag a character with no spotlight or far less than the others, pacing over or under the length, beats with no time, branches with no pool, beats with no fail-forward or no stakes, a hungry character with no feeding scene, no Masquerade pressure, no reserves, no endings, and SPCs that are neither in the cast nor on the missing list.

Then:
- **Revise** it in words, or **Fix the problems** the checks found. Each revision rewrites the whole run sheet.
- **Continue** a reply that was cut off: it adds the missing beats and parts instead of starting over.
- **Talk it through** opens a conversation in Talk with the run sheet, asking it to poke holes.
- **To chat** under a read-aloud makes a chat card. Nothing reaches the players until you apply it.
- **Missing documents** makes cards: a new SPC (through the Forge's quick SPC), a Forge Lore place, a Register organization or a thread for each missing thing, and a page in a GM-only "Handouts: {session}" journal for each handout and phone message. Share that journal with the players when the moment comes.
- **Send to the Session tab** writes it as an ordinary Forge session journal ("Forge Sessions" folder) with a **Run Sheet** page in front of the Forge's Script and Live Log, and opens the Forge's Session tab on it to run live (log notes, "what happens next", wrap up). Sending again updates the same journal.

The last ten preps are kept in the GM-only journal "VtM Co-Storyteller Prep (GM only)" under **Recent preps**.

## Step 4: the live table (0.4.0)

### The Tonight tab
Pick a Forge session journal (one sent from Prep has its run sheet) and press **Run tonight**. The night is kept on that journal, so a reload or a second GM screen picks it up, and starting the same journal again carries on until its Dawn recap is saved.

- **Pace**: minutes played against the run sheet's minutes, and how far ahead or behind the plan you are. A bar shows how long the current scene has run against its planned time.
- **Scenes**: click a scene to mark it as started. The current scene shows its stakes, read-aloud, setup, branches with their rolls, what happens on a win or a failure, secrets, the feeding scene and Masquerade risks.
- **Post to chat** under the opening or a read-aloud posts it at once.

### Watching the table
While a night runs, the lead GM's screen watches and lists **Calls to watch**:
- messy criticals and bestial failures in chat rolls (read here only when the Beast module is off, since the Beast already reports them on the Chronicle Wire);
- Hunger 4 and 5 and new Stains on a player character's sheet, flagging when Stains run past their empty Humanity boxes;
- frenzy, Compulsions and degeneration from the Beast, Masquerade breaches and exposure, Heat rises and phone SOS calls from the Chronicle Wire.

Each call has **Help**, which asks what to do with it right now. **Spotlight** counts each character's rolls and chat lines and flags anyone who has been quiet for 20 minutes or has had the floor much less than the others. **+** counts a moment by hand.

### One-tap help
Type what just happened (optional), then: **SPC reacts** (pick one, or press a face in the scene; it keeps the voice from the session's dossier and from earlier tonight), **Describe the scene**, **A ruling with the pool**, **A complication**, **An improvised SPC**, **They went off-script** and **Pace check**. Answers stream into a panel. Quoted lines get **Post to chat**, as the SPC for a reaction or as the Storyteller otherwise. Everything it suggests changing in the chronicle still comes as a card. Help runs on the night's own conversation, which is saved like any other.

### One-click pushes
The buttons you press act at once, because pressing them is your decision: **Hunger** − and + on each player character's sheet, Masquerade **Heat** − and + (with Nightfeed), **Tick** on a session clock (it creates or ticks that clock on the Night Desk), and **Open the Night Desk**. Tick off **reserves** as you spend them.

### Running notes
Type a note and press Enter. It is kept with the night and added to the Forge session's Live Log.

### Dawn
**Dawn** sends the plan, the scenes you marked, your notes, the calls, the spotlight and the spent reserves, and asks for three things: the recap of what actually happened, cards for everything that changed (threads, boons, GM notes, city board entries, Memory), and seeds for the next session.
- **Save the recap** writes a "Dawn Recap" page in the session journal and adds the session to the Forge's Chronicle History.
- **Seed the next prep** opens Prep with the seeds filled in.
- **End the night** stops running it. Its record stays on the journal.

## Step 5: the chronicle loop (0.5.0)

The four stages are one cycle: build the city, prep the session, run it tonight, and at Dawn bring the chronicle up to date and seed the next prep. The **Overview** tab, now the first tab and the one the window opens on, runs that cycle.

### The Overview
- **The stage strip**: City, Prep, Tonight and Dawn, each with where it stands (entries settled and gaps, the draft and whether it was sent, the night running, the last session and whether it was wrapped). Click a stage to go to its tab.
- **Next step**: one card that names what to do now, with a button that goes straight there. In order: go back to a night that is running; save a Dawn recap that was written but not saved, or write Dawn for a night that was ended without one (it carries that night on with its Dawn reply put back up); apply the cards Dawn proposed that are still waiting; run the session that is sent and ready; finish a prep that was built but not sent (with how many problems and missing documents it has); prep from the seeds Dawn left; start or fill the city board while it is thin; otherwise prep the next session.
- **Also waiting**: everything else on that list, one click each.
- **The city** at a glance (the meter and its first gaps), the **sessions** played and planned with their status (running, played and wrapped, played with the recap not saved, ready to run) and a button to open each in the Forge's Session tab, and the **seeds** from the last Dawn with **Prep from these seeds**.

### The hand-offs
- **Prep → Tonight**: once a run sheet is sent, **Run it tonight** starts the night on it and opens Tonight (or **Back to the table** if it is already running). Starting a night while another one runs asks first; the other's record stays on its journal.
- **Tonight → Dawn → Prep**: the seeds from a Dawn reply are kept in the world (setting `seeds`), so they are still there after a reload or the next evening. A prep built from them marks them used, and the Overview stops offering them.
- **End the night** goes back to the Overview, which then shows what is left: the recap, the Dawn cards, the next prep.
- **City → Prep**: What is ripe now also lists threats settled on the city board (higher when they touch a player character) and true or half-true rumors about a player character.

## Names from your generator (0.12.0)

When you talk about new people (improvise an SPC, staff a club, build the court, "who runs…"), the
Co-Storyteller takes up to 8 unused names from the Forge's **Real Names** stock (the Name Bridge) and
must name newcomers from that list. Names it used are marked taken, the rest go back. A **New SPC**
card for someone it named says "named …", so the Forge keeps the name. With Real Names off or the
bridge closed, it names people itself as before.

## Simpler and sharper (0.11.0)

Reworked after reading real conversations, where it quizzed the Storyteller, trusted old Memory over
the sheets, answered with A/B menus and lost what was settled.

- **Three places**: **Talk**, **Prep** and **Tonight**. The Chronicle loop, City board, Library and
  Settings sit behind the gear. Talk opens with one status line: the four stages as dots, the next
  step and a **Go** button.
- **Depth is automatic** (quick, normal or deep by what you ask). Lookup rounds are 3, 7 and 12.
- **It reads first**: any character named in your message gets their sheet sent along, once per
  conversation, and the sheet wins over the Memory (it proposes a Memory fix when they disagree).
  New tool `read_characters` reads up to 12 sheets at once for bulk jobs.
- **It makes the call**: no option menus, at most one question, replies under about 300 words.
- **Settled facts are saved**: corrections land in the Memory section "Settled with the Storyteller".
- **The table only when it matters**: the live snapshot goes along only from Tonight, from Prep, or
  when you talk about tonight or the table.
- **Text is kept beside cards**: what it writes next to its tool calls is no longer dropped.
- **Fewer cards**: Memory, character notes, threads and city board cards apply at once, marked with a
  bolt and an **Undo** button. An agreed city board entry also writes its Memory and character
  notes into the Forge straight away, so the board is no longer a second copy to keep in sync.
- Settings: the default depth is gone; tool mode and the table option are under **Advanced**.

## Start fresh (0.10.0)

A soft reset, at the bottom of the **Persona** tab. Tick what to clear: conversations, the city
board, the prep drafts, Tonight and Dawn (the night running, the Dawn seeds and the nights recorded
on session journals) and, unticked by default, the reference library. **Start fresh** archives them
instead of deleting: the journals are renamed "(archived …)" and moved to a **Co-Storyteller
archive** journal folder, with an archive journal that keeps the settings and the night records.
The window then reopens on an empty Overview. **Restore the last archive** puts it all back, except
any part you have started over since.

Never touched: actors and sheets, the Forge's Chronicle Memory, Register, threads, boons, Cast,
Lore and session journals, the other apps, and the persona and its settings. The Co-Storyteller
reads the chronicle fresh on every request anyway, so once the sheets are done it sees them.
Not yet tried in Foundry.

## The phones, the map and the pictures (0.8.0)

The Co-Storyteller now reaches the rest of the suite. Each part works only when its module is on,
and nothing goes out until you apply the card (or press Send now at the table).

- **Phone** card (tool `propose_phone`): a text or a call from an SPC to a player character's phone,
  through Messages or Calls. A call nobody answers leaves the words as a voicemail.
- **Nightfeed** card (`propose_post`): a post on the city feed (Twitter look or not) by a character,
  or by an account such as a news outlet, with an optional location tag and picture.
- Both can go out **now**, **when a scene opens** (type the scene's name), or **at a time** on the
  chronicle clock (23:30, 1am, +45m). The later ones are queued as Night Desk timed drops.
- **Map pin** card (`propose_pin`): a pin on Nocturne Maps, found by address or place name in Las
  Vegas through the map's own search. Only you see it unless you change who sees it.
- **New SPC** cards have two more fields: **Portrait** (pick, the default, opens Core's SPC portraits
  drawer once the sheet is made, and sets the sheet and token art) and **Nightfeed account**.
- **Prep**: each beat with a place has **Find a picture** (opens Scout searching for it) and **Pin on
  the map** (a Map pin card). *Make the missing documents* now turns the run sheet's texts into Phone
  cards and its news into Nightfeed cards, set to go out when the beat's scene opens (pick the scene
  if no Foundry scene has the place's name). Letters and other handouts stay journal pages.
- **Tonight**: the current beat lists its texts and news with **Send now**, and **Find a picture**
  opens Scout on the beat's place.
- Fixed: the Dead Drop job card showed its raw label key.

Not yet tried in Foundry.

## Jobs for Dead Drop (0.7.1)

A new card, **Dead Drop job** (tool `propose_job`): the Co-Storyteller can suggest a job an SPC
offers the players, grown from what happened tonight. Applying it saves the job in Dead Drop (the
phone's jobs app, 0.2.0+) as a *suggested* draft; the Storyteller looks it over and sends it from
Dispatch. Dead Drop's **Suggest** button opens this window with that request already typed.

## 0.7.0 (2026-12-08): the Forge's instruction preset applies here too

Every Co-Storyteller request (the chat, Prep's run sheet, the library) is now
wrapped in the Forge's instruction preset in use, with its sampling and thinking
settings, the same way the Forge's own requests are (Forge 0.49.0). It used to
skip the preset. Not yet tried in Foundry.

## Step 6: one board (0.6.0)

The Night Desk is the one live board. Its new **Tonight** tab shows the night running here (the beat, the pace, the alerts with Help and
dismiss, who is short on the spotlight) and its one-tap help buttons open this window on Tonight and ask. With the Night Desk on, this
Tonight tab no longer repeats Hunger and Heat (they're on the desk's cards and top bar). Fights from Battle Mode raise alerts here too:
a fight breaking out, and anyone going down. For macros: `game.modules.get('vtm-chronicle-costoryteller').api.tonight` has `state()`,
`help(kind, opts)`, `dismiss(id)`, `spotlight(actorId)`, `openWindow()` and `onChange(fn)`.

## Notes
- Requires Core 0.4.0 and Forge 0.37.0. It reads the Forge's files by relative path (`scripts/forge-bridge.js` is the only file that does), so both modules must sit side by side in `Data/modules`.
- Costs: every lookup round is one more request. Quick is the cheapest. With a Claude model the Forge's cache marks are used, so a long conversation reuses its beginning.
- 0.5.0's Overview was also checked by drawing it against a mocked Foundry in Node. Untested in Foundry at release: checked with `node --check`, import/export cross-checks and Node tests of the pure parts (`tests/costoryteller-test.mjs`), and a browser run against mocked Foundry and a scripted model.

## Presets per area (0.9.0, 2026-12-09)

With Forge 0.50.0, each Co-Storyteller request names its area: the chat is **Co-Storyteller chat**, the Prep tab's run sheet is **Prep run sheets**, and reading the reference library is a background job (no preset unless chosen). The Forge's Connection tab picks a preset for each. Not yet tried in Foundry.

## 0.10.1 (2026-12-09)

- Requests carry the Forge's "Keep out of the writing" list (Forge 0.55.0), so no "the Ledger" or "the Compact" in chat, Prep or background jobs.

## 0.13.0 (2026-12-15): the Session Runner

One focused screen for running the night. The floating mask button opens it (right-click for the Co-Storyteller; swap them in Configure Settings), so does the **Run session** tab and Alt+Shift+R.

- **Start session.** Tick who is playing, add a focus if you want one, optionally follow a session you prepped, and press Start. It reads every sheet, the Chronicle Memory, threads, the cast, past sessions, the chronicle clock, the weather and Heat, and writes tonight's outline: an intro to read aloud with the hook and the likely first moves, 4-6 scenes (goal, stakes, rolls, fail-forward), 5-8 places, 4-8 SPCs (voice, wants, secret), 2-4 missions, 3-5 triggered events and a d10 random encounter table.
- **The table strip** shows every player character and every SPC met tonight: Hunger drops (with − / + that change the sheet), Health and Willpower boxes (superficial and aggravated), Humanity and Stains. It follows the sheets live, and every request carries that state, so a Hunger 4 vampire smells the cut on a dealer's thumb and a wounded one draws attention.
- **They go to…** describes a place as they walk in: 2-3 paragraphs to read aloud, sight/sound/smell/what the Blood notices, who is here (click to talk), details with the pool to notice them, feeding with its pool and risk, Masquerade exposure, trouble, exits and hooks. Sets where the coterie is.
- **They meet…** writes branching dialogue for an SPC (their sheet and story go with it): appearance, first line, how to play them, 5-7 approaches each with the roll, the reply on a win and on a loss, what it reveals or costs, and follow-ups. Type what a player actually says (and the roll result) and **Answer** writes their next reply and new branches, in the same voice.
- **Encounter / Event / Mission** throw one at the table now, from the outline (roll the d10, or click a row, event or mission) or fresh. **Ask** answers anything mid-session. **Log a note or a roll** keeps what happened.
- Every read-aloud and SPC line has **Post** (to chat, by your click). Nothing else reaches the players. The Runner never writes texts or posts unless you ask in Ask.
- **Recap** writes the session into the Chronicle History; **End session** saves the outline, everything written and the recap in a GM-only journal. Earlier sessions can be resumed.
- **Quiet table** (on by default, switched on once on first load): turns off the suite's automatic texts, posts and DMs (Dead Drop offer texts and crew chats; Twitter city posts, fan comments, AI fans, brand deals, exposure posts, SPC reactions and replies, hunters; Tinder auto-replies become drafts). The old values are kept and come back when you switch it off (bell button in the Runner). Money (bills, takings, payday) is untouched.
- Its requests use the Forge preset area **Session Runner** (`costoryteller.runner`).


## 1.0.0 (2026-12-15): rebuilt as Run + Talk

The old window had too much in it. 1.0.0 keeps the two things that matter at the table and drops the rest from view.

- **One window, two tabs.** **Run session** is the Session Runner (0.13.0, unchanged) and opens first. **Talk with Vesper** is the conversation: saved conversations in a drop-down at the top, New, Delete and the coterie picker beside it. The Overview, City, Prep, Tonight and Library tabs are gone. Their journals and settings are untouched, the Night Desk's Tonight board now reads the running session, and a file you drop into Talk can still be kept in the library (the bookmark on its chip).
- **A baked-in persona.** She is **Vesper**: your wife, a nerdy manic-pixie-dreamer goth who grew up in the chronicle's city (`{city}`, so she moves when the chronicle does), a Storyteller who has run Vampire for years and a bestselling author of dark fiction. She reads the sheets and Memory before she answers, pitches without being asked, writes in full when you want prose, argues once with a better version when canon disagrees, and keeps the affection to a touch so the work stays first. In Run session she shapes the ideas only: read-aloud text and SPC lines stay in the world's own voice.
- **Settings** (the gear in the window, or Configure Settings → Co-Storyteller → Persona and settings): her name, the persona text (shown in full; **Back to default** restores it, and the built-in one keeps getting updates while you haven't edited it), Quiet table, Advanced (tool mode, reading the table, the AI connection) and Start fresh.
- **What she settles is saved.** Memory, GM notes, threads and board entries apply the moment she proposes them, with Undo on the card. She never proposes texts, calls, posts, pins or chat messages unless you ask in so many words.
- The masks button always opens this window now (the right-click swap and the "button opens" setting are gone).

## 1.1.0 (2026-12-15): Run session, faster and closer to the table

- **Warm start.** As soon as the outline is written, the first scene's place and the SPC most likely to be there are written in the background ("Getting ready…" → "Ready" in the header). The first Describe and Talk come back at once. Switch it off in Settings.
- **Clickable rolls.** Any pool the Runner writes that it can read (Wits + Awareness 3, Cha + Dominate vs 2, Int + Blood Sorcery…) is a button. Pick a character: **Ask {player}** whispers them a card with a Roll button, and **Roll here** opens the roll on your screen. Both use wod5e's own roll dialog, so Willpower and modifiers still work. The result (successes, critical, messy, bestial) goes on the log, and a roll from a dialogue drops into that SPC's Answer box with the approach filled in.
- **People met.** A pocket card for everyone met tonight, at the top of the outline: attitude, voice, wants, what they hide, the last thing they said, and **Remembers**. Remembers is filled in as they talk (promises, threats, debts, slights), you can edit it, and it is kept across sessions and sent with their next dialogue, so they remember. **Make sheet** gives an improvised person a real sheet through the Forge's Quick SPC.
- **Beast watch** (GM only, switch it off in Settings): when a player character reaches Hunger 4, or rolls a messy critical or a bestial failure, a line on the feed names the Compulsion that fits (by clan) and the temptation. **Make it fit the scene** writes how it shows right here, a line for that player, what resisting costs and what happens if they give in.
- **Night clock** in the header: the in-game time to dawn (6 AM), the scene you are on, and the time played against the plan, with a bar that turns amber when you are behind and green when you are ahead.
- **Name pocket:** five names always ready (from the Forge's Real Names when it is on, else from the model). Add who they are, then **Talk** or **Make sheet**. A used name is recorded and a new one comes in. ↻ swaps a name.

## 1.2.0 (2026-12-15): Vesper reaches the whole chronicle

- **She reads every app.** `read_app` reads Dead Drop (every job, its crew, pay, secret and outcome), Tinder (profiles with their hidden secrets, or a player character's matches and chats), Twitter (the Heat, recent posts, city accounts, or one character's account), Airbnb (listings and held places), the bank (each character's checking, savings and bills), the map pins, each player's contacts, and the clock and calendar. `read_session` reads tonight's Session Runner log and everyone it remembers.
- **She makes and changes things.** New cards: **Sheet edit** (Hunger, Humanity, Stains, Blood Potency, Health and Willpower damage, any Attribute, Skill or Discipline, SPC dice pools, Concept/Ambition/Desire/Sire, one per line like `Potence +1`; can open the Forge's Revise for powers and merits), **Tinder profile**, **Twitter account**, **Airbnb listing**, **Phone contact**. Dead Drop jobs are whole missions now (steps, risk, deadline, crew size) and can be offered straight away.
- **Behind the scenes applies at once, with Undo:** Memory, GM notes, threads, the board, the Register, boons, Lore places, GM-only journals, new SPCs (no portrait window and no public account when made this way), SPC sheet edits, Dead Drop drafts, hidden Tinder profiles and hidden Airbnb listings. **Anything players would see waits for your click:** a player character's sheet, a job offered, a live profile or listed place, a Twitter account, a contact, texts, calls, posts, pins and chat. A waiting card says why.
- Needs Dead Drop 0.2.5, Tinder 0.6.1 and Holdings 0.4.6 for the new parts; without them those cards say the app isn't there. Not yet tried in Foundry.

## 1.2.1 (2026-12-15): gaps closed

- **Tweets as the city's own accounts:** name a city account (or its @handle) on a Post card and it posts from that account, with its picture (needs Twitter/Nightfeed 0.17.1). The result line says which account.
- **Same name updates:** a Tinder profile or Airbnb listing card with a name that already exists changes that one instead of making a twin, keeping what the card leaves blank. Editing one players can already see waits for your click; Undo puts the old one back.
- **Send a draft:** a job card with an existing draft's id (read_app deaddrop shows ids) sends that draft instead of writing a new job.
- **Settle a job** (new card): done (clean, messy, bonus), failed or cancelled. Dead Drop pays the crew and the giver texts them. Waits for your click.
- **Heat** (new card): sets the city's Heat 0-5 with a reason. Waits for your click.
- Not yet tried in Foundry.

## 1.3.0 (2026-12-15): she can do everything

Poorly: "She should be able to do EVERYTHING." New cards, each through its app's own API:
- **Bank money:** a deposit or charge on any character's checking or savings.
- **Calendar event:** tonight, tomorrow or a date, with time and place. GM-only events go on at once with Undo.
- **Chronicle clock:** +30m, +2h, 23:30, dusk or dawn.
- **Weather:** set the condition and temperature, or roll it for the season.
- **Give a place:** hand an Airbnb listing to a character or coterie (own, rent, mortgage, squat), optionally with its bills.
- **Lifestyle bill:** add, change or drop a recurring bill.
- **Twitter DM:** from a character or a city account to a character.
- **Switch scene:** activates a Foundry scene for everyone.
- **Delete:** an actor, journal, pin, Dead Drop draft, Tinder profile, Airbnb listing, calendar event or contact. It keeps a copy, so Undo brings it back.
- **Sheets:** `Add: Bond Famulus` / `Remove: Prey Exclusion` lines add or remove powers, merits, flaws and gear, from the world's items or any compendium.
- **Contacts:** a contact card can also remove someone from a phone.
- **Map pins** only you see now go on at once with Undo.
- **Undo on clicked cards too:** anything you apply by hand that can be taken back (a pin, an event, a sheet edit, a delete…) keeps an Undo button.
- Card headers for the 1.2 cards now show their names (they showed a raw key before).
- Needs Maps 1.6.1 (removePin) and Calendar 0.6.1 (removeEvent, dateKey, tonightKey). Not yet tried in Foundry.

## Kept out of the Chronicle (1.3.1, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.

## Opens again (1.3.2, 2026-12-16)

Fixed Co-Storyteller not loading at all (no toggle, window never opened). Since 1.2.0 the tool list read the app names from reach-world.js while reach-world.js was still loading (the two files import each other), which threw "Cannot access 'APPS' before initialization" in some load orders. The app list now lives in the pure reach.js.

## Opens again, for real (1.3.3, 2026-12-16)

The window would not open in Foundry 14.360: the Runner kept its start-form state in a field called `form`, which hides ApplicationV2's own `form`, and Foundry now attaches its submit listener to that, so every render failed ("form.addEventListener is not a function"). The field is now `startForm`.

## Dry-run fixes (1.4.0, 2026-12-16)

From a real dry run in the Storyteller's world (updates/dry-run.js):
- **One cast per night.** Every Runner request now lists the people already in tonight's story (from places, encounters, events, missions and conversations) and is told to reuse them. The dry run had invented three different house moms for the same club.
- **Facts stay put.** What SPCs told the players in live conversation is passed on as settled facts, and a conversation's next turn sees the answers its prepared branches already gave (Ricky's list of gifts changed between the two).
- **No cut-off text.** Prose fields get four times the room, and anything still too long ends on a word with an ellipsis instead of mid-word.
- **Empty replies retry once** (the outline came back empty from the AI service).

## Depth dial (1.5.0, 2026-12-16)

A Quick / Normal / Deep dial at the top of the Runner's quick bar (client setting `runnerDepth`). It shapes every place, dialogue, reply, encounter, event, mission and Beast note from then on:
- **Quick**: one read-aloud paragraph (90 words at most), one or two sentences per field, two of everything, three dialogue branches without follow-ups, and a lighter read of the chronicle (the first 24,000 characters of context, which hold the Always pages). For mid-scene answers.
- **Normal**: as before.
- **Deep**: prep mode, longer, with every list filled and follow-ups under every branch.
The opening outline and the name pocket ignore the dial.

## Night hours (1.5.1, 2026-12-16)

Every Runner request now states the wake time and dawn from the suite's night hours (Phone settings, house rule 7 PM and 6 AM) and marks the Calendar time as the one to use. The dry run had guessed dawn at 6:30. updates/dry-run.js gains run2() (outline plus one Quick place, timed).

## Start where they left off (1.5.2, 2026-12-16)

The opening outline now starts each player character where the chronicle last left them (WHERE THINGS STAND NOW, the last recap, newest notes), with whoever they left with, unless the Storyteller's focus moves them. Unknown whereabouts are marked (SUGGESTION) in the GM notes, and no rival or SPC is placed ahead of them without a reason.

## Roll buttons wrap (1.5.3, 2026-12-16)

Long roll and pool chips (place details, feeding, who is here) now wrap inside their column instead of running into the next one.

## Outline sidebar spacing (1.5.4, 2026-12-16)

The outline sidebar's places, SPCs, missions, events and encounters no longer print their small second line on top of the name: list buttons grow with their text instead of keeping Foundry's fixed button height.

## Pictures of places (1.6.0, 2026-12-16)

Needs Scene Scout 0.17.0. Every place the Runner describes has a **Picture it** button: it builds a camera-only description (the place's sight and first read-aloud paragraph, the hour and the weather) and starts Scene Scout's Generate. In Talk, Vesper can offer a **Picture this place** card (propose_picture); it waits for your click because each picture costs a few cents on UnoRouter. The picture lands in Scout for you to pick, save or set as the scene.

## Set as scene from this window (1.6.1, 2026-12-16)

Needs Scene Scout 0.17.1. When the picture is done it shows on Vesper's card (and under the Runner's place) with **Set as scene** (Mind's Theater's backdrop when the Theater is on, otherwise a new Foundry scene everyone is moved to) and **Make another**. scripts/pictures.js keeps the pictures for this browser session; Scout keeps its own copy too.

## The status line shows thinking (1.6.2, 2026-12-16)

While the AI thinks before writing (high Thinking in the Forge's Connection tab can take minutes), the Runner's and Prep's status line no longer sits at "0 characters": it says the AI is thinking, counts the thought when the service streams it, and shows a running timer (model.js `beat` option, runner.js `progressLine`).

## Thinking follows the dial (1.6.3, 2026-12-16)

The Runner's Quick/Normal/Deep dial now also sets how long the AI thinks before writing: Quick = none, Normal = low, Deep = the Forge Connection tab's own setting. It only ever lowers it (with thinking off in the Forge it stays off). The opening outline keeps the Connection setting; the name pocket never thinks. The rest of the Forge is untouched.
Also: the outline treats "play resumes later the same night" as tonight (the last session was earlier tonight, never "last night") and flags a Calendar hour that is earlier than where the last session ended.

## Read-aloud without the novel (1.7.0, 2026-12-16)

The Runner's read-aloud had no Instruction Preset of its own, so it got only Poorly's House Voice ("short declaratives ... Sensory first: heat off the asphalt, a slot bank humming"), which outranks the Runner's rules, and Vesper's persona told her to write with "a novelist's instincts ... specific sensory detail". The dry runs came back with things acting like people ("the asphalt hasn't noticed", a sign "thinking about quitting", carpet shampoo "losing a fight"). 1.7.0 adds a third read-aloud rule (no personified things, no clever similes) on top of 1.6.4's, and the persona's novelist line now says she writes plainly at the table and saves the pretty sentences for her books. Forge 0.58.0 adds a "Session Runner — Table Talk" preset on top of the House Voice (House Voice itself untouched). `updates/runner-voice-test.js` asks for the same place the old way and the new way and scores both into the journal "Runner voice test"; `runner-world.js placeVoiceSample` builds that request without writing to the run.

## Read-aloud in plain spoken sentences (1.6.4, 2026-12-16)

Poorly found the intro stilted (fragment lists, "Velvet. Graves." openings, captions). The Runner's own style rule asked for stacked "real-feeling details"; it now asks for ordinary 12-25 word sentences a storyteller would say, with details woven in, and bans fragment strings, name call-outs, noun catalogues and punchline closers. Poorly's Memory page "STYLE, AESTHETIC & VOICE" ("punchy") still goes out with every request; the purple-prose thread is testing that separately.

## Talk costs less (1.7.1, 2026-12-16)

Poorly found Talk draining credits. Each turn re-sent up to 240,000 characters of history, and each lookup round re-sent it again (Normal allowed 7 rounds, Deep 12, and words like "session" or "the city" made a question Deep). Now: history is capped at 60,000 characters and only the first and last two turns keep their full context (older turns go as the Storyteller's words; their context is sent again if it bears on a new question); lookups are capped at Quick 1, Normal 3, Deep 6; Deep only for bulk or explicit asks (every, all of the, each of, build, audit, interview, run sheet, deep, thorough); Talk's thinking follows depth like the Runner (Quick none, Normal low, Deep the Connection's). Vesper also talks in plain sentences (no similes, aphorisms or punchline endings).

## A model per part (1.7.2, 2026-12-16)

Every Co-Storyteller request (Talk, Prep, the Session Runner, background reads) now uses the model set for its area in Forge 0.59.0's **Models for different things** card, or the main model when that box is empty. `callModel` asks `getConnection(area)`; the footer, the learned tool protocol and Prep drafts name the Talk or Prep model.

## Close a run without ending it (1.7.3, 2026-12-16)

Poorly opened an old run and had no way out except End session. The run's header has a **Close** button: it saves the run and goes back to the start page without writing the journal or a recap. A run that had ended before and was opened with Resume goes back to ended. `runner-world.js closeRun`.

## Vesper starts the session (1.8.0, 2026-12-16)

Poorly wanted to plan the next session with Vesper and have her start it with that context. New card `propose_session` (who plays, a one-line focus, the full plan, hours): it waits for the click, then opens the Run tab and starts the run there (progress and Stop show as usual). The plan is saved on the run (`run.plan`) and goes into the outline request as WHAT THE STORYTELLER PLANNED FOR TONIGHT, under the sheets and the record on facts; START_WHERE_LEFT lets the plan move a character. Refuses while a run is going (Close or End it first). Later Runner requests see the plan through the outline it shaped.

## Vesper edits words in place (1.8.1, 2026-12-16)

Asked to clean up Quinn's and Evangeline's profiles, Vesper said she couldn't write to Foundry and gave paste-ready text: there was no card for changing one line of a journal (book profiles are HTML journals; the journal card only replaced or appended whole pages) or of a Memory section. New card `propose_edit` (where: journal or memory, name, page, find, replace): `reach.js editPassage` finds the words as they read (across HTML tags and entities, curly quotes and dashes, spacing), only when they appear exactly once, and swaps them; tags inside the old words are kept. GM-only journals and Memory change at once with Undo (the old page text or section is kept on the card); a journal players can see waits for the click. The persona now says never to claim she can't write to Foundry or to hand over paste-ready text for a change a card can make.

## Vesper answers the message, not the context (1.8.2, 2026-12-16)

Poorly opened a new chat with "use your edit cards now". Vesper read the chronicle context and the preset's closing reminder as the request, wrote a page of new Wilton Hale lore, then called the context "Part 1/Part 2". The Storyteller's words now come under THE STORYTELLER'S MESSAGE and are repeated at the very end of the request, after the preset reminder, as ANSWER THIS, with an instruction to ask one short question when the message points at something the conversation doesn't hold (`callModel` option `closing`).

## SPCs talk like real people (1.8.3, 2026-12-16)

Poorly found Vesper's doorstep scene for Sunday Love unreal: every line a polished zinger, lists of three, a punchline rhythm, and Sunday explaining her own feelings. `runner.js SPOKEN_VOICE` (short ordinary lines, questions, repeats, trailing off, deflection instead of explained motives, reacting to who is at the door first, at most one line that sticks, speech matched to the person, a not-this/this example) goes into the Session Runner's system rules and Vesper's HOW YOU WRITE for any SPC lines she voices.

1.8.4: Poorly asked whether the rule covers every kind of SPC. It leaned on hesitant speech, so it now names different registers (Prince, fixer, Brujah enforcer, dealer, cop, old Ventrue, tourist, ghoul), keeps eloquent and charming people eloquent, and limits repeating and trailing off to nervous, tired, drunk or cornered people.

## Plans a GM can read (1.8.5, 2026-12-16)

Poorly could not follow Vesper's plan for Salem's Trials: unexplained names (Vigil, Viktor, Mr. Rerun), writing jargon ("drop the sting", "load-bearing", "the aggravated one") and riddles with no stated answer or pass/fail. HOW YOU WRITE now asks her to say who each person or thing is the first time, drop insider shorthand, and spell out anything the table plays as steps: what they see, what they can do, the roll, success, failure, the fair clue, and what a riddle means.

## Craft playbooks (1.9.0, 2026-12-16)

Poorly asked whether Vesper could be taught how to do session prep, characters and worldbuilding instead of fixing one symptom at a time. `scripts/playbooks.js` holds five playbooks (Session prep, Characters, Worldbuilding, Traps/trials/puzzles, Dialogue). Each says what a Storyteller needs from that kind of work, in what order, with rules and a "check before you answer". `pickPlaybooks` reads the message (and the last two the Storyteller sent, for follow-ups like "redo it") and picks at most two; they go with that message only, under HOW TO DO THIS KIND OF WORK. Quick depth skips them. The window shows a "Playbook: ..." line under the turn.

1.9.1: Poorly checked the redone Salem's Trials. The layout worked, but "the answer" was still a summary ("a true answer about Salem's habit of checking what a kindness will cost"). The challenge playbook now asks for an example of what a player could actually say, why it's right for this character, a "what it tests" line first, and an explanation of any known person playing an unusual role (Vigil).
