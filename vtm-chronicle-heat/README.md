# VtM Chronicle Suite — Heat

A wanted meter for the night. Each player character carries **0 to 5 fangs of Heat**: how hard the
night is looking for them right now. It is not the city's Masquerade Heat (Nightfeed) or a coterie's
domain Heat; it is personal, it rises fast and it fades.

| Fangs | Tier | Who is after you |
|---|---|---|
| 0 | Clean | Nobody is looking for you tonight. |
| 1 | Talk | Someone saw something. Mortals are talking. |
| 2 | Noticed | Metro is asking questions where you were seen. |
| 3 | Hounded | The Sheriff's people want a word with you. |
| 4 | Hunted | Hunters have your scent. Stay off the Strip. |
| 5 | Burned | Everyone is looking: Kindred, cops and hunters. |

What the tiers mean in play is up to the Storyteller. The module only keeps the count and shows it.

## What raises it

All automatic sources can be turned off in the module settings.

Only player characters (vampire, ghoul, mortal, hunter, werewolf actors with a player owner) get Heat.

- **Seen losing it in public** (+2): a frenzy or messy feed right after the character checked in
  somewhere on the phone (Core's Suite links, `links.seen`).
- **Flashing money** (+1): a spending spree at the bank (`links.spree`).
- **Nightfeed** (+1): an exposure post or a breach about the character (`feed.exposure`, `feed.breach`).
- **A job gone loud**: a failed or blown job raises each crew member by the job's amount (`job.failed`
  with `data.actorIds` and `data.heat`).
- **The Storyteller**: raise, lower or clear anyone from the Heat app on the GM's phone, with a reason
  the player sees.

## What lowers it

- **Laying low**: the player taps *Lay low* in the Heat app. One fang fades every 20 real minutes
  (setting) while they stay out of sight. Any new Heat ends it: they were spotted.
- **Dawn**: when Night Desk ends the night, everyone cools by 1 (setting).
- **The Storyteller**, by hand. Anything else (a favour, a cover story) is for the story to settle.

## What players see

- Glowing fangs at the top of the screen whenever they have Heat. They strobe like a siren when Heat
  rises, with a slab title naming who is after them, and breathe dim while laying low. Drag to move,
  click to open the app. Client setting *Show my Heat on screen*.
- A **Heat** app on the phone: the meter, who is after them, laying low, and the recent log. The icon's
  badge shows their fangs and a rise sends a phone notification. (Heat stays out of the island, so it
  never hides a call timer.)
- The fangs are pictures (`images/fang-lit.png`, blood-tipped; `images/fang-unlit.png`, dim bone),
  rendered by `tools/heat-fangs/render-fangs.py`.

The Storyteller gets a small on-screen board of everyone with Heat (client setting) and the full list
on their own phone.

## City link

When a character reaches 4 fangs, the city's Masquerade Heat in Nightfeed rises by 1, at most once a
night per character (setting *Hunted heats the city*).

## For other modules

```js
const heat = game.modules.get('vtm-chronicle-heat')?.api
heat.get(actorId)                 // { level, tier, layLow, nextDropAt, log }
heat.raise(actorId, 1, 'Seen at the Fremont', { source: 'my-module' })
heat.lower(actorId, 1, 'Paid off a witness')   // Storyteller only
heat.set(actorId, 0, 'Fresh start')            // Storyteller only
heat.layLow(actorId, true)
```

Only the lead GM writes; calls from a player's client are relayed and checked. Wire events:
`heat.up`, `heat.down`, `heat.layLow` (Night Desk shows them). Hook `vtm-chronicle-heat.changed`.

## Changelog

- **0.1.1** (2026-12-02): review pass. Fangs are now real PNG pictures. Events another GM sets off
  (ending the night, blowing a job) now reach the lead GM. Players' log lines use Heat's own words
  instead of the Storyteller's wire titles. Only player characters (vampire, ghoul, mortal, hunter,
  werewolf) get Heat. Clicking a name on the GM board opens that character. Heat no longer sits in
  the phone's island. Lay-low countdown in the app ticks. Not yet tried in Foundry.
- **0.1.0** (2026-12-01): first version. Fangs HUD, phone app, Storyteller board, laying low, dawn
  cooling, wire sources, City link. Not yet tried in Foundry.

## Kept out of the Chronicle (0.1.2, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
