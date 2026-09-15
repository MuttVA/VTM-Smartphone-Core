# VtM Chronicle Suite — Phone: Contacts

Adds a **Contacts** app to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)). Each player keeps
their own list — name and an optional number/handle — stored privately on
their own Foundry user account, so it stays with them across sessions but
isn't visible to other players.

Requires `vtm-chronicle-phone`, which requires `vtm-chronicle-core`. Install
all three.

## Installing it

Copy this `vtm-chronicle-phone-contacts` folder into your Foundry data
folder's `Data\modules\`, restart Foundry, and enable it alongside the other
two under **Game Settings → Manage Modules**.

## Notes for later

No photos yet — contacts show initials in a circle instead of an avatar
image. Adding image support would mean wiring up Foundry's `FilePicker`;
left out for now to keep this first version simple.
