# Handoff: VtM Chronicle Suite (read this first)

State as of **2026-12-18**. Written so a fresh Claude (or person) can pick up
without the earlier conversations.

## The short version

- **2026-12-07: master = live again.** Poorly asked for master to be brought up
  to date. Every open `claude/project-thread-*` branch with live work (2lfd0w,
  mhq1lm, 9cb8j1, 4vflub, 5m9nya, 6fro1b, 8c78or, ip39hd, 8oqnnc, v381xk,
  wevzt2, 8irmf3, b0quev, p0vo6z, 0egjia, dpi4as) was merged into master, and
  then every `vtm-chronicle-*`, `minds-theater` and `minds-theater-wod5e`
  folder was overwritten with the live install's copy (CR stripped), so the
  module folders match the live game file for file. Branch-only tests and
  tools came along with the merges.
- Not merged on purpose: `reference/remastered-disciplines` (fan supplement
  PDFs, reference only) and `claude/project-thread-fqtwav` (an old Phone 0.28.1
  fix on unrelated history, long superseded).
- One stale live file was left out: `vtm-chronicle-phone-notes/templates/notes-app.hbs`
  (Notes 0.7 stopped using it; it can be deleted from the live folder by hand).
- Start new work from master. Heat is paused by Poorly; Hustle (now Dead Drop) was unpaused 2026-12-08 (0.2.0); Holdings was unpaused 2026-12-07 (0.2.0).
- Most of the newest features have **not been tried in a real Foundry game**
  yet (see "Untested").

## Module versions (live = master, 2026-12-07)

| Module | Version |
|---|---|
| minds-theater | 0.29.0 |
| minds-theater-wod5e (Battle Mode) | 0.24.1 |
| vtm-chronicle-ambiance (Jukebox) | 0.13.3 |
| vtm-chronicle-beast | 0.2.3 |
| vtm-chronicle-clock | 0.2.3 |
| vtm-chronicle-combat-fx | 0.3.2 |
| vtm-chronicle-core | 0.9.1 |
| vtm-chronicle-costoryteller | 1.9.1 |
| vtm-chronicle-coteries | 0.4.8 |
| vtm-chronicle-export | 0.2.1 |
| vtm-chronicle-forge | 0.67.0 |
| vtm-chronicle-heat (Heat) | 0.1.2 |
| vtm-chronicle-nightdesk | 0.6.4 |
| vtm-chronicle-phone | 0.36.1 |
| vtm-chronicle-phone-bank | 0.4.3 |
| vtm-chronicle-phone-calendar | 0.6.1 |
| vtm-chronicle-phone-calls | 0.10.0 |
| vtm-chronicle-phone-contacts | 0.16.0 |
| vtm-chronicle-phone-dating (Tinder, was Bleedr) | 0.6.3 |
| vtm-chronicle-phone-feed (Twitter, was Nightfeed) | 0.20.3 |
| vtm-chronicle-phone-holdings (Holdings, shown as Airbnb) | 0.4.8 |
| vtm-chronicle-phone-jobs (Dead Drop, was Hustle) | 0.4.0 |
| vtm-chronicle-phone-lifestyle (Lifestyle) | 0.2.2 |
| vtm-chronicle-phone-map (Nocturne Maps) | 1.6.2 |
| vtm-chronicle-phone-messages | 0.14.4 |
| vtm-chronicle-phone-notes | 0.8.0 |
| vtm-chronicle-phone-weather | 0.6.0 |
| vtm-chronicle-scout (Scene Scout) | 0.18.0 |
| vtm-chronicle-soundboard | 0.1.0 |
| vtm-chronicle-stage (Stage) | 0.1.0 (new 2026-12-16) |

`vtm-chronicle-library` is installed but is **not** in this repo on purpose
(see Conventions). Its **Vampire** content is exported read-only to
[`library/vampire/`](library/vampire/README.md) (2,920 items: powers, merits, flaws,
backgrounds, loresheets, clans, bloodlines, predator types, resonances) so Claude
threads can read every real power and merit, full text included (`--full`; the
repo went private 2026-12-09). If the repo ever goes public again, re-run without
`--full` first. Search `library/vampire/index.json`
first, then open the Markdown file it names. Refresh with
`tools/library-export/export_vampire.py` after a new library import. The Forge
does not read it (it reads the installed compendiums in Foundry).


## What changed recently (2026-12-19): Twitter 0.20.3 smart handles

Poorly: an auto-written reply under an SPC's handle should be that SPC's real account with their picture. feed.js `accountKeyForHandle` (index rebuilt at most once a second: profile handles, setupPlan handles, actor-name slugs, city accounts) used in `authorOf` (non-actor entries; city accounts only for crowd replies) and `castActor` (owner included). x-look-smoke check added. Untested in Foundry.

## What changed recently (2026-12-19): Twitter 0.20.2 usual numbers by kind of post

Icarus's note gave 38,742 / 6,183 / 1,207 for ONE pinned tweet and usual likes per kind of post; the setup plan saved the pinned numbers as account-wide usual numbers. setup-plan.js: `normalizePlan` drops usual figures equal to a named tweet's own, `rangeFor` skips an exact figure next to a quoted/pinned tweet, new `kinds` + `readKinds`, `kindFor`, `usualFor`, `renumberByKind` (runs once on the active GM's ready, after reading kinds from the actor's note into old plans). setupplan + history prompts updated. Test `tests/twitter-kinds-test.mjs`. Untested in Foundry.

## What changed recently (2026-12-19): Twitter 0.20.1 numbers that vary

Poorly: all of Icarus's tweets had the exact same stats (1,207 / 6.2K / 39K). A single "usual" figure from the setup note was applied to every tweet (inRange of min = max). `setup-plan.js usualCount/spreadNumbers/swing` spread it per tweet; `respreadPosts` runs once on the active GM's ready to fix old identical history tweets. Test `tests/twitter-spread-numbers-test.mjs`; twitter-setup-plan-test updated.

## What changed recently (2026-12-19): Forge 0.67.0 ask before inventing

Poorly: "if a json or profile doesn't come with certain names or info then it should pause generating and notify me, and I can choose whether I want to give it that context in boxes or let it make it up itself." `scripts/gaps-ask.js` (gapQuestionMessages, parseGapQuestions, gapAnswersBlock, gapKey, gapsPanel). Profile tab: always (checkbox "Ask me about missing details first", ps.askGaps); Create tab: only for a blueprint SPC. One check per request (gapKey of the base request); answers ride in fullRequest / the SPC request. Test `tests/forge-gaps-ask-test.mjs`. Untested in Foundry.

## What changed recently (2026-12-19): Forge 0.66.0 custom powers are made

Poorly: "Make it so that any custom powers/abilities are actually straight up created, and sorted under the correct Discipline." `style.js CUSTOM_POWERS` rule in the sheet and SPC prompts (paths under Blood Sorcery via library path powers, techniques under their main Discipline + amalgam, full system, on top of one-per-dot); `arrival.js customPowerCheck` (sheet patch after the Profile sheet step when the request names a technique/path/homebrew); `build-profile.js customPowers/customPowerFolder/saveCustomPowers` files Forge-written powers as world Items in Forge Custom Powers › <Discipline> (create, update, Revise via revise-world). Test `tests/forge-custom-powers-test.mjs`. Untested in Foundry.

## What changed recently (2026-12-18): Forge 0.65.0 profiles follow the blueprint

Built from a ChatGPT review of the Icarus profile that Poorly pasted. Offered to Poorly on a card ("Build all seven" recommended, "Accuracy fixes only", "Wait for blueprint 11"); built on the branch while the card was open; Poorly picked "Build all seven" (2026-12-19 01:43Z), then copied live (md5) and master. Backup Data/modules/_vtm-backup-20261219-forge-0.64.0.tar. `style.js OPEN_GAPS` (sheet, SPC and profile prompts; brief notes no longer say "fill the gaps"); brief `include` (Must include box, blueprint `include`/`mustInclude`, actor flag `include`, checked by `arrival.js includeInstruction` in profile-tab checkInclude and Revise); profile field `manner` (third MASK AND MIEN bullet, in tighten, motif check, Revise lock group); relationships cap 10 with new counts; statNote cap 2500, required for custom powers, out of word count and tighten; scheme variety and no abstract summary lines; `patch.js mergeProfilePatch` (keepAll for automatic passes, off for the Storyteller's own revision) fixes the whispers wipe. Tier words raised. Tests: `tests/forge-profile-canon-test.mjs` (+ blueprint, profile-book tests, snapshots). Untested in Foundry.

## What changed recently (2026-12-18): Forge 0.64.0 how they came to the city

Poorly: the Icarus profile was born in Texas with no mention of moving to Vegas. The profile prompt asked for the birthplace but never for the move. Now the Mortal Days and Kindred Nights briefs require when, why and how an outsider came to the chronicle city, and `scripts/arrival.js` (pure: arrivalGap/arrivalInstruction) checks it after every Profile tab write (profile-tab.js checkArrival in autoTighten) and every Revise (revise-app.js); a miss gets one patch of mortalDays/nights only, and checkProfile warns if it is still missing. Test: `tests/forge-arrival-test.mjs`; profile-system snapshots updated. Also found, NOT fixed yet (awaiting Poorly's go): the profile's follow-up patch passes (people check, tighten, motif rewrite) can wipe a list such as whispers when the AI sends back only the edited entry (mergePatch replaces the whole array; entries without a title are dropped), which likely gave Icarus 0 whispers. Untested in Foundry.

## What changed recently (2026-12-18): Forge 0.63.0 Import coterie

Poorly asked to import a coterie "so that they exist in the world now": not character sheets, just them (members, their thing, history). Chose light characters for members not in the world yet. Register tab, **Import coterie**: a coterie file (`vtm-chronicle-forge/docs/coterie-file.md`, example JSON beside it) or a pasted write-up sorted by one AI call (`sortWriteUp`, area forge.register, `usePreset: false, motifs: false`, temperature 0.1). One click makes the Coteries group + Domain + roles + visibility, a Register record, a Forge Lore journal (word for word), a Memory section "Coterie: <name>", light SPCs (no dots, flag `vtm-chronicle-forge.light`, folder named for the coterie), the haven in Airbnb held by the group, and members' phone blocks (reuses phone-world applyPhone). Undo per import (Register journal flag `coterieImports`). Code: `scripts/coterie-plan.js` (pure), `coterie-world.js`, `coterie-import-ui.js`; small changes in `register-tab.js`, `world-cast.js` (clan from the light flag), `ai.js` (motifs option), `forge.js` (api). Test: `tests/forge-coterie-import-test.mjs` (64, stand-in documents). Branch `claude/project-thread-y7lqjo`. Untested in Foundry.

## What changed recently (2026-12-18): Twitter 0.20.0 realistic follows

Poorly: accounts had nobody under Following. `vtm-chronicle-phone-feed/scripts/follows.js` (pure, seeded by account key, never saved) gives every account a handful of fitting city accounts (real follows for isFollowing/followingKeys, so the Following tab and Follow button agree; unfollow stored at `profiles.<key>.unfollowed.<target>`) plus a crowd count shown as up to 30 crowd faces + "Plus N". Explicit `crowdFollowing` (setup note, X import) still sets the total. Branch `claude/project-thread-mquckn`. Untested in Foundry.

## What changed recently (2026-12-18): Forge 0.62.0 Phone & city

Poorly asked for the Quick SPC / Profile blueprint JSON and the Forge to hook into the other phone apps, and chose Calls, Contacts, Nocturne Maps, Airbnb and Tinder, with only what the JSON spells out being set up (no AI "auto" filling). New blueprint `phone` block + **Phone & city** fold-out (Create SPC + Profile) + Roster phone button (Phone setup window with Set up / Undo). Code: `vtm-chronicle-forge/scripts/phone-plan.js` (pure), `phone-world.js` (calls each app's api, keeps actor flag `vtm-chronicle-forge.phone` {plan, made, done, at} for re-runs and Undo), `phone-ui.js`. Small API additions: Calls 0.10.0 (setHideId, hidesId, clearNumber), Contacts 0.16.0 (addContact, removeContact, phonesOf), Holdings 0.4.8 (grant quiet, remove), Tinder 0.6.3 (profile `actorId`, AI replies in that character's voice). Not done on purpose: Bank, Dead Drop, Messages, Calendar, Coteries (offered, not picked); no Revise fold-out (the Roster window covers existing characters). Test: `tests/forge-phone-setup-test.mjs` (mocked apps). Branch `claude/project-thread-k0ndl5`. Untested in Foundry.

## What changed recently (2026-12-17): Twitter 0.19.0 Write the replies

GM tweet menu → Write the replies… (who: words lines from characters by name/@handle, exact likes/retweets/reply total); `api.post({by, replies, likes, retweets, replyCount, minutesAgo, video})` and `api.addReplies`. Branch `claude/project-thread-y5t07f`.

## What changed recently (2026-12-17): Twitter 0.18.0 setup note carried out exactly + Forge 0.61.1

Poorly asked that every detail of an SPC's Twitter setup note is done accurately (named tweets, named fans/stalkers/trolls/haters in replies, reply counts). New `vtm-chronicle-phone-feed/scripts/setup-plan.js` + AI job `setupplan` turn the note into a plan stored at `profiles.<actorId>.setupPlan`; feed.js applies it to the account, the written history and every later fan wave. "Nightfeed" labels say Twitter. Branch `claude/project-thread-y5t07f`. Untested in Foundry; existing accounts change only when the GM presses Rewrite account on the sheet's Twitter button.

## What changed recently (2026-12-16): Forge 0.61.0 dossier voice

Plain voice rewritten as a Storyteller's dossier (facts, no scenes, no closing lines, no metaphors); profile
briefs and Quick SPC hooks/secrets ask for facts; new check patterns; preset update v5 rewrites the
SPC/Profile/Profile Prose presets' examples. The Memory page STYLE, AESTHETIC & VOICE ("NARRATIVE VOICE:
Cinematic, vivid") still goes to every profile request; changing it needs Poorly's yes.

## What changed recently (2026-12-16): Core 0.9.1 SPC picker re-reads the folder

Poorly asked why new pictures in the SPC folder needed a Foundry restart. The
Core portrait picker (used by Forge, Nightfeed, Phone, Theater) cached the
folder list for the whole session. It now re-reads on every open (old list
shown first, redrawn if it changed); `faces()` re-reads after 20 s. Live, untested in Foundry.

## What changed recently (2026-12-16): Co-ST 1.9.0 craft playbooks

scripts/playbooks.js: five playbooks (session, character, world, challenge, dialogue) picked per Talk message by keywords (plus the last two Storyteller messages), at most two, sent only with that message. Quick depth skips them. Trace line "Playbook: ...".

## What changed recently (2026-12-16): Forge 0.60.0 House Voice rewrite + Co-ST 1.8.2-1.8.4

Forge house-voice-update.js (Poorly approved the new text; old kept as preset lvbn_house_voice_original). Co-ST 1.8.2 ANSWER THIS closing, 1.8.3/1.8.4 SPOKEN_VOICE for SPC dialogue.

## What changed recently (2026-12-16): Co-ST 1.8.1 propose_edit

In-place word edits in journals (HTML or markdown) and Memory: reach.js editPassage (pure), reach-world.js applyEdit, undo via card.made pageText/section.

## What changed recently (2026-12-16): Co-ST 1.8.0 Vesper starts the session

propose_session card (cards.js/tools.js/reach.js; reach-world.js applySession opens the Run tab and calls app.work(startRun)); run.plan (runner.js newRun/normalizeRun) feeds outlineRequest. 1.7.3 added the run's Close button (closeRun). Untested in real Foundry with a real model.

## What changed recently (2026-12-16): Forge 0.59.0 + Co-ST 1.7.2 models per part

0.59.1: model-picks.js fills empty boxes once on ready with Claude's Opus/Sonnet/Haiku picks (client setting modelPicks).

Connection tab card "Models for different things" (client setting areaModels: {areaId | 'group:<name>': model}). preset-areas.js readModelMap/modelForArea (sub -> area -> group -> ''); ai.js getConnection(area) + modelMap(); Forge chat() and Co-ST callModel pass the area. usageLine names the model. Untested in real Foundry with a real second model.

## What changed recently (2026-12-16): Co-Storyteller 1.7.1 Talk token diet

agent.js HISTORY_CHARS 240k -> 60k; keptTurns (first + last 2 user turns keep context, others send display only; skip keys come from kept turns via message.keys); thinking = runner.js thinkingFor(depth). persona.js rounds Quick 1 / Normal 3 / Deep 6, narrower autoDepth Deep words, plain-talk rule in HOW YOU WRITE.

## What changed recently (2026-12-16): Stage 0.1.0 (performances in a background window)

Poorly wanted Velvet's (dancer) and Astraea's (singer) performances shown in Foundry: the player's videos, only certain
timestamps, NOT the focus of the scene: a movable window in front of the scene and behind the portraits, with a way to
"bloom it up". New module `vtm-chronicle-stage`:
- Routines (world setting `library`): video (YouTube link or Foundry file) + cuts (`1:12-2:40 label`, one per line), performer, loop, Jukebox dip, volume. Only the cuts play, back to back (`cuts.js` maps "show time" to video time).
- The show on stage is one world setting `show` (GM writes). Clock `{ playing, at: serverTime, pos }`; every client re-syncs 4x a second (seek if >0.8 s off), so cut jumps land together. 1.5 s lead-in on start.
- Placement (`view.js`): Mind's Theater active -> inside `.mt-cam-drift` between `.mt-sky` and `.mt-fg` (zooms with the camera, portraits in front); otherwise its own `#vtm-stage-layer` right after the Theater/board, under `#interface`. Moving between them rebuilds the player and re-syncs.
- Bloom (shared, Alt+B, double-click, `/stage bloom`): centred at 74% width, a huge box-shadow dims what is behind; portraits stay in front. Players can bloom/move/mute/hide their own copy.
- GM panel (Playlists tab button, Alt+V, `/stage`): routine cards, editor, GM-only preview with scrubber and Mark in / Mark out, now-on-stage controls with clickable cut list.
- Ambiance 0.13.3: Jukebox dip now keeps one depth per source (Soundboard, Stage), lowest wins. Stage fires `vtm-chronicle-stage.duck`.
- Tests: tests/stage-cuts-test.mjs (41), tests/browser/stage-smoke.mjs (29, needs ffmpeg; GM + player tabs share settings via localStorage). YouTube playback and the real Theater are untested (no YouTube from the container).

## What changed recently (2026-12-16): Keep out of the Chronicle (Core 0.9.0)

Poorly asked for Nicolette 'Nitro' De'Luca, Isabella 'Bella' Moretti and Vincenzo Armani to be taken out of the Chronicle in every way: they belong to another chronicle that uses none of the suite, and only need their sheets to roll.
- Core 0.9.0 `scripts/kept-out.js`: actor flag `flags.vtm-chronicle-core.keptOut`; Actors right-click *Keep out of the Chronicle* / *Bring back into the Chronicle* (GM); keeping out purges suite data (other suite flags on the actor, Wire + Beast nightLog entries, Theater actorShelf, Calls numbers, Co-ST prep draft rosters). The Wire drops any event about a kept-out actor. A one-time seed (`keptOutSeeded` world setting) flags the three on the first GM load.
- Every module: `const chronicleActors = () => ...filter(!keptOut)` replaces `game.actors.contents/filter/find/map` (57 files). Roll/actor hooks skip kept-out speakers (Beast `isKindred`, Battle Mode strikes/feel/auras/chronicle, Combat FX, Co-ST runner/live, Ambiance muffle); Forge Revise and Nightfeed sheet buttons, Theater shelf/menu skip them. `game.actors.get(id)` lookups are left alone (their stored ids were purged).
- **Rule for new code:** never list `game.actors` directly; use the file's `chronicleActors()` helper, and guard new roll/actor hooks with the keptOut flag.
- Test: tests/kept-out-test.mjs (13). Untested in real Foundry.

## What changed recently (2026-12-16): Mind's Theater 0.29.0 Scenes tab sort

Poorly asked for "most recent" sorting per folder. Top bar "A to Z / Newest first" (all folders, resets per-folder picks); each folder header `.sv-fsort` toggles its own (localStorage `minds-theater.sceneSort`). Card `when` = scene `flags.minds-theater.filedAt` (set by a preUpdateScene hook in main.js whenever `folder` changes) else `_stats.createdTime`; backdrop `filedAt` (library.js moveToFolder / markBackdrops) else `added`. Rules `sortCards`/`sortOf` in folder-rules.js; tests/minds-theater-scene-sort-test.mjs + browser smoke. Untested in real Foundry.

## What changed recently (2026-12-16): Scout 0.18.0 real-photo look

Poorly asked how to get life-like generated art; the review found the world's saved vibes (350-590 words, Never list banning grain/noise/soft focus, "clean, sharp" Always) caused the glossy look and prompt words leaking into pictures. 0.18.0: scripts/vibes.js (PROMPT_SET 2, upgradeVibes keeps "Old · <name>"), world setting promptSet, run by upgradePrompts on ready (GM). helper DEFAULT_STYLE matches. Model list adds or:google/gemini-nano-banana-3 (NB3) + GPT Image 2.6 Sunburst/Flare; #bumpModel moves a client to NB3 once (client setting modelBumped; set when the GM picks a model). #placeGuide picks a real photo (named place hit, or AI look fit >= 8 when the text is the search) and sends placeRef; helper guide_note leads with it, candidate guide: true. Cards show the model; saved .json keeps model + prompt. Tests: scout-openrouter (place guide), browser smoke. Untested against real UnoRouter / Nano Banana 3.

## What changed recently (2026-12-16): Co-Storyteller 1.6.2-1.6.3 thinking

Poorly saw "Writing JaTaveon Shaw's dialogue… (0 characters)" for minutes: high Thinking in the Forge Connection. 1.6.2: model.js `beat` (1 s status tick) + reasoning-delta count, runner.js progressLine. 1.6.3: callModel `thinking` option (only lowers), runner.js thinkingFor (Quick none, Normal low, Deep the Connection's); outline keeps the Connection's, name pocket none. START_WHERE_LEFT also says "resumes the same night" = tonight, never "last night".

## What changed recently (2026-12-16): Co-Storyteller 1.6.1 + Scout 0.17.1 Set as scene in the Co-ST window

Scout api.generate resolves with the candidate (throws on failure); api.thumbOf(c), api.setScene(id, name) (#saveOne force 'theater': Theater backdrop, else makeScene + activate). Co-ST scripts/pictures.js (in-memory key -> state, onPicture listeners redraw both windows), pictureHtml on picture cards and Runner places, bindPictures. Not yet tried with a real generation.

## What changed recently (2026-12-16): Co-Storyteller 1.6.0 + Scout 0.17.0 pictures of places

Scout api.generate({ prompt, title }) (SceneScout.generateFor fills genText and runs #onGenerate). Co-ST: runner.js picturePrompt (camera-only), "Picture it" on Runner place entries (runner-app.js scoutGen), card type picture / tool propose_picture (waits for the click; applyPicture in reach-world.js fires Scout without awaiting). Poorly asked 2026-12-16. Not yet tried with a real generation.

## What changed recently (2026-12-16): Co-Storyteller 1.5.2 start where they left off

runner.js START_WHERE_LEFT is added to outlineRequest: each PC opens where WHERE THINGS STAND NOW / the last recap left them unless the focus moves them. Poorly caught dry run 2 sending Astraea and Melony to the Lucky Seven; that came from the test focus, but the rule now guards real nights.

## What changed recently (2026-12-16): Co-Storyteller 1.5.0 depth dial

Poorly asked for it after the dry run (1-3.5 min per request). runner.js DEPTHS/depthNote; runner-world.js runnerDepth/setRunnerDepth, askJson appends the note (dial:false for outline and pocket), context() trims to 24k chars on Quick unless full; runner-app.js dial in quickbar. Not yet timed in Foundry.

## What changed recently (2026-12-16): Co-Storyteller 1.4.0 dry-run fixes

Ran a real dry run with Poorly's own connection (updates/dry-run.js, pasted in Poorly's console). Writing quality was strong; problems fixed in runner.js / runner-world.js: storySoFar now adds PEOPLE ALREADY IN TONIGHT'S STORY (castTonight) and FACTS ALREADY SAID (factsTonight); turnRequest adds the prepared branches' reveals; str() gives fields >=150 four times the room and cuts on a word; askJson retries once on an empty answer. Still slow: 1 to 3.5 minutes per request on Poorly's model.

## What changed recently (2026-12-16): Co-Storyteller 1.3.3 window opens again

The real cause of "Co-ST won't open": runner-app.js had a class field `form = {...}` that shadows ApplicationV2's `form`; Foundry 14.360's `_attachFrameListeners` calls `this.form.addEventListener`, so every render rejected. Renamed to `startForm`. Rule: never name an ApplicationV2 field `form`, `element`, `window`, `position`, `options`, `state` or `id`. Found from the live console (joined as Mutt in the built-in browser).

## What changed recently (2026-12-16): Co-Storyteller 1.3.2 load fix

Co-ST would not open: tools.js built LOOKUP_TOOLS at load time with `APPS` imported from reach-world.js, which imports tools.js back (TDZ: "Cannot access 'APPS' before initialization"). `APPS` moved to pure reach.js. Check for this class of bug: import every scripts/*.js first in Node with stubbed Foundry globals; each must load.

## What changed recently (2026-12-15, night): Co-Storyteller 1.2.0, Vesper's full reach

Poorly asked for Vesper to reach EVERYTHING (Memory, actors, creating actors, Dead Drop missions, Tinder profiles…) and approved the rule: behind the scenes applies at once with Undo, anything players see waits for a click.
- Pure: `reach.js` (SHEET_TRAITS + `parseSheetLines`/`changedValue`, `autoOK`/`waitReason`, text formatters for each app and the Runner). World: `reach-world.js` (`readApp` for deaddrop/tinder/twitter/airbnb/bank/map/contacts/clock, `readSession`, `autoFacts`, appliers for sheet/profile/account/listing/contact, `undoMade`).
- cards.js: new types sheet, profile, account, listing, contact; job gains steps/risk/deadline/crewMax/send. `oneOf` no longer returns "undefined" for a missing value.
- apply.js: `appliesAtOnce(card)` replaces the fixed list; appliers record `card.made` and snapshots cover org/boon/place/journal, so Undo works for all of them. Auto-made SPCs skip the portrait window and get no Twitter account.
- Module APIs added: Dead Drop 0.2.5 `offer`, `remove`, richer `suggest`; Tinder 0.6.1 `removeProfile`, `setActive`, `secret`; Holdings 0.4.6 `saveListing`, `deleteListing`.
- Tests: costoryteller-test (267), new costoryteller-reach-test (fake world: sheet edit + Undo, profile, listing, job draft/send, contact, readers). Untested in real Foundry.
- 1.2.1 (Poorly: tweets as other accounts + find usability gaps): Nightfeed 0.17.1 `cityAccountFor` in apiPost (persona name/@handle of a city account posts as it; api.cityAccount); Co-ST same-name upsert for Tinder profiles/Airbnb listings (`profileEdit`/`listingEdit` undo, editing a visible one waits via autoFacts.shown), job card `id` sends an existing draft, new cards settle (propose_job_result -> jobs api.resolve) and heat (propose_heat -> feed setHeat). Tests: reach-test + city-feed-smoke (34; needs HANDLEBARS + NODE_PATH with playwright).
- 1.3.0 (Poorly: "She should be able to do EVERYTHING"): cards money/event/time/weather/grant/bill/dm/scene/remove (reach-world appliers), sheet Add:/Remove: items (findItem: world items then Item packs), contact remove, GM pins + private events auto with Undo (Maps 1.6.1 removePin, Calendar 0.6.1 removeEvent/dateKey/tonightKey), manual Apply goes through applyNow so clicked cards keep Undo, card header falls back to the type label. Delete keeps a toObject copy on card.made for Undo.
- Note: `node --check` missed an unescaped apostrophe in tools.js; parse with acorn (sourceType module) or import the file to be sure.

## What changed recently (2026-12-15): Forge 0.57.0 plain voice + purple check

Poorly found SPC writing (Sebastian St. Clair) "flowery, poetic, purple". 0.57.1: the rule says GTA-style (mission brief x Vegas tabloid, spirit of GTA only) instead of "crime reporter". 0.57.3 (2026-12-16): that overcorrected into clipped epigrams/labels/twist endings (Evangeline Beaumont); the rule now asks for ordinary 12-25-word sentences and purpleMatches also flags colon labels, "until X becomes Y", "and enjoying it", mirrored epigrams, 3+ short sentences in a row. 0.57.4: preset-plain-update.js applies the plain-voice bundle changes to the GM browser's own presets once on ready (client setting plainUpdate=3), so no Import all is needed; only presets still holding original/earlier-plain-voice text are replaced. Test: tests/forge-plain-preset-update-test.mjs. 0.57.5: "not A. B is." reversal pattern; purpleHits threshold 1 for passages under 150 words (schemes, whispers), 2 for longer. Cause: Sebastian's Mortal Days
dates from 2026-12-02 (before the Sin City presets and layering), written only with the built-in profile
prompt, which asked for "publishable" prose, "evocative" subtitles and section briefs in critic language;
the presets also described style with adjectives (textured, evocative, vivid). Fix: style.js PLAIN_VOICE
(in spcSystemPrompt, sheetSystemPrompt, profileSystemPrompt), purpleMatches/purpleHits (2+ tics per prose
field) merged into profileMotifHits/spcMotifHits so every after-write check rewrites them; world setting
`plainCheck` (tick box in Keep out of the writing). Re-tuned preset bundle (House Voice, SPCs, Profiles,
Profile Prose, Items + 4 house banned phrases): /mnt/project-files/build/forge-presets-plain-voice/ and
Downloads\LVbN_ALL_AREAS_PLAIN_VOICE.json; Poorly imports it in Opera (Import all replaces the list).
Old profiles keep their purple text until revised. Tests: tests/forge-plain-voice-test.mjs; prompt
snapshots updated. Not tried in Foundry with a real model.
One-off pass for the 12 Session 03 SPC profiles: tools/chronicle-updates/plain-voice-pass.js (live at
modules/vtm-chronicle-forge/updates/; run(), run({ dryRun: true }), run({ names: 'all' }), restore();
backup journal "Plain voice backup"; rewrites only flagged profile fields, never the sheet or items).
Tests: tests/forge-plain-voice-pass-test.mjs (fake Foundry). Victor Bengazi and Ambrose have no Forge
profile (hand-written notes only), so the pass skips them.

2026-12-16 (Forge 0.58.0 + Co-ST 1.7.0): the voice test (updates/voice-test.js, Poorly ran it) showed
Forge profile requests now come out plain with or without the presets and the STYLE page, and
Ọdẹwálé's real profile scored low. The purple that was left is in the Session Runner: it had no
preset, so it got only the House Voice ("short declaratives ... Sensory first: heat off the asphalt,
a slot bank humming"), which outranks task rules, plus Vesper's "novelist's instincts ... sensory
detail" and the old "song bleeding through a wall" rule. The dry runs read like a novel (things acting
like people, fragment roll-calls). The purple check had missed this kind of thing, which is why earlier
scores looked clean. Fix: Runner preset "15 | Session Runner — Table Talk" added by the preset update
(v4, House Voice untouched), READ_ALOUD_VOICE in runner.js (1.6.4 rules + no personified things or
similes), persona line, and check patterns. A/B test: vtm-chronicle-costoryteller/updates/runner-voice-test.js.

## What changed recently (2026-12-15): chronicle data brought up to Session 03

Not a module release. `tools/chronicle-updates/session3-update.js` (+ `.json`) is a one-off
GM script that brings the live world's Forge data up to the Session 3 recap: a "Session 03"
History page, "The story so far", the Memory pages WHERE THINGS STAND NOW / PLAYER COTERIE /
Buy-In conclusion / Bellagio salon / Buy-In authorization, and targeted fixes to 13 Forge
profiles (Sebastian, Vincent, Quinn, Miriam, Ricky, Gideon, Mia, Sienna, Evelyn, Travis,
Billie, Blud) plus SPC hooks for Vic and Ambrose. Canon rulings by Poorly: keep Lucky Seven /
Martin Bell (Session 3's "Lucky Star"/"Marcus" were a table slip); Sienna's sire is now
Evelyn Rockefeller (Dante is her handler); Mia's sire Dr. Hannah = the profile's Hanne Stäbler.
Copied to the live install at `modules/vtm-chronicle-forge/updates/`. Run as GM:
`import('/modules/vtm-chronicle-forge/updates/session3-update.js').then(m => m.run())`;
it backs everything up into the journal "Chronicle update backup (Session 03)" first, and
`m.restore()` undoes it. The `.py` files rebuild the JSON from the world DB snapshot.

## What changed recently (2026-12-15, evening): Co-Storyteller 1.1.0, Runner QOL

Poorly picked 1, 3, 7, 8, 9 and 10 from a list of ten. Engine in runner-world.js, pure parts in runner.js, UI in runner-app.js:
- Warm start: `warmUp(run)` after writeOutline pre-writes the first place (`placeData`) and SPC (`dialogueData`) into an in-memory map; `describePlace`/`writeDialogue` use `takeWarm`. World setting `warmStart`.
- Rolls: `parsePool` maps pool text to wod5e paths (disciplines.sorcery / alchemy). `requestRoll` with how 'ask' whispers a chat card (flag rollAsk; button bound on every client by `installRollCards`, which is called in init) or 'here' calls `WOD5E.api.RollFromDataset` (selectDialog false, valuePaths, selectors, difficulty). The lead GM's createChatMessage watch (`onRollMessage`) matches pending requests, logs a 'roll' entry and calls `onRolled` listeners (the dialogue's Answer box).
- People: the store journal flag `people.<key>` (normalizePerson); `rememberFrom` after every dialogue/turn (turns now return `remember`); `memoryBlock` goes into dialogueRequest. `makeSheet` uses Forge api.quickSpc.
- Beast watch: entry kind 'beast' (`beastNote`, COMPULSIONS by clan) on Hunger crossing 4 (`watchHunger`, primed per run) or messy/bestial rolls; `fitBeast` asks the model. World setting `beastWatch`.
- Night clock: `nightClock` + `gameNow()` (Calendar), dawn 6 AM.
- Name pocket: `run.pocket` (5), `fillPocket` (Real Names, else `pocketRequest`), `usePocket` settles, `skipPocket`, `returnPocket` on End.
- Smoke test covers all six (13 AI requests). Untested in real Foundry (wod5e roll dataset `difficulty` and the renderChatMessageHTML button are the parts most likely to need a tweak).

## What changed recently (2026-12-15, later): Co-Storyteller 1.0.0, rebuilt as Run + Talk

Poorly found the Co-ST window too cumbersome and chose to rebuild it as two tabs only, with a baked-in persona editable in settings.
- `scripts/app.js` is now `CoStorytellerApp extends SessionRunnerApp`: a nav bar (Run session / Talk with {name}, conversation drop-down, New, Delete, coterie, gear) wraps the template part (`.vtm-co-shell`; the part element is moved, not replaced, so re-renders swap it in place). `openCoStoryteller({ tab, message })`; a message opens Talk. Masks button, Ctrl+Shift+K and the Forge Co-GM tab open it; Alt+Shift+R opens Run.
- Removed: overview-tab.js, city-tab.js, prep-tab.js, live-tab.js, card-panel.js, the `buttonOpens` setting and right-click swap. Their data modules (loop/prep/board/live-world/reset) stay because agent/tools/Night Desk use them. Night Desk Tonight: `desk-link.js` falls back to the running Session Runner when there is no old-style night; its help buttons ask the Runner.
- Persona: `persona.js` DEFAULT_NAME "Vesper", DEFAULT_PERSONA = Poorly's wife (nerdy manic-pixie goth, native of `{city}`, veteran VtM ST, bestselling author). The Runner system prompt also carries the persona (ideas only; read-aloud and SPC lines stay in the world's voice). operatingRules: memory/notes/threads/board cards apply at once with Undo; never propose texts, calls, posts, pins or chat unless asked.
- `scripts/persona-settings.js`: settings window (gear, or Configure Settings menu `personaMenu`): name, persona (default shown in full, stored as '' while unedited), Back to default, Quiet table, Advanced, Start fresh.
- Tests: costoryteller-test 210/0, runner-test, forge-preset-areas 36/0, browser smoke `tests/browser/runner-smoke.mjs` (now opens via app.js and also checks Talk and Settings). Untested in real Foundry.

## What changed recently (2026-12-15): Co-Storyteller 0.13.0 Session Runner

Poorly: too much automation; wants one smooth "start sesh" flow with an intro, place descriptions as they
come up, branching SPC dialogue, random encounters, missions, events, reading PC and SPC Hunger/Health, and
no automatic texts unless asked. New window `runner-app.js` (pure logic `runner.js`, Foundry side
`runner-world.js`, `styles/runner.css`): Start session -> outline (intro, scenes, places, SPCs, missions,
events, d10 encounters); table strip of PCs + SPCs met (Hunger pips with +/-, Health/Willpower boxes,
Humanity/Stains, live via updateActor); quick bar (They go to / They meet / Encounter / Event / Mission /
Ask / note); feed newest-first with Post-to-chat; dialogue branches + "Answer" continues from what a player
says; Recap -> Forge addRecap; End -> GM journal "Session: <title>". Runs stored on GM journal flag
`isRunner`/`runs` (8 kept), active id in world setting `runner`. Mask button opens the Runner (right-click
Co-ST; client setting `buttonOpens`), Co-ST "Run session" tab, Alt+Shift+R, api.runner/api.quiet.
Quiet table (world `quietTable`, default on, applied once by `quietFirstDone`, old values in `quietSaved`):
Dead Drop textOffers/crewChat, Twitter cityPulse/fanComments/aiFans/brandDeals/autoExposure/npcReactions/
npcReplies/hunters off, Tinder aiReplies auto->draft. Forge 0.56.1 adds preset area `costoryteller.runner`.
Tests: tests/costoryteller-runner-test.mjs, tests/browser/runner-smoke.mjs (fake Foundry + scripted AI).
Not tried in real Foundry with a real model.

## What changed recently (2026-12-14): Co-Storyteller 0.12.0 generator names

agent.js: when the message matches NEW_PEOPLE_WORDS and Forge Real Names is on, takeRealNames (fallback
mix, cast 8) and a "NAMES FOR NEW PEOPLE" block go with the message; settleRealNames after the turn
(reply + card data), ref "Co-Storyteller". Imported via forge-bridge.js from Forge names.js. Not tried
with the real Name Bridge.

## What changed recently (2026-12-13): Co-Storyteller 0.11.0 simpler and sharper

Poorly found Co-ST lackluster and too complicated. Six fixes from real conversations plus a simpler
layout: tabs Talk / Prep / Tonight, gear for Chronicle loop / City / Library / Settings, status line
on Talk, automatic depth (persona.js autoDepth), named characters' sheets sent with the message
(tools.js namedActors), `read_characters` tool, "HOW YOU WORK WITH THE STORYTELLER" rules in
operatingRules, table snapshot only from Tonight/Prep or table words, text beside tool calls kept,
AUTO_TYPES (memory/person/thread/board) applied at once with Undo (apply.js applyNow/undoCard), agreed
board entries port their Memory/person parts automatically. Node tests pass; not tried in Foundry.

## What changed recently (2026-12-13): Scout 0.16.0 Night fix keeps the room

Poorly: Night fix always opened up doors/windows. Cause: `fixup_prompt` listed
outdoor lights (street lights, neon, headlights, dark sky) and appended the whole
house style as instructions. Now a strict relight: keep walls/windows/doors/
objects, indoor = own lamps + dark glass, style and refs for colour/mood only,
nothing new in outfill, no image-search lookup on edits. Helper VERSION 0.16.0
(restart). Not tested against a real model call.

## What changed recently (2026-12-14): Forge 0.56.0 "Rules used" + layered presets

Poorly couldn't tell whether the Forge follows their Instruction Presets (the 44-preset bundle) for
SPCs. Trace: every SPC path already sends area `forge.spc` (Create tab + its fix-up passes, Quick SPC,
Revise) and profiles `forge.profile.sheet`/`.prose`, so presets did reach them. Gaps fixed:
`style.js parseMotifs` capped the joined Keep out + banned list at 40 (the house list's last phrases were
never checked; now 200); Quick SPC (Night Desk, Co-ST cards) and Revise had no after-write banned-phrase
check (now `spcMotifHits`/`changedProfileMotifHits` + one rewrite; fine-tunes only check changed fields);
`resolvePreset` sent only the most specific preset, so the bundle's default House Voice and parent
presets (Profiles, Twitter, Tinder, Dead Drop) never went anywhere: new client setting `presetLayer`
(default on) stacks default -> area -> sub-area (`mergeLayers`, `reminderMain`). New `rules-ui.js`:
`ai.js sentLog` (last 40 requests with layers/parts), `rulesSummary`/`rulesUsedHtml` fold-out under
Create SPC, Profile and Revise results, actor flag `rulesUsed` (Revise head "Last written with"),
`api.quickSpc` returns `rules`. STYLE_PRECEDENCE now also outranks older style notes in the Chronicle
Memory. Tests: tests/forge-rules-used-test.mjs. Not tried in Foundry with a real model.

## What changed recently (2026-12-09): Forge 0.51.0 Revise + sheet-filling fixes

Poorly asked to revise whole existing characters (player sheets and SPCs, Forge-made or not), and
reported Dahlia du Pont's sheet (blueprint import) had 1-dot Backgrounds, no powers and one lumped
gear line. New `scripts/revise.js` (pure: sections, diff, locks, combine, read-back of hand-made
actors, legality, V5 XP cost), `revise-world.js` (readCharacter, saveRevision with itemPlan and
keepTracks, snapshots in the "Forge Revisions" journal folder, undoRevision), `revise-app.js` (the
window; sheet title-bar feather button, Roster feather, `api.revise(actor)`). Fixes:
`build-item.js` fitHitToSpec (compendium copies keep the sheet's dots/text) and zeroDropped,
`blueprint-lock.js` mergeEntry + sheetGaps, `spec-item.js` splitLumpedGear, prompts ask for
descriptions/one item per entry/powers per dot. 0.51.1: `people-facts.js` gives the profile step the sheet facts + Forge Lore journal of every existing character it touches, and re-checks the finished profile against them (Sterling/Sebastian bug); `world-cast.js` factsOf. 0.51.2: cast entries carry `rels` (profile relationships + sire) and `epitaph`, sent with each mentioned person (Dahlia/Vincent bond). 0.52.0: `places-facts.js` (placeIndex over Forge Lore journals, hand-written journals named for a place, Maps pins, Holdings props/listings, Register orgs, cast places; worldFactsFor/worldFixInstruction) feeds named people AND places into Create-tab SPCs, Profile and Revise, with one after-check each (Create SPC now also gets the people check). Tests: tests/forge-places-test.mjs. 0.53.0: Quick SPC -> full character (Roster arrow button, Revise window button, api.convert): `convert-world.js` conversionStart fills the Profile tab, saving makes a new actor and moveActorLinks rewrites the old id/uuid in suite world settings, user/journal/actor/item suite flags, journal @UUID links, coterie system.members and scene tokens; old SPC renamed "(converted)", flag convertedTo, moved to "Converted SPCs", left out of the cast. Tests: tests/forge-convert-test.mjs. 0.54.0: Backgrounds/Merits/Flaws carry a `title` (spec-item splitTitle/titledName); items are named "Resources (The Booty Ho' & Entertainment Empire)", compendium lookup still uses the plain name. 0.55.0 (+ Co-ST 0.10.1): the "Keep out of the writing" list (avoidMotifs) is added to EVERY chat() request by ai.js withMotifRule (and Co-ST model.js), new default words compact/accord/concord/charter/protocol/tally/registry/archive added once to saved lists (setting motifsAdded). 0.55.1: blueprint ties match loosely (blueprint.js looseMatches: quoted nicknames/brackets ignored, short name = the one actor holding it). 0.55.2: default motif list trimmed to naming words (plain nouns record/file/document/archive/protocol/registry/receipt/catalog/inventory dropped, also from saved lists once, motifsAdded=56); profile motif rewrite runs 4 fields at a time, 2 rounds. 0.55.3: profile prose caps raised (domain/tools/schemes/relationships 2000 chars...) and spec-profile sentenceClip ends overruns on a whole sentence. Tests: tests/forge-revise-test.mjs. Not tried in
Foundry with a real model yet.

## What changed recently (2026-12-09): Co-Storyteller 0.10.0 Start fresh

Poorly wanted a soft reset after starting Co-ST before the court's sheets were done. New
`scripts/reset.js` (Persona tab panel): archives instead of deleting. Each chosen journal
(flags `isConversations`, `isCity`, `isPrep`, `isLibrary`) is renamed, moved into the
"Co-Storyteller archive" folder, flag swapped for `archivedFlag`; settings `night`/`seeds` and
the `night`/`runSheet` flags on session journals are copied into an archive journal (flag
`archive`) and cleared. Restore puts back what has not started over since. Window restarts via
hook `vtm-chronicle-costoryteller.fresh`. Mock-tested in Node; not tried in Foundry.

## What changed recently (2026-12-09): Maps 1.6.0 place photos and pin colours

Poorly asked for a colour picker for the map's pin icons and Google-Maps-like photos for places.
New `scripts/v2/photos.js` (strip on the place/pin card, viewer, Google Images grid, Add photos)
and `scripts/v2/photo-rules.js` (pure). Automatic photos come from Wikimedia Commons
(`nearcoord:600m,lat,lng <name>` search, then geosearch nearby; OSM `wikimedia_commons`/`image`
and Wikidata P18 when the details have them), straight from the browser (CORS `origin=*`).
Unsplash search reuses Scene Scout's helper `/crowdpics` (no helper change) and re-cuts the
square face crops wide; it only works on the PC running the helper, so players start on the
Wikimedia tab. Added photos live in each user's map store, flag `photos` ({setId: {name, lat,
lng, itemId, list, hide}}). Pin colours: world setting `pinColors` (GM, everyone) and
`prefs2.colors` (personal), applied through host.itemColor; the pin editor has an "Any" colour
well. Tests: tests/nocturne2-photos-rules-test.mjs, tests/browser/nocturne2-photos-smoke.mjs.

## What changed recently (2026-12-09): Coteries 0.4.7 tidy group folders

Poorly's Actors sidebar showed coterie/organization rows as centered bars of
different widths and colours. Cause: Foundry lays a directory row out as a
centered flex row; wod5e (and our drawNestedGroup) make the group row a
column, so each `.group-header` shrank to its text and sat centered; wod5e
also colours by group type (coterie red, others grey, collapsed darker).
0.4.7 is CSS only (end of `styles/coteries.css`, scoped to
`#actors, .actors-sidebar`): full-width left-aligned headers, one height and
colour, nested `.subdirectory` indented with a guide line. Live; not yet seen
in Foundry by me (Poorly checks).

## What changed recently (2026-12-09): Bleedr 0.4.0, the Tinder look; 0.5.0 called Tinder

0.6.0: real Plus/Gold/Platinum (scripts/subs.js): Bank payBill + Lifestyle monthly bill, flag `sub`; Rewind needs Plus, Gold reveals Likes (likedYou = instant match), Platinum Priority Likes + Super Like notes, Boost $7.99 or free monthly for Gold+.
0.5.0: Poorly said copy Tinder EXACTLY, so the app name is now Tinder (one-time move of the old
default via hidden world setting `renamedTinder`), Likes tab with Likes/Top Picks segments, Discovery
Settings sheet, gold Likes tile, video icon, Block row, verified tick, Tinder push wording.

Branch `claude/project-thread-2lhyoc`. Poorly asked for Bleedr to match Tinder the way Nightfeed
matches Twitter. New world setting `look` (tinder default | classic); `scripts/tinder-view.js` draws
the Tinder look (renderPlayer hands over to it), CSS scoped `.nc.nc--t`; classic is untouched.
Rewind = store `unswipe` (only while the like is pending/declined; the auto answer skips a rewound
like), Boost = actor flag `boostUntil` (+10 to matchChance for 30 min). Profiles gained `photos`
(up to 5 extra, editor thumbnails). Client setting `showGame` = the droplet (Hunger strip, hunt
result). App name stays Bleedr (world setting); icon/colour switch to flame/pink-orange with the
look. Test: `tests/browser/tinder-look-smoke.mjs` (PICS=dir for nicer screenshots). Untested in Foundry.

## What changed recently (2026-12-08): night hours, dawn warnings, payday, sideways phase 6

Branch `claude/project-thread-hgszwy` (master + Holdings 0.4.1 from 4vflub).
- **Night hours** (Poorly): Kindred wake-up 19:00, dawn 06:00. Phone 0.36.0 owns them (settings
  `sunsetTime`/`sunriseTime`, renamed "Night hours: ..."; `phone.nightHours()`; a one-time lead-GM
  switch via `nightHoursVersion`). Calendar 0.6.0 `getNight` uses them instead of Weather's real
  sun times; Weather 0.6.0 `climate.setNightHours` makes its sunrise/sunset the same; Clock 0.2.3
  To dusk/To dawn go through Calendar `advanceToSun`.
- **Dawn warnings** moved into Calendar 0.6.0 (`agenda.dueDawnWarning`, world setting
  `dawnWarnings` default 60/30/10, per-user bell = user flag `dawnAlerts`, GM off by default).
  Phone's own sunrise warnings stay quiet while Calendar `api.dawnWarnings` is true.
- **Payday**: Lifestyle 0.2.1 `runPayday` is OFF by default (Poorly): world setting `paydayDay`
  (0 = off, 1-28; picker on the ST list page; changing it clears hidden `paydayMonth`, so it
  never pays on the spot) calls Bank `api.payday({ month, skipPaid })`; accounts carry
  `paydayMonth`, manual Payday buttons mark it too. Bank 0.4.2: per-character `pay` on the
  account (null = money table), op `stPay`, `api.payOf/setPay`; editable on the Bank ST account
  page and the Lifestyle ST character card. (0.2.0's `autoPayday` setting is gone.)
- **Sideways phase 6**: Dead Drop 0.2.1 + Holdings 0.4.2 `wide: true`, CSS scoped to
  `data-orient="wide"`; Dead Drop job screens wrap in `.hj-col-a/.hj-col-b` (display: contents
  upright). Heat is still paused, so it has no wide layout yet.
- Tests: weather-calendar (17), lifestyle 52, bank 213, `tests/browser/jobs-holdings-wide-smoke.mjs`
  (44 player + 25 with `AS=gm`). Not yet tried in Foundry.

## What changed recently (2026-12-08): Co-Storyteller 0.8.0 reaches the suite

Branch `claude/project-thread-cg951s` (from master, fast-forwarded into master).
New `scripts/suite.js` is the only file that talks to the other apps: Phone card
(`propose_phone`: Messages `api.send` / Calls `api.ring`), Nightfeed card
(`propose_post`: Nightfeed `api.post`), Map pin card (`propose_pin`: Maps
`api.addPin`, address found by importing Maps' `scripts/v2/geo2.js` geocode /
photon inside a Las Vegas box). Phone and Nightfeed cards can wait: `when`
scene/time queue a Night Desk drop by importing `nightdesk/scripts/drops.js`
`addDrop` (Night Desk has no api for it); time is read by pure `parseWhen`
(23:30, 1am, +45m) against Calendar `getCurrentDate`. New SPC cards: `portrait`
(pick opens Core `portraits.pick`, sets img + token) and `social` (Forge
`quickSpc({ nightfeed: { mode } })`). Prep: beat buttons Find a picture (Scout
`api.search`) and Pin on the map; Make the missing documents turns phone
handouts into Phone cards and news into Nightfeed cards (when = the beat's
scene). Tonight: the beat's texts/news with Send now (the click is the
approval), Find a picture. Also fixed the missing `Card.job` label. Tests: 199
pass. Not tried in Foundry.

## What changed recently (2026-12-16): Dead Drop encrypted chat

Dead Drop 0.3.0 (Poorly's ask): job talk moved out of Messages into each job's own encrypted chat
(`scripts/chat.js`, world setting `chats` {jobId: [{id, by, text, at, sys}]}, ops `say` and GM-only
`burn`). Members = offeredTo + crew less who passed; the GM speaks as the giver (actorId null). The chat
is deleted in `resolve`, `remove`, `expireDawn`, and swept by `burn` on the lead GM's ready. Read marks
are per user in localStorage. 0.2.6's Messages group offers and `groupId`/`offerGroup` are no longer used
(fields kept in normalizeJob for old data). 0.3.2: pitch moves into the chat (job page shows a peek); `📍 address` lines are tappable (rules `pinnedAddress`), `store.findAddress` geocodes via Maps v2/geo2.js, `locate()` fills a missing spot on offer and in `burn`, which also seeds old jobs' pitch and places missing crew pins. Tests: 121 pass. Not tried in Foundry.
0.4.0: official-app look (Signal + DoorDash, Poorly's pick; mockups in project files build/deaddrop-redesign). Player view rewritten around `dd-*` classes: Chats list, job sheet over `scripts/minimap.js` (Maps' MapLibre night style, drawn fallback; distance from phone `getLocation`), slide to take, Rep. Tokens at the end of jobs.css restyle the Storyteller side. Fixed `unreadIn(jobId, null)` crash. Tests: 122 pass.

## What changed recently (2026-12-09): Dead Drop icon

Dead Drop 0.2.4: the home tile is Poorly's ChatGPT-made picture `icons/dead-drop.png` (inbox + arrow,
slate blue; 0.2.3 was a Dropbox-logo stand-in), set via an absolute url in registerApp `color`. Gotcha: a registerApp `color`
holding a relative `url(...)` breaks, because the phone puts it in `--vtm-app-color` and the url resolves
against the phone's device.css; that is why the old fang-seal tile was blank. Seal art stays in-app.

## What changed recently (2026-12-09): presets per area

Forge 0.50.0 + small bumps in Co-ST 0.9.0, Nightfeed 0.17.0, Bleedr 0.3.1, Holdings 0.4.3, Dead Drop
0.2.2, Messages 0.14.3, Scout 0.15.5, Night Desk 0.6.3. Every AI call passes `area` (ids in
`vtm-chronicle-forge/scripts/preset-areas.js`); `ai.js activePreset(area)` resolves sub-area -> area ->
default (background jobs: none) and adds the house rules. Client settings: `presets`, `activePreset`
(= default), `presetAreas`, `houseRules`. Vegas starter set in `preset-starters.js`. A NEW AI CALL MUST
PASS AN AREA: `tests/forge-preset-areas-test.mjs` fails otherwise (add a new area to preset-areas.js).

## What changed recently (2026-12-08): Instruction presets that change the writing

Forge 0.49.0 + Co-Storyteller 0.7.0. Poorly's preset had no felt effect.
`presets.js applyPreset` now labels the parts (HOUSE STYLE with a precedence note
over the task's own style notes, THE TASK, HOUSE RULES) and adds a closing
"Storyteller's reminder" to the newest user message (main prompt again if
<= 1,500 chars, banned phrases, post-history). Co-ST `model.js callModel` now
applies the preset (it bypassed `chat()`). Every other module already went
through Forge `api.ask` -> `chat()`. Presets card: "Show what is sent"; usage
line names the preset. Presets are CLIENT settings (only the browser they were
made in).

## What changed recently (2026-12-08): Holdings 0.3.0 redesign

Poorly asked for Holdings to look as good as the Twitter-look Nightfeed and
picked a mix of models: a holiday-rental app for For sale and listings, a
stock app for My places, a smart-home app for the Haven panel. All in
`player-view.js` (browseHtml, dealHtml returns {body, bar}, listingHtml,
empireCard, mineHtml, propHtml) and `haven.js` (havenViewHtml = tiles); CSS in
the "0.3.0 redesign" block of holdings.css. New: saved hearts (localStorage
`<module>.saved.<userId>`), map pin card (`ui.pin`), `collectAll`,
`nightSeries`/`runningTotal`/`lineChart` (big charts are running totals,
row minis are per night), history `byProp`. Storyteller screens unchanged.
Tests 177. Screens checked at 290 px in a browser stand-in only.
0.3.1: app icon `fa-brands fa-airbnb`, color #ff385c (Poorly's pick).
0.3.2: the app is CALLED "Airbnb" on the phone (Poorly); module id/title unchanged.
0.4.0 (Poorly: "do all of them"): coral palette (CSS vars at the end of holdings.css),
tabs Explore/Saved/My places/Inbox, world setting `inbox` filled by notify()
(`inboxFor`, unread per user+actor in localStorage), galleries (`imgs`,
`imgCredit`), `fillPhotos` via Scout helper /crowdpics re-cut wide
(`widePhoto`, `photoQuery`), `askAiReviews` + ops `stPhotos`/`stReviews`
(listing `host`, `reviews`), tappable haven lock tiles. Tests 188.
0.4.1: `scripts/realmap.js` mounts Nocturne Maps' MapLibre (window.maplibregl +
its v2/map-styles.js styleFor('night'), imported by URL) for Explore's map,
the listing mini map and the GM pin picker; citymap.js is the fallback.
0.4.4: typed address on the pin picker (`findAddress` in realmap.js imports
Maps' v2/geo2.js: geocode with key, else photon); field `address` on
listings/props.
0.4.5: rules.js IMPORT_NOTE is dropped in normalizeProp once a prop has
lat/lng, an address or an area.

## Earlier (2026-12-08): Holdings 0.2.2 Haven Manager + Coteries 0.4.6

Poorly: Holdings is the Haven Manager. Props gained `sleepers`, `traits`
(`normalizeTraits`), `havenText`, `ownerNotes`; op `setHaven` (players limited
to `sleeperChoices`); `scripts/haven.js` (view/edit panel, used on the place
page and in the GM editor). Coteries `scripts/holdings-link.js`: when
Holdings' `havenFor(coterieId)` finds a lived-in coterie place, the Haven
description/traits read and write there (old coterie text moves over once,
GM); Coteries re-renders on hook `vtmHoldingsChanged`. Tests 169.

## Earlier (2026-12-08): Holdings 0.2.1 places editor + pictures

Poorly found 0.2.0's GM Places cards and the plain Edit dialog ugly. 0.2.1: new
`scripts/picture.js` (one picture block: drop, upload, Foundry files, Scout,
link; `readImage` shrinks to 1600 px), player/GM op `setPicture` (the lead GM
saves uploads to `worlds/<world>/assets/holdings` via `savePicture`), the GM
place editor is an in-phone sheet (`propEditor` in st-view.js, `ui.editingProp`),
`stEditProp` moves the map pin and keeps `city`. Tests 163.

## Earlier (2026-12-07): Holdings 0.2.0, the big pass

Poorly asked for every Holdings proposal plus AI-made listings, a Finance roll
and merits/flaws on the sheet. Branch `claude/project-thread-4vflub`.
- **Holdings 0.2.0**: tenure (rent / mortgage / own / squat) and uses (live /
  run / rent out) in `rules.js` (`terms`, `financeCheck`, `mortgagePayment`,
  `raidChance`, `cleanRoom`, `fromAi`). A mortgage over the Bank money table's
  `noRollBelow` for the buyer's Resources rolls Finance + Resources on the
  player client (`store.financeRoll`) before the offer goes in; a fail bars
  that listing for the night. Listings carry `comes` merits/flaws; on approval
  `addSheetItems` copies them by name from world items, then Item packs
  (`vtm-chronicle-library` first), else a stub, named `Name (Place)` with
  flags `{propId, comes}`; `removeSheetItems` on sale/loss. Bills go into
  Lifestyle with source `holdings:<propId>` (locked); `lifestyle.overdue` with
  2 misses evicts/forecloses, upkeep closes 3 nights. Raids at Dusk from Heat
  (settings `raids`, `raidScale`). Collect goes to the Bank Cash wallet; Bank it
  launders with Heat +1 above 3 nights' takings. GM: AI listings via Forge
  `api.ask` (json), map-click pin (`citymap.js`), Scout/FilePicker picture,
  Duplicate, city filter, Import havens, Hustle protect/collect jobs, Empire
  tab. Player: deal screen, For sale map, empire card, keys overlay, widget.
- **Lifestyle 0.1.1**: kinds tax/upkeep, bills keep `source`, api
  `addBill`/`removeBill`/`removeBySource`, overdue wire carries `missed`, `source`.
- **Phone 0.35.0**: `phone.registerWidget(kind, {label, html, lockLabel, lock})`
  for other modules' home and lock widgets.
- **Maps 1.5.1**: gold house badge on a person within 120 m of their haven.
- **Maps 1.5.2**: Kindred diamond pins draw the diamond in ::before (MapLibre overwrites the marker's transform), icon upright.
- Tests: `tests/holdings-test.mjs` + `tests/holdings-02-test.mjs` (158),
  lifestyle 42. Not yet tried in Foundry.

## Earlier (2026-12-07): Lifestyle 0.1.0 bills app + Bank 0.4.0

Branch `claude/project-thread-eeorp8`, merged to master. Poorly asked for a
Lifestyle app that draws rent, car payments etc. from the Bank on its own.
New module `vtm-chronicle-phone-lifestyle` (see its README): plan on the Actor
flag `plan` {bills, log}; bills weekly/monthly/yearly with a `nextDue`
'YYYY-MM-DD' chronicle date (Calendar's `getCurrentDate`, else the real date);
the lead GM's autopay (`runAll`: on load, on calendar `chronicleTime` change,
every minute) pays through Bank 0.4.0's new op `bill` / `api.payBill`
(checking topped up from savings, never investments, no roll, no wire). Missed
= owed + late fee (setting, 5%), retried each new day; after `strikes` (2)
misses a final notice, GM toast/phone note and wire `lifestyle.overdue`.
Storyteller page: Resources starting sets (`PACKAGES` in rules.js), lock,
forgive, draw now. Holdings untouched (paused); its rented havens could feed
Lifestyle later. Tests `tests/lifestyle-test.mjs` (40),
`tests/browser/lifestyle-smoke.mjs` (20), bank-test 213. Live and md5-checked,
backup `Data/modules/_vtm-backup-20261207-bank-0.3.0.tar`. Needs enabling +
a world reload. Not yet tried in Foundry.

## What changed recently (2026-12-07): Bank 0.3.0 physical cash

Same branch, on top of 0.2.0. Account field `cash` (wallet, starts 0), player
op `cash` {action got|spent|deposit|withdraw, account}, tx `acct: 'cash'`, Cash
tab in Activity, wire `bank.cash`. Ledger: got/spent change Cash on hand.
Storyteller can post to / set the wallet. Tests 204 pass. Not yet tried in
Foundry.

## What changed recently (2026-12-07): Bank 0.2.0 Checking and Savings

Branch `claude/project-thread-pmt4qi`, merged to master. Every account has a
real `savings` balance next to checking (`balance`), seeded from a new money
table column "Starting savings" (0 / 3k / 15k / 50k / 200k / 1M). Player home
shows two account cards, a Transfer button (new player op `move`), and
Checking / Savings tabs on Activity; savings-side transactions carry
`acct: 'savings'`. A buy past checking drains savings first, then a "Transfer
from Investments" covers the rest (0 dots: declined). Losing a dot also moves
excess savings out to investments. Storyteller page: both balances, post to
either, set both. Ledger: savings = The stash. `api.summary` adds `savings`;
`deposit`/`charge` take `account`. Tests `tests/bank-test.mjs` (166 pass).
Not yet tried in Foundry.

## What changed recently (2026-12-07): Calls 0.9 phone numbers and wiretaps

Branch `claude/project-thread-xyebl9` (from master 8882620). Poorly picked
Calls from the phone app audit (skipped the NPC talking-points idea).

- Numbers live in the Calls store journal flag `numbers` ({actorId: ten
  digits}); the lead GM's `ensureNumbers()` fills in any Actor without one
  (702/725-555-xxxx, `scripts/numbers.js`) on load and on `createActor`.
  Burners keep their Phone 0.29 numbers.
- Keypad dials; a typed number stays a number (call screen, Recents) until
  the caller has the callee as a Contact (`call.calleeNumber`). A number
  nobody has makes a call with `calleeActorId: null` that rings the GM's own
  phone (`templates/unlisted-screen.hbs`): answer as anyone (optionally
  keeping the number), Not in service (`notInService`), or ring out. World
  setting `unlistedNumbers` gm|notInService.
- Caller ID: an unsaved caller shows their number (was "Unknown Caller");
  `lines[actorId].hideId` shows "No Caller ID" and blocks call-back.
- Lines tab (GM's own phone): edit numbers, hide caller ID, tap lines
  (`lines[actorId].tapped/by/since`). Lead GM writes `taplog` entries for
  calls and voicemails on tapped lines (newest 200) and emits wire
  `call.tapped`. Players on a tapped call hear a faint click (WebAudio) at
  connect and every 25-75 s; world setting `tapClue` click|none.
- Tests: `tests/calls-numbers-test.mjs` (18), `tests/browser/calls-numbers-smoke.mjs`
  (45, needs Playwright + handlebars + fontawesome on NODE_PATH and the
  `core.globalInterfaceVolume` stand-in it registers). Live and md5-checked
  2026-12-07; backup `Data/modules/_vtm-backup-20261207-calls-0.8.0.tar`.
  Not yet tried in Foundry.

## What changed recently (2026-12-01): sexier, more Vegas phone

Branch `claude/project-thread-2lfd0w` (from master). Poorly wanted a
"bloodier, sexier, vampiric GTA" vibe; this is idea 7 (sibling threads do
Heat, mission jobs and properties).

- **Phone 0.31.0: Neon Strip skin.** Customize > Skin (Classic / Neon Strip /
  Table default), world setting `defaultSkin` (classic). `styles/strip.css`
  (injected by `ensureSystemStyles`, so a world relaunch is enough), frame
  `data-skin`, customization key `skin`, `device.js SKINS/resolveSkin`, new
  built-in wallpaper `builtin:strip` used when no wallpaper is picked.
- **Nightfeed 0.11.0: After Dark.** `scripts/after-dark.js` (pure): 14
  invented night-life accounts post thirst traps (blurred described photos,
  `post.spicy`) and gossip on their own from the active GM (world setting
  `afterDark` off/slow/lively, default slow); City panel buttons Thirst trap /
  Gossip / Blind item (`post.blindAbout`, GM-only chip); thirsty crowd
  comments on PC photo posts (world setting `thirstyFans`). `api.post()` takes
  `photos` and `spicy`.
- **Bleedr 0.2.0: Spice.** World setting `spice` (sweet/flirty/steamy,
  default steamy) steers Random profiles, openers, prompts, date answers and
  the Forge tone; profiles have an `intent` ("Here for") chip.
- Test: `node tests/after-dark-test.mjs`. Looked at in a browser with the real
  CSS and templates only; not yet tried in Foundry.
## Battle Mode 0.23.0 (2026-12-02, branch `claude/project-thread-p0vo6z`, on `claude/project-thread-6fro1b`)

Poorly's fixes. (1) Standoff (`scripts/standoff.js`): once attack and defense are both rolled, the contest waits so each side can Willpower-reroll
(owner = the client that rolled the defense; relay phases standoff/stand/settle/settled; attack rerolls arrive as the old "update" with `rerolled`).
World setting `standoff` ("0"/"20"/"45"/"90"/"hold", default 45). (2) A winning Grapple or Counter: Grapple does no damage (`resolveContest`).
(3) "Weapons roll a vampire die": wod5e weapons start with an empty pool, and wod5e turns a 0-dice roll into a Hunger die when the actor has Hunger
(all vampire-line actors start at Hunger 1). `rollItem` now gives a pool-less weapon its V5 pool (`scripts/weapons.js`), the pool editor offers
"Save to weapon", and `scripts/hunger-guard.js` wraps `WOD5eDice.Roll` so non-Kindred vampire-line actors (ghouls, ghoul Quick SPCs) never roll
Hunger dice or 0 dice, sheet rolls included (world setting `ghoulDice`). Test: `tests/battle-mode-standoff-test.mjs`. Not tried in real Foundry.
## What changed recently (2026-12-08, latest): the Twitter look

Nightfeed 0.16.0: Poorly wanted Nightfeed to look like Twitter and be called
Twitter (personal use). World setting `look` (twitter default | photo,
requiresReload). `xLook()` in feed.js picks the phone label (`AppLabelX`),
bird icon and colour at registerApp; the template root gets `nf--x`; the skin
is the last block of styles/feed.css (only `.nf.nf--x` rules). Template
tweaks: bird brand, bell tab, "What's happening". Test
`tests/browser/x-look-smoke.mjs` (LOOK=photo for the old look).

0.16.1 (accuracy pass after Poorly's screenshot of tabs floating in a pop-out
phone): `.vtm-phone-screen > .nf { flex: 0 0 auto }` (min-height 100% let the
flex item shrink to one screen, so the sticky `.nf-top` left with it).
`applyTwitterWords()` merges lang `XWords` over the module strings at
setup/ready when the look is Twitter. Header avatar (`.nf-avatar--me`), tab bar
Messages + `.nf-fab`, trend `volume` (city-sized, from posts + engagement),
post head handle wrapped in `.nf-who-handle` so the time never truncates.
CSS is the "0.16.1" block at the end of styles/feed.css. x-look-smoke now has
13 checks incl. a pop-out scroll check.

0.16.2: Poorly asked to tuck the game tools behind a small button. Data
`showGame` (= photo look or `screen.gameOpen`) wraps the Heat strip, badges,
fame bar and week; action `game-toggle` (chart button inline in app.hbs: home
header after the avatar, profile actions). Inline, not a partial: an extra
partial raced the un-awaited loadTemplates on first render. x-look-smoke 17.

0.16.3 (Poorly: "Do all of them"): view `tweet` (screen.tweetId; post view
`isFocus`, replies forced open), `rt-menu`/`retweet` (plain repost, undo via
`myRetweetOf`), `xGrid`/`gridCount` CSS grid, compose `xCompose` (Cancel,
`maxLen()` 280, counter `--pct` ring), `xTimeLabel` (chronicle-time "3h"),
`screen.exploreTab` (TOPICS from crowd.js for News/Sports/Entertainment),
`screen.activityTab` + `faces`, `joinedLabel`. Body taps open the tweet after
260 ms (dblclick still likes). CSS block "0.16.3" at the end of feed.css.
x-look-smoke 29 checks.

## What changed recently (2026-12-08, earlier): crowd pictures without the SPC folder

Nightfeed 0.15.1 + Scout helper 0.15.4: Poorly keeps the SPC folder for SPCs,
so the Crowd tab no longer uses it. **Fetch from Unsplash**: `picQuery(member)`
(crowd.js) maps each persona to ~20 shared searches; helper `POST /crowdpics`
returns hotlinked square crops plus photographer; edits keep `img`, `imgId`,
`imgCredit` (shown on the person page). **Use this folder**: any folder
(`facesDir` in `cityCrowd`). Core 0.8.1 `faces()` stays but is unused.

## What changed recently (2026-12-08, earlier): the city crowd

Nightfeed 0.15.0 + Core 0.8.1. `scripts/crowd.js` (pure): a seeded crowd
(default 400) of commenters with handles, names, bios, areas, hues and 25
personas (line banks per topic, typing habits); `pickCommenters` weighs topic,
cooldown (24h, regulars 2h), new faces, mood. feed.js: world setting
`cityCrowd` {seed, count, removed, edits} (active GM seeds it on ready), reply
records carry `crowdId` plus a persona snapshot (ids include the seed, so a
New crowd never re-labels old comments), `planCrowdFans` replaces
`planFans` for waves and settled city posts; history comments, live chat and
exposure posts use the crowd. `crowdAuthor` in `authorOf`; new phone view
`person`; City accounts tab `crowd`. AI `fans` prompt gets `{commenters}`.
Core `api.portraits.faces({unused})`. Test `tests/browser/crowd-smoke.mjs`.

## What changed recently (2026-12-08, earlier): real X profiles

Nightfeed 0.14.2 + Scout helper 0.15.3 `/xprofile` (syndication
timeline-profile page, `__NEXT_DATA__`): as-is X authors get real counts
(`crowdFollowers`, new `crowdFollowing`), bio, avatar, banner, `xHandle`,
`xSynced`, and 12 latest posts as `history` + `xHistory` posts
(`applyXProfile`). Untested against real X; X may require login for that page.

## What changed recently (2026-12-08, later): X videos, centred viewer

Nightfeed 0.14.1 + Scout helper 0.15.2: X videos come through (helper
`x_video` caches the mp4, client copies it via `uploadToWorld` into
worlds/<world>/nightfeed-x, posts it as `reel` with `aspect`/`loop`; reelView
`shape` gives `.nf-reel--fit`). Phone 0.35.2: `openImageViewer` applied its
centring transform only after a click; now from the start (CSS + initial call).

## What changed recently (2026-12-08): posts picked from X

Poorly wanted real social posts in Nightfeed; X's API is paid, Reddit keys are
out, Bluesky too small, Threads/Instagram need Meta app review. Chosen: a GM
queue fed by hand-picked X links and screenshots. Nightfeed 0.14.0
`scripts/x-queue.js` (queue in world setting `xQueue`, City accounts tab
"From X"), `cityPostRecord` now takes real `draft.images`, prompts `xrewrite`
and `xshot` (forge-link `writeXRewrite`, `readPostScreenshot`). Scout helper
0.15.1 `POST /xpost` reads X's syndication JSON (token computed client-side)
and falls back to oEmbed; without the helper the browser uses oEmbed JSONP.
Untested against real X. Tests `tests/browser/x-queue-smoke.mjs`,
`tests/scout-xpost-test.py`.

## What changed recently (2026-12-07, latest): stuck drop outline

Phone 0.35.1 `extras.js` `_wireImageRouting`: the frame's dashed
`is-image-dragging` outline stuck after a drop on an `acceptImageDrops` spot
(it stops propagation, so the frame never saw the drop). Now cleared by a
capture-phase drop, document dragend/drop, a 600 ms drag-over watchdog and
pointermove. Test `tests/browser/drop-outline-smoke.mjs`.

## What changed recently (2026-12-07, later): Nightfeed profile pictures

Nightfeed 0.13.3: camera on the profile picture and an always-visible banner
button (GM: any account, player: own). New profile field `pfp` overrides the
avatar in `authorOf`/`buildProfile`/`accountOf`. See the Nightfeed README.

## What changed recently (2026-12-07): the portrait picker rebuilt

Poorly: the 0.7 drawer was "ass" (tiny pictures, no preview, sorting or
filter). Core 0.8.0 `scripts/portraits.js` is now a full picker (see Core
README 0.8.0); same `pick()` API, plus `registerUsed`. Nightfeed 0.13.2 and
Forge 0.48.2 dropped their own grids for it, so all five callers (phone sheet,
City accounts, Forge, Mind's Theater, Contacts) share one look. The real SPC
folder has ~560 pictures, ~520 loose at the top with hash names, a few in
faction subfolders. Tests: `tests/browser/portrait-picker-smoke.mjs` (37
checks), `tests/browser/forge-portrait-picker-smoke.mjs`; the old
`portraits-drawer-smoke` and `city-gallery-smoke` are removed.

## What changed recently (2026-12-02, evening): SPC portraits drawer everywhere

Branch `claude/project-thread-0egjia` (now also has the live Scout/Mind's
Theater branch wevzt2 merged in). Poorly liked Nightfeed 0.13.1's SPC
portraits drawer and asked for it everywhere a character picture is chosen.

- Core 0.7.0 `scripts/portraits.js`: `api.portraits.pick({ anchor, title,
  multi, onOther })` and `available()` (GM / FILES_BROWSE). The drawer is an
  `<aside class="vtmc-pd">` on `document.body`, re-docked every animation
  frame while open, z-index above the anchor's stacking ancestors. CSS at the
  end of `chronicle-ui.css` (existing file, so no restart needed).
- Phone 0.34.0 `media.js`: the picture sheet gets "SPC portraits" for the GM;
  that covers Nightfeed, Contacts, Nightcap and Messages' group photo.
- Mind's Theater 0.28.0: library Add file and the Suite editor's add-a-look
  use `pickPortraits` (multi), Foundry's picker without Core.
- Contacts 0.15.1: the old-phone fallback uses the drawer.
- Nightfeed's own City accounts drawer (0.13.1) is still separate (it makes
  accounts); it could move onto Core's later.
- Test `tests/browser/portraits-drawer-smoke.mjs` (16 checks).

## What changed recently (2026-12-02, later): Nightfeed 0.13 city feed

Branch `claude/project-thread-0egjia` (has the live Sideways branch v381xk and
Forge 0.48.0's ip39hd merged in). Poorly wanted Nightfeed to feel like a GTA
social app, not "all sex and strip clubs". Nightfeed 0.13.0 + Forge 0.48.1,
live (backup `Data/modules/_vtm-backup-20261202-feed-0.12.0-forge-0.48.0.tar`).

- `scripts/city-voices.js` (pure): 20 voices with lines/photos/strange lines,
  26 starter accounts, weighting, `planTimes`, `mergeRoster`.
- Store flag `cast.<id>` holds the GM's edits (built-ins keep their id;
  `removed: true` hides one). Each account's name/avatar/banner/bio is also
  written to `profiles.p_<handle>` with `city: <id>`; `authorOf` prefers the
  profile's name and avatar for city accounts.
- Posts from the city carry `city: <id>`. Scheduled ones have
  `scheduled: true` and a future `created`; `getAllPosts()` hides them until
  then (`getAllPostsRaw()` sees all). Every client runs `dueScan` every 15 s,
  so they appear with no GM; the active GM's `crowdTick` stamps them
  (`published`) and gives late ones settled numbers.
- Settings `cityPulse` (default normal, 15 min) and `afterDarkShare`
  (default little) replace `afterDark` (kept hidden).
- `scripts/city-manager.js` + `templates/city-manager.hbs`: the City accounts
  window. Picture drops use the phone's `uploadImageFile`, then Forge
  `api.ask(prompt, { images: [dataUrl] })` (new in 0.48.1).
- Tests: `tests/browser/city-feed-smoke.mjs` (GM, fake Forge, 31 checks) and
  `tests/browser/city-feed-player-smoke.mjs` (player, no GM). Not tried in
  real Foundry.
- 0.13.1: "SPC portraits" drawer in City accounts (Poorly asked for a
  Forge-like attached browser of `tokenizer/npc-images/SPCs`). It's an
  `<aside class="nf-cm-drawer">` on `document.body`, positioned next to the
  window by a MutationObserver on the window's style/class; removed in
  `close()`. Test `tests/browser/city-gallery-smoke.mjs` (21 checks; set
  FACES=<dir of face0..8.png> for nicer screenshots).

## What changed recently (2026-11-29 / 30 / 12-01)

**2026-12-01, 0.9.1.** The Forge talks to Poorly's UnoRouter proxy
(api.unorouter.com/v1), not OpenRouter. Scout now sends the Forge's
`baseUrl` and `apiKey` as `orBase` / `orKey`. For a base that isn't
openrouter.ai, the helper:
- maps the model name to the proxy's own id from `/models` (tail match, or
  with `-preview` added);
- tries chat/completions with modalities and image_config, then Gemini-native
  `/v1beta/models/{m}:generateContent`, then OpenAI `/images/generations`;
- reads pictures from message.images, image parts, data URLs or markdown links
  in the text, and Gemini inlineData.

0.9.2: for the flash Nano Bananas, the helper sends think-hard (`reasoning.effort` high and `thinkingConfig.thinkingLevel` high). On a 400 it asks once more without them.
0.9.4: UnoRouter's chat route returned 1376×768 when 2K was asked. Gemini models now try `/v1beta` generateContent first, and chat also sends `extra_body.google.image_config`. The helper prints `[scout] <service> <model> via <route>: HTTP <code>`.
0.10.0: vibes (world setting `vibes` [{name, always, never}]): named presets of the houseStyle + avoid boxes, in a row at the top of the Prompt section.
0.11.0: AI look (`POST /vision`). The helper sends thumbnails (448 px data URLs, 10 to a call, 4 calls at a time) to a vision model on the Forge's service (`pick_vision_model` prefers gemini-3-flash / 2.5-flash / claude-haiku / gpt mini, or the `visionModel` client setting). It reads JSON {ratings:[{n, fit, why}]} and keeps the marks in `cache/vision.json`. The panel runs it after each search (`aiLook` client setting) and re-sorts with `rankCompare` (`AI_REJECT` = 3 sinks). Search: the plain subject is always added to the Forge's queries (up to 4); a `broad_query` second round runs when fewer than 24 pictures pass; the scoring cap is 90. Tests: `tests/scout-vision-test.py`, scout-rules, browser smoke.

0.12.0: Night fix and Revise. `/generate` takes mode `fixup` (`fixup_prompt`: 16:9 via `wider_note`, deep night, sharpen, house style + match-look refs) and `revise` (`revise_prompt`: body.change only, no style, no refs). Both send the card's picture as the first image, title "(fixed up)" / "(revised)" (marks don't pile up), `from` = source id. Panel: `#edit`, Night fix / Revise / Re-photograph buttons, per-card Revise box (`state.revise`). `service_name` drops a leading api./www. Tests: scout-openrouter, browser smoke. Untested against real UnoRouter edits.

0.13.0: named places. `find_place` (cached in `cache/places.json` for 30 days) works like this: `ai_place` (a cheap model on the Forge's service, when the panel sends orBase/orKey), else `heuristic_place` (capitalised run or quoted). It then runs `osm_lookup` (Nominatim) and builds `place_queries`. If the place is `strict`, its queries lead, `ask_sources(most=7, paid=2, loose=True)` runs, `place_match` gives 1 for the place (tag "the place", relevance 1, small or tall photos kept), and the broad round is skipped when there are 6 or more of the place. A non-strict place (a road near a kind of place) only adds queries. Search events carry `place`; the panel shows a chip and passes `place` to `/vision` (`place_line`). Touch up: `/generate` mode `touchup` (`touchup_prompt`, `nearest_ratio`; `or_run(aspect=)`). Theater 0.27.2: the Scenes tab takes dropped files and web pictures (`picturesIn`, `addDropped`, `markBackdrops`); `addToLibrary` keeps `role`. Tests: `tests/scout-place-test.py`, scout-openrouter, browser smoke.

0.14.0: Auto upgrade on Save (branch `claude/project-thread-wevzt2`, stacked on 8oqnnc). Helper `POST /quality` (`do_quality`): `crop_width` < `SMALL_W` 1920 (or 3840 with upTo 4K) = small; `sharpness` (fine detail lost by a 2x down/up, over detail lost by a 3 px blur, measured at ≤1920 wide) < `SOFT_BELOW` 0.33 = blurry; a `STOCK` domain or `ask_watermark` (the vision model, 1024 px, JSON {watermark, why}) = watermark. Answers memoised in `QUALITY_MEMO`. `fetch_full` keeps the last 3 full pictures so check, Touch up and Save download once. Panel: `#upgraded` runs before `/prepare` in `#saveOne` (rules `upgradeAim`/`upgradeLabel`), client setting `autoUpgrade` needed|under4k|off, the touched-up card is saved and the original gets a quality chip; `c.upgradedTo` stops a second AI picture. Skipped for AI-made cards and when the AI service isn't the Generate with choice. Tests: `tests/scout-quality-test.py`, scout-rules, browser smoke. Untested against real UnoRouter.

0.15.0: pictures from anywhere on the web (same branch). Helper: `bigger_urls` (site thumbnail rules) + `upsize` (`fetch_quick` asks like a browser with the page as Referer; `FETCH_HEADERS` remembers that for later fetches); `/page` (`page_image_urls` via `_PageParser`: og/twitter, srcset, data-* lazy attributes, links to image files, image addresses in scripts; `grab_pictures` keeps ≥640 wide, ≥1:1); `/import` of a non-image address runs `do_page`; `/quality` returns `bigger` when the site keeps a larger copy. Inbox: `INBOX` {boot, seq, items}, `GET /inbox?after&boot` (also `scan_inbox` of `inboxDir`, default ~/Pictures/Scout inbox, seen files in cache/inbox-seen.json), `POST /inbox/add` from the `GET /send` window (SEND_PAGE), `/inbox/open`. Mapillary: source `mapillary` (KEYED mapillaryKey, set from the panel by `POST /setkey`), `mapillary_near` adds ≤12 non-pano photos within ~100 m of the place's OSM lat/lon (osm_lookup now returns lat/lon) as "the place" + "street photo". Panel: `sendToScoutHref` bookmark (rules), `#pollInbox` every 4 s (client setting `inboxMark`), `#onPaste`, Mapillary token box. Tests: `tests/scout-web-test.py`, browser smoke (bookmark on a page, Send window, inbox arrival, paste). Untested on real sites.
`POST /aimodels` lists the proxy's picture models in Options. UnoRouter's
image endpoint is not documented (openapi.json is blocked to fetchers), so the
first real Generate is the test.

**2026-12-01, later (same branch).** Poorly: "our modules reset the scroll to
the top whenever anything gets clicked (e.g. deleting scenes); fix every
instance." Core 0.6.0 `scripts/scroll-keep.js`, installed at Core init: a
global scroll keeper scoped to suite windows (ids/classes vtm*, minds-theater*,
mt-*, nf-*; `<body>` itself excluded since it carries vtmc-ui). It records
each scrolled box, restores a box that jumps up within 1.5 s of a DOM change
inside it unless the user (wheel/touch/nav keys/scrollbar) or code (patched
scrollTop setter, scrollTo/scroll/scrollBy, scrollIntoView) scrolled it, maps
a replaced box to its replacement (nearest id ancestor + steady classes +
index, same first-child view), and re-applies a scrollTop that code set before
the content existed. Opt out: `data-scroll-reset`, `api.scroll.forget(el)`.
Theater 0.27.1 also restores `.mt-body` after `_onRender` mounts a tab.
Tests: `tests/browser/scroll-keep-test.mjs`, delete-keeps-scroll step in the
scenes smoke (fails without the keeper).

**2026-12-01, later (same branch).** Higgsfield went to 0 credits (the plan
lapsed), so Poorly asked for Nano Banana without it. Scene Scout 0.9.0 can
Generate or Restyle through OpenRouter. Model values `or:<slug>` go to
`google/gemini-nano-banana-2.1`, `google/gemini-3-pro-image` or
`google/gemini-3.1-flash-image`. The helper (`or_run`) posts to
`/api/v1/images` with `resolution` and `aspect_ratio` 16:9, and sends pictures
as `input_references` data URLs. If that endpoint is missing it falls back to
chat/completions with `modalities` and `image_config`. The key comes from the
window (Scout client setting `orKey`, else the Forge's `apiKey` when its
`baseUrl` is openrouter.ai), else config.json `openrouterKey`. `orSize` is
2K or 4K. The cost is returned as `candidate.cost` and shown in a toast.
Tests: `tests/scout-openrouter-test.py` (stand-in OpenRouter) and an
OpenRouter step in the browser smoke. Not yet tried against the real
OpenRouter.

**2026-12-01 (branch `claude/project-thread-8oqnnc`, on top of master
8f9b9d4).** Poorly asked for a master folder structure for Las Vegas by Night
in the Scenes tab, a folder dropdown when saving from Scout, and "a scene sets
the mood" with Jukebox music and light tint but no weather. Mind's Theater
0.27.0: the Scenes tab is one folder tree for scenes and backdrops (a folder is
its path; `folder-rules.js` rules, `folders.js` store), master folders first
(world setting `masterFolders`, default the fifteen Vegas regions, made once as
Foundry Scene folders via `masterMade`, protected from rename/delete in the
tab, "Restore" button if missing); a picture's mood (`moods.js`, world setting
`moods`, keyed by picture path) applied in `panel.js setBackground` (light in
the same commit, music via Jukebox `api.jukebox`, skipped in private preview).
Scene Scout 0.8.0: "Save into" row under the search bar (`saveFolder` client
setting, default `__guess__`: master folder guessed from the search words via
`api.folders.guess`); folder fixed at enqueue time; `#patchCards` no longer
uses replaceChildren (it reset the scroll). Jukebox (Ambiance) 0.13.0:
`api.jukebox` (playlists, nowPlaying, play, stop). Tests:
`tests/minds-theater-folders-moods-test.mjs`, browser smoke updated.

**2026-12-01 (branch `claude/project-thread-9cb8j1`, stacked on `claude/project-thread-8oqnnc`).** New
module **Soundboard 0.1.0** (`vtm-chronicle-soundboard`), Poorly picked
"board + auto cues". GM pad window (Playlists tab button, Alt+S), category
tabs, one-shot / loop / random-take pads, who-hears row (everyone, GM only,
chosen players), drop audio to add (uploads to
`assets/Sound Clips/Soundboard/`), Alt+1-9 and Alt+0, loops kept in a world
setting so late joiners hear them, auto cues from the Chronicle Wire (lead GM
only), and a 46-clip CC0 Freesound starter kit in `sounds/` (credits in
`sounds/CREDITS.md`, rebuilt with `tools/make_kit.py`). Jukebox 0.13.1 listens
to the `vtm-chronicle-soundboard.duck` hook. Harness:
`node tests/browser/soundboard-smoke.cjs <dir>` (no server needed).


**2026-12-02, Phone 0.33.0: easier moving (branch `claude/project-thread-v381xk`).**
New `scripts/move.js`: one pointerdown (capture) on each frame moves it from
the top strip (top 28px upright, 34/40 sideways, or any status/nav bar),
the rim (target is the frame itself) or Alt + anywhere; buttons, inputs,
`[data-action]` and system hotspots are left alone, and a drag swallows the
click after it. `vtm-can-grab` (hover) shows the grab cursor and a
`.vtm-phone-grip` line, re-added after each render. Main phone saves its spot
per computer: `uprightPosition` (new, client) and `widePosition`. Double-click
the strip resets; dragging the toggle button clears `uprightPosition` so the
phone docks to it again; Customize Reset Position clears both. The old
navbar-only drags (`_wireFrameDrag` for secondaries, `_wireWideMainDrag`) are
no longer wired. Test: `tests/browser/phone-move-smoke.mjs` (25 checks);
upright and sideways screenshots identical to before.
Live and md5-checked 2026-12-02 ~16:18Z, backup `Data/modules/_vtm-backup-20261202-phone-0.32.1.tar`.

**2026-12-02, sideways phase 5: Weather 0.5.0, Calendar 0.5.0, Notes 0.8.0,
Bank 0.1.7, Bleedr 0.3.0 (branch `claude/project-thread-v381xk`).** All CSS
under `#vtm-phone-frame[data-orient="wide"]` plus `wide: true`; nothing
re-renders on a turn. Weather: hero sticky in a left column, tiles auto-fill.
Calendar: hero is a full-height sticky left panel. Notes: title and search on
one row, notes in columns, editor text centred at 720px (a note being typed
keeps text and focus across turns). Bank: the home screen is wrapped in two
`.mmb-col` divs that are `display: contents` upright (pixel-identical) and
become balance/buttons left, lists right; other screens a centred 600px column.
Bleedr: tab bar becomes a left rail, card beside vertical swipe buttons,
profile photo beside the words, chats/lists capped. Harness gained
`foundry.utils.hasProperty`; `phone-wide-smoke` now expects Notes to be wide.
Test: `tests/browser/misc-wide-smoke.mjs` (48 checks). Upright screenshots
diffed against the previous commit: identical apart from the clock and moon.

**2026-12-02, sideways phase 4: Nightfeed 0.12.0 (branch
`claude/project-thread-v381xk`).** CSS only, at the end of `feed.css`: `.nf`
becomes a grid sideways (tab rail column + top bar/main), the rail is sticky
with the screen's height (`--vtm-wide-h` less the top row), posts column
capped, Explore/profile wider with auto-fill grids, stories pillarboxed at
9:16. `.nf` needs `flex-shrink: 0` sideways or the sticky rail scrolls away.
Nightfeed hides the phone navbar, so it got its own `shell-rotate` button
(proxies `phone-rotate`). The test harness gained Foundry's `localize`
helper. Test: `tests/browser/feed-wide-smoke.mjs`.
Live and md5-checked 2026-12-02 ~11:32Z, backup `Data/modules/_vtm-backup-20261202-feed-0.11.1.tar`.

**2026-12-02, sideways phase 3: Messages 0.14.0, Contacts 0.15.0, Calls 0.8.0
(branch `claude/project-thread-v381xk`).** Messages and Contacts render two panes
sideways (`renderSplit`: list left, chat/card right, each pane drawn by the
upright functions into its own element and refreshed on its own); they set
`rerenderOnRotate` with `saveState`/`restoreState` so drafts, the open chat or
card, the search, the card tab and an open edit survive the rebuild (Contacts
carries its per-element state across via `turnCarry`, keyed by the frame).
Calls is CSS only (`styles/calls-wide.css`): side tab rail, wide keypad, wide
call screen; nothing re-renders, so calls and timers are untouched. Upright
screenshots are pixel-identical to before. Test:
`tests/browser/comms-wide-smoke.mjs` (37 checks).
Live and md5-checked 2026-12-02 ~11:25Z, backup
`Data/modules/_vtm-backup-20261202-msg-0.13.0-calls-0.7.0-contacts-0.14.0.tar`.

**2026-12-02, Maps 1.5.0 + Phone 0.32.1: Maps sideways (phase 2, branch
`claude/project-thread-v381xk`).** In `scripts/v2/app.js` the bottom sheet
becomes a left side panel when the frame has `data-orient="wide"`
(`isWide`, `layoutSide`, `sideWidth`; 33% of the screen, 280 to 460px), with a
fold tab (`.n2-side-tab`, `inst.sideCollapsed`). `sheetPadding`/`flyTo` pad
around the panel; sheet drag/wheel are off sideways. `onOrientation(screen)`
resizes the same map, relays out the card and reframes the place or route
(`Dir.redraw` after `dir.fitted = false`); nothing is rebuilt. Maps registers
`wide: () => useV2()` (Phone 0.32.1 accepts a function). CSS at the end of
`nocturne2.css` under `.n2.n2-wide`. Test: `tests/browser/maps-wide-smoke.mjs`.
Live and md5-checked 2026-12-02 ~11:15Z, backup
`Data/modules/_vtm-backup-20261202-maps-1.4.2-phone-0.32.0.tar`. Master not moved
(the branch also carries the non-Maps phone suite).

**2026-12-02, Phone 0.32.0 sideways (wide-screen) mode (branch
`claude/project-thread-v381xk`).** The branch's first commit brings every
phone-suite module up to the live install (master lagged: Phone 0.31.1,
Contacts 0.14.0, Notes 0.7.0, Calendar/Weather 0.4.0, Hustle/Holdings/Heat
0.1.1, Core 0.6.0). Then Phone 0.32.0: `scripts/wide.js` + `styles/wide.css`,
rotate button / Control Center tile / Alt+R, Large and Huge sizes, turning
never re-renders (state survives), apps opt in with `registerApp({ wide: true })`
and otherwise sit in a portrait-width column. Plan with phases (Maps next,
then Messages/Calls/Contacts, Nightfeed, Notes/Calendar/Weather/Bank/Bleedr):
https://claude.ai/artifact/WULrWiTVt62kVSspUxewWG. Live and md5-checked
2026-12-02 ~11:05Z, backup `Data/modules/_vtm-backup-20261202-phone-0.31.1.tar`.
Test: `tests/browser/phone-wide-smoke.mjs` (full-phone stand-in page
`tests/browser/phone-shell.html`). Untested in real Foundry.

**2026-12-02 (branch `claude/project-thread-3845jr`, stacked on
`claude/project-thread-7078ui` = Maps 0.5.0).** Maps 1.0.0 "Nocturne Maps":
the phone Maps app works like the big real-world maps app over real Las
Vegas (Poorly asked; own branding, no Google marks). New files:
`scripts/nocturne.js` (the screen: search bar, chips, bottom sheet, people
dots, directions, tabs), `scripts/geo.js` (Photon search with Nominatim
fallback, Nominatim reverse, Overpass chips/details/bus stops, OSRM at
routing.openstreetmap.de for car and foot), `scripts/place-rules.js` and
`scripts/travel-rules.js` (pure, Node-tested). Positions are the phone's
existing user flag `vtm-chronicle-phone.here` (`{lat, lng, label, at, via}`);
the GM writes other users' flags. World setting `everyoneSeen` (default on).
Celerity reads `actor.system.disciplines.celerity.value`; time = walk /
(1 + dots). Bus is an estimate (walk to nearest real stop, 12 min night
wait, ride = car x 1.85 + 1 min). **CARTO basemaps now return "API KEY
REQUIRED" images (200 OK, so the old fallback never fired)**: all looks moved
to Esri's keyless tiles (World_Street_Map, Canvas/World_Dark_Gray_Base +
Reference, World_Imagery + Reference layers), OSM as fallback. All the
services were checked from a browser on the PC (they allow cross-origin
calls). Tests: `tests/nocturne-rules-test.mjs`,
`tests/browser/nocturne-smoke.mjs`; `tests/browser/maps-smoke.mjs` updated.
Live, backup `Data/modules/_vtm-backup-20261202-maps-0.5.0.tar`.

**Maps 1.1.0 (same branch): Nocturne Maps 2.0 preview, opt-in.** Client
setting `nocturne2` (Game Settings > Phone: Maps) swaps in `scripts/v2/`
(MapLibre 5.24.1 in `lib/maplibre`, OpenFreeMap Liberty style, Geoapify via
world setting `geoapifyKey` with free fallbacks). 1.0 stays the default until
Poorly okays the switch. Without a key, chips read the POIs already in the map
tiles (Overpass takes 30+ s from the PC). Look at it without a world:
`http://localhost:30000/modules/vtm-chronicle-phone-map/tools/preview2.html?as=u1`
(or `as=gm`), built by `tests/browser/make-preview.mjs`. Tests:
`tests/nocturne2-rules-test.mjs`, `tests/browser/nocturne2-smoke.mjs`.
Still to do: people/saved places/GM panel polish, secret places (a journal
with no permission is still sent to every client, so it does not hide
anything; needs another way), old areas and routes in 2.0, then switch on.
**Maps 1.5.0: SPCs, groups, stacks** (Poorly's picks 2026-12-07). People are keyed by a
"who" key: a user id, or `a:<actorId>` for an SPC. SPCs live in world setting
`spcs` ({actorId: {lat,lng,label,hidden,trip,token}}), groups in world setting
`groups` ([{id,name,members}]), both GM-written; pure rules in
`scripts/v2/people-rules.js` (`tests/people-rules-test.mjs`). Hide = user flag
`hidden` (map-level, not the phone's off-grid). Quick places = GM user flag `quick`.
A group shares one trip id, so `stacksOf` keeps it one blip on the road. Arrivals
emit wire `map.arrived`. Send uses Messages 0.14.1 `api.sendPlace` (built on the sideways 0.14.0 from v381xk, which is live) (message `place`).

**Maps 1.4.0: 2.0 is the default** (Poorly, 2026-12-02). Client setting
`nocturne2` (opt-in) replaced by `classicMap` (opt-out, default false); a new
key so stale preview "off" values don't hold anyone on 1.0. The 1.0 code
stays as that fallback.

**Maps 1.3.0: look + Your map.** `.n2 :where(button,input,h*)` resets beat
Foundry's layered styles; font is `--vtm-font-phone`. Trips draw as GeoJSON
layers `n2-trips-*` updated by a rAF loop (~33 ms) from `splitPath`.
`scripts/v2/me-rules.js` (pure): blip on user flag
`vtm-chronicle-phone-map.token` {style, color, img}, pin `glyph` + `colorPicked`.
`openMyMap` in bridge.js is the player card. Directions stops join legs with
`joinLegs`. Live-tested only in the PC preview page.

**Maps 1.2.0: trip timers** (Poorly's pick). `scripts/v2/trip-rules.js` (pure,
`tests/trip-rules-test.mjs`): a trip on user flag `vtm-chronicle-phone-map.trip`
has status asked|road|done|no, departAt/arriveAt in chronicle-clock ms, a
simplified path. Go never moves the clock; the lead GM lands arrivals on the
calendar's `chronicleTime` setting change and every 15 s. Arrive now = there
at once, `early` until the clock reaches arriveAt. Skip to next arrival calls
Calendar `advanceSeconds` for the gap only. Hand moves end a trip.
Deploy note: `/mnt/project-files` lags; wait about 10 s after copying there
before `device_commit_files`, then md5-check on the PC.

**2026-12-01 (branch `claude/project-thread-7078ui`, from master).** Maps
0.5.0, noir and Kindred-aware: CARTO dark tiles with a blood tint (client
setting `look`: noir/night/street; inverted OSM fallback), pin kinds
(`map-rules.js` KINDS: elysium, feeding + resonance, haven, heat 1-5, seen =
SPC last seen, plus the old place kinds), visibility per item (`vis`:
public/coterie+`coterieId`/private/gm). Storage changed: one journal per
player (flag `owner` = user id, OWNER for that user, OBSERVER default) plus
the GM store (`owner` 'gm', the old "Chronicle Map", now OBSERVER); the lead
GM's `ensureStores()` creates them and moves 0.4 player pins once (flag
`version` 5). Stores live in a "Phone: Maps" folder, hidden from players'
sidebar. Search is bounded to `cityBox(defaultView)`. Lead GM emits
`map.<kind>` wire events for new Kindred pins. New `styles/map.css` (Maps
styling no longer has to go in phone.css). Tests: `tests/map-rules-test.mjs`,
`tests/browser/maps-smoke.mjs`. Not tried in real Foundry.
**2026-12-01 (branch `claude/project-thread-mhq1lm`).** Phone: Notes 0.7.0,
rebuilt: checklists, autosave, pinned notes, folders, search, undo, own
stylesheet `styles/notes.css` (scoped `.vn`, injected by the script). GM
handouts: from a note's paper-plane, an NPC phone (signed as the NPC) or the
Journal sidebar's "Send to phones (Notes)"; written to each player's User flag
`handouts`, phone notification, unread badge, Sent chip with read receipts and
Unsend; wire event `notes.handout`; `api.sendHandout/sendJournal/unsendHandout`.
Notes is now `adminAccess` (GM panel). The old `templates/notes-app.hbs` is
gone (a stale copy in the live folder is harmless). Tests:
`tests/notes-rules-test.mjs`, `tests/browser/notes-smoke.mjs` (stand-ins).

**2026-12-01 (branch `claude/project-thread-4vflub`, from master).** New module
**Holdings 0.1.0** (`vtm-chronicle-phone-holdings`), idea #5 of Poorly's
"vampire GTA" list: players buy or claim havens, fronts, clubs and blood
sources around Las Vegas on the phone. Fronts fill a safe with cash each night
(collect = Bank deposit), clubs/blood sources bring back regulars (Herd) to
feed on (one Hunger, never below 1), havens add Haven dots. Offers, claims,
upgrades and sales go to the Storyteller's inbox on the GM phone (charged or
paid through the Bank). Hits empty the safe and close a business 2 nights.
Night Desk's Dusk runs the night (dedupes by night number; the lead GM also
watches the `vtm-chronicle-nightdesk.desk` setting). Map pins are written
straight into the Maps 0.5 stores (private haven pins in the owner's store,
coterie pins for coterie places, public business/nightlife pins in the GM
store; item flag `holdingsId`). Sheet: Haven/Herd backgrounds named
"Haven (<place>)", removed on sale. State: world setting `state`. Needs
`"socket": true`, so enable + relaunch once. `api.havensOf(actorId)` is for
the Heat module (lay low at a haven). Test: `tests/holdings-test.mjs` (68
pass); screenshots checked in a headless browser with stand-ins only.
0.1.1 (review pass, same branch): checked against the real world data
(read from a copy of the LevelDB): groups The Camarilla / Touchstones /
Mortals / The Anarchs are `groupType: organization` and are now excluded
from owning places; several PCs already have Haven backgrounds (some typed
`merit`, e.g. Graves), so the inbox warns before adding a second. 72 tests.

**2026-12-01 (branch `claude/project-thread-5m9nya`, from master).** Contacts
0.14.0 (Poorly's "do all of the neglected modules" round; this thread did
Contacts only). Search, A-Z sections, My card, Favourites strip (stored in
Contacts' own `favorites` flag and mirrored into Calls' `favorites`, read as
the union), Recent tab built read-only from the Calls and Messages store
journals (`scripts/rules.js buildRecents`, one row per person; strangers who
reached out first stay "Unknown" like Calls), Groups tab from wod5e `group`
actors (seen when the viewer has Limited on the group or their character is a
member), contact card with Message / Call / Edit / star and confirm before
Delete. New `styles/contacts.css` (injected by JS too, since Foundry reads
`styles` only at server start); the old contact CSS in phone.css is unused now
but left in place. Tests: `tests/contacts-test.mjs`,
`tests/browser/contacts-smoke.mjs` (needs the `handlebars` npm package;
`@fortawesome/fontawesome-free` optional for icons). Copied live 2026-12-01
(backup `Data/modules/_vtm-backup-20261201-contacts-0.13.3.tar`). Not tried in Foundry.

**2026-12-07, later (same branch).** Battle Mode 0.24.0: "Fire" damage type
(Poorly's house rule): on a hit the margin is ignored and the weapon rating lands
as flat Aggravated (`finalDamage`, `isAggravated` in strikes.js). Test:
`tests/battle-mode-fire-damage-test.mjs`. Live 2026-12-07.

**2026-12-07 (branch `claude/project-thread-dpi4as`, stacked on
`claude/project-thread-p0vo6z`).** Battle Mode 0.23.1, Beast 0.2.2, Combat FX
0.3.1. Travis kept getting 0 in fights: with Blood Surge, wod5e posts the Rouse
check ("Rousing Blood - Punch", 0 normal dice) just *before* the real roll, and
Battle Mode matched it by the " - Punch" suffix and took it as the strike or
defense ("Punch 0", "Dodge 0"). Rouse checks are now skipped (`claims.js`
`isRouseTitle`). Beast's `/rouse/` never matched "Rousing", so failed Rouse
checks were carded as Bestial Failures. Combat FX waits 1.5 s on a Rouse check
so the effect plays once. Test: `tests/battle-mode-rouse-order-test.mjs`.
Separately, "0dv + 2dg" rolls (e.g. Stealth + Dexterity at Hunger 3 with a pool
of 2) are normal V5: Hunger dice replace normal dice. Live 2026-12-07.

**2026-12-01 (branch `claude/project-thread-6fro1b`, from master).** Combat FX
0.3.0 + Battle Mode 0.22.0. A dock strike played twice: Battle Mode's lunge
on the stage and a Combat FX effect on the canvas tokens (both read the same
wod5e roll message). Battle Mode now exposes `api.handlesRoll(message)`
(`scripts/claims.js`: claimed message ids plus a peek at pending
strikes/defenses/auras, so hook order doesn't matter); Combat FX skips those
(world setting `withBattleMode`: defer / fights / always; an older Battle
Mode counts as "fights"). Also: a power's Rouse check no longer replays its
effect (`roll-detect.js firstOfPair`), broken paths are skipped instead of
eating rolls, master `enabled` setting, per-rule `enabled`, Test buttons,
match value suggestions, the saved match type finally shows in the select,
live path chips, two-click delete/Reset, no redraw while tabbing between
fields. Test: `tests/combat-fx-battle-mode-test.mjs` (needs the battle-mode
register hook). Not tried in real Foundry.

**2026-12-01 (branch `claude/project-thread-8c78or`, from master).** Weather
0.4.0: Las Vegas desert model in `scripts/climate.js` (monthly climate eased
by day, real sunrise/sunset with DST, hourly temperature curve, moon phase,
weighted roll per month). Conditions: Hurricane/Tropical Storm removed (old
saves read as thunderstorm/rain via `LEGACY_CONDITIONS`), added `heat`,
`flashFlood`, `smoke`, `snow`; `thunderstorm` is labelled Monsoon Storm,
`cloudy` Overcast. Stored state gains `at` + `follow`: the temperature rides
the typical curve as the clock runs (`getWeatherState().temp` is the live
value, so Clock/Night Desk ±temp still work). New look `styles/weather.css`
(`.vwx`), api `getSunTimes`, `rollWeather`. Calendar 0.4.0: Tonight tab,
events gain `time`/`place`/`private`/`remindAll`, per-user reminders in user
flag `reminders` (`-1` = muted), fired per client from `checkReminders()`
(localStorage `lastCheck`/`fired`), rules in `scripts/agenda.js`, look
`styles/calendar.css` (`.vcal`). Both apps no longer redraw over another open
app (the phone reuses one screen element). Clock 0.2.2 maps the new keys to
FXMaster. Test: `TZ=America/Los_Angeles node tests/weather-calendar-test.mjs`.
Checked only with Foundry stand-ins in Playwright; not tried in Foundry.
Copied live 2026-12-01 15:30Z and md5-checked; backup of the old three
folders at `Data/modules/_vtm-backup-weathercal-20261201.tar`.

**2026-12-01 (branch `claude/project-thread-8irmf3`, off master).** New module
Heat 0.1.0 (`vtm-chronicle-heat`), the "vampire GTA" wanted meter Poorly asked
for: per-character 0-5 fangs (tiers Clean/Talk/Noticed/Hounded/Hunted/Burned),
separate from Nightfeed's city Masquerade Heat and coterie Heat. Lead GM owns
world setting `state`; players relay `layLow` over `module.vtm-chronicle-heat`.
Rises from wire events `links.seen` +2, `links.spree` +1, `feed.exposure` /
`feed.breach` +1, `job.failed` (`data.actorIds`, `data.heat`, from the
jobs/Hustle module), and by hand. Falls by laying low (1 fang per
`layLowMinutes`, default 20 real minutes; new Heat ends it) and at
`night.dawn` (`dawnCools`, default 1). Reaching 4 raises Nightfeed city Heat
once a night (`cityLink`). Player HUD fangs (draggable, strobe + "Heat rising"
slab), GM board HUD, phone app (badge, island, notification). Poorly said no
"fixer" rules (settle it in the story) and no map patrols for now. Tests:
`tests/heat-rules-test.mjs`, `tests/browser/heat-smoke.mjs`. 0.1.1 (review
pass, 2026-12-02): rendered fang PNGs (`tools/heat-fangs/render-fangs.py`), a
non-lead GM relays Heat-relevant wire events to the lead GM (socket op
`wire`; Core only saves the lead GM's events), player log uses Heat's own
words, PC types only, no island activity (it hid call timers).
## What changed recently

**2026-12-08 (branch `claude/project-thread-b0quev`).** Hustle round 2: the app is
renamed **Dead Drop** (module id unchanged, `vtm-chronicle-phone-jobs` 0.2.0) with a
designed icon (`icons/dead-drop.svg`, shown through registerApp `color` as a CSS
background; the `.hj-app-glyph` FA glyph is hidden). Poorly picked A1-5, B7-8,
C11, C13-16: quick 3-step job (`quick.js`, MapLibre tap-pin using Maps 2.0's
`map-styles.js`/`geo2.js` by dynamic import), SPC usuals (setting `templates`),
folded From list (`picker.js`), settle sheet (`settle.js`: grade clean/messy/bonus,
`present`, per-person `paid.each`; messy raises Heat via `api.raise` because Heat
only hears `job.failed`), Night Desk panel (`desk.js`; Night Desk 0.6.2 adds
`.nd-jobs-slot` on Tonight and calls `api.mountDesk`), crew chat (Messages 0.14.2
`api.createGroup/addToGroup/sendGroup`, GM only), open board (`open`, `minTrust`),
finish card (`finish.js`, socket `{type:'finish'}` + Soundboard `st-jackpot`/
`st-riser`/`st-sirens` to the crew's users), trust per SPC (derived from history,
no setting) and cold (setting `cold`, 3 Night Desk nights), Holdings places
(`holding {propId, kind protect|deliver}`; blown protect calls Holdings `api.hit`;
Holdings' own `stJob` jobs are still handled by Holdings' wire listener), chains
(`chainFrom`/`chainWhen`, status `waiting`), suggestions (Co-Storyteller 0.7.1
`propose_job` card -> `api.suggest`; Forge fallback). Tests: `tests/jobs-test.mjs`
104 pass, costoryteller 177 pass. Not tried in Foundry.

**2026-12-01 (branch `claude/project-thread-b0quev`, from master).** New module
Phone: Hustle 0.1.0 (`vtm-chronicle-phone-jobs`), mission jobs for the "vampire
GTA" round. Jobs in world setting `jobs`; player ops (accept, decline, step)
go to the lead GM over the module socket. Offer = SPC text (Messages api.send)
+ phone notification; accept = private pin in each crew member's own Maps 0.5
store (item has `jobId`); done = Bank api.deposit + boon in the player's
Contacts user flag (`boonsOwing`); blown = wire `job.failed` with
`data.actorIds` + `data.heat`, which the Heat module (`vtm-chronicle-heat`,
another thread) listens for. Offers expire on wire `night.dawn`. Forge
`api.ask` writes jobs. 0.1.1 (2026-12-02) review pass: multi-character
players (`charactersOf`), offers buzz once (`sentTo`, nudge), re-pin on a moved
job, every op routed to the lead GM. Test: `tests/jobs-test.mjs` (58 pass). Not tried in
Foundry; checked in a browser with stand-ins.

## Earlier (2026-11-29 / 30)

**2026-11-30, evening (branch `claude/project-thread-8oqnnc`, stacked on
`claude/project-thread-ot9oz4`).** Scenes + Scene Scout round (Poorly picked
plan items 1-5, A, C, D, F). Mind's Theater 0.26.0: the Scenes tab shows Library
backdrops beside Foundry scenes (`scenes-rules.js`; a Library picture counts
when `roleOf` says background or it is tagged Scout), a Scout search bar and
"Find more like this", Tonight's set list (`setlist.js`, world setting
`setList`; next item preloaded on every client via socket message `preload`;
also in the live bar and `api.setList`, hook `mindsTheater.setList`),
right-click menu, hover preview, keyboard, debounced search, previews for
scenes with no thumbnail (`thumbs.js wantPreviews`, world setting `previews`),
`api.addPictures`. Scene Scout 0.6.0: helper asks sources in parallel and
streams NDJSON (`/search` with `stream: true`), searches cached a day in
`%LOCALAPPDATA%\VtmSceneScout\cache\searches`, Higgsfield status cached 60s;
panel redraws only changed blocks/cards (`_replaceHTML` diff), recent searches,
tick + Save all queue, saves named and tagged into Library folder "Scene
Scout", card grid squeeze fixed (`grid-auto-rows: max-content`). Night Desk
0.6.1: set list on the Tonight tab. Tests: `tests/scout-rules-test.mjs`,
`tests/scout-helper-search-test.py`, `tests/minds-theater-scenes-tab-test.mjs`,
`tests/browser/scenes-scout-smoke.mjs` (Playwright + stand-ins, not Foundry).
The helper must be restarted to get 0.6.0 (an old helper still works, no
streaming). Scout 0.6.1: restarting crashed with WinError 10013 because the
old helper (started minimized by Foundry Companion) held the port; the helper
now detects a running copy, replaces an older one (`/shutdown`, else taskkill
if the port's process is scout_server.py) and falls back to ports
30787/30797/30807, which the panel probes. Test: `tests/scout-helper-startup-test.py`. Scout 0.7.0 (Poorly asked for
"always include / don't include / what we want" entries): the Prompt section
has What you want, Always include (House style, moved from Options) and Never
include (world setting `avoid`; helper adds "Do not include: …" to
generations and sinks web results matching it, `avoided_in`). House style
edits were never saved before; fixed.

**2026-11-30, afternoon (branch `claude/project-thread-ot9oz4`).** Jukebox
0.12.1: a deliberate seek (progress bar, 10s buttons) carries a `seekToken` in
the now-playing flag and lands at once on every client; before, it went
through the drift check and was dropped during the 15s correction cooldown.
`tests/ambiance-jukebox-test.mjs` caught up with 0.12.0 and passes again.
Mind's Theater 0.25.1: Delete on each Scenes card and in the selection bar
(confirms, warns about the players' map/backdrop, keeps the picture file).
The 38 merged branches still need deleting by hand on GitHub (the cloud
can't delete branches); their tips are listed in project files
`backups/deleted-branches-20261130.txt` and every commit is in `master`. All tests pass (battle-mode tests need
`node --import ./tests/battle-mode/register.mjs`).

**Battle Mode (minds-theater-wod5e) 0.20.0 to 0.21.0.** It failed in a live
session. Root cause: the module had no `"socket": true`, so all its socket
traffic was dropped; it now emits on `module.minds-theater` (tagged `bm`),
which needs no world relaunch. Quick SPCs have no attributes or skills, so
pools map to `exceptionaldicepools.<skill>` or
`standarddicepools.<physical|social|mental>` (`rolls.js spcPool`). The wod5e
"vampire" game system includes ghouls: use the adapter's `isKindred` /
`isGhoul` for Hunger, Rouse, frenzy, messy and halved damage. Defense for
GM-run targets goes to all GMs (first to answer claims it); unanswered
defense auto-resolves after 3 minutes. 0.21.0 adds a "waiting on defense"
line with GM Resolve, auto-apply damage (world setting `autoDamage`) with
Impaired/Torpor/Down tags, the V5 multi-attacker penalty, GM mob attacks, and
a GM practice fight. Tests: `tests/battle-mode-spc-kindred-test.mjs`.
Messages got `"socket": true` (its typing indicator never worked before; this
one does need a world relaunch).

**Forge 0.42.0 to 0.47.0.** Brief paste box and SPC portrait browser
(`scripts/portrait.js`, reads `Data/tokenizer/npc-images/SPCs`), AI sort for
loose prose, dimming portraits already in use; character blueprints
(`blueprint*.js`, spec `vtm-chronicle-forge/docs/character-blueprint.md`);
Focus setting, no invented scenarios, world setting `avoidMotifs` ("Keep out
of the writing", Eki dislikes audit/ledger/paperwork imagery); Connection tab
instruction presets in the SillyTavern style (client settings `presets` /
`activePreset`, applied in `ai.js chat()`, starter preset
`docs/presets/sourcebook-writer.forge-preset.json`).

**Forge 0.48.0 (2026-12-02, branch `claude/project-thread-ip39hd`).** The
portrait (picked, attached, or an edited actor's) is sent to the AI first and
the appearance is written from it; "Describe looks from this portrait" redoes
only the looks; a name the request gives is kept over Real Names (`given` in
the page-choosing call); `docs/quick-spc-blueprint.example.json`.

**Scene Scout 0.1.0 to 0.5.0 (new).** GM panel plus a local Python helper
(`helper/scout_server.py` on 127.0.0.1:30777, started by
`helper/Start Scene Scout.bat` or the Foundry Companion). Searches Wikimedia
Commons, Openverse, Brave image search (and Pexels/Unsplash/Flickr if keys
exist), ranks by relevance, crops 16:9, upscales to 4K, can restyle or
generate with the Higgsfield CLI (default model `nano_banana_2_1`, editable
world House style). Save goes to the Mind's Theater backdrop and Library by
default; making a Foundry scene is opt-in. Foundry v14 scenes need the image
on `levels[0].background.src`.

**Mind's Theater 0.24.0 / 0.25.0.** Scenes tab lists the world's Foundry
scenes (click = backdrop), Characters tab replaced Library, Library opens as
a Pictures picker, caption shows the Clock's time/date/weather, Hunger looks
on portraits. Delete for scenes came in 0.25.1.

**Jukebox (vtm-chronicle-ambiance) 0.10.2 to 0.12.0.** Renamed to Jukebox in
the UI only (id, settings, API and the "Chronicle Ambiance" playlist stay).
Per-player pause and mute, playback cut-out fixes, per-player style, deeper
Beast muffle, real listener list, players own the Jukebox journal so the queue
advances without a GM. It is Eki's own module; `yt-jukebox` in the same
folder is a third-party module.

**Night Desk 0.6.0, Co-Storyteller 0.6.0, Messages 0.13.0, Calls 0.7.0,
Bank 0.1.6.** Night Desk tabs Tonight / Inbox / Drops (timed drops in world
setting `vtm-chronicle-nightdesk.drops`, fired by the lead GM); the APIs other
modules call (`api.tonight`, `api.send`, `api.ring`, `api.voicemail`,
`api.charge`). Test: `tests/nightdesk-inbox-drops-test.mjs`.

**Beast 0.2.1.** A player with no assigned character (Vae, who owns actor
"Vampire") now follows their only Kindred, so Hunger sounds and vignette fire.

**Bleedr 0.1.1.** The dating app is now called Bleedr. Ids, settings keys and
`nc-` CSS classes are unchanged.

## Untested (do these before trusting the features)

- **Maps 1.0 (Nocturne Maps) in Foundry.** Search, chips, directions with
  real routes, Start moving a dot, GM drag and Move here, a player's dot
  appearing on another player's screen. Only checked with stand-ins.
- **Notes 0.7.0**: write a checklist, send a handout to a player, and a
  Journal entry from the sidebar (the v14 context-menu hook name is assumed).

- **Holdings 0.2.0.** Relaunch the world (new settings and the phone widget).
  Rent the Desert Rose, apply for a mortgage big enough to roll Finance,
  answer on the GM phone and check the Bank charge, the Lifestyle bills and
  the merits/flaws on the sheet; ask the AI for listings (needs the Forge);
  press Dusk, Collect into Cash, Bank it; miss two rent bills and see eviction.
- **Battle Mode in a real fight.** Restart the world (for Messages' socket
  flag), then run one GM + one player fight: defense prompts, player targets,
  SPC and ghoul pools, auto damage, mob attacks. The 0.21.0 UI was never
  looked at in Foundry.
- **Forge presets with a real model.** Load the starter preset, pick a model
  (e.g. `claude-opus-5-5`), generate an SPC and check that banned phrases,
  thinking budget and reasoning effort are actually applied.
- **Scenes tab 0.26 / Scout 0.6 / Tonight's set list.** Backdrops beside scenes,
  set list Next with preloading on players' screens, Scout live results and
  Save all. Only checked in a browser with Foundry stand-ins.
- **Folders + moods (Theater 0.27 / Scout 0.8 / Jukebox 0.13).** First start
  makes the 15 master Scene folders; moving a scene and a backdrop into one
  path; Scout's Save into guess; a mood's light and music when a card, the set
  list or Night Desk makes the picture the backdrop. Stand-ins only.
- **Scout web pictures (0.15.0).** Drag Send to Scout to the bookmarks bar and use it on a few real sites; paste a hotel gallery page; try the inbox folder and a Mapillary token on a named place.
- **Scout Auto upgrade (0.14.0).** Save a small web photo and a sharp 4K one with the UnoRouter model picked: only the small one gets a Touch up. Check the watermark look on a stock photo, and that blur flags look right.
- **Scout via OpenRouter (0.9.0).** Generate and Restyle with each of the three
  OpenRouter models at 2K and 4K. Check that the picture is 16:9, the cost toast
  appears, and the Forge's key is picked up.
- **Scroll keeper (Core 0.6.0).** Click around every suite window while
  scrolled down (Scenes delete, Night Desk, Forge, phone apps, Battle Mode)
  and check nothing jumps; also that tab switches still start at the top.
- **Scene Scout save to Mind's Theater.** Search, upscale, Save, and check the
  picture lands as the Theater backdrop and in its Library (not as a Foundry
  scene). The panel itself has not been opened in a real game either.
- **Soundboard 0.1.0** with real players: who-hears targeting, loops for a late
  joiner, Jukebox ducking, auto cues from a real Messy Critical / SOS / dawn.
- **Contacts 0.14.0**: Recent, Groups, Favourites shared with Calls, the new card. Stand-ins only.
- Mind's Theater 0.24/0.25 (and 0.25.1 scene delete), Night Desk 0.6, Jukebox 0.11/0.12 (and the 0.12.1 seek fix), Bleedr, Beast
  0.2.1: built and tested with stand-ins and Node tests only.

## Conventions

- **Always push finished work to GitHub** on a `claude/<topic>` branch, without
  asking, and give Eki the link. `gh` is not installed on Eki's PC, so give a
  compare link (`https://github.com/MuttVA/VTM-Smartphone-Core/compare/master...<branch>`);
  Eki opens the PR from it. If auto mode blocks a push, ask Eki to approve it.
- **Never commit the `vtm-chronicle-library` module itself** (private sourcebook
  imports, personal use only). The read-only text export in `library/vampire/`
  (Poorly's request, 2026-12-09) is the one exception, and only while the repo
  is private.
- **Never commit API keys.** Scene Scout keys live in
  `%LOCALAPPDATA%\VtmSceneScout\config.json`, outside the repo.
- Repo files are **LF**. Python text-mode writes on Windows turn them CRLF;
  strip CR before committing. `tests/forge-prompt-snapshot-test.mjs` fails on a
  CRLF checkout even on clean master (line endings, not a real bug).
- No global git identity on Eki's PC; Claude commits use
  `Claude <noreply@anthropic.com>`, set per clone.
- Deploying: copy changed module folders into the live install yourself (keep
  a backup of the old version). `sync-to-foundry.bat` mirrors with
  `robocopy /MIR`, so it deletes local-only files and skips `minds-theater*`;
  use it with care.
- Enabling a module or changing a `module.json` socket flag reloads or needs a
  relaunch of the world, so check whether players are connected first.
- Bump the module version and add a README changelog line with every change;
  mark untried features "Not yet tried in Foundry".
- Mind's Theater: the UI lives in `minds-theater`; `minds-theater-wod5e` is
  only Battle Mode on top of it.

## Environment notes

- Foundry v14, world `vampire-the-masquerade`, system `wod5e`. Chronicle is
  set in Las Vegas. Players: Sushi, Gumi, Bri, Terra, Vae; GMs Mutt and Yami.
- Foundry Companion (`tools/foundry-companion/`, installed to
  `%LOCALAPPDATA%\FoundryCompanion`) starts Name Bridge (port 30778) and the
  Scene Scout helper (port 30777) when Foundry launches.
- Higgsfield CLI is installed and signed in on the PC (used by Scene Scout).
- World databases can be read safely by copying
  `worlds/vampire-the-masquerade/data/<collection>` somewhere else (minus
  `LOCK`) and opening it with Foundry's bundled `classic-level`.
- The old clone at `C:\Users\genny\OneDrive\Documents\VtM Modules` is far
  behind; work from a fresh clone.
