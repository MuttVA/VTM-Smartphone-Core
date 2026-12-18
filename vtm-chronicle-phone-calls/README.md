# VtM Chronicle Suite — Phone: Calls

A live Phone app for the Chronicle phone. Ring, accept/decline, talk with a
running timer, and a real Recents tab backed by actual call history — not a
mockup.

Requires **VtM Chronicle Suite — Phone** (≥0.14.0) and **VtM Chronicle
Suite — Phone: Contacts** (≥0.7.0).

## How it works

- Calls are tied to **Actors**, not Foundry user accounts — same as
  Messages, so PCs can call each other's characters and NPCs uniformly.
  Tap the green call icon on a Contact, or open the Phone app itself.
- If you haven't added the caller to your **Contacts**, an incoming call
  shows **their phone number** (0.9; it said "Unknown Caller" before)
  instead of their real name/portrait, same as an unsaved number on a real
  phone. If the Storyteller hid that line's caller ID, it says **No Caller
  ID** and can't be called back. You can still call them back from
  Recents; picking someone from the Keypad's own contact list (people
  you have permission to see) always shows who they really are, since
  there you're the one choosing.
- Placing a call rings the other side live — by default a synthesized
  ringtone plus a buzzy "vibrate" layered under it, or the recipient's own
  uploaded **Ringtone** if they've set one from the phone's Customize app
  (see [vtm-chronicle-phone](../vtm-chronicle-phone/README.md)) — including
  a GM giving each NPC's own phone a different ring. Either way it plays
  at Foundry's own Interface Volume setting. Along with the ring comes a
  lock-screen/badge notification, and **the recipient's phone opens itself
  automatically** to the incoming-call screen, the same way a real phone
  interrupts whatever you were doing — including straight through the lock
  screen. Tap the green button to answer, red to decline. While it's
  ringing, the caller hears their own distinct (always synthesized)
  ringback tone; either side hangs up to a short "call ended" chime.
- Once answered, both sides see the connected-call screen: the other
  person's Contacts photo/nickname and a timer counting up from 0:00, live
  and in sync (it's computed from the moment the call actually connected,
  not just started locally). The mute/keypad/speaker/add call/FaceTime
  buttons are decorative, matching the real Phone app's layout — there's no
  real audio channel here, this is a roleplay prop, not a VOIP client.
  Hang up with the red button; if nobody answers within 30 seconds it's
  logged as a missed call automatically.
- **Keypad** is the default tab: tap the entry field at the top to choose
  who to call from your available contacts, or **dial a number** (0.9, see
  "Phone numbers" below), then tap the green button. Your own number shows
  where the digits go until you start typing.
- **Favorites**: star a contact from the Keypad tab's picker to pin them
  here for a one-tap call-back.
- **Recents** is a genuine call log — who called whom, when, how long it
  lasted, and whether it was missed/declined — tap any entry to call them
  back. It reads the same shared record every call already lives on, so
  there's nothing separate to keep in sync.
- **Contacts** jumps straight to the Contacts app. **Voicemail** is
  present for the look of it and isn't wired to anything.

## Phone numbers (0.9)

- Every character has a Las Vegas number: 702 or 725, then 555 and four
  digits (the 555 exchange is kept for fiction). The Storyteller's client
  hands them out by itself, to every Actor that has none, when the world
  loads and when a new Actor is made. Burner phones keep their own numbers.
- **Dialing.** Type a number on the keypad (tap the keys or use the
  keyboard: digits, Backspace, Enter). Seven digits mean a 702 number. If
  it belongs to someone saved in your Contacts, their name shows under the
  digits; anyone else stays just a number, on the call screen and in
  Recents too, until you save them. So a number written on a napkin leads
  to a voice, not a name.
- **A number nobody has** rings the Storyteller's own phone, which opens
  on its own: it shows the number dialed and who is calling. Pick **Answer
  as** any character (with **This becomes their number** ticked, the
  number is theirs from now on), **Not in service** (the caller hears the
  three rising tones and "The number you have dialed is not in service"),
  or **Let it ring out**. The setting **Numbers nobody has** can say "Not
  in service" straight away instead; with no Storyteller logged in, it
  always does.
- The call screen shows the other person's number under their name.

## The Storyteller's Lines tab (0.9)

Only on the Storyteller's own phone (not an NPC phone), a **Lines** tab
lists every character and burner with their number, PCs and tapped lines
first, with a search box (names or digits).

- **Change a number**: click it, type, Enter. A number someone already
  has is refused.
- **Hide caller ID** (the spy icon): their calls show "No Caller ID".
- **Tap a line** (the ear): from now on every call to or from that
  character, and every voicemail they leave or get, goes in the **Wiretap
  log** (who, to whom, talked or no answer, how long, the voicemail's
  words, and who's listening). A box under the name says who tapped it
  (FBI, the Second Inquisition, the Prince's Nosferatu...): only you see
  it. When a tapped call connects you get a quiet notice.
- **What players notice**: a player on a tapped call hears a faint double
  click when it connects and now and then while it lasts. Nothing else
  gives it away. The setting **Tapped lines click** can make taps silent.
- The log keeps the newest 200 entries; **Clear the log** empties it.
  Group calls aren't logged yet. Texts aren't either: Messages already lets
  the Storyteller read every conversation.

## Group calls

Requires **VtM Chronicle Suite — Phone: Messages** (groups themselves are
that module's data). Open a group chat and tap the green call icon in its
header to ring every current member at once — each person independently
rings, joins, declines, or leaves; the call stays up for whoever's still on
it rather than ending the moment any one person hangs up. Tap the same
button again later to rejoin an already-live call for that group, including
if you weren't part of it when it started (added to the group mid-call, or
came back after declining). The participant list shows everyone's status
live — Ringing, In Call, Declined, No Answer, Left. Ringing/notification
behavior (custom ringtones, NPC alert bubbles, Interface Volume) works the
same as a 1:1 call, per person. Group calls don't appear in Recents or
Favorites — those stay 1:1-only for now.

## GM: NPCs and multiple identities

As the GM, your own phone gets the same "Speaking as" picker Messages has,
for answering as whichever NPC is being called. A GM "NPC Phone" (see
`vtm-chronicle-phone`'s Customize → NPC Phones) is automatically pinned to
that NPC instead. When an NPC gets a call or a text, that NPC's phone opens
itself (already on the right screen), then immediately minimizes — instead
of popping a window over whatever you were doing, it shows as a small
floating portrait bubble with a red alert dot near the top of the screen.
Click the bubble to pop the phone back open, still on the same screen; it
disappears the moment you open that NPC's phone through any means.

## Sideways phone (0.8.0)

With the phone turned sideways (Phone 0.32+), the tabs run down the left, the keypad sits beside the contact picker, and a call shows
the caller on the left with the buttons on the right. Nothing is redrawn on a turn, so a ringing or running call and its timer carry on
untouched. Upright is unchanged. New stylesheet `styles/calls-wide.css`. Test: `tests/browser/comms-wide-smoke.mjs`.

## For macros (0.7.0)

GM only: `api.ring(fromActorId, toActorId, { voicemail })` rings a character from another Actor, and leaves `voicemail` as a voicemail if
nobody answers; `api.voicemail(fromActorId, toActorId, text)` leaves one without ringing. The Night Desk's timed drops use these.

## For macros (0.9)

`api.numberOf(actorId)` → "(702) 555-0142"; `api.findByNumber("555-0142")`
→ an Actor (or burner) id or null; GM only: `api.setNumber(actorId,
number)`, `api.tap(actorId, by)`, `api.untap(actorId)`, `api.isTapped(actorId)`,
`api.tapLog()`. A call or voicemail on a tapped line also goes on the
Chronicle Wire as `call.tapped`.

## Changelog

- **0.10.0** (2026-12-18): API for the Forge's Phone & city setup: `api.setHideId(actorId, hide)`, `api.hidesId(actorId)` and `api.clearNumber(actorId)` (GM). Not yet tried in Foundry.
- **0.9.0** (2026-12-07): phone numbers for every character, a keypad
  that really dials them, numbers nobody has ring the Storyteller (answer
  as anyone and keep the number, or "not in service"), caller ID shows an
  unsaved caller's number, hidden caller ID, and the Storyteller's Lines tab
  with wiretaps (faint click for the player, wiretap log for the
  Storyteller). New files: `scripts/numbers.js`, `styles/calls-lines.css`,
  `templates/unlisted-screen.hbs`. Tests: `tests/calls-numbers-test.mjs`,
  `tests/browser/calls-numbers-smoke.mjs`. Not yet tried in Foundry.

## Scope notes

- No real audio — this simulates the phone UI (ringing, accept/decline, a
  synced timer) for in-character flavor. What's actually said on the call
  happens however your table normally handles it (voice chat, text,
  narration).
- Call history isn't pruned, so the shared store grows slowly over a long
  campaign. Not a problem at any realistic table's call volume, just worth
  knowing it's there.

## Kept out of the Chronicle (0.9.1, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
