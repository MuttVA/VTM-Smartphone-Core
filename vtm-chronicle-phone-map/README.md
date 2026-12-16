# VtM Chronicle Suite — Phone: Maps

A live, shared map for the Chronicle phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)) — like Google My
Maps, but free: anyone can drop pins and draw labeled routes/territories,
and everyone else sees them appear instantly. Runs on real streets (Leaflet
+ OpenStreetMap) rather than a fictional overlay — no API key, no billing,
unlike Google's own map tiles.

## How it works (1.0)

- **Explore:** the search bar finds real places and addresses and your
  table's pins; the chips under it find kinds of places around you; tap a
  place for its sheet (Directions, I'm here, Save). Tap an empty spot to
  drop a pin with its address; tap anywhere else to close the sheet.
- **People:** where every character is. Your blue dot can be dragged, or
  set with the locate button the first time. The GM can drag anyone.
- **Directions:** Car, Bus, Walk and Celerity times, the route on the map,
  steps, and Start to travel.
- **Saved:** every pin, route and area you can see. Tap one to go there.
- **Contribute:** Add a place, Draw a route (tap points, then Finish),
  Draw an area. A pin has a kind, a name, an address, notes, who can see it
  and a color; only its maker or the GM can change or delete it.
- **Layers** (top right): map type and which pins show. **Expand** breaks
  the map out of the phone into a big floating view with zoom buttons.
- **GM:** Contribute > *Set the starting view* saves where everyone's map
  opens; *Pin this scene to a place* puts everyone with a token in the
  scene there.
- If Contacts is installed, a pin's "added by" line uses your own Contacts
  nickname for that person.

Requires `vtm-chronicle-phone`, which requires `vtm-chronicle-core`. Install
all three.

## Installing it

Copy this `vtm-chronicle-phone-map` folder into your Foundry data folder's
`Data\modules\`, restart Foundry, and enable it alongside the rest of the
suite under **Game Settings → Manage Modules**.

## Scope notes

- Map tiles are Esri's keyless street, dark gray and satellite maps
  (Default, Night, Noir, Satellite) or OpenStreetMap's standard tile server
  (Classic), no API key, no billing, with the attribution shown in the
  corner. CARTO's basemaps, used up to 0.5, now need a key. This is the
  free alternative to Google Maps' own tiles, which require a billed API key.
- Search, places, hours and bus stops come from OpenStreetMap through
  Photon, Nominatim and Overpass; routes from the OSRM servers run by
  FOSSGIS (routing.openstreetmap.de). All free, no key, called from each
  player's browser. Real places have no photos, star ratings or reviews.
- Address search uses OpenStreetMap's free Nominatim geocoder. Its usage
  policy technically asks for a custom User-Agent header, which a browser
  won't let a webpage set — in practice this is exactly how a huge number
  of small/hobby Leaflet projects use it, and at this app's tiny,
  occasional-search volume it's very unlikely to be an issue, but it isn't
  strictly to-the-letter policy-compliant and there's no clean fix from the
  browser side alone.
- Bundles [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2-Clause) locally —
  see `lib/leaflet/LICENSE-leaflet.txt`.

## 1.6.0 (2026-12-09): place photos and pin colours

- **Photos on every place card, like Google Maps.** Under the buttons: a wide first photo, then a sideways strip, "+N" and an Add tile. Tap a photo for the full-screen viewer (swipe, arrow keys, photographer and licence, Source link). The count on the first photo (or "+N") opens **See all**: every photo in a Google Images style grid.
- **Automatic photos**, free and keyless: Wikimedia Commons pictures of the place, found by its name near its spot (Bellagio, Golden Nugget, the Mob Museum...), plus its own OSM/Wikidata picture when it has one. A pin with a private name, a dropped pin or an address gets pictures taken right there instead ("taken nearby"). A wrong one: tap the eye in the viewer ("Not this place"); the Storyteller's hide is for everyone, a player's just for them.
- **Add your own** to any place, saved pin or Kindred pin: Unsplash search (through Scene Scout's helper, so on the PC that runs it), Wikimedia search, Choose a picture (the phone's picker: Photos, files, paste), several files at once, drag a picture onto the card, Ctrl+V, or paste a picture link. Everyone sees added photos, first; the adder or the Storyteller can remove them. Kept in the adder's own map store (flag `photos`).
- **Pin colours.** Layers > Pin colours: any colour for each kind of pin (Elysium, haven, feeding ground, Heat...), the search result pin and the nearby-places dots. The Storyteller's choice is for everyone; a player can pick their own on top. The pin editor (Edit) also takes any colour now, not only the swatches.
- Tested in the browser smoke test (tests/browser/nocturne2-photos-smoke.mjs) at a 270 px phone; not yet tried in Foundry.

## 1.5.2 (2026-12-09): upright pin icons

The diamond pins for Kindred places (havens and the like) showed a square with a tilted, off-centre icon: MapLibre sets the marker's own transform, which wiped out the 45-degree turn while the icon kept its counter-turn. The diamond is now drawn behind the icon, so the icon stays upright and centred. Not yet tried in Foundry.

## 1.5.1 (2026-12-07): home badge

- A player's blip shows a little gold house when they're standing at one of their Holdings havens
  (within about 120 m). Needs Holdings 0.2. Not yet tried in Foundry.

## 1.5.0 (2026-12-07): SPCs, riding together, and more

- **SPCs on the map.** Storyteller panel > Add an SPC: any character from your Actors gets a blip. New SPCs are hidden from players until you tap the eye. They can travel, be moved and ride with others.
- **Ride together.** Pick people in the panel (or tap a pile of blips) and they move and travel as one: Place, Move here, a drag or a trip for one of them takes them all. A player's Go asks for the whole group. Split up ends it.
- **Stacked blips.** People at the same spot show as one pile of faces; tap it to see who's there, Move all, or Ride together.
- **Arrival time tag** under anyone on the road.
- **Arrival lines.** "Dez and Lou arrived at Bellagio, 11:45" on the Storyteller's phone and the Chronicle Wire.
- **Quick places.** Star a place from its card; starred places show in the panel and are one tap in Place.
- **Hide or show** anyone with the eye in the panel or on their card. Hidden people only show for you (and themselves).
- **Send.** A player's place card has Send: it texts the place to another character (needs Messages 0.14.1), and tapping it opens Maps there.

## 1.4.3 (2026-12-02)

- Storyteller panel: every player character is listed under People, including anyone not on the map yet, each with a Place button. Tap Place, then tap the map, and they're there.

## 1.4.2 (2026-12-02)

- Every sideways row (people in search, a card's buttons, travel modes, Your map's buttons) scrolls with the mouse wheel or a drag whenever it's too wide, like the chips.
- A name or address cut short in a list shows in full when you hover it. Hints in Your map wrap instead of being cut.

## 1.4.1 (2026-12-02)

- The row of place chips (Restaurants, Coffee, Bars...) scrolls with the mouse wheel or by dragging, and fades at an edge with more chips behind it.

## 1.4.0 (2026-12-02): Nocturne Maps 2.0 for everyone

- 2.0 is now the Maps screen for every player and the Storyteller. The old preview switch is gone; a client setting "Use the old Maps screen (1.0)" brings 1.0 back on one computer if needed.

## 1.3.0 (2026-12-02): look and your own map (2.0 preview)

- The app uses the phone's iPhone-style font, and Foundry's own button and input styles no longer squash its rows.
- A traveller's route glows like Google Maps, with the part already driven faded, and their portrait blip moves along it smoothly every frame.
- Your map (tap your avatar, top right): pick how your blip looks to everyone (portrait or dot, ring colour, any picture), show or set where you are, drop pins with an icon and colour, see your pins.
- Directions take up to 3 stops between start and destination.
- Fixed: Edit place and Add chronicle place dialogs failed to open.

## 1.2.0 (2026-12-02): trip timers (2.0 preview)

- Go no longer jumps the clock. A trip runs on the shared chronicle clock: the traveller is "on the road" and their dot moves along the route as the clock moves; they arrive when it reaches their arrival time. Several people can travel at once.
- A player's Go asks the Storyteller: Start the trip, Arrive now, or No.
- Arrive now puts someone there at once; they're marked "ahead of the clock" until it catches up, so their scene can start while others finish theirs.
- The Storyteller panel lists who's on the road (Arrive now, Stop) and has Skip to next arrival, which moves the clock to the next arrival only.
- Players see "On the road to X, arrives 11:45" on their map. Moving someone by hand ends their trip.
- The mouse wheel opens and folds the bottom card.

## 1.1.0 (2026-12-02): Nocturne Maps 2.0 preview

- New screen, off by default: Game Settings > Phone: Maps > "Nocturne Maps 2.0 (preview)", per person.
- MapLibre map on OpenFreeMap's free vector tiles: smooth zoom, rotate, 3D buildings. Looks: Auto (follows the in-game clock), Default, Night, Satellite.
- One search for addresses, businesses, landmarks, your saved places and people. Geoapify (world setting "Geoapify key") finds exact house numbers; street-only results are marked "Approx." with a yellow pin.
- A bottom card with three sizes (peek, half, full) you drag between. No tab bar.
- Chips (Restaurants, Coffee, Gas...) from Geoapify Places, with hours, phone and website.
- Directions: Car, Bus, Walk, Celerity, route on the map, Geoapify steps. A player's Go asks the Storyteller; a yes moves them (and the clock, if the GM picks that).
- Storyteller tools behind the crown: key status, starting view, add a chronicle place, Move here.
- Without a key, chips show the places already drawn on the map at once and add the free service's (slow) results after.
- Search puts a landmark before a bus stop, car park or gift shop named after it. Bus times show at once as an estimate.
- While directions are open, other characters fade so the route and its end stay readable. The Storyteller's map opens on the whole coterie.
- tools/preview2.html: the new screen on a stand-in Foundry, for a look without a world. tools/geo-test.html: the address and places check.

## 1.0.2 (2026-12-02)

- Maps now shows under Chronicle Settings on the GM's own phone, so the GM can open it without a player phone.

## 1.0.1 (2026-12-02)

The map still opened on Miami: the GM's saved starting view was from the
old chronicle. A saved view more than 150 km from Las Vegas (while the
Forge city is Las Vegas) is now ignored, and the lead GM's next login resets
it to Las Vegas. Search is bounded around the view, so it now finds Vegas
places too. **Not checked:** in Foundry.

## 1.0.0 (2026-12-02): Nocturne Maps

The app now works like the big real-world maps apps, in character, over the
real Las Vegas. Our own name and logo (Nocturne Maps), no Google branding.

- **Search bar and chips.** Type any real place or address in the valley:
  results come as you type, nearest first, with your own table's pins on
  top. Under the bar: Restaurants, Coffee, Bars, Casinos, Hotels, Gas,
  Groceries, Pharmacies, Hospitals, Bus stops, Parking, ATMs, Police,
  Churches. A chip lists and marks what is on screen around you. Your
  recent searches show when you tap the empty bar.
- **Bottom sheet for a place.** Name, kind, distance, address, opening
  hours, phone, website, and buttons: Directions (with the drive time on
  it), I'm here, Save (makes a pin with the address filled in). Tap an
  empty spot (or right-click) to drop a pin: it looks up the street
  address. Table pins open in the same sheet.
- **Everyone's dot.** Your character is the blue dot; everyone else is
  their portrait with their name. Drag your own dot to move; the GM can
  drag anyone, and on any place sheet gets *Move here* (one character or
  Everyone). New world setting *Everyone sees every character* (on): off
  goes back to only those who share their location. Airplane mode, a dead
  battery or a seized phone still hides a dot from players. Moves glide on
  everyone's screen.
- **Directions.** From and To pick from you, other characters, table pins,
  recent places or a spot on the map. Tabs with real times: **Car** and
  **Walk** on real streets (OSRM), **Bus** estimated from the street route
  (walk to the nearest real stop by name, a night-service wait, the ride,
  the walk at the end), **Celerity** for characters with the Discipline
  (the walking route at walking time / (1 + dots)). Arrival time comes from
  the chronicle clock. Steps lists turn-by-turn. **Start** runs the
  traveller's dot along the route and puts them there. The GM also gets
  *+N min* to move the clock on by the trip. If a service is down, times
  are estimated and say so.
- **Tabs:** Explore, People (where everyone is), Saved (the table's pins),
  Contribute (add a place, draw a route or area, GM starting view, pin the
  scene). Layers picks Default, Night, Satellite, Noir or Classic and the
  old layer switches.
- Pins can carry an address (`address`, also in `api.addPin`) and search
  finds it.

**Not checked:** in Foundry. Tested with `tests/nocturne-rules-test.mjs`,
`tests/map-rules-test.mjs` and the Playwright stand-ins
`tests/browser/nocturne-smoke.mjs` and `tests/browser/maps-smoke.mjs`; the
services were checked to answer a browser on the GM's PC.

## 0.5.0 (2026-12-01): noir and Kindred-aware

- **Noir look.** The map is now the dark CARTO night map with a blood tint and
  a vignette (free, no key). Layers > *Map look* (or Configure Settings) picks
  Noir, Night (dark, untinted) or Street (the old daytime map). If the dark
  tiles can't load, the street map is shown inverted so it stays dark. Pins,
  popups, search and the edit sheet were restyled to match; the zoom buttons
  moved bottom-right so they no longer hide under Layers.
- **Kindred pins.** A pin now has a kind: Elysium (gold, name always shown),
  Feeding ground (with the herd's Resonance), Haven, Heat hotspot (level 1-5
  with a glow that grows with it), Last seen (pick the SPC; shows their face,
  and older sightings of the same person fade), plus the old place kinds.
  Each Kindred kind has its own switch under Layers. New Kindred pins from
  players go on the Chronicle Wire (`map.elysium`, `map.heat`, ...) so Night
  Desk sees them.
- **Who sees it.** Every pin, route and area is Everyone, a coterie (needs
  Coteries), Only me, or Storyteller only (GM). A small badge on the pin
  says which. The GM sees everything.
- **Nobody can delete your pins.** Each player now has a map store of their
  own that only they and the GM can write; the old shared "Chronicle Map"
  journal becomes the GM's (read-only for players). The first time the GM
  logs in on 0.5, every old player pin moves to its maker's store. The stores
  sit in a "Phone: Maps" journal folder and are hidden from players' Journal
  sidebar. Delete asks in a suite dialog instead of the browser's box.
- **Search stays in the city.** Search looks at your own pins first, then
  places inside the GM's starting view (the Las Vegas valley): "Fremont"
  finds Fremont Street, not Fremont, California. *Search beyond Las Vegas*
  looks everywhere.
- GM macro hook: `game.modules.get('vtm-chronicle-phone-map').api.addPin({ label, lat, lng, kind, vis })`.

Privacy is the suite's usual kind: hidden pins are not shown, but a player
with the browser console could still read them. **Not checked:** in Foundry
(tested with `tests/map-rules-test.mjs` and the Playwright stand-in
`tests/browser/maps-smoke.mjs`).

## 0.4.0 (2026-11-26): Nightfeed posts on the map

With Nightfeed 0.10, posts that name a place show as small moon pins with
the poster's face (Layers: *Nightfeed posts*). Tap one for the post, *Open
post* (straight to it in Nightfeed) or *Their trail*: that account's posts
joined in order and numbered, oldest first, with a banner on top to close
it. Nightfeed's profile map button opens a trail directly. Players only see
posts they could see in Nightfeed. **Not checked:** in Foundry.

## 0.3.1 (2026-11-18): SOS on the map

A player who sends an SOS from their phone shows on everyone's map as a
pulsing red pin at the location the SOS carried, even if they don't share
their location day to day. It goes away when they cancel it, or after an
hour. **Not checked:** in Foundry.

## Changelog

- 1.6.1 (2026-12-15): `api.removePin(id)` (GM), so the Co-Storyteller can undo and delete pins. Not yet tried in Foundry.

## Kept out of the Chronicle (1.6.2, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
