# VtM Chronicle Suite — Phone: Tinder (was Bleedr)

A swipe-style dating app for the VtM Chronicle Phone, for finding vessels. In-world it is just a dating
app in Las Vegas, 2024. Underneath, the Storyteller decides who is on it and what their blood carries.

## Players

- **Discover**: swipe right (like), left (pass) or up (**Last call**, a super like that makes a match
  more likely). Drag the card or use the buttons. Tap the arrow for the full profile.
- **Matches**: chat with matches. The calendar button asks someone out (place and time). Once a date
  is set, **Make your move** rolls a real pool with Hunger dice (four ways to play it) and posts it to chat.
- **Profile**: your own dating profile (cover name, photo, bio), which the Forge uses when writing replies.

What shows through on the player's phone:

| Game | On the phone |
| --- | --- |
| Resonance | The profile's personality tags ("vibes"). Sanguine reads as *Life of the party*, Melancholic as *Old soul*, and so on. More matching tags = stronger Resonance. |
| Intense / Acute | **Top Pick** / **Rare Find** badge |
| Hunger 3+ | Profile photos pulse |
| Hunger 4+ | Red edge, "Feeling thirsty? Nearest first." and the deck sorts by distance |
| Hunger 5 | One pass in three becomes a like ("Your thumb slipped. Or something did.") |

## Storyteller (the GM's own phone)

- **Inbox**: likes and date invites from profiles set to "I do", every message waiting on a reply, and hunt rolls.
- **Roster**: write profiles, roll a **Random** one, or (with the Forge set up) have the **Forge** write a batch,
  with an optional steer and Resonance. Each profile has a public half (photo, bio, prompts, Resonance,
  intensity, who can see it) and a Storyteller-only half in a hidden journal (who answers, how keen they
  are, hunt Difficulty, a secret, notes).
- **Chats**: answer as the profile (the wand drafts a reply with the Forge), match or pass, accept or
  turn down dates, **Ghost**, and **Feed**: pick how much Hunger it slaked and whether they were drained.
  Feeding lowers Hunger (never below 1 unless drained), records `flags.vtm-chronicle-phone-dating.lastFed`
  and whispers the taste and any Discipline bonus to the player. A drained profile vanishes for everyone.

Automatic profiles like back (by their "keen" %), accept dates and send their opener on their own, from the
lead GM's client. Anything that happens while no GM is online is answered when one logs in.

## Settings

App name (default Bleedr), how players see Resonance (vibes / plainly / hidden), the Beast swiping at
Hunger 5, Forge replies (off / draft / automatic), answer instantly.

## Spice (0.2.0)

World setting **Spice**: Sweet, Flirty or Steamy (the default). It sets how the built-in Random profiles,
their openers, their prompts and the automatic date answers read, and tells the Forge how much heat to put in
its writing. Steamy is confident and full of innuendo, never explicit. Profiles also have a **Here for** line
("Just tonight", "No names, no strings") shown as a glowing chip on the card and profile, editable in the
Roster. Profiles you already wrote keep their words. Not yet tried in Foundry.

## Chronicle Wire

`dating.match`, `dating.date`, `dating.fed`, `dating.drained` (danger: a missing person with an app trail).

## Sideways phone (0.3.0)

Turned wide, the tab bar becomes a rail on the left, the card sits beside its
swipe buttons, a profile shows the photo beside the words, and chats and lists
keep a readable width. Upright is unchanged.

## The Tinder look (0.4.0)

World setting **Look**: Tinder (the default) or Classic (the original midnight look). The Tinder look
is the real app's layout: flame logo, five icon tabs (Home, Explore, Top Picks, Messages, Profile), a
card stack with photo bars you tap through, LIKE / NOPE / SUPER LIKE stamps while dragging, and the five
round buttons. **Rewind** takes back the last swipe (unless they already answered); **Boost** lasts 30
real minutes and makes automatic profiles 10% keener. **Explore** groups people by what they're here for
(a tile filters the stack), **Top Picks** lists the Top Pick / Rare Find profiles, **Messages** has
search, New Matches and "Your Turn", a chat has the Safety Toolkit (Unmatch) and It's a Match! lets you
send the first line straight away. Profiles can carry up to five extra pictures (the + next to the photo
in the Roster editor). The game hides behind the small droplet in the top bar: Hunger and how it is
changing the app, and the hunt result on a date. "Make your move" stays on a set date. Not yet tried in
Foundry (browser harness only: `node tests/browser/tinder-look-smoke.mjs`).

## Called Tinder (0.5.0)

Poorly: "literally make it Tinder". The app is now called **Tinder** (world setting App name; a world still
on the old default Nightcap/Bleedr moves over once, any other name is kept). Closer to the real app: the
third tab is **Likes** with "N Likes | N Top Picks" (Likes is the Gold paywall: blurred faces and See Who
Likes You), a gold Likes tile leads the New Matches row, the home bar has the bell and **Discovery
Settings** (Relationship Goals filter the stack), chats have the video and shield icons, the profile
page ends with Share / Block / Report, your profile shows the grey verified tick and the Platinum card,
match pushes read "You have a new match! 🔥". Module id and settings keys are unchanged.

## Plus, Gold and Platinum for real (0.6.0)

Poorly picked real purchases. The profile banner, the Likes paywall, Rewind and Boost open the plans
screen (Plus $24.99, Gold $39.99, Platinum $49.99 a month). Continue charges the character's checking
through Bank `payBill` (declined = "Your card was declined."; no GM online = try again later); with
Lifestyle on it becomes a locked monthly Subscription bill (source `tinder`) that renews with the other
bills, and a missed payment ends the plan. Cancel from the profile banner (Manage). Character flag `sub`.

- Plus: Rewind (free users get the paywall).
- Gold: See Who Likes You (the Likes tab shows real profiles; liking one back is an instant match for
  automatic profiles, and the GM's inbox says they liked first), one free Boost per chronicle month.
- Platinum: Priority Likes (automatic profiles 10% keener, like a running Boost) and Message before
  matching (a Super Like asks for a note, which arrives with it).
- Anyone can buy a single Boost for $7.99. Anyone who likes one of their "Likes" back matches instantly,
  Gold or not, like the real app.

## API additions (0.6.1, 2026-12-15)

For the Co-Storyteller 1.2.0: `removeProfile(id)`, `setActive(id, on)` and `secret(id)` (the hidden half, GM only). Vesper can now make Tinder profiles, hidden until you put them live, and undo them. Not yet tried in Foundry.

## API

`game.modules.get('vtm-chronicle-phone-dating').api`: `roster()`, `profile(id)`, `matches(actor)`, `inbox()`,
`addProfile(profile, secret)`, `feed(actor, id, {slake, drained})`, `decide(actor, id, yes)`, `reply(actor, id, text)`.

Tests: `node tests/dating-test.mjs`. Untested in a real Foundry so far (checked in a mocked harness).

## Presets per area (0.3.1, 2026-12-09)

With Forge 0.50.0, Bleedr's AI requests name their area (Bleedr: profiles, chat replies), so the preset picked for Bleedr on the Forge's Connection tab writes them. Not yet tried in Foundry.

## Kept out of the Chronicle (0.6.2, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.

## Profiles played by a character (0.6.3, 2026-12-18)

The Forge's Phone & city setup (Forge 0.62.0) can put a profile on the deck that one of your characters plays. The profile keeps `actorId`; your roster shows the character's name beside it, and AI replies are written in that character's voice without giving them away. Not yet tried in Foundry.
