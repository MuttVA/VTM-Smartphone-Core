/**
 * VtM Chronicle Suite — Phone: built-in Clock app (0.27).
 *
 * Alarms run on the phone's own time (chronicle time when the Calendar
 * module drives it), so "wake me at dusk" means the chronicle's dusk.
 * Timer and Stopwatch run on real time, since they're for the table. The
 * Sunrise tab counts down to dawn, which matters a great deal to vampires.
 */

import { esc } from './system-ui.js'
import { L, CLOCK_APP_ID, durationLabel } from './widgets.js'

const MODULE_ID = 'vtm-chronicle-phone'
const tabs = new WeakMap()
const TIMER_PRESETS = [1, 3, 5, 10, 15, 30]

/** Client-side stopwatch/timer state (real time, per player). */
const state = { timerEndsAt: null, timerFor: 0, swStart: null, swElapsed: 0, laps: [] }

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  const identityOf = (context) => context.isNpcPhone ? context.actor : context.user

  const fmt = (ms, withTenths = false) => {
    const total = Math.max(0, ms)
    const h = Math.floor(total / 3600000)
    const m = Math.floor((total % 3600000) / 60000)
    const s = Math.floor((total % 60000) / 1000)
    const t = Math.floor((total % 1000) / 100)
    const base = `${h ? `${h}:${String(m).padStart(2, '0')}` : String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    return withTenths ? `${base}.${t}` : base
  }

  function finishTimer () {
    state.timerEndsAt = null
    phone.clearActivity('timer')
    game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('alert')
    phone.pushNotification({ title: L('clock.TimerDone', 'Timer done'), body: durationLabel(state.timerFor), icon: 'fa-solid fa-hourglass-end', appId: CLOCK_APP_ID })
    phone.buzz('alarm')
  }
  let timerCheck = null
  function startTimer (minutes) {
    state.timerFor = minutes * 60000
    state.timerEndsAt = Date.now() + state.timerFor
    phone.setActivity('timer', { icon: 'fa-solid fa-hourglass-half', label: L('clock.Timer', 'Timer'), color: '#ff9f0a', endsAt: state.timerEndsAt, appId: CLOCK_APP_ID, params: { tab: 'timer' } })
    clearInterval(timerCheck)
    timerCheck = setInterval(() => {
      if (!state.timerEndsAt) { clearInterval(timerCheck); return }
      if (Date.now() >= state.timerEndsAt) { clearInterval(timerCheck); finishTimer() }
    }, 500)
  }
  function cancelTimer () {
    state.timerEndsAt = null
    clearInterval(timerCheck)
    phone.clearActivity('timer')
  }

  async function render (contentEl, context) {
    if (context.params?.tab && !tabs.has(contentEl)) tabs.set(contentEl, context.params.tab)
    const tab = tabs.get(contentEl) ?? 'alarms'
    const identity = identityOf(context)
    const tabBtn = (id, icon, label) => `<button type="button" class="vtm-clock-tab ${tab === id ? 'is-active' : ''}" data-tab="${id}"><i class="${icon}"></i><span>${esc(label)}</span></button>`
    let body = ''
    if (tab === 'alarms') {
      const alarms = phone.getAlarms(identity).slice().sort((a, b) => a.time.localeCompare(b.time))
      body = `
        <div class="vtm-clock-head"><span>${esc(L('clock.Alarms', 'Alarms'))}</span>
          <button type="button" class="vtm-clock-btn" data-act="add-alarm" title="${esc(L('clock.AddAlarm', 'Add alarm'))}"><i class="fa-solid fa-plus"></i></button></div>
        <form class="vtm-clock-new hidden">
          <input type="time" name="time" value="18:30" required>
          <input type="text" name="label" placeholder="${esc(L('clock.Label', 'Label'))}" maxlength="40">
          <label class="vtm-clock-once"><input type="checkbox" name="once"> ${esc(L('clock.Once', 'Once'))}</label>
          <button type="submit" class="vtm-clock-btn">${esc(L('clock.Save', 'Save'))}</button>
        </form>
        <div class="vtm-clock-list">
          ${alarms.map(a => `
            <div class="vtm-clock-alarm ${a.on ? '' : 'is-off'}" data-id="${esc(a.id)}">
              <div><div class="vtm-clock-alarm-time">${esc(a.time)}</div><div class="vtm-clock-alarm-label">${esc(a.label || L('clock.Alarm', 'Alarm'))}${a.once ? ` · ${esc(L('clock.Once', 'Once'))}` : ''}</div></div>
              <button type="button" class="vtm-clock-del" data-act="delete" title="${esc(L('clock.Delete', 'Delete'))}"><i class="fa-solid fa-trash"></i></button>
              <button type="button" class="vtm-clock-switch ${a.on ? 'is-on' : ''}" data-act="toggle" role="switch" aria-checked="${a.on}"><span></span></button>
            </div>`).join('') || `<p class="vtm-phone-empty">${esc(L('clock.NoAlarms', 'No alarms. They go off on the chronicle clock.'))}</p>`}
        </div>`
    } else if (tab === 'sunrise') {
      const now = phone.now()
      const sunrise = phone.nextSunrise(now)
      const sunset = phone.nextSunset(now)
      const night = sunset > sunrise
      const left = (night ? sunrise : sunset) - now
      body = `
        <div class="vtm-clock-sun ${night ? 'is-night' : 'is-day'} ${night && left < 3600000 ? 'is-urgent' : ''}">
          <i class="fa-solid ${night ? 'fa-sun' : 'fa-moon'}"></i>
          <div class="vtm-clock-sun-label">${esc(night ? L('clock.SunriseIn2', 'Sunrise in') : L('clock.SunsetIn', 'Sunset in'))}</div>
          <div class="vtm-clock-sun-count">${esc(durationLabel(left))}</div>
          <div class="vtm-clock-sun-at">${esc(L('clock.At', 'at'))} ${esc((night ? sunrise : sunset).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</div>
          <div class="vtm-clock-sun-note">${esc(night ? L('clock.NightNote', 'Find shelter before then.') : L('clock.DayNote', 'The night begins at sunset.'))}</div>
        </div>`
    } else if (tab === 'timer') {
      const running = !!state.timerEndsAt
      body = `
        <div class="vtm-clock-big" data-live="timer">${fmt(running ? state.timerEndsAt - Date.now() : 0)}</div>
        ${running
          ? `<div class="vtm-clock-row"><button type="button" class="vtm-clock-btn is-danger" data-act="cancel-timer">${esc(L('clock.Cancel', 'Cancel'))}</button></div>`
          : `<div class="vtm-clock-presets">${TIMER_PRESETS.map(m => `<button type="button" class="vtm-clock-btn" data-act="start-timer" data-min="${m}">${m} ${esc(L('clock.Min', 'min'))}</button>`).join('')}</div>`}`
    } else {
      const running = state.swStart !== null
      const elapsed = state.swElapsed + (running ? Date.now() - state.swStart : 0)
      body = `
        <div class="vtm-clock-big" data-live="stopwatch">${fmt(elapsed, true)}</div>
        <div class="vtm-clock-row">
          <button type="button" class="vtm-clock-btn" data-act="${running ? 'lap' : 'reset'}">${esc(running ? L('clock.Lap', 'Lap') : L('clock.Reset', 'Reset'))}</button>
          <button type="button" class="vtm-clock-btn ${running ? 'is-danger' : 'is-go'}" data-act="${running ? 'stop' : 'start'}">${esc(running ? L('clock.Stop', 'Stop') : L('clock.Start', 'Start'))}</button>
        </div>
        <div class="vtm-clock-laps">${state.laps.map((ms, i) => `<div><span>${esc(L('clock.Lap', 'Lap'))} ${state.laps.length - i}</span><span>${fmt(ms, true)}</span></div>`).join('')}</div>`
    }
    contentEl.innerHTML = `
      <div class="vtm-clock-app">
        <div class="vtm-clock-body">${body}</div>
        <div class="vtm-clock-tabs">
          ${tabBtn('alarms', 'fa-solid fa-bell', L('clock.Alarms', 'Alarms'))}
          ${tabBtn('sunrise', 'fa-solid fa-sun', L('clock.Sunrise', 'Sunrise'))}
          ${tabBtn('timer', 'fa-solid fa-hourglass-half', L('clock.Timer', 'Timer'))}
          ${tabBtn('stopwatch', 'fa-solid fa-stopwatch', L('clock.Stopwatch', 'Stopwatch'))}
        </div>
      </div>`
    wire(contentEl, context, identity)

    // Live numbers for Timer and Stopwatch.
    clearInterval(contentEl._vtmClockTimer)
    if (tab === 'timer' || tab === 'stopwatch' || tab === 'sunrise') {
      contentEl._vtmClockTimer = setInterval(() => {
        const live = contentEl.querySelector('[data-live]')
        if (!contentEl.isConnected || (!live && tab !== 'sunrise')) { clearInterval(contentEl._vtmClockTimer); return }
        if (tab === 'timer') {
          if (!state.timerEndsAt) { clearInterval(contentEl._vtmClockTimer); render(contentEl, context); return }
          live.textContent = fmt(state.timerEndsAt - Date.now())
        } else if (tab === 'stopwatch') {
          live.textContent = fmt(state.swElapsed + (state.swStart !== null ? Date.now() - state.swStart : 0), true)
        } else if (Date.now() % 30000 < 1000) {
          render(contentEl, context)
        }
      }, tab === 'stopwatch' ? 100 : 1000)
    }
  }

  function wire (contentEl, context, identity) {
    contentEl.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => { tabs.set(contentEl, btn.dataset.tab); render(contentEl, context) }))
    const form = contentEl.querySelector('.vtm-clock-new')
    contentEl.querySelector('[data-act="add-alarm"]')?.addEventListener('click', () => form?.classList.toggle('hidden'))
    form?.addEventListener('submit', async (event) => {
      event.preventDefault()
      const data = new FormData(form)
      const alarms = phone.getAlarms(identity)
      alarms.push({ id: foundry.utils.randomID(), time: String(data.get('time') || '07:00'), label: String(data.get('label') || '').trim(), once: !!data.get('once'), on: true })
      await phone.setAlarms(identity, alarms)
      render(contentEl, context)
    })
    contentEl.querySelectorAll('.vtm-clock-alarm').forEach(row => {
      row.querySelector('[data-act="toggle"]')?.addEventListener('click', async () => {
        const alarms = phone.getAlarms(identity).map(a => a.id === row.dataset.id ? { ...a, on: !a.on, snoozeUntil: null } : a)
        await phone.setAlarms(identity, alarms)
        render(contentEl, context)
      })
      row.querySelector('[data-act="delete"]')?.addEventListener('click', async () => {
        await phone.setAlarms(identity, phone.getAlarms(identity).filter(a => a.id !== row.dataset.id))
        render(contentEl, context)
      })
    })
    contentEl.querySelectorAll('[data-act="start-timer"]').forEach(btn => btn.addEventListener('click', () => { startTimer(Number(btn.dataset.min)); render(contentEl, context) }))
    contentEl.querySelector('[data-act="cancel-timer"]')?.addEventListener('click', () => { cancelTimer(); render(contentEl, context) })
    contentEl.querySelector('[data-act="start"]')?.addEventListener('click', () => { state.swStart = Date.now(); render(contentEl, context) })
    contentEl.querySelector('[data-act="stop"]')?.addEventListener('click', () => { state.swElapsed += Date.now() - state.swStart; state.swStart = null; render(contentEl, context) })
    contentEl.querySelector('[data-act="lap"]')?.addEventListener('click', () => { state.laps.unshift(state.swElapsed + Date.now() - state.swStart); render(contentEl, context) })
    contentEl.querySelector('[data-act="reset"]')?.addEventListener('click', () => { state.swElapsed = 0; state.laps = []; render(contentEl, context) })
  }

  phone.registerApp({
    id: CLOCK_APP_ID,
    label: `${MODULE_ID}.clock.AppLabel`,
    icon: 'fa-solid fa-clock',
    order: 38,
    wide: true, // Phone 0.32: own sideways layout (styles/wide.css)
    color: '#1c1c1e',
    render
  })
})
