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
- Placing a call rings the other side live — a synthesized ringtone plus a
  buzzy "vibrate" layered under it, a lock-screen/badge notification, and
  **the recipient's phone opens itself automatically** to the incoming-call
  screen, the same way a real phone interrupts whatever you were doing —
  including straight through the lock screen. Tap the green button to
  answer, red to decline.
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

## GM: NPCs and multiple identities

As the GM, your own phone gets the same "Speaking as" picker Messages has,
for answering as whichever NPC is being called. A GM "NPC Phone" (see
`vtm-chronicle-phone`'s Customize → NPC Phones) is automatically pinned to
that NPC instead. An incoming call for an NPC rings and notifies on your
client either way; it only auto-opens on your own main phone, not inside an
NPC Phone window you don't currently have open, to avoid popping open
random windows over whatever else you're doing — open (or already have
open) that NPC's phone to actually answer.

## Scope notes

- No real audio — this simulates the phone UI (ringing, accept/decline, a
  synced timer) for in-character flavor. What's actually said on the call
  happens however your table normally handles it (voice chat, text,
  narration).
- One-on-one only; no conference calls.
- Call history isn't pruned, so the shared store grows slowly over a long
  campaign. Not a problem at any realistic table's call volume, just worth
  knowing it's there.
