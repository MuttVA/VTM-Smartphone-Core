/**
 * VtM Chronicle Suite — Phone: Calendar
 *
 * Tracks the chronicle's own in-character date/time as shared world state —
 * deliberately independent of the real-world clock, since VtM isn't set
 * "now." Only the GM can set or advance it (world settings can only be
 * written by a GM anyway); every connected player sees the same value, and
 * it drives the phone's status bar clock via registerClockProvider().
 */

const MODULE_ID = 'vtm-chronicle-phone-calendar'

let phoneRef = null

function getChronicleTime () {
  const saved = game.settings.get(MODULE_ID, 'chronicleTime')
  if (saved) return saved
  // First run: seed from the real current date/time as a sane starting point.
  const now = new Date()
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes()
  }
}

async function setChronicleTime (partial) {
  if (!game.user.isGM) return
  const updated = { ...getChronicleTime(), ...partial }
  await game.settings.set(MODULE_ID, 'chronicleTime', updated)
}

function toDate (time) {
  return new Date(time.year, time.month - 1, time.day, time.hour, time.minute)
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

async function advanceTime (unit, amount) {
  const date = toDate(getChronicleTime())
  if (unit === 'hour') date.setHours(date.getHours() + amount)
  else if (unit === 'day') date.setDate(date.getDate() + amount)
  else if (unit === 'week') date.setDate(date.getDate() + (amount * 7))
  await setChronicleTime(fromDate(date))
}

function formatTime (time) {
  return toDate(time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function formatDate (time) {
  return toDate(time).toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
}

async function renderCalendarApp (contentEl) {
  const time = getChronicleTime()

  const html = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/calendar-app.hbs`,
    {
      isGM: game.user.isGM,
      dateLabel: formatDate(time),
      timeLabel: formatTime(time),
      ...time
    }
  )
  contentEl.innerHTML = html

  if (!game.user.isGM) return

  contentEl.querySelectorAll('[data-advance]').forEach(button => {
    button.addEventListener('click', async () => {
      const [unit, amountStr] = button.dataset.advance.split(':')
      await advanceTime(unit, Number(amountStr))
      await renderCalendarApp(contentEl)
    })
  })

  const form = contentEl.querySelector('.vtm-calendar-form')
  form?.addEventListener('submit', async (event) => {
    event.preventDefault()
    const data = new FormData(form)
    await setChronicleTime({
      year: Number(data.get('year')),
      month: Number(data.get('month')),
      day: Number(data.get('day')),
      hour: Number(data.get('hour')),
      minute: Number(data.get('minute'))
    })
    await renderCalendarApp(contentEl)
  })
}

Hooks.once('init', () => {
  // Shared world state — only a GM can write it, every client reads the same value.
  game.settings.register(MODULE_ID, 'chronicleTime', {
    scope: 'world',
    config: false,
    type: Object,
    default: null,
    onChange: () => phoneRef?.refreshClock()
  })
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  phoneRef = phone

  phone.registerApp({
    id: MODULE_ID,
    label: `${MODULE_ID}.AppLabel`,
    icon: 'fa-solid fa-calendar-days',
    order: 30,
    render: renderCalendarApp
  })

  phone.registerClockProvider(() => formatTime(getChronicleTime()))

  game.modules.get('vtm-chronicle-core')?.api?.registerModule(MODULE_ID, { title: 'Phone: Calendar' })
  console.log(`${MODULE_ID} | Registered with the phone`)
})

Hooks.once('ready', () => {
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})
