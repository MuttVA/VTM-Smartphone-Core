/**
 * Lifestyle: where plans live and how bills get paid.
 *
 * A character's plan is one flag on its Actor (`flags.vtm-chronicle-phone-lifestyle.plan`), so
 * NPC phones work with no setup. Players edit their own character's plan straight on the flag
 * (they own the Actor). Money only ever moves through the Bank's `payBill`, which runs on the
 * lead GM. Autopay runs on the lead GM too: whenever the chronicle date moves (the Calendar), on
 * load, and once a minute, every bill whose due date has come is drawn from the Bank.
 */

import {
  normalizePlan, normalizeBill, duePayments, nextAfter, lateFee, kindOf, cents, keyOf, packageBills, monthlyTotal, paydayDue, nextPaydayDate, ordinal
} from './rules.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


export const MODULE_ID = 'vtm-chronicle-phone-lifestyle'
const BANK = 'vtm-chronicle-phone-bank'
const MAX_LOG = 120

/* ------------------------------------------------------------------ settings */

export const setting = (key) => { try { return game.settings.get(MODULE_ID, key) } catch { return undefined } }
export const autoDraw = () => setting('autoDraw') !== false
export const lateFeePct = () => Math.max(0, Number(setting('lateFeePct') ?? 5) || 0)
/** 0.2.1: the payday's day of the month (1-28), or 0 when there's no automatic payday (the default). */
export const paydayDay = () => { const d = Math.round(Number(setting('paydayDay')) || 0); return d >= 1 ? Math.min(28, d) : 0 }
export const autoPayday = () => paydayDay() > 0
export const strikes = () => Math.max(1, Math.round(Number(setting('strikes') ?? 2) || 2))

/* ------------------------------------------------------------------ the date */

const calendar = () => { const m = game.modules.get('vtm-chronicle-phone-calendar'); return m?.active !== false ? m?.api ?? null : null }

/** Today in the chronicle: the Calendar's in-game date when it is there, else the real date. */
export function todayKey () {
  try {
    const d = calendar()?.getCurrentDate?.()
    if (d instanceof Date && !Number.isNaN(d.getTime())) return keyOf(d)
  } catch { /* fall through */ }
  return keyOf(new Date())
}

export const usingCalendar = () => !!calendar()?.getCurrentDate

/* ------------------------------------------------------------------ plans */

export const newId = () => foundry.utils.randomID()

export function getPlan (actor, today = todayKey()) {
  return normalizePlan(actor?.getFlag?.(MODULE_ID, 'plan'), today)
}

export const hasPlan = (actor) => (actor?.getFlag?.(MODULE_ID, 'plan')?.bills?.length ?? 0) > 0

export async function savePlan (actor, plan) {
  await actor.setFlag(MODULE_ID, 'plan', { bills: plan.bills, log: plan.log.slice(0, MAX_LOG) })
}

const logEntry = (bill, { date, amount, status, by = 'auto', detail = '' }) => ({
  id: newId(), at: Date.now(), date, billId: bill.id, kind: bill.kind, name: bill.name, payee: bill.payee || bill.name, amount: cents(amount), status, by, detail
})

/** Add or replace one bill (players, for their own character; the Storyteller, for anyone). */
export async function upsertBill (actor, raw) {
  const today = todayKey()
  const plan = getPlan(actor, today)
  const bill = normalizeBill({ ...raw, id: raw.id || newId() }, today)
  const i = plan.bills.findIndex(b => b.id === bill.id)
  if (i >= 0) plan.bills[i] = bill
  else plan.bills.push(bill)
  await savePlan(actor, plan)
  return bill
}

export async function removeBill (actor, billId) {
  const plan = getPlan(actor)
  plan.bills = plan.bills.filter(b => b.id !== billId)
  await savePlan(actor, plan)
}

/** Storyteller: replace (or add to) a plan with the set of bills for a Resources level. */
export async function applyPackage (actor, dots, { replace = true } = {}) {
  const today = todayKey()
  const plan = getPlan(actor, today)
  const fresh = packageBills(dots, today, newId)
  plan.bills = replace ? fresh.concat(plan.bills.filter(b => b.locked && !fresh.some(f => f.kind === b.kind))) : plan.bills.concat(fresh)
  await savePlan(actor, plan)
}

/** Storyteller: let a character off what they owe on one bill (or all of them). */
export async function forgive (actor, billId = null) {
  const plan = getPlan(actor)
  for (const b of plan.bills) {
    if (billId && b.id !== billId) continue
    if (b.owed > 0) plan.log.unshift(logEntry(b, { date: todayKey(), amount: b.owed, status: 'forgiven', by: 'gm' }))
    b.owed = 0; b.missed = 0; b.warned = false
  }
  await savePlan(actor, plan)
}

/* ------------------------------------------------------------------ the Bank */

const bank = () => game.modules.get(BANK)?.api ?? null
export const bankReady = () => typeof bank()?.payBill === 'function'
export const bankSummary = (actor) => { try { return bank()?.summary?.(actor) ?? null } catch { return null } }
export const openBank = (actor) => bank()?.openAccount?.(actor)
/** 0.2.1: a character's monthly pay from the Bank (0.4.2+), or null on an older Bank. */
export const payOf = (actor) => { try { const f = bank()?.payOf; return typeof f === 'function' ? Number(f(actor)) || 0 : null } catch { return null } }
/** 0.2.1: is the pay amount the Storyteller's own (not the money table's)? */
export const payIsOwn = (actor) => { const a = actor?.getFlag?.(BANK, 'account'); return a?.pay != null && Number.isFinite(Number(a.pay)) }
/** 0.2.1 (GM): set a character's monthly pay in the Bank; null = back to the money table. */
export const setPay = (actor, pay) => (typeof bank()?.setPay === 'function' ? bank().setPay({ actorId: actor.id, pay }) : Promise.resolve({ status: 'error' }))

async function charge (actor, bill, amount, meta) {
  const b = bank()
  if (!b?.payBill) return { status: 'offline' }
  try {
    return await b.payBill({ actorId: actor.id, payee: bill.payee || bill.name, amount, meta, from: bill.from })
  } catch (err) {
    console.warn(`${MODULE_ID} | bank payBill failed`, err)
    return { status: 'error' }
  }
}

const paidOk = (r) => r?.status === 'paid' || r?.status === 'covered'
const why = (r, bill) => r?.reason === 'frozen' ? 'Account restricted' : `Not enough in ${bill.from === 'cash' ? 'cash' : bill.from === 'savings' ? 'Savings' : 'Checking or Savings'}`

/**
 * Pay what a bill owes right now (the player's "Pay now", or the Storyteller's). When nothing is
 * owed and the bill is manual, pays the next due payment early and moves the due date on.
 * Returns the Bank's answer.
 */
export async function payNow (actor, billId, by = 'you') {
  const today = todayKey()
  const plan = getPlan(actor, today)
  const bill = plan.bills.find(b => b.id === billId)
  if (!bill) return { status: 'error' }
  const early = !(bill.owed > 0)
  const amount = early ? bill.amount : bill.owed
  if (!(amount > 0)) return { status: 'error' }
  const r = await charge(actor, bill, amount, early ? `Payment · ${bill.name}` : `Late payment · ${bill.name}`)
  if (r.status === 'offline' || r.status === 'error') return r
  const fresh = getPlan(actor, today) // the flag may have moved while the Bank was answering
  const b = fresh.bills.find(x => x.id === billId) ?? bill
  if (paidOk(r)) {
    if (early) { b.nextDue = nextAfter(b.nextDue, b.every, b.day); b.lastPaid = today } else { b.owed = 0; b.missed = 0; b.warned = false; b.lastPaid = today }
    fresh.log.unshift(logEntry(b, { date: today, amount, status: early ? 'paid' : 'caughtUp', by }))
  } else {
    fresh.log.unshift(logEntry(b, { date: today, amount, status: 'declined', by, detail: why(r, b) }))
  }
  if (!fresh.bills.includes(b)) fresh.bills.push(b)
  await savePlan(actor, fresh)
  return r
}

/* ------------------------------------------------------------------ autopay */

const phone = () => game.modules.get('vtm-chronicle-phone')?.api ?? null

function owners (actor) {
  return game.users.filter(u => !u.isGM && actor.testUserPermission?.(u, 'OWNER'))
}

async function notify (actor, title, body) {
  const p = phone()
  if (!p?.pushNotification) return
  for (const user of owners(actor)) {
    try { await p.pushNotification({ title, body, icon: 'fa-solid fa-house-chimney-user', appId: MODULE_ID, params: { actorId: actor.id } }, user) } catch (err) { console.warn(`${MODULE_ID} | notification failed`, err) }
  }
}

function wire (type, data) {
  try { game.modules.get('vtm-chronicle-core')?.api?.wire?.emit(type, { source: MODULE_ID, icon: 'fa-solid fa-house-chimney-user', ...data }) } catch { /* optional */ }
}

async function alertStoryteller (actor, title, body) {
  try { ui.notifications?.warn(`${title}: ${body}`) } catch { /* no UI in tests */ }
  try { await phone()?.pushNotification?.({ title, body, icon: 'fa-solid fa-house-chimney-user', appId: MODULE_ID, params: { actorId: actor.id } }, game.user) } catch { /* optional */ }
}

const money = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(n) || 0)

/**
 * Bring one character's bills up to `today`: draw what's due, retry what's owed, and note what
 * couldn't be paid. GM only (money moves through the Bank on this client). Returns what happened.
 */
export async function runActor (actor, today = todayKey()) {
  const plan = getPlan(actor, today)
  if (!plan.bills.length) return { paid: [], missed: [] }
  const paid = []; const missed = []; const warn = []
  let changed = false
  for (const bill of plan.bills) {
    const { payments, nextDue, skipped } = duePayments(bill, today)
    if (bill.paused || !(bill.amount > 0)) {
      if (payments.length) { bill.nextDue = nextDue; changed = true }
      continue
    }
    // A bill already behind: autopay tries again once each new day.
    if (bill.owed > 0 && bill.autopay && bill.retried !== today) {
      bill.retried = today; changed = true
      const r = await charge(actor, bill, bill.owed, `Late payment · ${bill.name}`)
      if (r.status === 'offline' || r.status === 'error') return { paid, missed, stopped: true }
      if (paidOk(r)) {
        plan.log.unshift(logEntry(bill, { date: today, amount: bill.owed, status: 'caughtUp' }))
        paid.push({ bill, amount: bill.owed })
        bill.owed = 0; bill.missed = 0; bill.warned = false; bill.lastPaid = today
      }
    }
    if (!payments.length) continue
    changed = true
    if (skipped) plan.log.unshift(logEntry(bill, { date: today, amount: 0, status: 'skipped', detail: `${skipped} older payment${skipped === 1 ? '' : 's'} skipped (a long jump in time)` }))
    for (const p of payments) {
      if (!bill.autopay) {
        bill.owed = cents(bill.owed + p.amount); bill.missed++
        plan.log.unshift(logEntry(bill, { date: p.due, amount: p.amount, status: 'due', detail: 'Waiting for you to pay' }))
        missed.push({ bill, amount: p.amount, manual: true })
        continue
      }
      // Something already owed is paid off first; a new payment on top of it just adds to it.
      const r = bill.owed > 0 ? { status: 'declined' } : await charge(actor, bill, p.amount, `Autopay · ${bill.name}`)
      if (r.status === 'offline' || r.status === 'error') { await savePlan(actor, plan); return { paid, missed, stopped: true } }
      if (paidOk(r)) {
        bill.lastPaid = p.due
        plan.log.unshift(logEntry(bill, { date: p.due, amount: p.amount, status: r.status === 'covered' ? 'covered' : 'paid' }))
        paid.push({ bill, amount: p.amount })
      } else {
        const fee = lateFee(p.amount, lateFeePct())
        bill.owed = cents(bill.owed + p.amount + fee); bill.missed++
        plan.log.unshift(logEntry(bill, { date: p.due, amount: p.amount, status: 'missed', detail: bill.owed > p.amount + fee ? 'Still behind' : `${why(r, bill)}${fee ? `. Late fee ${money(fee)}` : ''}` }))
        missed.push({ bill, amount: p.amount })
      }
      bill.retried = today
    }
    bill.nextDue = nextDue
    if (bill.missed >= strikes() && !bill.warned) { bill.warned = true; warn.push(bill) }
  }
  if (!changed) return { paid, missed }
  await savePlan(actor, plan)

  if (paid.length === 1) await notify(actor, 'Lifestyle', `Autopay: ${paid[0].bill.name}, ${money(paid[0].amount)}, paid to ${paid[0].bill.payee || paid[0].bill.name}.`)
  else if (paid.length > 1) await notify(actor, 'Lifestyle', `Autopay: ${paid.length} bills paid, ${money(paid.reduce((s, x) => s + x.amount, 0))} in all.`)
  for (const m of missed) {
    await notify(actor, m.manual ? 'Bill due' : 'Payment failed', m.manual ? `${m.bill.name}: ${money(m.amount)} is due to ${m.bill.payee || m.bill.name}.` : `${m.bill.name}: ${money(m.amount)} to ${m.bill.payee || m.bill.name} didn't go through.`)
  }
  if (missed.length) {
    wire('lifestyle.missed', { title: `${actor.name} missed ${missed.length === 1 ? `a payment: ${missed[0].bill.name}` : `${missed.length} payments`}`, detail: missed.map(m => `${m.bill.name} ${money(m.amount)}`).join(', '), actorId: actor.id, severity: 'warn' })
  }
  for (const b of warn) {
    const fiction = kindOf(b.kind).overdue
    await notify(actor, 'Final notice', `${b.name}: ${money(b.owed)} overdue. ${fiction}`)
    wire('lifestyle.overdue', { title: `${actor.name}: ${b.name} is ${b.missed} payments behind (${money(b.owed)})`, detail: fiction, actorId: actor.id, severity: 'warn', data: { billId: b.id, kind: b.kind, owed: b.owed, missed: b.missed, source: b.source } })
    await alertStoryteller(actor, `${actor.name} is behind on ${b.name}`, `${money(b.owed)} owed to ${b.payee || b.name}, ${b.missed} payments missed. ${fiction}`)
  }
  return { paid, missed }
}

const isLeadGM = () => !!game.user?.isGM && (game.users.activeGM ? game.users.activeGM.id === game.user.id : true)

/**
 * 0.2.0/0.2.1: payday on the Storyteller's chosen day of each chronicle month (setting `paydayDay`,
 * off by default; Bank `api.payday`, every player-owned character at the pay amount set in the Bank,
 * an account already paid that month by hand is skipped). Lead GM, Calendar date only.
 * -> { month, count } when it paid, else null.
 */
export async function runPayday (today = todayKey()) {
  if (!autoPayday() || !usingCalendar()) return null
  const api = bank()
  if (typeof api?.payday !== 'function') return null
  const day = paydayDay()
  const due = paydayDue(today, setting('paydayMonth'), day)
  if (!due.record) return null
  // Record first, so a second GM screen or a quick second run can't pay the same month twice.
  await game.settings.set(MODULE_ID, 'paydayMonth', due.month)
  if (!due.pay) return null
  const r = await api.payday({ month: due.month, skipPaid: true, meta: `the ${ordinal(day)}` })
  return { month: due.month, count: r?.count ?? 0 }
}

/** When the next automatic payday is ('YYYY-MM-DD'), or null when it's off. */
export function nextPayday (today = todayKey()) {
  if (!autoPayday() || !usingCalendar() || typeof bank()?.payday !== 'function') return null
  return nextPaydayDate(today, paydayDay())
}

/** 0.2.1 (GM): switch the automatic payday off (0) or onto a day (1-28). Starts fresh: no payout the moment it's set. */
export async function setPaydayDay (day) {
  if (!game.user?.isGM) return
  const d = Math.max(0, Math.min(28, Math.round(Number(day) || 0)))
  await game.settings.set(MODULE_ID, 'paydayDay', d) // its onChange clears the recorded month
}

let running = null
/** Run payday and every character's bills (lead GM only; a second call while one runs waits for it). */
export async function runAll ({ force = false } = {}) {
  if (!game.user?.isGM || (!force && !isLeadGM())) return null
  if (!bankReady()) return null
  if (running) return running
  running = (async () => {
    const today = todayKey()
    // Payday first: on payday the money is in before that day's rent goes out.
    let payday = null
    try { payday = await runPayday(today) } catch (err) { console.error(`${MODULE_ID} | payday failed`, err) }
    if (!force && !autoDraw()) return { paid: 0, missed: 0, today, payday }
    let paid = 0; let missed = 0
    for (const actor of chronicleActors()) {
      if (!hasPlan(actor)) continue
      try {
        const r = await runActor(actor, today)
        paid += r.paid.length; missed += r.missed.length
      } catch (err) { console.error(`${MODULE_ID} | bills for ${actor.name} failed`, err) }
    }
    return { paid, missed, today, payday }
  })()
  try { return await running } finally { running = null }
}

/** For the Storyteller's list: what a character's plan costs and whether anything is owed. */
export function planFacts (actor) {
  const plan = getPlan(actor)
  return {
    count: plan.bills.length,
    monthly: monthlyTotal(plan),
    owed: cents(plan.bills.reduce((s, b) => s + b.owed, 0)),
    behind: plan.bills.filter(b => b.owed > 0).length
  }
}
