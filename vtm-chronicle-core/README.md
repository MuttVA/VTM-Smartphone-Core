# VtM Chronicle Suite — Core

The foundation module for the VtM Chronicle Suite. It has no buttons or menus
of its own — installing it alone changes nothing you can see. What it does:

- Checks that the world is running the **WoD5e** system, and warns you (once,
  in a red banner) if it isn't.
- Adds one world setting, **Chronicle Name**, under *Game Settings → Configure
  Settings → Module Settings*, for the rest of the suite to display.
- Adds a **Rouse Check** helper (roll 1d10; 6–10 costs nothing, 1–5 costs 1
  Hunger) that other suite modules — and your own macros — can call.
- Ships the suite's shared look, **Chronicle UI**: the fonts, colors, glass
  window frame, buttons, toasts and small interface sounds every other suite
  module uses, so they all look like one product. Each player can pick an
  **Interface accent** (Blood, Elysium gold, Anarch violet, Inquisition cyan,
  Ember), lower **Glass effects** if Foundry feels slow, turn on **Reduce
  motion**, and set **Interface sounds** volume, all under *Configure Settings
  → Module Settings*. Module authors: see [DESIGN.md](DESIGN.md).
- Exposes all of the above at `game.modules.get('vtm-chronicle-core').api` so
  other modules in the suite (and future modules) can attach to it instead of
  duplicating logic.

Every other module in the suite will list this one as a dependency.

## Installing it

Foundry loads modules from its **Data/modules** folder. To install by hand:

1. Find your Foundry *User Data* folder. In Foundry's setup screen, it's
   listed under **Configuration** → *Data Directory* (on Windows this is
   commonly `C:\Users\<you>\AppData\Local\FoundryVTT\Data`, but confirm yours
   there rather than guessing).
2. Copy this whole `vtm-chronicle-core` folder into
   `<your data folder>\Data\modules\`, so you end up with
   `Data\modules\vtm-chronicle-core\module.json`.
3. Restart Foundry (or reload the Setup page) so it picks up the new module.
4. Open your world, go to **Game Settings → Manage Modules**, tick
   **VtM Chronicle Suite — Core**, and click Save.

## Checking it worked

With the module active, open the browser console (F12) in your world and run:

```js
game.modules.get('vtm-chronicle-core').api
```

You should get back an object with `rouseCheck`, `getHunger`, `setHunger`,
`getChronicleName`, and `isSystemActive`. You can also try a Rouse Check
directly on a selected token's actor:

```js
game.modules.get('vtm-chronicle-core').api.rouseCheck(canvas.tokens.controlled[0]?.actor)
```

That should post a chat message and, on a 1–5, bump the character's Hunger by 1.

## For other suite modules

Wait for the `vtm-chronicle-core.ready` hook before using the API, since
module load order isn't guaranteed:

```js
Hooks.once('vtm-chronicle-core.ready', (ChronicleSuite) => {
  ChronicleSuite.registerModule('your-module-id', { title: 'Your Module' })
  // ChronicleSuite.rouseCheck(actor), .getHunger(actor), etc. are now safe to call
})
```

## 0.4.0 (2026-11-18): the Chronicle Wire

The suite's modules now talk to each other through one shared feed of the
night's city events, `api.wire`:

```js
const wire = game.modules.get('vtm-chronicle-core').api.wire
wire.emit('my.event', { title: 'Something happened', actorId, severity: 'warn', location: { lat, lng, label } })
wire.on('phone.sos', (event) => { /* ... */ })   // one type, a family ('feed.'), or '*'
wire.recent({ since, types: ['feed.'], limit: 50 })
Hooks.on('vtm-chronicle-core.wire', (event) => { /* every event */ })
```

The lead GM's screen keeps the last 200 events in a hidden world setting, so
every GM screen sees the same night. Built-in bridges (scripts/bridges.js)
turn what the other modules already save into events, so they need no change:

| Event | From |
|---|---|
| `phone.sos`, `phone.sosCancelled`, `phone.sharing`, `phone.checkIn` | the phone's SOS, Find My and "I'm here" |
| `feed.heat`, `feed.breach`, `feed.exposure`, `feed.news` | Nightfeed's Masquerade Heat, breach marks, exposure posts, breaking news |
| `beast.frenzy`, `beast.messy`, `beast.bestial`, `beast.compulsion`, `beast.degeneration` | The Beast's night log |
| `coterie.heat` | a coterie's Heat changing |
| `night.dusk`, `night.dawn` | the Night Desk |

New world setting **Exposure raises coterie Heat** (on by default): a
Nightfeed breach or exposure post about a character gives their coterie +1
Heat (up to 5). The Night Desk's City tab shows the whole feed.

Checked in a mocked Foundry harness only. **Not checked:** in Foundry.

## 0.8.1 (2026-12-08): faces without the picker

`api.portraits.faces({ unused: true })` lists the pictures in the SPC
portraits folder (optionally only the ones nobody wears yet) without opening
the picker. Nightfeed 0.15 uses it to give its city crowd faces.

## 0.8.0 (2026-12-07): the SPC portrait picker, rebuilt

Poorly found 0.7's drawer poor: a 340px strip of tiny square thumbnails, no
preview, and a file-name filter that's useless when most names are hashes.
`api.portraits.pick()` (same options, plus `confirm`) now opens a full picker:
docked beside the window when there's room (resizable, width remembered),
otherwise in the middle of the screen, full height. Every subfolder is read at
once (folder chips with counts, "All folders" first); thumbnails are 3:4 with
a size slider and crop / whole-picture toggle; hovering or clicking shows a
large preview with size, shape, file size, date added and who wears it; search
matches file name, folder or the wearer's name; filter All / Unused / In use;
sort Newest, Oldest, Largest, Unused first, By folder, Name (dates and sizes
come from HEAD requests in the background). Click selects, double-click /
Enter / Use takes it; arrows move; Escape closes only the picker. Faces worn by
actors, tokens, Mind's Theater suites, or anything a module adds with
`api.portraits.registerUsed(fn)` (Nightfeed's city accounts) are badged.
Settings are remembered per browser. Test:
`tests/browser/portrait-picker-smoke.mjs` (`SPCS=<folder>` for real pictures).
Not yet tried in Foundry.

## 0.7.0 (2026-12-02): the SPC portraits drawer

`api.portraits.pick({ anchor, title, multi })` opens a side drawer docked to
`anchor` (right edge, or left when there's no room) showing
`Data/tokenizer/npc-images/SPCs` and its subfolders, the folder the Forge
uses: filter by name, faces an actor or token already wears are badged and can
be hidden, "Other file…" opens Foundry's picker. Resolves the path (an array
with `multi`) or null. `api.portraits.available()` is false for users who
can't browse files. Used by the phone's picture sheet (Phone 0.34), Mind's
Theater 0.28 and Contacts 0.15.1. Styles at the end of `chronicle-ui.css`.
Test: `tests/browser/portraits-drawer-smoke.mjs`. Not yet tried in Foundry.

## 0.6.0 (2026-12-01): windows keep their scroll place

Clicking anything in a suite window (deleting a scene, ticking a box, saving) used to throw the list back to the top, because the window redrew itself and the browser forgot where it was. Core now keeps the place for every suite window at once (`scripts/scroll-keep.js`): it notes where each scrolling box was, and when a redraw throws that away it puts it back (a box drawn again as a new element starts where the old one was). Scrolling you do yourself, and code that scrolls on purpose (setting `scrollTop`, `scrollTo`, `scrollIntoView`), is respected; another tab or view in the same box starts at its own top. Only the suite's windows are touched (ids or classes starting vtm, minds-theater, mt-, nf-), never Foundry's own chat, sidebar or sheets. A box can opt out with `data-scroll-reset`; `api.scroll.forget(el)` forgets a box's place. Test: `tests/browser/scroll-keep-test.mjs`. Not yet tried in Foundry.

## 0.5.0 (2026-11-26): Suite links

The apps now react to each other. Each link is a world setting in Core's
settings ("Suite link: ..."), on by default, and runs on the lead GM's screen
only (scripts/links.js). Links act only through each module's public api.

| Link | What happens |
|---|---|
| Spending sprees raise Heat | One character's traceable card spending in a night passes the limit (default $25,000): Masquerade Heat +1 and a gossip account posts about it. Ledger cash never counts. |
| A hot city watches money | At Masquerade Heat 4+, a large bank move raises the spender's coterie Heat by one (once a night) and the bank sends an unusual-activity notice. |
| Brand deals pay | A posted Nightfeed brand deal deposits its fee in the poster's bank account (Bank 0.1.5 `api.deposit`). |
| Seen in public | A frenzy, Messy Critical or Bestial Failure within an hour of a phone check-in shows on Night Desk's City tab with a "A stranger posts about it" button. |
| The Jukebox on the wire | `music.venue` and `music.track` events (Night Desk City tab, Music filter; venues in the Dawn recap). |
| Money in the Dawn recap | Night Desk's recap gets a money line (spent, cash, deposits, Resources rolls, Heat change). |

New wire events: `links.spree`, `links.watched`, `links.dealPaid`, `links.seen`,
`music.venue`, `music.track`. A wire event may carry
`data.actions: [{ id, label, icon }]`; Night Desk shows them as buttons and calls
`api.links.run(eventId, actionId)`. Night state lives in the hidden world
setting `linksState` and resets at Dusk and Dawn.

Checked in a mocked Foundry harness (tests/suite-links-test.mjs) only.
**Not checked:** in Foundry.

## Kept out of the Chronicle (0.9.0, 2026-12-16)

New: **Keep out of the Chronicle.** Right-click a character in the Actors sidebar (GM) and pick *Keep out of the Chronicle* for characters that belong to another chronicle. Every suite module then skips them: no phone, contacts or number, no Beast, Battle Mode, Combat FX or Wire events, no Forge cast or Co-Storyteller roster, no sheet buttons. Their sheets roll like plain WoD5e sheets. Keeping one out also clears what the suite had saved about them (other modules' flags, Wire and Beast log lines, their phone number, Co-Storyteller draft rosters). *Bring back into the Chronicle* undoes the flag. On first load this version keeps out Nicolette, Isabella and Vincenzo. For module authors: `api.isKeptOut(actorOrId)`, `api.keptOut.set(actor, bool)`, or check `actor.flags['vtm-chronicle-core'].keptOut` directly.

## New pictures show up without a reload (0.9.1, 2026-12-16)

Fix: the SPC portraits picker used to read `tokenizer/npc-images/SPCs` once per session, so pictures added to the folder only appeared after the refresh button or a Foundry reload. Now every time the picker opens it shows the last list at once, reads the folder again, and redraws if anything was added, removed or moved. `api.portraits.faces()` re-reads the folder when its list is more than 20 seconds old.
