# VtM Chronicle Suite — Phone: Calendar

Adds a **Calendar** app to the phone (see
[vtm-chronicle-phone](../vtm-chronicle-phone/README.md)) that tracks the
chronicle's own in-character date and time — independent of real-world
time — plus a **Tonight** agenda with reminders and a month-grid calendar
anyone can add events to.

## Night hours and dawn warnings (0.6.0)

The night runs from the **Kindred wake-up (7 PM)** to **dawn (6 AM)**: the
Phone module's two "Night hours" settings, which this app, Weather and the
Chronicle Clock all read. The night bar, To wake-up / To dawn and Tonight's
agenda follow them (they used to follow the Weather app's real Las Vegas sun
times).

As dawn comes, every player's phone gets a warning: by default 1 hour, 30
and 10 minutes before (world setting **Dawn warnings**: off, 30 minutes,
1h/30/10, or 2h/1h/30/10). After a jump of the clock only the closest one
fires, and nothing fires once the sun is up. The bell on the night bar mutes
them for that user; a GM gets them only after turning the bell on. In the
last hour the night bar adds "Head for shelter", and "Get under cover now"
in the last ten minutes. With this app on, the phone's own older sunrise
warnings stay quiet.

## Tonight (0.4.0)

The app opens on **Tonight**:

- A **night bar** under the clock: sunset on the left, sunrise on the right,
  where the night is now, and "Sunrise in 2h 10m" (red in the last hour). With
  the Weather app on, these are the real Las Vegas sunset and sunrise for the
  chronicle date; without it, 6 PM to 6 AM.
- **Tonight's events** by time, across midnight, with "in 40m" / "2h ago".
  Events with no time show as "All night". Past ones fade; the next hour's
  light up.
- **Coming up**: the next two weeks, by day.
- **Add to tonight**: what, a time (2:30 AM lands on the right date by
  itself), where, a reminder, and **Only me** for a private event.
- **Reminders**: tap the bell on any event to cycle 15 min before → 1 hour
  before → at the time → off. When the chronicle clock reaches it, the phone
  shows a notification ("In 15m · 11:30 PM · Fremont East"). An all-night event
  reminds at sunset. A reminder set to **everyone** (the "Remind everyone"
  choice when adding) buzzes every player; anyone can mute it for themselves.
  When the Storyteller jumps the clock, reminders in between still fire, but
  not ones for events that have been under way more than half an hour, nor
  anything over six hours old.

Private events are hidden in the app (and from the phone's Up Next widget)
from everyone but their author, the Storyteller included. They are still
stored in the shared journal, so they are not secret from someone who opens
its data.

## The clock

- Shared, world-level state: every player sees the exact same chronicle
  date/time, because it's a fact about the story, not something personal.
- **It ticks forward on its own**, minute by minute, just like a real
  clock — it doesn't sit frozen until someone clicks a button.
- The GM can **Pause** it (handy between sessions, so a week of real time
  passing doesn't silently become a week of story time) and **Resume** it
  whenever the next session starts.
- The GM also has quick buttons under **Storyteller clock** (+10m, +1h,
  −1h, +4h, **To sunset**, **To sunrise**, +1 day, +1 week) and a "Set date
  and time" form for precise control.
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

For other modules, the api (`game.modules.get('vtm-chronicle-phone-calendar').api`)
gained in 0.4.0: `advanceToSun('dusk' | 'dawn')`, `getNight(date)` →
`{ dusk, dawn, dark }`, `getTonight()` (tonight's agenda items) and
`addEvent(dateKey, text, { time, place, private, remindAll })`. `getEvents()`
now returns only events the current user may see. Rules in `scripts/agenda.js`
(no Foundry in it); tests: `TZ=America/Los_Angeles node tests/weather-calendar-test.mjs`.

Requires `vtm-chronicle-phone` version 0.5.0 or later (for the clock/date
extension points), which requires `vtm-chronicle-core`. Install all three.

## Installing it

Copy this `vtm-chronicle-phone-calendar` folder into your Foundry data
folder's `Data\modules\`, restart Foundry, and enable it under
**Game Settings → Manage Modules**.

## Changelog

- 0.6.1 (2026-12-15): `api.removeEvent(id)`, `api.dateKey(date)` and `api.tonightKey(time)` for the Co-Storyteller's calendar cards and their Undo. Not yet tried in Foundry.
- **0.6.0** — Night hours (7 PM wake-up, 6 AM dawn, from the Phone's
  settings) replace the Weather app's sun times; dawn warnings on the phone
  (1h, 30m, 10m by default, mute bell on the night bar); "To wake-up" /
  "To dawn". Not yet tried in Foundry.
- **0.5.0** — Sideways phone: turned wide, tonight's card is a panel on the
  left and the tabs and month sit beside it. Upright is unchanged.
- **0.4.0** — Tonight tab (night bar from sunset to sunrise, tonight's events
  by time, Coming up), event time / place / private, reminders that pop on the
  phone as the chronicle clock reaches them (just you or everyone, mutable),
  To sunset / To sunrise buttons, new Chronicle UI look (`styles/calendar.css`,
  injected so a world relaunch is enough). Fixed: a clock or event change no
  longer redraws the Calendar over whatever other app is open, and reopening
  the app no longer stacks extra clock timers. Not yet tried in Foundry.
- **0.3.2** — Events exposed for the phone's Up Next widget.
