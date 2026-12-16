/**
 * Lifestyle: what's drawn on the phone.
 *
 *   renderPlan()   one character's bills: the player's own app, an NPC phone, or the Storyteller
 *                  looking at a character (with the Storyteller's extras)
 *   renderList()   the Storyteller's own phone: every character's cost of living at a glance
 *
 * Screens live in `state.screen`: 'home' | 'edit' (state.billId, or null for a new bill) | 'list'.
 */

import {
  KINDS, GROUPS, EVERY, FROM, kindOf, sortBills, statusOf, dueLabel, shortDate, monthly, monthlyTotal,
  homeBill, firstDue, normKey, packageFor, parseKey, daysBetween, ordinal
} from './rules.js'
import {
  MODULE_ID, getPlan, todayKey, usingCalendar, upsertBill, removeBill, payNow, applyPackage, forgive,
  runAll, runActor, bankReady, bankSummary, openBank, planFacts, newId, nextPayday, payOf, payIsOwn, setPay, paydayDay, setPaydayDay
} from './store.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const USD0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
const money = (n) => USD.format(Number(n) || 0)
const money0 = (n) => USD0.format(Number(n) || 0)

function resourcesDots (actor) {
  const items = (actor?.items?.contents ?? actor?.items ?? []).filter(i => i.type === 'feature' && i.system?.featuretype === 'background' && /resources/i.test(i.name ?? ''))
  return items.length ? Math.max(0, Math.min(5, Math.max(...items.map(i => Number(i.system?.points) || 0)))) : 0
}

function toast (msg, kind = 'info') {
  try { ui.notifications?.[kind]?.(msg) } catch { /* tests */ }
}

const STATUS_WORDS = {
  paid: 'Paid', covered: 'Paid (topped up from Savings)', caughtUp: 'Caught up', missed: 'Missed', due: 'Due', declined: 'Declined', forgiven: 'Forgiven', skipped: 'Skipped'
}

/* ------------------------------------------------------------------ pieces */

function billRow (b, today) {
  const k = kindOf(b.kind)
  const st = statusOf(b, today)
  const sub = b.owed > 0
    ? `<span class="lsy-bad">${esc(money(b.owed))} overdue</span>`
    : b.paused ? 'Paused' : `${esc(dueLabel(b.nextDue, today))} · ${b.autopay ? `Autopay from ${esc(FROM[b.from])}` : 'You pay'}`
  return `<li><button type="button" class="lsy-bill is-${st}" data-act="open" data-id="${esc(b.id)}">
    <span class="lsy-ico" aria-hidden="true"><i class="${esc(k.icon)}"></i></span>
    <span class="lsy-bill-main">
      <span class="lsy-bill-name">${esc(b.name)}${b.locked ? ' <i class="fa-solid fa-lock lsy-lock" title="Set by the Storyteller"></i>' : ''}</span>
      <span class="lsy-bill-sub">${esc(b.payee || k.label)}</span>
      <span class="lsy-bill-sub">${sub}</span>
    </span>
    <span class="lsy-bill-amt">${esc(money(b.amount))}<small>${b.every === 'week' ? '/wk' : b.every === 'year' ? '/yr' : '/mo'}</small></span>
  </button></li>`
}

function logRow (e, today) {
  const k = kindOf(e.kind)
  const bad = e.status === 'missed' || e.status === 'declined' || e.status === 'due'
  return `<li class="lsy-log ${bad ? 'is-bad' : ''}">
    <span class="lsy-ico sm" aria-hidden="true"><i class="${esc(k.icon)}"></i></span>
    <span class="lsy-bill-main">
      <span class="lsy-bill-name">${esc(e.name)}</span>
      <span class="lsy-bill-sub">${esc(STATUS_WORDS[e.status] ?? e.status)}${e.detail ? ` · ${esc(e.detail)}` : ''} · ${esc(shortDate(e.date, today))}</span>
    </span>
    <span class="lsy-log-amt">${e.amount ? esc(money(e.amount)) : ''}</span>
  </li>`
}

function header (title, { back = false, add = false } = {}) {
  return `<header class="lsy-top">
    ${back ? '<button type="button" class="lsy-iconbtn" data-act="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button>' : '<span class="lsy-mark" aria-hidden="true"><i class="fa-solid fa-house-chimney-user"></i></span>'}
    <h2 class="lsy-title">${esc(title)}</h2>
    ${add ? '<button type="button" class="lsy-iconbtn" data-act="add" aria-label="Add a bill"><i class="fa-solid fa-plus"></i></button>' : '<span class="lsy-iconbtn-space"></span>'}
  </header>`
}

/* ------------------------------------------------------------------ home */

function homeHtml (actor, state, ctx) {
  const today = todayKey()
  const plan = getPlan(actor, today)
  const bills = sortBills(plan.bills)
  const home = homeBill(plan)
  const total = monthlyTotal(plan)
  const owed = bills.filter(b => b.owed > 0)
  const next = bills.find(b => !b.paused && !(b.owed > 0))
  const acct = bankSummary(actor)
  const groups = {}
  for (const b of bills) (groups[kindOf(b.kind).group] ??= []).push(b)

  const gmBits = ctx.gm
    ? (() => {
        const dots = resourcesDots(actor)
        const pkg = packageFor(dots)
        const pkgTotal = pkg.bills.reduce((s, b) => s + monthly(b), 0)
        return `<section class="lsy-card lsy-st">
          <div class="lsy-st-head"><i class="fa-solid fa-crown"></i> Storyteller</div>
          <p class="lsy-st-text">Resources ${dots}: <b>${esc(pkg.title)}</b>, about ${esc(money0(pkgTotal))} a month. ${esc(pkg.blurb)}</p>
          ${payOf(actor) === null ? '' : `<div class="lsy-pay">
            <label class="lsy-pay-label" for="lsy-pay-${esc(actor.id)}">Monthly pay</label>
            <div class="lsy-pay-row">
              <input id="lsy-pay-${esc(actor.id)}" name="pay" inputmode="decimal" value="${payIsOwn(actor) ? esc(String(payOf(actor))) : ''}" placeholder="${esc(money0(payOf(actor)))} (Resources ${dots})">
              <button type="button" class="lsy-btn sm" data-act="savePay">Save</button>
            </div>
            <p class="lsy-dim">What payday puts in their checking. Empty: the Bank's money table for their Resources; 0: no pay.</p>
          </div>`}
          <div class="lsy-row-btns">
            <button type="button" class="lsy-btn" data-act="package">${plan.bills.length ? 'Replace with this set' : 'Start with this set'}</button>
            <button type="button" class="lsy-btn ghost" data-act="runOne"><i class="fa-solid fa-rotate"></i> Draw due bills now</button>
            ${owed.length ? '<button type="button" class="lsy-btn ghost" data-act="forgiveAll">Forgive what\'s owed</button>' : ''}
          </div>
        </section>`
      })()
    : ''

  const hero = `<section class="lsy-card lsy-hero">
    <div class="lsy-eyebrow">Cost of living</div>
    <div class="lsy-hero-amt">${esc(money0(total))}<small>/month</small></div>
    <div class="lsy-hero-sub">${home ? `<i class="${esc(kindOf(home.kind).icon)}"></i> ${esc(home.payee || home.name)}` : 'No home on file'}</div>
    ${next ? `<div class="lsy-next"><span>Next up</span><b>${esc(next.name)}, ${esc(money(next.amount))}</b><em>${esc(dueLabel(next.nextDue, today))}</em></div>` : ''}
    ${nextPayday(today) ? `<div class="lsy-next"><span>Payday</span><b>${esc(shortDate(nextPayday(today)))}</b><em>${(() => { const n = daysBetween(today, nextPayday(today)); const p = payOf(actor); return (n === 1 ? 'tomorrow' : `in ${n} days`) + (p > 0 ? ` · ${money0(p)}` : '') })()}</em></div>` : ''}
    ${acct && acct.style !== 'ledger'
      ? `<button type="button" class="lsy-bank" data-act="bank"><span><i class="fa-solid fa-building-columns"></i> Checking <b>${esc(acct.balanceText)}</b></span><span>Savings <b>${esc(acct.savingsText)}</b></span><i class="fa-solid fa-chevron-right"></i></button>`
      : acct ? `<button type="button" class="lsy-bank" data-act="bank"><span><i class="fa-solid fa-book"></i> Cash on hand <b>${esc(acct.balanceText)}</b></span><i class="fa-solid fa-chevron-right"></i></button>` : ''}
  </section>`

  const behind = owed.length
    ? `<section class="lsy-card lsy-alert">
        <div class="lsy-alert-head"><i class="fa-solid fa-triangle-exclamation"></i> You're behind</div>
        <ul class="lsy-list">${owed.map(b => `<li class="lsy-owed"><span>${esc(b.name)}<small>${esc(b.payee)}</small></span><b>${esc(money(b.owed))}</b><button type="button" class="lsy-btn sm" data-act="pay" data-id="${esc(b.id)}">Pay now</button></li>`).join('')}</ul>
      </section>`
    : ''

  const list = bills.length
    ? Object.entries(GROUPS).filter(([g]) => groups[g]?.length).map(([g, label]) => `<section class="lsy-group">
        <div class="lsy-group-head"><span>${esc(label)}</span><span>${esc(money0(groups[g].filter(b => !b.paused).reduce((s, b) => s + monthly(b), 0)))}/mo</span></div>
        <ul class="lsy-list">${groups[g].map(b => billRow(b, today)).join('')}</ul>
      </section>`).join('')
    : `<section class="lsy-card lsy-empty"><i class="fa-solid fa-couch"></i><p>No bills yet.</p><p class="lsy-dim">Add rent, a car payment, a phone plan... and they'll be paid from the Bank when they're due.</p><button type="button" class="lsy-btn" data-act="add">Add a bill</button></section>`

  const log = plan.log.length
    ? `<section class="lsy-group"><div class="lsy-group-head"><span>Recent payments</span></div><ul class="lsy-list">${plan.log.slice(0, 25).map(e => logRow(e, today)).join('')}</ul></section>`
    : ''

  const foot = `<p class="lsy-foot">${usingCalendar() ? 'Today' : 'Today (no Calendar, real date)'}: ${esc(shortDate(today))}, ${esc(parseKey(today)?.y)}${bankReady() ? '' : ' · <span class="lsy-bad">Bank app not found: bills can\'t be paid</span>'}</p>`

  return `${header(ctx.gm ? actor.name : 'Lifestyle', { back: !!ctx.gm, add: true })}
    <div class="lsy-body">
      <div class="lsy-col lsy-col-a">${gmBits}${hero}${behind}</div>
      <div class="lsy-col lsy-col-b">${list}${log}${foot}</div>
    </div>`
}

/* ------------------------------------------------------------------ edit */

function editHtml (actor, state, ctx) {
  const today = todayKey()
  const plan = getPlan(actor, today)
  const existing = state.billId ? plan.bills.find(b => b.id === state.billId) : null
  const kind = state.draftKind ?? existing?.kind ?? 'rent'
  const b = existing ?? { kind, name: '', payee: '', amount: '', every: 'month', nextDue: firstDue(today, 'month', 1), autopay: true, from: 'checking', note: '' }
  const readOnly = !!existing?.locked && !ctx.gm
  const dis = readOnly ? 'disabled' : ''
  const opt = (obj, val) => Object.entries(obj).map(([k, v]) => `<option value="${esc(k)}" ${k === val ? 'selected' : ''}>${esc(typeof v === 'string' ? v : v.label)}</option>`).join('')
  const late = plan.log.filter(e => e.billId === existing?.id).slice(0, 6)
  return `${header(existing ? existing.name : 'New bill', { back: true })}
    <div class="lsy-body lsy-edit">
      ${existing?.owed > 0 ? `<section class="lsy-card lsy-alert"><div class="lsy-alert-head"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(money(existing.owed))} overdue</div><p class="lsy-dim">${existing.missed} payment${existing.missed === 1 ? '' : 's'} missed, late fees included.</p><button type="button" class="lsy-btn" data-act="pay" data-id="${esc(existing.id)}">Pay ${esc(money(existing.owed))} now</button></section>` : ''}
      ${readOnly ? '<p class="lsy-note"><i class="fa-solid fa-lock"></i> This one is set for you. You can pay it, not change it.</p>' : ''}
      <form class="lsy-form" autocomplete="off">
        <label class="lsy-field"><span>What for</span><select name="kind" ${dis}>${opt(KINDS, kind)}</select></label>
        <label class="lsy-field"><span>Name</span><input name="name" type="text" maxlength="60" value="${esc(b.name)}" placeholder="${esc(kindOf(kind).label)}" ${dis}></label>
        <label class="lsy-field"><span>Paid to</span><input name="payee" type="text" maxlength="80" value="${esc(b.payee)}" placeholder="Landlord, lender, company..." ${dis}></label>
        <div class="lsy-pair">
          <label class="lsy-field"><span>Amount</span><input name="amount" type="text" inputmode="decimal" value="${esc(b.amount === '' ? '' : b.amount)}" placeholder="$0.00" ${dis}></label>
          <label class="lsy-field"><span>How often</span><select name="every" ${dis}>${opt(EVERY, b.every)}</select></label>
        </div>
        <div class="lsy-pair">
          <label class="lsy-field"><span>Next due</span><input name="nextDue" type="date" value="${esc(b.nextDue)}" ${dis}></label>
          <label class="lsy-field"><span>Pay from</span><select name="from" ${dis}>${opt(FROM, b.from)}</select></label>
        </div>
        <label class="lsy-switch"><input name="autopay" type="checkbox" ${b.autopay ? 'checked' : ''} ${dis}><span>Autopay on the due date</span></label>
        ${ctx.gm ? `<label class="lsy-switch"><input name="locked" type="checkbox" ${b.locked ? 'checked' : ''}><span>Locked: the player can pay it but not change or cancel it</span></label>` : ''}
        <label class="lsy-field"><span>Note</span><input name="note" type="text" maxlength="140" value="${esc(b.note)}" placeholder="Optional" ${dis}></label>
        ${readOnly ? '' : `<div class="lsy-row-btns">
          <button type="submit" class="lsy-btn">${existing ? 'Save' : 'Add bill'}</button>
          ${existing ? `<button type="button" class="lsy-btn ghost" data-act="pause" data-id="${esc(existing.id)}">${existing.paused ? 'Resume' : 'Pause'}</button>` : ''}
          ${existing ? `<button type="button" class="lsy-btn danger" data-act="remove" data-id="${esc(existing.id)}">${ctx.gm ? 'Remove' : 'Cancel bill'}</button>` : ''}
        </div>`}
        ${existing && !(existing.owed > 0) && !existing.paused ? `<button type="button" class="lsy-btn ghost wide" data-act="pay" data-id="${esc(existing.id)}">Pay ${esc(money(existing.amount))} early</button>` : ''}
        ${ctx.gm && existing?.owed > 0 ? `<button type="button" class="lsy-btn ghost wide" data-act="forgive" data-id="${esc(existing.id)}">Forgive what's owed</button>` : ''}
      </form>
      ${late.length ? `<section class="lsy-group"><div class="lsy-group-head"><span>History</span></div><ul class="lsy-list">${late.map(e => logRow(e, today)).join('')}</ul></section>` : ''}
    </div>`
}

function readForm (form) {
  const f = new FormData(form)
  const amount = Number(String(f.get('amount') ?? '').replace(/[$,\s]/g, ''))
  return {
    kind: f.get('kind'),
    name: String(f.get('name') ?? '').trim(),
    payee: String(f.get('payee') ?? '').trim(),
    amount: Number.isFinite(amount) ? amount : NaN,
    every: f.get('every'),
    nextDue: normKey(f.get('nextDue')),
    from: f.get('from'),
    autopay: !!form.querySelector('[name="autopay"]')?.checked,
    locked: form.querySelector('[name="locked"]') ? !!form.querySelector('[name="locked"]').checked : undefined,
    note: String(f.get('note') ?? '').trim()
  }
}

/* ------------------------------------------------------------------ render */

export function renderPlan (el, actor, state, ctx) {
  const scroll = el.querySelector('.lsy-body')?.scrollTop ?? 0
  const sameScreen = el.dataset.lsyScreen === `${state.screen}:${state.billId ?? ''}`
  el.innerHTML = `<div class="lsy" data-screen="${esc(state.screen)}">${state.screen === 'edit' ? editHtml(actor, state, ctx) : homeHtml(actor, state, ctx)}</div>`
  el.dataset.lsyScreen = `${state.screen}:${state.billId ?? ''}`
  if (sameScreen) { const body = el.querySelector('.lsy-body'); if (body) body.scrollTop = scroll }

  const go = (patch) => { Object.assign(state, patch); state.busy = state.screen === 'edit'; ctx.rerender() }

  el.onclick = async (ev) => {
    const btn = ev.target.closest('[data-act]')
    if (!btn || !el.contains(btn) || btn.disabled) return
    const act = btn.dataset.act
    const id = btn.dataset.id
    if (act === 'back') {
      if (state.screen === 'edit') return go({ screen: 'home', billId: null, draftKind: null })
      return ctx.back?.()
    }
    if (act === 'add') return go({ screen: 'edit', billId: null, draftKind: null })
    if (act === 'open') return go({ screen: 'edit', billId: id, draftKind: null })
    if (act === 'bank') return openBank(actor)
    btn.disabled = true
    try {
      if (act === 'pay') {
        const r = await payNow(actor, id, ctx.gm ? 'gm' : 'you')
        if (r.status === 'paid' || r.status === 'covered') toast('Payment sent.')
        else if (r.status === 'offline') toast("The bank can't be reached right now (no Storyteller connected).", 'warn')
        else if (r.reason === 'frozen') toast('Payment declined: the account is restricted.', 'warn')
        else toast('Payment declined: not enough money.', 'warn')
      } else if (act === 'pause') {
        const b = getPlan(actor).bills.find(x => x.id === id)
        if (b) await upsertBill(actor, { ...b, paused: !b.paused })
      } else if (act === 'remove') {
        await removeBill(actor, id)
        return go({ screen: 'home', billId: null })
      } else if (act === 'package') {
        await applyPackage(actor, resourcesDots(actor))
        toast(`Bills set for Resources ${resourcesDots(actor)}. Change any of them by tapping it.`)
      } else if (act === 'runOne') {
        const r = await runActor(actor)
        toast(r.paid.length || r.missed.length ? `${r.paid.length} paid, ${r.missed.length} missed.` : 'Nothing is due yet.')
      } else if (act === 'forgive') {
        await forgive(actor, id)
      } else if (act === 'forgiveAll') {
        await forgive(actor)
      } else if (act === 'savePay') {
        const raw = String(el.querySelector('[name="pay"]')?.value ?? '').replace(/[$,\s]/g, '')
        const n = raw === '' ? null : Number(raw)
        if (n !== null && !(Number.isFinite(n) && n >= 0)) { toast('Enter an amount, or leave it empty.', 'warn'); return }
        const r = await setPay(actor, n)
        if (r?.status === 'ok') toast(n === null ? 'Pay follows the money table again.' : `Monthly pay: ${money(n)}.`)
        else toast('The Bank couldn\'t save that (Bank 0.4.2 or later needed).', 'warn')
      }
    } finally {
      btn.disabled = false
    }
    state.busy = state.screen === 'edit'
    ctx.rerender()
  }

  el.onchange = (ev) => {
    if (ev.target.name === 'kind' && state.screen === 'edit') {
      const form = ev.target.closest('form')
      const nameEl = form?.querySelector('[name="name"]')
      if (nameEl) nameEl.placeholder = kindOf(ev.target.value).label
    }
  }

  const form = el.querySelector('form.lsy-form')
  if (form) {
    form.onsubmit = async (ev) => {
      ev.preventDefault()
      const v = readForm(form)
      if (!(v.amount > 0)) { toast('Enter an amount.', 'warn'); return }
      if (!v.nextDue) { toast('Pick the next due date.', 'warn'); return }
      const plan = getPlan(actor)
      const old = state.billId ? plan.bills.find(b => b.id === state.billId) : null
      const day = parseKey(v.nextDue).d
      const bill = { ...(old ?? {}), ...v, id: old?.id ?? newId(), day, name: v.name || kindOf(v.kind).label }
      if (v.locked === undefined) bill.locked = !!old?.locked
      await upsertBill(actor, bill)
      go({ screen: 'home', billId: null, draftKind: null })
      state.busy = false
    }
  }
}

export function renderList (el, state, ctx) {
  const today = todayKey()
  const actors = chronicleActors().filter(a => a.hasPlayerOwner || (a.getFlag?.(MODULE_ID, 'plan')?.bills?.length ?? 0) > 0)
    .sort((a, b) => (b.hasPlayerOwner - a.hasPlayerOwner) || a.name.localeCompare(b.name))
  const rows = actors.map(a => {
    const f = planFacts(a)
    return `<li><button type="button" class="lsy-bill ${f.behind ? 'is-overdue' : ''}" data-act="char" data-id="${esc(a.id)}">
      <span class="lsy-ico face" aria-hidden="true">${a.img ? `<img src="${esc(a.img)}" alt="">` : esc(a.name.charAt(0))}</span>
      <span class="lsy-bill-main">
        <span class="lsy-bill-name">${esc(a.name)}</span>
        <span class="lsy-bill-sub">${f.count ? `${f.count} bill${f.count === 1 ? '' : 's'}` : 'No bills yet'}${f.behind ? ` · <span class="lsy-bad">${esc(money(f.owed))} overdue</span>` : ''}</span>
      </span>
      <span class="lsy-bill-amt">${f.count ? `${esc(money0(f.monthly))}<small>/mo</small>` : ''}</span>
    </button></li>`
  }).join('')
  el.innerHTML = `<div class="lsy" data-screen="list">
    ${header('Lifestyle')}
    <div class="lsy-body">
      <div class="lsy-col lsy-col-a">
        <section class="lsy-card lsy-hero">
          <div class="lsy-eyebrow">Storyteller</div>
          <div class="lsy-hero-sub">Bills are drawn from each character's Bank account on their due date, by the chronicle's date${usingCalendar() ? '' : ' (no Calendar installed: the real date)'}.</div>
          <div class="lsy-next"><span>Today</span><b>${esc(shortDate(today))}, ${esc(parseKey(today)?.y)}</b></div>
          <label class="lsy-pay">
            <span class="lsy-pay-label">Automatic payday</span>
            <select name="paydayDay">${[0, ...Array.from({ length: 28 }, (_, i) => i + 1)].map(d => `<option value="${d}" ${d === paydayDay() ? 'selected' : ''}>${d ? `On the ${ordinal(d)} of each month` : 'Off (Bank buttons only)'}</option>`).join('')}</select>
          </label>
          ${nextPayday(today) ? `<div class="lsy-next"><span>Next payday</span><b>${esc(shortDate(nextPayday(today)))}</b></div>` : ''}
          ${paydayDay() && !usingCalendar() ? '<p class="lsy-dim">Automatic payday needs the Calendar app.</p>' : ''}
          ${paydayDay() ? '<p class="lsy-dim">Set each character\'s amount on their page here (Monthly pay).</p>' : ''}
          <div class="lsy-row-btns"><button type="button" class="lsy-btn" data-act="runAll"><i class="fa-solid fa-rotate"></i> Draw due bills now</button></div>
          ${bankReady() ? '' : '<p class="lsy-bad">The Bank app (0.4.0 or later) isn\'t active, so nothing can be paid.</p>'}
        </section>
      </div>
      <div class="lsy-col lsy-col-b">
        <section class="lsy-group"><div class="lsy-group-head"><span>Characters</span></div><ul class="lsy-list">${rows || '<li class="lsy-dim">No player characters.</li>'}</ul></section>
      </div>
    </div>
  </div>`
  el.dataset.lsyScreen = 'list'
  el.onchange = async (ev) => {
    if (ev.target.name !== 'paydayDay') return
    const d = Number(ev.target.value) || 0
    await setPaydayDay(d)
    toast(d ? `Payday on the ${ordinal(d)} of each in-game month.` : 'Automatic payday is off.')
    ctx.rerender()
  }
  el.onclick = async (ev) => {
    const btn = ev.target.closest('[data-act]')
    if (!btn || !el.contains(btn)) return
    if (btn.dataset.act === 'char') { Object.assign(state, { screen: 'home', actorId: btn.dataset.id }); return ctx.rerender() }
    if (btn.dataset.act === 'runAll') {
      btn.disabled = true
      const r = await runAll({ force: true })
      const pd = r?.payday ? `Payday: ${r.payday.count} paid. ` : ''
      toast(r ? pd + (r.paid || r.missed ? `${r.paid} paid, ${r.missed} missed.` : 'Nothing is due yet.') : 'Bills can\'t be drawn right now.')
      ctx.rerender()
    }
  }
}
