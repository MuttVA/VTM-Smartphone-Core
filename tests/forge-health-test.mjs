// Forge 0.32.0: the health check, in Node.
//   node tests/forge-health-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const H = await import('../vtm-chronicle-forge/scripts/health.js')
ok(H.healthReport({}).length === 0 && H.healthSummary([]) === 'All well', 'no facts, no findings')

const f = {
  connection: { configured: false },
  rules: { installed: true, enabled: false },
  memory: { sections: 4, filled: 0 },
  lore: { on: 0 },
  cast: [{ name: 'Rosa', place: 'Larkspur' }, { name: 'Ines', place: '' }],
  orgs: [{ name: 'The Night Shift', people: 0, clock: '', due: false }, { name: 'Anarchs', people: 3, clock: 'Take the docks', due: true }],
  missingMembers: [{ org: 'Anarchs', count: 1 }],
  adoptable: 2,
  boons: [{ debtor: 'Rosa', creditor: 'the anarchs', live: true }, { debtor: 'Rosa', creditor: 'Mr Nobody', live: true }, { debtor: 'Ghost', creditor: 'Rosa', live: false }],
  known: ['Rosa', 'Ines', 'Anarchs'],
  history: { recaps: 3, stale: 1, digest: true },
  sessions: [{ name: 'Session 4', log: true, recap: false }, { name: 'Session 3', log: true, recap: true, saved: false, pending: 2 }, { name: 'Session 2', log: true, recap: true, saved: true }],
  toCreate: 5,
  threads: [{ title: 'Who killed Ruiz', status: 'open', detail: '' }, { title: 'The docks', status: 'open', detail: 'Anarchs moving.' }, { title: 'Old', status: 'dormant', detail: '' }]
}
const r = H.healthReport(f)
const has = (level, re) => r.some(x => x.level === level && re.test(x.text))
ok(r[0].level === 'problem' && r.findIndex(x => x.level === 'tip') > r.findIndex(x => x.level === 'stale'), 'worst first')
ok(has('problem', /connection is not set up/) && r.find(x => /connection/.test(x.text)).where === 'connection', 'the connection, and where to fix it')
ok(has('problem', /Memory is empty/) && has('tip', /switched off/) && has('tip', /No journals are in the Lore library/), 'memory and libraries')
ok(has('tip', /1 person with no place or coterie: Ines/), 'cast with no place')
ok(has('stale', /come due: Anarchs/) && has('tip', /nobody in them: The Night Shift/) && has('tip', /no next move on a clock: The Night Shift/), 'the Register')
ok(has('problem', /Anarchs lists 1 member whose actor no longer exists/) && has('tip', /2 organizations and coteries from your lore could be adopted/), 'missing members, adoptable')
ok(has('tip', /name 1 party who are neither.*: Mr Nobody/) && !r.some(x => /Ghost/.test(x.text)), `boons: a leading "the" and a settled boon are fine (${r.find(x => x.area === 'Boons')?.text})`)
ok(has('stale', /missing 1 session/), 'the history')
ok(has('stale', /Session 4 was played .* never wrapped up/) && has('stale', /Session 3 is wrapped up but its recap is not in the Chronicle History/) && has('tip', /proposes 2 changes/) && !r.some(x => /Session 2/.test(x.text)), 'sessions')
ok(has('tip', /5 people .* have no actor yet/) && has('tip', /1 open thread with no word on where it stands: Who killed Ruiz/), 'people and threads')
ok(H.healthSummary(r) === `3 problems, 4 to bring up to date, ${r.filter(x => x.level === 'tip').length} suggestions`, H.healthSummary(r))

const good = H.healthReport({ connection: { configured: true, model: 'm' }, memory: { filled: 3 }, cast: [{ name: 'A', place: 'B' }], orgs: [{ name: 'O', people: 1, clock: 'x' }], history: { recaps: 2, stale: 0, digest: true } })
ok(good.every(x => x.level === 'ok') && good.length === 5 && H.healthSummary(good) === 'All well', 'all well says so')
ok(H.healthReport({ history: { recaps: 2, digest: false } })[0].text.includes('no story so far yet'), 'recaps with no story')
ok(H.healthReport({ threads: Array.from({ length: 16 }, (_, i) => ({ title: `t${i}`, status: 'open', detail: 'd' })) }).some(x => /16 open threads/.test(x.text)), 'too many open threads')

// --- the world (stand-in Foundry)
const MOD = 'vtm-chronicle-forge'
const coll = arr => Object.assign(arr, { contents: arr, get: id => arr.find(x => x.id === id), find: arr.find.bind(arr), filter: arr.filter.bind(arr) })
const flagged = (id, name, flags, pages = []) => ({ id, name, flags: { [MOD]: flags }, getFlag: (m, k) => flags[k], pages: coll(pages) })
const orgPage = { id: 'p1', name: 'The Night Shift', getFlag: (m, k) => (k === 'org' ? { name: 'The Night Shift', members: ['gone'] } : undefined) }
globalThis.game = {
  user: { isGM: true },
  modules: new Map(),
  settings: { get: () => undefined },
  actors: coll([]),
  journal: coll([
    flagged('r', 'VtM Chronicle Register (GM only)', { isRegister: true, boons: [{ debtor: 'Nobody', creditor: 'Somebody' }], threads: [] }, [orgPage]),
    flagged('s1', 'Session 5', { generated: true, kind: 'session', liveLog: [{ text: 'x' }] })
  ])
}
const W = await import('../vtm-chronicle-forge/scripts/health-world.js')
let world = null
let err = null
try { world = W.healthCheck() } catch (e) { err = e }
ok(!err && Array.isArray(world), `the world check runs on a bare world (${err?.message})`)
ok(world?.some(x => /The Night Shift lists 1 member whose actor no longer exists/.test(x.text)) && world?.some(x => /Session 5 was played/.test(x.text)) && world?.some(x => /Nobody/.test(x.text)), 'the world check finds them')
ok(world?.some(x => /connection is not set up/.test(x.text)), 'the connection is read')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
