# VtM Chronicle Suite — Phone: Dead Drop (mission jobs)

Storyteller characters text the players with work, crime-game style. A pickup at the cargo lots, a debt
to collect on Boulder Highway, a honey trap in an Industrial Road club, wet work on Fremont. Players take
or pass in the **Dead Drop** app (called Hustle before 0.2); the spot drops privately on their map; when the Storyteller settles it,
the money lands in their bank and the boon in their Contacts. Blow a job and the city notices.

Not yet tried in Foundry.

## New in 0.2 (Dead Drop)

- **The name and icon.** The app is called **Dead Drop**. On the home screen it hides behind a
  plain inbox-and-arrow icon (`icons/dead-drop.png`, 0.2.4); inside the app its own mark is a black envelope sealed
  with blood-red wax pressed with fangs (`icons/dead-drop.svg`). A world still set to the old default
  name "Hustle" shows the new one; a name you picked yourself stays.
- **Quick job (Storyteller).** **+** opens three short steps sized for a ~270 px phone: *Who and what*
  (the SPC and the kind of job), *Where* (tap the map, search, a place a player holds, or a Vegas
  spot) and *Pay and send* (pay, boon, crew, risk, who gets it). The Forge writes the title, text,
  details and steps on Send when the job still has the stock wording. **More** opens the full form.
- **Their usual.** Save a job as an SPC's usual; next time it's one tap in a quick job from them.
- **A shorter From list.** The SPCs you use most come first, numbered copies ("Painted-Face Soldier
  1" to "10") fold into one entry, and a search box finds the rest.
- **Settle properly.** **Clean** (full pay), **Messy** (half pay, the boon a level down, +1 Heat each),
  **Bonus** (150%), **Blown** (Heat, and the SPC goes cold) or **Call off**, and tick who actually
  showed up: only they are paid, gain trust or take Heat. The pay and Heat can be changed before
  you confirm.
- **On the Night Desk.** The Tonight tab lists the jobs out and running with **Settle** right there
  (Night Desk 0.6.2+).
- **Crew chat.** Taking a job puts the crew and the SPC into one Messages group, and the SPC briefs
  them there; the last word on settling lands there too (Messages 0.14.2+, setting *Crew chat*).
- **Open board.** A job can go on the board instead of (or as well as) to named characters. Anyone
  can take it; a board job can be kept for those an SPC calls Known, Trusted or Inner circle.
- **Finish card.** When a job settles, each crew member's player gets a full-screen JOB DONE /
  MESSY / BLOWN card with the money counting up, plus a Soundboard sting (Jackpot, Riser, Sirens)
  played only to them. Settings *Finish card* and *Finish sting*.
- **Trust per SPC.** Each SPC keeps score with each character (clean +1, bonus +2, messy 0, blown
  -2): Stranger, Known (1), Trusted (3, +10% pay), Inner circle (6, +25% pay). A blown job makes the
  SPC go cold on whoever blew it for 3 nights (Night Desk nights, else 3 days): their board jobs
  vanish for them. The Storyteller sees it on the send-to chips and can forgive early.
- **Places players hold.** Pick a Holdings place as a job's spot: *Protect it* (a blown job means the
  place gets hit, through Holdings' `api.hit`) or *Deliver there*. A new **Protection** job type.
- **Follow-ups.** From a job, **Follow-up** writes the next job from the same SPC. It waits, then goes
  out by itself when the first settles (if done, if blown, or either way), to whoever showed up.
- **Suggestions.** The wand in Dispatch asks the Co-Storyteller (0.7.1+) for jobs grown from tonight;
  its job cards land here as *suggested* drafts to approve and send. Without it, the Forge suggests
  three from the Chronicle Wire.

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

- 0.4.0 (2026-12-16): **official-app look** (Poorly picked a Signal + DoorDash mix): neutral dark greys with one slate-blue accent, plain sans-serif type, no neon or blood drops (risk is words now). Players get Chats (one row per job like a messenger: giver, job, pay, status tag, last line, unread count; filter All / Offers / Running / Done), Board and Rep tabs. An offer opens a job sheet over a real map of the spot (Nocturne Maps; distance and drive time from your phone's location) with the pay in big type, crew and deadline, and Slide to take the job. A running job opens its chat, which pins the job at the top and shows a map preview under the pitch. Rep reads like a driver rating: stars by rep tier, jobs, earnings, boons, blown, a 7-night earnings chart, who trusts you. The Storyteller's screens take the same colours. Also fixes a crash in the Storyteller's job list once a player had written in a chat (0.3.x). Not yet tried in Foundry.
- 0.3.2 (2026-12-16): while a job's chat is open, the pitch lives in the chat, not on the job page (the page shows a peek at the latest line that opens it). A "📍 address" in a message is a tappable link, and the giver's pitch carries a location card: both open Maps on the spot. A job with an address but no map spot (a "📍 1001 F Street" pitch, or a typed place) is looked up through Nocturne Maps when it goes out, so the crew's private pin lands on it; running jobs sent earlier are caught up on the Storyteller's next start (pitch into the chat, spot looked up, pins placed).
- 0.3.1 (2026-12-16): the deleted-chat screen just says "This chat deleted itself." (no explainer line).
- 0.3.0 (2026-12-16): **encrypted chat inside Dead Drop** replaces Messages texts and group chats. Each job has one chat: the SPC's pitch, everyone it was offered to (who passes leaves), and the crew once they're in. Players open it from the buzz or the job page (lock button, unread count, unread marks on cards and the app badge); the Storyteller talks as the giver with "Chat as ..." on the job page and hears every player line. The moment a job is paid, blown, called off, goes cold at dawn or is deleted, its chat deletes itself for everyone ("This chat deleted itself."). Leftover chats are swept on start. The old SPCs-text-offers and crew-chat settings are retired. Not yet tried in Foundry.
- 0.2.6 (2026-12-16): the SPC's offer text lands in the players' Messages as before (one to one for a single character), and an offer to two or more characters now goes out as **one group chat** from the SPC with everyone it's offered to. That group becomes the job's crew chat: takers are announced there, and the first taker gets the crew-only details as a private text so people still deciding don't see them. Someone added to the offer later joins the same group. Not yet tried in Foundry.
- 0.2.5 (2026-12-15): for the Co-Storyteller 1.2.0, a suggested job can carry its own steps, risk, deadline and crew size, and the API gains `offer(jobId)` (send a saved job) and `remove(jobId)` (delete a draft or waiting job, for Undo). Not yet tried in Foundry.
- 0.2.4 (2026-12-09): the home-screen icon is Poorly's own picture, a plain slate-blue inbox with a down arrow (`icons/dead-drop.png`), in place of the Dropbox stand-in. Its path is absolute so it shows (a relative path inside the phone's icon color resolves against the phone's stylesheet). Tinted/Dark/Clear icon styles show an inbox glyph. Not yet tried in Foundry.
- 0.2.3 (2026-12-09): the home-screen icon is now the real Dropbox logo (Font Awesome brands) on Dropbox blue, so the app looks like an everyday app, built the same way as the Twitter, Tinder and Airbnb tiles. The old drawn tile came up blank (its picture path broke inside the phone's stylesheet). The fang-seal mark stays inside the app. Not yet tried in Foundry.
- 0.2.2 (2026-12-09): with Forge 0.50.0, AI jobs and job suggestions name the **Dead Drop** preset area (parts: Jobs, Job suggestions), so the preset picked for Dead Drop on the Forge's Connection tab writes them. Not yet tried in Foundry.
- 0.2.1 (2026-12-08): sideways phone (Phone 0.32 wide mode). The tab bar becomes a rail on the left,
  job cards sit side by side, and an open job shows the pitch and facts on the left and the crew,
  steps and buttons on the right (player and Storyteller). Upright is unchanged. Test:
  `tests/browser/jobs-holdings-wide-smoke.mjs` (also `AS=gm`). Not yet tried in Foundry.
- 0.2.0 (2026-12-08): renamed **Dead Drop** with a designed fang-seal icon; quick three-step job,
  SPC usuals, folded From list, Clean/Messy/Bonus/Blown settling with who showed up, Night Desk
  panel, crew chat, open board, finish card and sting, trust per SPC and cold-shoulder, Holdings
  places and the Protection type, follow-up chains, suggested jobs from the Co-Storyteller or Forge.
  API: `resolve(jobId, outcome, note, { grade, present, cash, heat })`, `suggest(spec)`,
  `mountDesk(el)`, `showFinish(card)`, `open(jobId, { quick })`. Wire `job.done` carries `grade`.
  Not yet tried in Foundry; Node tests and a stand-in browser at 270 px.

- 0.1.1 (2026-12-02): review pass. A player who owns two characters sees both characters' offers
  (each card says whose). An offer buzzes once: the SPC's text, or a Hustle notification when no
  text can be sent; re-saving never re-texts anyone, and "Nudge" reminds only who hasn't answered
  (not who passed). Editing a running job's place moves its map pins. A second GM's actions go
  through the lead GM, so wire events and Heat always land. Job cards show how long ago an offer
  came and step progress; locked details say so; rep has a progress bar and a per-character switch.
  The Forge reads the giver's clan, concept and ambition. Not yet tried in Foundry.

- 0.1.0 (2026-12-01): first version. Offers, crews, shared steps, private map pins, bank + boon payout,
  Heat on a blown job via the wire, rep, Forge writing, dawn expiry. Not yet tried in Foundry.

## Kept out of the Chronicle (0.3.3, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
