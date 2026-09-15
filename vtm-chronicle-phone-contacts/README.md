# VtM Chronicle Suite — Phone: Contacts

Adds a **Contacts** app to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)). Stored privately
on each player's own Foundry user account — not visible to other players.

## How it works

- **Adding a contact:** the player types a nickname and picks from a
  dropdown of every Actor they have at least **Limited** permission on
  (Observer and Owner count too). That Actor link is **permanent** for that
  contact — there's no way to change it later, only delete and re-add.
- **The contact's picture** defaults to the linked Actor's current
  portrait, and updates automatically if the GM changes that Actor's image
  — *unless* the player sets a custom picture for the contact (via the
  pencil/edit button), in which case it's frozen to that custom image until
  they hit "Use Portrait" to go back to following the Actor.
- **The nickname** can be edited any time via the pencil/edit button, right
  from the contact list.
- **Clicking a contact's picture** opens that character's sheet (respecting
  whatever permission the player already has on it).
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
