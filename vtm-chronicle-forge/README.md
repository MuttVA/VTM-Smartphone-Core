# VtM Chronicle Suite — Forge

A **GM-only** generator for the chronicle. Describe an SPC, a Discipline power,
a merit or flaw, or an item in plain words; an AI service writes it using your
**Chronicle Memory** as context; you preview it, revise it in plain words, and
create it as real WoD5e documents.

The design is ported from the DnD "Slate" modules (Bestiary, Essence, Memory),
merged into one module with tabs.

Requires **VtM Chronicle Suite — Core** and the **wod5e** game system.
Optional: the **Coteries** module (its domain and politics can feed the
memory, and a coterie can be chosen as the "Where" for a request) and the
**Vampire: the Masquerade 5e Compendium** (existing powers, clans and merits
get reused instead of reinvented).

## How it works

1. **Connection tab** (first time only): any OpenAI-compatible service —
   address, API key, model. **Load models** lists what the service offers;
   **Test connection** checks it. Saved only in this browser, never in the world.
   Two optional fields, **Reasoning effort** and **Thinking token budget**,
   only matter for a thinking/reasoning model behind a router that reads them
   (for example OpenRouter with a Claude model, or GPT's o-series) — leave
   both blank for anything else and nothing is sent. A thinking model shares
   ONE budget between its reasoning and its visible answer: with reasoning
   left off entirely, some models leak that reasoning into the visible reply
   instead of a separate channel, which looks exactly like "ignoring the
   requested length" from the outside; with reasoning on but no explicit
   budget, an effort level can reserve an unpredictable share of "Longest
   reply" for thinking and starve the actual answer. Setting a concrete
   **Thinking token budget** well under **Longest reply** avoids both.
2. **Memory tab**: a long, editable, GM-only summary of your chronicle. It
   lives in a GM-only journal, *VtM Chronicle Memory (GM only)*. Starter
   sections are empty prompts — nothing is invented for you. Since 0.25.0 a
   request no longer gets the whole memory: the sections ticked **Always**
   (by default *Chronicle overview* and *Rules for the AI*) go whole, and
   only the paragraphs of the other sections that bear on the request are
   added, so the memory can grow without every request growing (switch
   **Send** to *Everything* for the old behaviour). Below the sections are the
   **Lore library** (passages from your own journals) and the **Rules
   library** (entries from the Chronicle Library), and **Try a request**
   shows exactly what a request would be sent. Session recaps live apart, in
   the **Chronicle History** (since 0.26.0): **Add recap files** (PDF or
   text) or a wrapped-up session adds one; **Write the story so far** has the
   AI write a digest, and every request gets its "Where things stand now"
   plus the passages of past sessions that bear on it. See *0.25.0* and
   *0.26.0* below.
3. **Create tab**: pick what to make, describe it, optionally choose a threat
   tier / Discipline / level / coterie, and **Generate**. You get a preview
   showing every number as it will be written, with an **"Not quite right?"**
   box right there: describe a change in plain words ("make her a Ventrue",
   "cost two Rouse checks") and the whole conversation is sent back, so a
   revision keeps everything else as-is — no need to start over. For an SPC,
   **Type** is **Mortal, Ghoul, Vampire, Hunter or Werewolf** — whichever you
   pick is what gets built: the AI is told to write that type, and the finished
   actor's real `spcType` is forced to match even if a reply somehow drifts, so
   the Type you chose is always the type on the sheet. A Hunter gets Creed,
   Drive, Desperation, Danger and Edges with their Perks; a Werewolf gets
   Auspice, Tribe, Rage, Renown and Gifts — both reuse a real Perk/Gift from
   the **Hunter: the Reckoning** / **Werewolf: the Apocalypse** 5e compendiums
   (when you have them installed and active) the same way a Vampire's
   Discipline powers already reuse the VtM compendium, inventing one only when
   nothing real fits. **Upload Portrait** lets you pick an image from your own
   computer (via Foundry's own file browser, which supports a direct upload,
   not just existing Data files) to use as both the actor's portrait and its
   token art; skip it and a plain default is used instead. Then **Create**.
   Roster's pencil icon on any Forge-made actor pulls it back into Create (or
   Profile) to revise it the same way, in place — editing never clobbers a
   portrait you didn't touch this time, even if you change other things.
4. **Lore tab**: generate chronicle lore — a **location**, an **organization or
   coterie**, or a **web of relationships** — with the same describe / preview /
   revise flow. A result can become a GM-only **journal**, a compact "lorebook"
   summary saved as a new section of your **Chronicle Memory** (names and one
   clipped clause per entry/hook/secret, not the full write-up, so saving many
   of these doesn't balloon the size of every future request), and, for a
   coterie, a real **Coterie** with its Domain & Politics filled in.
5. **Hooks tab**: quick Storyteller inspiration — not a prepared document like
   Lore or Session, just 3-5 short **hooks** (a forward-looking thread),
   **encounters** (something with teeth to run right now) and **scenes** (a
   vivid moment, conflict optional), grounded in your Chronicle Memory and
   readable/runnable in under two minutes each. It reaches for an established
   NPC when that deepens an existing thread, but isn't shy about inventing a
   brand-new named character when the hook is better served by one — reusing
   the cast isn't a goal in itself. Describe what you're after or
   leave it blank for a surprise; **Give me more** adds another batch without
   losing the ones already shown, so you can pick through options rather than
   commit to one. Nothing is built or filed automatically — **Save to Memory**
   on the ones worth keeping adds a compact line as a new Memory section, so a
   hook you actually use seeds every later generation the same way a saved
   Lore entry does. If one of them deserves more than two minutes,
   **Expand into full outline** hands it straight to the Session tab as a
   fixed premise (its location, setup, complication and tie-in carried over
   so the outline builds around them instead of inventing something else) and
   starts writing immediately — the same full branching outline (secrets,
   dice pools, dialogue, an escalation ladder, exit conditions) Session
   produces from a hand-typed request.
6. **Session tab**: a co-Storyteller's session **outline**, in three stages.
   **Prep** — describe the session and **Generate** a complete, table-ready
   outline (adapted from a much larger manual GM-prep framework down to what
   one AI call can reliably produce in full):
   - A **live-session dashboard**: the exact start (place, time, who's
     present), the one-sentence central tension, what the characters can
     gain, what's at risk, an opening question to put to the players,
     3-6 essential facts to have at hand, a rough time budget, what's safe to
     cut if you're running long, and 2-3 fair stopping points.
   - **What's actually happening**, independent of the PCs: each faction or
     NPC's real goal, current action, resources, and the genuine weakness a
     clever approach could exploit.
   - **5-9 Beats**, each a full scene: a specific named **location** with a
     sensory-grounded line (never just "a room"), a **mood** tag, when the
     scene is entered and the one question it's really asking, dialogue to
     read verbatim, who's present and what they want, 4-5 branches mixing
     talk/bargain/threaten/investigate/power-use/withdrawal — each with a
     real dice pool and Difficulty wherever genuinely contested, and actual
     quoted NPC lines wherever someone speaks — a fallback if the beat is
     skipped, a secret worth knowing, clues where there's something to find,
     an escalation ladder for if it's mishandled, and what changes on success
     versus failure. Depth scales to what each beat actually needs — a
     straightforward scene doesn't get padded with clues and an escalation
     ladder it doesn't call for.
   - Full **SPC dossiers** — portrayal, appearance, voice, what they want vs.
     what they actually need, fears, leverage, and 2-3 ready lines — sized to
     how much the NPC matters; a bit-part character still just gets a name
     and a voice note.
   - A **hook register** (status: immediate / next-session / long-term),
     **pressure clocks**, and at least 2-3 **ending variants** (a success, a
     setback, a quiet beat) so the night has somewhere real to land.
   - Broader **Contingencies** for a derailment bigger than one beat (a plan
     collapsing, an NPC dying early, an alliance nobody expected).
   
   The outline is asked to weave itself into one story, not a checklist — at
   least one deliberate callback (an object, a promise, a name from an early
   beat resurfacing with new weight later). If **VtM Chronicle Suite —
   Ambiance** is active, mood tags are pulled from your own configured moods
   there, so each beat names a real one-click soundscape instead of a generic
   guess. Thin branch coverage, a script running low on secrets or concrete
   locations, a missing dashboard or ground truth, no hooks, or fewer than 2
   endings all show up as calibration warnings on the preview, the same way
   Profile flags things worth a second look. If a beat comes back with
   nothing but a title and location, that almost always means the reply was
   cut off mid-stream (a dropped connection, or a length limit the service
   didn't report) rather than the AI forgetting — a **Continue from where it
   left off** button appears in that case and asks for only the missing
   pieces (the unfinished beat, plus anything after it), instead of
   re-generating the whole outline and risking the same cutoff twice. The
   moment your last session was
   wrapped up, its recap is folded into every later Generate/Revise/"What
   happens next?"/Wrap up call automatically — no re-attaching a transcript,
   no manual reminding the AI what happened. Every one of those calls also
   **streams live**: as the reply arrives, a read-only preview builds itself
   up beat by beat (or line by line for a recap) in the same cards you'll see
   once it's done, so you're watching it get written rather than staring at a
   spinner. Preview, revise in plain words, then **Start this session** turns
   it into a GM-only journal. **Live** — during play, **Log it** freeform
   notes as things actually happen (instant, no AI call), and ask **What
   happens next?** at any point for one fast call that reads the plan,
   everything logged so far and the Chronicle Memory, and hands back the next
   beat (or several, only when the moment genuinely branches) — a quick
   tactical beat doesn't need the outline's full depth, just what that
   moment actually calls for. If a request pushes a beat long (dictating a
   whole list verbatim, say) and the reply gets cut off mid-sentence before
   finishing, a **Continue** button appears next to **Use this** — it asks
   the AI to finish just that beat rather than re-asking for the whole thing
   and risking the same cutoff again. **Wrap up** — turns the live log into a recap
   (what happened, key events, open threads, canon connections, new lore),
   and an optional **Save to Memory** adds a compact summary of it to the
   Chronicle Memory, the same "lorebook" pattern the Lore and Profile tabs
   use. **Discard session** is the other way out: when a session isn't worth
   wrapping up (a false start, a test run), it permanently deletes the
   script, live log and any recap — asks for confirmation first, same as
   deleting anything else in the Forge. The whole document is GM-only — even the read-aloud text is only
   ever performed live, never shown to players as a page. **Forge adds no
   content filtering of its own** here: the Chronicle Memory's own *Rules
   for the AI* section is where you set your table's tone and content
   boundaries (action, gore, romance, drama, horror, humor, explicit or
   mundane), and the Session tab is told to write to that, not to a generic
   default. What the connected AI service will actually produce is between
   you and that service.
7. **Co-GM tab**: a running chat, not a generate/preview/create flow — ask
   anything useful mid-session ("what would Sylas do if confronted right
   now," "remind me what a bestial failure does," "give me a quick NPC for
   this") and the reply **streams in** as plain prose, staying consistent
   with your Chronicle Memory. It's a genuine conversation: follow-up
   questions remember what you already asked, without re-sending the whole
   chronicle each time. No live table state (tokens, HP, combat) is gathered
   — this chronicle rarely uses combat, so Chronicle Memory and the
   conversation itself are context enough. Each answer carries two actions:
   **Save to Memory** files it as a new Chronicle Memory section, and **Turn
   into NPC** hands it straight to Create's SPC generator — the same handoff
   Profile's cast list already uses. **New Conversation** clears the thread
   when you want fresh context.
8. **Summarize tab**: adds a character who already exists — a PC, an
   established SPC like Mack — to the Chronicle Memory as a compact
   "Character Summary." Paste their backstory, session notes, or attach a
   file — including Foundry's own actor "Export Data" `.json` file directly,
   no need to copy anything out of it by hand first — and **Summarize**. This
   is the one generator
   in Forge that does not invent: it faithfully compresses what you actually
   gave it — concept, established relationships, the history and facts that
   matter, any secrets or hooks the material itself states — and drops export
   noise (stat-block formatting, UI labels) rather than reproducing it.
   Preview, revise in plain words, then **Add to Memory**; posting an updated
   backstory for someone already summarized offers **Update in Memory**
   instead, refreshing that one section in place rather than creating a
   duplicate. Saved as its own Memory section ("Character: Name"), toggle,
   edit or delete it any time from the Memory tab like any other section.
9. **Roster tab**: every character the Forge has a hand in — quick SPCs from
   the Create tab and full book characters from the Profile tab, together —
   every item, power and Unique Ability it has made, every **Lore** journal
   (Location, Organization/Coterie, Relationships web), and every **Session**
   script (not yet run, or wrapped up), the sheet one click away, and "make
   more" for groups of identical SPCs. **Edit** pulls a character back into
   whichever tab made it, exactly as if it had just finished generating:
   revise it in plain words and **Save changes** writes the SAME actor in
   place, rather than making a duplicate. This only works for actors the
   Forge itself made (it stores what it needs for this on the actor); an
   actor made before this feature, or by hand, has no Edit button. Editing
   replaces the actor's items wholesale from the revised result, so a
   hand-tweak made directly on one of its items afterward won't survive a
   later edit. A Lore journal not yet saved to Memory, and a wrapped-up
   Session not yet saved, each get their own **Save to Memory** button here
   too (same "lorebook" summary as their own tab's button); a Session in
   progress gets a **Resume** button that jumps to the Session tab with it
   loaded. A Coterie the Lore tab created isn't listed here, since Coteries
   already has its own dedicated management UI for that. **Delete** is one
   click away on every row — a character, an item, a power (even one filed in
   a compendium), a Lore journal, a Session script — with a confirmation
   first, since it can't be undone. Deleting a character or Session script
   that's currently open for editing (on Create, Profile or the Session tab)
   clears that reference too, so the other tab doesn't keep pointing at
   something that's gone.

## What it can make

- **SPC** (mortal, ghoul, vampire, Hunter or Werewolf): standard and
  exceptional dice pools, general difficulty, Health and Willpower; for
  vampires and ghouls, clan, generation, Blood Potency, Hunger, Humanity,
  Disciplines with named powers; for Hunters, Creed, Drive, Desperation,
  Danger and Edges with named Perks; for Werewolves, Auspice, Tribe, Rage,
  Renown and Gifts with named powers — Perks/Gifts reuse a real one from the
  Hunter: the Reckoning / Werewolf: the Apocalypse compendiums when one
  matches; merits, flaws, traits, gear; a biography, with GM-only secrets and
  hooks kept in the GM notes, never the public biography. Built as a real
  `spc` actor with embedded items, with the matching section (Disciplines,
  Edges or Gifts) switched on. Whichever Type you pick is what gets built —
  it's a hard constraint on the finished actor's real `spcType`, not just a
  hint the AI might not follow.
- **Book profile** (Profile tab): a full character in the standard of a city
  sourcebook: a complete sheet (all Attributes, Skills with specialties,
  Disciplines with named powers, Advantages with in-world sources, Flaws with
  consequences, Convictions and Touchstones, predator type) plus an entry laid
  out like a city sourcebook's: name, Epitaph, Quote, Clan; Mortal Days and
  Kindred Nights (each with a subtitle); Plots and Schemes; Domain and Haven;
  Thralls and Tools; Kindred Relationships (one bullet may group several
  people, each with a stance, e.g. "(Mawla 3, Wary)"); Mask and Mien (two
  bullets); Whispers; then a lean stat block in the book's order (Sire,
  Embraced with the birth year, Ambition, Convictions, Touchstones, Humanity,
  Generation, Blood Potency, Attributes, Secondary Attributes, Skills with
  specialties, Disciplines as dots) and an optional Storyteller **Note**.
  Predator type, Desire, power names, Merits and Flaws, gear, dice pools, the
  whisper truth ledger and the rest sit in the separate Storyteller Utility
  block, so **Copy book text** is manuscript-ready.
  **Importance** sets the length, the way a sourcebook gives its ruler the
  longest entry: **Prince or Archon** ~2,600-3,000 words of prose (5-7
  schemes, 4-6 relationship bullets, 4-5 whispers), **Major** (Primogen,
  Sheriff, faction head) ~2,000-2,500, **Notable** ~1,600-1,900 and **Minor**
  ~1,300-1,500; the stat block adds about 200 more on the page. Each tier
  gives every section its own word budget (tunable in `spec-profile.js`'s
  `PROFILE_TIERS`), and Tighten to length uses the same targets. Cast members
  marked major open as Major, minor ones as Minor; the Register's **To
  create** list has a **Full profile** button that opens as Notable.
  **Click to edit stats.** Every value in the stat block is clickable: change
  one Attribute, a Skill and its specialties ("3 (Grappling)", 0 removes it),
  a Discipline's dots (or add one), Generation, Blood Potency, Humanity, Sire,
  dates or Ambition, and only that changes; no AI call. Health and Willpower
  follow from the Attributes, the checks re-run, and later AI revisions are
  told about the edit.
  Vampires (and Thin-Bloods, at Blood
  Potency 0), ghouls, mortals, Hunters and Werewolves are all built as their
  own real actor type (`vampire` / `ghoul` / `mortal` / `hunter` / `werewolf`
  — unlike the SPC's single `spc` type with an internal splat flag, a full
  profile becomes the genuine dedicated document), because only those sheets
  hold Attributes, Skills and Touchstones. A Hunter or Werewolf profile gets
  the same mechanics as their SPC (Creed/Drive/Desperation/Danger/Edges, or
  Auspice/Tribe/Rage/Renown/Gifts) — and because they're a real actor type
  here, not an `spc`, a matched Creed or Tribe from the compendiums is
  embedded as a genuine item too, not just flavor text. **Two AI calls** per
  profile: the sheet first, then the prose
  written against it as locked data, so the text cannot contradict the numbers.
  If the prose fails, the sheet is kept and only the prose is retried. Health
  and Willpower are computed by the module (Stamina + 3; Composure +
  Resolve), and warnings flag the things your rules care about: too many
  high traits or 5s for the chosen **Power tier**, Discipline dots (total and
  per-Discipline) outside that tier's targets, a reused name or surname, an
  Advantage rated in the prose that the sheet doesn't have, thin prose,
  missing canon connections.
  **Power tier.** A dropdown — Weak, Average, Strong, Deadly — controlling
  exactly how many Attributes land at each rating (all four presets sum to
  9, e.g. Strong is one 5, one 4, three 3s, two 2s, two 1s), roughly how many
  Skills get rated and how many of those hit 5, and the total Discipline
  dots plus the highest any single Discipline should reach. It's independent
  of Age Class — a fledgling can be built dangerous, an elder can be built
  weak — and the same Forge-original-approximation philosophy as the Create
  tab's Threat tier, tunable in `spec-sheet.js`'s `POWER_TIERS` if your table
  wants different numbers. The AI is given the exact counts to hit (not a
  vague "mostly low" impression), and the same numbers are what the
  calibration warnings check the result against. The full profile and the Storyteller
  Utility block go into the actor's GM-only notes; the biography and
  appearance that players can see carry only the epitaph, quote, publicly
  known facts and Mien. A two-page journal (Book Profile plus a hidden
  Storyteller Utility page) and **Copy book text** (Markdown, with or without
  the utility block) are one click away. **Upload Portrait**, next to the
  name, works the same way as Create's — your own image becomes the actor's
  portrait and token art, or skip it for the default.
  **Revising is surgical.** When you ask for a change, the AI is asked for
  only the fields that change, and those are merged into what it already
  wrote: a tweak to one relationship costs a small reply, and everything else
  stays word-for-word. "Let the Forge decide" checks the sheet first (prose-only
  requests leave the mechanics alone), then updates only the affected parts of
  the profile; the note under the form tells you exactly what was touched.
  **Tighten to length.** The AI is told a word count to aim for per section as
  it writes, but a model can still run long — often not because any one
  section is bloated, but because a book-accurate profile legitimately has
  many of them (a Prince-tier character's 8 schemes and 6 relationships add
  up even when each one is reasonable on its own). A **Tighten to length**
  button appears whenever the profile's real total is over target (it's
  invisible otherwise): it scales every sizeable field down by the same
  ratio needed to bring the whole profile to the middle of the target range,
  and asks the AI to shorten exactly those fields by exactly that much —
  preserving every named fact, canon tie, new-lore label and the whisper
  truth-ledger. A compression pass on real, already-written text, not a
  second guess at a word count from a blank page. **This now runs
  automatically** right after any fresh profile write or revision, before you
  ever see the result — an over-length field's only fate used to be
  normalizeProfile's own hard per-field cap: a clean word-boundary cut, but
  still a real sentence stopping cold mid-thought and moving straight to the
  next heading. The manual button still appears if the automatic pass didn't
  fully close the gap (or failed — a failed auto-tighten never blocks the
  profile itself, it just leaves the button available to retry), so nothing
  is lost by it running quietly first.
  **The cast chain.** A profile lists every named person it invented (sire,
  Touchstones, thralls, rivals). Each gets a **Full profile** or **Quick SPC**
  button, with the type adjustable. What the source profile already says
  about them (relationship, schemes, rumors, being the sire) is passed along
  so they agree with it. The draft you were on is set aside, not lost, and can
  be resumed; people who already exist as actors are ticked off. **Save to
  Memory** adds a compact "lorebook" summary of a finished profile to the
  Chronicle Memory: not just names and titles, but one clipped line of the
  actual substance behind each relationship, scheme and whisper (who Rosa
  actually is to her, what the Landlord Problem actually is, what a whisper's
  truth actually is) — usually well under a fifth the size of the full
  profile — so later generations can build on it without every saved profile
  bloating the size (and cost) of every future request. The actor and journal
  still hold the full text.
- **Power**: a Discipline power written in your OWN compendium's convention —
  a Description line, plain rules text, then Amalgam / Prerequisite / Type /
  Tag / Range & Targets / Conditions / Risk / Cost / Test / Resistance Roll /
  Duration, no rollable dice pool (rolled off the Test line instead, exactly
  like the rest of that library). Type is always one of your four (Ability,
  Reflexive, Upgrade, Ritual) and Tag is always Physical/Mental/Spiritual —
  nothing else is real, so the AI can't drift onto an invented category. A
  Test's difficulty is always given when there's a pool to roll; a Resistance
  Roll says plainly whether ordinary mortals, and Enhanced Mortals (ghouls,
  Thin-Bloods, flesh creations, zombies, kinfolk and the like), can resist at
  all.
- **Unique Power**: the same, but tied to no Discipline — a rare, homebrewed,
  usually once-per-day ability with a major effect, held by especially
  significant Storyteller characters and player characters.
- **Merit / Flaw / Background / Boon**, and **Gear** (weapon, armor, gear).
- Any of them can carry flat dice modifiers, using WoD5e's own situational-
  modifier mechanism, so they apply from the character's own sheet.

**Powers file themselves into your own compendium.** If a world compendium
named "Disciplines Redux" is installed, every new power or Unique Power is
created there instead of the world's plain item folder — a Discipline power
goes under a `<Discipline> > Level <N>` folder (created if it doesn't exist
yet, reusing what's already there), a Unique Power goes into "Unique
Abilities". Existing lookups (reusing a real power/merit/gear instead of
inventing a duplicate) also prefer that compendium over the stock community
one. With no such compendium installed, powers fall back to the same "Forge"
item folder everything else uses. Everything else (merits, flaws,
backgrounds, boons, gear) always goes to the "Forge" item folder.

**Some merits/backgrounds/boons can grant a Discipline or power outright.**
This is rare — a Thin-Blood formula merit, a Loresheet-style grant, a
homebrew Unique-Ability background — so the AI is told to only set it when a
merit/background/boon is EXPLICITLY meant to hand the owner a Discipline dot,
a specific named power, or a Unique Power. The preview shows "Grants when
placed on a sheet" so this is never a surprise. When such an item is embedded
on ANY actor's sheet — by Forge's own "add to actor", or by an ordinary drag
from a compendium or the items sidebar, GM or player — the grant applies
automatically: the Discipline's dots are raised to at least the granted
amount (never lowered) and the power is copied in if it isn't already there.
**Removing the granting item does not take it back** — that stays your call.

**Lore journals keep secrets separate.** A generated journal has a public page
and a second "GM Secrets" page (secrets, hooks, secret ties) that stays hidden
even if you later share the journal with players. Journals go in a *Forge Lore*
folder and are GM-only by default.

**Existing entries are reused.** When the AI names a power, merit, clan or
piece of gear that already exists in your world or a compendium, the real
entry is copied; only genuinely new things are generated. The preview marks
each one (a green tick with where it was found, or a star for "new").

The Chronicle Memory always wins over the Forge's built-in defaults: put your
canon precedence, hard current-state locks and calibration numbers in the
*Rules for the AI* section. Book profiles are long, so if a reply is cut off,
raise **Longest reply** in the Connection tab.

**Attach reference material.** Every generator (Create, Profile, Session, Lore,
Summarize) has an "Attach a PDF, text, JSON or image file for reference"
control. A PDF, text or JSON file has its text pulled out in your browser —
using Foundry's own bundled pdf.js for a PDF, so nothing extra is downloaded —
and sent to the AI as reference material, exactly like the Chronicle Memory;
this always works, whatever model you use, though a scanned/image-only PDF has
no real text to extract. JSON is read as plain text; a Foundry actor's own
"Export Data" file is exactly this, and works well on the Summarize tab
without needing to manually copy anything out of it first — the AI is told to
mine an export for the substance (bio, concept, established facts) and ignore
the internals (ids, ownership, sort keys) rather than reproduce them. An image
is sent to the AI directly, which only helps if your connected model actually
accepts images (most current chat models do); the chip for an image says so,
since whether your specific OpenAI-compatible router passes images through
isn't something the Forge can know in advance. Either way, this only feeds
description — the Forge doesn't generate portraits itself; see `portraitPrompt`
and `tokenPrompt` in a book profile for that.

## Tuning

The threat-tier benchmarks (typical pools, Health, Willpower per tier) are in
`scripts/spec-spc.js` (`TIER_GUIDE`). They are approximations of V5's
Storyteller guidance, not quotes from the book — edit the ranges to match your
table, and/or put house rules in the *Rules for the AI* memory section.

## Notes

- The service must allow requests from a web page (CORS). Hosted services
  usually do. For a local service, switch its CORS setting on.
- Only the GM's browser ever reads the memory; players never receive it.
- The Forge can use this world's existing Disciplines but cannot create a new
  one (those are world settings). A power whose Discipline it can't place is
  flagged in the preview and needs a Discipline chosen before it is created.
- A generated character is a starting point: you are the final word on balance.
- For testing without spending a request, from the console:
  `game.modules.get('vtm-chronicle-forge').api.createFromSpec('spc', { name: 'Thug', spcType: 'mortal', tier: 'minor' })`

## 0.25.0 (2026-11-16): send what bears on the request

Phase 1 of bringing the Forge up to the Ashenfell Athenaeum's standard: the
memory and the libraries behind every generator. **Not yet tried in Foundry.**

- **Lean memory.** Each section has an **Always** tick. A request gets the
  Always sections whole, then the paragraphs of the other sections that
  share the most, and the rarest, words with it (BM25 ranking, the same
  method as the DnD Slate Memory), up to 12,000 characters (changeable), in
  their written order under their titles. The AI is told which other topics
  the memory covers, so it doesn't invent around them. What a request is
  "about" is the GM's words plus what names the subject: the SPC type and
  tier, the Discipline and level, the Lore kind, the chosen coterie.
- **The old cut is gone.** Before, every section was joined and the text cut
  at the Limit from the end, so once the memory passed 80,000 characters the
  newest recaps and the Coteries domains were the first things dropped,
  silently. Now (also in *Everything* mode, and for other modules calling
  `api.getContext()`) whole sections are sent in order, Always first, and
  any that don't fit are named, never cut partway.
- **Lore library.** Every journal of 1,500 characters or more, plus the
  Forge's own Lore journals, book profiles and wrapped-up sessions, is
  searched for the passages that bear on a request (default 5 passages,
  6,000 characters). Sessions not yet run and the other suite modules' own
  records are never sent. Untick any journal, or tick a short one, in the
  Memory tab.
- **Rules library.** With the Chronicle Library module on, the entries of its
  compendiums (Disciplines, merits and flaws, clans, predator types, gear,
  the rules reference) that bear on a request are sent as calibration
  (default 3 entries, 3,500 characters), so a new level 3 power is written
  next to real level 3 powers and the Co-GM answers rules questions from
  your reference. An entry named in the request ("Mesmerize") is ranked
  first. The AI is told never to copy their wording or reuse their names.
  The text is read in the GM's browser only.
- **Co-GM.** The first question carries the world as before; every later
  question now also carries the memory, journal and rules passages that
  newly bear on it (never one already sent in that conversation).
- **Prompt caching and a cost line.** With a Claude model (by name, directly
  or through OpenRouter), the system message, the first message (the
  chronicle's context) and the conversation so far are marked for caching,
  so a revision or a Co-GM follow-up reuses them. A streamed request asks
  for the token count. A line under every tab shows what the last request
  was sent from and "Sent 14,200 tokens (9,800 from cache), received 3,100"
  (and the cost, when the service reports it). A service that refuses the
  marks or the count is asked once more without them, and not sent them
  again that session.
- Files: `scripts/retrieval.js` (ranking, pure), `scripts/libraries.js`,
  `scripts/context.js`, `styles/forge-memory.css`; `memory.js`, `ai.js`,
  `prompts.js` and every tab's request changed.
- Checks: `node tests/forge-memory-test.mjs [Chronicle Library data folder]`
  (44 checks; with the data folder, real rules entries are found for four
  sample requests) and `node tests/forge-memory-world-test.mjs` (15 checks
  against stand-in journals). The Memory tab was drawn in headless Chrome
  with stand-in journals. **Not checked:** a real request to a real model,
  whether your service accepts the cache marks, and how long the Rules
  library takes to read the first time in Foundry (it reads the
  compendiums once per session, in the background of the first request).

## 0.26.0 (2026-11-16): the Chronicle History and the story so far

Phase 1, part 2. **Not yet tried in Foundry.**

- **Recaps live apart from the memory**, in a new GM-only journal, *VtM
  Chronicle History (GM only)*: one page per session, in the order they
  happened (arrows to reorder, a tick to leave one out). **Add recap files**
  (in the Memory tab's Chronicle History panel) adds one page per file, in
  filename order; a file with the same name as a recap already there
  replaces it. The Session tab's wrap-up button is now **Save to the
  Chronicle History** and saves the whole recap (before, a compact card went
  into the memory); the Roster's button does the same.
- **Recaps you added to the memory before** stay where they are and keep
  working. Each non-starter section has a new book button, **Move to the
  Chronicle History**, which moves it over as the latest session.
- **The story so far.** **Write the story so far** has the AI read each
  recap into short notes, tell the story in stretches of a few sessions
  (no request carries more than 9,000 characters of notes), and then write
  "Where things stand now": the coterie, the people who matter, debts and
  boons, open threads, dangers. It is saved as the journal's first page and
  can be edited by hand. **Update the story so far** reads only the recaps
  that are new or changed since; a failure partway keeps the notes already
  written, so trying again resumes. The panel says when sessions are not in
  the story yet.
- **Every request** (every tab, and the Co-GM's first question) is sent
  "Where things stand now" whole, then the most recent stretches that fit
  (8,000 characters by default; what is left out is named), and the
  passages of past recaps that bear on it (default 4 passages, 6,000
  characters). Co-GM follow-ups get past-session passages they haven't had
  yet. The history is never also sent through the Lore library.
- Files: `scripts/history.js`, `scripts/digest.js` (pure); `memory.js`,
  `prompts.js`, `context.js`, `build-session.js`, `spec-session.js`,
  `session-tab.js`, `roster-tab.js`, `forge-app.js`, `styles/forge-memory.css`.
- Checks: `node tests/forge-history-test.mjs` (22 checks: stretches and
  fitting; with stand-in journals and a stand-in AI service, a first digest
  is 2 notes + 1 stretch + 1 "Where things stand now", an update re-reads
  only the new recap, requests get the story and the passages, Move to the
  Chronicle History and the wrap-up save work). The 0.25.0 checks still
  pass. The panel was drawn in headless Chrome. **Not checked:** the digest
  written by a real model, and the panel in Foundry.


## 0.27.0 (2026-11-16): the cast of the chronicle

Phase 2. **Not yet tried in Foundry.**

- **The cast index.** Everyone with a story among your actors (anything the
  Forge made, any actor with a biography or GM notes, and the players'
  characters) is one line: name, what they are (concept, clan, sect),
  where (the place the Forge made them for, else their coterie in the
  Coteries module, else a Forge lore journal that lists them among a
  location's People or an organization's Members), and how they stand with
  the coterie (set in the Cast panel, else the token's disposition: friendly
  is an ally, hostile an enemy). Numbered copies, nameless stat blocks and
  group actors are left out.
- **Every request** gets the people it bears on: those it names (a full
  name, or a distinctive first or last name), those of a place or coterie it
  names (the chosen coterie's text counts), and for the Co-GM those with a
  token on the scene you're looking at; at most 16. Each named one comes with
  up to 2,200 characters of their own sheet (ambition, desire, sire, ties,
  biography, GM notes and secrets), the passages that bear on the request;
  the others a short paragraph; 8,000 characters in all. Everyone else goes
  as names only (1,500 characters), so a new character is never a near-copy
  or a reused name. Co-GM follow-ups get only the people not sent yet.
- **The Cast journal**, *VtM Chronicle Cast (GM only)*: one page per place
  or coterie, each person linked to their sheet with a card (who, wants,
  ties, secret, hook). Rebuilt by the active GM a few seconds after an actor
  or Forge lore journal changes (never for health or Hunger). It is a view of
  the sheets: edit a sheet, not the page. It is never sent to the AI.
- **Memory tab, Cast panel**: switch it off, set how many people and how
  much of their sheets a request carries, and for each person set Where,
  their stance, or leave them out. "Try a request" now shows the story so
  far, past-session passages and the cast too.
- Files: `scripts/world-cast.js` (pure), `scripts/cast-world.js`;
  `memory.js`, `context.js`, `prompts.js`, `libraries.js`, `cogm-tab.js`,
  `forge.js`, `forge-app.js`, `styles/forge-memory.css`. The API gains
  `cast()` and `rebuildCastJournal()`.
- Checks: `node tests/forge-cast-test.mjs` (42 checks: who is in the cast,
  what a request gets, follow-ups, budgets, the journal's pages, the world
  read with stand-in actors and coteries, the GM's Where and stance). The
  earlier checks still pass. The panel was drawn in headless Chrome.
  **Not checked:** in Foundry, and with a real model.

## 0.28.0 (2026-11-16): the Register of organizations and the boons ledger

Phase 3. **Not yet tried in Foundry.**

- **A new Register tab.** Left: the chronicle's organizations in groups
  (Sects and courts, Clans and bloodlines, Coteries and gangs, Cults and
  faiths, Hunters and agencies, Mortal powers, Other), each with a standing
  pip and its clock, a search, and **Could be adopted**: the organizations
  and coteries you made in the Lore tab and the Coteries module's coteries
  (Adopt, or Adopt all). Right: the dossier of the one chosen. Every field is
  saved as you change it: name, group, what they are, other names;
  **standing with the coterie** on a seven-step track (Hunted, Hostile, Cold,
  Unknown, Noticed, Trusted, Sworn); what they want, the face they show, a
  secret (GM only, never sent); **their next move**, a clock of 4, 6 or 8
  segments with Advance and Reset (a full clock "comes due"); places and
  holdings; **ties** to others (Ally, Friend, Pact, Wary, Rival, At war);
  **people** with their ranks (anyone in the cast whose place or coterie is
  one of its names, anyone its lore journal lists among its Members, and
  anyone you add; take someone out with the cross); its boons; notes.
  **Make a member** opens the Create tab with the request started.
- **The boons ledger** (the tab's second view): who owes whom (a person, a
  coterie or an organization), the weight (Trivial, Minor, Major, Blood,
  Life), for what, and whether it is owed, called in, paid or broken.
- **Every request** is told every organization's name (so new things reuse
  them exactly), the records of the ones it bears on (it names them, or a
  person the cast sent belongs to them, or it names a place they hold; at
  most 6, each cut to 700 characters), with standing, next move, ties and
  people, and the boons owed or called in between anyone it names, the
  people the cast sent and those organizations (at most 12). Secrets are
  never sent. Co-GM follow-ups get only what is new.
- **Where it lives:** the GM-only journal *VtM Chronicle Register (GM
  only)*: one page per organization (the record in its flags, and a readable
  page kept in step) and a *Boons ledger* page. Nothing is written until you
  adopt or add something. It is never sent through the Lore library.
- Files: `scripts/register.js` (pure), `scripts/register-world.js`,
  `scripts/register-tab.js`; `memory.js`, `context.js`, `prompts.js`,
  `libraries.js`, `forge-app.js`, `styles/forge-memory.css` (the tab bar now
  wraps).
- Checks: `node tests/forge-register-test.mjs` (49 checks: records, adopting
  from a lore journal and from the Coteries module, people, boons, what a
  request gets, follow-ups, the pages, saving with stand-in journals). The
  earlier checks still pass. The tab and the ledger were drawn in headless
  Chrome. **Not checked:** in Foundry, and with a real model.

## 0.29.0 (2026-11-16): story threads, pressures, and recaps that propose

Phase 4. **Not yet tried in Foundry.**

- **Story threads** in the Register tab's new **Threads** view: the
  chronicle's open questions, each with a status (Open, Dormant: kept for
  later, Resolved), where it stands, and who and what it involves. Kept in
  the Register journal (a *Story threads* page kept in step).
- **Every request** gets the open threads (the 12 most recently changed)
  and the dormant ones that bear on it (at most 6, marked "not in play yet:
  plant a small sign where it fits; never bring one to a head"). Resolved
  threads are not sent. Co-GM follow-ups get only the ones not sent yet.
- **Pressures**, for the Co-GM (every message) and the Session tab: each
  organization whose next move is one step from due or due ("COMES DUE
  now"), and each boon that has been called in. The Threads view shows them
  under "Pressing now".
- **The recap proposes; nothing changes until you tick it.** Wrapping up a
  session now tells the AI the threads, where each organization stands and
  the boons in play, and asks what this session changed: new and changed
  threads; an organization's standing (one step at most) and its next move
  (one segment); new boons and boons called in, paid or broken; a line for a
  person. Under the recap, **What this session changed, proposed** lists
  each with a box (all unticked) and why. **Apply the ticked changes**
  writes them (threads and boons to the Register, standing and clocks to the
  organization, a dated line at the end of the person's GM notes) and says
  what it did; **Dismiss the rest** clears the others. Proposals are only
  made for organizations you have and people in the cast.
- **The Hooks tab** has **Keep as a thread** on each hook, encounter or
  scene: a dormant thread in the Register.
- Files: `scripts/threads.js` (pure); `register-world.js`, `register-tab.js`,
  `memory.js`, `context.js`, `prompts.js`, `prompts-session.js`,
  `spec-session.js`, `session-tab.js`, `cogm-tab.js`, `encounter-tab.js`,
  `forge-app.js`, `styles/forge-memory.css`.
- Checks: `node tests/forge-threads-test.mjs` (33 checks: what a request
  gets, pressures, the recap's standing block and prompt, the proposals,
  applying them to stand-in journals and an actor). The earlier checks still
  pass. The Threads view was drawn in headless Chrome. **Not checked:** in
  Foundry, and the proposals a real model writes.

## 0.30.0 (2026-11-16): a Co-GM that sees the table

Phase 5. **Not yet tried in Foundry.**

- **The Co-GM now knows what is happening at the table**, read fresh with
  every question: the chronicle's date and hour (the Calendar), the weather
  (Weather), the mood the Ambiance is playing, the scene and who is on the
  map, what is on Mind's Theater's stage (backdrop, who is shown, who is in
  the spotlight, the caption and the scene title), the Masquerade heat and
  open threats on the chosen coterie's domain (Coteries), the players'
  characters (Hunger, Health and Willpower damage, Impaired, Humanity and
  stains, Blood Potency), the fight (round, whose turn, who is down), the
  last 8 lines of chat and rolls, and tonight's live log from the Session
  tab. The first question sends it all; each later one sends only the parts
  that changed (and says when one ended, such as the fight).
- **What the Co-GM sees at the table**, a fold-out in the Co-GM tab, shows
  exactly that text and has a box for each part (the night, the coterie, the
  fight, the chat, tonight so far).
- **The Co-GM is told to use it**: the hour and weather, who is in the
  spotlight, the characters by name, Hunger 3 and up as the Beast at the
  door, and to put anything meant to be read aloud on lines starting with
  "> ". It never changes a sheet; it suggests.
- **The Session tab's "what happens next?"** gets the same table (its live
  log already goes in its own block).
- Any module that isn't installed or active simply leaves its part out.
  Nightfeed is not installed in this world, so it isn't read.
- Files: `scripts/table.js` (pure), `scripts/table-world.js`; `cogm-tab.js`,
  `prompts-cogm.js`, `session-tab.js`, `styles/forge-memory.css`.
- Checks: `node tests/forge-table-test.mjs` (29 checks: the words for each
  part, parts switched off, only what changed, chat and roll lines, the
  snapshot from stand-in Calendar, Weather, Ambiance, Mind's Theater,
  Coteries, actors, combat and chat, missing modules). The earlier checks
  still pass. **Not checked:** in Foundry, and with a real model.

## 0.31.0 (2026-11-17): creation polish

Phase 6. **Not yet tried in Foundry.**

- **Revisions send only what changes.** In the Create tab (SPCs) and the Lore
  tab, Revise now asks the AI for just the fields that change and merges them
  into what is on screen, so a small fix costs a small reply and nothing else
  moves. The status line says which fields changed. The conversation no
  longer grows with every revision: it is the first request plus the current
  draft. Items (powers, merits, gear) are short, so they are still rewritten
  whole. If the draft can't be read back, the old whole rewrite is used.
- **Depth for SPCs**: Quick sketch (a sentence or two per field, someone you
  need at the table in a minute), Standard, or Detailed (a backstory with a
  turning point, voice, wants and fears, ties to named people, a secret and
  three hooks).
- **Deepen** in the Lore tab: a second pass that adds to a piece and keeps
  everything written. A location gets its areas or rooms, more people, rumors
  (a new list, some of it wrong), weaknesses and another secret; an
  organization gets more members, its fractures, current moves, resources and
  a secret; a web of relationships gets more ties and tensions.
- **Powers measured against real ones.** With a Discipline and a level
  chosen, a new power's request carries up to three real powers of that
  Discipline and level from the Chronicle Library, to match their reach,
  cost, pool and duration (never their wording or names). The Create tab says
  which ones it used. Without the Chronicle Library nothing changes.
- **Near-duplicate names.** A new SPC or lore piece warns when its name is
  already taken, or one letter off (two for a long name), by an actor, an
  organization in the Register, a Forge lore journal or a coterie. A leading
  "The" does not hide a clash.
- **To create**, a new Register view: everyone your Forge lore names (People,
  Members, both ends of every tie), your session prep names, and your recaps
  propose, who has no actor yet, most mentioned first. Create opens the
  Create tab with what is known about them (not sent yet, so you can pick the
  type and threat); Set aside leaves someone off the list (kept on the
  Register journal), and Bring them back undoes it. Crowds and roles ("the
  regulars", "The Sheriff") are left out, and a first name alone counts as
  had when an actor has it.
- Files: `scripts/polish.js` (pure), `scripts/polish-world.js`;
  `create-tab.js`, `lore-tab.js`, `register-tab.js`, `register-world.js`,
  `prompts.js`, `spec-lore.js`, `styles/forge-memory.css`.
- Checks: `node tests/forge-polish-test.mjs` (43 checks: the patch ask,
  merging, empty patches, the compact conversation, depth and Deepen asks,
  rumors kept, calibration picks with and without level folders, the
  calibration block's place, name clashes, the people queue and its sources
  from stand-in lore, session and recap journals, set aside and back). The
  earlier checks still pass. **Not checked:** in Foundry, and with a real
  model.

## 0.32.0 (2026-11-17): the health check and prompt snapshots

Phase 7, the last of the plan. **Not yet tried in Foundry.**

- **Health check**, a new fold-out at the top of the Memory tab. It looks
  at everything the Forge keeps and lists, worst first, what has gone
  stale or loose, and which tab fixes it:
  - problems: no AI connection, an empty Chronicle Memory, Register
    members whose actor was deleted;
  - to bring up to date: an organization whose next move has come due,
    a story so far that is missing sessions (or not written yet), a session
    that was played but never wrapped up, a recap not saved to the History;
  - suggestions: the Chronicle Library off or missing, no journals in the
    Lore library, cast with no place, organizations with nobody in them or
    no next move, lore that could be adopted into the Register, boons that
    name someone who is neither an actor nor an organization, recap
    proposals not yet decided, people still to create, open threads with no
    word on where they stand, and more than 15 open threads.
  It is read fresh each time the tab is drawn (and with Check again), and
  checking changes nothing.
- **Prompt snapshots** (for whoever changes the Forge):
  `node tests/forge-prompt-snapshot-test.mjs` builds every prompt the Forge
  sends (36 of them: system prompts and requests for SPCs, items, lore,
  the Co-GM, encounters, book profiles, sessions, recaps and summaries)
  from a small made-up chronicle and compares each with its saved copy in
  `tests/snapshots/forge/`. A change fails and shows the first line that
  differs; when it is meant, run it with `--update` and commit the new
  copies with the change. The copies hold only the Forge's own prompt text
  and the made-up chronicle.
- Files: `scripts/health.js` (pure), `scripts/health-world.js`;
  `memory.js`, `styles/forge-memory.css`; `tests/forge-health-test.mjs`,
  `tests/forge-prompt-snapshot-test.mjs`, `tests/snapshots/forge/`.
- Checks: `node tests/forge-health-test.mjs` (18 checks: each finding, the
  order, the summary line, all-well, and the world check on a bare stand-in
  world). The earlier checks still pass. **Not checked:** in Foundry.

## 0.33.0 (2026-11-18): Las Vegas by Night

- **The chronicle's city is a setting now**, in the Connection tab, saved
  for the whole world and **Las Vegas** by default (the prompts said Miami
  before). The encounter, lore and book-profile prompts use it for places,
  geography, climate and the city's rumor mill; the profile prompt no longer
  talks about humidity, storms and palm trees. The example text in the
  Create, Lore and Book Profile tabs is set in Las Vegas.
- The Ambiance jukebox's first preset is now "Neon Nights — 90s Vegas
  Synthwave" (same preset, same tracks; only its name changed).
- Checks: `node tests/forge-city-test.mjs` (6 checks: Las Vegas by default,
  no Miami left, the setting wins, a blank falls back). The prompt snapshots
  were updated for the new wording. **Not checked:** in Foundry.

## 0.34.0 (2026-11-18): the suite's shared look

- The Forge now wears Chronicle UI, the look every suite module shares
  (needs VtM Chronicle Suite Core 0.3+; without Core it looks as before):
  the glass window frame with a Cinzel title, pill tabs, glass cards with a
  thin accent edge, small caps labels, the suite's buttons (Generate, Ask
  and the other main actions glow in the player's accent), a segmented
  SPC / Power / Merit switch, and the suite's fields and notices.
- The old gold follows the player's Accent setting, like the rest of the
  suite. Change it per player in Core's settings.
- Fix: the Connection tab threw "chronicleCity is not defined" in 0.33.0
  and drew nothing; the missing import is back.
- Checks: rendered every tab in a headless browser with Foundry stubbed.
  **Not checked:** in Foundry.

## 0.34.1 (2026-11-18): the AI hookup for the rest of the suite

- Fix: `ask`, `isConfigured` and `upsertSection` (below) were documented but
  missing from the live Forge, so Nightfeed's AI writing (city posts, fan
  comments, DMs, brand deals, exposure posts, Memory sync) was quietly off.
  They are back.
- New `addRecap({ title, text })`: puts a session recap into the Chronicle
  History. The Night Desk's **Dawn** saves each night's recap there, so the
  AI remembers what happened.
- **Not checked:** in Foundry.

## 0.35.0 (2026-11-18): one-line SPCs for the Night Desk

- `api.quickSpc({ request, spcType, tier, depth, stance, place, qty })` builds an SPC from one line through the same path as the Create tab (Chronicle Memory and Cast as context, the SPC prompt, the same builder), with no preview step. Depth defaults to a quick sketch. A stance (`ally`, `friendly`, `neutral`, `wary`, `rival`, `enemy`) is set on the Cast and on the token's disposition. Returns `{ actor, copies }`. The Night Desk's Quick NPC box uses it.

## For other modules

`game.modules.get('vtm-chronicle-forge').api` also offers, GM-only:

- `isConfigured()`: whether this browser has an AI connection set up.
- `ask(prompt, { system, json, temperature, withMemory, timeout })`: one
  request through the Forge connection, with the Chronicle Memory as
  context unless `withMemory: false`. With `json: true` the reply comes
  back as a parsed object. Nightfeed uses this for city posts and fan
  comments.
- `upsertSection(title, text)`: adds a Chronicle Memory section with that
  title, or replaces the text of the existing one.
- `addRecap({ title, text, source })` (0.34.1): adds a recap to the
  Chronicle History, or replaces the one with the same title.


## 0.36.0 (2026-11-18): the Co-GM tab opens the Co-Storyteller

With the new **Co-Storyteller** module (vtm-chronicle-costoryteller) turned on, the Co-GM tab is renamed Co-Storyteller and opens its workspace window instead of the old chat: saved conversations, an editable persona, Quick/Normal/Deep depth, a reference library, tools to look things up, and cards you approve for every change. With that module off, the old Co-GM chat is still here, unchanged. Nothing else in the Forge changed; the Co-Storyteller uses the Forge's connection, Memory, Cast, Register, threads, History and libraries directly.

## 0.37.0 (2026-11-18): run sheets from the Co-Storyteller

The Co-Storyteller's Prep tab (Co-Storyteller 0.3.0) writes its run sheets as ordinary Forge session journals, so they show up under Resume in the Session tab and run live like any other session. Two small additions make that work: `api.openSession(journalId)` opens the Session tab on a given session journal, and the session schema and tone note in `prompts-session.js` are now exported so the Co-Storyteller asks for the same shape the Session tab already runs. Nothing else changed.

## 0.38.0 (2026-11-19): real names from Fantasy Name Generators

Characters made in **Book Profile** and in the **Create** tab (SPCs) can now get real names from the
**Real Names** pages of [Fantasy Name Generators](https://www.fantasynamegenerators.com/#realNames),
through the same **Name Bridge** the Ashenfell Athenaeum uses (`ashenfell-modules/tools/namebridge`,
"Start Name Bridge.cmd", with the Ashenfell Names extension in Chrome). The bridge and the extension
need no change: the Forge only asks them for different pages.

- Before the AI writes a character, the Forge takes a few unused names: one man's and one woman's from
  every page in the mix, for the character to choose from (the AI must use one exactly), and six more
  (three for an SPC) for the other people the entry names (a sire, Touchstones, retainers, the cast).
- The names that end up in the draft are recorded and never offered again; the rest go back into stock.
  A name an actor in the world already has is never offered.
- A character the request already names (a cast member, a Register person, "a bouncer named Tony
  Reyes") keeps that name; only their people get real names.
- If the bridge is not running, the AI names the character itself as before, and a one-line note says why.
- Setup, in the **Connection** tab, **Real names**: paste the bridge's token, **Test real names** (the
  first test that works switches it on). The **name mix** is one Real Names page and its share per
  line; the default for Las Vegas is `english-names.php 60` (English (American)), `hispanic-names.php 25`,
  `african-american-names.php 15`. The token stays in this browser; the mix and the stock are the world's.
- The first character after setup visits each page once (the bridge waits about 12 s between new
  pages), so it takes up to a minute longer; after that names come from the stock.

Files: `scripts/names.js` (new), `forge.js`, `forge-app.js`, `profile-tab.js`, `create-tab.js`,
`prompts.js`, `prompts-profile.js`. Tests: `tests/forge-names-test.mjs` (Node, with stand-ins for
Foundry and the bridge). Not yet tried in Foundry.

## 0.38.1 (2026-11-20): real names that match the character's ethnicity

Real names now come from **any page of the Real Names section** (all 230), chosen per character instead
of a fixed mix. Before the names are fetched, one small AI call reads the request and picks the page that
matches the character's ethnicity, nationality or heritage (a Korean-American dealer: Korean; a Cuban
exile: Hispanic), or their era for someone Embraced long ago (an 1880s miner: Old West or Victorian), plus
a second page for mixed heritage, and the pages for the people around them (family shares the character's
heritage; a Las Vegas contact need not). When the request does not say, it picks what is plausible in the
city and varies it. The note under the draft says where the names came from.

- The character's options: three names of their gender from their page (two of each when not said), one
  more from a second heritage.
- Pages with a single list for everyone, or with first names only, work too (the AI adds a surname of the
  same heritage).
- The **name mix** in the Connection tab is now only the **fallback**, used when the page-picking call fails.

Tests: `tests/forge-names-test.mjs` (57 checks). Not yet tried in Foundry.

## 0.39.0 (2026-11-23): the Character brief

The Profile tab and the Create tab's SPC mode have a **Character brief** fold-out under the description box, for steering a character in more detail than one paragraph can. Everything in it is optional, and the AI decides whatever is left blank.

- **Fields**, in four groups: who they are (name, clan or bloodline, generation, sect, Predator type, sire, when they were Embraced, born, heritage, gender and apparent age, look; a Hunter gets Creed and Cell, a Werewolf Tribe and Auspice), their place in the city (role, turf, standing, mortal cover, who they answer to), personality and drives (concept, temperament, Ambition, Desire, a Conviction, secret, vice), and mechanics to include (Disciplines or powers, what they are best at, a signature trick, merits/flaws/backgrounds). Clan, sect, Predator type and the like suggest the usual values, but any text is fine.
- **Must or Lean**: a filled field is a hard rule (Must) that the sheet and the profile both follow, until you switch it to a preference (Lean).
- **Tone**: tags such as glamorous, menacing, tragic or darkly comic, which shape the voice, schemes and rumors.
- **Ties**: anyone already in the world, as sire, childe, ally, rival, creditor, Touchstone and so on, with an optional note. The request names them, so the AI also gets what their own sheets say.
- **Background notes**: a large free area (up to 20,000 characters) for your own lore, history and bullet points. It is treated as canon and woven into the profile as prose.
- **Avoid**: things to leave out.

The brief is added to the request as one block, so the sheet, the profile, revisions, the Chronicle Memory lookup and the prompt saved on the actor all carry it. The Real Names lookup reads the brief without its notes and ties (so a bartender "named Tony" in the notes is not taken for the character's name); a Must name is used as given. A new character (from the Register, a cast member, or editing an actor) starts with an empty brief; "Make another" on the Create tab keeps it.

## 0.51.2 (2026-12-09): relationships between existing characters are kept too

0.51.1 sent each mentioned person's facts and the start of their journal, which could miss who they
are bound to: Sterling's profile made Dahlia du Pont a free agent courting nobody, though her own
profile has her as Vincent Morello's lover and closest confidant. Each mentioned person now also comes
with their relationships from their own profile and their sire (the ones with the new character and
with the other people mentioned first, in full), and the check after writing rewrites any dealings
their bonds rule out.

## 0.51.1 (2026-12-09): people already in the chronicle are written as they are

A new profile could name someone who already has a sheet (Sterling's rival Sebastian St. Clair) and
invent things about them ("a Toreador elder"), because only the people the request itself named were
sent with their details; everyone else was a bare name. Now:

- The profile step gets every existing character the request, the sheet (sire, Touchstones...) or, in
  Revise, the old version names, with their sheet facts (kind, clan, Generation, age class, when
  Embraced and born, true and apparent age, Blood Potency, sect, role) and their Forge Lore journal.
- After a profile is written (Profile tab, its revisions, and Revise), every existing character it
  mentions is checked against their sheet and journal; the AI corrects what contradicts them and
  drops what it made up about them, changing nothing else.
- The names-only list now tells the AI to say nothing about those people it was not given, and the
  cast lines carry each person's facts.

## 0.51.0 (2026-12-09): Revise any character, and sheets filled in properly

**Revise** (the feather button in any character sheet's title bar, GM only, or the feather on the
Roster) works on every vampire, ghoul, mortal, hunter, werewolf and SPC sheet: player characters,
SPCs, Forge-made or made by hand (a hand-made sheet is read back from the actor itself).

- **Fine-tune** changes only what the note names ("give her powers that fit", "swap Obfuscate for
  Fortitude", "darker bio, add a debt to Morello"). **New concept** rebuilds the whole character
  around the note: clan, stats, powers, Merits, Flaws, gear and the full profile.
- **Keep exactly as is**: lock any part (name, identity, Attributes, powers, history, schemes...).
  Locked parts are shown to the AI as fixed and put back afterwards whatever it writes. A box takes
  lore lines you wrote yourself that must survive word for word (checked afterwards).
- **Side by side**: every part that changed is shown Now / Revised with a tick; only ticked parts are
  saved. Rules warnings (powers above their dots, more powers than dots, Blood Potency outside the
  Generation's range...) and, for player characters, the XP the change would cost under V5.
- **Saving** writes the same actor and its **Forge Lore journal** together (only the Book Profile
  and Storyteller Utility pages; pages you added are left alone; a journal is written if there is
  none). Damage, Hunger, Humanity stains and XP are never touched. Only the items of ticked parts
  change, and an item with the same name is kept and re-rated, not replaced. A player's sheet asks
  first. Biography/Appearance boxes are only rewritten when the box is ticked.
- **Undo**: every save keeps a GM-only copy in the **Forge Revisions** journal folder (the last 8 per
  character). Restore any of them from the Revise window; restoring saves the current version first.

Fixes to how sheets are filled:

- Merits, Backgrounds and Flaws copied from a compendium kept the compendium's own dots (so every
  Background came out at 1) and lost the character's source. The sheet's dots now win, and the
  character's own description and source sit above the book text.
- A blueprint with a complete sheet skipped the AI's sheet step entirely, so Disciplines with dots but
  no powers stayed powerless, Backgrounds stayed bare, and gear stayed one long line. Such a sheet now
  still goes through the AI (every locked value kept), and a locked entry keeps what the AI adds to it
  (powers, sources, descriptions).
- Gear written as one comma list is split into one item per thing; the prompts now ask for one item
  per entry with a description, a description and source for every Merit, Background and Flaw, real
  dots, at least one Flaw, and one power per Discipline dot.
- Saving an edit (Roster's Edit, Create's SPC edit) left a dropped Skill or Discipline at its old dots;
  it is now set to 0.
- An empty Concept box takes the profile's epitaph.

## 0.50.0 (2026-12-09): a preset for each part of the chronicle

The Instruction presets card on the Connection tab now has four parts:

- **Presets**: the library. Pick one to edit; New, Import, Export, Duplicate, Delete, Show what is sent.
  **Add the Vegas starter set** adds eight presets in the chronicle's voice (immersive, gritty, dark,
  sexy, adult, Las Vegas, modern crime-saga): a house voice, a sourcebook voice, Twitter, Bleedr,
  Airbnb, Dead Drop and Messages. It never replaces your default or an area you already chose.
- **Default preset**: what every area set to Default uses (the old "Use" choice; it carries over).
- **House rules for everything**: rules and banned phrases added on top of whatever preset an area
  uses, so shared rules live in one place.
- **Where each preset is used**: a row for every part of the suite (Forge tabs, Co-Storyteller,
  Twitter, Bleedr, Airbnb, Dead Drop, Messages, Night Desk Dawn, Scout scenes, background jobs). Rows
  with parts (Profiles: sheet and prose; Twitter: DMs, replies...; Dead Drop; Bleedr; background jobs)
  fold open so a part can have its own preset. **None** sends no preset and no house rules. The eye
  shows the last real request from that part this session, exactly as sent.
- **Background jobs** (connection test, brief sorting, Real Names, library reading, the Twitter memory
  digest, reading a screenshot, Scout search terms) use no preset unless you choose one.
- **Export all / Import all** move the whole setup to another browser or GM (it is saved per browser).
- The usage line reads, for example, `· Twitter · DMs · preset "Twitter: Vegas after dark + house rules"`.
- The banned phrases checked by Create and Profile are those of the SPC and profile-prose areas.

Under the hood: every AI call names its area (`chat(messages, { area })`, `api.ask(prompt, { area })`;
the list is `scripts/preset-areas.js`). A request with no area (a module not yet updated) uses the
default preset. `tests/forge-preset-areas-test.mjs` reads every AI call in the suite and fails if one
has no area or names one that doesn't exist; `tests/browser/forge-presets-card-smoke.mjs` drives the
card. Not yet tried in Foundry.

## 0.49.0 (2026-12-08): Instruction presets you can feel

Poorly filled in a preset and the writing didn't change. Three reasons, all fixed:
the main prompt sat at the very top of a long system message and was followed by
a line that read as "style matters less than the format"; the Forge's own notes on
voice came later and won; and the Co-Storyteller didn't use the preset at all.

- The preset is now sent as labelled parts: **THE STORYTELLER'S HOUSE STYLE**
  (main prompt, How to think) with a note that it outranks every note on voice,
  tone and style in the task instructions (only the reply format and the
  chronicle's facts outrank it), then **THE TASK** (the Forge's own text), then
  **THE STORYTELLER'S HOUSE RULES** (After + banned phrases).
- A **Storyteller's reminder** goes at the end of the newest message: the house
  style again (when the main prompt is 1,500 characters or less), the banned
  phrases, then your Post-history instructions.
- The Co-Storyteller (Co-Storyteller 0.7.0) uses the preset, its sampling and its
  thinking settings too.
- **Show what is sent** on the presets card shows the preset wrapped around a
  stand-in request, exactly as sent.
- The usage line after each request ends with `· preset "Name"` when one was used.

Not yet tried in Foundry: checked with `node --check` and `tests/forge-presets-test.mjs`.

## 0.48.2 (2026-12-07): one portrait picker

**Browse SPC portraits** opens the suite's portrait picker (Chronicle Core 0.8)
docked to the Forge window, the same one the phone, Nightfeed and Mind's
Theater use, instead of the small grid inside the tab. "The AI writes their
looks from it" moved next to the portrait buttons. Without Core 0.8 the old
grid is still there. Test: `tests/browser/forge-portrait-picker-smoke.mjs`.

## 0.48.1 (2026-12-02): pictures for other modules

- `api.ask(prompt, { images })` sends up to four pictures with the prompt, for a vision-capable model. Nightfeed 0.13 uses it to make city accounts from character pictures.

## 0.48.0 (2026-12-02): looks from the portrait, names that stay, a Quick SPC blueprint

- **The portrait writes the looks.** Whatever portrait the character ends up with (picked from Browse SPC portraits or Other file…, an attached image, or an edited actor's own portrait) is sent to the AI first, with a rule to write the appearance from it: `bio.appearance` on the Create tab, `mien` (and the physical side of `presentation`) on the Profile tab. The sheet step on the Profile tab sees it too. Untick "The AI writes their looks from this portrait" in the portrait browser to keep a picked portrait away from the AI. A gallery image you stopped using is no longer sent.
- **Describe looks from this portrait**: a button next to the portrait once a draft exists. It rewrites only the appearance from the portrait on screen, so changing the portrait after generating (or when editing an actor) needs no full regeneration. It lights up when the portrait changed after the draft was written.
- **A name in the request is kept.** The Real Names step used to offer the character a random real name unless the request said "named X" or "called X". The page-choosing call now also reports a name the request gives in any wording ("Marco Bellini, a ghoul pit boss", "Name: Dolly", "goes by Sal"), so no name is offered over it, and the Forge puts that name back if the AI chose another. The SPC request also says plainly that a name the request gives is used exactly.
- **Quick SPC example blueprint**: `docs/quick-spc-blueprint.example.json`, a Create-tab (`"generator": "create"`) file to copy or hand to ChatGPT, next to the Profile one.

Code: `portrait.js` (`portraitForAi`, `aiAttachments`, `portraitLine`, `describeFromPortrait`), `create-tab.js`, `profile-tab.js`, `names.js` (`given`, `keepsGivenName`), `prompts.js`. Tests: `tests/forge-names-test.mjs`, `tests/forge-blueprint-test.mjs`; snapshots `spc-request*` updated for the NAME line.

## 0.47.0 (2026-11-30): banned phrases and thinking per preset

Each instruction preset (Connection tab) gains:

- **Banned words and phrases**, one per line. They're sent as a NEVER USE rule after the Forge's instructions. They're also added to the **Keep out of the writing** check, so Create and Profile rewrite any passage that still uses one, and flag what's left. The Keep out of the writing fold-out lists them as coming from the preset.
- **Reasoning effort** and **Thinking budget**. They override the Connection tab's settings while the preset is in use. Blank keeps the Connection's. How to think shapes what the model reasons about; these set how much. A SillyTavern preset's `reasoning_effort` is imported too.

Code: `presets.js` (`banned`, `reasoningEffort`, `thinkingBudget`, `presetReasoning`, `bannedRule`), `presets-ui.js`, `ai.js`, `style-ui.js`. Test: `tests/forge-presets-test.mjs` (26 checks). No prompt changed.

## 0.46.0 (2026-11-29): instruction presets (SillyTavern-style)

The Connection tab has an **Instruction presets** card. A preset holds your own standing instructions for the model, the way a SillyTavern chat-completion preset does. Each preset is made of:

- **Main prompt**: placed first, before the Forge's own instructions (who the model is, how it writes).
- **How to think**: reasoning rules it works through before answering, sent as a "HOW TO THINK" block. With a thinking model this steers the reasoning itself.
- **After the Forge's instructions**: house rules placed after them.
- **Post-history instructions**: added to the end of the newest message, where models weigh them most.
- **Sampling**: Temperature, Top P, Top K and the two penalties. A blank one leaves the Forge's own value for each task. If the service refuses Top K or the penalties, the request is sent again without them.

The preset in use wraps **every** request the Forge sends: Create, Profile, lore, sessions, the Co-GM and the small helper calls. The Forge's own instructions stay in the middle, with a line saying the reply must still be in the format the Forge asks for, because every tool needs its answer as JSON.

- **Use** picks the preset (or None). **New**, **Duplicate**, **Delete** (asks first), **Save preset** and **Export** (`.forge-preset.json`) work on the preset in use.
- **Import** reads a Forge preset or a **SillyTavern chat-completion preset**. For a SillyTavern preset:
  - It takes the Main Prompt and the other enabled system prompts: those before Chat History go in front, those after it go after.
  - It takes the Post-History Instructions and the sampling numbers.
  - It skips markers (character card, chat history, world info, persona) and disabled prompts.
  - It warns about `{{char}}`-style placeholders, and that a roleplay preset asking for replies in prose will fight the Forge.
- Presets are saved in this browser only, like the rest of the connection (settings `presets`, `activePreset`).
- A starter preset is in `docs/presets/sourcebook-writer.forge-preset.json`: a grounded sourcebook writer that lists every Must, invents only where asked, and keeps away from bureaucratic framing.
- Code: `presets.js` (pure), `presets-ui.js`; `ai.js` (`chat()` applies the preset in use); `forge-app.js`, `forge.js`. Test: `tests/forge-presets-test.mjs` (18 checks). No prompt changed.

## 0.45.1 (2026-11-29): Claude 5.5 in the Model list

The Connection tab's Model box now always suggests `claude-opus-5-5` (Claude Opus 5.5), `claude-sonnet-5-5` and `claude-haiku-5-5`, Anthropic's own names for them (service address `https://api.anthropic.com/v1/`), beside whatever **Load models** finds. A hint under the box says a router names them its own way and Load models shows the exact names. Any name can still be typed. Code: `forge-app.js`.

## 0.45.0 (2026-11-29): Focus, no invented scenario facts, and banned motifs

This came from a profile (Billie Scott) that was almost all about the scenario he was caught up in, and full of audits and cataloguing.

- **Focus** (Profile tab options row, and the SPC row on Create): **Their whole life** (the new default), **Balanced** (the older behaviour) or **The current situation**. With Their whole life:
  - The prose covers who the character is across their life.
  - Whatever they're caught up in right now (a trial, a captivity, tonight's mission) may close Kindred Nights in a paragraph and drive at most one scheme.
  - Relationships, whispers, Domain and Mask and Mien stay off it.
  - Blueprints take `settings.focus`.
- **No invented scenario facts.** A new standing rule in the SPC and Profile system prompts: never invent who planned, ran, staffed, funded or guarded an event the memory or request already names, where it is, how the character got there, or who reports to whom. Established characters do only what the memory says they do. Anything more is kept vague or proposed in newLore.
- **Keep out of the writing** (a fold-out under the Character brief on both tabs, saved for the whole world). It's a list of words and images the AI must not build anything on. The default list is audit, ledger, paperwork, document, dossier, file, record, receipt, spreadsheet, catalog, inventory, accounting, bookkeeping, invoice, clipboard. Plural forms are folded, but "accounting" doesn't catch a Nightfeed "account". The list is enforced in three ways:
  - It is sent as a hard rule with every SPC and profile request.
  - The Profile tab checks the finished prose after writing, after Tighten to length. Any field that still uses a banned word is rewritten once, alone. Whatever remains shows as a warning in the preview.
  - The Create tab does the same for the SPC's title, summary, bio and traits.
- **Paperwork cues removed from Forge's own prompts.** The profile prompt asked for tools that are "systems" (a funeral-home account, a pharmacy login), for how "legal and digital records" hold up, for an "evidence trail", and called the whisper notes a "ledger". Those are rephrased. Both system prompts also now say the stakes are people, appetite, loyalty, fear and the Beast, not bureaucracy.
- `docs/character-blueprint.md` gains **Writing a blueprint (for ChatGPT or by hand)**.
- Code: new `style.js` (pure) and `style-ui.js`; `prompts.js`, `prompts-profile.js`, `profile-tab.js` (`rewriteMotifs` beside `autoTighten`), `create-tab.js` (`rewriteSpcMotifs`), `blueprint.js`, `forge.js` (setting `avoidMotifs`), `forge-app.js`. Tests: `tests/forge-style-test.mjs` (24 checks). The prompt snapshots were updated for exactly the seven prompts that changed.

## 0.44.0 (2026-11-29): character blueprints (JSON import and export)

The Create tab (SPC mode) and the Profile tab have an **Import JSON** / **Export JSON** row under the description. The format is versioned and documented in [`docs/character-blueprint.md`](docs/character-blueprint.md), with a full example in `docs/character-blueprint.example.json`. It is meant for characters prepared elsewhere (ChatGPT, a writing doc) as well as for saving and reusing a draft.

- **Import** reads the file locally and checks its format, version and generator, every setting against this world's options, every brief field, ties, Nightfeed, XP and portrait. It shows a preview with:
  - the name, generator, settings and brief counts (Must/Lean, tones, ties, notes)
  - the mechanics (guided or exact, how many values locked, whether the AI's sheet step will be skipped)
  - XP, Nightfeed, the portrait, and every warning

  You then pick **Replace current draft**, **Merge into current draft** or **Cancel**; on an empty form, just Import or Cancel. A blueprint for the other tab offers **Switch to … and import** or **Import here anyway**. A tie whose name matches several actors gets a dropdown. A tie that matches no one stays on the brief, marked "not found in this world". Import never generates, never creates an actor, and never changes a document.
- **Every Character brief field** is supported, by id, label or alias, with Must/Lean kept through export and re-import. Tones, ties, Avoid and notes come too. Canon, mortal and Kindred history, personality, motivations and relationships become headed blocks in the notes. Anything unknown goes to the notes rather than being dropped.
- **Creation requirements**: starting XP, creation rules and an XP/advancement log reach the AI as a CREATION REQUIREMENTS block. They are saved on the created actor (flag `blueprint`). An overspent log is flagged.
- **Guided vs exact mechanics.** Guided mechanics are sent as suggestions. **Exact** mechanics are enforced in code, not just asked for:
  - `blueprint-lock.js` writes every locked value over the AI's reply before the normal clean-up. This covers Attributes and Skills one by one, Disciplines, Advantages and Flaws by name, and pools and blocks key by key; lists can be `closed`.
  - It then compares the finished sheet with every locked value and lists whatever still differs: a Skill this world doesn't have, a Clan on a mortal, a Health other than Stamina + 3, a hand edit. The list appears in the preview, and Create waits for "I've read these; create it anyway".
  - Revisions keep the locks.
  - On the Profile tab, a **complete** locked sheet (every Attribute and some Skills) skips the AI's sheet step: the sheet is yours, and the AI writes only the profile around it, still in two stages.
- **Nightfeed**: mode, history and notes fill the existing fold-out; Nightfeed still creates the account when the actor is made.
- **Portraits**: only a relative Foundry data path to an image is accepted (no web addresses, nothing downloaded), and a missing one is flagged. Editing an actor keeps its portrait unless the blueprint says `replacePortrait`.
- **Export** saves the form as it is, with no generation needed. After generating, **Export with these mechanics locked** also writes the generated sheet or SPC as exact mechanics.
- **Drop** on the "Blueprint:" line stops using a loaded blueprint's mechanics and creation rules. "Make another" on the Create tab clears it.
- Code: `blueprint.js` and `blueprint-lock.js` (pure), `blueprint-ui.js`; hooks in `create-tab.js` (`accept`) and `profile-tab.js` (`fetchSheet`, generate, stat edits); `briefFieldId` in `brief.js`; `people` exported from `brief-ui.js`. Test: `tests/forge-blueprint-test.mjs` (57 checks). No existing prompt changed.
- **Not tried in Foundry or against a real model yet.** To try: on the Profile tab, Import JSON with `docs/character-blueprint.example.json`, then Generate (the sheet step should be skipped), check that the preview says every locked value held, and Export.

## 0.43.0 (2026-11-29): AI sort for loose pastes, and portraits already in use

- **Sort with AI.** Beside **Sort into the brief**, for prose with no labels ("A tired Brujah bartender, maybe a Camarilla turncoat, never make him a snitch"). One short AI call (JSON, low temperature) files what the notes say into the boxes for the chosen Type, marks "maybe"/"ideally" items as Lean, picks tones only from the tone list, fills Avoid and the Type, and puts everything else in the background notes in the Storyteller's words. It is told never to invent. Its reply is checked like a labelled paste (unknown boxes, tones and types are dropped), and if it dropped most of the text, the whole paste is added to the notes as written. If the call fails, the paste stays in the box. Sorting a paste with no labels at all now points at Sort with AI. Code: `briefSortMessages`, `briefFromAi` in `brief.js`.
- **Portraits already in use.** In Browse SPC portraits, a face that an actor (its portrait or prototype token) or a token on a scene already wears is dimmed with a badge, and hovering it says who has it. The header counts them, and **Hide the N already used** hides them (the picked one always shows). Code: `usedPortraits` in `portrait.js`.
- Tests: `tests/forge-brief-test.mjs`. **Not tried in Foundry or against a real model yet.**

## 0.42.0 (2026-11-29): paste a whole brief, and portraits that stick

- **Paste it all at once.** The Character brief (Create tab SPCs and the Profile tab) opens with a paste box. Paste a whole write-up, one item per line ("Clan: Toreador", "- Sect - Camarilla", "**Role:** casino host", "Generation: 11th | Sect: Camarilla"), then **Sort into the brief**. Each label fills its box (the field's own label works, plus common aliases: Bloodline, Personality, Job, Appearance, Domain, Title, Disciplines, Merits...), and the boxes stay editable. A short unlabelled line straight after a field continues it. "Tone:" lights the tone buttons it knows (others go to the notes), "Avoid:" adds to the avoid list, "Type: Kindred" sets the form's Type, and a value ending in "(lean)" becomes a preference instead of a Must. "Background:", "Notes:" or "History:" start the background notes, and any line it can't place goes there whole, so nothing is lost. A line under the button says what went where, and warns about boxes the chosen Type hides. Parsing is local (no AI call): `parseBriefPaste` and `applyBriefPaste` in `brief.js`.
- **The attached image is now the portrait.** Before, an image attached for the AI was only read by the AI; the actor got the default silhouette unless a portrait was also picked by hand. Now the first attached image becomes the portrait by default: at Create it is saved into `Data/tokenizer/npc-images/SPCs` (a file of the same name and size already there is reused) and set as the actor's image and token. Picking another portrait, or **Use default**, overrides it; **Use the attached image** switches back. Editing an actor keeps its current image unless you choose a new one.
- **Browse SPC portraits.** The SPC form, the Profile form and both previews have a portrait panel with a scrolling thumbnail grid of `tokenizer/npc-images/SPCs` (subfolders too, a file-name filter, Refresh). Click one to make it the portrait. Before generating, the picked image is also attached for the AI (untick **Also show the picked image to the AI** to stop that), so you can build an SPC straight from a face. **Other file…** opens Foundry's file picker in that folder.
- Code: new `portrait.js`; `brief.js`, `brief-ui.js`, `create-tab.js`, `profile-tab.js`, `preview-spc.js`, `attachments.js`, `forge.css`. Tests: `tests/forge-brief-test.mjs` (paste parsing).
- **Not tried in Foundry yet.** To try: paste a write-up into the brief and Sort; attach an image, generate an SPC and Create it, then check the actor's portrait and token; open Browse SPC portraits and pick one.

## 0.41.0 (2026-11-26): Nightfeed account setup

While the Nightfeed phone app is on, the Profile tab and the Create tab's SPC mode have a **Nightfeed account** fold-out under the Character brief: whether the character is on Nightfeed at all (Let the AI decide, Has an account, Stays off it), a free-text note on how their account looks ("a private finsta with about 300 followers, blurry casino photos"), and how many past posts to write (none, a few, some, lots). Leave it alone and Nightfeed's own setting decides, as before. Anything set there rides on the new actor as a Nightfeed flag (copies included), and Nightfeed 0.9.0 writes the account and its post history when the actor is created. The Forge itself sends nothing extra to the AI. `api.quickSpc` takes the same choice as `nightfeed: { mode, notes, history }`. Not shown when editing an existing actor; Nightfeed's moon button on a character sheet covers that.

## 0.40.0 (2026-11-23): the Register catches up with the Athenaeum

The Athenaeum's Organizations register grew from 1.52.0 to 1.66.0 after the first Forge port (0.28.0). This brings the same depth to the Forge's Register tab. The Co-GM workspace, run sheets and the live session bar are the Co-Storyteller's.

- **Generate organization** (under the search on the left). Describe the group, give a place if you like, pick the Detail (Sketch, Standard, Detailed), then Generate. The AI is sent the chronicle as every tab is, plus every organization you keep (as ones not to write again), those at that place, and anything the Register could adopt. The preview is the dossier it would be. **Revise** changes only what you name, **Try a different one** writes again, and **Create** saves it. Nothing is written before Create. A draft with a name one of your organizations goes by holds Create back and offers **Flesh out that one instead**. One that only looks like one (the same distinctive words, not counting "The", the city, or words like Court, Gang or Clan) is flagged.
- **Flesh out with AI** (dossier foot, and on an empty dossier). The AI keeps its name and what it says. You get old against new, field by field: **empty fields come ticked, and a field you wrote is replaced only if you tick it**. Places, holdings, ties and other names are only added to. **Apply the ticked changes**.
- **Regenerate**. A fresh version of the whole dossier, steered by a line if you like, with every change ticked. Its people, ranks, taken-out list, standing, places and other names are always kept. **Let it rename** keeps the old name as one it goes by. A new next move starts an empty clock, and the same one keeps its progress.
- **Undo**. After a Flesh out or Regenerate, the dossier offers Undo, which puts the record back exactly. It holds one step, only until the organization changes again (flag `orgPrevious` on its page).
- **Ties to consider**. Generate, Flesh out and Regenerate are sent every other organization by its exact name, with what it is, wants and where. First come the ones that tie to it and get no tie back, then the untied ones (those sharing a place first), then the ones it already ties to. Ties to groups the chronicle doesn't keep are left out and listed. Notes keep 600 characters and are cut at a sentence or word, never mid-word. **Tied to them, not yet back** in the dossier lists the one-way ties, each with **Tie back**.
- **Make a new member**. Pick a role (Leader, Lieutenant, Enforcer, Agent or fixer, Ghoul or retainer, Ordinary member, or a custom post) and optionally a name and a line. **Write them** opens the Create tab (SPC) with the request written: the organization's exact name, what it is and wants, where, the role, and who is in it already. A second Leader is told to be a rival claimant or co-leader. A line says "Joins X as Rank when created" (× to opt out). **On Create they join it with that rank**, copies included.
- **Drag and drop**. Drop an actor, a token or an actor link on the dossier, or on an organization's row on the left, to add them. A folder of actors adds everyone in it and its subfolders, asking first above ten. Players' characters are left out.
- **Roster finder** (more than eight people), **Enter** in the search opens the first match and **Escape** clears it, an empty dossier offers Flesh out, and the People label says when no one leads it. Someone added by hand is listed even when their sheet is too thin for the cast.
- **Likely matches**. Something that could be adopted that looks like an organization you keep shows "Same as X? Yes · No". Yes makes its name an alias of X, and No means it is never offered as X again (flag `notSame`). **Adopt the N new** adopts only those with no likely match.
- **Organizations moved out of the Lore tab** (Poorly chose "Fold it into the Register"). The Lore tab keeps Locations and Relationships, and its note links to Generate organization. Organization journals already made in Lore can still be adopted. Generate organization's Create has two extra ticks: **Also write it up as a journal**, a second call with the old Lore Organization prompt seeded with the record, giving the long sourcebook journal in the Forge Lore folder; and **Also make it a coterie** (ticked for a coterie when the Coteries module is on), which fills in the coterie's Domain & Politics. A dossier has **Write it up** and **Make it a coterie** for organizations you already keep.
- **World gaps** (a new Register view, with no AI): organizations with nobody in them, no leader, an empty dossier, no next move or no ties; people who are only a name or are nowhere; Forge location lore nobody is placed at; open threads about no one the world keeps; and player characters nobody in the world names (no SPC, organization, thread or boon). A meter shows how much is settled. Each gap gets the fix that fits (Flesh out, Make a member, Write a profile, Sheet, Open, Threads), **Ask** opens the Co-Storyteller with it when that module is on, and **Dismiss** leaves it off (flag `dismissedGaps`; Show dismissed brings them back). The count on the view's button is read again at most once a minute.
- Code: `register-ai.js`, `gaps.js` (pure), `gaps-world.js`; new functions in `register-world.js`; `register-tab.js`; the join in `create-tab.js`. Test: `tests/forge-register-ai-test.mjs` (52 checks). No existing prompt changed (the snapshot test passes unchanged).
- **Not tried in Foundry and not run against a real model.** To try: Generate an organization and Create it; Flesh out one you wrote yourself and see which rows come ticked; drag an SPC from the Actors sidebar onto an organization; open World gaps.

## 0.52.0 (2026-12-09): every character is written against the people and places it names

- **Create-tab SPCs get the people check.** Like Profile and Revise, a quick SPC now gets the sheet facts, relationships and Forge Lore journal of every existing character the request names, and the finished SPC is checked against them (after a Revise on screen too).
- **Named places get their own facts.** A place named by its full name (a trailing "(note)" and a leading "the" are ignored; "Condo at The Ogden" also answers to "the Ogden") is gathered from Forge Lore journals, hand-written journals named for it, Nocturne Maps pins, Airbnb/Holdings properties and listings, the Register's organizations based there or holding it, and the people based there. The block goes to Create-tab SPCs, Profile and Revise, and the after-check corrects owners, rulers and locations that contradict it. Generic names (Haven, Bar, the Strip, Las Vegas...) never match.
- New `scripts/places-facts.js`; tests in `tests/forge-places-test.mjs`.

## 0.53.0 (2026-12-09): turn a Quick SPC into a full character

- **Make a full profile** (the arrow button on the Roster, or "Make a full profile instead" in an SPC's Revise window, or `api.convert(actor)`) opens the Profile tab filled with the SPC as it stands: name, kind, clan, pools, traits, Disciplines and powers, biography and journal. The AI writes a complete sheet and book profile that keep them the same person (pools become matching Attributes + Skills). No real names are drawn; the name is kept.
- Foundry can't change an actor's type, so **Create full ..., replacing the SPC** makes a new actor in the SPC's folder and moves every link the suite kept to the old one: its own flags (phone number, Twitter account, cast place and stance), ownership, coterie, token art, other modules' sheet items, every suite world setting (Maps, Holdings, Bank, Dead Drop, Calls...), users' suite flags, the suite flags of journals, actors and items, journal @UUID links, coterie member lists and scene tokens. The result says what moved.
- The old SPC is kept, renamed "(converted)" in a "Converted SPCs" folder and left out of the cast; delete it once you're happy.
- New `scripts/convert-world.js`; tests in `tests/forge-convert-test.mjs`.

## 0.54.0 (2026-12-09): Backgrounds, Merits and Flaws show what they are

- Every Background, Merit and Flaw the AI writes now has a `title`, the specific business, person, place or thing behind it, and goes on the sheet as **Resources (The Booty Ho' & Entertainment Empire)**, **Contacts (LVMPD Vice)**, **Enemy (Detective Ana Ruiz)**. Traits with nothing specific behind them (Iron Will) stay plain.
- Profile sheets, Quick SPCs and compendium copies all get it; the compendium is still searched by the plain name, so the book text is still found. A sheet read back (Revise, Profile edit) splits "Name (Title)" again, so titles survive revisions.
- Existing characters: Revise -> Fine-tune with a note like "give every Background, Merit and Flaw its title".

## 0.55.0 (2026-12-09): the "Keep out of the writing" list applies everywhere

- The banned-motif list (audit, ledger, paperwork...) used to reach only SPCs, Profile and Revise. Now every Forge AI request carries it: lore, sessions, encounters, items, the Register, the Co-GM, and other modules asking through the Forge (Twitter, Night Desk, Dead Drop...). The Co-Storyteller adds it too (0.10.1).
- New words in the default list: compact, accord, concord, charter, protocol, tally, registry, archive. A list you already saved gets them once; take any out under "Keep out of the writing" and it stays out.
- SPCs and profiles are still checked afterwards and rewritten if a word slips through; everywhere else it is a rule in the request.

## 0.55.1 (2026-12-09): blueprint ties find actors by nickname-style names

- A blueprint tie to 'Dahlia "Dolly" du Pont' used to be "no one by that name" because the actor is called Dahlia du Pont. Ties now ignore a quoted nickname and anything in brackets, and a short name ("Sal") finds the one actor whose name holds it. The import notes which actor it matched; two possible matches still ask you to choose.

## 0.55.2 (2026-12-09): banned motifs that make sense, and a cleanup that finishes

- The default "Keep out of the writing" list is now only the words that turn into "the Ledger" / "the Compact" naming: audit, ledger, paperwork, dossier, spreadsheet, accounting, bookkeeping, invoice, clipboard, compact, accord, concord, charter, tally. Plain nouns (record, file, document, archive, protocol, registry, receipt, catalog, inventory) are off it, and taken off a list you saved once; add any back if you want them.
- After a profile is written, passages that still use a banned word are rewritten 4 fields at a time, in up to two rounds, instead of all at once (which left most of them).

## 0.55.3 (2026-12-09): no more entries cut off with "…"

- Profile entries had hard safety caps (Domain and Thralls entries 900 characters, about 150 words) that a Major or Prince profile easily runs past, so they were cut with "…" before Tighten to length ever saw them. The caps are raised well above every tier's targets (Domain, Thralls, Schemes and Relationships 2,000 characters; Mask and Mien 2,400; the two histories 8,000), and the length warning plus Tighten to length handle long profiles.
- If something still runs past a cap, it now ends at the last whole sentence instead of mid-thought.
- Entries already saved cut off stay that way: Revise -> Fine-tune "finish the Domain and Thralls entries that end in …".

## 0.56.0 (2026-12-14): see which rules wrote it, and every SPC path checked

- **Rules used.** Under a finished SPC (Create tab), profile (Profile tab) and revision (Revise window) there is a "Rules used" fold-out: which presets wrapped each request (House Voice → SPCs → house rules...), which parts of them were sent (house style, how to think, rules after the task, closing reminder, banned phrases, Keep out of the writing), what the after-write check found and rewrote, and the first request exactly as sent. If no preset reached it, it says so (presets are saved per browser). Saving keeps a one-line copy on the actor; the Revise window shows it as "Last written with". `api.quickSpc` returns it as `rules`.
- **Layered presets** (Connection tab, on by default): the default preset now goes underneath every writing area's own preset, and an area's preset under a part that has its own (House Voice → Profiles → Profile Prose). Before, only the most specific preset was sent, so a default or a parent area's preset was never used once every area had its own. Background jobs are never layered. Untick "Layer the default..." for the old behaviour.
- **Every banned phrase is checked.** The after-write check joined the Keep out list to the preset and house-rules banned phrases and then kept only the first 40, so the last few house phrases were never checked. The limit is 200 now.
- **Quick SPC** (Night Desk Quick NPC, Co-Storyteller SPC cards) now sends the Keep out list and banned phrases in the request and rewrites any passage that still uses one, like the Create tab. **Revise** does the same for SPCs and profiles (on a fine-tune, only the text it changed). A Create-tab Revise is checked too.
- The house style now also outranks older style notes in the Chronicle Memory (the memory still wins on facts).

## 0.56.1 (2026-12-15)

- New preset area **Session Runner** (`costoryteller.runner`) under Co-Storyteller, for Co-Storyteller 0.13.0's Session Runner.

## 0.57.0 (2026-12-15)

SPC and profile writing read flowery and literary ("purple"). The built-in prompts asked for "publishable" sourcebook prose with "evocative" subtitles, and the model answered with literary fiction.

- **Plain voice.** The SPC, profile sheet and profile prose prompts now carry a PLAIN VOICE rule: write like a crime reporter briefing a Storyteller, every sentence a fact, no "not X, just Y" reversals, feeling-similes, strings of abstract words or wise closing lines. Profile subtitles are blunt (a nickname, a job, a crime), and the Mortal Days brief is in plain words. Background, Merit and Flaw descriptions are one or two plain sentences. Your Instruction Presets still outrank this on style.
- **Purple check.** The after-write check (Create SPC, Quick SPC, Profile, Revise) now also flags biography and profile passages with two or more purple tics and has the AI rewrite them plainly, the same way it rewrites a banned word. It shows in Rules used as `purple: "..."`. Untick "Also catch purple writing" under Keep out of the writing to turn it off.
- The built-in Vegas by Night sourcebook starter asks for plain, hard words instead of "published prose".

## 0.57.1 (2026-12-15)

- The plain-voice rule now asks for GTA-style writing, a mission brief crossed with a Vegas tabloid (blunt facts, dirty details, mean jokes; the spirit of GTA, never its places, brands or characters), instead of "write like a crime reporter", which could read cold.

## Kept out of the Chronicle (0.57.2, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.

## 0.57.3 (2026-12-16)

0.57.0-0.57.1 traded flowery for clipped: strings of short punchy sentences, mirrored epigrams ("The madness is the clan's. The coldness is hers."), "Her method: / The problem:" labels and twist endings ("until warmth becomes pressure"). The "mission brief" wording and a clipped example in the rule taught it.

- **Plain voice** now asks for ordinary sentences of 12 to 25 words joined with and/but/because/so, like a good city sourcebook; the GTA feel is in the content, not in slogan sentences. It bans the clipped tics by name and shows a before/after.
- **Purple check** also catches colon labels, "until X becomes Y", "...and enjoying it", mirrored epigrams and three or more short sentences in a row.
- The Schemes and Kindred Nights briefs no longer ask for "method / obstacle" or a closing "momentum" line in a way that invited labels and twists.

## 0.57.4 (2026-12-16)

- **No import needed for the plain-voice presets.** The first time a GM loads the world in a browser, the Forge updates that browser's own "Sin City" SPC, Items, Profiles and Profile Prose presets to the plain-voice text and adds four phrases to the house banned list. It only replaces a preset that still holds the original bundle text or an earlier plain-voice version; a preset you rewrote yourself is left alone, as is House Voice (put back to the original if an earlier plain-voice version had changed it). A notification says what changed. `scripts/preset-plain-update.js`.

## 0.57.5 (2026-12-16)

- The purple check missed the two-sentence reversal "The money is not the obstacle. The crowd is." It catches it now, and the plain-voice rule names it.
- A short passage (a scheme, a whisper, a relationship, under 150 words) is rewritten on a single tic; before, it needed two, so a one-line punchline in a scheme always got through. Long passages (Mortal Days, Kindred Nights) still need two.

## 0.58.0 (2026-12-16)

- The plain-voice preset update (version 4) adds "15 | Session Runner — Table Talk" where the Sin City presets are installed, and gives it to the Session Runner area if nothing is chosen there. Until now the Runner got only the House Voice, whose "short declaratives / sensory first" outranks the Runner's own rules. The House Voice is untouched; the new preset says what those words mean for read-aloud (full spoken sentences, no things acting like people, no clever similes, no fragment roll-calls).
- The purple check also flags things acting like people ("the asphalt hasn't noticed", a sign "thinking about quitting") and "the way a greedy man eats" similes; PLAIN_VOICE names both.

## 0.57.6 (2026-12-16)

- `chat()` takes `usePreset: false` (used only by the voice test, `updates/voice-test.js`, which compares the same profile request with and without the Instruction Presets and the Memory's STYLE page).

## 0.59.0 (2026-12-16)

Poorly asked for a box to put models for different things. The Connection tab has a new card, **Models for different things**: one box per group (Forge, Co-Storyteller, Phone, Night Desk and Scout, Background jobs), and a fold-out under each group with a box per part (for example the Session Runner alone). The most specific box wins: a part's own box, then its area's, then its group's, then the main Model. Empty boxes use the main Model. The boxes are client settings (`areaModels`, JSON) saved with Save, like the rest of the connection. `getConnection(area)` returns the chosen model (and `mainModel`); `chat()` passes its area. The usage line now names the model that answered. Pure logic is `readModelMap` / `modelForArea` in preset-areas.js, tested in tests/forge-preset-areas-test.mjs. Thinking settings still come from the Connection tab or the area's preset.

## 0.59.1 (2026-12-16)

Poorly asked Claude to fill every model box with its picks. model-picks.js fills the empty boxes once in the GM's own Foundry app on load (client setting `modelPicks`), using the main model's own spelling: Opus stays on SPCs, profiles, lore and session outlines; Sonnet on Vesper, Prep, the Session Runner, items, organizations, hooks, summaries, Co-GM chat, History, Tinder, Dead Drop, Messages and the Dawn recap; Haiku on Twitter, Airbnb, Scout's picture paragraph and background jobs. Boxes already filled are kept. Nothing is filled if the main model isn't an Opus 5.5 name.

## 0.61.0 (2026-12-16)

- Plain voice is now a Storyteller's dossier, not a novel (Poorly: Odessa Price's profile and a dancer's hooks were still flowery). The old rule fixed tics and sentence length but asked for paragraphs "that tell what happened" with a colourful anecdote as its example, and the profile briefs asked for "incidents" ending "on the crisis", so entries came back as little stories with closing beats. PLAIN_VOICE now asks for facts a Storyteller can use (who, what, when, wants, has, owes, what happens next) and bans scenes or anecdotes told for effect, closing lines, all similes and metaphors, and groups or places acting like people, with dossier examples.
- Profile briefs (Mortal Days, Kindred Nights, relationships, mien) ask for facts in order with years, not scenes. Quick SPC hooks are "one or two plain sentences: who wants what, what happens if nobody acts"; secrets are plain facts.
- The check flags groups/places acting like people ("the Camarilla would rather not..."), metaphors for a person ("a liability with a camera and a mouth") and summary closers ("a mark in a city full of them", "worth more than money").
- Preset update v5: the SPC, Profiles and Profile Prose presets get the dossier wording and examples (only where they still hold the bundle or an earlier plain-voice text; House Voice untouched).

## 0.60.0 (2026-12-16)

Poorly asked Claude to rewrite the House Voice ("00 | House Voice — Vegas After Dark", under every area) and approved the new text. The old one's "short declaratives" made fragments, its example details were copied into scenes, and "crude, funny, frightening words" / "Humor is mean" turned SPC dialogue into comebacks. house-voice-update.js swaps the main text once per browser on load (client setting `houseVoiceUpdate`), only if it still holds the original bundle text, and keeps the old version as its own preset "… (original, kept 2026-12-16)". The closing line and everything else in the preset are unchanged.

0.60.1: Poorly OK'd three smaller preset tweaks (house-voice-update.js PRESET_TWEAKS, exact-phrase swaps once per browser): Tinder, Tinder Profiles and Tinder Chat say funny only when the person is; Sessions drops "Cinematic"/"filmic" and asks for SPC voices that sound like real people, dark humor only where the people bring it; Dawn asks for plain prose instead of vivid.

0.61.1 (2026-12-17): the "Nightfeed account" fold-out on the Profile tab and Create tab (SPC) is now **Twitter account**, with a hint that says every detail in the note is carried out (Twitter 0.18.0 does it); the note box takes 4,000 characters (blueprints too, was 1,000). Blueprint labels say Twitter account.

## Phone & city (0.62.0, 2026-12-18)

Poorly asked for the Quick SPC and Profile blueprint JSON, and the Forge in general, to hook into the other phone apps. A new **Phone & city** fold-out (Create tab SPC mode and Profile tab, under Twitter account) and a blueprint `phone` block set up a new character on five apps when the actor is created: **Calls** (their number, "No caller ID"), **Contacts** (which characters already have them saved, under what name, starred or not), **Nocturne Maps** (pins, found by address or an existing pin's name; only you, everyone or their coterie), **Airbnb** (places they hold: haven/front/club/blood, owned/renting/mortgage/squatting, they sleep there, what the haven is like; an existing unheld listing of that name is used, else a hidden one is made) and **Tinder** (a profile this character plays, shown to everyone or only named characters, AI replies in their voice). Only what the plan spells out is done; nothing is texted or sent to a player. The Roster's new phone button opens the same form for any existing character, with **Set up** and **Undo the setup** (kept on the actor flag `phone`). API: `api.phoneSetup(actor, block)`, `api.undoPhoneSetup(actor)`, `api.phoneSetupOf(actor)`, and `quickSpc({ …, phone })`. Keys in docs/character-blueprint.md; both example JSONs have a `phone` block. Needs Calls 0.10.0, Contacts 0.16.0, Holdings 0.4.8 and Tinder 0.6.3 for every part. Tested in Node with mocked apps (tests/forge-phone-setup-test.mjs); not yet tried in Foundry.

## Import coterie (0.63.0, 2026-12-18)

Poorly asked for a way to bring a whole coterie into the world as it is written: the group, its members, its "thing" and its history, without generating character sheets. The Register tab has a new **Import coterie** button. Paste or open a **coterie file** (JSON, docs/coterie-file.md, example docs/coterie-file.example.json), or paste a plain write-up and press **Sort a write-up with AI** (one AI call that moves the sentences into the file's fields word for word, sent without Instruction Presets or the "Keep out of the writing" rule). The preview lists the members, who is already in the world and what will be made. One click then makes: the Coteries-module group with its Domain & Politics, member roles and who can see it; a Register record; a Forge Lore journal with the text word for word (secrets on a hidden GM page); a Chronicle Memory section "Coterie: <name>"; members placed in the group, existing actors matched by exact name or `existing`, the rest made as **light characters** (an SPC with name, portrait, concept, story, appearance and GM notes, no dots, in a folder named for the coterie, flag `light` with their clan, which the cast reads); the haven in Airbnb held by the group with the members sleeping there; and each member's phone block. An existing group or Register record of that name is used and filled in, not doubled. Every import is kept on the Register journal (flag `coterieImports`) and **Undo** (on the result and under Earlier imports) takes it all back out, leaving alone what was there before. **Copy a ChatGPT prompt** gives a prompt for writing a file. API: `api.importCoterie(file)`, `api.undoCoterieImport(id)`, `api.coterieImports()`. `chat()` takes `motifs: false`. Tested in Node with stand-in documents and mocked apps (tests/forge-coterie-import-test.mjs); not yet tried in Foundry.

## How they came to the city (0.64.0, 2026-12-18)

Poorly's Icarus profile was born outside Abilene, Texas, and then simply was in Las Vegas; the move was only implied. The profile prompt now says that a character born or raised outside the chronicle's city must have when, why and how they came there stated plainly, with the year (Mortal Days if they came as a mortal, Kindred Nights if after the Embrace). After every Profile tab write and every Revise of a profile, `arrival.js` checks the birth sentence: if it names a place outside the city and no sentence in Mortal Days or Kindred Nights brings them to the city (by its name, "Vegas" counts), one short patch adds it (only mortalDays/nights, area forge.profile.prose). If it is still missing, the preview shows a warning. Tests: tests/forge-arrival-test.mjs; profile system prompt snapshots updated. Not yet tried in Foundry.

## Profiles follow the blueprint (0.65.0, 2026-12-18)

Built from a review of the Icarus profile that Poorly pasted (written by ChatGPT): invented canon, a flat personality, missing signature details, crowded relationships and a lost custom power. Changes:
- **Open questions stay open.** When a request gives the character's history, the sheet, SPC and profile prompts no longer add new named people (a sire, parents, promoters), birthplaces, exact dates, owners, leases, contracts or deals; a sire left unnamed stays unnamed. Ideas go to New lore. Background notes no longer say "fill the gaps".
- **Must include** (brief box, blueprint `include` / `mustInclude`): details that must come through. Checked after every Profile write (one patch call) and in Revise (saved on the actor as flag `include`).
- **Manner**: a third bullet under MASK AND MIEN for how the character talks, jokes, flirts and behaves. Mien is longer and says how others see them. The quote is one short line in their voice.
- **Relationships**: up to 10 (Prince 5-10, Major 4-8), one person per bullet, nobody repeated from Thralls and Tools.
- **Stat note**: up to 2,500 characters, required for custom powers and techniques with a one-line system; no longer counted or tightened.
- **Schemes** must cover different kinds of trouble; facts are stated once; no abstract summary lines.
- **Whispers fix**: clean-up passes (people check, tighten, banned words, move, must-include) merge list entries by title or place (`mergeProfilePatch`) and can never empty a list; a Storyteller's own revision can still remove entries.
- Tier word targets raised for the new parts (Prince 3,000-3,500, Major 2,400-2,950, Notable 1,800-2,150, Minor 1,450-1,700).
Tests: tests/forge-profile-canon-test.mjs, forge-blueprint-test.mjs, forge-profile-book-test.mjs; prompt snapshots updated. Not yet tried in Foundry.

## Custom powers are made (0.66.0, 2026-12-18)

Poorly asked for custom powers and abilities to be created outright and sorted under the correct Discipline. The sheet (Profile, Revise) and SPC prompts now say every named custom power, technique or ritual and every Blood Sorcery path goes on the sheet as a power under its Discipline: paths under Blood Sorcery with the Chronicle Library's path powers (Blood Sorcery dots = highest path), a custom technique under the Discipline it is built on with any second as its amalgam, each with level, cost and a full system. When the request names one (technique, homebrew, path of..., ritual...), one extra sheet patch checks they are all there. Powers the Forge writes itself (no library match) become power items on the actor under that Discipline, and a copy is saved once in Items › Forge Custom Powers › <Discipline> (profile create, update and Revise). Test: tests/forge-custom-powers-test.mjs; snapshots updated. Not yet tried in Foundry.

## Ask before inventing (0.67.0, 2026-12-18)

Poorly asked for generation to pause when a JSON or profile request lacks names or facts, so they can supply them in boxes or let the Forge make them up. **Generate** on the Profile tab (always) and on Create for a blueprint SPC first runs one short check (no preset, no motif rule, temperature 0.2, area forge.profile.sheet / the SPC area) listing up to 10 missing names and facts: sire, birthplace, family, years, how they came to the city, haven and owner, employer, named people, unstated custom-power rules. If any are missing it pauses with a **Paused** card: a box for each, and for an empty box **Make it up** (default) or **Leave it open**. **Continue writing** adds them to the request as the Storyteller's answers (canon), "you may invent" and "leave these open" lines. The same request is not asked again (regenerate keeps the answers); a changed request is. Untick **Ask me about missing details first** to skip it. Code: scripts/gaps-ask.js. Test: tests/forge-gaps-ask-test.mjs. Not yet tried in Foundry.
