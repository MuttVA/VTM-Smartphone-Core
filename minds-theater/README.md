# Mind's Theater

## Installing
1. Close Foundry, or go back to its **Setup** screen.
2. Unzip `minds-theater.zip` into Foundry's **Data/modules** folder, so you end up with `Data/modules/minds-theater/module.json`.
   - Windows: `%localappdata%\FoundryVTT\Data\modules`
   - macOS: `~/Library/Application Support/FoundryVTT/Data/modules`
   - Linux: `~/.local/share/FoundryVTT/Data/modules`
   - Not sure? Foundry's **Setup → Configuration** shows your **User Data Path**; the modules folder is inside its `Data` folder.
3. Start Foundry (or refresh Setup), launch your world, and turn on **Mind's Theater** under **Game Settings → Manage Modules**.

Works with Foundry VTT v13 and v14. (The Scenes tab needs nothing else.)


A full-screen theater-of-the-mind stage for Foundry VTT v14 (works on v13 too). Everything you do shows on every player's screen at once.

## Opening it
- **The bubble**: the round masks button (GM only). Click to open or close the panel. Drag it anywhere; it remembers where. Right-click it to enter or leave the theater instantly.
- **Shift + M**, or type `/theater` in chat (`/theater on`, `/theater off`).

## Panel tabs
**Stage**
- **Preview privately**: set the whole stage up on your screen only (a blue PREVIEW badge shows it's private). Players keep seeing the map, or the current theater. When it's ready, press **Send to everyone** and it goes live with the title card. **Discard preview** throws it away. An unfinished preview survives a reload. Right-clicking the bubble while previewing also sends it.
- **Enter the Theater / Leave the Theater**: everyone's screen fades to the curtain, shows your title card, then reveals the stage (or returns to the map).
- **Background**: pick any picture or webm from the library. Choose fill/whole image, a slow drift, and mute for videos. Changing it crossfades.
- **On stage**: bring people and props on. Each one can fade in, fade to the background (dim and blur), fade out, take the spotlight, flip, move forward/back, or be resized and positioned with sliders.
- **Cut-out or Shadow Box**: each person on stage has a switch (0.8.0: a Shadow Box has **Behind the picture**, for pictures with transparent parts: the dark card as before, a color from the color wheel, or a picture of your own from the Library, or dropped on the little picture or the row; New Arrivals has it too). **Cut-out** shows the picture as-is (for art with a transparent background). **Shadow Box** puts any picture, even a plain rectangle, in a framed card with darkened inner edges and a thin glowing star border. In Shadow Box mode you get crop sliders (left/right, up/down), zoom, edge shadow, a shape (portrait, tall, square, wide…), a border style (Starlight gold, Arcane violet, Frost, Ember, Moonsilver or none) and your own border color. The thumbnail shows the crop.
- **New Arrivals** (a fold-out section above the stage list): the starting look for anyone you add: size, height, Cut-out or Shadow Box (with shape, border, color, edge shadow and crop), which way they face, whether they arrive visible or faded out, and whether their name is filled in. Save looks as presets ("Party portraits", "Monster boxes"…) and switch between them in one click. **Use for new arrivals** on anyone in the stage list copies their look; **Apply to everyone on stage** gives the current look to everyone already there.
- **Groups**: pick a group for anyone in the stage list (or "+ New group"). Everyone in a group moves together, whether you drag one of them on the stage or use the Left/Right and Up/Down sliders; hold Ctrl while dragging to move just one. The group bar lets you rename a group, fade it in, out or to the background, or ungroup it.
- **Actors and tokens**: drag an actor from the sidebar straight onto the stage while the theater is up (it lands where you drop it), or onto the stage list. Right-click an actor → "Put on stage". On the map, the theater-masks button on the token HUD puts that token on stage (all selected tokens go on together as a group), and **Add selected tokens** in the panel does the same.
- **Entrance styles**: Fade in, Walk in from the side, Rise from the mist, Burst of light, Step out of the shadows, or Drop in. Choose the default for newcomers in New Arrivals (presets remember it) and change anyone's entrance from their row. They play when someone comes on stage or is faded back in, and (unless you turn it off) they leave the same way. Entrance speed is under Display & Presets → Entrances.
- **Spotlight camera**: when someone takes the spotlight, the camera glides in on them (and keeps slowly pushing in while they hold it), then eases back out when the spotlight clears. Set how far it zooms, how much it centers them, how long the move takes, or turn it off under Display & Presets → Camera.
- **Floating**: everyone on stage drifts gently up and down, each at their own pace. Change how much (or turn it off) under Display & Presets → Floating.
- **Stage curve**: people turn slightly inward the further they stand from the center, as if on a curved stage, so the scene feels deeper. Change the amount (or turn it off with 0°) under Display & Presets → Stage curve.
- **Right-click anyone on the stage (GM)** for a menu: spotlight, fade in/out, fade to the background, flip, Cut-out/Shadow Box, portrait (switch between the actor's portraits), bigger/smaller, bring to front/send to back, entrance style, group (join, leave, new group, fade or remove the whole group), use their look for new arrivals, edit in the panel, or remove from stage.
- **On the stage itself (GM)**: drag people to move them, double-click to spotlight, Shift + scroll to resize. On a Shadow Box: Alt + drag moves the picture inside its frame (cropping), Alt + scroll zooms.
- **Caption** in the corner, and quick **time of day** buttons. **Default** (the first one) puts the lighting back to the stage's plain look after any of the others. **Clear the stage** (beside Fade all out) takes everyone off the stage at once; they leave the way they came in, and the groups go too.

**Characters** (0.24.0: takes the Library's place in the tabs)
- **Sorted by Coterie** (0.24.2, the default when there are any): one section per wod5e group (the Coteries module's Coteries, Cells, Packs and Organizations), in the Actors sidebar's order, members in each (someone in two groups shows in both), then **Not in a group**. A chip per group at the top. **Drag someone onto another group** to move them; hold **Ctrl** to add them without taking them out; drop on Not in a group to take them out. **Sort by** switches to Folder or Nothing.
- **Sorted by your Actors folders** (0.24.1): your coteries and organisations, in the same order and colours as the Actors sidebar (the folder above them shown small beside the name). A chip per folder at the top shows only that one. **Drag someone onto another folder** (its heading, its cards or its chip) to move them there; empty folders stay, so there is always somewhere to drop.
- **Every Actor in the world**, in their Foundry folders (the same folders as the Actors sidebar; each folds shut, remembered on this computer). New Actors show up by themselves; party groups are left out.
- **Search** by name, filter **Players'** (anyone a player owns) or **NPCs**. A tile shows their default portrait and their type (Vampire, Ghoul, Mortal, SPC...). A gold edge marks a player's character; a red mark shows who is **on the stage now**.
- **Click** someone to put them on stage as their default portrait (you stay on the tab, so you can add several), or **drag** a tile onto the stage. The **pencil** opens their portraits.
- **A picture…** puts an uploaded picture on stage instead (a prop, a stranger with no Actor).

**Pictures** (what the Library was; no tab of its own since 0.24.0)
- Opens when a picture is wanted: **Picture…** under Background on the Stage tab, **A picture…** beside Bring someone on, and **Choose picture** behind a Shadow Box. **Back** returns to where you were.
- Everything it did is still there: folders, uploads, adding Foundry files or a whole folder, dropping files, search, the large viewer, selecting several to move.

**Actors picker** (added in our copy, 0.10.0; a shelf since 0.11.0)
- Your Actors as tiles, so you do not have to drag them in from the sidebar every time. It starts **empty**: only the Actors you put on the shelf are offered. **Drag an Actor from the Actors sidebar** onto the picker to put it there (a message shows while it is empty); the **×** on a tile takes it off again (the Actor itself is not touched).
- Where: in the **Library**, the **Actors** chip (beside All, Pictures and Videos); on the **Stage** tab, **Bring an actor on stage**; in the **Groups** editor, the **Actors** button in **Add people**. They all show the same shelf.
- **Search** by name (every word has to match), filter **Characters** or **NPCs**. A tile shows their default portrait, an **NPC** tag, and how many portraits are in their **suite**. A long shelf shows the first 120; **Show more** adds more.
- **Click** a tile to put them on the stage (in the Groups editor: to add them to the open group). The pencil on a tile opens their **Portraits**. A tile can also be **dragged** like an Actor from the sidebar. While choosing a picture to put behind someone, clicking an Actor uses their picture.

**Portrait suites** (added in our copy, 0.9.0; redesigned in 0.11.0; looks and a default in 0.12.0)
- Each Actor can have a **suite** of portraits (calm, angry, hurt, in disguise...). They are kept on the Actor, so every scene and every saved group can use them.
- **Open the window**: right-click an Actor in the Actors sidebar and choose **Portraits…**, or right-click them on the stage and choose **Portrait > Manage portraits…**, or press **Portraits** on their row in the stage list, or the pencil on their tile in the Actors picker.
- **The default portrait**: click the **star** on a portrait's card (or **Make default** beside its name). That one is what the **Actors picker** shows for them, and what **arrives** when they are put on the stage (from the picker, by dragging them from the sidebar, from the sidebar menu, or into a saved group), with its look. Their own portrait can be the default too. Click the star again to go back to their own portrait. The window says which one is the default at the top. There is no token art anywhere in this: an Actor is shown by a portrait.
- **The window**: the portraits are cards in a grid (the Actor's own portrait first, marked *From the Actor*; a gold *On stage* tag shows which one is being worn now; a small sliders badge shows one with its own look). Click a card and it opens beside the grid on a **little stage** showing how it will stand. **Name** it, **Use on the stage now** (everyone on the stage who is that Actor), move it **earlier or later**, or take it out. Open **Add portraits** to add pictures from the Library or from Foundry's files, or drop pictures, actors or tokens anywhere in the window. The Actor's own portrait can be **added to the suite** so it can be named and given a look.
- **Its own look**: the same things as on the Stage tab and in the Groups editor: **Cut-out or Shadow Box**, **size**, **up or down (where the feet stand)**, **facing** (face the middle, always mirrored, as drawn), and for a Shadow Box the **shape, border, border color, crop, zoom and edge shadow**. Whatever you change comes with that portrait when it is switched to or put on the stage; whatever you do not change stays as the stage has it (New Arrivals). **Reset** puts a portrait back to the stage's usual look. Where someone is standing is never changed.
- **Behind the picture**: in a Shadow Box, for a portrait that is see-through (a cut-out with no background), choose what shows behind it: the **dark card** (as before), **a color** (the color wheel, or a swatch), or **a picture** (from the Library or Foundry's files, or dropped on the preview). **Use this for every portrait in the suite** gives them all the same one. A portrait with nothing chosen puts the dark card back when someone wears it; their own portrait leaves the figure as it is.
- **Switch** on the stage: right-click them, then **Portrait**: a grid of pictures (with more than six, a search box; Enter picks the first). The first nine carry a number, and pressing it picks that portrait while the menu is open (the number does not reach the macro hotbar). Pointing at one opens it **large beside the menu**, and pointing at a name opens it **large beside the menu**. On the stage list, the **Portrait** button on their row opens the same grid. The new picture fades in over the old one.
- **Faster editing** (0.23.0, ported from the D&D sibling's 0.26.0):
  - **Drag the cards to reorder them.** A gold edge shows where the card will land; dropping one on the Actor's own picture puts it first.
  - **Select several**: Ctrl-click adds or removes one, Shift-click selects the run from the open portrait, Ctrl+A selects all. A bar over the cards then offers *(name)'s look* (the look of the portrait open on the right), *Paste look*, *(name)'s background*, *Take out* and *Clear selection*.
  - **Copy and paste a look** with the two buttons beside a portrait's name, or Ctrl+C / Ctrl+V. A copied look stays while Foundry is open, so it can go from one Actor's window to another's.
  - **Undo**: taking portraits out (one or several, the default too) shows *Took out … Undo* for 8 seconds.
  - **Double-click a card**, or press Enter, to put that portrait on the stage now.
  - **Keys** on the cards: arrows move, Delete takes out, Enter puts on the stage, Escape clears the selection.
  - **Add portraits > Library** opens on **Only (first name)'s art**: pictures named after them ("Lucia", "Lucia 2", "Lucia Ortega 3"). With none it says so and shows everything. A picture already in the suite is ticked, and clicking it opens that portrait instead of adding it twice. It shows up to 120 and says when there are more, and typing in its search no longer redraws the whole window.
  - A player sees only what the GM's player-access settings allow (no look buttons without *look*, no Library without *art*).

**Groups** (added in our copy, 0.8.0)
- A **saved group** is a set of people kept under a name: their pictures, where each stands, how big, which way they face, Cut-out or Shadow Box with everything about the box (crop, zoom, border, edge shadow and what is behind the picture), their entrance, and whether they arrive visible, faded out or in the background. Put one on any scene's stage in one click, as often as you like; the saved group is never changed by that.
- **Make one** with **New group** (the editor: a little stage to drag people about on; add people from the Library, or drop an actor, a token or a picture on the stage; size, flip, Cut-out or Shadow Box for each), or set one up on the Stage tab and press the floppy-disk button on its group bar (or choose it in **Save a group from the stage**). Everything is saved as it is changed.
- **Put on stage** has options above the list: **clear the stage first** (or add to what is there; a second copy of the same group is numbered), **they arrive** as saved, all visible, or all faded out (to fade in together when you are ready), and **stand around** a point (the group keeps its shape, centred where you choose). It works while previewing privately too.
- Cards can be renamed, edited, copied and deleted; search finds a group or a person in one.
- From a macro: `game.modules.get("minds-theater").api.groups.list()`, and `groups.put("Party", { replace: true, arrive: "hidden", centerAt: 50 })`.

**Scenes** (0.24.0: the world's real scenes; 0.26.0: every backdrop in one place, Tonight's set list)
- **Foundry scenes and Theater backdrops together.** Your Foundry scenes, in the same folders as the Scenes sidebar, and the Library's backdrops (wide pictures, and everything Scene Scout saved, in their Library folders; portraits stay out), as picture cards in two groups. Chips: All, Scenes, Backdrops, Scout, No folder. Changes made anywhere (the sidebar, the Library, Scene Scout) show at once.
- **Click a card**: its picture (or video) becomes the Theater's backdrop, crossfading as usual (privately while previewing). The backdrop now has a red edge and a **Backdrop** badge; the scene the players' map is on says **Players**.
- **Tonight** (top of the tab): the backdrops and scenes you mean to use tonight, in order. Add with the list button on a card (or **T**, or drag cards onto it, or from Scene Scout); drag to reorder; **Next** shows the next one, and the one after it is already loaded on every screen (yours and the players'), so the cut is instant. Also in the live bar (Previous / Next) and on Night Desk's Tonight tab. It is a list of pictures, separate from the Acts (which are saved stages with cast and mood).
- **Scene Scout bar**: type a place and press Enter to search the web in Scene Scout. **Find more like this** (right-click) searches for a card's name. A search here with no match offers to look for it in Scout.
- **Right-click a card** (or its ⋯ button) for everything: make it the backdrop, add to Tonight, move everyone's map there, look at it on your own map only, find more like this, move to a folder, rename, configuration, delete (scenes) or take out of the Library (backdrops; the file is kept). With several selected, the menu acts on all of them.
- **Hover a picture** to see it large (the magnifier button in the bar turns this off). Cards load only a small preview: a scene with no thumbnail of its own gets one made once (kept in `<upload folder>/_thumbs/`), so the tab never loads 4K pictures just to draw cards.
- **Keys**: arrows move between cards (Up/Down keep the column), Enter makes it the backdrop, Space selects, Shift+arrow selects as you go, T adds to Tonight, Delete deletes, Escape clears the selection, / goes to the search box, the Menu key opens the menu.
- **Sorting**: drag a card onto a folder (scenes into scene folders, backdrops into Library folders). Ctrl-click or Shift-click to select several, then drag any of them or use the selection bar (Add to Tonight, Move to…, Delete). Each scene folder has buttons for a new folder inside, rename, and delete (deleting a folder never deletes a scene).
- **Search** waits for a pause in your typing, and looks through names, navigation names, Library tags and folder names.
- The settings ticked on the old Scene settings page (in this world: gridless) are still given to every new scene.
- **Theater Scenes** in the header of the Scenes directory, and `game.modules.get("minds-theater").api.openScenes()`, open the tab. Tonight from a macro: `api.setList.add({ src, name })`, `api.setList.next()`, `.prev()`, `.go(i)`, `.get()`, `.clear()`.

**Atmosphere**
- Time of day presets (Dawn, Morning, Midday, Golden Hour, Dusk, Night, Midnight, Torchlight, Storm) plus brightness, contrast, color, light color, strength and blend, and flickering firelight.
- **Mist** that creeps in from the corners: any color (or swatches), thickness, how far it creeps, drift speed, and low ground fog.
- Framing: dark edges and cinema bars.

**Title Card**
- Title, subtitle, a leaving message, font (any font in Foundry), text color, curtain (black, mist color or white), hold time and fade speed. Preview it on your screen only, or replay it for everyone.

**Display & Presets**
- Choose which parts of Foundry players stop seeing during the theater (sidebar and chat, hotbar, scene controls, navigation, player list), or cover everything for full cinema.
- See-through stage just for you, spotlight dimming, zoom and glow color, name plates, fade speed, size of new arrivals.
- **Saved scenes**: save the whole setup and load it again in one click.

## Macro API
```js
const mt = game.modules.get("minds-theater").api;
mt.open();
mt.enter(); mt.exit();
mt.preview(); mt.send(); mt.discardPreview();
mt.setBackground("path/to/forest.webm");
mt.addToStage("path/to/villain.png", "The Ash Queen");
mt.update(s => { s.atmosphere.mist.color = "#b3263a"; s.atmosphere.mist.density = 0.8; });
```

## Changes in our copy
## For module authors: building on Mind's Theater

Mind's Theater is the **core** that encounter and combat modules require. They do not replace the stage; they attach to it: they put things on the people on the stage, add tabs to the panel, and react to what happens. A starting module to copy is in `tools/example-module/`.

**Require it** in your module.json, so Foundry loads Theater first and warns if it is missing:

```json
"relationships": { "requires": [ { "id": "minds-theater", "type": "module", "compatibility": { "minimum": "0.15.0" } } ] }
```

**The api** is `game.modules.get("minds-theater").api`. It exists from `init` (so you can attach early) and is complete when the hook `mindsTheater.ready` fires (or call `api.whenReady(fn)`). `api.apiVersion` is the version of this contract (now **1**): it goes up only when something that exists is changed or removed; new things are added without changing it.

- **Connect**: `api.connect({ id, title, apiVersion: 1 })` gives `{ ok, message }`. If `ok` is false your module was written for a newer Theater than the one installed; the GM is told, and you should not carry on. Connected modules are listed in the panel's **Display & Presets** tab.
- **Decorations** (health bars, intent icons, status rows, hit numbers): `api.decorators.register("my-module.hp", { slot, order, key, render })`. `slot` is `"above"` (over their head), `"below"` (under their feet) or `"over"`. `render(figure, ctx)` returns HTML, a DOM node, or null for nothing, and `ctx` is `{ state, focus, isGM, api }`. They are drawn on **every screen**, players' too. A decoration is drawn again only when its `key(figure, ctx)` string changes (by default, what your module keeps on the person). One that throws is left out and reported once; it cannot break the stage. `api.decorators.unregister(id)` takes it away.
- **Tabs** in the panel (GM): `api.tabs.register({ id: "my-module.encounter", label, icon: "fa-solid fa-swords", order, mount(el, ctx) })`. `mount` fills `el` each time the panel is drawn. Ids cannot be the panel's own (stage, library, groups, scenes, atmosphere, transition, display).
- **The stage**: reading is for everyone, changing it is the GM's. `api.stage.get({ live })`, `figures()`, `figure(id)`, `figuresOfActor(uuid)` give copies. `addActor(actor | uuid, { x, y, hidden, ext })` puts them on as their default portrait (with its look) and gives the new ids; `update(id, { x, y, h, flip, state, name, mode, box, enter, ext })`; `move(id, { x, y })`; `remove(id | [ids])`; `spotlight(id | null)`; `clear()`.
- **What your module keeps on a person**: `api.stage.ext.set(id, "my-module", { hp: 7 })` and `ext.get(id, "my-module")`. It lives at `figure.ext["my-module"]`, is merged over what was there (a key set to null is taken away, `null` takes it all away), is saved with the stage and so is on every screen and survives a reload. Keep it small and plain.
- **Hooks** (fired on every screen; `info` is `{ local, preview }`: `preview` is true while the GM is rehearsing privately, so a combat engine should usually ignore those):
  - `mindsTheater.ready` (api)
  - `mindsTheater.stateChanged` (state, info): any change at all
  - `mindsTheater.figureAdded` (figure, state, info) · `mindsTheater.figureRemoved` (figure, state, info) · `mindsTheater.figureChanged` (figure, previous, state, info): moved, changed portrait, or anything kept on them changed
  - `mindsTheater.spotlightChanged` (figureId or null, previousId or null, state, info) · `mindsTheater.activeChanged` (active, state, info): the theater going live or off
- **Everything else** the panel can do is in `api` as before: `open`, `enter`, `exit`, `update(fn)` (change anything on the state), `setBackground`, `groups.put`, `openSuite`, `library`.

The rules behind this are in `scripts/extensions.js` (no Foundry in them) and are checked by `tools/extensions-test.mjs`; the drawing is `scripts/decorations.js`.

Mind's Theater was made by a friend, who gave us permission to work on it. Our changes, newest first:
- **0.26.0** (VtM): the **Scenes tab** shows the Library's backdrops beside the Foundry scenes (`scenes-rules.js`), with a **Scene Scout** search bar and **Find more like this**; **Tonight's set list** (`setlist.js`, world setting `setList`) at the top of the tab, in the live bar and on Night Desk, loading the next backdrop ahead on every screen (socket message `preload`); right-click menu, hover preview, keyboard; search waits for a pause; scenes with no thumbnail get a small preview once (`thumbs.js wantPreviews`, world setting `previews`) instead of loading the full picture. The Library's search also finds tags. API: `addPictures([{ src, name, tags }], { folderName })`, `setList.*`; hook `mindsTheater.setList`. Tests: `tests/minds-theater-scenes-tab-test.mjs`, `tests/browser/scenes-scout-smoke.mjs`. Not yet tried in Foundry.
- **0.25.1** (VtM): a **Delete** button on each Scenes card and in the selection bar (Eki asked). It confirms first, says if the scene is the players' map or the Theater's backdrop, and deletes the Foundry scene only, not its picture. Test: `tests/minds-theater-scene-delete-test.mjs`. Not yet tried in Foundry.
- **0.25.0** (VtM): the **caption** can carry the chronicle's **time, date and weather** from the Clock under the place ("3:12 AM · Sun Nov 29 · Rain, 61°"), on every screen, kept current; with no text of its own the place is the backdrop's name. Stage tab → On-screen caption → *Add the time and weather* (on by default). `calendar-link.js` clockLine.
- **0.24.0** (VtM): the tabs are now Stage, **Scenes**, **Characters**, Groups, Atmosphere, Title Card, Display. **Scenes** is the world's Foundry scenes in their folders as picture cards (click = backdrop; activate, view, move, rename, configure; drag or multi-select into folders; Scene Scout's finds badged and filterable), `scripts/scenes-view.js`. **Characters** is every Actor by folder with VtM types, a players' filter and an on-stage mark (Actors of type `group` left out). The Library has no tab: it opens as **Pictures** when a picture is wanted, with Back. Removed: the Scene settings page, Generate Background and its image-service settings (`scenes/page.js`, `scenes/apps/*`, `image-gen.js`, `scenes/migrate.js`); the ticked scene settings are still given to new scenes. VtM Chronicle look for tabs, cards and folders in `chronicle-ui.css`.
- **0.15.0**: **Mind's Theater is the core for encounter and combat modules**: a versioned api (`apiVersion` 1) that exists from `init`; `connect`; **decorations** on every person (health bars, intent icons, status rows) drawn on every screen; **tabs** in the panel; a **stage api** (add an Actor, update, move, remove, spotlight) and **what a module keeps on a person** (`figure.ext`); hooks for people arriving, leaving and changing, the spotlight and the theater going live; a **Connected modules** list in the Display tab; a starter module in `tools/example-module/`. See "For module authors" above.
- **0.14.0**: (1) **portraits stay bright in dark scenes**: the scene's brightness, contrast and saturation now go on the background, and the portraits get a softer share of them (allowing for the tint laid over the screen), so Night, Midnight and Storm do not wash the people out. Display tab → **Keep portraits bright in dark scenes** (60% to begin with; Off puts back the old, equally-dark look). (2) **people turn to face the middle by themselves**: someone who arrives facing the middle (the New Arrivals default) turns round when you drag them across the center, and the stage curve follows their side; right-click → **Always face the middle** switches it per person, and **Flip** by hand switches it off for them. (3) **groups can move one at a time**: each group has a switch (the link button on the group bar, or right-click → Group → **Move together**); with it off, dragging moves just that portrait (Ctrl-drag then moves the group). Ctrl-drag still moves one from a group that moves together. Saved groups remember it. Checks: `tools/stage-light-test.mjs`.
- **0.13.1**: the portrait window's preview is a **big close-up** of the picture or card (shape, border, crop, zoom, what is behind it; a checkerboard shows what is see-through), with an **On the stage** switch for the small, true-to-scale view of its size and where its feet stand.
- **0.13.0**: **select many pictures in the Library** and drag them into a folder together: a tick box on every picture (Shift-click for a range, or Ctrl/Cmd/Shift-click on the picture), **Select all**, and a bar with **Move to folder…** and **Clear**. Dragging any selected picture takes the whole selection onto a folder tile or the Library path (`scripts/library-select.js`).
- **0.12.2**: the portrait window **scrolls** (its lower controls and Add portraits could not be reached).
- **0.12.1**: **token art is gone** from the actor side: no token art in the portrait window or as a default, no Shift for token art, no "Put on stage — token art" in the sidebar menu, no "Use token art" button or menu item, and no "Actors use" choice in New Arrivals. Actors are shown by their portrait (tokens put on the stage from the map still use the token's own picture).
- **0.12.0**: a **default portrait** for each Actor (the star in the portrait window): it is what the Actors picker shows and what arrives on the stage; every portrait in a suite can have its **own look** (Cut-out or Shadow Box, size, feet, facing, frame, crop, zoom, shade, and what is behind it) that comes with it, shown on a little stage in the portrait window. Checks: `tools/suite-look-test.mjs`.
- **0.11.0**: **Clear the stage** (one button), a **Default** lighting look, the **Actors** picker is now a shelf you fill by dragging Actors in (empty to begin with), a **redesigned portrait suite window** with a background (color or picture) for each portrait that comes with it when worn, little pictures and a **big hover preview** when choosing a portrait (right-click menu and the stage list's **Portrait** button; `scripts/preview.js`, `portrait-pick.js`). Checks: `tools/suite-back-test.mjs`, the shelf in `tools/actors-test.mjs`.
- **0.10.1**: all of our styles (Scenes, Groups, portrait suites, Actors picker) now live in `minds-theater.css` (a stylesheet added as a new file is not picked up until the world is relaunched, so the suite window showed unstyled).
- **0.10.0**: the **Actors picker** (`scripts/actors.js` the rules, `actors-view.js` the picker, `minds-theater.css`; checks in `tools/actors-test.mjs`): in the Library as an Actors chip, from the Stage tab, and in the Groups editor.
- **0.9.1**: the Speaker (spotlight and microphone-driven talking) tried in 0.9.0 was taken out again. Portrait suites stay.
- **0.9.0**: **portrait suites** (`scripts/suite.js` the rules, `suite-view.js` the window, flag `flags.minds-theater.portraits` on the Actor, a picture fading into another in overlay.js, `minds-theater.css`; checks in `tools/suite-test.mjs` and `tools/portrait-op-test.mjs`). `drop.js` is the one place a drop becomes entries.
- **0.8.0**: the **Groups** tab (saved groups: `scripts/groups.js` the rules, `scripts/groups-view.js` the tab, `minds-theater.css`, checks in `tools/groups-test.mjs`; world setting `groupPresets`) and **Behind the picture** for Shadow Boxes (`box.back` in state.js, drawn by overlay.js, controls in the panel; part of a saved group too).
- **0.7.0**: the **Scenes** tab (above): browse the scene compendiums, add scenes to Foundry with your scene settings, use a scene as the backdrop or put its picture in the Library, all of Foundry's scene settings, and giving them to every scene Foundry creates. It is the Slate Scenes and Slate Scene Defaults code brought in (`scripts/scenes/`, styles in `minds-theater.css`, checks in `tools/scenes/`), no longer needing the Slate or the Bestiary: the compendium listing is its own (`scripts/scenes/packs.js`). New world settings: `sceneConfig`, `sceneUseSettings`, `sceneMigrated`, `sceneFolder`.
- **0.6.2**: dropping a Scene on the Library (or the stage list) takes its picture from the scene's levels in Foundry 14 (and from the scene itself in 13). It used to read `scene.background`, which in 14 is a deprecated shortcut that warns and can come back empty. The rule is in `scripts/scene-picture.js` (checked by `tools/scene-picture-test.mjs`).
