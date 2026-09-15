# VtM Chronicle Suite — Phone: Calendar

Adds a **Calendar** app to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)) that tracks the
chronicle's own in-character date and time — completely independent of
real-world time, since your table's "now" isn't tonight's actual date.

## How it works

- The current chronicle date/time is **shared, world-level state** — every
  player sees the exact same value, because it's a fact about the story,
  not something personal to each player.
- **Only the GM** can change it (Foundry only lets a GM write world-level
  settings, so this is enforced automatically, not just hidden in the UI).
  Players see a read-only display.
- The GM gets quick **+1 Hour / +1 Day / +1 Week** (and -1 versions) buttons
  for advancing the story, plus a form to set an exact date and time.
- Once installed and active, **the phone's status bar clock switches from
  real-world time to chronicle time automatically** — that's the whole
  point of this module. Uninstalling it reverts the status bar to the real
  clock.
- The first time it runs with no date set yet, it seeds itself from the
  real current date/time as a starting point — the GM should set it to
  whatever's appropriate for the chronicle right away.
- Changes made by the GM show up for everyone live, without anyone needing
  to reopen the app.

Requires `vtm-chronicle-phone` (version 0.4.0 or later, for the clock
extension point), which requires `vtm-chronicle-core`. Install all three.

## Installing it

Copy this `vtm-chronicle-phone-calendar` folder into your Foundry data
folder's `Data\modules\`, restart Foundry, and enable it under
**Game Settings → Manage Modules**.
