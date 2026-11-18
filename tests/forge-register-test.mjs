// Forge 0.28.0: the Register of organizations and the boons ledger, in Node.
//   node tests/forge-register-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const MOD = 'vtm-chronicle-forge'

const R = await import('../vtm-chronicle-forge/scripts/register.js')

// --- records
const o = R.normalizeOrg({ name: 'The Rack Rats', kindLine: 'a Nosferatu gang', aliases: ['rack rats', 'Ned\'s crew'], standing: 9, clock: { label: 'Take the Rack', size: 5, filled: 99 }, ties: [{ name: 'The Prince\'s Court', relation: 'nonsense' }, { relation: 'ally' }] })
ok(o.aliases.join() === "Ned's crew", 'an alias that is its own name is dropped')
ok(o.standing === 3 && R.standingName(o.standing) === 'Sworn', 'standing kept on the track')
ok(o.clock.size === 6 && o.clock.filled === 6 && R.clockDue(o), 'an odd clock size becomes 6, filled at most its size, and comes due')
ok(o.ties.length === 1 && o.ties[0].relation === 'wary', 'ties cleaned')
ok(o.category === 'coterie', `category guessed from the name (${o.category})`)
ok(R.normalizeOrg({ name: 'The Second Inquisition cell of Chicago' }).category === 'hunters' && R.normalizeOrg({ name: 'Camarilla court' }).category === 'sect', 'more guesses')
ok(R.claims(o, 'Rack Rats (the gang)') && R.claims(o, "ned's crew") && !R.claims(o, 'Rats'), 'claims by any name, with or without The')
ok(R.textNames(o, 'a ghoul who runs errands for the Rack Rats') && !R.textNames(o, 'a rat in the rack'), 'a request names it')
ok(R.stepStanding(R.normalizeOrg({ standing: -3 }), -1).standing === -3 && R.stepStanding(R.normalizeOrg({}), 1).standing === 1, 'standing steps')
ok(R.resetClock(o).clock.filled === 0 && R.advanceClock(R.resetClock(o)).clock.filled === 1, 'clock advance and reset')

// --- adopted from a Forge lore journal
const spec = {
  kind: 'organization', subtype: 'gang', name: 'The Rack Rats', summary: 'Nosferatu information brokers. They sell to all sides.',
  sections: [{ title: 'Public face', text: 'Harmless sewer gossips.' }, { title: 'Purpose', text: 'Own every secret in the Rack.' }, { title: 'Territory', text: 'The flooded garage under Brickell. And the storm drains.' }],
  entries: [{ title: 'Members', items: [{ label: 'Ned Calloway (fixer)', text: '' }, { label: 'Dmitri Volkov', text: '' }] }, { title: 'Allies', items: [{ label: 'The Larkspur', text: 'Rosa pays well.' }] }, { title: 'Rivals', items: [{ label: 'The Baron\'s Dogs', text: '' }] }, { title: 'Resources', items: [{ label: 'A camera network', text: '' }] }],
  gm: { secrets: 'Ned sells to the Second Inquisition.', hooks: [], entries: [{ title: 'Current moves', items: [{ label: 'Blackmail the Seneschal', text: '' }] }, { title: 'Internal fractures', items: [{ label: 'Dmitri wants out', text: '' }] }] }
}
const a = R.orgFromLore(spec, { journalName: 'The Rack Rats', place: 'Brickell' })
ok(a.wants === 'Own every secret in the Rack.' && a.face === 'Harmless sewer gossips.', 'wants and face from its sections')
ok(/Second Inquisition/.test(a.secrets) && /Fracture: Dmitri wants out/.test(a.secrets), 'secrets and fractures stay GM-only')
ok(a.clock.label === 'Blackmail the Seneschal' && a.clock.filled === 0, 'its next move from its current moves')
ok(a.ties.map(t => `${t.name}:${t.relation}`).join() === "The Larkspur:ally,The Baron's Dogs:rival", 'ties from allies and rivals')
ok(a.places.join() === 'Brickell,The flooded garage under Brickell.' && a.holdings.join() === 'A camera network', 'places and holdings')
ok(a.listed.join() === 'Ned Calloway,Dmitri Volkov' && a.category === 'coterie', 'members it lists, and a gang is a coterie')

// --- its people
const cast = [
  { id: 'ned', name: 'Ned Calloway', what: 'Nosferatu', place: 'Brickell', groups: [] },
  { id: 'dm', name: 'Dmitri Volkov', what: 'mortal', place: 'The Larkspur', groups: [] },
  { id: 'kid', name: 'Kid Vega', what: 'ghoul', place: 'Rack Rats', groups: [] },
  { id: 'boss', name: 'Mother Sloane', what: 'Nosferatu', place: '', groups: ['The Rack Rats'] },
  { id: 'x', name: 'Unrelated', what: '', place: 'Elsewhere', groups: [] }
]
const people = R.membersOf({ ...a, ranks: { boss: 'Leader' }, excluded: ['dm'] }, cast)
ok(people.map(p => p.name).join() === 'Mother Sloane,Kid Vega,Ned Calloway', `people: the leader first, by place, coterie and list, minus the excluded (${people.map(p => p.name)})`)
ok(R.membersOf({ ...a, members: ['x'] }, cast).some(p => p.id === 'x'), 'someone added by hand')

// --- boons
const boons = [
  { id: 'b1', debtor: 'Rosa Delacroix', creditor: 'Ned Calloway', level: 'major', what: 'hiding her ghoul' },
  { id: 'b2', debtor: 'The Rack Rats', creditor: 'The Prince\'s Court', level: 'Blood', status: 'called' },
  { id: 'b3', debtor: 'Mack Ferris', creditor: 'Rosa Delacroix', level: 'Trivial', status: 'paid' },
  { id: 'b4', debtor: 'Zelda Marsh', creditor: 'Kid Vega', level: 'nonsense' }
].map(R.normalizeBoon)
ok(boons[0].level === 'Major' && boons[3].level === 'Minor' && boons[0].status === 'owed', 'boons cleaned')
ok(R.boonLine(boons[1]) === "The Rack Rats owes The Prince's Court a Blood boon: called in", R.boonLine(boons[1]))
ok(R.boonsOf(boons, R.namesOf(a)).owes.length === 1 && R.boonsOf(boons, 'Rosa Delacroix').owes.length === 1 && R.boonsOf(boons, 'Rosa Delacroix').owed.length === 1, 'boons of a person and of an organization')

// --- a request
const orgs = [{ ...a, id: 'o1', standing: -1, people }, { ...R.normalizeOrg({ name: "The Prince's Court", wants: 'Order.', secrets: 'The Prince is in torpor.' }), id: 'o2', people: [] }, { ...R.normalizeOrg({ name: 'Baron\'s Dogs', places: ['Little Havana'] }), id: 'o3', people: [] }]
const got = R.registerFor(orgs, boons, { request: 'A ghoul courier for the Rack Rats who knows Rosa' })
ok(/^ORGANIZATIONS OF THE CHRONICLE[^\n]*\nThe Rack Rats; The Prince's Court; Baron's Dogs/.test(got.text), 'every name')
ok(got.picked.join() === 'The Rack Rats', 'the one it names')
ok(/- The Rack Rats, .*Standing with the coterie: Cold\. Next move: Blackmail the Seneschal \(0 of 6\)/.test(got.text), 'its line: standing and next move')
ok(/People: Mother Sloane \(Leader\), Kid Vega, Ned Calloway/.test(got.text), 'its people with their ranks')
ok(!/torpor|Second Inquisition/.test(got.text), 'no secret is ever sent')
ok(/BOONS AND DEBTS[\s\S]*Rosa Delacroix owes Ned Calloway a Major boon \(hiding her ghoul\)[\s\S]*The Rack Rats owes The Prince's Court a Blood boon: called in/.test(got.text), 'the boons of whom it names and of the organization')
ok(!/Mack Ferris owes/.test(got.text), 'a paid boon is not sent')
ok(got.keys.includes('org:o1') && got.keys.includes('boon:b1') && got.boons === 2, 'keys and count')
const through = R.registerFor(orgs, boons, { request: 'what does she want?', castPicked: ['Kid Vega'] })
ok(through.picked.join() === 'The Rack Rats' && /Zelda Marsh owes Kid Vega/.test(through.text), 'the organization and boons of someone the cast sent')
ok(R.registerFor(orgs, boons, { request: 'trouble in Little Havana' }).picked.join() === "Baron's Dogs", 'an organization at a place the request names')
const later = R.registerFor(orgs, boons, { request: 'the Rack Rats again', skip: new Set(['org:o1', 'boon:b2']), followUp: true })
ok(later.text === '', 'a follow-up sends only what is new, and not the names again')
ok(R.registerFor([], [], { request: 'x' }).text === '', 'nothing in the Register, nothing sent')
ok(R.registerFor(orgs, boons, { request: 'Rack Rats', lineMax: 80 }).text.split('\n').some(l => l.startsWith('- The Rack Rats') && l.length <= 82 && l.endsWith('…')), 'a line is cut to its room')

// --- the journal pages
const md = R.recordMarkdown({ ...a, standing: 1 }, { members: people, boons: R.boonsOf(boons, R.namesOf(a)) })
ok(/\*\*Standing with the coterie:\*\* Noticed/.test(md) && /## Secret \(GM only\)/.test(md) && /@UUID\[Actor\.boss\]\{Mother Sloane\}, Leader/.test(md) && /## Boons/.test(md), 'the readable record')
const ledger = R.ledgerMarkdown(boons)
ok(ledger.indexOf('## In play') < ledger.indexOf('## Settled') && /Settled\n- Mack Ferris/.test(ledger), 'the ledger: in play, then settled')

// --- the live world (stand-in Foundry)
const flagsOf = obj => ({
  getFlag: (scope, key) => obj.flags?.[scope]?.[key],
  async setFlag (scope, key, v) { obj.flags[scope] ??= {}; obj.flags[scope][key] = structuredClone(v) },
  async unsetFlag (scope, key) { delete obj.flags?.[scope]?.[key] }
})
const coll = arr => Object.assign(arr, { contents: arr, get: id => arr.find(x => x.id === id) })
let uid = 0
const mkPage = (j, d) => {
  const p = { id: `p${++uid}`, name: d.name, sort: d.sort ?? 0, text: d.text ?? {}, flags: structuredClone(d.flags ?? {}) }
  Object.assign(p, flagsOf(p), {
    async update (u) { for (const [k, v] of Object.entries(u)) { if (k === 'name') p.name = v; else if (k === 'text') p.text = v; else { const [, scope, key] = k.split('.'); p.flags[scope] ??= {}; p.flags[scope][key] = structuredClone(v) } } },
    async delete () { j.pages.splice(j.pages.indexOf(p), 1) }
  })
  return p
}
const journals = coll([])
globalThis.CONST = { JOURNAL_ENTRY_PAGE_FORMATS: { MARKDOWN: 2 }, DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0 } }
globalThis.foundry = { utils: { randomID: () => `r${++uid}` } }
globalThis.JournalEntry = {
  async create (d) {
    const j = { id: `j${++uid}`, name: d.name, flags: structuredClone(d.flags ?? {}), pages: coll([]) }
    Object.assign(j, flagsOf(j), { async createEmbeddedDocuments (t, list) { const made = list.map(x => mkPage(j, x)); j.pages.push(...made); return made } })
    for (const p of d.pages ?? []) j.pages.push(mkPage(j, p))
    journals.push(j)
    return j
  }
}
const lore = { id: 'lj', name: 'The Rack Rats', flags: { [MOD]: { generated: true, kind: 'lore', spec, place: 'Brickell' } } }
Object.assign(lore, flagsOf(lore))
journals.push(lore)
const actor = (id, name, flags = {}) => { const x = { id, name, type: 'spc', system: { spcType: 'vampire', biography: '<p>Someone with a long enough story to be in the cast of the chronicle.</p>' }, flags, items: coll([]), prototypeToken: {}, hasPlayerOwner: false }; return Object.assign(x, flagsOf(x)) }
globalThis.game = { user: { isGM: true }, journal: journals, actors: coll([actor('ned', 'Ned Calloway'), actor('rosa', 'Rosa Delacroix', { [MOD]: { place: 'The Larkspur' } })]), coteries: { getAllCoteries: () => [{ id: 'c1', name: 'The Baron\'s Dogs', system: { members: ['Actor.rosa'] } }], getDomain: () => ({ sect: 'Anarch', territoryName: 'Little Havana', resources: [{ name: 'A chop shop' }], knownRumors: 'Loud.' }) } }

const RW = await import('../vtm-chronicle-forge/scripts/register-world.js')
ok(RW.getOrgs().length === 0 && !RW.findRegister(), 'nothing is written until something is saved')
const cand = RW.adoptable()
ok(cand.map(c => c.name).join() === "The Baron's Dogs,The Rack Rats", `what could be adopted (${cand.map(c => c.name)})`)
const rats = await RW.saveOrg(cand.find(c => c.name === 'The Rack Rats').make())
const dogs = await RW.saveOrg(cand.find(c => c.name === "The Baron's Dogs").make())
ok(RW.findRegister() && RW.getOrgs().length === 2 && RW.adoptable().length === 0, 'adopted, and no longer offered')
ok(dogs.places[0] === 'Little Havana' && dogs.holdings[0] === 'A chop shop' && dogs.members[0] === 'rosa' && /Anarch/.test(dogs.kindLine), 'a coterie adopted from the Coteries module')
ok(RW.peopleOf(RW.getOrg(rats.id)).map(p => p.name).join() === 'Ned Calloway', 'the Rack Rats\' people from the cast (Ned is listed)')
await RW.saveOrg({ ...RW.getOrg(rats.id), standing: -2, ranks: { ned: 'Fixer' } })
ok(RW.getOrg(rats.id).standing === -2 && RW.getOrg(rats.id).ranks.ned === 'Fixer', 'saved')
const page = RW.findRegister().pages.get(rats.id)
ok(/Hostile/.test(page.text.markdown) && /Ned Calloway\}, Fixer/.test(page.text.markdown), 'its page is kept in step')
await RW.saveBoons([{ debtor: 'Rosa Delacroix', creditor: 'The Rack Rats', level: 'Major', what: 'a ghoul hidden' }])
ok(RW.getBoons()[0].id && RW.findRegister().pages.find(p => p.getFlag(MOD, 'ledger')).text.markdown.includes('Rosa Delacroix owes The Rack Rats a Major boon'), 'the ledger saved, with an id, and its page')
ok(/## Boons\n- Rosa Delacroix owes The Rack Rats/.test(RW.findRegister().pages.get(rats.id).text.markdown), 'the organization\'s page lists its boons')
const ctx = RW.registerContext('Ned has a job for the coterie', undefined, { castPicked: ['Ned Calloway'] })
ok(ctx.picked.join() === 'The Rack Rats' && /Rosa Delacroix owes The Rack Rats/.test(ctx.text), 'a request about Ned brings his organization and its boons')
ok(RW.registerContext('anything', { use: false }).text === '', 'switched off, nothing sent')
await RW.deleteOrg(dogs.id)
ok(RW.getOrgs().length === 1, 'deleted')
const L = await import('../vtm-chronicle-forge/scripts/libraries.js')
ok(L.classifyJournal({ [MOD]: { isRegister: true } }, 50000).eligible === false, 'the Register is never a lore journal')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
