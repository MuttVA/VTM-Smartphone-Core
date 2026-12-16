# VtM Chronicle Suite — Scene Scout (0.16.0)

Type a place and a time ("Fremont Street at 3 AM"). Scene Scout searches photo
sources for **wide** shots, scores each for a VtM night, lets you nudge the
16:9 crop, upscales to 4K (3840×2160) and makes it a Foundry scene.
Higgsfield can **restyle** a daytime photo into a 3 AM night (keeps the real
buildings) or **generate** a place no photo covers.

Status: helper tested on 2026-11-29 (search, scoring, crop/upscale, Higgsfield
generate + restyle, link/file import). Wikimedia images over 3840 px are fetched
as its standard 3840 px thumbnail, since it throttles programs that pull originals. The Foundry panel has **not yet been tried in Foundry**.

## Setup

1. Enable **VtM Chronicle Suite — Scene Scout** in the world (GM only tool).
2. Double-click `helper/Start Scene Scout.bat` and leave the window open while
   you scout. It only listens on `127.0.0.1:30777` (this PC).
3. Scenes sidebar → **Find a backdrop (Scene Scout)**, in its own row under Foundry's Create Scene / Create Folder buttons (those work exactly as before). Or `game.modules.get('vtm-chronicle-scout').api.open()`.

Needs Python 3 with `requests`, `pillow`, `numpy` (already installed on the GM PC).
Higgsfield features need the `higgsfield` CLI signed in (`higgsfield auth login`).

## How it works

- **Find photos**: the whole web through Brave Search (needs a free key),
  Wikimedia Commons, Openverse, plus Pexels, Unsplash and Flickr if you have keys. Keeps only shots ≥1600 px wide and wider than ~1.15:1.
  With "Smarter search terms" on, the Forge AI writes the search queries.
- **Your own finds**: drag any image from a web page onto the Scout window, drop a file from your PC, or paste an image address
  (right-click → Copy image address) and press Add. It then gets scored,
  cropped, upscaled and restyled like any search result. Some sites refuse to
  hand images to programs; save those and drop the file instead.
- **Score** (0–100, guess-weighted heuristic, not trained): darkness, no blue
  daytime sky, neon/sodium light pools, contrast, resolution, and how much
  survives the 16:9 crop. It can't tell a close-up of a sign from a wide street
  view, so use your eyes too.
- **Crop**: dashed box = Scout's automatic pick (follows edges and lights).
  Click the thumbnail to move it; the crosshair button resets to automatic.
- **Save**: crop → 4K → `worlds/<world>/assets/scenes/<city>/<name>.webp` (+ a
  `.json` note with the source page, licence and crop) → a gridless 3840×2160
  scene in the folder you pick under Options (*No folder*, any existing Scene
  folder, or *New folder…*). On Foundry 14 the picture goes on the scene's first
  Level. Scenes from 0.1.x that came out black are repaired automatically when
  the GM loads the world.
  - Upscale: *Quick* (Lanczos + sharpen on this PC, free), *Higgsfield AI*
    (`bytedance_image_upscale`, credits), or keep size. Photos already ≥3840 wide
    are just scaled down.
  - Narrow photos: crop, or *widen to 16:9 with AI* (`flux_2_pro_outpaint`, credits).
- **Search ranking**: results whose title or page match the subject you typed
  ("police station") come first, marked *on topic*; the VtM night score orders
  them within that. The subject leads every query; "night" is one variant only.
- **Generate** (0.3.0): open *Describe the scene to generate* and write as much
  as you like (layout, materials, light sources, time, weather, camera). *Write
  it out with Forge AI* turns a few words into a detailed description you can
  edit. A **House style** (Options, saved for the world) is added to every
  generation so scenes look like one chronicle; the default is a dark,
  documentary location-scout photo with no people. The palette button on any
  picture makes new generations match its look (up to 3), and the pen button
  on a generated picture puts its description back in the box to refine.
  Models: **Nano Banana 2.1 with thinking** (default, ~3 credits, 4K; can look
  up real photos of the place first), Nano Banana Pro, GPT Image 2, Seedream 5.0
  Pro, Soul Location (cheap, generic).
- **Restyle** (moon button) re-photographs that place with your description,
  house style and look references.

Generated images are cached in `%LOCALAPPDATA%\VtmSceneScout\cache`.

## Nightfeed's X links (0.15.1, videos 0.15.2)

0.15.4: `POST /crowdpics {wants: {query: count}, seen}` finds profile
pictures on Unsplash for Nightfeed's city crowd (one search per query, square
crops around faces, hotlinked from Unsplash with the photographer's name).

0.15.3: `POST /xprofile {handle, count}` reads X's public profile embed
(counts, bio, pictures, latest posts); `{ok: false, reason}` when X refuses.

0.15.2: a post's video (or GIF) is saved as `x-<id>.mp4` in the helper's cache
and served from `/cache/` for Nightfeed to copy.

The helper answers `POST /xpost {url, token}` for Nightfeed 0.14's "From X"
queue: one post on X read through X's public embed data (no account or key),
with its photos and the author's picture as data: URLs. Falls back to X's
oEmbed (words only). Restart the helper after updating so the new endpoint is
there. Test: `tests/scout-xpost-test.py`.

## Pictures from anywhere on the web (0.15.0)

- **Send to Scout bookmark.** Drag the *Send to Scout* button (next to Add) onto your browser's bookmarks bar. On any web page, click it: a small window lists the page's pictures (the biggest version of each), big ones ticked. Press *Send ticked* and they arrive in Scout as cards within a few seconds, tagged *sent*. *+ whole page* also has Scout read the page itself.
- **Paste a page.** Paste a page address (a hotel gallery, a Flickr album, a venue or Yelp page, an article) into the Add box: every big, wide picture on it comes in at full size, tagged *from the page*. Some sites refuse to show their page to programs; use the bookmark on those.
- **Full size, found for you.** A picture you add by its address comes at the biggest size its site keeps (WordPress, Shopify, Cloudinary, Wikimedia, Flickr, Google, Pinterest, Yelp, TripAdvisor, Amazon, Twitter/X, Squarespace, Medium and ?w= image services), tagged *full size found*. Auto upgrade does the same before it calls a picture small, so it touches up less.
- **Ctrl+V.** Paste a copied picture straight into Scout, or a picture or page address anywhere outside the text boxes.
- **Scout inbox folder.** The inbox button opens `Pictures\Scout inbox`. Pictures you save or drop there show up as cards (each file once). Change the folder with `inboxDir` in the helper's config.json.
- **Street photos (Mapillary).** Get a free Client Token (mapillary.com: make an account, then Developers, Register an application) and paste it under Options, Mapillary token. With *Street photos of a named place* ticked, a search that names a place found on the map adds street-level photos taken within about 100 m of it. They are mostly daytime: use Night fix. CC BY-SA.
- Restart the helper after updating.

## Auto upgrade on Save (0.14.0)

Every found photo is checked when you press Save (or Save all, or the set-list button). If it is **small** (under 2K wide once cut to 16:9), **blurry** (a blown-up or out-of-focus picture), or **watermarked** (a stock-site photo, or a stamp or caption the AI look model spots), Scout gives it a **Touch up** first and saves the touched-up picture: the very same place, framing and light, sharper and cleaner, at the AI picture size, then upscaled to 4K as usual. Both cards stay in the list; the original shows why in a chip (small, blurry, watermark).

- Pictures that are already good, and pictures an AI made (Generate, Night fix, Revise, Touch up), are saved as they are: no extra cost.
- Each Touch up is one AI picture on your service (about $0.05 at 2K on OpenRouter). The watermark look is a fraction of a cent and is remembered. Save again reuses the touched-up picture.
- **Options → Auto upgrade on Save**: *Small, blurry or watermarked photos* (default), *Every photo under 4K*, or *Off*.
- Needs the AI service (the Forge's connection) picked under Generate with; without it, photos are saved as they are. If Touch up fails, the original is saved and you get a note.
- The blur measure is guess-weighted, tuned on this chronicle's own saved Vegas backdrops (sharp photos 0.37-0.52, AI pictures 0.54-0.68, 2x blown-up ones 0.19-0.30; blurry below 0.33).
- Restart the helper ("Start Scene Scout.bat") after updating: the check is new in the helper.

## Named places and Touch up (0.13.0)

**Named places.** A search that names one real place, such as "Spectra Paradise Motel at 3 AM" or "Caesars Palace", is treated as that place rather than as any motel or hotel:

- Scout asks your Forge's AI service (UnoRouter) for the place's real name, other or older names, and address. It then checks the name on OpenStreetMap, which is free.
- It searches for the place several ways: the name with the city, the exact name in quotes, the other names, the address, the name without "Motel", and the street with the kind of place. Brave gets two of these searches instead of one.
- Photos whose title, page or file name carry the place's name (or its street number and street) are tagged **the place** and go first, even if they are small or not wide (Night fix widens them). Other motels drop below them, and the AI look is told which place it is.
- A green chip above the results shows the place and address Scout settled on.
- Without the AI service, a name in capitals (or "in quotes") still works. Searches for a kind of place ("a seedy motel", "police station") work as before. "An abandoned motel off Boulder Highway" uses the road for extra searches but still looks for a motel.

**Touch up** (wand) on every card: the very same picture, sharper and cleaner, in its own shape (as near as the model allows). Its framing, light, colours and look stay as they are. With words in the card's Revise box, it also makes that one small change ("fix the broken sign"). It costs one picture, like Generate.

## Night fix and Revise (0.12.0)

Every card now has two buttons that change the picture itself rather than prompting a new one:

- **Night fix** (moon): the same place, made a 16:9 backdrop. A tall or narrow photo is widened by filling in past its edges; it is made deep night (around 3 AM) in your Always include style, sharpened, and cleared of watermarks, captions and people in the foreground. Good for found photos that are nearly right.
- **Revise** (pen): type one change ("add rain", "take out the cars", "more pink neon") and press Enter. Only that changes; the new card keeps its Revise box open so you can keep going.

Both make a new card just before the old one, which stays. Both need a generator (your Forge's AI service, such as UnoRouter, picked under Options → Generate with) and cost one picture each. Re-photograph (camera) is the old moon button: it re-shoots the place from your description. Generated cards now name the service that made them (unorouter.com) instead of "openrouter".

## AI look and more results (0.11.0)

- **AI look** (Options, on by default when the Forge has an AI service). After each search, a vision model on your service (UnoRouter, OpenRouter…) looks at every picture.
  - It marks each one out of 10 for your scene: the right kind of place, a wide view, no people, captions or watermarks.
  - The list re-sorts by that mark. Pictures it turns down (3 or less) sink to the bottom, dimmed, with its reason.
  - Scout picks a quick, cheap model that can see (a Gemini Flash, Claude Haiku or GPT mini), or you can name one under *AI look model*.
  - About a cent a search. A search repeated today is free, because the marks are remembered.
- **More results:** the plain subject of the search ("Parking lot outside of Walmart") always goes along with the Forge's search terms. When fewer than 24 pictures come back, Scout searches again for the plain kind of place without names ("parking lot night"). Up to 90 pictures are scored, up from 60.
- Fixed: a greyed-out tick box (AI look, Smarter search terms) no longer switches the setting off while the AI service isn't connected yet.

**0.10.2:** whole-web (Brave) results no longer include TV news stills and social posts. Scout skips news, video and social sites, titles that read like a news story (breaking, shooting, arrest…), and pictures Brave gives no size for, which are almost always small article thumbnails.

**0.10.1:** Never include now takes up to 60 items, up from 30, when the 31st was silently dropped. A leading "no" ("no people") is read as "people", because the generator is already told "Do not include:".

## Vibes (0.10.0)

At the top of the Prompt section, **Vibe** saves the Always include and Never include boxes together under a name ("Gritty noir", "Neon fever dream"…), for the whole world.
- Pick a vibe to load both boxes.
- Type a name and press **Save vibe** (or Enter). The same name updates that vibe.
- An *edited* mark shows when the boxes differ from the loaded vibe.
- The bin deletes the vibe and leaves the boxes as they are.

**0.9.4:** UnoRouter sent pictures back at 1K through chat, although Scout asked for 2K. A Gemini model is now asked through Gemini's own API (`/v1beta`) first, where the size is honoured. Chat also sends the size the way Google's OpenAI form reads it. The helper window logs which route each picture took.

**0.9.3:** the name box on a result card has its own row. In a narrow window, a generated card's extra buttons squeezed it to a sliver you couldn't type in.

## Your Forge's AI service, such as UnoRouter (0.9.1)

Generate and Restyle go through whatever service the Forge is connected to: OpenRouter, UnoRouter or another OpenAI-style proxy. Scout uses the Forge's address and key, so there is nothing to set up. The Nano Banana choices are named after the service ("Nano Banana Pro via unorouter.com"), and the service's own name for a model is found automatically (UnoRouter calls Pro `gemini-3-pro-image-preview`). Below them, Options lists every picture model the service offers.

**Think hard (0.9.2):** Nano Banana 2.1 and Nano Banana 2 plan the picture before drawing it, as they did on Higgsfield. A service that refuses the setting is asked again without it. Pro always thinks.

A proxy is asked through chat first, then through Gemini's own API at `/v1beta`, then through `/images/generations`. If a model only answers in words, Scout says so; try another model.

## OpenRouter instead of Higgsfield (0.9.0)

Generate and the moon (restyle) button can use **OpenRouter** instead of Higgsfield: you pay per picture from your OpenRouter balance, with no credits that reset. Options → **Generate with** has an *OpenRouter* group:
- **Nano Banana 2.1** (~$0.05 at 2K, ~$0.08 at 4K)
- **Nano Banana Pro** ($0.13 at 2K, $0.24 at 4K)
- **Nano Banana 2** ($0.10 at 2K, $0.15 at 4K)

Prices are OpenRouter's on 2026-12-01. Nano Banana 2.1's price is an estimate, because OpenRouter lists it per token. A toast shows what each picture actually cost.

- **OpenRouter picture size**: 2K (default; Save's free Quick upscale takes it to 4K) or 4K.
- **OpenRouter key**: if the Forge is connected to OpenRouter, Scout uses the Forge's key and the box says so. Otherwise paste a key (kept in this browser only), or put `"openrouterKey"` in the helper's `config.json`.
- Higgsfield's upscale and Widen with AI still need Higgsfield. "Look up real photos first" is a Higgsfield-only feature.
- Needs the 0.9.0 helper: restart *Start Scene Scout.bat*.

## Save into (0.8.0)

Under the search bar, **Save into** picks the folder saved pictures go in: a Foundry scene goes in the Scene folder with that path, a Library picture in the Library folder with that path, and Mind's Theater's Scenes tab shows both there. The list is the chronicle's master folders (numbered, Las Vegas by Night's fifteen) with your subfolders under them. **Best match for the search** (the default) guesses from the search words: "Fremont Street at 3 AM" goes to Downtown & Fremont Street, "motel off Boulder Highway" to the East Valley; with no match it goes in no folder. The folder is fixed when you press Save, so a queued batch keeps it even if you search again. Make subfolders in the Scenes tab, or choose **New folder…** (type "Parent / Child" for one inside another). Needs Mind's Theater 0.27.0 for the master folders and the guess; without it the list is the Foundry Scene folders. It replaces Options → "Put new scenes in". Also: saving no longer makes the result list jump to the top.

## The prompt: want, always, never (0.7.0)

The **Prompt** section (it was "Describe the scene to generate") has three boxes side by side:
- **What you want**: this picture, as long as you like (empty: the search words are used). *Write it out with Forge AI* fills it.
- **Always include**: the House style (moved here from Options), saved for the world, added to every Generate and Restyle.
- **Never include**: saved for the world; commas or one per line. Every Generate and Restyle is told "Do not include: …", the Forge AI's write-up leaves them out, and web photos whose title, page or file name mention one sink to the bottom of the results, dimmed, with a "shows …?" note.

Fixed: edits to the House style were never saved for the world (typing updated the window but the save only ran when the value looked changed). Both boxes now save as you type.

## Starting the helper (0.6.1)

- Starting the helper when one is already running no longer crashes (Windows said *WinError 10013*). The same version says it is already running and the window can be closed. An older one (often the copy Foundry Companion started minimized when Foundry opened) is stopped and replaced: newer helpers are asked to stop, older ones are ended only if the program on the port is `scout_server.py`.
- If Windows has reserved port 30777 (Hyper-V, WSL and Docker reserve blocks of ports), the helper says so, shows how to list the reserved ranges, and moves to 30787, 30797 or 30807. The Scout panel looks there by itself when the Helper address setting is the default.

## Faster and smoother (0.6.0)

- **Results appear as they are scored**, best first, with a progress bar and a **stop** link, instead of after the whole search. The helper asks every photo source at the same time (they used to go one after another).
- **Recent searches** sit under the search bar as chips. A search made earlier today (same words, city and sources) comes back instantly from the helper's memory; **Search again** asks the sources afresh.
- **The window keeps its place**: saving, restyling or ticking redraws only the card that changed, so the list no longer jumps to the top and pictures don't reload. Open Options stay open. Many results no longer squeeze the cards into thin strips.
- **Save several at once**: tick the box on each picture (or **tick all**), then **Save all**. They save one after another in the background while you keep searching. A batch goes to the Library and never flips the backdrop. Tick **and add them to Tonight's set list** to plan the night as you go. The list button on a card saves one straight to the Library and onto Tonight.
- **Names stick**: pictures go into Mind's Theater's Library under the name you typed, in a Library folder called *Scene Scout*, tagged *Scout* and the city, so they show in the Theater's Scenes tab with the Scout badge.
- Mind's Theater's Scenes tab has a Scout search bar and **Find more like this**; `game.modules.get('vtm-chronicle-scout').api.search('Fremont Street at 3 AM')` does the same from a macro.
- The helper keeps the Higgsfield credit count for a minute, so the window opens at once; it asks again after a generation.
- Needs the 0.6.0 helper for live results (restart *Start Scene Scout.bat*); an older helper still works, all at once.

## Where Save puts it (0.5.0)

Options → **When I press Save**:
- **Make it Mind's Theater's backdrop** (default when Mind's Theater is on): the
  4K picture goes into the Theater's Library and becomes its backdrop. No
  Foundry scene is made, so nothing appears in the Scenes sidebar.
- **Add it to Mind's Theater's Library only**.
- **Make a Foundry scene** (the old behaviour; pick its folder).
- **Just save the picture**.

The picture is always saved to the save folder with its `.json` note.

## Backdrop scenes (0.4.0)

Scout's scenes are backdrops, not maps: the picture always fills the screen
with black edges (Foundry's default edge colour is light grey) and the view
can't be dragged or zoomed, for everyone. Scenes made before 0.4.0 are switched
over when the GM loads the world. Module setting **Lock Scout scenes as
backdrops** turns this off if you want to move around one like a map.

## Optional: whole-web search and more sources

Each needs an API key. Sign up:

- **Brave Search (whole web, recommended)**: https://brave.com/search/api/ → sign up for the free plan → API Keys → copy the key. $5 free credit a month = 1,000 requests; each Scout search uses 1, so ~1,000 searches/month free. Stock-photo sites (Getty, iStock, Shutterstock…) are skipped: they only show small watermarked previews.
- Pexels: https://www.pexels.com/api/ → "Your API key"
- Unsplash: https://unsplash.com/developers → New Application → the **Access Key** (not the Secret)
- Flickr: https://www.flickr.com/services/apps/create/ → "Apply for a non-commercial key" → the **Key** (not the Secret)

Put them in `%LOCALAPPDATA%\VtmSceneScout\config.json` (any you don't have can be left out):

```json
{
  "braveKey": "...",
  "pexelsKey": "...",
  "unsplashKey": "...",
  "flickrKey": "..."
}
```

Restart the helper. A source with a key is on automatically; untick it under Options to leave it out.

## Settings

- *Helper address* (per browser): default `http://127.0.0.1:30777`.
- *Save folder* (world): blank = `worlds/<world>/assets/scenes/<city>`.
- City, sources, upscale mode etc. are remembered from the panel.

## Presets per area (0.15.5, 2026-12-09)

With Forge 0.50.0, the scene description for the image generator names the **Scout scene descriptions** preset area; the photo search terms are a background job (no preset unless chosen). Not yet tried in Foundry.

## Night fix keeps the room (0.16.0, 2026-12-13)

Night fix is now a relight, not a redraw. Its prompt used to list outdoor night
lights (street lights, neon, headlights, dark sky) and hand over the whole
Always include style as instructions, so on an indoor picture the model opened
up windows and doors to show a lit city. It now tells the model to keep every
wall, window, door, blind and object as it is, light a room with its own lamps
and screens (dark glass outside), use the house style and "match this look"
pictures for colour and mood only, and add nothing in any area it extends to
make 16:9. Edits no longer turn on the image-search lookup. Restart the helper.

## Generate for other modules (0.17.0, 2026-12-16)

`game.modules.get('vtm-chronicle-scout').api.generate({ prompt, title })` opens Scout, fills "What you want" with the description and runs Generate (GM only, needs the helper and a Generate service). The picture lands in the list like any other, so the GM still picks, saves or sets it as the scene. The Co-Storyteller's Runner ("Picture it") and Vesper's picture card use it.

## Pictures back to other modules (0.17.1, 2026-12-16)

`api.generate` now resolves with the finished picture (or throws Scout's error). `api.thumbOf(picture)` gives its thumbnail address and `api.setScene(id, name)` saves it as the scene: Mind's Theater's backdrop when the Theater is on, otherwise a new Foundry scene that everyone is moved to. The Co-Storyteller uses these to show the picture and a Set as scene button in its own window.

## Real-photo look (0.18.0, 2026-12-16)

- **Camera-first vibes.** Once per world, the short vibes in `scripts/vibes.js` (about 80 to 120 words: lens, ISO, light only from real sources, sensor grain, slight softness, wear, screens off) replace the long ones. Each replaced vibe is kept as "Old · <name>" and the boxes take the new version of the vibe they held. The Never lists are cut to eight items and no longer ban grain, noise or soft focus, which is what made pictures look glossy. The built-in default style (Reset) matches the new Default.
- **Newer models.** Generate with lists Nano Banana 3 and GPT Image 2.6 Sunburst / Flare. Scout moves to Nano Banana 3 once, when the AI service lists it, unless the GM has picked a model since. Nano Banana 3 thinks before drawing. Each AI card shows the model that made it, and a saved picture's notes keep the model and prompt.
- **Built from a real photo.** Generate sends the best real photo from the search as the first image: a photo of the named place when the description names it, else the web photo the AI look rated 8 or more when the description is the search itself. The model keeps the real buildings and layout; the words set the time, light and mood. Options → "Guide Generate with a real photo of the place" turns it off. Restart the helper.
