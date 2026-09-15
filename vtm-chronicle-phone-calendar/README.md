# VtM Chronicle Suite — Phone: Calendar

Adds a **Calendar** app to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)) that tracks the
chronicle's own in-character date and time — independent of real-world
time — plus a month-grid calendar anyone can add events to.

## The clock

- Shared, world-level state: every player sees the exact same chronicle
  date/time, because it's a fact about the story, not something personal.
- **It ticks forward on its own**, minute by minute, just like a real
  clock — it doesn't sit frozen until someone clicks a button.
- The GM can **Pause** it (handy between sessions, so a week of real time
  passing doesn't silently become a week of story time) and **Resume** it
  whenever the next session starts.
- The GM also has quick **+1h / +1d / +1w / -1h** buttons for jumping time
  forward or back, and a "Set exact date & time" form for precise control.
  Only the GM can change any of this — Foundry only allows a GM to write
  world-level settings, so this is enforced automatically, not just hidden
  in the UI.
- Once installed, **the phone's status bar and home-screen clock
  automatically switch from real-world time to chronicle time.**
  Uninstalling it reverts to the real clock.
- Changes the GM makes show up for everyone within moments, with no need
  to reopen the app.

## The month calendar

- Tap a day to expand it and see (or add) events for that date.
- **Any player can add an event** to any date — this is genuinely shared,
  collaborative scheduling, not GM-only. A little dot marks days that
  already have events.
- Players can delete their own events; the GM can delete any event.
- This works differently from the clock under the hood: since only a GM
  can write world settings, events are instead stored on a small,
  auto-created Journal Entry ("Chronicle Calendar Events") with permission
  opened up so players can write to it directly. You'll see that journal
  entry appear in your Journal sidebar the first time a GM opens the
  Calendar app — that's expected, it's just where the data lives; there's
  no need to open or edit it directly.

Requires `vtm-chronicle-phone` version 0.5.0 or later (for the clock/date
extension points), which requires `vtm-chronicle-core`. Install all three.

## Installing it

Copy this `vtm-chronicle-phone-calendar` folder into your Foundry data
folder's `Data\modules\`, restart Foundry, and enable it under
**Game Settings → Manage Modules**.
