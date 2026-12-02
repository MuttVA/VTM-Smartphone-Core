# Handoff: VtM Chronicle Suite (read this first)

State as of **2026-11-30**. Written so a fresh Claude (or person) can pick up
without the earlier conversations.

## The short version

- The live Foundry install (`C:\Users\genny\AppData\Local\FoundryVTT\Data\modules`)
  was checked file by file (line endings ignored) against **all open branches
  merged together**: every `vtm-chronicle-*`, `minds-theater` and
  `minds-theater-wod5e` folder matches. Nothing live is unpushed.
- **Update 2026-11-30, later:** Eki asked for everything to go straight into
  `master`, so all the branches below were merged into `master` in that order
  (no PRs). `master` now equals the live install.
- Most of the newest features have **not been tried in a real Foundry game**
  yet (see "Untested").

## Merge order (done: all merged into master on 2026-11-30)

Kept for history. Some branches were stacked on others.

| # | Branch | What it is | Stacked on |
|---|---|---|---|
| 1 | `claude/rename-ambiance-jukebox` | Ambiance renamed to "Jukebox" (user-facing only), Jukebox 0.10.2, Core 0.5.1 | master |
| 2 | `claude/jukebox-player-controls` | Jukebox 0.11.0 + 0.12.0: per-player pause/mute, cut-out fixes, own style per player, deeper Beast muffle, listener list, queue runs without a GM | 1 |
| 3 | `claude/minds-theater-vtm-rework` | Mind's Theater 0.24.0/0.25.0 (Scenes tab, Characters tab, Pictures picker, Clock caption, Hunger looks on portraits) + Battle Mode 0.17.0/0.18.0 | master |
| 4 | `claude/suite-upgrades` | Night Desk 0.6.0 (Tonight/Inbox/Drops), Co-Storyteller 0.6.0, Battle Mode 0.19.0 (Wire/Beast hooks), Messages 0.13.0, Calls 0.7.0, Bank 0.1.6 | 1 + 3 |
| 5 | `claude/battle-mode-fixes` | Battle Mode 0.20.0 → 0.21.0: socket fix, SPC pools, ghoul vs Kindred, GM defense, auto damage, multi-attacker rule, mob attacks, practice fight; Messages gets `"socket": true` | 4 |
| 6 | `claude/forge-spc-paste-portraits` | Forge 0.42.0/0.43.0: brief paste box, SPC portrait browser, "Sort with AI", dim used portraits | master |
| 7 | `claude/forge-json-blueprints` | Forge 0.44.0 → 0.47.0: character blueprint JSON import/export, Focus setting, "Keep out of the writing" list, model suggestions, SillyTavern-style instruction presets | 6 |
| 8 | `claude/rename-nightcap-bleedr` | Dating app Nightcap renamed to Bleedr (0.1.1, user-facing only) | master |
| 9 | `claude/beast-hunger-sounds-no-character` | Beast 0.2.1: a player with no assigned character follows their only Kindred | master |
| 10 | `claude/scene-scout` | New module Scene Scout 0.1.0 → 0.5.0 + `tools/foundry-companion/` | master |
| 11 | `claude/handoff-2026-11-30` | This file and `CLAUDE.md` | master |

Not in the list: `reference/remastered-disciplines` (PDFs + Markdown text of a
fan supplement, kept as a reference branch; nothing in the modules uses it, so
there is no need to merge it).

All the older `claude/project-thread-*` branches are merged (PRs #1 to #27).

## Module versions

Live = what is installed and running. Master = what `master` has (the
2026-11-30 evening work was fast-forwarded into master at 23:45Z; the folders and
moods round below is on the branch only).

| Module | Live | Master | Branch with the live version |
|---|---|---|---|
| minds-theater | 0.27.2 | 0.26.0 | claude/project-thread-8oqnnc |
| minds-theater-wod5e (Battle Mode) | 0.21.0 | 0.16.0 | battle-mode-fixes |
| vtm-chronicle-ambiance (Jukebox) | 0.13.0 | 0.12.1 | claude/project-thread-8oqnnc |
| vtm-chronicle-beast | 0.2.1 | 0.2.0 | beast-hunger-sounds-no-character |
| vtm-chronicle-clock | 0.2.1 | 0.2.1 | master |
| vtm-chronicle-combat-fx | 0.2.0 | 0.2.0 | master |
| vtm-chronicle-core | 0.6.0 | 0.5.1 | claude/project-thread-8oqnnc |
| vtm-chronicle-costoryteller | 0.6.0 | 0.5.0 | suite-upgrades |
| vtm-chronicle-coteries | 0.4.5 | 0.4.5 | master |
| vtm-chronicle-export | 0.2.0 | 0.2.0 | master |
| vtm-chronicle-forge | 0.47.0 | 0.41.0 | forge-json-blueprints |
| vtm-chronicle-nightdesk | 0.6.1 | 0.6.0 | claude/project-thread-8oqnnc |
| vtm-chronicle-phone | 0.30.2 | 0.30.2 | master |
| vtm-chronicle-phone-bank | 0.1.6 | 0.1.5 | suite-upgrades |
| vtm-chronicle-phone-calendar | 0.3.2 | 0.3.2 | master |
| vtm-chronicle-phone-calls | 0.7.0 | 0.6.2 | suite-upgrades |
| vtm-chronicle-phone-contacts | 0.13.3 | 0.13.3 | master |
| vtm-chronicle-phone-dating (Bleedr) | 0.1.1 | 0.1.0 | rename-nightcap-bleedr |
| vtm-chronicle-phone-feed (Nightfeed) | 0.10.0 | 0.10.0 | master |
| vtm-chronicle-phone-map | 0.4.0 | 0.4.0 | master |
| vtm-chronicle-phone-messages | 0.13.0 | 0.12.3 | suite-upgrades (+ `socket` flag in battle-mode-fixes) |
| vtm-chronicle-phone-notes | 0.6.0 | 0.6.0 | master |
| vtm-chronicle-phone-weather | 0.3.2 | 0.3.2 | master |
| vtm-chronicle-scout (Scene Scout) | 0.15.0 | 0.7.0 | claude/project-thread-wevzt2 (on 8oqnnc) |

`vtm-chronicle-library` is installed but is **not** in this repo on purpose
(see Conventions).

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
- Mind's Theater 0.24/0.25 (and 0.25.1 scene delete), Night Desk 0.6, Jukebox 0.11/0.12 (and the 0.12.1 seek fix), Bleedr, Beast
  0.2.1: built and tested with stand-ins and Node tests only.

## Conventions

- **Always push finished work to GitHub** on a `claude/<topic>` branch, without
  asking, and give Eki the link. `gh` is not installed on Eki's PC, so give a
  compare link (`https://github.com/MuttVA/VTM-Smartphone-Core/compare/master...<branch>`);
  Eki opens the PR from it. If auto mode blocks a push, ask Eki to approve it.
- **Never commit `vtm-chronicle-library`** (private sourcebook imports,
  personal use only).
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
