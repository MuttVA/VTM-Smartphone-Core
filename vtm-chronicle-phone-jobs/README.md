# VtM Chronicle Suite — Phone: Hustle (mission jobs)

Storyteller characters text the players with work, crime-game style. A pickup at the cargo lots, a debt
to collect on Boulder Highway, a honey trap in an Industrial Road club, wet work on Fremont. Players take
or pass in the **Hustle** app; the spot drops privately on their map; when the Storyteller settles it,
the money lands in their bank and the boon in their Contacts. Blow a job and the city notices.

Not yet tried in Foundry.

## Players

- **Several characters:** a player who owns more than one character sees offers for all of them.
- **Offers:** who's asking (their portrait as a mugshot), the job, the pay, the risk in blood drops,
  where and by when. **Take the job** or **Pass**. A crew job shows "Crew wanted" and a second player
  can **Join the crew** while it runs.
- **On the job:** the details only the crew gets, a checklist of steps the crew can tick (shared),
  **Show on map** (opens Maps on the spot) and **Text** the giver.
- **Rep:** jobs done, money earned, boons, jobs blown, a rep title (Unknown, Runner, Reliable, Fixer,
  Made, Strip legend) and "Who trusts you": every SPC you've worked for and how often.
- The app badge counts open offers.

## Storyteller (the Hustle app on the GM's own phone: Dispatch)

- **Live / Drafts / Closed** lists. **+** writes a new job.
- Ten job types (Pickup, Collection, Tail, Retrieval, Honey trap, Send a message, Wet work, Cleanup,
  Escort, Other) each fill in a title, a pitch, steps, a risk, a pay and the Heat a blown job is worth.
  Change any of it.
- **From:** any Actor with no player owner, or just a name. **Where:** 20 Las Vegas spots, or search the
  map (OpenStreetMap, kept inside the valley).
- Pay in cash (each, or split across the crew) plus a Trivial/Minor/Major boon. Crew size 1 to 6.
- **Write it:** with the Forge connected, the AI writes the title, the text, the crew details, the steps
  and a Storyteller-only secret, in the giver's voice. Add a steer line if you like.
- **Save and send:** the giver texts the pitch to each chosen character (Messages, setting
  "SPCs text their offers") and their phones buzz.
- On a running job: **Done, pay them** (bank deposit to each crew member, the boon written into their
  Contacts as owed to them, map pins removed), **Blown** (a `job.failed` event; the Heat module raises
  each crew member's Heat by the job's Heat), **Call it off**. Add a last word from the giver; the crew
  gets it as a notification. Closed jobs can be **Run again** as a copy.
- Offers nobody answered go cold at dawn (the Night Desk's Dawn), unless you untick that.

## Chronicle Wire events

`job.offered`, `job.accepted`, `job.declined`, `job.done` (data: jobId, actorIds, cash, boon),
`job.failed` (data: jobId, actorIds, heat), `job.cancelled`. All carry the job's place as the location.

## For macros and other modules

```js
const hustle = game.modules.get('vtm-chronicle-phone-jobs').api
await hustle.create({ type: 'pickup', giverActorId, title: 'Cooler at lot 9', pitch: '…',
  place: { label: 'Airport cargo lots', lat: 36.084, lng: -115.1537 }, pay: { cash: 2000 }, offeredTo: [actorId] }, { send: true })
await hustle.resolve(jobId, 'done')   // 'failed' | 'cancelled'
hustle.jobsFor(actorId)                // { offers, active, history }
hustle.open(jobId)
```

## How it works

Jobs live in the world setting `jobs` (GM-written). Players ask the lead GM over the module socket to
accept, pass or tick a step, so a GM must be online for that. Map pins are written into each crew
member's own Maps 0.5 store as private pins (`jobId` on the item), so nobody else sees them. Works
without Maps, Bank, Messages or Contacts; each one only adds its part.

## Changelog

- 0.1.1 (2026-12-02): review pass. A player who owns two characters sees both characters' offers
  (each card says whose). An offer buzzes once: the SPC's text, or a Hustle notification when no
  text can be sent; re-saving never re-texts anyone, and "Nudge" reminds only who hasn't answered
  (not who passed). Editing a running job's place moves its map pins. A second GM's actions go
  through the lead GM, so wire events and Heat always land. Job cards show how long ago an offer
  came and step progress; locked details say so; rep has a progress bar and a per-character switch.
  The Forge reads the giver's clan, concept and ambition. Not yet tried in Foundry.

- 0.1.0 (2026-12-01): first version. Offers, crews, shared steps, private map pins, bank + boon payout,
  Heat on a blown job via the wire, rep, Forge writing, dawn expiry. Not yet tried in Foundry.
