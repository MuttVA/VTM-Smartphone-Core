// Forge 0.51.0: revising existing characters, and the sheet-filling fixes, in Node.
//   node tests/forge-revise-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

globalThis.foundry = { utils: { escapeHTML: s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]), randomID: () => Math.random().toString(36).slice(2, 10) } }
const S = '../vtm-chronicle-forge/scripts/'
const [V, SS, SI, BL, BI, R] = await Promise.all(['vocab', 'spec-sheet', 'spec-item', 'blueprint-lock', 'build-item', 'revise'].map(m => import(`${S}${m}.js`)))

const attrs = [['strength', 'physical'], ['dexterity', 'physical'], ['stamina', 'physical'], ['charisma', 'social'], ['manipulation', 'social'], ['composure', 'social'], ['intelligence', 'mental'], ['wits', 'mental'], ['resolve', 'mental']]
const skills = [['athletics', 'physical'], ['brawl', 'physical'], ['etiquette', 'social'], ['persuasion', 'social'], ['insight', 'mental'], ['politics', 'mental']]
const vocab = V.buildVocab({
  attributes: attrs.map(([id, type]) => ({ id, name: id[0].toUpperCase() + id.slice(1), type })),
  skills: skills.map(([id, type]) => ({ id, name: id[0].toUpperCase() + id.slice(1), type })),
  disciplines: ['presence', 'auspex', 'dominate', 'celerity', 'obfuscate', 'fortitude'].map(id => ({ id, name: id[0].toUpperCase() + id.slice(1) }))
})

// ---------------------------------------------------- library copies keep the sheet's dots
const resources = { name: 'Resources', type: 'feature', system: { description: '<p>This Background describes your Resources.</p>', points: 1, featuretype: 'background' } }
const spec = SI.normalizeItem({ name: 'Resources', points: 5, description: 'Old studio money.\n\nSource: Darling Enterprises' }, vocab, { forceKind: 'background' })
const fit = BI.fitHitToSpec(structuredClone(resources), spec)
ok(fit.system.points === 5, 'a library Background copy takes the sheet\'s 5 dots, not its own 1')
ok(fit.system.description.startsWith('<div class="vtm-forge-own">') && fit.system.description.includes('Darling Enterprises') && fit.system.description.includes('describes your Resources'), 'the character\'s own source sits above the book text')
ok(BI.fitHitToSpec(structuredClone(fit), spec).system.description.match(/vtm-forge-own/g).length === 1, 'fitting twice does not stack the text')
const power = BI.fitHitToSpec({ name: 'Awe', type: 'power', system: { discipline: 'Presence', level: 1 } }, { kind: 'power', name: 'Awe' }, { discipline: 'presence' })
ok(power.system.discipline === 'presence', 'a library power sits under the sheet\'s Discipline key')

// ---------------------------------------------------- 0.54.0: titles in brackets
const titled = SI.normalizeItem({ name: 'Resources', title: "The Booty Ho' & Entertainment Empire", points: 4 }, vocab, { forceKind: 'background' })
ok(titled.name === 'Resources' && SI.titledName(titled) === "Resources (The Booty Ho' & Entertainment Empire)", 'a Background keeps its plain name and shows its title in brackets')
const back = SI.normalizeItem({ name: 'Contacts (LVMPD Vice)', points: 2 }, vocab, { forceKind: 'background' })
ok(back.name === 'Contacts' && back.title === 'LVMPD Vice', 'a sheet item read back splits into name and title')
ok(BI.buildItemData(titled, {}).name === "Resources (The Booty Ho' & Entertainment Empire)", 'a new item gets the titled name')
ok(BI.fitHitToSpec(structuredClone(resources), titled).name === "Resources (The Booty Ho' & Entertainment Empire)", 'a library copy gets the titled name')
ok(SI.titledName(SI.normalizeItem({ name: 'Iron Will', points: 5 }, vocab, { forceKind: 'merit' })) === 'Iron Will', 'no title, no brackets')

// ---------------------------------------------------- lumped gear
const split = SI.splitLumpedGear(['Designer couture, jewelry, luxury vehicles, private correspondence and prestation records.', { kind: 'weapon', name: 'Knife, serrated', weaponValue: 2 }, 'Burner phone'])
ok(split.length === 7 && split[0].name === 'Designer couture' && split[4].name === 'Prestation records', 'a comma list of gear becomes one entry per thing')
ok(split[5].kind === 'weapon' && split[5].name === 'Knife, serrated', 'a weapon with a comma in its name is left alone')
const lumpedSheet = SS.normalizeSheet({ name: 'X', attributes: {}, equipment: [{ kind: 'gear', name: 'Designer couture, jewelry, luxury vehicles' }] }, vocab, { charType: 'vampire' })
ok(lumpedSheet.equipment.length === 3, 'normalizeSheet splits lumped gear')

// ---------------------------------------------------- blueprint locks keep the AI's powers and detail
const lockedDisc = { discipline: 'presence', dots: 5 }
const aiDisc = { discipline: 'presence', dots: 3, powers: [{ name: 'Awe', level: 1 }, { name: 'Daunt', level: 1 }, { name: 'Majesty', level: 5 }, { name: 'Entrancement', level: 3 }] }
const m = BL.mergeEntry(aiDisc, lockedDisc)
ok(m.dots === 5 && m.powers.length === 4, 'a locked Discipline with no powers keeps the powers the AI chose, at the locked dots')
const m2 = BL.mergeEntry({ discipline: 'presence', dots: 3, powers: [{ name: 'Awe', level: 1 }, { name: 'Majesty', level: 5 }] }, { discipline: 'presence', dots: 3 })
ok(m2.powers.length === 1 && m2.powers[0].name === 'Awe', 'the AI\'s powers above the locked dots are dropped')
const m3 = BL.mergeEntry({ name: 'Resources', points: 2, source: 'Studio money', description: 'Royalties' }, { kind: 'background', name: 'Resources', points: 5 })
ok(m3.points === 5 && m3.source === 'Studio money' && m3.description === 'Royalties', 'a locked Background keeps its dots and takes the AI\'s source and description')
const m4 = BL.mergeEntry({ discipline: 'presence', powers: [{ name: 'Awe', level: 1, system: 'rules' }] }, { discipline: 'presence', dots: 2, powers: ['Awe', { name: 'Daunt', level: 1 }] })
ok(m4.powers.length === 2 && m4.powers[0].system === 'rules', 'a locked powers list keeps exactly its powers, with the AI\'s details')
const merged = BL.mergeLocked({ disciplines: [aiDisc] }, { disciplines: [lockedDisc], advantages: [{ kind: 'background', name: 'Resources', points: 5 }] }, BL.SHEET_SCHEMA, vocab)
ok(merged.disciplines.length === 1 && merged.disciplines[0].powers.length === 4 && merged.disciplines[0].dots === 5, 'mergeLocked lays locked Disciplines over the AI\'s without losing powers')
const gaps = BL.sheetGaps({ disciplines: [lockedDisc], advantages: [{ name: 'Resources', points: 5 }], equipment: ['Designer couture, jewelry, luxury vehicles'] })
ok(gaps.length === 4 && /no powers/.test(gaps[0]) && /no detail/.test(gaps[1]), `a Dahlia-style blueprint sheet has gaps (${gaps.join(' | ')})`)
ok(BL.sheetGaps({ disciplines: [{ discipline: 'presence', dots: 1, powers: ['Awe'] }], advantages: [{ name: 'Haven', points: 2, source: 'a condo' }], equipment: [{ name: 'Phone', description: 'burner' }] }).length === 0, 'a filled-in sheet has no gaps')

// ---------------------------------------------------- dropped traits are zeroed on update
const z = BI.zeroDropped({ skills: { brawl: { value: 2 } }, disciplines: { presence: { value: 3 } } }, { skills: { brawl: { value: 3 }, athletics: { value: 2 }, insight: { value: 0 } }, disciplines: { presence: { value: 2 }, obfuscate: { value: 2 } } })
ok(z.skills.athletics.value === 0 && !z.skills.insight && z.disciplines.obfuscate.value === 0 && z.skills.brawl.value === 2, 'a skill or Discipline the new sheet dropped is set to 0, not left at its old dots')

// ---------------------------------------------------- reading a hand-made actor back
const actor = {
  name: 'Dahlia du Pont',
  type: 'vampire',
  system: {
    headers: { concept: '', ambition: 'Be the most celebrated', desire: 'Convince Vincent Morello', generation: '9th', sire: 'Old Hollywood', touchstones: '<ul><li><strong>Never discard someone simply because they have grown old.</strong> — Touchstone: Evelyn Hartley</li><li><strong>Affection freely given is worth more than obedience.</strong> — Touchstone: Lucy Whitmore</li></ul>' },
    attributes: Object.fromEntries(attrs.map(([id]) => [id, { value: id === 'charisma' ? 5 : 2 }])),
    skills: { etiquette: { value: 4, bonuses: [{ source: 'Galas', value: 1, paths: ['skills.etiquette'], activeWhen: { check: 'never' } }] }, persuasion: { value: 3, bonuses: [] }, brawl: { value: 0 } },
    disciplines: { presence: { value: 5 }, auspex: { value: 4 }, obfuscate: { value: 0 } },
    blood: { potency: 3 },
    humanity: { value: 6, stains: 1 },
    hunger: { value: 1 },
    health: { max: 5, superficial: 2, aggravated: 1 },
    biography: '<p>A star of the 1950s.</p>',
    privatenotes: '<p>Secretly owns the Dollhouse.</p>'
  },
  items: [
    { _id: 'a', type: 'clan', name: 'Toreador', system: {} },
    { _id: 'b', type: 'feature', name: 'Resources', system: { featuretype: 'background', points: 1, description: '<p>Money</p>' } },
    { _id: 'c', type: 'feature', name: 'Prey Exclusion', system: { featuretype: 'flaw', points: 1 } },
    { _id: 'd', type: 'power', name: 'Awe', system: { discipline: 'presence', level: 1 } },
    { _id: 'e', type: 'gear', name: 'Cartier brooch', system: { quantity: 1, description: '<p>From a lover</p>' } }
  ]
}
ok(R.charTypeOf(actor) === 'vampire' && R.charTypeOf({ ...actor, system: { ...actor.system, blood: { potency: 0 }, headers: { generation: '14th' } } }) === 'thinblood', 'charTypeOf tells a Thin-Blood from a vampire')
const raw = R.sheetRawFromActor(actor)
const before = SS.normalizeSheet(raw, vocab, { charType: 'vampire' })
ok(before.clan === 'Toreador' && before.attributes.charisma === 5 && before.skills.etiquette.value === 4 && before.skills.etiquette.specialties[0] === 'Galas' && !before.skills.brawl, 'attributes, skills and specialties are read back from the sheet')
ok(before.disciplines.length === 2 && before.disciplines.find(d => d.discipline === 'presence').powers[0].name === 'Awe', 'Disciplines and their powers are read back')
ok(before.advantages[0].name === 'Resources' && before.flaws[0].name === 'Prey Exclusion' && before.equipment[0].name === 'Cartier brooch', 'Merits, Flaws and gear are read back')
ok(before.convictions.length === 2 && before.convictions[0].touchstone === 'Evelyn Hartley', 'Convictions and Touchstones are read back from the sheet\'s HTML')
ok(R.notesFromActor(actor).includes('1950s') && R.notesFromActor(actor).includes('Dollhouse'), 'the sheet\'s own notes are kept as source material')

// ---------------------------------------------------- sections, locks, ticks
const after = structuredClone(before)
after.name = 'Dolly'
after.disciplines.find(d => d.discipline === 'presence').powers.push({ name: 'Daunt', level: 1 }, { name: 'Lingering Kiss', level: 2 })
after.attributes.wits = 4
after.clan = 'Ventrue'
const rows = R.diffSections('sheet', before, after, { beforeProfile: null, afterProfile: { epitaph: 'The Darling' } })
const changed = rows.filter(r => r.changed).map(r => r.id)
ok(changed.join() === 'name,identity,attributes,powers,p.headline', `the changed sections are found (${changed.join()})`)
ok(rows.find(r => r.id === 'powers').after.includes('Lingering Kiss'), 'the side-by-side text names the new powers')
const locked = R.enforceLocks('sheet', before, after, ['name', 'identity'])
ok(locked.name === 'Dahlia du Pont' && locked.clan === 'Toreador' && locked.attributes.wits === 4, 'locked sections are put back, the rest kept')
const combined = R.combine('sheet', before, after, new Set(['attributes']))
ok(combined.attributes.wits === 4 && combined.name === 'Dahlia du Pont' && combined.disciplines.find(d => d.discipline === 'presence').powers.length === 1 && combined.willpower === combined.attributes.composure + combined.attributes.resolve, 'only ticked sections are taken; Willpower follows the Attributes')
ok(R.lockedSectionsText('sheet', before, null, ['identity']).includes('Toreador'), 'locked sections are spelled out for the AI')
const prof = R.combineProfile({ epitaph: 'Old', quote: 'q', schemes: [{ title: 'A' }] }, { epitaph: 'New', quote: 'q2', schemes: [{ title: 'B' }] }, new Set(['p.schemes']))
ok(prof.epitaph === 'Old' && prof.schemes[0].title === 'B', 'profile sections combine the same way')
ok(R.enforceProfileLocks({ epitaph: 'Mine' }, { epitaph: 'AI' }, ['p.headline']).epitaph === 'Mine', 'a locked profile section is put back')
ok(R.missingKeepLines({ nights: 'She never forgets a face. Ever.' }, ['She never forgets a face.', 'Gone missing']).join() === 'Gone missing', 'keep-lines that went missing are found')
ok(R.parseKeepLines('- one line here\n\n* two\nab').length === 2, 'keep-lines are parsed one per line')

// ---------------------------------------------------- legality and XP
const leg = R.legality({ ...before, generation: '9th', bloodPotency: 7, disciplines: [{ discipline: 'presence', dots: 2, powers: [{ name: 'Awe', level: 1 }, { name: 'Daunt', level: 1 }, { name: 'Entrancement', level: 3 }] }, { discipline: 'auspex', dots: 2, powers: [] }] })
ok(leg.some(w => /Blood Potency 7/.test(w)) && leg.some(w => /Entrancement/.test(w)) && leg.some(w => /3 powers for 2 dots/.test(w)) && leg.some(w => /Auspex 2 has no powers/.test(w)), `legality flags BP, over-level powers, too many powers and empty Disciplines (${leg.length})`)
const xp = R.xpCost(before, { ...before, attributes: { ...before.attributes, wits: 3 }, skills: { ...before.skills, persuasion: { value: 4, specialties: ['Seduction'] } }, disciplines: [{ discipline: 'presence', dots: 5 }, { discipline: 'auspex', dots: 4 }, { discipline: 'dominate', dots: 1 }], advantages: [{ name: 'Resources', points: 3 }] })
ok(xp.cost === 15 + 12 + 3 + 7 + 6, `XP follows V5 costs (Wits 3: 15, Persuasion 4: 12, specialty: 3, Dominate 1 out-of-clan: 7, Resources +2: 6) = ${xp.cost}`)

// ---------------------------------------------------- saving plans
const { itemPlan, keepTracks } = await import(`${S}revise-world.js`).catch(() => ({}))
if (itemPlan) {
  const newItems = [
    { type: 'feature', name: 'Resources', system: { featuretype: 'background', points: 5, description: '<div class="vtm-forge-own"><p>x</p></div>' } },
    { type: 'feature', name: 'Herd', system: { featuretype: 'background', points: 2 } },
    { type: 'power', name: 'Awe', system: { discipline: 'presence', level: 1 } },
    { type: 'gear', name: 'Mink coat', system: {} }
  ]
  const plan = itemPlan(actor.items.map(i => ({ ...i, id: i._id })), newItems, new Set(['advantages']), 'sheet')
  ok(plan.update.length === 1 && plan.update[0]['system.points'] === 5 && plan.create.map(i => i.name).join() === 'Herd' && plan.del.length === 0, 'only the ticked section\'s items change: a same-name item is updated in place, a new one created')
  ok(!plan.create.some(i => i.type === 'gear') && !plan.del.includes('e'), 'gear is untouched when Gear is not ticked')
  const plan2 = itemPlan(actor.items.map(i => ({ ...i, id: i._id })), newItems, new Set(['equipment', 'flaws']), 'sheet')
  ok(plan2.del.join() === 'c,e' && plan2.create.map(i => i.name).join() === 'Mink coat', 'a ticked section\'s items that are gone are deleted')
  const kept = keepTracks({ health: { max: 7, superficial: 0, aggravated: 0, value: 7 }, hunger: { value: 3, max: 5 }, humanity: { value: 5, stains: 0 } }, actor.system)
  ok(kept.health.superficial === 2 && kept.health.aggravated === 1 && kept.health.value === 4 && kept.hunger.value === 1 && kept.humanity.stains === 1 && kept.humanity.value === 5, 'damage, Hunger and stains are kept on save')
} else ok(false, 'revise-world.js imports in Node')


// ---------------------------------------------------- 0.51.1: facts about people a character mentions
const W = await import(`${S}world-cast.js`)
const PF = await import(`${S}people-facts.js`)
const seb = W.castEntry({ id: 's1', name: 'Sebastian St. Clair', type: 'vampire', system: { headers: { generation: '9' }, biography: '<p>Patron of the arts at the Bellagio.</p>', blood: { potency: 2 } }, flags: { 'vtm-chronicle-forge': { generated: true, sheet: { charType: 'vampire', clan: 'Toreador', generation: '9th', sect: 'Camarilla', embraced: '1961', ageClass: 'ancilla' } } }, items: [] })
ok(/9th Generation/.test(seb.facts) && /ancilla/.test(seb.facts) && /Embraced 1961/.test(seb.facts), `a person's sheet facts are read (${seb.facts})`)
ok(/\[facts: .*ancilla/.test(W.castLine(seb)) && !/\[facts: [^\]]*Toreador/.test(W.castLine(seb)), 'the cast line carries the facts its "what" does not already say')
const sterlingText = 'Sterling resents Sebastian, the Toreador elder with deeper pockets.'
const found = PF.mentionedPeople(sterlingText, [seb, { id: 'x', name: 'Sterling Goldwyn' }], { selfName: 'Sterling Goldwyn' })
ok(found.length === 1 && found[0].name === 'Sebastian St. Clair', 'the people a profile mentions are found by first name, leaving out the character himself')
const block = PF.peopleBlock(found, () => 'Book Profile\nSebastian was Embraced in 1961.\n\nHe tolerates Sterling at Elysium.', 'Sterling Goldwyn')
ok(/never add facts/.test(block) && /9th Generation/.test(block) && /tolerates Sterling/.test(block), 'the block gives their facts and the journal lines about the new character')
ok(PF.peopleBlock([], () => '') === '', 'nobody mentioned: no block')
ok(/Correct anything that contradicts/.test(PF.peopleFixInstruction(block)), 'the fix instruction asks for corrections only')

// 0.51.2: their relationships go with them, the ones with the new character and the others mentioned first
const dahlia = { id: 'd', name: 'Dahlia du Pont', what: 'Toreador', facts: 'vampire; Toreador; 9th Generation', epitaph: 'The Darling', rels: [{ name: 'Miriam Heller', stance: 'Rival', text: 'Polite warfare.' }, { name: 'Vincent Morello', stance: 'Possessive Love', text: 'She has loved Vincent since 1998 and is his most trusted confidant.' }] }
const rl = PF.relationshipLines(dahlia, { about: 'Sterling Goldwyn', others: ['Vincent Morello'] })
ok(rl.startsWith('- Vincent Morello (Possessive Love)') && rl.includes('Miriam Heller'), 'relationships with the other people mentioned come first')
const db = PF.peopleBlock([dahlia], () => '', 'Sterling Goldwyn')
ok(/Possessive Love/.test(db) && /where their loyalty lies/.test(db) && (db.match(/Toreador/g) || []).length === 1, 'the block carries their bonds, once-only facts, and asks for loyalty to be respected')
ok(/courting the vote/.test(PF.peopleFixInstruction(db)), 'the check rewrites dealings their bonds rule out')
const ce = W.castEntry({ id: 'v', name: 'Vincent Morello', type: 'vampire', system: { headers: { sire: 'Salvatore Falcone' } }, flags: { 'vtm-chronicle-forge': { generated: true, profile: { epitaph: 'The Prince', relationships: [{ name: "Dahlia 'Dolly' du Pont", stance: 'Possessive Love', text: 'Dolly is his Herald.' }] } } }, items: [] })
ok(ce.rels.length === 2 && ce.rels[0].stance === 'Sire' && ce.epitaph === 'The Prince', 'a cast entry carries the profile\'s relationships and the sire')

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
