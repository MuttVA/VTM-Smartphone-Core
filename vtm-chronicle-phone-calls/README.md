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
  shows as **"Unknown Caller"** instead of their real name/portrait — same
  as an unsaved number on a real phone. You can still call them back from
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
  who to call from your available contacts (there's no real phone-number
  system in this suite, so this replaces dialing digits), then tap the
  green button. The number pad itself is decorative flavor — press it for
  a mystery number a GM wants written on a napkin, it just doesn't connect
  to anything.
- **Favorites**: star a contact from the Keypad tab's picker to pin them
  here for a one-tap call-back.
- **Recents** is a genuine call log — who called whom, when, how long it
  lasted, and whether it was missed/declined — tap any entry to call them
  back. It reads the same shared record every call already lives on, so
  there's nothing separate to keep in sync.
- **Contacts** jumps straight to the Contacts app. **Voicemail** is
  present for the look of it and isn't wired to anything.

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

## Scope notes

- No real audio — this simulates the phone UI (ringing, accept/decline, a
  synced timer) for in-character flavor. What's actually said on the call
  happens however your table normally handles it (voice chat, text,
  narration).
- Call history isn't pruned, so the shared store grows slowly over a long
  campaign. Not a problem at any realistic table's call volume, just worth
  knowing it's there.
