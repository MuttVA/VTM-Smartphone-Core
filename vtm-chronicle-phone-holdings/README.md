# VtM Chronicle Suite — Phone: Holdings

Own the city one building at a time. A glossy after-dark property app on the phone: players buy
or claim places around Las Vegas, then run them. Fronts fill a safe with cash every night, clubs
and blood sources bring back regulars to feed on, havens are where you sleep.

Requires `vtm-chronicle-phone`. Works best with the Bank (`vtm-chronicle-phone-bank`), Maps
(`vtm-chronicle-phone-map` 0.5), Night Desk and Coteries, all optional.

## What players see

- **For sale**: listings by *Silver State Realty* (the name is a world setting), filtered by
  Havens, Fronts, Clubs, Blood. Each card shows what the place gives: Haven dots, regulars a night,
  cash a night, and a price tag (or **Free to claim** for squats nobody sells).
- **Make an offer** / **Stake a claim**, in the character's name or a coterie's, with a note.
  The Storyteller answers; until then it says "Offer sent".
- **My places**: what's in the safes, what comes in a night, regulars waiting. Each place has a
  **Collect** button (the safe goes into their Bank account, or their Ledger) and a **Feed**
  button (one regular, one Hunger slaked, never below 1).
- Each place's page: **upgrades** (asked for, then charged), **Sell** (about 60% back),
  **Show on map**.

## The rules

| Type | Gives | Examples in the catalog |
|---|---|---|
| Haven | Haven dots (put on the sheet as a Haven background) | Desert Rose motel room, the storm drains under Flamingo, a Scotch 80s ranch |
| Front | Cash a night into the safe | Lucky Spin Laundromat, Fremont Gold & Pawn, Silver Bells Wedding Chapel, Sunset Cab & Limo |
| Club | Cash plus regulars (Herd) | The Velvet Rope, Desert Bloom Gentlemen's Club |
| Blood source | Bags of blood a night (Herd), a little cash | Mojave Plasma Center |

- **A night**: every place earns its cash into the safe and its regulars come back. The safe holds
  5 nights (10 with a Bigger safe); after that the night's takings are lost. Night Desk's **Dusk**
  runs the night by itself (once per night number); the Storyteller's **Run night** button does it
  by hand.
- **Hits** (Storyteller): a raid, robbery or shakedown empties the safe and closes a business for
  2 nights. A Security system halves the loss, a Ghoul on the door keeps the safe.
- **Upgrades**: Blackout shutters, A back way out (Postern), Security system, Ghoul on the door
  (Watchmen), Bigger safe, Better staff (+40%), VIP room (+1 regular), Walk-in cooler (+1 bag).
- **The sheet**: when the Storyteller says yes to a place, Haven and Herd backgrounds named after
  it ("Haven (Paradise Road, 31st floor)") are added to the owner (a tick box on each offer). They
  go away when the place is sold or taken.
- **Money**: offers and upgrades are charged through the Bank at the price (the Storyteller can
  change it, or make it 0). A big buy can still call for a Resources roll at the table; the app
  doesn't force one.

## The Storyteller's side (the GM's own phone)

- **Inbox**: offers, claims, upgrades, sales. Charge (or pay) amount, the sheet tick box, Yes / No
  with a reason.
- **Places**: every owned place by owner: **Hit it**, **Edit** (safe, regulars, closed nights,
  numbers, upgrades, a note the owner sees), **Take away**.
- **Listings**: add, edit, hide, delete, or **Give** a place to anyone outright. Latitude and
  longitude place the map pin.

## Links

- **Bank**: charges for buys and upgrades, deposits for takings and sales.
- **Maps 0.5**: a pin for each place. Havens and blood sources are private pins in the owner's
  own map (coterie pins for coterie places); fronts and clubs are public business/nightlife pins.
- **Chronicle Wire**: `holdings.offer`, `.bought`, `.claimed`, `.granted`, `.collected`, `.fed`,
  `.upgraded`, `.hit`, `.sold`, `.lost`, `.night`. They show on Night Desk's City tab and in the
  Dawn recap.
- **API** (`game.modules.get('vtm-chronicle-phone-holdings').api`): `havensOf(actorId)` (for Heat:
  where a character can lie low), `propsOf(actor)`, `state()`, and for the GM `hit({ propId, why })`,
  `grant(listingId, ownerId)`, `runNight()`.

## Settings

Realtor name; Run the night at Dusk (on); Feeding on regulars slakes Hunger (on).

## Under the hood

One world setting (`state`) holds the listings, the places and the inbox. Players' changes go over
the module socket to the lead GM (like the Bank), so the module needs `"socket": true`: **enable it
and relaunch the world once**.

## Changelog

- 0.1.2 (2026-12-07): the app opens on My places (first tab), For sale second. Not yet tried in Foundry.
- 0.1.1 (2026-12-01): review pass against the real world data. Only coterie-type groups can own places (not The Camarilla, Touchstones or other organizations); the Storyteller's inbox shows the buyer's balance and Resources and warns when the charge would put them in the red or when Haven/Herd is already on the sheet (then the sheet box starts unticked); Give has its own sheet tick box (off by default); the owner list shows player characters and coteries only; offers show the player's balance; ghouls can't Feed; a player with no assigned character gets their only one; Run night asks before paying a second night; a hit on a haven no longer talks about a safe; one GM alert instead of two; app badge counts only takings waiting. Not yet tried in Foundry.
- 0.1.0 (2026-12-01): first version. Not yet tried in Foundry.
