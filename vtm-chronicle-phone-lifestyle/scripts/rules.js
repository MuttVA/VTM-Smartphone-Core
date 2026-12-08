/**
 * Lifestyle: the pure rules. No Foundry calls in this file, so it can be tested in Node.
 *
 * A character's plan is a list of recurring bills. Each bill has an amount, how often it comes
 * round (week, month or year), the date it is next due, and where it is paid from. On or after
 * that date the bill is drawn from the character's Bank account; a bill that can't be paid is
 * "owed" (plus a late fee) until it is, and enough missed payments in a row tell the Storyteller.
 *
 * Dates are chronicle dates (the Calendar's in-game date when it is installed) written as
 * 'YYYY-MM-DD' keys, so they sort as strings and fit an <input type="date">.
 */

/* ------------------------------------------------------------------ kinds */

/** What a bill is for: icon, the group it sits in, and what missing it means in the fiction. */
export const KINDS = {
  rent: { label: 'Rent', icon: 'fa-solid fa-building', group: 'home', overdue: 'Eviction notice taped to the door.' },
  mortgage: { label: 'Mortgage', icon: 'fa-solid fa-house', group: 'home', overdue: 'Notice of default from the lender.' },
  hoa: { label: 'HOA / building fees', icon: 'fa-solid fa-city', group: 'home', overdue: 'The HOA has put a lien on the place.' },
  utilities: { label: 'Power and water', icon: 'fa-solid fa-bolt', group: 'home', overdue: 'Shut-off notice: power and water.' },
  car: { label: 'Car payment', icon: 'fa-solid fa-car', group: 'ride', overdue: 'The lender has sent the car to repossession.' },
  insurance: { label: 'Insurance', icon: 'fa-solid fa-shield-halved', group: 'ride', overdue: 'Policy cancelled for non-payment.' },
  phone: { label: 'Phone plan', icon: 'fa-solid fa-mobile-screen', group: 'utilities', overdue: 'Service suspended on the line.' },
  internet: { label: 'Internet', icon: 'fa-solid fa-wifi', group: 'utilities', overdue: 'Internet cut off.' },
  storage: { label: 'Storage unit', icon: 'fa-solid fa-warehouse', group: 'utilities', overdue: 'Unit locked out; contents go to auction.' },
  subscription: { label: 'Subscription', icon: 'fa-solid fa-tv', group: 'fun', overdue: 'Subscription cancelled.' },
  membership: { label: 'Gym / club', icon: 'fa-solid fa-champagne-glasses', group: 'fun', overdue: 'Membership suspended.' },
  staff: { label: 'Staff / services', icon: 'fa-solid fa-user-tie', group: 'people', overdue: 'Staff walked out unpaid. They talk.' },
  retainer: { label: 'Someone on the payroll', icon: 'fa-solid fa-handshake', group: 'people', overdue: 'Someone on the payroll stopped getting paid. They are unhappy.' },
  tax: { label: 'Property tax', icon: 'fa-solid fa-landmark', group: 'home', overdue: 'The county has filed a tax lien on the place.' },
  upkeep: { label: 'Business running costs', icon: 'fa-solid fa-cash-register', group: 'people', overdue: 'Suppliers stopped delivering and the staff stopped showing up.' },
  loan: { label: 'Loan / debt', icon: 'fa-solid fa-file-invoice-dollar', group: 'other', overdue: 'Collections are calling. Or worse.' },
  other: { label: 'Other', icon: 'fa-solid fa-receipt', group: 'other', overdue: 'A bill has gone unpaid for a while.' }
}

export const GROUPS = { home: 'Home', ride: 'Getting around', utilities: 'Phone and services', fun: 'Fun', people: 'People', other: 'Other' }

export const kindOf = (k) => KINDS[k] ?? KINDS.other

export const EVERY = { week: 'Weekly', month: 'Monthly', year: 'Yearly' }

/* ------------------------------------------------------------------ dates */

const pad = (n) => String(n).padStart(2, '0')

/** 'YYYY-MM-DD' for a Date (its local calendar day). */
export function keyOf (date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** { y, m (1-12), d } from a key; also reads unpadded keys like '2024-1-5'. Null when it isn't one. */
export function parseKey (key) {
  const m = /^(\d{1,6})-(\d{1,2})-(\d{1,2})$/.exec(String(key ?? '').trim())
  if (!m) return null
  const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3])
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null
  return { y, m: mo, d }
}

/** A key written the one way ('2024-1-5' -> '2024-01-05'), or null. */
export function normKey (key) {
  const p = parseKey(key)
  return p ? `${p.y}-${pad(p.m)}-${pad(Math.min(p.d, daysIn(p.y, p.m)))}` : null
}

export const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate()

const toUTC = (key) => { const p = parseKey(key); return Date.UTC(p.y, p.m - 1, p.d) }
const fromUTC = (ms) => { const d = new Date(ms); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` }

export function addDays (key, n) {
  return fromUTC(toUTC(key) + n * 86400000)
}

/** Whole days from `a` to `b` (b later = positive). */
export function daysBetween (a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000)
}

/**
 * The due date after `key` for a bill that comes round `every` week / month / year.
 * `day` is the day of the month the bill is anchored to, so a bill due on the 31st lands on
 * Feb 28 (or 29) and goes back to the 31st in March instead of drifting.
 */
export function nextAfter (key, every, day = null) {
  if (every === 'week') return addDays(key, 7)
  const p = parseKey(key)
  const anchor = Number(day) || p.d
  if (every === 'year') {
    const y = p.y + 1
    return `${y}-${pad(p.m)}-${pad(Math.min(anchor, daysIn(y, p.m)))}`
  }
  let y = p.y; let m = p.m + 1
  if (m > 12) { m = 1; y++ }
  return `${y}-${pad(m)}-${pad(Math.min(anchor, daysIn(y, m)))}`
}

/** The first due date for a new bill: the next one after today (never today, so adding a bill never charges at once). */
export function firstDue (today, every, day = null) {
  if (every === 'week') return addDays(today, 7)
  const p = parseKey(today)
  const anchor = Number(day) || 1
  const thisMonth = `${p.y}-${pad(p.m)}-${pad(Math.min(anchor, daysIn(p.y, p.m)))}`
  if (every === 'year') return thisMonth > today ? thisMonth : nextAfter(thisMonth, 'year', anchor)
  return thisMonth > today ? thisMonth : nextAfter(thisMonth, 'month', anchor)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Dec 1" (or "Dec 1, 2025" in another year than `today`). */
export function shortDate (key, today = null) {
  const p = parseKey(key)
  if (!p) return ''
  const t = today ? parseKey(today) : null
  return `${MONTHS[p.m - 1]} ${p.d}${t && t.y !== p.y ? `, ${p.y}` : ''}`
}

/** "Due today", "Due tomorrow", "Due in 5 days", "Due Dec 1". */
export function dueLabel (key, today) {
  const n = daysBetween(today, key)
  if (n < 0) return `Was due ${shortDate(key, today)}`
  if (n === 0) return 'Due today'
  if (n === 1) return 'Due tomorrow'
  if (n <= 10) return `Due in ${n} days`
  return `Due ${shortDate(key, today)}`
}

/* ------------------------------------------------------------------ money */

export const cents = (n) => Math.round(Number(n) * 100) / 100

/** What a bill costs in an average month (weekly x 52/12, yearly / 12). */
export function monthly (bill) {
  const a = Number(bill?.amount) || 0
  if (bill?.every === 'week') return cents(a * 52 / 12)
  if (bill?.every === 'year') return cents(a / 12)
  return cents(a)
}

/** The plan's cost in an average month (paused bills left out). */
export function monthlyTotal (plan) {
  return cents((plan?.bills ?? []).filter(b => !b.paused).reduce((s, b) => s + monthly(b), 0))
}

export const lateFee = (amount, pct) => cents((Number(amount) || 0) * Math.max(0, Number(pct) || 0) / 100)

/* ------------------------------------------------------------------ bills */

export const FROM = { checking: 'Checking', savings: 'Savings', cash: 'Cash' }

/** A bill as stored, with every missing or broken value made safe. */
export function normalizeBill (raw, today) {
  const b = raw && typeof raw === 'object' ? raw : {}
  const every = EVERY[b.every] ? b.every : 'month'
  const nextDue = normKey(b.nextDue) ?? firstDue(today, every, b.day)
  const day = Math.max(1, Math.min(31, Number(b.day) || parseKey(nextDue).d))
  return {
    id: String(b.id || Math.random().toString(36).slice(2, 12)),
    kind: KINDS[b.kind] ? b.kind : 'other',
    name: String(b.name ?? '').trim().slice(0, 60) || kindOf(b.kind).label,
    payee: String(b.payee ?? '').trim().slice(0, 80),
    amount: Math.max(0, cents(Number(b.amount) || 0)),
    every,
    day,
    nextDue,
    autopay: b.autopay !== false,
    from: FROM[b.from] ? b.from : 'checking',
    paused: !!b.paused,
    locked: !!b.locked,
    owed: Math.max(0, cents(Number(b.owed) || 0)),
    missed: Math.max(0, Math.round(Number(b.missed) || 0)),
    warned: !!b.warned,
    lastPaid: normKey(b.lastPaid),
    retried: normKey(b.retried),
    note: String(b.note ?? '').trim().slice(0, 140),
    // 0.1.1: who made it ('holdings:<placeId>' for a Holdings place), so it can be found and removed again.
    source: String(b.source ?? '').trim().slice(0, 80)
  }
}

export function normalizePlan (raw, today) {
  const p = raw && typeof raw === 'object' ? raw : {}
  return {
    bills: (Array.isArray(p.bills) ? p.bills : []).map(b => normalizeBill(b, today)),
    log: Array.isArray(p.log) ? p.log.slice(0, 120) : []
  }
}

/** 'overdue' (money owed), 'due' (due within 3 days), 'paused', or 'ok'. */
export function statusOf (bill, today) {
  if (bill.owed > 0) return 'overdue'
  if (bill.paused) return 'paused'
  if (daysBetween(today, bill.nextDue) <= 3) return 'due'
  return 'ok'
}

/** Bills in the order a person wants to see them: owed first, then by due date. */
export function sortBills (bills) {
  return [...bills].sort((a, b) => (b.owed > 0) - (a.owed > 0) || (a.paused - b.paused) || a.nextDue.localeCompare(b.nextDue) || a.name.localeCompare(b.name))
}

/** The bill a phone shows as "home" (rent or mortgage), if any. */
export function homeBill (plan) {
  return (plan?.bills ?? []).find(b => !b.paused && (b.kind === 'rent' || b.kind === 'mortgage')) ?? null
}

/**
 * The payments one bill owes as of `today`, oldest first: [{ due, amount }], and the next due
 * date afterwards. A long jump in the calendar is capped at `max` payments; the rest are skipped
 * (`skipped` says how many) so a GM moving the date a decade on doesn't empty every account.
 */
export function duePayments (bill, today, max = 12) {
  const out = []
  let due = bill.nextDue
  let skipped = 0
  while (due <= today) {
    if (out.length < max) out.push({ due, amount: bill.amount })
    else skipped++
    due = nextAfter(due, bill.every, bill.day)
    if (skipped > 5000) break
  }
  return { payments: out, nextDue: due, skipped }
}

/* ------------------------------------------------------------------ packages */

/**
 * A starting set of bills for each Resources level, in 2024 Las Vegas dollars. The Storyteller
 * can apply one from a character's page and change anything after. Income at each level (Bank's
 * default money table) is 0 / 2,200 / 4,500 / 8,000 / 20,000 / 100,000 a month, and each set
 * takes 60-85% of it (tightest at the bottom), so payday still matters.
 * Payees are invented, like the bank.
 */
export const PACKAGES = [
  {
    title: 'Off the grid',
    blurb: 'No lease, no car, no paper trail. A prepaid phone and whatever floor is safe tonight.',
    bills: [
      { kind: 'phone', name: 'Prepaid phone', payee: 'Desert Wireless prepaid', amount: 40, every: 'month', day: 1 }
    ]
  },
  {
    title: 'Getting by',
    blurb: 'A studio off East Flamingo, a used car, the basics.',
    bills: [
      { kind: 'rent', name: 'Rent', payee: 'Sahara Palms Apartments', amount: 1150, every: 'month', day: 1 },
      { kind: 'car', name: 'Car payment', payee: 'Silver State Auto Credit', amount: 310, every: 'month', day: 15 },
      { kind: 'insurance', name: 'Car insurance', payee: 'Desert Shield Insurance', amount: 165, every: 'month', day: 15 },
      { kind: 'utilities', name: 'Power and water', payee: 'Southern Nevada Power & Water', amount: 140, every: 'month', day: 20 },
      { kind: 'phone', name: 'Phone plan', payee: 'Desert Wireless', amount: 65, every: 'month', day: 5 }
    ]
  },
  {
    title: 'Comfortable',
    blurb: 'A two-bedroom in Summerlin with a gated lot and a gym you sometimes use.',
    bills: [
      { kind: 'rent', name: 'Rent', payee: 'Canyon Vista Apartments', amount: 1750, every: 'month', day: 1 },
      { kind: 'car', name: 'Car payment', payee: 'Silver State Auto Credit', amount: 480, every: 'month', day: 15 },
      { kind: 'insurance', name: 'Car insurance', payee: 'Desert Shield Insurance', amount: 190, every: 'month', day: 15 },
      { kind: 'utilities', name: 'Power and water', payee: 'Southern Nevada Power & Water', amount: 230, every: 'month', day: 20 },
      { kind: 'phone', name: 'Phone and internet', payee: 'Desert Wireless', amount: 140, every: 'month', day: 5 },
      { kind: 'membership', name: 'Gym', payee: 'Neon Iron Fitness', amount: 45, every: 'month', day: 10 },
      { kind: 'subscription', name: 'Streaming', payee: 'NightOwl+', amount: 35, every: 'month', day: 10 }
    ]
  },
  {
    title: 'Well off',
    blurb: 'A house in Henderson with a mortgage, a newer car and a cleaner on Thursdays.',
    bills: [
      { kind: 'mortgage', name: 'Mortgage', payee: 'Red Rock Home Lending', amount: 3100, every: 'month', day: 1 },
      { kind: 'hoa', name: 'HOA dues', payee: 'Green Valley Ranch HOA', amount: 120, every: 'month', day: 1 },
      { kind: 'car', name: 'Car payment', payee: 'Silver State Auto Credit', amount: 780, every: 'month', day: 15 },
      { kind: 'insurance', name: 'Home and auto insurance', payee: 'Desert Shield Insurance', amount: 320, every: 'month', day: 15 },
      { kind: 'utilities', name: 'Power and water', payee: 'Southern Nevada Power & Water', amount: 380, every: 'month', day: 20 },
      { kind: 'phone', name: 'Phone and internet', payee: 'Desert Wireless', amount: 180, every: 'month', day: 5 },
      { kind: 'staff', name: 'House cleaning', payee: 'Sparkle Desert Cleaning', amount: 240, every: 'month', day: 25 },
      { kind: 'subscription', name: 'Streaming', payee: 'NightOwl+', amount: 45, every: 'month', day: 10 }
    ]
  },
  {
    title: 'Wealthy',
    blurb: 'A high floor over the Strip, a leased German car and a concierge who asks nothing.',
    bills: [
      { kind: 'mortgage', name: 'Mortgage', payee: 'Red Rock Home Lending', amount: 8500, every: 'month', day: 1 },
      { kind: 'hoa', name: 'Building fees', payee: 'The Meridian Residences', amount: 1400, every: 'month', day: 1 },
      { kind: 'car', name: 'Car lease', payee: 'Black Mesa Motorcars', amount: 1600, every: 'month', day: 15 },
      { kind: 'insurance', name: 'Insurance', payee: 'Desert Shield Private Client', amount: 650, every: 'month', day: 15 },
      { kind: 'utilities', name: 'Power and water', payee: 'Southern Nevada Power & Water', amount: 520, every: 'month', day: 20 },
      { kind: 'staff', name: 'Housekeeper and concierge', payee: 'Velvet Glove Household Services', amount: 1800, every: 'month', day: 25 },
      { kind: 'membership', name: 'Private club', payee: 'The Ivory Room', amount: 600, every: 'month', day: 10 }
    ]
  },
  {
    title: 'Old money',
    blurb: 'An estate in The Ridges, staff who live in, security on the gate, cars in storage.',
    bills: [
      { kind: 'mortgage', name: 'Estate mortgage', payee: 'Sterling Mojave Private Bank', amount: 28000, every: 'month', day: 1 },
      { kind: 'staff', name: 'Household staff', payee: 'Velvet Glove Household Services', amount: 14000, every: 'month', day: 25 },
      { kind: 'retainer', name: 'Private security', payee: 'Obsidian Protective Services', amount: 6500, every: 'month', day: 1 },
      { kind: 'car', name: 'Car collection', payee: 'Black Mesa Motorcars', amount: 4500, every: 'month', day: 15 },
      { kind: 'insurance', name: 'Insurance', payee: 'Desert Shield Private Client', amount: 3800, every: 'month', day: 15 },
      { kind: 'utilities', name: 'Utilities', payee: 'Southern Nevada Power & Water', amount: 1600, every: 'month', day: 20 },
      { kind: 'membership', name: 'Private club', payee: 'The Ivory Room', amount: 2500, every: 'month', day: 10 }
    ]
  }
]

export const packageFor = (dots) => PACKAGES[Math.max(0, Math.min(5, Math.round(Number(dots) || 0)))]

/** Bills from a package, ready to store, with first due dates after `today`. */
export function packageBills (dots, today, makeId) {
  return packageFor(dots).bills.map(b => normalizeBill({ ...b, id: makeId(), nextDue: firstDue(today, b.every, b.day) }, today))
}

/**
 * 0.2.1: is a payday due? `today` is the chronicle date key, `last` the payday month ('YYYY-MM')
 * last paid or recorded (empty when payday was just switched on), `day` the payday's day of the
 * month (1-28; 0 or less = off). The pay month is the month of the latest payday on or before today:
 * this month once its day is reached, else last month. A new pay month pays once, so a clock that
 * jumps past several paydays pays one. The first look only records (no payout the moment it's
 * switched on); a clock going back pays nothing.
 * -> { month, pay: boolean, record: boolean }
 */
export function paydayDue (today, last, day = 1) {
  const p = parseKey(today)
  const d = Math.round(Number(day) || 0)
  if (!p || d < 1) return { month: null, pay: false, record: false }
  const dd = Math.min(28, d)
  let y = p.y; let m = p.m
  if (p.d < dd) { m -= 1; if (m < 1) { m = 12; y -= 1 } }
  const month = `${y}-${pad(m)}`
  const lastOk = /^\d{1,6}-\d{2}$/.test(String(last ?? ''))
  if (!lastOk) return { month, pay: false, record: true }
  const cmp = (a) => { const [yy, mm] = a.split('-').map(Number); return yy * 12 + mm }
  return { month, pay: cmp(month) > cmp(last), record: cmp(month) > cmp(last) }
}

/** 0.2.1: the next payday date key after `today` (on payday itself, next month's: today's is being paid). */
export function nextPaydayDate (today, day) {
  const p = parseKey(today)
  const d = Math.min(28, Math.round(Number(day) || 0))
  if (!p || d < 1) return null
  let y = p.y; let m = p.m
  if (p.d >= d) { m += 1; if (m > 12) { m = 1; y += 1 } }
  return `${y}-${pad(m)}-${pad(d)}`
}

/** 0.2.1: 1 -> '1st', 22 -> '22nd'. */
export const ordinal = (n) => { const v = Math.round(Number(n) || 0); const t = v % 100; return `${v}${t >= 11 && t <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[v % 10] ?? 'th'}` }
