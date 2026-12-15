/**
 * VtM Chronicle Suite — Phone: Calendar
 *
 * Tracks the chronicle's own in-character date/time as shared world state —
 * deliberately independent of the real-world clock. Time ticks forward on
 * its own (like a real clock) once the GM sets it running, anchored to a
 * chronicle date rather than the real date; the GM can pause it (e.g.
 * between sessions) so it doesn't silently run away in the background.
 *
 * Since 0.4.0 the app opens on **Tonight**: the night from sunset to sunrise
 * (from the Weather app's Las Vegas sun times when it's on), tonight's events
 * by time, what's coming up, and reminders that pop on the phone as the
 * chronicle clock reaches them. Events can have a time, a place, be private,
 * and remind just you or everyone. The month grid is the second tab.
 *
 * Events live as a flag on a dedicated JournalEntry (created once by a GM)
 * rather than a world setting, because Journal permissions — unlike settings —
 * can be opened up so players can write to it directly. Each player's own
 * reminder choices are a flag on their User.
 */

import {
  dateKey, dateKeyOf, parseDateKey, parseTime, eventStart, fallbackNight, tonightDateKeyFor,
  visibleTo, tonightAgenda, comingUp, reminderFor, nextReminder, reminderLabel, dueReminders,
  relativeLabel, REMIND_CHOICES, DEFAULT_HOURS, DAWN_CHOICES, dueDawnWarning
} from './agenda.js'

const MODULE_ID = 'vtm-chronicle-phone-calendar'
const WEATHER_ID = 'vtm-chronicle-phone-weather'
const EVENTS_STORE_MARKER = 'isEventStore'

let phoneRef = null
let browseYear = null
let browseMonth = null // 1-12
let selectedDateKey = null
let openContentEl = null
let tab = 'tonight'
let stOpen = false

// One agenda row, shared by Tonight, Coming up and the Month day panel.
const ROW_PARTIAL = `<div class="vcal-row is-{{state}} {{#if isPrivate}}is-private{{/if}}">
  <div class="vcal-row-time"><span>{{timeLabel}}</span>{{#if rel}}<small>{{rel}}</small>{{/if}}</div>
  <div class="vcal-row-body">
    <div class="vcal-row-text">{{text}}</div>
    <div class="vcal-row-meta">{{#if place}}<span><i class="fa-solid fa-location-dot"></i> {{place}}</span>{{/if}}<span>{{author}}</span>{{#if isPrivate}}<span><i class="fa-solid fa-lock"></i> only you</span>{{/if}}{{#if everyone}}<span><i class="fa-solid fa-users"></i> everyone</span>{{/if}}</div>
  </div>
  <button type="button" class="vcal-bell {{#if bellOn}}is-on{{/if}}" data-action="bell" data-id="{{id}}" title="{{bellTitle}}" aria-label="{{bellTitle}}"><i class="fa-{{#if bellOn}}solid{{else}}regular{{/if}} fa-bell"></i>{{#if bellOn}}<small>{{bellLabel}}</small>{{/if}}</button>
  {{#if canDelete}}<button type="button" class="vcal-del" data-action="delete-event" data-id="{{id}}" title="Delete" aria-label="Delete"><i class="fa-solid fa-xmark"></i></button>{{/if}}
</div>`

// ------------------------------------------------------------- time model

function getState () {
  const saved = game.settings.get(MODULE_ID, 'chronicleTime')

  // Current, valid shape.
  if (saved?.anchor && typeof saved.anchorReal === 'number') return saved

  // Self-heal data left over from the earlier flat {year,month,day,hour,minute}
  // version of this module, instead of crashing on it.
  if (saved?.year) {
    return {
      anchor: { year: saved.year, month: saved.month, day: saved.day, hour: saved.hour, minute: saved.minute },
      anchorReal: Date.now(),
      running: true
    }
  }

  const now = new Date()
  return { anchor: fromDate(now), anchorReal: Date.now(), running: true }
}

async function setState (partial) {
  if (!game.user.isGM) return
  const updated = { ...getState(), ...partial }
  await game.settings.set(MODULE_ID, 'chronicleTime', updated)
}

function toDate (parts) {
  return new Date(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute)
}

function fromDate (date) {
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
    hour: date.getHours(),
    minute: date.getMinutes()
  }
}

/** The current chronicle date/time right now — ticks forward live while running. */
function getCurrentDate () {
  const state = getState()
  const anchorDate = toDate(state.anchor)
  if (!state.running) return anchorDate
  const elapsedMs = Date.now() - state.anchorReal
  return new Date(anchorDate.getTime() + elapsedMs)
}

/** Re-anchor to an exact chronicle date/time, resetting the elapsed-time math from now. */
async function setExactDate (parts) {
  await setState({ anchor: parts, anchorReal: Date.now() })
}

async function advanceTime (unit, amount) {
  const date = getCurrentDate()
  if (unit === 'hour') date.setHours(date.getHours() + amount)
  else if (unit === 'day') date.setDate(date.getDate() + amount)
  else if (unit === 'week') date.setDate(date.getDate() + (amount * 7))
  else if (unit === 'month') date.setMonth(date.getMonth() + amount)
  await setState({ anchor: fromDate(date), anchorReal: Date.now() })
}

/** Jump forward (or back, for a negative value) by a raw number of seconds — the primitive behind "+10 min"-style shortcuts that don't line up with a whole hour/day/week/month. */
async function advanceSeconds (seconds) {
  const date = getCurrentDate()
  date.setSeconds(date.getSeconds() + seconds)
  await setState({ anchor: fromDate(date), anchorReal: Date.now() })
}

/** Jump to the next time the clock reads `hour:minute` — today if that's still ahead, else tomorrow. For "To dusk"/"To dawn"-style shortcuts, with no named "moment" of its own to look up. */
async function advanceToHour (hour, minute = 0) {
  const date = getCurrentDate()
  const target = new Date(date)
  target.setHours(hour, minute, 0, 0)
  if (target <= date) target.setDate(target.getDate() + 1)
  await setState({ anchor: fromDate(target), anchorReal: Date.now() })
}

/** 0.4.0: jump to the next wake-up ('dusk') or sunrise ('dawn'); 0.6.0: the Night hours settings. */
async function advanceToSun (which) {
  const now = getCurrentDate()
  const night = getNight(now)
  let target = which === 'dawn' ? night.dawn : night.dusk
  if (target <= now) {
    const later = getNight(new Date(now.getTime() + 86400000))
    target = which === 'dawn' ? later.dawn : later.dusk
  }
  await setState({ anchor: fromDate(target), anchorReal: Date.now() })
}

async function toggleRunning () {
  const state = getState()
  // Re-anchor to "now" first so pausing/resuming never causes a jump.
  await setState({ anchor: fromDate(getCurrentDate()), anchorReal: Date.now(), running: !state.running })
}

function formatTime (date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(/\s?[AP]M$/i, '')
}

function formatClock (date) {
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function formatDateFull (date) {
  return date.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
}

function formatDateShort (date) {
  // Built manually (not toLocaleDateString's combined options) so it's
  // always "Tue Sep 15" with no comma, regardless of locale formatting.
  const weekday = date.toLocaleDateString([], { weekday: 'short' })
  const month = date.toLocaleDateString([], { month: 'short' })
  return `${weekday} ${month} ${date.getDate()}`
}

/** 0.6.0: the chronicle's night hours, from the phone's settings (Kindred wake-up, dawn). */
function nightHours () {
  try {
    const h = (phoneRef ?? game.modules.get('vtm-chronicle-phone')?.api)?.nightHours?.()
    if (h?.wake && h?.dawn) return h
  } catch { /* fall through */ }
  return DEFAULT_HOURS
}

/**
 * The night `now` belongs to: from the Kindred wake-up (default 7 PM) to dawn (default 6 AM),
 * the phone's Night hours settings. 0.6.0: these replace the Weather app's real Las Vegas sun
 * times, so every app agrees on when the night starts and ends.
 */
function getNight (now = getCurrentDate()) {
  return { ...fallbackNight(now, nightHours()), real: true }
}

function duskOf (date) {
  const n = getNight(new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12))
  return n.dusk
}

// ----------------------------------------------------------------- events

function formatDateKeyLabel (key) {
  const { year, month, day } = parseDateKey(key)
  return new Date(year, month - 1, day).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })
}

function findEventsJournal () {
  return game.journal.find(j => j.getFlag(MODULE_ID, EVENTS_STORE_MARKER))
}

async function ensureEventsJournal () {
  const existing = findEventsJournal()
  if (existing) return existing
  if (!game.user.isGM) return null

  const journal = await JournalEntry.create({
    name: 'Chronicle Calendar Events',
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
    flags: { [MODULE_ID]: { [EVENTS_STORE_MARKER]: true, events: [] } }
  })
  console.log(`${MODULE_ID} | Created the shared calendar events journal`)
  return journal
}

function allEvents () {
  return findEventsJournal()?.getFlag(MODULE_ID, 'events') ?? []
}

/** Events this user can see (private ones only by their author). */
function getEvents (user = game.user) {
  return allEvents().filter(e => visibleTo(e, user?.id))
}

async function addEvent (key, text, extra = {}) {
  const journal = await ensureEventsJournal()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return null
  }
  const event = { id: foundry.utils.randomID(), dateKey: key, text, authorId: game.user.id, authorName: game.user.name }
  if (parseTime(extra.time) !== null) event.time = extra.time
  if (extra.place) event.place = String(extra.place).slice(0, 80)
  if (extra.private) event.private = true
  if (!event.private && typeof extra.remindAll === 'number') event.remindAll = extra.remindAll
  const events = journal.getFlag(MODULE_ID, 'events') ?? []
  await journal.setFlag(MODULE_ID, 'events', [...events, event])
  return event
}

async function deleteEvent (id) {
  const journal = findEventsJournal()
  if (!journal) return
  const events = journal.getFlag(MODULE_ID, 'events') ?? []
  const event = events.find(e => e.id === id)
  if (!event || (event.authorId !== game.user.id && !game.user.isGM)) return
  await journal.setFlag(MODULE_ID, 'events', events.filter(e => e.id !== id))
  if (myReminders()[id] !== undefined) await game.user.update({ [`flags.${MODULE_ID}.reminders.-=${id}`]: null })
}

// -------------------------------------------------------------- reminders

function myReminders () {
  return game.user.getFlag(MODULE_ID, 'reminders') ?? {}
}

/** Set this user's own reminder for an event: minutes before, or null for none. */
async function setMyReminder (event, minutes) {
  const wantMute = minutes === null && !event.private && typeof event.remindAll === 'number'
  if (minutes === null && !wantMute) {
    await game.user.update({ [`flags.${MODULE_ID}.reminders.-=${event.id}`]: null })
  } else {
    await game.user.setFlag(MODULE_ID, 'reminders', { [event.id]: wantMute ? -1 : minutes })
  }
}

const storeKey = (what) => `${MODULE_ID}.${what}.${game.world?.id ?? 'world'}.${game.user?.id ?? 'user'}`

function readStore (what, fallback) {
  try {
    const raw = localStorage.getItem(storeKey(what))
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

function writeStore (what, value) {
  try { localStorage.setItem(storeKey(what), JSON.stringify(value)) } catch { /* private mode: reminders just restart */ }
}

/** Runs on each client for its own user: fire the reminders the chronicle clock just passed. */
async function checkReminders () {
  if (!phoneRef || !game.user) return
  const nowMs = getCurrentDate().getTime()
  const lastMs = readStore('lastCheck', null)
  // First run, or the clock went backwards: start watching from here, fire nothing.
  if (typeof lastMs !== 'number' || nowMs < lastMs - 60000) {
    writeStore('lastCheck', nowMs)
    return
  }
  if (nowMs <= lastMs) return
  writeStore('lastCheck', nowMs)
  await checkDawn(lastMs, nowMs)
  const fired = new Set(readStore('fired', []))
  const due = dueReminders({ events: getEvents(), mine: myReminders(), lastMs, nowMs, duskOf, fired })
  for (const d of due) {
    fired.add(d.key)
    const when = d.untimed ? 'Tonight, all night' : formatClock(d.start)
    const left = d.start.getTime() - nowMs
    const lead = d.untimed ? 'The night is starting' : left > 30000 ? relativeLabel(left).replace(/^in/, 'In') : 'Now'
    const body = [lead, when, d.event.place].filter(Boolean).join(' · ')
    try {
      await phoneRef.pushNotification({ title: d.event.text, body, icon: 'fa-solid fa-calendar-days', appId: MODULE_ID })
    } catch (err) {
      console.warn(`${MODULE_ID} | reminder failed`, err)
    }
  }
  if (due.length) writeStore('fired', [...fired].slice(-200))
}

// ------------------------------------------------------------ dawn warnings

const dawnLeads = () => {
  let v = '60,30,10'
  try { v = game.settings.get(MODULE_ID, 'dawnWarnings') ?? v } catch { /* not registered */ }
  return DAWN_CHOICES[v] ?? DAWN_CHOICES['60,30,10']
}
/** Players get dawn warnings unless they turn them off; a GM only after turning them on. */
function dawnAlertsOn (user = game.user) {
  const f = user?.getFlag?.(MODULE_ID, 'dawnAlerts')
  return typeof f === 'boolean' ? f : !user?.isGM
}

const DAWN_LINES = {
  120: 'Two hours of dark left.',
  60: 'Start heading for your haven.',
  30: 'Get somewhere safe. Now.',
  10: 'Get under cover or burn.'
}

/** 0.6.0: runs on each client for its own user, with the reminders: warn as dawn comes. */
async function checkDawn (lastMs, nowMs) {
  if (!phoneRef || !dawnAlertsOn()) return
  const fired = new Set(readStore('dawnFired', []))
  const due = dueDawnWarning({ lastMs, nowMs, nightOf: (d) => getNight(d), leads: dawnLeads(), fired })
  if (!due) return
  for (const k of due.keys) fired.add(k)
  writeStore('dawnFired', [...fired].slice(-40))
  const left = due.dawn.getTime() - nowMs
  const label = relativeLabel(left).replace(/^in /, '')
  try {
    await phoneRef.pushNotification({
      title: `Sunrise in ${label}`,
      body: `The sun is up at ${formatClock(due.dawn)}. ${DAWN_LINES[due.lead] ?? 'Find shelter.'}`,
      icon: 'fa-solid fa-sun',
      appId: MODULE_ID
    })
    if (due.lead <= 10) phoneRef.buzz?.('alarm')
  } catch (err) {
    console.warn(`${MODULE_ID} | dawn warning failed`, err)
  }
}

// ------------------------------------------------------------- rendering

function injectStylesheet () {
  // Foundry only reads a module's `styles` at server start; make sure ours is on the page anyway.
  const href = `modules/${MODULE_ID}/styles/calendar.css`
  if (document.querySelector(`link[href$="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

/** Is the Calendar still what's on that screen? (The phone reuses one screen element for every app.) */
function calendarShowing () {
  return !!openContentEl?.isConnected && !!openContentEl.querySelector(':scope > .vcal')
}

function refreshOpenCalendarNow () {
  if (!calendarShowing()) return
  // Don't wipe a half-typed event.
  if (openContentEl.contains(document.activeElement) && document.activeElement?.matches?.('input, select')) return
  renderCalendarContent(openContentEl)
}

let tickTimer = null
let lastTickMinute = null

/** While the Calendar is open: keep the clock face live every 15 s, and redraw once a minute so countdowns move. */
function startLiveClock () {
  if (tickTimer) return
  tickTimer = setInterval(() => {
    if (!calendarShowing()) { clearInterval(tickTimer); tickTimer = null; return }
    const now = getCurrentDate()
    const timeEl = openContentEl.querySelector('.vcal-time')
    const dateEl = openContentEl.querySelector('.vcal-date')
    if (timeEl) timeEl.textContent = formatClock(now)
    if (dateEl) dateEl.textContent = formatDateFull(now)
    const minute = Math.floor(now.getTime() / 60000)
    if (minute !== lastTickMinute) { lastTickMinute = minute; refreshOpenCalendarNow() }
  }, 15000)
}

function eventRow (event, start, { now, mine, userId, showDate = false }) {
  const lead = reminderFor(event, mine)
  const inMs = start ? start - now : null
  return {
    id: event.id,
    text: event.text,
    place: event.place ?? '',
    author: event.authorId === userId ? 'You' : (event.authorName ?? ''),
    timeLabel: start ? formatClock(start) : 'All night',
    dateLabel: showDate && start ? formatDateShort(start) : '',
    rel: start ? relativeLabel(inMs) : '',
    isPrivate: !!event.private,
    everyone: !event.private && typeof event.remindAll === 'number',
    bellOn: lead !== null,
    bellLabel: lead === null ? 'Remind me' : (lead === 0 ? 'At the time' : lead >= 60 ? `${lead / 60}h before` : `${lead}m before`),
    bellTitle: lead === null ? 'Remind me' : `Reminder ${reminderLabel(lead)} (tap to change)`,
    canDelete: event.authorId === userId || game.user.isGM
  }
}

function buildView () {
  const now = getCurrentDate()
  const state = getState()
  const night = getNight(now)
  const userId = game.user.id
  const events = getEvents()
  const mine = myReminders()
  const ctx = { now, mine, userId }

  // ---- night bar
  const span = night.dawn - night.dusk
  const progress = night.dark ? Math.min(100, Math.max(0, ((now - night.dusk) / span) * 100)) : 0
  const nightBar = {
    dusk: formatClock(night.dusk),
    dawn: formatClock(night.dawn),
    dark: night.dark,
    progress: progress.toFixed(1),
    status: night.dark
      ? `Sunrise in ${relativeLabel(night.dawn - now).replace(/^in /, '')}`
      : `Sunset in ${relativeLabel(night.dusk - now).replace(/^in /, '')}`,
    urgent: night.dark && (night.dawn - now) <= 3600000,
    real: night.real,
    // 0.6.0: this user's dawn warnings (a bell on the night bar)
    alerts: dawnAlertsOn(),
    alertsAvailable: dawnLeads().length > 0,
    shelter: night.dark && (night.dawn - now) <= 3600000 ? ((night.dawn - now) <= 600000 ? 'Get under cover now.' : 'Head for shelter.') : ''
  }

  // ---- tonight
  const tonight = tonightAgenda(events, now, night).map(item => ({
    ...eventRow(item.event, item.start, ctx),
    state: item.state
  }))
  const upcoming = comingUp(events, now, night, 14).map(g => ({
    label: g.date.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' }),
    items: g.items.map(i => eventRow(i.event, i.start, ctx))
  }))

  // ---- month
  const monthDate = new Date(browseYear, browseMonth - 1, 1)
  const daysInMonth = new Date(browseYear, browseMonth, 0).getDate()
  const firstWeekday = monthDate.getDay()
  const cells = []
  for (let i = 0; i < firstWeekday; i++) cells.push(null)
  for (let day = 1; day <= daysInMonth; day++) {
    const key = dateKey(browseYear, browseMonth, day)
    const count = events.filter(e => e.dateKey === key).length
    cells.push({
      day,
      key,
      isToday: browseYear === now.getFullYear() && browseMonth === (now.getMonth() + 1) && day === now.getDate(),
      hasEvents: count > 0,
      isSelected: key === selectedDateKey
    })
  }
  const selectedEvents = selectedDateKey
    ? events
      .filter(e => e.dateKey === selectedDateKey)
      .map(e => ({ e, start: eventStart(e) }))
      .sort((a, b) => (a.start?.getTime() ?? -Infinity) - (b.start?.getTime() ?? -Infinity))
      .map(({ e, start }) => eventRow(e, start, ctx))
    : []

  const remindOptions = [
    { value: '', label: 'No reminder' },
    ...REMIND_CHOICES.map(m => ({ value: `me:${m}`, label: `Remind me ${reminderLabel(m)}`, selected: m === 15 })),
    ...[15, 60].map(m => ({ value: `all:${m}`, label: `Remind everyone ${reminderLabel(m)}` }))
  ]

  return {
    isGM: game.user.isGM,
    running: state.running,
    stOpen,
    timeLabel: formatClock(now),
    dateLabel: formatDateFull(now),
    nightBar,
    isTonight: tab === 'tonight',
    isMonth: tab === 'month',
    tonight,
    upcoming,
    monthLabel: monthDate.toLocaleDateString([], { month: 'long', year: 'numeric' }),
    weekdayLabels: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
    cells,
    selectedDateKey,
    selectedLabel: selectedDateKey ? formatDateKeyLabel(selectedDateKey) : null,
    selectedEvents,
    remindOptions,
    ...fromDate(now)
  }
}

async function renderCalendarContent (contentEl) {
  injectStylesheet()
  const html = await foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/calendar-app.hbs`, buildView())
  const scroller = contentEl.closest('.vtm-phone-screen') ?? contentEl
  const scroll = scroller.scrollTop
  contentEl.innerHTML = html
  scroller.scrollTop = scroll
  wireCalendarListeners(contentEl)
}

/** Read the add-event form: { text, time, place, private, remind: {me|all, minutes} }. */
function readEventForm (form) {
  const data = new FormData(form)
  const text = (data.get('text') ?? '').toString().trim()
  const time = (data.get('time') ?? '').toString().trim()
  const place = (data.get('place') ?? '').toString().trim()
  const isPrivate = data.get('private') === 'on'
  const [who, mins] = (data.get('remind') ?? '').toString().split(':')
  const remind = who ? { who, minutes: Number(mins) } : null
  return { text, time, place, isPrivate, remind }
}

async function submitEvent (key, form) {
  const f = readEventForm(form)
  if (!f.text || !key) return
  const event = await addEvent(key, f.text, {
    time: f.time,
    place: f.place,
    private: f.isPrivate,
    remindAll: f.remind?.who === 'all' && !f.isPrivate ? f.remind.minutes : undefined
  })
  if (event && f.remind?.who === 'me') await setMyReminder(event, f.remind.minutes)
  game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('success')
}

function wireCalendarListeners (contentEl) {
  const rerender = () => renderCalendarContent(contentEl)
  const on = (sel, type, fn) => contentEl.querySelectorAll(sel).forEach(el => el.addEventListener(type, fn))

  on('[data-tab]', 'click', async (e) => {
    tab = e.currentTarget.dataset.tab
    await rerender()
  })

  on('[data-advance]', 'click', async (e) => {
    const [unit, amountStr] = e.currentTarget.dataset.advance.split(':')
    if (unit === 'sec') await advanceSeconds(Number(amountStr))
    else if (unit === 'sun') await advanceToSun(amountStr)
    else await advanceTime(unit, Number(amountStr))
    await rerender()
  })

  // 0.6.0: this user's dawn warnings on or off
  on('[data-action="dawn-alerts"]', 'click', async () => {
    await game.user.setFlag(MODULE_ID, 'dawnAlerts', !dawnAlertsOn())
    await rerender()
  })

  on('[data-action="toggle-running"]', 'click', async () => {
    await toggleRunning()
    await rerender()
  })

  on('.vcal-st', 'toggle', (e) => { stOpen = e.currentTarget.open })

  on('[data-action="prev-month"]', 'click', async () => {
    browseMonth -= 1
    if (browseMonth < 1) { browseMonth = 12; browseYear -= 1 }
    await rerender()
  })

  on('[data-action="next-month"]', 'click', async () => {
    browseMonth += 1
    if (browseMonth > 12) { browseMonth = 1; browseYear += 1 }
    await rerender()
  })

  on('[data-action="select-day"]', 'click', async (e) => {
    const key = e.currentTarget.dataset.key
    selectedDateKey = selectedDateKey === key ? null : key
    await rerender()
  })

  on('.vcal-add-tonight', 'submit', async (event) => {
    event.preventDefault()
    const form = event.currentTarget
    const night = getNight()
    const time = (new FormData(form).get('time') ?? '').toString()
    await submitEvent(tonightDateKeyFor(time, night), form)
    await rerender()
  })

  on('.vcal-add-day', 'submit', async (event) => {
    event.preventDefault()
    await submitEvent(selectedDateKey, event.currentTarget)
    await rerender()
  })

  on('[data-action="bell"]', 'click', async (e) => {
    const event = getEvents().find(ev => ev.id === e.currentTarget.dataset.id)
    if (!event) return
    await setMyReminder(event, nextReminder(reminderFor(event, myReminders())))
    game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('tap')
    await rerender()
  })

  on('[data-action="delete-event"]', 'click', async (e) => {
    await deleteEvent(e.currentTarget.dataset.id)
    await rerender()
  })

  on('.vcal-set-form', 'submit', async (event) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    await setExactDate({
      year: Number(data.get('year')),
      month: Number(data.get('month')),
      day: Number(data.get('day')),
      hour: Number(data.get('hour')),
      minute: Number(data.get('minute'))
    })
    await rerender()
  })
}

async function renderCalendarApp (contentEl, context = null) {
  const now = getCurrentDate()
  browseYear = now.getFullYear()
  browseMonth = now.getMonth() + 1
  selectedDateKey = null
  openContentEl = contentEl
  if (context?.params?.tab === 'month' || context?.params?.tab === 'tonight') tab = context.params.tab

  await renderCalendarContent(contentEl)
  startLiveClock()
}

// ------------------------------------------------------------------ hooks

Hooks.once('init', () => {
  Handlebars.registerPartial('vcalRow', ROW_PARTIAL)

  // 0.6.0: warnings before dawn on every player's phone (the Night hours are the phone's settings).
  game.settings.register(MODULE_ID, 'dawnWarnings', {
    name: 'Dawn warnings',
    hint: 'Phone alerts before the sun comes up (the Phone module\'s "Night hours: Dawn" setting). Players can mute theirs with the bell on the Calendar\'s night bar; a GM gets them only after turning that bell on.',
    scope: 'world',
    config: true,
    type: String,
    choices: { off: 'Off', 30: '30 minutes before', '60,30,10': '1 hour, 30 and 10 minutes before', '120,60,30,10': '2 hours, 1 hour, 30 and 10 minutes before' },
    default: '60,30,10',
    onChange: () => refreshOpenCalendarNow()
  })

  // Shared world state — only a GM can write it, every client reads the same value.
  game.settings.register(MODULE_ID, 'chronicleTime', {
    scope: 'world',
    config: false,
    type: Object,
    default: null,
    onChange: () => {
      phoneRef?.refreshClock()
      refreshOpenCalendarNow()
      checkReminders()
    }
  })

  // Exposed so other suite modules (e.g. Weather, for seasonal defaults; the
  // Chronicle Clock, for its time-step controls) can read and drive the
  // chronicle's date without depending on internals.
  game.modules.get(MODULE_ID).api = {
    getCurrentDate,
    advanceTime,
    advanceSeconds,
    advanceToHour,
    setExactDate,
    toggleRunning,
    isRunning: () => getState().running,
    formatTime,
    formatDateFull,
    formatDateShort,
    // 0.3.2: shared events ({ id, dateKey: 'Y-M-D', text, authorName }) for the phone's Up Next widget.
    // 0.4.0: only the ones this user may see; events may also carry time 'HH:MM', place, private, remindAll.
    getEvents,
    // 0.4.0
    advanceToSun,
    getNight,
    // 0.6.0: the Calendar sends the dawn warnings (the phone's own stay quiet while this is true)
    dawnWarnings: true,
    nightHours,
    getTonight: () => {
      const now = getCurrentDate()
      return tonightAgenda(getEvents(), now, getNight(now))
    },
    addEvent: (key, text, extra) => addEvent(key, text, extra),
    /** 0.6.1, GM: remove an event by id (the Co-Storyteller's Undo). */
    removeEvent: (id) => deleteEvent(id),
    /** 0.6.1: today's date key (Y-M-D) on the chronicle clock, and the key for a Date. */
    dateKey: (date = getCurrentDate()) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`,
    /** 0.6.1: the date key a time tonight falls on (after midnight = the next day). */
    tonightKey: (time = '') => tonightDateKeyFor(time, getNight(getCurrentDate()))
  }
})

Hooks.on('updateJournalEntry', (journal) => {
  if (journal.getFlag(MODULE_ID, EVENTS_STORE_MARKER)) refreshOpenCalendarNow()
})

Hooks.on('updateUser', (user, changes) => {
  if (user.id === game.user.id && foundry.utils.hasProperty(changes, `flags.${MODULE_ID}`)) refreshOpenCalendarNow()
})

// The Weather app's sun times feed the night bar; 0.6.0: so do the phone's Night hours.
Hooks.on('updateSetting', (setting) => {
  if (setting?.key === `${WEATHER_ID}.weatherState`) refreshOpenCalendarNow()
  if (setting?.key === 'vtm-chronicle-phone.sunriseTime' || setting?.key === 'vtm-chronicle-phone.sunsetTime') refreshOpenCalendarNow()
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone

  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-calendar-days',
    order: 30,
    color: '#2c2c2e',
    // Surfaces this app under "Chronicle Settings" in the GM Panel, since
    // it has GM-only controls (advancing/setting the date, pause/resume).
    adminAccess: true,
    render: renderCalendarApp,
    // Phone 0.32+: sideways layout in calendar.css (clock panel on the left, cards on the right).
    wide: true
  })

  phone.registerClockProvider(() => formatTime(getCurrentDate()))
  phone.registerDateProvider(() => formatDateShort(getCurrentDate()))

  if (game.user.isGM) ensureEventsJournal()

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Calendar' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
    return
  }
  // Reminders: every 15 seconds of real time, and whenever the GM moves the clock (onChange above).
  checkReminders()
  setInterval(checkReminders, 15000)
})

export { dateKeyOf }
