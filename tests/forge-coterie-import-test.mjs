// Forge 0.63.0: Import coterie. The coterie file (coterie-plan.js) in Node, then the whole import and its Undo
// (coterie-world.js) against stand-in Foundry documents and mocked Coteries / Holdings / Calls apps.
//   node tests/forge-coterie-import-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const MOD = 'vtm-chronicle-forge'
const S = '../vtm-chronicle-forge/scripts/'
const fs = await import('node:fs')

// ------------------------------------------------------------ a stand-in Foundry
let uid = 0
const nid = p => `${p}${++uid}`
const setPath = (obj, path, v) => { const k = path.split('.'); let o = obj; for (const x of k.slice(0, -1)) o = (o[x] ??= {}); o[k.at(-1)] = v }
const merge = (t, s) => { for (const [k, v] of Object.entries(s)) { if (k.includes('.')) setPath(t, k, v); else if (v && typeof v === 'object' && !Array.isArray(v) && t[k] && typeof t[k] === 'object' && !Array.isArray(t[k])) merge(t[k], v); else t[k] = v } return t }
const coll = arr => Object.assign(arr, { contents: arr, get: id => arr.find(x => x.id === id) })
function doc (data, list, prefix) {
  const d = { flags: {}, ...JSON.parse(JSON.stringify(data)), id: data._id ?? nid(prefix) }
  d.uuid = `${prefix === 'a' ? 'Actor' : 'Doc'}.${d.id}`
  d.getFlag = (s, k) => d.flags?.[s]?.[k]
  d.setFlag = async (s, k, v) => { d.flags[s] ??= {}; d.flags[s][k] = JSON.parse(JSON.stringify(v)) }
  d.unsetFlag = async (s, k) => { delete d.flags?.[s]?.[k] }
  d.update = async u => merge(d, JSON.parse(JSON.stringify(u)))
  d.delete = async () => { const i = list.indexOf(d); if (i >= 0) list.splice(i, 1) }
  d.testUserPermission = (u, lvl) => (d.ownership?.[u.id] ?? 0) >= 3
  list.push(d)
  return d
}
const actors = coll([])
const journals = coll([])
const folders = coll([])
function journalDoc (data) {
  const pages = coll([])
  const j = doc({ ...data, pages: undefined }, journals, 'j')
  j.pages = pages
  j.createEmbeddedDocuments = async (type, arr) => arr.map(p => doc(p, pages, 'p'))
  for (const p of data.pages ?? []) doc(p, pages, 'p')
  return j
}
globalThis.foundry = { utils: { randomID: () => nid('r'), deepClone: v => JSON.parse(JSON.stringify(v)), escapeHTML: s => String(s) } }
globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 }, JOURNAL_ENTRY_PAGE_FORMATS: { HTML: 1, MARKDOWN: 2 } }
globalThis.Hooks = { callAll () {}, on () {} }
globalThis.JournalEntry = { create: async data => journalDoc(data) }
globalThis.Actor = { create: async data => Object.assign(doc(data, actors, 'a'), { items: coll([]) }) }
globalThis.Folder = { create: async data => doc({ ...data, contents: [] }, folders, 'f') }
globalThis.fromUuidSync = uuid => actors.find(a => a.uuid === uuid) ?? null

// the Coteries module, as its api behaves
const coteries = {
  getAllCoteries: () => actors.filter(a => a.type === 'group'),
  getCoterie: id => actors.get(id),
  getDomain: id => ({ sect: '', territoryName: '', territoryDescription: '', rack: '', havenDescription: '', havenTraits: [], threats: [], resources: [], knownRumors: '', heat: 0, ...(actors.get(id)?.flags?.['vtm-chronicle-coteries']?.domain ?? {}) }),
  createCoterie: async (name, groupType) => Actor.create({ name, type: 'group', system: { groupType, members: [] }, flags: { 'vtm-chronicle-coteries': { isCoterie: true } } }),
  updateDomain: async (id, partial) => { const c = actors.get(id); c.flags['vtm-chronicle-coteries'] ??= {}; c.flags['vtm-chronicle-coteries'].domain = { ...coteries.getDomain(id), ...partial } },
  addMember: async (id, uuid) => { const c = actors.get(id); if (c.system.members.includes(uuid)) return false; c.system.members = [...c.system.members, uuid]; return true },
  removeMember: async (id, uuid) => { const c = actors.get(id); c.system.members = c.system.members.filter(u => u !== uuid); return true },
  setVisibility: async (id, userId, level) => { actors.get(id).ownership ??= {}; actors.get(id).ownership[userId] = level }
}
const holdings = { listings: [], props: [] }
const calls = { numbers: {}, hide: {} }
const mods = {
  'vtm-chronicle-coteries': {},
  'vtm-chronicle-phone-holdings': {
    state: () => holdings,
    saveListing: async l => { const id = nid('l'); holdings.listings.push({ ...l, id }); return { status: 'ok', id } },
    deleteListing: async id => { holdings.listings = holdings.listings.filter(l => l.id !== id); return { status: 'ok' } },
    grant: async (lid, owner, o) => { const id = nid('h'); holdings.props.push({ id, listingId: lid, ownerId: owner, ...o }); return { status: 'ok', propId: id } },
    setHaven: async (pid, patch) => { Object.assign(holdings.props.find(p => p.id === pid), patch); return { status: 'ok' } },
    remove: async pid => { holdings.props = holdings.props.filter(p => p.id !== pid); return { status: 'ok' } }
  },
  'vtm-chronicle-phone-calls': { setNumber: async (id, n) => { calls.numbers[id] = n; return null }, numberOf: id => calls.numbers[id] ?? '', clearNumber: async id => { delete calls.numbers[id] }, setHideId: async (id, v) => { calls.hide[id] = v } }
}
const users = [{ id: 'u1', isGM: false, name: 'Travis' }, { id: 'gm', isGM: true }]
globalThis.game = {
  user: { isGM: true, id: 'gm' },
  users: Object.assign(users, { activeGM: null }),
  modules: { get: id => (mods[id] ? { active: true, api: mods[id] } : { active: false }) },
  actors,
  journal: journals,
  folders,
  coteries,
  settings: { get: () => undefined },
  i18n: { format: s => s, localize: s => s }
}

// ------------------------------------------------------------ the file
const P = await import(`${S}coterie-plan.js`)

const r0 = P.readCoterieFile({ format: 'vtm-forge-character-blueprint', name: 'x' })
ok(!r0.plan && r0.errors[0].includes('character blueprint'), 'file: a character blueprint is refused with a pointer to the right tab')
ok(P.readCoterieFile({ coterie: {} }).errors.includes('The coterie has no name.'), 'file: a name is required')
ok(P.readCoterieFile({ schemaVersion: 9, coterie: { name: 'X' } }).errors.length === 1, 'file: a newer schema is refused')
ok(P.parseCoterieText('Rosa leads the Saints.').json === null, 'text: a plain write-up is not JSON')
ok(P.parseCoterieText('{ "coterie": ').parseError, 'text: broken JSON says why')

const ex = P.readCoterieFile(P.COTERIE_EXAMPLE)
ok(ex.plan && !ex.errors.length && !ex.warnings.length, 'example: reads cleanly')
const p = ex.plan
ok(p.name === 'The Neon Saints' && p.type === 'coterie' && p.standing === 1, 'example: name, type, standing by its name (Noticed = +1)')
ok(p.ties.length === 2 && p.ties[0].relation === 'ally' && p.ties[1].relation === 'rival', 'example: allies and rivals become ties')
ok(p.members.length === 2 && p.members[1].kind === 'ghoul' && p.members[1].phone?.number === '(702) 555-0177', 'example: members, kind, phone block read')
ok(p.haven?.place.name === 'The Saints\' loft' && p.haven.place.tenure === 'rent' && p.haven.place.rent === 2200 && p.haven.livesHere === true, 'example: haven read as an Airbnb place everyone sleeps at')
ok(p.domain?.sect === 'Anarch' && p.domain.threats[0].status === 'Monitoring', 'example: Domain & Politics read')

const odd = P.readCoterieFile({ coterie: { name: 'The Pit', type: 'gang', standing: 'beloved', seenBy: 'friends', ties: [{ name: 'Metro', relation: 'enemy' }, { name: 'Bob', relation: 'cousin' }], haven: { name: 'Squat', livesHere: ['Ned'] } }, members: ['Ned', { name: 'Ned' }, { role: 'nobody' }, { name: 'Wolfie', kind: 'garou' }, { name: 'Zed', kind: 'robot' }] })
ok(odd.plan.type === 'coterie', 'odd: gang reads as a coterie')
ok(odd.plan.standing === 0 && odd.warnings.some(w => w.includes('beloved')), 'odd: an unknown standing warned, left at Unknown')
ok(odd.plan.seenBy === 'gm' && odd.warnings.some(w => w.includes('friends')), 'odd: an unknown seenBy warned, GM only')
ok(odd.plan.ties.find(t => t.name === 'Metro').relation === 'war' && odd.plan.ties.find(t => t.name === 'Bob').relation === 'wary' && odd.warnings.some(w => w.includes('cousin')), 'odd: enemy = at war, unknown relation = wary and warned')
ok(odd.plan.members.map(m => m.name).join() === 'Ned,Wolfie,Zed', 'odd: string members, duplicates and nameless ones dropped')
ok(odd.warnings.some(w => w.includes('twice')) && odd.warnings.some(w => w.includes('no name')), 'odd: duplicate and nameless warned')
ok(odd.plan.members[1].kind === 'werewolf' && odd.plan.members[2].kind === 'vampire' && odd.warnings.some(w => w.includes('robot')), 'odd: garou = werewolf, unknown kind = vampire and warned')
ok(odd.plan.haven.livesHere[0] === 'Ned', 'odd: haven sleepers by name')

// matching
const people = [{ id: 'pc1', name: 'Rosa Valdez', pc: true }, { id: 'x1', name: 'Twin' }, { id: 'x2', name: 'Twin' }, { id: 'e1', name: 'Eli Park-Moreno' }]
const rows = P.matchMembers(P.readCoterieFile({ coterie: { name: 'X' }, members: ['Rosa Valdez', 'Twin', 'Eli', { name: 'Eli P.', existing: 'Eli' }, { name: 'Ghost', existing: 'Casper' }, { name: 'By id', existing: 'x2' }] }).plan, people)
ok(rows[0].how === 'existing' && rows[0].actorId === 'pc1', 'match: exact name')
ok(rows[1].how === 'ambiguous' && !rows[1].actorId, 'match: two actors of that name = a new one, explained')
ok(rows[2].how === 'new', 'match: a first name alone is not enough without "existing"')
ok(rows[3].actorId === 'e1', 'match: "existing" allows a loose match')
ok(rows[4].how === 'new' && rows[4].note.includes('Casper'), 'match: "existing" that matches nobody explained')
ok(rows[5].actorId === 'x2', 'match: "existing" by actor id')

// shapes
const lore = P.loreSpecOf(p)
ok(lore.sections.find(s => s.title === 'History').text === P.COTERIE_EXAMPLE.coterie.history, 'journal: history word for word')
ok(lore.sections.find(s => s.title === 'Calling card'), 'journal: free notes become their own sections')
ok(lore.gm.secrets === 'Rosa sold the Baron out.' && lore.gm.entries.find(e => e.title === 'Members\' secrets').items[0].label === 'Rosa Valdez', 'journal: group and member secrets on the GM page')
const org = P.orgOf(p, { 'rosa valdez': 'a', 'eli park': 'b' })
ok(org.category === 'coterie' && org.members.join() === 'a,b' && org.ranks.a === 'Leader' && org.standing === 1, 'register: members, ranks, standing')
ok(org.clock.label.startsWith('Buy the debts') && org.places.includes('East Fremont') && org.holdings.includes('The Saints\' loft'), 'register: next move, places, holdings')
const mem = P.memoryTextOf(p)
ok(mem.includes('History: They came together in 2016') && mem.includes('Rosa Valdez (Leader), Brujah, Ex-union organizer') && mem.includes('Secrets (Storyteller only)'), 'memory: history, members, secrets')
ok(P.memoryTextOf({ ...p, history: 'x '.repeat(5000) }).length <= 6000, 'memory: capped')
const light = P.lightActorData(p.members[0], { coterieName: p.name })
ok(light.type === 'spc' && light.system.spcType === 'vampire' && light.system.headers.sire === 'Unknown' && light.system.headers.generation === '11', 'light: SPC sheet, sire and generation')
ok(!light.items && !light.system.disciplines && light.system.biography.includes('Leader of The Neon Saints') && light.system.biography.includes('Eli Park'), 'light: no stats, role line and ties in the story')
ok(light.flags[MOD].light.clan === 'Brujah' && light.system.privatenotes.includes('Sold out'), 'light: clan kept on the flag, secrets in the GM notes')
const ghoulLight = P.lightActorData(p.members[1])
ok(!ghoulLight.system.headers.generation && ghoulLight.system.settings.enableDisciplines, 'light: a ghoul has no generation but can have Disciplines')

// the cast reads a light character's clan
const WC = await import(`${S}world-cast.js`)
const entry = WC.castEntry({ id: 'L', ...light, items: [] }, {})
ok(entry && entry.what.includes('Brujah'), 'cast: a light character is in the cast with its clan')

// ------------------------------------------------------------ the import, then Undo
const pc = await Actor.create({ name: 'Rosa Valdez', type: 'vampire', system: {}, ownership: { u1: 3 } })
pc.hasPlayerOwner = true
const kept = await Actor.create({ name: 'Eli Park', type: 'spc', system: {}, flags: { 'vtm-chronicle-core': { keptOut: true } } })
const W = await import(`${S}coterie-world.js`)
const file = JSON.parse(JSON.stringify(P.COTERIE_EXAMPLE))
file.coterie.seenBy = 'members'
file.members.push({ name: 'Dice', role: 'Driver', kind: 'mortal', bio: 'Drives.' })
const plan = P.readCoterieFile(file).plan
const pre = W.previewOf(plan)
ok(pre.rows[0].how === 'existing' && pre.rows[1].how === 'new', 'preview: the PC is matched, a kept-out actor of the same name is not')
ok(!pre.coterie && !pre.org, 'preview: nothing of that name yet')
ok(P.previewLines(plan, pre.rows).some(l => l.includes('2 new light characters')), 'preview: says how many light characters')

const before = { actors: actors.length, journals: journals.length }
const { lines, record } = await W.importCoterie(plan)
const group = actors.find(a => a.type === 'group')
ok(group && group.name === 'The Neon Saints' && group.system.groupType === 'coterie', 'import: the group made')
ok(group.flags['vtm-chronicle-coteries'].domain.sect === 'Anarch', 'import: Domain & Politics filled')
const eli = actors.find(a => a.name === 'Eli Park' && a.id !== kept.id)
const dice = actors.find(a => a.name === 'Dice')
ok(eli && dice && eli.flags[MOD].light && eli.folder === record.made.folderId, 'import: light characters made in the coterie folder')
ok(group.system.members.length === 3 && group.system.members.includes(pc.uuid), 'import: all three in the group, the PC too')
ok(group.flags['vtm-chronicle-coteries'].roles.find(r => r.uuid === pc.uuid)?.role === 'Leader', 'import: roles shown in Coteries')
ok(group.ownership?.u1 === 'member', 'import: the PC\'s player can see the group as a member')
const regJ = journals.find(j => j.flags[MOD]?.isRegister)
const orgPage = regJ?.pages.find(pg => pg.flags[MOD]?.org)
ok(orgPage && orgPage.flags[MOD].org.members.length === 3 && orgPage.flags[MOD].org.ranks[pc.id] === 'Leader', 'import: Register record with members and ranks')
const loreJ = journals.find(j => j.flags[MOD]?.kind === 'lore')
ok(loreJ && loreJ.pages.length === 2 && loreJ.pages[0].text.content.includes('They came together in 2016'), 'import: journal word for word, GM page apart')
const memJ = journals.find(j => j.flags[MOD]?.isMemory)
const memPage = memJ?.pages.find(pg => pg.name === 'Coterie: The Neon Saints')
ok(memPage && memPage.text.markdown.includes('Members: Rosa Valdez'), 'import: Memory section')
const loft = holdings.props.find(h => h.ownerId === group.id)
ok(loft && loft.sheet === false && loft.quiet && loft.sleepers?.length === 3, 'import: the haven held by the group, everyone sleeps there')
ok(calls.numbers[eli.id] === '7025550177', 'import: Eli\'s phone block carried out')
const bad = lines.filter(l => !l.ok && !/is off|on the map/.test(l.text))
ok(!bad.length, `import: every line ok but the apps that are off (${bad.map(l => l.text).join(' | ')})`)
ok(W.getImports().length === 1, 'import: kept for Undo')

// a second import of the same coterie uses what is there
const again = await W.importCoterie(plan)
ok(actors.filter(a => a.type === 'group').length === 1 && again.lines[0].text.includes('already had'), 'import again: the same group is used')
ok(actors.filter(a => a.name === 'Dice').length === 1, 'import again: no second light character (matched by name now)')
await W.undoImport(again.record.id)
ok(actors.find(a => a.type === 'group') && actors.find(a => a.name === 'Dice') && group.system.members.length === 3, 'undo the second: the first import is untouched')

const undone = await W.undoImport(record.id)
ok(!actors.find(a => a.type === 'group') && !actors.find(a => a.name === 'Dice') && !actors.find(a => a.id === eli.id), 'undo: group and light characters deleted')
ok(actors.find(a => a.id === pc.id) && actors.find(a => a.id === kept.id), 'undo: the PC and the kept-out actor are left alone')
ok(!journals.find(j => j.flags[MOD]?.kind === 'lore') && !memJ.pages.find(pg => pg.name === 'Coterie: The Neon Saints') && !regJ.pages.find(pg => pg.flags[MOD]?.org), 'undo: journal, Memory section and Register record gone')
ok(!holdings.props.length && !holdings.listings.length && !calls.numbers[eli.id], 'undo: haven and phone setup taken back')
ok(!W.getImports().length && undone.length >= 5, 'undo: forgotten, lines returned')

// an existing coterie: only empty Domain fields are filled, and Undo puts it back
const mine = await coteries.createCoterie('The Neon Saints', 'coterie')
await coteries.updateDomain(mine.id, { sect: 'Camarilla' })
const third = await W.importCoterie(plan)
ok(coteries.getDomain(mine.id).sect === 'Camarilla' && coteries.getDomain(mine.id).territoryName === 'East Fremont', 'existing coterie: its sect kept, its empty territory filled')
await W.undoImport(third.record.id)
ok(actors.get(mine.id) && !coteries.getDomain(mine.id).territoryName && !mine.system.members.length, 'existing coterie: kept, its Domain and members put back')

// no AI anywhere but the write-up sort, and that one keeps the words
const src = ['coterie-plan.js', 'coterie-world.js', 'coterie-import-ui.js'].map(f => fs.readFileSync(new URL(`${S}${f}`, import.meta.url), 'utf8')).join('\n')
ok((src.match(/\bchat\(/g) ?? []).length === 1 && /usePreset: false, motifs: false/.test(src), 'only the write-up sort calls the AI, without presets or the motif rule')

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
