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
- **The nickname** can be edited any time from the contact card's Edit button.
- **Each contact's row** shows a round portrait and your nickname for
  them, never the Actor's own raw name (only their own card shows that,
  small, under the nickname).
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

## The list (0.14.0)

- **Search** at the top filters by nickname, relationship title, group and
  your private notes as you type.
- **Contacts** tab: your **My card** row (the nickname everyone sees for you
  until they save their own), a **Favourites** strip, then everyone A to Z
  with letter headers. Each row shows the first title and group, an unread
  texts badge, and quick Message and Call buttons. Tap a row for the card.
- **Recent** tab: who you last called or texted, one row per person, newest
  first, with missed calls in red and the last line of the text. Someone who
  rang or texted you first and is not in your contacts shows as **Unknown**
  (a burner shows its number), the same rule Calls uses. Tap **+** on a row
  to save them.
- **Groups** tab: wod5e group actors (coteries, cells, factions). You see a
  group when your Storyteller gave you at least Limited on it, or your own
  character is in it; yours come first. Members you have saved show as normal
  rows; members you can see but have not saved show faded with **Add**.
- **Favourites** are shared with the Calls app's Favourites tab: star someone
  in either app and they show in both.
- **+** next to the search opens the New contact sheet (nickname, then a
  character or a typed number). Saving someone you already have just opens
  their card.

## The contact card (0.14.0)

Big portrait, nickname, titles, groups and when you last spoke, then
**Message**, **Call** and **Edit**, and a star for Favourites. Edit changes
the nickname and photo, and **Delete** asks once before it removes them.
The private Relationship, Blood Bond, Boons and Notes tabs sit underneath.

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

## Changelog

- **0.16.0** (2026-12-18): API for the Forge's Phone & city setup (GM): `api.addContact(ownerActorId, { actorId, name, titles, notes, favorite })` saves a character in another character's phone (a player character's goes into their player's list), `api.removeContact(ref, contactId)`, `api.phonesOf(actorId)`. Not yet tried in Foundry.
- **0.15.1** (2026-12-02): the GM's contact photo picker has the suite's SPC portraits drawer (through the phone's picture sheet, Phone 0.34; on older phones Core 0.7's drawer directly).
- **0.15.0** (2026-12-02): sideways phone (Phone 0.32+): the list on the left, the open contact's card on the right. Turning keeps
  the search, the tab, the open card and anything half-typed (notes, an edit). Upright is unchanged.
- **0.14.0** (2026-12-01): search; A-Z sections; My card; Favourites strip shared
  with Calls; Recent tab (calls and texts, one row per person, unread badges);
  Groups tab for coteries and other wod5e groups; new contact card with quick
  Message / Call / Edit, a favourite star and a confirm before Delete; New
  contact sheet behind **+**; own stylesheet `styles/contacts.css` in the
  Chronicle UI look; live refresh when calls, texts or groups change. Not yet
  tried in Foundry (checked with `tests/contacts-test.mjs` and the browser
  stand-in `tests/browser/contacts-smoke.mjs`).

## Kept out of the Chronicle (0.15.2, 2026-12-16)

Characters kept out of the Chronicle (Core 0.9.0, Actors right-click menu) are skipped everywhere in this module: lists, pickers, rolls and sheet buttons.
