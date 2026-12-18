// Forge 0.62.0: the "Phone & city" plan (phone-plan.js), the blueprint phone block, and carrying a
// plan out on mocked phone apps (phone-world.js), in Node.
//   node tests/forge-phone-setup-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const S = '../vtm-chronicle-forge/scripts/'
const P = await import(`${S}phone-plan.js`)
const BP = await import(`${S}blueprint.js`)
const fs = await import('node:fs')

// ---- numbers
ok(P.phoneDigits('(702) 555-0142') === '7025550142', 'digits: ten')
ok(P.phoneDigits('1-702-555-0142') === '7025550142', 'digits: leading 1 dropped')
ok(P.phoneDigits('555-0142') === '5550142', 'digits: seven')
ok(P.phoneDigits('12345') === '', 'digits: too short')
ok(P.formatPhone('7025550142') === '(702) 555-0142', 'format: ten')

// ---- reading a block
const w1 = []
const { plan } = P.readPhoneBlock({
  number: '702.555.0142',
  unlisted: true,
  contacts: ['Vincent Graves', { who: 'Dahlia', as: 'Marco', favourite: true, note: 'owes her' }, { as: 'nobody' }],
  places: [{ label: 'Back room', where: 'Golden Calf, Fremont', kind: 'Business', show: 'public' }, { where: '200 W Sahara', kind: 'castle', show: 'friends' }, {}],
  holdings: [{ name: 'Condo', tenure: 'renting', rent: '$1,800', type: 'haven' }, { name: 'Club Nyx', type: 'nightclub' }, { type: 'haven' }],
  tinder: { age: 12, prompts: [{ q: 'Best night', a: 'Fremont at 3am' }, { q: 'no answer' }], for: 'Vincent Graves', resonance: 'spicy', difficulty: 20 }
}, w1)
ok(plan.number === '(702) 555-0142', 'block: number cleaned')
ok(plan.hideCallerId === true, 'block: unlisted = hide caller ID')
ok(plan.contacts.length === 2 && plan.contacts[0].who === 'Vincent Graves' && plan.contacts[1].favorite && plan.contacts[1].as === 'Marco', 'block: contacts (string and object, favourite spelling)')
ok(w1.some(w => w.includes('contact 3')), 'block: contact without who warned')
ok(plan.places.length === 2 && plan.places[0].kind === 'business' && plan.places[0].show === 'everyone', 'block: place kind lower-cased, public = everyone')
ok(plan.places[1].kind === 'pin' && plan.places[1].show === 'gm' && plan.places[1].label === '200 W Sahara', 'block: bad kind/show fall back, label from where')
ok(w1.some(w => w.includes('castle')) && w1.some(w => w.includes('friends')), 'block: bad kind/show warned')
ok(plan.airbnb.length === 2 && plan.airbnb[0].tenure === 'rent' && plan.airbnb[0].rent === 1800 && plan.airbnb[0].livesHere === true, 'block: holdings alias, tenure, money, haven lives there')
ok(plan.airbnb[1].type === 'club' && plan.airbnb[1].livesHere === false && plan.airbnb[1].haven === 0, 'block: nightclub = club, nobody sleeps there')
ok(plan.tinder.age === 18 && plan.tinder.prompts.length === 1 && plan.tinder.for[0] === 'Vincent Graves' && plan.tinder.resonance === '' && plan.tinder.difficulty === 9, 'block: tinder clamps and lists')
ok(P.readPhoneBlock({ tinder: { on: false } }).plan === null, 'block: tinder off + nothing else = no plan')
ok(P.readPhoneBlock(null).plan === null && P.readPhoneBlock({}).plan === null, 'block: empty = no plan')
const w2 = []
ok(P.readPhoneBlock({ number: '123' }, w2).plan === null && w2.length === 1, 'block: bad number alone = no plan, warned')
ok(P.readPhoneBlock({ tinder: true }).plan.tinder.interest === 60, 'block: tinder true = a default profile')

// ---- lines, summary, round trip
const lines = P.phoneLines(plan)
ok(lines[0].app === 'calls' && lines[0].text.includes('no caller ID'), 'lines: calls first')
ok(lines.filter(l => l.app === 'contacts').length === 2 && lines.some(l => l.app === 'tinder'), 'lines: one per entry')
ok(P.phoneSummary(plan) === 'number (702) 555-0142, 2 contacts, 2 map pins, 2 Airbnb places, Tinder profile', 'summary line')
const again = P.readPhoneBlock(P.phoneBlock(plan)).plan
ok(JSON.stringify(again) === JSON.stringify({ ...plan }), 'phoneBlock -> readPhoneBlock round trip')
const copy = JSON.parse(JSON.stringify(plan))
P.dropPhoneEntry(copy, 'contacts', 0)
P.dropPhoneEntry(copy, 'tinder')
P.dropPhoneEntry(copy, 'calls')
ok(copy.contacts.length === 1 && !copy.tinder && !copy.number && !copy.hideCallerId, 'drop entries')
const merged = P.mergePhone(copy, { contacts: [{ who: 'dahlia', as: 'M' }, { who: 'Sterling', as: 'S' }], number: '(702) 555-0000' })
ok(merged.contacts.length === 2 && merged.contacts[0].as === 'M' && merged.number === '(702) 555-0000' && merged.places.length === 2, 'merge: same who replaced, new added, others kept')

// ---- names
const folks = [{ id: 'a', name: 'Vincent Graves' }, { id: 'b', name: 'Vincent Moreau' }, { id: 'c', name: 'Dahlia du Pont' }]
ok(P.matchByName('Vincent Graves', folks)?.id === 'a', 'name: exact')
ok(P.matchByName('Vincent', folks) === null, 'name: two Vincents = none')
ok(P.matchByName('dahlia', folks)?.id === 'c', 'name: first name')
ok(P.matchByName('du Pont', folks)?.id === 'c', 'name: contains')

// ---- example in the code and the docs both read clean
const wEx = []
ok(!!P.readPhoneBlock(P.PHONE_EXAMPLE, wEx).plan && !wEx.length, 'PHONE_EXAMPLE reads without warnings')
for (const f of ['quick-spc-blueprint.example.json', 'character-blueprint.example.json']) {
  const json = JSON.parse(fs.readFileSync(new URL(`../vtm-chronicle-forge/docs/${f}`, import.meta.url), 'utf8'))
  const wd = []
  const r = P.readPhoneBlock(json.phone, wd)
  ok(!!r.plan && !wd.length, `docs/${f}: phone block reads without warnings (${wd.join('; ')})`)
}

// ---- the blueprint carries it
const ctx = { tab: 'create', options: {}, coteries: [], people: [] }
const r = BP.readBlueprint({ format: BP.BLUEPRINT_FORMAT, generator: 'create', request: 'x', phone: { number: '7025550142', contacts: ['Vincent Graves'] } }, ctx)
ok(r.ok && r.data.phone?.number === '(702) 555-0142' && r.summary.phone.includes('1 contact'), 'blueprint: phone read + summary')
const st = { request: '', brief: {}, nightfeed: null, phone: P.newPhone() }
const ch = BP.applyBlueprint(st, r.data, { tab: 'create', mode: 'replace' })
ok(ch.includes('phone & city') && st.phone.number === '(702) 555-0142' && st.phone.open, 'blueprint: apply fills the fold-out')
const out = BP.exportBlueprint(st, 'create')
ok(out.phone?.number === '(702) 555-0142' && out.phone.contacts[0].who === 'Vincent Graves', 'blueprint: export writes the phone block')
const r0 = BP.readBlueprint({ format: BP.BLUEPRINT_FORMAT, generator: 'create', request: 'y' }, ctx)
BP.applyBlueprint(st, r0.data, { tab: 'create', mode: 'replace' })
ok(!P.phoneChosen(st.phone), 'blueprint: replace without a phone block clears it')

// ---- carrying it out on mocked apps
const flags = {}
const mkActor = (id, name, type = 'spc') => ({
  id, name, type, img: 'tokenizer/marco.webp', flags: {},
  getFlag: (s, k) => flags[`${id}.${s}.${k}`],
  setFlag: async (s, k, v) => { flags[`${id}.${s}.${k}`] = JSON.parse(JSON.stringify(v)) },
  unsetFlag: async (s, k) => { delete flags[`${id}.${s}.${k}`] }
})
const marco = mkActor('m1', 'Marco Bellini')
const vincent = mkActor('v1', 'Vincent Graves', 'vampire')
const actors = [marco, vincent]
const calls = { numbers: {}, hide: {} }
const contacts = []
const pins = {}
const holdings = { listings: [{ id: 'l0', name: 'Club Nyx', type: 'club' }], props: [] }
const tinder = {}
let n = 0
const mods = {
  'vtm-chronicle-phone-calls': { numberOf: id => calls.numbers[id] ?? '', setNumber: async (id, d) => { calls.numbers[id] = d; return null }, clearNumber: async id => { delete calls.numbers[id] }, setHideId: async (id, v) => { calls.hide[id] = v }, hidesId: id => !!calls.hide[id] },
  'vtm-chronicle-phone-contacts': { addContact: async (owner, c) => { const row = { ref: `user:p-${owner}`, contactId: `c${++n}`, added: true }; contacts.push({ ...row, ...c }); return [row] }, removeContact: async (ref, id) => { const i = contacts.findIndex(c => c.contactId === id); if (i < 0) return false; contacts.splice(i, 1); return true } },
  'vtm-chronicle-phone-map': { items: () => [{ id: 'old', type: 'marker', label: 'Golden Calf Casino', lat: 36.17, lng: -115.14 }, ...Object.values(pins)], addPin: async spec => { const id = `p${++n}`; pins[id] = { id, type: 'marker', ...spec }; return { id } }, removePin: async id => { const had = !!pins[id]; delete pins[id]; return had } },
  'vtm-chronicle-phone-holdings': {
    state: () => holdings,
    saveListing: async l => { const id = `l${++n}`; holdings.listings.push({ ...l, id }); return { status: 'ok', id } },
    deleteListing: async id => { holdings.listings = holdings.listings.filter(l => l.id !== id); return { status: 'ok' } },
    grant: async (lid, owner, o) => { const id = `h${++n}`; holdings.props.push({ id, listingId: lid, ownerId: owner, ...o }); return { status: 'ok', propId: id } },
    setHaven: async (pid, patch) => { Object.assign(holdings.props.find(p => p.id === pid), patch); return { status: 'ok' } },
    remove: async (pid, o) => { holdings.props = holdings.props.filter(p => p.id !== pid); return { status: 'ok', quiet: o.quiet } }
  },
  'vtm-chronicle-phone-dating': { profile: id => tinder[id] ?? null, addProfile: async (p, s) => { const id = p.id ?? `t${++n}`; tinder[id] = { ...p, id, secret: s }; return id }, removeProfile: async id => { delete tinder[id] } }
}
globalThis.foundry = { utils: { deepClone: v => JSON.parse(JSON.stringify(v)) } }
globalThis.game = {
  user: { isGM: true },
  modules: { get: id => (mods[id] ? { active: true, api: mods[id] } : { active: false }) },
  actors: { contents: actors, get: id => actors.find(a => a.id === id) }
}
const W = await import(`${S}phone-world.js`)
const full = P.readPhoneBlock({
  number: '(702) 555-0142', hideCallerId: true,
  contacts: [{ who: 'Vincent', as: 'Marco (Golden Calf)', favorite: true }, { who: 'Nobody Here' }],
  places: [{ label: 'Back room', where: 'Golden Calf Casino', kind: 'business', show: 'everyone' }],
  airbnb: [{ name: 'Marco\'s condo', tenure: 'rent', where: 'Golden Calf Casino', havenText: 'Gun safe' }, { name: 'Club Nyx', type: 'club' }],
  tinder: { name: 'Marc', age: 49, for: ['Vincent Graves'], secret: 'reports back' }
}).plan
const res = await W.applyPhone(marco, full)
ok(calls.numbers.m1 === '7025550142' && calls.hide.m1 === true, 'apply: number + caller ID')
ok(contacts.length === 1 && contacts[0].name === 'Marco (Golden Calf)' && contacts[0].favorite, 'apply: saved in Vincent\'s phone as the nickname')
ok(res.lines.some(l => !l.ok && l.text.includes('Nobody Here')), 'apply: unknown contact owner reported')
const pin = Object.values(pins)[0]
ok(pin && pin.vis === 'public' && pin.lat === 36.17 && pin.kind === 'business', 'apply: pin placed on the existing pin\'s spot, everyone sees it')
ok(holdings.props.length === 2 && holdings.props.every(p => p.ownerId === 'm1' && p.sheet === false && p.quiet), 'apply: two places handed over, no sheet items, no notice')
ok(holdings.props.find(p => p.listingId === 'l0'), 'apply: existing unheld listing "Club Nyx" reused')
const condo = holdings.props.find(p => p.listingId !== 'l0')
ok(condo.tenure === 'rent' && condo.sleepers?.[0] === 'm1' && condo.havenText === 'Gun safe', 'apply: condo rented, they sleep there, haven text')
ok(holdings.listings.find(l => l.id === condo.listingId)?.hidden === true, 'apply: new listing kept off the market')
const prof = Object.values(tinder)[0]
ok(prof && prof.name === 'Marc' && prof.actorId === 'm1' && prof.forActors[0] === 'v1' && prof.photo === 'tokenizer/marco.webp' && prof.secret.secret === 'reports back', 'apply: Tinder profile linked to the actor, shown to Vincent, portrait used')
ok(W.phoneSetupOf(marco)?.made?.tinder === prof.id, 'apply: what was made is kept on the actor')

// a second run adds nothing twice
const before = { pins: Object.keys(pins).length, props: holdings.props.length, tinder: Object.keys(tinder).length }
const res2 = await W.applyPhone(marco, full)
ok(Object.keys(pins).length === before.pins && holdings.props.length === before.props && Object.keys(tinder).length === before.tinder, 'apply again: no duplicates')
ok(res2.lines.some(l => l.text.includes('already')), 'apply again: says what is already there')

// undo
const undone = await W.undoPhone(marco)
ok(!calls.numbers.m1 && calls.hide.m1 === false, 'undo: number cleared (had none), caller ID back')
ok(contacts.length === 0 && Object.keys(pins).length === 0 && holdings.props.length === 0 && Object.keys(tinder).length === 0, 'undo: contacts, pins, places, profile gone')
ok(holdings.listings.length === 1 && holdings.listings[0].id === 'l0', 'undo: the made listing deleted, the old one kept')
ok(!W.phoneSetupOf(marco) && undone.length >= 5, 'undo: flag cleared, lines returned')

// apps off
mods['vtm-chronicle-phone-dating'] = undefined
const res3 = await W.applyPhone(marco, P.readPhoneBlock({ tinder: true }).plan)
ok(res3.lines.length === 1 && !res3.lines[0].ok && res3.lines[0].text.includes('Tinder is off'), 'apply: an app that is off is skipped and said')

// every Forge AI call still names its area (no new untagged calls)
const src = ['phone-plan.js', 'phone-world.js', 'phone-ui.js'].map(f => fs.readFileSync(new URL(`${S}${f}`, import.meta.url), 'utf8')).join('\n')
ok(!/\bchat\(|api\.ask\(/.test(src), 'phone setup makes no AI calls')

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
