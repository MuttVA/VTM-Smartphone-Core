# VtM Chronicle Suite — Phone: Contacts

Adds a **Contacts** app to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)). Stored privately
on each player's own Foundry user account — not visible to other players.
Inside a GM's NPC Phone, Contacts belongs to that NPC specifically instead —
each NPC with a phone keeps its own independent contact list, not the GM's
personal one and not another NPC's.

## How it works

- **Adding a contact:** the player types a nickname and picks from a
  dropdown of every Actor they have at least **Limited** permission on
  (Observer and Owner count too). That Actor link is **permanent** for that
  contact — there's no way to change it later, only delete and re-add.
- **The contact's picture** defaults to the linked Actor's current
  portrait, and updates automatically if the GM changes that Actor's image
  — *unless* the player sets a custom picture for the contact (via the
  pencil/edit button), in which case it's frozen to that custom image until
  they hit "Use Portrait" to go back to following the Actor. Picking a
  custom picture opens a crop dialog to drag/zoom it into frame first — see
  [vtm-chronicle-phone](../vtm-chronicle-phone/README.md).
- **The nickname** can be edited any time via the pencil/edit button, right
  from the contact list.
- **Each contact's card** shows a clean, rounded portrait, their nickname,
  and — if you've set one — the first Relationship title under it. It never
  shows the Actor's own raw name, only your nickname for them. Message,
  Call, Edit, and Delete are tucked behind the small **•••** button so the
  card stays tidy regardless of how long a nickname is; tap it to reveal
  them, tap it again (or pick another contact's) to close.
- **Your own Nickname** — a field at the top of the Contacts list lets your
  character declare how they'd like to be known. It's the fallback name
  Messages and Calls show *other* people for you, but only if they haven't
  already set their own nickname for you specifically — their choice always
  wins over your self-declared one.
- **Clicking a contact's picture** opens a private **Relationship** screen
  for that contact — not their character sheet. Four tabs:
  - **Relationship** — up to three titles (Ally, Rival, Sire, Ghoul,
    Coterie Member, Lover, Bloodbound, and more) describing how you see
    them.
  - **Blood Bond** — two six-droplet trackers side by side, your bond to
    them and their bond to you. Tap a droplet to set the level; tap the
    last filled one again to clear it.
  - **Boons** — separate lists for what you owe them and what they owe
    you, each entry tagged Trivial/Minor/Major.
  - **Notes** — a free-text space for anything else worth remembering
    about them.

  All of it is private to you — the contact (and anyone else's Contacts
  entry for the same Actor) never sees it. If a message thread or the Call
  button needs the Actor's sheet, that's still reachable from there or
  from the token/actors directory as normal.
- If a player has no Actors visible to them yet, the app tells them to ask
  their GM for access rather than showing an empty dropdown.

Requires `vtm-chronicle-phone`, which requires `vtm-chronicle-core`. Install
all three.

## Installing it

Copy this `vtm-chronicle-phone-contacts` folder into your Foundry data
folder's `Data\modules\`, restart Foundry, and enable it alongside the other
two under **Game Settings → Manage Modules**.

## A note on existing test contacts

This version changed the contact data format (a linked Actor replaced the
old free-text "number" field). Any contacts created with the earlier test
version won't show correctly — just delete and re-add them.
