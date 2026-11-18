/**
 * VtM Chronicle Suite — Phone: Calendar
 *
 * Tracks the chronicle's own in-character date/time as shared world state —
 * deliberately independent of the real-world clock. Time ticks forward on
 * its own (like a real clock) once the GM sets it running, anchored to a
 * chronicle date rather than the real date; the GM can pause it (e.g.
 * between sessions) so it doesn't silently run away in the background.
 *
 * Also provides a month-grid calendar where anyone can add events to a
 * date. Events live as a flag on a dedicated JournalEntry (created once by
 * a GM) rather than a world setting, because Journal permissions — unlike
 * settings — can be opened up so players can write to it directly.
 */

const MODULE_ID = 'vtm-chronicle-phone-calendar'
const EVENTS_STORE_MARKER = 'isEventStore'

let phoneRef = null
let browseYear = null
let browseMonth = null // 1-12
let selectedDateKey = null
let openContentEl = null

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

async function toggleRunning () {
  const state = getState()
  // Re-anchor to "now" first so pausing/resuming never causes a jump.
  await setState({ anchor: fromDate(getCurrentDate()), anchorReal: Date.now(), running: !state.running })
}

function formatTime (date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }).replace(/\s?[AP]M$/i, '')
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

// ----------------------------------------------------------------- events

function dateKey (year, month, day) {
  return `${year}-${month}-${day}`
}

function parseDateKey (key) {
  const [year, month, day] = key.split('-').map(Number)
  return { year, month, day }
}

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

function getEvents () {
  return findEventsJournal()?.getFlag(MODULE_ID, 'events') ?? []
}

async function addEvent (key, text) {
  const journal = await ensureEventsJournal()
  if (!journal) {
    ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.NoStoreYet`))
    return
  }
  const events = journal.getFlag(MODULE_ID, 'events') ?? []
  await journal.setFlag(MODULE_ID, 'events', [
    ...events,
    { id: foundry.utils.randomID(), dateKey: key, text, authorId: game.user.id, authorName: game.user.name }
  ])
}

async function deleteEvent (id) {
  const journal = findEventsJournal()
  if (!journal) return
  const events = journal.getFlag(MODULE_ID, 'events') ?? []
  const event = events.find(e => e.id === id)
  if (!event || (event.authorId !== game.user.id && !game.user.isGM)) return
  await journal.setFlag(MODULE_ID, 'events', events.filter(e => e.id !== id))
}

// ------------------------------------------------------------- rendering

function refreshOpenCalendarNow () {
  if (openContentEl?.isConnected) renderCalendarContent(openContentEl)
}

function startLiveClock (contentEl) {
  const tick = () => {
    if (!contentEl.isConnected) return // view was navigated away from — stop ticking
    const now = getCurrentDate()
    const timeEl = contentEl.querySelector('.vtm-calendar-time')
    const dateEl = contentEl.querySelector('.vtm-calendar-date')
    if (timeEl) timeEl.textContent = formatTime(now)
    if (dateEl) dateEl.textContent = formatDateFull(now)
    setTimeout(tick, 15000)
  }
  setTimeout(tick, 15000)
}

async function renderCalendarContent (contentEl) {
  const now = getCurrentDate()
  const state = getState()
  const events = getEvents()

  const monthDate = new Date(browseYear, browseMonth - 1, 1)
  const daysInMonth = new Date(browseYear, browseMonth, 0).getDate()
  const firstWeekday = monthDate.getDay()

  const cells = []
  for (let i = 0; i < firstWeekday; i++) cells.push(null)
  for (let day = 1; day <= daysInMonth; day++) {
    const key = dateKey(browseYear, browseMonth, day)
    cells.push({
      day,
      key,
      isToday: browseYear === now.getFullYear() && browseMonth === (now.getMonth() + 1) && day === now.getDate(),
      hasEvents: events.some(e => e.dateKey === key),
      isSelected: key === selectedDateKey
    })
  }

  const selectedEvents = selectedDateKey
    ? events
      .filter(e => e.dateKey === selectedDateKey)
      .map(e => ({ ...e, canDelete: e.authorId === game.user.id || game.user.isGM }))
    : []

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/calendar-app.hbs`,
    {
      isGM: game.user.isGM,
      running: state.running,
      timeLabel: formatTime(now),
      dateLabel: formatDateFull(now),
      monthLabel: monthDate.toLocaleDateString([], { month: 'long', year: 'numeric' }),
      weekdayLabels: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
      cells,
      selectedDateKey,
      selectedLabel: selectedDateKey ? formatDateKeyLabel(selectedDateKey) : null,
      selectedEvents,
      ...fromDate(now)
    }
  )
  contentEl.innerHTML = html
  wireCalendarListeners(contentEl)
}

function wireCalendarListeners (contentEl) {
  contentEl.querySelectorAll('[data-advance]').forEach(button => {
    button.addEventListener('click', async () => {
      const [unit, amountStr] = button.dataset.advance.split(':')
      await advanceTime(unit, Number(amountStr))
      await renderCalendarContent(contentEl)
    })
  })

  contentEl.querySelector('[data-action="toggle-running"]')?.addEventListener('click', async () => {
    await toggleRunning()
    await renderCalendarContent(contentEl)
  })

  contentEl.querySelector('[data-action="prev-month"]')?.addEventListener('click', async () => {
    browseMonth -= 1
    if (browseMonth < 1) { browseMonth = 12; browseYear -= 1 }
    await renderCalendarContent(contentEl)
  })

  contentEl.querySelector('[data-action="next-month"]')?.addEventListener('click', async () => {
    browseMonth += 1
    if (browseMonth > 12) { browseMonth = 1; browseYear += 1 }
    await renderCalendarContent(contentEl)
  })

  contentEl.querySelectorAll('[data-action="select-day"]').forEach(cell => {
    cell.addEventListener('click', async () => {
      const key = cell.dataset.key
      selectedDateKey = selectedDateKey === key ? null : key
      await renderCalendarContent(contentEl)
    })
  })

  const eventForm = contentEl.querySelector('.vtm-calendar-event-form')
  eventForm?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(eventForm)
    const text = (data.get('text') ?? '').toString().trim()
    if (!text || !selectedDateKey) return
    await addEvent(selectedDateKey, text)
    await renderCalendarContent(contentEl)
  })

  contentEl.querySelectorAll('[data-action="delete-event"]').forEach(button => {
    button.addEventListener('click', async (event) => {
      await deleteEvent(event.currentTarget.dataset.id)
      await renderCalendarContent(contentEl)
    })
  })

  const setForm = contentEl.querySelector('.vtm-calendar-set-form')
  setForm?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(setForm)
    await setExactDate({
      year: Number(data.get('year')),
      month: Number(data.get('month')),
      day: Number(data.get('day')),
      hour: Number(data.get('hour')),
      minute: Number(data.get('minute'))
    })
    await renderCalendarContent(contentEl)
  })
}

async function renderCalendarApp (contentEl) {
  const now = getCurrentDate()
  browseYear = now.getFullYear()
  browseMonth = now.getMonth() + 1
  selectedDateKey = null
  openContentEl = contentEl

  await renderCalendarContent(contentEl)
  startLiveClock(contentEl)
}

// ------------------------------------------------------------------ hooks

Hooks.once('init', () => {
  // Shared world state — only a GM can write it, every client reads the same value.
  game.settings.register(MODULE_ID, 'chronicleTime', {
    scope: 'world',
    config: false,
    type: Object,
    default: null,
    onChange: () => {
      phoneRef?.refreshClock()
      refreshOpenCalendarNow()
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
    getEvents
  }
})

Hooks.on('updateJournalEntry', (journal) => {
  if (journal.getFlag(MODULE_ID, EVENTS_STORE_MARKER)) refreshOpenCalendarNow()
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
    render: renderCalendarApp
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
  }
})
