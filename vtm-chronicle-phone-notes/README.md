# VtM Chronicle Suite — Phone: Notes

Adds a **Notes** app to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)) — a private,
per-player list of rich-text notes, newest-edited first. Stored on the
player's own Foundry user account, not visible to other players, and
persists permanently until the player deletes it.

**New Note** opens a full rich-text editor — the same ProseMirror editor
Foundry uses for Journal Entries — with a toolbar for bold, italic,
headers, bulleted/numbered lists, and more. Existing notes can be reopened
for editing any time via the pencil icon; **Save** commits the change,
**Cancel** discards it (a brand-new note that's cancelled or saved empty is
simply not kept).

Requires `vtm-chronicle-phone`, which requires `vtm-chronicle-core`. Install
all three.

## Installing it

Copy this `vtm-chronicle-phone-notes` folder into your Foundry data
folder's `Data\modules\`, restart Foundry, and enable it alongside the other
two under **Game Settings → Manage Modules**.

## A note on existing test notes

This version switched notes from plain text to rich HTML. Notes created
with the earlier plain-text test version will still display (plain text
renders fine as HTML), but were created before editing existed.
