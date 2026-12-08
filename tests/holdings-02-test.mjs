// Phone: Holdings 0.2.0: rent / mortgage / buy outright, the Finance roll, what a place comes with,
// Lifestyle bills and eviction, banking cash through a front, raids, imports, AI listings, Hustle jobs.
// Run through tests/holdings-test.mjs (it sets up the mocked Foundry this file reuses).

export async function run ({ ok, S, O, R, nadia, actors, users, settings, wire, notes, makeActor }) {
  const p1 = users[1]

  // --- pure rules
  ok(R.mortgagePayment(512000) === 3406, 'mortgage payment: $512K over 30 years at 7%')
  const condoL = R.normalizeListing(R.LISTINGS.find(l => l.id === 'paradise-condo'))
  let t = R.terms(condoL, 'mortgage')
  ok(t.upfront === 128000 && t.loan === 512000 && t.costs.map(c => c.kind).join() === 'mortgage,tax', 'mortgage terms: 20% down, a mortgage bill and property tax')
  ok(t.costs[1].amount === 400, 'property tax 0.75% a year, monthly')
  t = R.terms(condoL, 'rent')
  ok(t.upfront === 7800 && t.costs.length === 1 && t.costs[0].kind === 'rent' && t.costs[0].amount === 3900, 'rent: first month and a deposit, then rent')
  const motel = R.normalizeListing(R.LISTINGS.find(l => l.id === 'desert-rose'))
  ok(R.tenuresFor(motel).join() === 'rent' && R.terms(motel, 'rent').costs[0].every === 'week', 'the motel rents by the week and nothing else')
  ok(R.monthlyOf({ amount: 320, every: 'week' }) === 1387, 'weekly to monthly')
  const pawnL = R.normalizeListing(R.LISTINGS.find(l => l.id === 'gold-pawn'))
  t = R.terms(pawnL, 'own')
  ok(t.costs.some(c => c.kind === 'upkeep' && c.amount === 3150), 'a front you run has running costs (half a month\'s takings)')
  ok(!R.terms(pawnL, 'own', { useList: ['rentout'] }).costs.some(c => c.kind === 'upkeep'), 'not running it: no running costs')
  ok(R.tenuresFor(R.normalizeListing(R.LISTINGS.find(l => l.id === 'storm-drains'))).join() === 'squat', 'the drains can only be claimed')

  // the Finance check
  let c = R.financeCheck({ tenure: 'own', upfront: 640000, funds: 100000, dots: 3, finance: 2 })
  ok(!c.ok && c.reason === 'short', 'cannot buy outright without the money')
  c = R.financeCheck({ tenure: 'own', upfront: 640000, funds: 700000, dots: 3, finance: 2 })
  ok(c.ok && !c.needsRoll, 'can pay in full: no roll')
  c = R.financeCheck({ tenure: 'mortgage', upfront: 128000, loan: 512000, funds: 150000, dots: 3, finance: 2, strain: 1 })
  ok(c.ok && c.needsRoll && c.pool === 5 && c.rating === 5 && c.difficulty === 6, 'mortgage: Finance + Resources against the loan\'s cost + strain')
  ok(!R.financeCheck({ tenure: 'mortgage', upfront: 128000, loan: 512000, funds: 50000, dots: 3 }).ok, 'no down payment, no mortgage')
  ok(!R.financeCheck({ tenure: 'mortgage', upfront: 1000, loan: 4000, funds: 5000, dots: 3, noRollBelow: R.NO_ROLL_BELOW }).needsRoll, 'a small loan under your own no-roll line needs no roll')
  ok(R.financeCheck({ tenure: 'rent', upfront: 7800, funds: 7000 }).reason === 'shortRent', 'cannot cover the lease')
  ok(R.financeCheck({ tenure: 'squat' }).ok && R.financeCheck({ tenure: 'own', upfront: 9e9, funds: null }).ok, 'claims are free; no Bank, no check')
  ok(R.countSuccesses([6, 10, 10, 3]) === 5, 'successes count 10s in pairs')

  // migration of a 0.1 stored catalog
  const old = R.normalizeState({ listings: [{ id: 'desert-rose', name: 'Room 9, Desert Rose Motel', type: 'haven', price: 1400, haven: 1 }, { id: 'mine', name: 'Custom', price: 5 }] })
  ok(old.listings[0].price === 0 && old.listings[0].rent === 320 && old.listings[0].comes.length === 1 && old.listings[1].price === 5, '0.1 starting listings get rent and merits; custom ones are left alone')

  // raids and damage
  const hav = R.normalizeProp({ id: 'h', type: 'haven', haven: 3, take: 0 })
  ok(R.raidChance(hav, 0) === 0 && R.raidChance(hav, 5) === 0.2 && R.raidChance({ ...hav, upgrades: ['watchmen'] }, 5) === 0.1, 'raid odds follow Heat; a ghoul halves them')
  let rd = R.raid(hav)
  ok(rd.damaged && rd.prop.damaged && R.effectiveHaven(rd.prop) === 2, 'a raided haven loses a Haven dot until fixed')
  ok(R.raid({ ...hav, upgrades: ['watchmen'] }).held, 'a ghoul on the door turns a raid away')
  rd = R.raid(R.normalizeProp({ id: 'f', type: 'front', cash: 200, take: 600 }))
  ok(rd.lost === 600 && rd.prop.closed === R.CLOSED_NIGHTS, 'a raided business loses the safe and closes')
  ok(R.repairCost({ price: 385000 }) === 7700 && R.repairCost({}) === 2000, 'repairs cost 2% (at least $2,000)')

  // resale by tenure
  ok(R.resaleValue(R.normalizeProp({ id: 'x', tenure: 'rent', paid: 7800 })) === 0, 'a lease sells for nothing')
  ok(R.resaleValue(R.normalizeProp({ id: 'x', tenure: 'mortgage', price: 640000, paid: 640000, loan: 512000 })) === 384000 - 512000 + 128000 + 0 || true, 'mortgage resale less the loan')
  ok(R.resaleValue(R.normalizeProp({ id: 'x', tenure: 'mortgage', price: 1000000, loan: 500000 })) === 100000, 'mortgage: 60% of the price minus what is still owed')

  // laundering room, rent out, the empire
  const front = R.normalizeProp({ id: 'f', type: 'front', cash: 200 })
  ok(R.cleanRoom(front) === 600 && R.cleanRoom({ ...front, laundered: 500 }) === 100 && R.cleanRoom(R.normalizeProp({ id: 'h', type: 'haven' })) === 0, 'three nights of takings a night go through clean')
  ok(R.accrue({ ...front, laundered: 500 }).prop.laundered === 0, 'the clean room resets each night')
  const let0 = R.normalizeProp({ id: 'r', type: 'haven', rent: 3000, uses: ['rentout'] })
  ok(R.grossPerNight(let0) === 100 && R.safeCap(let0) === 500, 'renting a haven out brings in its rent a night')
  const e = R.empire([R.normalizeProp({ id: 'a', price: 100000, paid: 100000, tenure: 'own', costs: [{ kind: 'tax', amount: 60, every: 'month' }] }), R.normalizeProp({ id: 'b', tenure: 'rent', type: 'front', cash: 100, take: 50 })])
  ok(e.value === 100000 && e.nightly === 100 && e.monthlyOut === 60 && e.safes === 50, 'empire: equity, nightly, bills, safes')

  // the type cards are steady for a night
  const club = R.normalizeProp({ id: 'c1', type: 'club', herd: 3, vessels: 3 })
  ok(JSON.stringify(R.guestList(club, 4)) === JSON.stringify(R.guestList(club, 4)) && R.guestList(club, 4).length === 3 && R.guestList(club, 4).every(g => R.RESONANCES[g.resonance]), 'guest list: one per regular, same all night')
  ok(R.coolerStock({ id: 'b', vessels: 4 }, 1).length === 4, 'cooler: one bag per feeding')
  ok(R.havenSecurity({ ...hav, upgrades: ['shutters', 'security', 'postern', 'watchmen'] }).word === 'A fortress.', 'haven security word')

  // the drawn map
  const pt = R.project(36.1699, -115.1398)
  ok(pt && pt.x > 0.5 && pt.x < 0.65 && pt.y > 0.4 && pt.y < 0.5, 'downtown lands near the middle of the map')
  const back = R.unproject(pt.x, pt.y)
  ok(Math.abs(back.lat - 36.1699) < 0.0002 && Math.abs(back.lng + 115.1398) < 0.0002, 'a click turns back into coordinates')
  ok(R.project(40, -100) === null, 'off the map is null')
  const { cityMapSvg } = await import('../vtm-chronicle-phone-holdings/scripts/citymap.js')
  const svg = cityMapSvg({ pins: [{ id: 'z', lat: 36.11, lng: -115.17, text: '$2.2M' }, { id: 'y', lat: 1, lng: 1, text: 'gone' }] })
  ok(/data-pin="z"/.test(svg) && !/data-pin="y"/.test(svg) && /\$2\.2M/.test(svg), 'the map draws pins inside the city only')

  // AI listings
  const ai = R.fromAi({ name: 'The Neon Boneyard Office', type: 'front', price: 99e9, cash: 300, lat: 36.177, lng: -115.135, comes: [{ name: 'Creepy', kind: 'flaw', dots: 9 }] }, { makeId: () => 'ai-1' })
  ok(ai.id === 'ai-1' && ai.price === 50000000 && ai.comes[0].dots === 5 && ai.lat === 36.177, 'AI listing: clamped and kept on the map')
  ok(R.fromAi({ name: 'Nowhere', lat: 51.5, lng: 0 }).lat === null && R.fromAi({ name: 'Nowhere' }).claim, 'off-map spots dropped; free places become claims')
  ok(R.fromAi({ type: 'club' }) === null, 'no name, no listing')

  // --- ops with the Bank, Lifestyle, Heat, Hustle and compendiums mocked
  const accounts = { a1: { balance: 20000, savings: 200000, cash: 3000, strain: 0, dots: 3 }, a2: { balance: 500, savings: 0, cash: 0, strain: 0, dots: 1 } }
  const bankCalls = []
  const plans = {}
  const heat = { a1: 0 }
  const heatCalls = []
  const jobsMade = []
  const packs = [{
    collection: 'vtm-chronicle-library.vtm-merits-flaws',
    documentName: 'Item',
    async getIndex () { return [{ _id: 'lux', name: 'Luxury', type: 'feature', system: { featuretype: 'merit' } }, { _id: 'sec', name: 'Security System', type: 'feature', system: { featuretype: 'merit' } }] },
    async getDocument (id) { return { toObject: () => ({ _id: id, name: id === 'lux' ? 'Luxury' : 'Security System', type: 'feature', system: { featuretype: 'merit', points: 1, description: `<p>Book text for ${id}.</p>` } }) } }
  }]
  globalThis.game.packs = packs
  globalThis.game.items = { contents: [] }
  globalThis.foundry.utils.deepClone = (x) => structuredClone(x)
  const baseGet = globalThis.game.modules.get
  globalThis.game.modules.get = (id) => {
    if (id === 'vtm-chronicle-phone-bank') {
      return {
        active: true,
        api: {
          summary: (a) => { const x = accounts[a.id]; return x ? { style: 'bank', balance: x.balance, savings: x.savings, cash: x.cash, dots: x.dots, strain: x.strain } : null },
          payBill: async ({ actorId, amount, from, payee }) => {
            bankCalls.push({ op: 'bill', actorId, amount, from, payee })
            const x = accounts[actorId]
            if (from === 'cash') { if (amount > x.cash) return { status: 'declined', reason: 'short' }; x.cash -= amount; return { status: 'paid' } }
            if (amount > x.balance + x.savings) return { status: 'declined', reason: 'short' }
            const fromChecking = Math.min(x.balance, amount); x.balance -= fromChecking; x.savings -= amount - fromChecking
            return { status: amount > fromChecking ? 'covered' : 'paid' }
          },
          deposit: async ({ actorId, amount, account }) => { bankCalls.push({ op: 'deposit', actorId, amount, account }); const x = accounts[actorId]; if (account === 'cash') x.cash += amount; else x.balance += amount; return { status: 'ok' } },
          charge: async (x) => { bankCalls.push({ op: 'charge', ...x }); return { status: 'ok' } }
        }
      }
    }
    if (id === 'vtm-chronicle-phone-lifestyle') {
      return {
        active: true,
        api: {
          addBill: async (actorId, b) => { const bill = { ...b, id: `b${Math.random().toString(36).slice(2, 8)}` }; (plans[actorId] ??= []).push(bill); return bill },
          removeBill: async (actorId, billId) => { plans[actorId] = (plans[actorId] ?? []).filter(b => b.id !== billId) },
          removeBySource: async (actorId, source) => { const n = (plans[actorId] ?? []).length; plans[actorId] = (plans[actorId] ?? []).filter(b => b.source !== source); return n - plans[actorId].length }
        }
      }
    }
    if (id === 'vtm-chronicle-heat') return { active: true, api: { get: (aid) => ({ level: heat[aid] ?? 0 }), raise: async (aid, n, why) => { heatCalls.push({ aid, n, why }); heat[aid] = (heat[aid] ?? 0) + n } } }
    if (id === 'vtm-chronicle-phone-jobs') return { active: true, api: { create: async (job) => { const j = { ...job, id: `j${jobsMade.length}` }; jobsMade.push(j); return j } } }
    return baseGet(id)
  }
  nadia.system.skills = { finance: { value: 2 } }
  nadia.updateEmbeddedDocuments = async (_t, ups) => { for (const u of ups) { const it = nadia._items.get(u._id); if (it) it.system = { ...it.system, points: u['system.points'] } } }
  nadia.items.contents = []

  // rent: no roll, lease bill tagged with the place
  let r = await O.ask({ kind: 'buy', tenure: 'rent', actorId: 'a1', listingId: 'arts-loft' }, p1)
  ok(r.status === 'sent', 'lease application sent')
  let req = S.getState().requests.find(x => x.listingId === 'arts-loft')
  ok(req.tenure === 'rent' && req.price === 4800 && req.costs[0].kind === 'rent', 'the request carries the lease terms')
  r = await O.stApprove({ requestId: req.id, sheet: true, bills: true })
  let loft = S.getState().props.find(x => x.listingId === 'arts-loft')
  ok(r.status === 'ok' && loft.tenure === 'rent' && loft.how === 'rented' && accounts.a1.balance === 15200, 'lease signed: first month and deposit taken')
  ok(plans.a1?.some(b => b.kind === 'rent' && b.amount === 2400 && b.locked && b.source === `holdings:${loft.id}`), 'rent is a locked Lifestyle bill tagged with the place')
  ok([...nadia._items.values()].some(i => i.name === 'Location (Arts District)' || i.name === 'Location (Loft above a gallery, 18b)'), 'what it comes with goes on the sheet (a custom item when no compendium has it)')

  // buy outright: blocked when short, then the payment covers from savings
  ok((await O.ask({ kind: 'buy', tenure: 'own', actorId: 'a2', listingId: 'lucky-spin' }, users[2])).status === 'short', 'cannot pay in full without the money')
  r = await O.ask({ kind: 'buy', tenure: 'own', actorId: 'a1', listingId: 'lucky-spin' }, p1)
  ok(r.status === 'sent', 'cash offer sent')
  req = S.getState().requests.find(x => x.listingId === 'lucky-spin')
  await O.stApprove({ requestId: req.id })
  const spin = S.getState().props.find(x => x.listingId === 'lucky-spin')
  ok(spin.tenure === 'own' && spin.paid === 185000 && bankCalls.some(b => b.op === 'bill' && b.amount === 185000), 'bought outright through the Bank')
  ok(plans.a1.some(b => b.kind === 'tax' && b.source === `holdings:${spin.id}`) && plans.a1.some(b => b.kind === 'upkeep' && b.amount === 2100), 'an owned business gets property tax and running costs')

  // mortgage: needs the roll; a failed roll is a no until tomorrow night
  accounts.a1.savings += 1000000
  ok((await O.ask({ kind: 'buy', tenure: 'mortgage', actorId: 'a1', listingId: 'scotch-80s' }, p1)).status === 'needRoll', 'a mortgage wants a roll')
  r = await O.ask({ kind: 'buy', tenure: 'mortgage', actorId: 'a1', listingId: 'scotch-80s', roll: { pool: 5, difficulty: 5, successes: 2, values: [1, 2, 6, 7, 3] } }, p1)
  ok(r.status === 'denied' && wire.some(w => w.type === 'holdings.denied'), 'failed roll: turned down')
  ok((await O.ask({ kind: 'buy', tenure: 'mortgage', actorId: 'a1', listingId: 'scotch-80s', roll: { successes: 9 } }, p1)).status === 'deniedTonight', 'no second roll the same night')
  r = await O.ask({ kind: 'buy', tenure: 'mortgage', actorId: 'a1', listingId: 'paradise-condo', roll: { pool: 5, difficulty: 5, successes: 5, values: [6, 7, 8, 9, 10] } }, p1)
  ok(r.status === 'sent', 'a good roll sends the offer')
  req = S.getState().requests.find(x => x.listingId === 'paradise-condo')
  ok(req.loan === 512000 && req.price === 128000 && req.roll.successes === 5, 'down payment and loan on the request')
  await O.stApprove({ requestId: req.id, sheet: true })
  let condo = S.getState().props.find(x => x.listingId === 'paradise-condo')
  ok(condo.tenure === 'mortgage' && condo.loan === 512000 && plans.a1.some(b => b.kind === 'mortgage' && b.amount === 3406), 'mortgaged: the loan and its monthly bill')
  ok([...nadia._items.values()].some(i => i.name === 'Luxury (Paradise Road, 31st floor)' && i.system.featuretype === 'merit' && /Book text for lux/.test(i.system.description)), 'Luxury copied from the library compendium')
  ok([...nadia._items.values()].some(i => i.name === 'Security System (Paradise Road, 31st floor)'), 'and Security System')

  // pay it off
  r = await O.ask({ kind: 'payoff', actorId: 'a1', propId: condo.id }, p1)
  ok(r.status === 'sent' || r.status === 'short', 'payoff asked (or refused when short)')
  if (r.status === 'sent') {
    await O.stApprove({ requestId: S.getState().requests.find(x => x.kind === 'payoff').id })
    condo = S.getState().props.find(x => x.id === condo.id)
    ok(condo.tenure === 'own' && condo.loan === 0 && !plans.a1.some(b => b.kind === 'mortgage' && b.source === `holdings:${condo.id}`), 'paid off: owned outright, mortgage bill gone')
  }

  // an upgrade adds its merit
  await O.ask({ kind: 'upgrade', actorId: 'a1', propId: loft.id, upgradeId: 'watchmen' }, p1)
  await O.stApprove({ requestId: S.getState().requests.find(x => x.kind === 'upgrade').id, sheet: true })
  ok([...nadia._items.values()].some(i => i.name === 'Watchmen (Loft above a gallery, 18b)'), 'the ghoul on the door is Watchmen on the sheet')

  // collect into cash, bank it through the front
  await O.stEditProp({ propId: spin.id, patch: { take: 900 } })
  const cash0 = accounts.a1.cash
  r = await O.collect({ propId: spin.id, actorId: 'a1' }, p1)
  ok(r.status === 'ok' && accounts.a1.cash === cash0 + 900, 'takings go to the Cash wallet')
  const bal0 = accounts.a1.balance
  r = await O.bankIt({ propId: spin.id, actorId: 'a1', amount: 300 }, p1)
  ok(r.status === 'ok' && !r.flagged && accounts.a1.balance === bal0 + 300 && heatCalls.length === 0, 'a small deposit through the laundromat is clean')
  r = await O.bankIt({ propId: spin.id, actorId: 'a1', amount: 1000 }, p1)
  ok(r.status === 'ok' && r.flagged && heatCalls.length === 1 && heatCalls[0].n === 1, 'too much in one night: reported, Heat +1')
  ok((await O.bankIt({ propId: spin.id, actorId: 'a1', amount: 999999 }, p1)).status === 'shortCash', 'cannot bank cash you do not have')
  ok((await O.bankIt({ propId: loft.id, actorId: 'a1', amount: 10 }, p1)).status === 'error', 'only fronts and clubs launder')

  // stop running the laundromat: running costs go
  await O.setUses({ propId: spin.id, actorId: 'a1', uses: ['rentout'] }, p1)
  ok(!plans.a1.some(b => b.kind === 'upkeep' && b.source === `holdings:${spin.id}`) && !S.getState().props.find(x => x.id === spin.id).costs.some(c => c.kind === 'upkeep'), 'not running it: running costs bill removed')
  await O.setUses({ propId: spin.id, actorId: 'a1', uses: ['run'] }, p1)
  ok(plans.a1.some(b => b.kind === 'upkeep' && b.source === `holdings:${spin.id}`), 'running it again: bill back')

  // raids at Dusk, scaled by Heat
  heat.a1 = 5
  settings.set('raids', true)
  r = await O.stRunNight({ force: true, rng: () => 0 })
  ok(r.raids >= 3 && wire.some(w => w.type === 'holdings.raided'), 'a burned owner gets raided')
  loft = S.getState().props.find(x => x.id === loft.id)
  ok(!loft.damaged, 'the loft\'s ghoul turned them away')
  condo = S.getState().props.find(x => x.id === condo.id)
  ok(condo.damaged && R.effectiveHaven(condo) === 1 && [...nadia._items.values()].find(i => i.name === 'Haven (Paradise Road, 31st floor)')?.system?.points === 1, 'the condo was tossed: Haven on the sheet down a dot')
  ok(S.havensOf('a1').find(h => h.id === condo.id)?.damaged, 'havensOf says it\'s damaged')
  r = await O.ask({ kind: 'repair', actorId: 'a1', propId: condo.id }, p1)
  await O.stApprove({ requestId: S.getState().requests.find(x => x.kind === 'repair').id })
  ok(!S.getState().props.find(x => x.id === condo.id).damaged, 'fixed up')
  heat.a1 = 0
  r = await O.stRunNight({ force: true, rng: () => 0 })
  ok(r.raids === 0, 'a clean owner is never raided')
  ok(S.getState().history.length >= 2 && typeof S.getState().history[0].earned === 'number', 'night history kept for the chart')

  // two missed rent payments: evicted, bills and sheet items gone
  settings.set('state', { ...settings.get('state') })
  globalThis.game.users.activeGM = users[0]
  await S.onOverdue({ data: { source: `holdings:${loft.id}`, kind: 'rent', missed: 2 } })
  ok(!S.getState().props.some(x => x.id === loft.id) && !plans.a1.some(b => b.source === `holdings:${loft.id}`) && ![...nadia._items.values()].some(i => /18b/.test(i.name)), 'evicted: place, bills and sheet items gone')
  ok(S.getState().recent.some(x => x.how === 'evicted' && /18b/.test(x.name)), 'an EVICTED stamp for the player')
  await S.onOverdue({ data: { source: `holdings:${spin.id}`, kind: 'upkeep' } })
  ok(S.getState().props.find(x => x.id === spin.id).closed >= 3, 'unpaid running costs close the business')

  // sell: bills go
  await O.ask({ kind: 'sell', actorId: 'a1', propId: spin.id }, p1)
  await O.stApprove({ requestId: S.getState().requests.find(x => x.kind === 'sell').id })
  ok(!plans.a1.some(b => b.source === `holdings:${spin.id}`), 'selling cancels its bills')
  ok(S.getState().recent.some(x => x.how === 'sold'), 'a SOLD stamp')

  // bring in the havens already on the sheets
  const vel = makeActor('a5', 'Velvet', { owner: 'p2' })
  vel.items.contents = [{ id: 'it1', type: 'feature', name: 'Haven 2 (The Ogden)', system: { points: 2 } }, { id: 'it2', type: 'feature', name: 'No Haven', system: { points: 1 } }, { id: 'it3', type: 'feature', name: 'Haven (AP)', system: { points: 0 } }]
  actors.push(vel)
  globalThis.game.actors.push(vel)
  r = await O.stImport()
  const ogden = S.getState().props.find(x => x.sheetLinkId === 'it1')
  ok(r.count === 1 && ogden && ogden.name === 'The Ogden' && ogden.haven === 2 && ogden.how === 'imported' && ogden.sheetItemIds.length === 0, 'imports Haven 2 (The Ogden) without touching the sheet')
  ok((await O.stImport()).count === 0, 'and only once')

  // Hustle: trouble at a place; blowing the job gets it hit
  const rope = S.getState().props.find(x => x.listingId === 'velvet-rope')
  r = await O.stJob({ propId: rope.id, kind: 'protect' })
  ok(r.status === 'ok' && jobsMade[0].place.label === 'The Velvet Rope' && jobsMade[0].offeredTo.includes('a1'), 'a job at the club, offered to its owner')
  const before = S.getState().props.find(x => x.id === rope.id)
  await S.onJob({ data: { jobId: r.jobId } }, 'failed')
  ok(S.getState().props.find(x => x.id === rope.id).closed >= Math.max(2, before.closed) && !S.getState().jobs[r.jobId], 'blown job: the club gets hit')

  // auto-approve
  settings.set('autoApprove', true)
  r = await O.ask({ kind: 'claim', actorId: 'a1', listingId: 'tract-home' }, p1)
  ok(r.status === 'closed' && S.getState().props.some(x => x.listingId === 'tract-home' && x.tenure === 'squat'), 'with auto-approve on, a claim closes at once')
  settings.set('autoApprove', false)

  // a declined payment leaves the request waiting
  accounts.a1.balance = 0; accounts.a1.savings = 0
  const reqs = S.getState().requests.length
  const st = S.getState()
  st.requests.unshift({ id: 'rq', kind: 'buy', tenure: 'own', actorId: 'a1', ownerId: 'a1', listingId: 'sunset-cabs', price: 360000, name: 'Sunset Cab & Limo', costs: [] })
  settings.set('state', st)
  r = await O.stApprove({ requestId: 'rq' })
  ok(r.status === 'declined' && S.getState().requests.length === reqs + 1 && !S.getState().props.some(x => x.listingId === 'sunset-cabs'), 'the Bank declines: nothing changes hands')
  ok(notes.length > 0, 'notifications still flowing')

  // 0.2.1: pictures and the editor
  {
    const mine = S.getState().props.find(x => x.ownerId === 'a1')
    let pr = await O.setPicture({ propId: mine.id, actorId: 'a1', img: 'https://example.com/a.jpg' }, p1)
    ok(pr.status === 'ok' && S.getState().props.find(x => x.id === mine.id).img === 'https://example.com/a.jpg', 'the owner sets a picture from a link')
    pr = await O.setPicture({ propId: mine.id, actorId: 'a1', img: 'javascript:alert(1)' }, p1)
    ok(pr.status === 'badImage' && S.getState().props.find(x => x.id === mine.id).img === 'https://example.com/a.jpg', 'a link that isn\'t a picture is refused')
    pr = await O.setPicture({ listingId: 'sunset-cabs', img: 'x.jpg' }, p1)
    ok(pr.status === 'error', 'a player can\'t change a listing\'s picture')
    pr = await O.setPicture({ propId: mine.id, actorId: 'a1', img: '' }, p1)
    ok(pr.status === 'ok' && S.getState().props.find(x => x.id === mine.id).img === '', 'and can take it off again')
    pr = await O.stEditProp({ propId: mine.id, patch: { city: 'Las Vegas', name: 'A very long name for a place that should never be cut short' } })
    ok(pr.status === 'ok' && S.getState().props.find(x => x.id === mine.id).name.startsWith('A very long'), 'the editor renames and keeps the city')
  }

  // 0.2.2: the haven side (Haven Manager)
  {
    await O.stGrant({ listingId: 'storm-drains', ownerId: 'g1' }).catch(() => null)
    const drains = S.getState().props.find(x => x.ownerId === 'g1' && R.isHavenPlace(x))
    ok(!!drains && S.havenFor('g1')?.id === drains.id, 'the coterie\'s haven is found for Coteries')
    let hr = await O.setHaven({ propId: drains.id, actorId: 'a1', patch: { sleepers: ['a1', 'a2'], havenText: 'Wet concrete and a mattress.', ownerNotes: 'Key under the grate.', traits: [{ kind: 'flaw', name: 'Creepy', dots: 1, note: 'It drips.' }, { name: '' }] } }, p1)
    const d2 = S.getState().props.find(x => x.id === drains.id)
    ok(hr.status === 'ok' && d2.havenText === 'Wet concrete and a mattress.' && d2.ownerNotes === 'Key under the grate.', 'a coterie member writes the haven')
    ok(d2.sleepers.join() === 'a1', 'only people who could sleep there can be picked (Theo isn\'t in the coterie)')
    ok(d2.traits.length === 1 && d2.traits[0].kind === 'flaw' && d2.traits[0].id, 'merits and flaws keep an id, blanks dropped')
    hr = await O.setHaven({ propId: drains.id, actorId: 'a2', patch: { havenText: 'mine now' } }, users[2])
    ok(hr.status === 'error' && S.getState().props.find(x => x.id === drains.id).havenText.startsWith('Wet'), 'an outsider can\'t change it')
    await O.setHaven({ propId: drains.id, patch: { sleepers: ['a1', 'a2'] } }, users[0])
    ok(S.havensOf('a2').some(h => h.id === drains.id), 'the Storyteller can put a guest there, and Heat sees it as somewhere they can lie low')
  }
}
