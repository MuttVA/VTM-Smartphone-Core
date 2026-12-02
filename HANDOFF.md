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

Live = what is installed and running. Master = what `master` had before the
2026-11-30 merge; `master` now has the live versions.

| Module | Live | Master | Branch with the live version |
|---|---|---|---|
| minds-theater | 0.26.0 | 0.25.1 | claude/project-thread-8oqnnc |
| minds-theater-wod5e (Battle Mode) | 0.21.0 | 0.16.0 | battle-mode-fixes |
| vtm-chronicle-ambiance (Jukebox) | 0.12.1 | 0.12.1 | master |
| vtm-chronicle-beast | 0.2.1 | 0.2.0 | beast-hunger-sounds-no-character |
| vtm-chronicle-clock | 0.2.1 | 0.2.1 | master |
| vtm-chronicle-combat-fx | 0.2.0 | 0.2.0 | master |
| vtm-chronicle-core | 0.5.1 | 0.5.0 | rename-ambiance-jukebox |
| vtm-chronicle-costoryteller | 0.6.0 | 0.5.0 | suite-upgrades |
| vtm-chronicle-coteries | 0.4.5 | 0.4.5 | master |
| vtm-chronicle-export | 0.2.0 | 0.2.0 | master |
| vtm-chronicle-forge | 0.48.0 | 0.41.0 | claude/project-thread-ip39hd (0.48.0, 2026-12-02) |
| vtm-chronicle-nightdesk | 0.6.1 | 0.6.0 | claude/project-thread-8oqnnc |
| vtm-chronicle-phone | 0.33.0 | 0.30.2 | claude/project-thread-v381xk |
| vtm-chronicle-phone-bank | 0.1.7 | 0.1.5 | claude/project-thread-v381xk |
| vtm-chronicle-phone-calendar | 0.5.0 | 0.3.2 | claude/project-thread-v381xk |
| vtm-chronicle-phone-calls | 0.8.0 | 0.6.2 | claude/project-thread-v381xk |
| vtm-chronicle-phone-contacts | 0.15.0 | 0.13.3 | claude/project-thread-v381xk |
| vtm-chronicle-phone-dating (Bleedr) | 0.3.0 | 0.1.0 | claude/project-thread-v381xk |
| vtm-chronicle-phone-feed (Nightfeed) | 0.12.0 | 0.10.0 | claude/project-thread-v381xk |
| vtm-chronicle-phone-map | 1.5.0 | 1.4.2 | claude/project-thread-v381xk |
| vtm-chronicle-phone-messages | 0.14.0 | 0.12.3 | claude/project-thread-v381xk |
| vtm-chronicle-phone-notes | 0.8.0 | 0.6.0 | claude/project-thread-v381xk |
| vtm-chronicle-phone-weather | 0.5.0 | 0.3.2 | claude/project-thread-v381xk |
| vtm-chronicle-scout (Scene Scout) | 0.7.0 | 0.5.0 | claude/project-thread-8oqnnc |

`vtm-chronicle-library` is installed but is **not** in this repo on purpose
(see Conventions).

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

## What changed recently (2026-11-29 / 30)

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
