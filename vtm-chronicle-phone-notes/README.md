# VtM Chronicle Suite — Phone: Notes

Adds a **Notes** app to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)) — a private,
per-player list of rich-text notes, newest-edited first. Stored on the
player's own Foundry user account, not visible to other players, and
persists permanently until the player deletes it. Inside a GM's NPC Phone,
Notes belongs to that NPC specifically instead — each NPC with a phone
keeps its own independent list, not the GM's personal one.

**New Note** opens an editor with a small toolbar — bold, italic, heading,
bulleted list, numbered list — sized to actually fit the phone screen (an
earlier version tried reusing Foundry's full Journal-entry editor, whose
toolbar is built for a full document and didn't fit; this is a compact
toolbar built specifically for this). Existing notes can be reopened for
editing any time via the pencil icon; **Save** commits the change,
**Cancel** discards it (a brand-new note that's cancelled or saved empty is
simply not kept).

Requires `vtm-chronicle-phone`, which requires `vtm-chronicle-core`. Install
all three.

## Installing it

Copy this `vtm-chronicle-phone-notes` folder into your Foundry data
folder's `Data\modules\`, restart Foundry, and enable it alongside the other
two under **Game Settings → Manage Modules**.
