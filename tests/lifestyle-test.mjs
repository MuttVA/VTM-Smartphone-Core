// Phone: Lifestyle 0.1.0: the pure rules, plus autopay run against the real Bank store on a mocked Foundry (this client is the GM).
//   node tests/lifestyle-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const R = await import('../vtm-chronicle-phone-lifestyle/scripts/rules.js')

// --- dates
ok(R.normKey('2024-1-5') === '2024-01-05' && R.normKey('nope') === null && R.normKey('2024-02-31') === '2024-02-29', 'normKey pads and clamps')
ok(R.nextAfter('2024-01-31', 'month', 31) === '2024-02-29' && R.nextAfter('2024-02-29', 'month', 31) === '2024-03-31', 'month anchored to the 31st does not drift')
ok(R.nextAfter('2024-12-15', 'month') === '2025-01-15', 'month rolls the year')
ok(R.nextAfter('2024-12-30', 'week') === '2025-01-06', 'week adds 7 days')
ok(R.nextAfter('2024-02-29', 'year', 29) === '2025-02-28', 'leap day yearly')
ok(R.firstDue('2024-11-15', 'month', 1) === '2024-12-01' && R.firstDue('2024-11-15', 'month', 20) === '2024-11-20', 'first due is the next one')
ok(R.firstDue('2024-11-01', 'month', 1) === '2024-12-01', 'never due the same day it is added')
ok(R.daysBetween('2024-11-28', '2024-12-01') === 3 && R.dueLabel('2024-12-01', '2024-11-28') === 'Due in 3 days', 'due labels')
ok(R.dueLabel('2024-11-28', '2024-11-28') === 'Due today' && /^Was due/.test(R.dueLabel('2024-11-20', '2024-11-28')), 'today / past')

// --- 0.1.1: bills other modules make
ok(R.normalizeBill({ kind: 'tax', amount: 400, source: 'holdings:abc' }, '2024-11-01').source === 'holdings:abc' && R.KINDS.tax && R.KINDS.upkeep, 'source kept; tax and running-cost kinds')
ok(R.normalizeBill({ kind: 'upkeep', amount: 1 }, '2024-11-01').kind === 'upkeep' && R.normalizeBill({ amount: 1 }, '2024-11-01').source === '', 'upkeep kind; no source by default')

// --- money
ok(R.monthly({ amount: 300, every: 'week' }) === 1300 && R.monthly({ amount: 1200, every: 'year' }) === 100, 'monthly equivalents')
ok(R.lateFee(1150, 5) === 57.5, 'late fee percent')
for (let d = 1; d <= 5; d++) {
  const income = [0, 2200, 4500, 8000, 20000, 100000][d]
  const total = R.PACKAGES[d].bills.reduce((s, b) => s + R.monthly(b), 0)
  ok(total < income * 0.85 && total > income * 0.5, `package ${d} fits inside income (${total} of ${income})`)
}

// --- due payments
const b0 = R.normalizeBill({ amount: 100, every: 'month', nextDue: '2024-09-01', day: 1 }, '2024-08-01')
let d = R.duePayments(b0, '2024-11-15')
ok(d.payments.length === 3 && d.nextDue === '2024-12-01' && d.skipped === 0, 'three months behind -> three payments')
d = R.duePayments(b0, '2030-01-01')
ok(d.payments.length === 12 && d.skipped > 50, 'long jump capped')
ok(R.duePayments(b0, '2024-08-31').payments.length === 0, 'nothing before the date')

// --- autopay with the real Bank store
const flags = new Map()
function makeActor (id, name, dots) {
  const f = {}
  flags.set(id, f)
  return {
    id, name, hasPlayerOwner: true,
    items: [{ type: 'feature', name: 'Resources', system: { featuretype: 'background', points: dots } }],
    system: { skills: { finance: { value: 1 } } },
    getFlag: (m, k) => f[m]?.[k], setFlag: async (m, k, v) => { f[m] = f[m] || {}; f[m][k] = structuredClone(v) },
    testUserPermission: (u) => u.id === 'p1'
  }
}
const vivi = makeActor('v1', 'Vivienne', 1)
const actors = [vivi]
let today = new Date(2024, 10, 15)
const wire = []; const notes = []
const settings = new Map([['vtm-chronicle-phone-bank.bankName', 'Mojave Mutual'], ['vtm-chronicle-phone-bank.moneyTable', null], ['vtm-chronicle-phone-lifestyle.autoDraw', true], ['vtm-chronicle-phone-lifestyle.lateFeePct', 5], ['vtm-chronicle-phone-lifestyle.strikes', 2]])
let n = 0
globalThis.foundry = { utils: { randomID: () => `id${++n}`, deepClone: (x) => structuredClone(x) } }
const phoneApi = { pushNotification: async (x, u) => notes.push({ ...x, user: u.id }) }
let bankApi = null
globalThis.game = {
  user: { id: 'gm', isGM: true },
  users: Object.assign([{ id: 'gm', isGM: true }, { id: 'p1', isGM: false }], { activeGM: { id: 'gm' } }),
  actors: { get: (id) => actors.find(a => a.id === id), contents: actors },
  settings: { get: (m, k) => { if (!settings.has(`${m}.${k}`)) throw new Error('nope'); return settings.get(`${m}.${k}`) } },
  modules: {
    get: (id) => ({
      'vtm-chronicle-core': { api: { wire: { emit: (type, x) => wire.push({ type, ...x }) } } },
      'vtm-chronicle-phone': { api: phoneApi },
      'vtm-chronicle-phone-calendar': { active: true, api: { getCurrentDate: () => today } },
      'vtm-chronicle-phone-bank': { api: bankApi }
    })[id] ?? null
  }
}
globalThis.ui = { notifications: { warn () {}, info () {} } }
const B = await import('../vtm-chronicle-phone-bank/scripts/store.js')
B.setPhone(phoneApi)
bankApi = { payBill: (spec) => B.request('bill', spec), summary: () => null }
const S = await import('../vtm-chronicle-phone-lifestyle/scripts/store.js')

ok(S.todayKey() === '2024-11-15' && S.usingCalendar(), 'today from the Calendar')
await B.request('stSetBalance', { actorId: 'v1', balance: 2000, savings: 500 })
await S.applyPackage(vivi, 1)
let plan = S.getPlan(vivi)
ok(plan.bills.length === 5 && plan.bills.find(b => b.kind === 'rent').nextDue === '2024-12-01', 'Resources 1 set applied, rent due Dec 1')
let r = await S.runAll()
ok(r.paid === 0 && r.missed === 0, 'nothing due on Nov 15 except the 20th utilities... none yet')
today = new Date(2024, 10, 20)
r = await S.runAll()
ok(r.paid === 1 && B.getAccount(vivi).balance === 1860, 'utilities drawn on the 20th')
ok(notes.at(-1)?.user === 'p1' && /Autopay/.test(notes.at(-1).body), 'player notified')
ok(B.getAccount(vivi).tx[0].meta === 'Autopay · Power and water', 'bank line says autopay')
today = new Date(2024, 11, 1)
r = await S.runAll()
ok(r.paid === 1 && B.getAccount(vivi).balance === 710, 'rent on Dec 1')
r = await S.runAll()
ok(r.paid === 0, 'running twice the same day pays nothing more')
today = new Date(2024, 11, 5)
await S.runAll() // phone 65 -> 645
today = new Date(2024, 11, 15)
r = await S.runAll() // car 310 + insurance 165 = 475 -> 170 left, savings 500 untouched
ok(r.paid === 2 && B.getAccount(vivi).balance === 170, 'car and insurance on the 15th')
today = new Date(2024, 11, 20)
await S.runAll() // power 140 -> 30
today = new Date(2025, 0, 1)
r = await S.runAll() // rent 1150: 30 + 500 savings < 1150 -> missed
plan = S.getPlan(vivi)
const rent = plan.bills.find(b => b.kind === 'rent')
ok(r.missed === 1 && rent.owed === 1207.5 && rent.missed === 1 && rent.nextDue === '2025-02-01', 'rent missed: owed with 5% fee')
ok(wire.some(w => w.type === 'lifestyle.missed'), 'missed on the wire')
ok(B.getAccount(vivi).tx[0].kind === 'declined', 'bank shows a declined line')
// money comes in; the next day autopay catches up
await B.request('stPost', { actorId: 'v1', kind: 'deposit', name: 'Payday', amount: 2200 })
today = new Date(2025, 0, 2)
r = await S.runAll()
plan = S.getPlan(vivi)
ok(r.paid === 1 && plan.bills.find(b => b.kind === 'rent').owed === 0 && plan.log[0].status === 'caughtUp', 'autopay retries the next day and catches up')
// two misses in a row -> final notice
await B.request('stSetBalance', { actorId: 'v1', balance: 0, savings: 0 })
today = new Date(2025, 1, 1)
await S.runAll()
today = new Date(2025, 2, 1)
await S.runAll()
plan = S.getPlan(vivi)
const r2 = plan.bills.find(b => b.kind === 'rent')
ok(r2.missed === 2 && r2.warned && wire.some(w => w.type === 'lifestyle.overdue'), 'second miss: final notice + wire')
ok(notes.some(x => x.title === 'Final notice' && /Eviction/.test(x.body)), 'player gets the eviction notice')
ok(notes.some(x => x.user === 'gm'), 'Storyteller told on their own phone')
// pay now
await B.request('stSetBalance', { actorId: 'v1', balance: 5000 })
const pr = await S.payNow(vivi, r2.id)
ok(pr.status === 'paid' && S.getPlan(vivi).bills.find(b => b.kind === 'rent').owed === 0, 'Pay now clears it')
// manual bill: owed on its date, no charge
await S.upsertBill(vivi, { name: 'Bribe', kind: 'retainer', payee: 'Officer Kowalski', amount: 300, every: 'week', nextDue: '2025-03-03', autopay: false })
today = new Date(2025, 2, 3)
const bal = B.getAccount(vivi).balance
await S.runAll()
const bribe = S.getPlan(vivi).bills.find(b => b.name === 'Bribe')
ok(bribe.owed === 300 && B.getAccount(vivi).balance <= bal && bribe.nextDue === '2025-03-10', 'manual bill becomes due, not charged')
// paused bills skip quietly
await S.upsertBill(vivi, { ...bribe, paused: true, owed: 0, missed: 0 })
today = new Date(2025, 3, 3)
await S.runAll()
ok(S.getPlan(vivi).bills.find(b => b.name === 'Bribe').owed === 0, 'paused: nothing owed')
// forgive
await S.forgive(vivi)
ok(S.getPlan(vivi).bills.every(b => b.owed === 0), 'forgive clears everything')
// auto off
settings.set('vtm-chronicle-phone-lifestyle.autoDraw', false)
{ const a = await S.runAll(); ok(a && a.paid === 0 && a.missed === 0 && (await S.runAll({ force: true })) !== null, 'autoDraw off: nothing drawn unless forced') }

// --- 0.2.1: payday off by default; the Storyteller picks the day (Bank api.payday)
ok(!R.paydayDue('2025-05-01', '2025-04', 0).pay && R.paydayDue('2025-05-01', '2025-04', 0).month === null, 'day 0: off')
ok(R.paydayDue('2025-04-03', '', 1).record && !R.paydayDue('2025-04-03', '', 1).pay, 'first look only records the month')
ok(R.paydayDue('2025-04-03', '', 15).month === '2025-03', 'switched on before the day: this month still pays')
ok(R.paydayDue('2025-05-01', '2025-04', 1).pay && R.paydayDue('2025-05-01', '2025-04', 1).month === '2025-05', 'new month pays on the 1st')
ok(!R.paydayDue('2025-05-10', '2025-04', 15).pay && R.paydayDue('2025-05-15', '2025-04', 15).pay, 'pays on the chosen day, not before')
ok(!R.paydayDue('2025-04-20', '2025-04', 1).pay && !R.paydayDue('2025-03-20', '2025-04', 1).pay, 'same month or going back: no pay')
ok(R.paydayDue('2026-01-02', '2025-12', 1).pay && R.paydayDue('2026-01-03', '2025-11', 5).month === '2025-12', 'year rolls')
ok(R.nextPaydayDate('2025-04-10', 15) === '2025-04-15' && R.nextPaydayDate('2025-04-15', 15) === '2025-05-15' && R.nextPaydayDate('2025-12-20', 15) === '2026-01-15', 'next payday date')
ok(R.ordinal(1) === '1st' && R.ordinal(2) === '2nd' && R.ordinal(3) === '3rd' && R.ordinal(11) === '11th' && R.ordinal(22) === '22nd', 'ordinals')
settings.set('vtm-chronicle-phone-lifestyle.autoDraw', true)
game.settings.set = async (m, k, v) => { settings.set(`${m}.${k}`, v) }
bankApi.payday = (spec) => B.request('payday', { actorIds: actors.filter(a => a.hasPlayerOwner).map(a => a.id), ...spec })
bankApi.payOf = (a) => B.payOf(a)
bankApi.setPay = ({ actorId, pay }) => B.request('stPay', { actorId, pay })
settings.set('vtm-chronicle-phone-lifestyle.paydayMonth', '')
today = new Date(2025, 4, 1)
let bal0 = B.getAccount(vivi).balance
r = await S.runAll()
ok(r.payday === null && settings.get('vtm-chronicle-phone-lifestyle.paydayMonth') === '' && B.getAccount(vivi).balance === bal0 && S.nextPayday() === null, 'default: no automatic payday')
settings.set('vtm-chronicle-phone-lifestyle.paydayDay', 10)
today = new Date(2025, 4, 5)
r = await S.runAll()
ok(r.payday === null && settings.get('vtm-chronicle-phone-lifestyle.paydayMonth') === '2025-04' && B.getAccount(vivi).balance === bal0, 'switched on before the 10th: recorded, no payout')
ok(S.nextPayday('2025-05-05') === '2025-05-10', 'next payday on the 10th')
await S.setPay(vivi, 4321)
ok(S.payOf(vivi) === 4321 && S.payIsOwn(vivi), 'Storyteller sets the pay amount')
today = new Date(2025, 4, 10)
r = await S.runAll()
ok(r.payday?.count >= 1 && B.getAccount(vivi).paydayMonth === '2025-05' && B.getAccount(vivi).tx.some(t => t.amount === 4321), 'payday on the 10th pays the set amount')
r = await S.runAll()
ok(r.payday === null, 'second run the same day: no second payday')
// a manual payday in June counts; the automatic one on a jump into June skips it
await B.request('payday', { actorIds: ['v1'], month: '2025-06' })
const afterManual = B.getAccount(vivi).balance
today = new Date(2025, 5, 12)
r = await S.runAll()
ok(r.payday?.count === 0 && B.getAccount(vivi).balance <= afterManual, 'paid by hand this month: skipped')
await S.setPay(vivi, null)
ok(!S.payIsOwn(vivi), 'pay back to the money table')
settings.set('vtm-chronicle-phone-lifestyle.paydayDay', 0)
today = new Date(2025, 6, 12)
r = await S.runAll()
ok(r.payday === null && settings.get('vtm-chronicle-phone-lifestyle.paydayMonth') === '2025-06', 'switched off: nothing')

console.log(`lifestyle: ${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
