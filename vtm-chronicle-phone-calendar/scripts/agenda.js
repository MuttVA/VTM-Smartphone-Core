/**
 * VtM Chronicle Suite — Phone: Calendar. The agenda rules, with no Foundry in
 * them (so they can be tested in Node): which events belong to tonight, what
 * is coming up, who sees an event, and which reminders are due as the
 * chronicle clock moves.
 *
 * An event is { id, dateKey: 'Y-M-D', text, authorId, authorName, time?: 'HH:MM',
 * place?, private?, remindAll? (minutes before, for everyone) }. Events from
 * before 0.4.0 have no time, place or reminder and still work.
 */

const MIN = 60000
const DAY = 86400000

/** Reminder choices (minutes before). 0 = at the time. */
export const REMIND_CHOICES = [0, 15, 60, 120]

export function dateKey (year, month, day) {
  return `${year}-${month}-${day}`
}

export function dateKeyOf (date) {
  return dateKey(date.getFullYear(), date.getMonth() + 1, date.getDate())
}

export function parseDateKey (key) {
  const [year, month, day] = String(key ?? '').split('-').map(Number)
  return { year, month, day }
}

/** "HH:MM" -> minutes after midnight, or null. */
export function parseTime (time) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(time ?? '').trim())
  if (!m) return null
  const h = Number(m[1])
  const mi = Number(m[2])
  if (h > 23 || mi > 59) return null
  return h * 60 + mi
}

/** When a timed event starts, or null for an all-night (untimed) one. */
export function eventStart (event) {
  const mins = parseTime(event?.time)
  if (mins === null) return null
  const { year, month, day } = parseDateKey(event.dateKey)
  if (!year) return null
  return new Date(year, month - 1, day, Math.floor(mins / 60), mins % 60)
}

/** The default night hours: Kindred wake at 19:00, the sun is up at 06:00 (Poorly, 2026-12-08). */
export const DEFAULT_HOURS = { wake: [19, 0], dawn: [6, 0] }

/**
 * The night `now` belongs to, from fixed night hours ({ wake: [h, m], dawn: [h, m] }, the
 * phone's settings): from the wake-up that started it to the dawn that ends it.
 * Between dawn and wake-up it is the coming night (dark: false).
 */
export function fallbackNight (now, hours = DEFAULT_HOURS) {
  const wake = hours?.wake ?? DEFAULT_HOURS.wake
  const dawn = hours?.dawn ?? DEFAULT_HOURS.dawn
  const at = (d, [h, m]) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0)
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const dawnMin = dawn[0] * 60 + dawn[1]
  if (nowMin < dawnMin) {
    const y = new Date(now.getTime() - DAY)
    return { dusk: at(y, wake), dawn: at(now, dawn), dark: true }
  }
  const t = new Date(now.getTime() + DAY)
  const dusk = at(now, wake)
  return { dusk, dawn: at(t, dawn), dark: now >= dusk }
}

/** Dawn warning choices (the world setting): minutes before sunrise. */
export const DAWN_CHOICES = { off: [], '30': [30], '60,30,10': [60, 30, 10], '120,60,30,10': [120, 60, 30, 10] }

/**
 * 0.6.0: which dawn warning the chronicle clock just passed, going from lastMs to nowMs.
 * `nightOf(date)` -> { dawn: Date, dark }. Only the closest warning fires after a jump (one
 * buzz, not three), nothing fires once the sun is up, and each is fired once (`fired` keys).
 * Returns null or { lead, dawn, key, keys } (keys: every warning passed, to mark fired).
 */
export function dueDawnWarning ({ lastMs, nowMs, nightOf, leads, fired = new Set() }) {
  if (!(lastMs < nowMs) || !leads?.length) return null
  const night = nightOf(new Date(lastMs))
  // Before wake-up the coming dawn is the night after; start from the night lastMs is in or before.
  const dawn = night.dawn
  const dawnMs = dawn.getTime()
  if (nowMs >= dawnMs) return null
  const passed = []
  for (const lead of leads) {
    const at = dawnMs - lead * MIN
    if (at > lastMs && at <= nowMs) passed.push(lead)
  }
  if (!passed.length) return null
  const keys = passed.map(l => `dawn@${dawnMs}-${l}`)
  const lead = Math.min(...passed)
  const key = `dawn@${dawnMs}-${lead}`
  if (fired.has(key)) return null
  return { lead, dawn, key, keys }
}

/** The calendar date a time typed for "tonight" lands on: before noon is after midnight (the dawn's date). */
export function tonightDateKeyFor (time, night) {
  const mins = parseTime(time)
  if (mins !== null && mins < 12 * 60) return dateKeyOf(night.dawn)
  return dateKeyOf(night.dusk)
}

/** Can this user see the event? A private event is only its author's. */
export function visibleTo (event, userId) {
  return !event?.private || event.authorId === userId
}

/**
 * Tonight's agenda: timed events between dusk and dawn, plus untimed events on
 * the dusk's date, sorted by time (untimed first, as "all night").
 * Each item gets { start, state: 'past' | 'now' | 'soon' | 'later', inMs }.
 */
export function tonightAgenda (events, now, night) {
  const duskKey = dateKeyOf(night.dusk)
  const items = []
  for (const e of events) {
    const start = eventStart(e)
    if (start) {
      if (start >= new Date(night.dusk.getTime() - 2 * 3600 * 1000) && start <= night.dawn) items.push({ event: e, start })
    } else if (e.dateKey === duskKey) {
      items.push({ event: e, start: null })
    }
  }
  items.sort((a, b) => (a.start?.getTime() ?? -Infinity) - (b.start?.getTime() ?? -Infinity))
  return items.map(({ event, start }) => {
    if (!start) return { event, start, state: 'allnight', inMs: null }
    const inMs = start - now
    const state = inMs < -30 * MIN ? 'past' : inMs <= 0 ? 'now' : inMs <= 60 * MIN ? 'soon' : 'later'
    return { event, start, state, inMs }
  })
}

/** Events after tonight, within `days` days, grouped by date: [{ key, date, items: [{ event, start }] }]. */
export function comingUp (events, now, night, days = 14) {
  const after = new Date(night.dawn.getFullYear(), night.dawn.getMonth(), night.dawn.getDate())
  const duskKey = dateKeyOf(night.dusk)
  const until = new Date(after.getTime() + days * DAY)
  const groups = new Map()
  for (const e of events) {
    const { year, month, day } = parseDateKey(e.dateKey)
    if (!year) continue
    const date = new Date(year, month - 1, day)
    const start = eventStart(e)
    if (e.dateKey === duskKey && !start) continue // all-night tonight
    if (start && start <= night.dawn) continue // tonight or past
    if (!start && date < after) continue
    if (date >= until) continue
    if (!groups.has(e.dateKey)) groups.set(e.dateKey, { key: e.dateKey, date, items: [] })
    groups.get(e.dateKey).items.push({ event: e, start })
  }
  const list = [...groups.values()].sort((a, b) => a.date - b.date)
  for (const g of list) g.items.sort((a, b) => (a.start?.getTime() ?? -Infinity) - (b.start?.getTime() ?? -Infinity))
  return list
}

/**
 * This user's reminder for an event, in minutes before (0 = at the time), or
 * null for none. `mine` is the user's own { eventId: minutes } map, where -1
 * means "muted" (turned off an everyone-reminder).
 */
export function reminderFor (event, mine = {}) {
  const own = mine?.[event.id]
  if (own === -1) return null
  if (typeof own === 'number') return own
  if (!event.private && typeof event.remindAll === 'number') return event.remindAll
  return null
}

/** The next reminder in the bell's cycle: none -> 15 -> 60 -> at the time -> none. */
export function nextReminder (current) {
  if (current === null || current === undefined) return 15
  if (current === 15) return 60
  if (current === 60) return 0
  return null
}

export function reminderLabel (minutes) {
  if (minutes === null || minutes === undefined) return ''
  if (minutes === 0) return 'at the time'
  if (minutes < 60) return `${minutes} min before`
  const h = minutes / 60
  return `${h} hour${h === 1 ? '' : 's'} before`
}

/**
 * Reminders that came due as the clock moved from `lastMs` to `nowMs`
 * (both chronicle time). An untimed event reminds at that night's dusk
 * (`duskOf(date)` gives it). Reminders more than `staleMs` overdue, after a
 * big jump of the clock, are skipped. `fired` is a Set of keys already shown.
 */
export function dueReminders ({ events, mine, lastMs, nowMs, duskOf, fired = new Set(), staleMs = 6 * 3600 * 1000 }) {
  const due = []
  if (!(lastMs < nowMs)) return due
  for (const e of events) {
    const lead = reminderFor(e, mine)
    if (lead === null) continue
    let start = eventStart(e)
    const untimed = !start
    if (untimed) {
      const { year, month, day } = parseDateKey(e.dateKey)
      if (!year) continue
      start = duskOf(new Date(year, month - 1, day, 12))
    }
    const fireAt = start.getTime() - (untimed ? 0 : lead * MIN)
    const key = `${e.id}@${fireAt}`
    // after a jump of the clock, a timed event that's already well under way is not worth a buzz
    const over = !untimed && nowMs - start.getTime() > 30 * MIN
    if (fireAt > lastMs && fireAt <= nowMs && nowMs - fireAt <= staleMs && !over && !fired.has(key)) {
      due.push({ event: e, start, lead: untimed ? 0 : lead, untimed, key })
    }
  }
  return due
}

/** "in 40m", "in 2h 05m", "now", "40m ago". */
export function relativeLabel (ms) {
  if (ms === null || ms === undefined) return ''
  const abs = Math.abs(ms)
  const mins = Math.round(abs / MIN)
  if (mins < 1) return 'now'
  const h = Math.floor(mins / 60)
  const m = mins % 60
  const span = h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`
  return ms > 0 ? `in ${span}` : `${span} ago`
}
