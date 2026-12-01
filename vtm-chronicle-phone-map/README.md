# VtM Chronicle Suite — Phone: Maps

A live, shared map for the Chronicle phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)) — like Google My
Maps, but free: anyone can drop pins and draw labeled routes/territories,
and everyone else sees them appear instantly. Runs on real streets (Leaflet
+ OpenStreetMap) rather than a fictional overlay — no API key, no billing,
unlike Google's own map tiles.

## How it works

- **Add Pin** drops a marker where you tap next, then asks what it is (a
  Kindred kind such as Elysium or Heat hotspot, or a plain place kind), a
  name, optional notes, who can see it, and a color.
- **Draw Route** / **Draw Area** work the same way — tap the map to add
  points one at a time, then **Finish** to name it (a route needs 2+
  points, an area effectively closes itself as a polygon).
- **Search** looks up a place or address (OpenStreetMap's free Nominatim
  geocoder) and recenters your own view on it — it doesn't add anything to
  the map, it's just navigation.
- **Tap any existing pin/route/area** to see its label, description, and
  who added it. **Edit** and **Delete** only show up for whoever created it,
  or the GM.
- Everything syncs live to every connected player the moment it's saved —
  same shared-journal approach the rest of the suite already uses for
  Messages/Calls/Calendar. Your own pan and zoom are never disturbed by
  someone else's edit landing; only the pins/routes/areas themselves update.
- If Contacts is installed, each item's "added by" line shows through your
  own Contacts nickname for that person instead of their raw character
  name.

## Decluttering and expanding

The two small buttons in the top-left corner:

- **Layers** (the sliders icon) opens a short list of checkboxes — Pins,
  Routes, Areas, and **Only show mine**. Uncheck whatever's making the map
  feel too busy; it's purely a personal display filter (nothing gets
  hidden from anyone else, and nothing gets deleted), and it's remembered
  for you the next time you open the map.
- **Expand** (the expand-arrows icon) breaks the map out of the phone's own
  narrow frame into a much bigger, wider view that floats over everything
  else — tap it again (now showing a compress icon) to shrink back down.

## GM: default starting view

The small pin button in the top-right corner (GM only) saves your current
pan/zoom as the view everyone's map opens to by default — set it once
you've centered on wherever your chronicle is actually set.

Requires `vtm-chronicle-phone`, which requires `vtm-chronicle-core`. Install
all three.

## Installing it

Copy this `vtm-chronicle-phone-map` folder into your Foundry data folder's
`Data\modules\`, restart Foundry, and enable it alongside the rest of the
suite under **Game Settings → Manage Modules**.

## Scope notes

- Map tiles are CARTO's free dark basemap (Noir/Night) or OpenStreetMap's
  standard tile server (Street), no API key, no billing, with the
  "© OpenStreetMap, © CARTO" attribution shown in the corner. This is the free alternative to Google Maps' own tiles, which
  require a billed API key.
- Address search uses OpenStreetMap's free Nominatim geocoder. Its usage
  policy technically asks for a custom User-Agent header, which a browser
  won't let a webpage set — in practice this is exactly how a huge number
  of small/hobby Leaflet projects use it, and at this app's tiny,
  occasional-search volume it's very unlikely to be an issue, but it isn't
  strictly to-the-letter policy-compliant and there's no clean fix from the
  browser side alone.
- Bundles [Leaflet](https://leafletjs.com) 1.9.4 (BSD-2-Clause) locally —
  see `lib/leaflet/LICENSE-leaflet.txt`.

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
