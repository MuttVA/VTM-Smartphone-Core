# VtM Chronicle Suite — Phone: Holdings

Own the city one building at a time. A glossy after-dark property app on the phone: players buy
or claim places around Las Vegas, then run them. Fronts fill a safe with cash every night, clubs
and blood sources bring back regulars to feed on, havens are where you sleep.

Requires `vtm-chronicle-phone`. Works best with the Bank (`vtm-chronicle-phone-bank`), Maps
(`vtm-chronicle-phone-map` 0.5), Night Desk and Coteries, all optional.

## What players see

- **My places** (first tab): a **My Empire** card (places, value on paper, takings a night, a
  sparkline of the last nights), then each place with its picture, a SOLD / EVICTED stamp when one
  is gone, and a panel for its type: a club's **guest list** (regulars tinted by Resonance), a blood
  source's **cooler** (bags), a haven's **security** line. **Collect** puts the safe into the
  character's **Cash** wallet in the Bank (with a ka-ching and coins; Sounds is a client setting).
- **For sale**: listings by *Silver State Realty*, filtered by Havens, Fronts, Clubs, Blood, **To
  rent**, and by city, as a **List** or on a night **Map** of Vegas with price-tag pins.
- **The deal screen** for each listing: pick how to hold it and what to do with it.
  - **Renting** (pay 2 rent periods up front, then a weekly or monthly rent bill), **Paying it
    off** (20% down, a 30-year mortgage at 7% as a monthly bill), **Owned outright** (pay in full),
    or **Stake a claim** for squats.
  - **Live in** (Haven dots, the place goes on the sheet as a Haven), **Run it** (takings, regulars,
    upkeep bill), **Rent it out** (rent comes in as takings, no regulars).
  - A terms box shows every number before you sign, and a funds line shows what you can pay from.
- **The Finance roll**: a mortgage too big for your Resources (the Bank's money table, "no roll
  below") rolls **Finance + Resources** against a difficulty from the loan size (plus any money
  strain) before the offer goes in. The dice post to chat. A failed roll means no bank will lend
  tonight. Paying in full never rolls if you have the money.
- **What it comes with**: each listing can carry merits and flaws (Postern, Haunted, Hidden Armory,
  Compromised...). When the Storyteller says yes they're **added to the character sheet**, copied
  from the world or a compendium (the Chronicle Library first), named after the place, and they
  come off again when the place is sold or lost. Upgrades that are merits (Security System,
  Postern, Watchmen) go on the sheet too.
- Each place's page: the camera button sets its picture (drop one, upload one, or a link); tenure and bills, **Bank it** (launder cash from the wallet through a front;
  more than 3 nights' worth tonight raises Heat), switch uses, **Fix it up** after a raid,
  **Pay it off** early, upgrades, **Sell** (about 60% back, less what's still owed) or end the lease.
- The first time a place is yours you get the **keys** moment, and the phone's home and lock
  screen can show a **My empire** widget and "Takings ready".

## The haven

Any place someone lives in (a haven, or a place with **Live in** ticked) has a Haven panel: who
sleeps there, what it's like, its merits and flaws, and private notes only the owners and the
Storyteller see. A coterie's haven is also the coterie's Haven in the Coteries window: the
description and merits/flaws there are these.

## The rules

| Type | Gives | Examples in the catalog |
|---|---|---|
| Haven | Haven dots (put on the sheet as a Haven background) | Desert Rose motel room (for rent), the storm drains under Flamingo, a Scotch 80s ranch |
| Front | Cash a night into the safe, a place to launder | Lucky Spin Laundromat, Fremont Gold & Pawn, Silver Bells Wedding Chapel, Sunset Cab & Limo |
| Club | Cash plus regulars (Herd) | The Velvet Rope, Desert Bloom Gentlemen's Club |
| Blood source | Bags of blood a night (Herd), a little cash | Mojave Plasma Center |

- **A night**: every place that is run earns into the safe (rented-out places earn their rent), and
  its regulars come back. The safe holds 5 nights (10 with a Bigger safe). Night Desk's **Dusk**
  runs the night by itself; the Storyteller's **Run night** does it by hand.
- **Bills** go through Lifestyle: rent, mortgage, property tax (owned places) and upkeep (places
  you run) are drawn automatically and locked in the Lifestyle app. **Two missed rent or mortgage
  payments** and the place is taken (evicted / foreclosed); missed upkeep closes it for 3 nights.
- **Raids**: with the Heat app, each night a place can be raided, more likely at higher Heat (none
  at 0, up to 20% at 5; Security and a Ghoul on the door cut it). The **Raid odds** setting scales
  it, 0 turns it off. A raid empties the safe and closes the place; a haven gets tossed (damaged
  until fixed).
- **Hits** (Storyteller): a raid, robbery or shakedown by hand, any time.
- **Upgrades**: Blackout shutters, A back way out (Postern), Security system, Ghoul on the door
  (Watchmen), Bigger safe, Better staff (+40%), VIP room (+1 regular), Walk-in cooler (+1 bag).

## The Storyteller's side (the GM's own phone)

- **Inbox**: offers, claims, upgrades, sales. Each shows the buyer's money, the deal, the Finance
  roll and what comes with it, with tick boxes for **Add to the sheet** and **Add the bills**.
- **Places**: every place by owner: **Edit** (a sheet in the phone: picture, name, tap the map for
  the pin, tenure, uses, safe, loan, damaged, Haven and Herd dots, upgrades, a note), **Hit**, **Job**, **Take**, **Import havens** already on character sheets, and a
  **Hustle job** to protect a place or collect from it.
- **Listings**: a city filter; **Ask the AI** ("five dive bars off Boulder Highway, cheap") makes
  drafts through the Forge, each with type, price, rent, Haven, regulars, cash, a spot on the map
  and merits/flaws, to **List it**, **Edit** or drop; **Duplicate**; the listing form has rent and
  rent period, upkeep, a merits/flaws editor, a picture (file picker or Scout), and **click the map
  to place the pin**.
- **Empire**: the city's totals, a chart of the nights, and every owner's breakdown.

## Links

- **Bank**: charges, the Cash wallet, deposits, the money table for the Finance roll.
- **Lifestyle 0.1.1**: the rent, mortgage, tax and upkeep bills; overdue bills evict or close.
- **Heat**: raid odds, and laundering too much raises Heat.
- **Hustle**: Storyteller-made jobs to protect or collect from a place; failing a protect job is a hit.
- **Maps**: a pin for each place; Maps 1.5.1 puts a gold house badge on a character who is home.
- **Phone 0.35**: the My empire widget.
- **Chronicle Wire**: `holdings.offer`, `.bought`, `.claimed`, `.rented`, `.granted`, `.collected`, `.laundered`,
  `.fed`, `.upgraded`, `.hit`, `.raided`, `.denied`, `.sold`, `.lost`, `.night` and more.
- **API** (`game.modules.get('vtm-chronicle-phone-holdings').api`): `havensOf(actorId)`,
  `propsOf(actor)`, `state()`, and for the GM `hit({ propId, why })`,
  `grant(listingId, ownerId, { tenure, bills })`, `runNight()`, `importHavens()`.

## Settings

Realtor name; Run the night at Dusk (on); Raids from Heat (on); Raid odds (1, 0 to 3); Say yes
to offers by itself (off); Sounds (client, on); Feeding on regulars slakes Hunger (on).

## Under the hood

One world setting (`state`) holds the listings, the places, the inbox and the night history.
Players' changes go over the module socket to the lead GM, so the module needs `"socket": true`:
**enable it and relaunch the world once**.

## Changelog

- 0.4.8 (2026-12-18): for the Forge's Phone & city setup: `grant(listingId, ownerId, { …, quiet })` hands a place over without the "Keys" notice, and new `remove(propId, { why, quiet })` takes one back (the Forge's Undo). Not yet tried in Foundry.
- 0.4.6 (2026-12-15): API `saveListing(listing)` (returns `{ status, id }`) and `deleteListing(listingId)`, so the Co-Storyteller can make Airbnb listings (hidden until you show them) and undo them. Not yet tried in Foundry.
- 0.4.5 (2026-12-09): the "Brought in from the character sheet. Edit it to set where it is." note on an imported haven goes away by itself once the place has a map spot, an address or an area (old saves clean up on load). Not yet tried in Foundry.
- 0.4.4 (2026-12-09): **Where it is** takes a typed address as well as a tap on the map (Storyteller's
  place editor and listing form). Find looks it up through Nocturne Maps' search (Geoapify with its
  key, the free search without), you pick from up to 4 matches, the pin jumps there and the address
  is saved and shown on the listing and the place. Not yet tried in Foundry.
- 0.4.3 (2026-12-09): with Forge 0.50.0, AI listings and host reviews name the **Airbnb** preset area, so the preset picked for Airbnb on the Forge's Connection tab writes them. Not yet tried in Foundry.
- 0.4.2 (2026-12-08): sideways phone (Phone 0.32 wide mode). The tab bar becomes a rail on the left,
  Explore and Saved show three cards a row, My places puts the empire chart beside your places, a
  listing or place shows its photos beside the details, and the Storyteller's place cards sit two by
  two. Upright is unchanged. Test: `tests/browser/jobs-holdings-wide-smoke.mjs`. Not yet tried in Foundry.
- 0.4.1 (2026-12-08): the maps are the **real map** when Nocturne Maps is on: Explore's map view,
  the "Where it is" map on a listing and the Storyteller's tap-to-pin map use Maps' MapLibre and its
  night look over real Las Vegas streets, with white price pills at the true spots (tap one for its
  card, tap the map to close it; the map keeps its place). The drawn sketch stays as the fallback
  without Maps. Not yet tried in Foundry.
- 0.4.0 (2026-12-08): closer to the real Airbnb. **Coral and white** instead of gold. **Bottom
  tabs** Explore, Saved, My places, Inbox. **Inbox**: requests still waiting (with Take back) and
  every message the app sends a character or their coterie (keys, takings, raids, liens), with
  unread dots and a count on the app icon (world setting `inbox`, 150 kept). **Saved** lists the
  hearted places. **Photo galleries**: swipe through a place's pictures with a "1 / 4" counter
  and the photographer's credit. **Fill photos** (Storyteller, Listings): tops every listing up
  to 4 pictures from Unsplash through Scene Scout's helper, searched by what the place is.
  **Host and reviews** (Storyteller, Listings: Write reviews, or the star on one listing): the
  Forge's AI writes a host card and a few in-world reviews from Kindred, ghouls and mortals;
  listings show a star rating. **Haven tiles**: tap a dark lock tile (cameras, a back way out,
  someone awake) to ask for that upgrade. The Storyteller screens use the same tabs and photo
  cards. Not yet tried in Foundry.
- 0.3.2 (2026-12-08): the app is called **Airbnb** on the phone (tile, headers, widget,
  notifications, chat cards), with the logo in the header. The module is still Holdings in
  Foundry's module list. Not yet tried in Foundry.
- 0.3.1 (2026-12-08): the app icon is the Airbnb logo on coral pink (#FF385C), on the home
  screen, the widget and notifications (Poorly's pick). Not yet tried in Foundry.
- 0.3.0 (2026-12-08): a redesign, styled after three well-known apps. **For sale** reads like a
  holiday-rental app: a search pill (city, count, list/map toggle), a category row with icons (All,
  Havens, Fronts, Clubs, Blood, To rent, **Saved**), big photo cards with a **heart** to save a
  place (saved per player, on that computer), and on the map, tapping a price shows a card for
  that place. **The listing** is a photo with a sheet over it: what it gives, the blurb, what it
  comes with, upgrades, where it is, then "How you'd hold it" as radio cards, and a sticky bar at
  the bottom with the price and the button (it starts on the first way you can afford). **My
  places** reads like a stock app: Empire value, a green line of takings over the last nights,
  "In the safes" with **Collect all**, three stats, then each place as a row with a small line and
  a pill (cash waiting, takings, or Haven dots). Each place page shows the safe the same way. **The
  haven** is drawn like a smart-home app: who sleeps there, tiles for the Haven dots and the four
  locks (lit when on), tiles for merits and flaws, then cards for what it's like and private notes,
  over a blurred copy of the place's picture. The night history now keeps what each place earned
  (`byProp`). Not yet tried in Foundry.
- 0.2.2 (2026-12-08): Holdings is the **Haven Manager**. Every place someone lives in has a Haven
  panel on its page: who sleeps there (the owner, coterie members and coterie-mates), what it's
  like, its own merits and flaws (with what it came with shown as on the sheet), and private notes
  for the owners and the Storyteller. Owners edit it on the phone; the Storyteller in the place
  editor and can put anyone there. A coterie's haven is the coterie's Haven in the Coteries app
  (Coteries 0.4.6 reads and writes it here). Heat's "lie low" list includes havens you sleep at as a
  guest. API `havenFor(coterieId)`, `setHaven(propId, patch)`, `sleeperChoices(propId)`; hook
  `vtmHoldingsChanged`. Not yet tried in Foundry.
- 0.2.1 (2026-12-08): the Storyteller's places look and work properly. Place cards show the whole
  name, the picture, what it gives and four even buttons (Edit, Hit, Job, Take). **Edit** opens a
  sheet inside the phone in sections (picture, name and place, where it is, how it's held,
  tonight, what it gives, upgrades, a note) with steppers, dot pickers and a tap-the-map pin
  instead of latitude/longitude; saving moves the map pin. **Pictures** everywhere: drop one on
  the preview, pick one from your computer (saved into `worlds/<world>/assets/holdings`),
  Foundry files, Scene Scout or a link; owners can set their own place's picture from its page
  (the camera button). Listing form uses the same picture and map blocks. Names never cut off.
  Not yet tried in Foundry.
- 0.2.0 (2026-12-07): the big pass. Rent / Paying it off / Owned outright with Live in / Run it /
  Rent it out; a Finance + Resources roll for big mortgages; listings carry merits and flaws that go
  on the sheet; the Storyteller can ask the AI for new listings; For sale map and To rent filter;
  My Empire card, type panels, SOLD stamps, keys moment, phone widget; Lifestyle bills (rent,
  mortgage, tax, upkeep) with eviction after 2 missed payments; Heat-scaled raids; Bank it
  (laundering, Heat); Import havens; Hustle jobs; listing editor with map click, pictures,
  Duplicate and city filter; Empire tab. Not yet tried in Foundry.
- 0.1.2 (2026-12-07): the app opens on My places (first tab), For sale second. Not yet tried in Foundry.
- 0.1.1 (2026-12-01): review pass against the real world data. Only coterie-type groups can own places (not The Camarilla, Touchstones or other organizations); the Storyteller's inbox shows the buyer's balance and Resources and warns when the charge would put them in the red or when Haven/Herd is already on the sheet (then the sheet box starts unticked); Give has its own sheet tick box (off by default); the owner list shows player characters and coteries only; offers show the player's balance; ghouls can't Feed; a player with no assigned character gets their only one; Run night asks before paying a second night; a hit on a haven no longer talks about a safe; one GM alert instead of two; app badge counts only takings waiting. Not yet tried in Foundry.
- 0.1.0 (2026-12-01): first version. Not yet tried in Foundry.

## Kept out of the Chronicle (0.4.7, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
