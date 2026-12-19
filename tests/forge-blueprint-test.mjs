// Forge 0.44.0: character blueprints (blueprint.js) and locked mechanics (blueprint-lock.js), in Node.
//   node tests/forge-blueprint-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const S = '../vtm-chronicle-forge/scripts/'
const [V, SS, SPC, BP, L, B] = await Promise.all(['vocab', 'spec-sheet', 'spec-spc', 'blueprint', 'blueprint-lock', 'brief'].map(m => import(`${S}${m}.js`)))
const fs = await import('node:fs')

const attrs = [['strength', 'Strength', 'physical'], ['dexterity', 'Dexterity', 'physical'], ['stamina', 'Stamina', 'physical'], ['charisma', 'Charisma', 'social'], ['manipulation', 'Manipulation', 'social'], ['composure', 'Composure', 'social'], ['intelligence', 'Intelligence', 'mental'], ['wits', 'Wits', 'mental'], ['resolve', 'Resolve', 'mental']]
const skills = [['athletics', 'Athletics', 'physical'], ['brawl', 'Brawl', 'physical'], ['firearms', 'Firearms', 'physical'], ['intimidation', 'Intimidation', 'social'], ['leadership', 'Leadership', 'social'], ['streetwise', 'Streetwise', 'social'], ['persuasion', 'Persuasion', 'social'], ['politics', 'Politics', 'mental'], ['technology', 'Technology', 'mental']]
const vocab = V.buildVocab({
  attributes: attrs.map(([id, name, type]) => ({ id, name, type })),
  skills: skills.map(([id, name, type]) => ({ id, name, type })),
  disciplines: [{ id: 'dominate', name: 'Dominate' }, { id: 'fortitude', name: 'Fortitude' }, { id: 'presence', name: 'Presence' }, { id: 'auspex', name: 'Auspex' }]
})
const options = {
  spcTypes: SPC.SPC_TYPES,
  tiers: Object.fromEntries(Object.entries(SPC.TIER_GUIDE).map(([k, g]) => [k, g.label])),
  depths: { quick: 'Quick sketch', standard: 'Standard', detailed: 'Detailed' },
  charTypes: SS.CHAR_TYPES,
  details: { prince: 'Prince', major: 'Major', notable: 'Notable', minor: 'Minor' },
  ageClasses: SS.AGE_CLASSES,
  powerTiers: Object.fromEntries(Object.entries(SS.POWER_TIERS).map(([k, t]) => [k, t.label]))
}
const people = [{ id: 'a1', name: 'Old Lady Vance', what: 'Ventrue elder' }, { id: 'a2', name: 'Tony', what: 'bartender' }, { id: 'a3', name: 'Tony', what: 'ghoul' }]
const ctx = { tab: 'profile', options, coteries: [{ id: 'c1', name: 'The Neon Court' }], people, vocab }

// ---- the example file in docs reads cleanly
const example = JSON.parse(fs.readFileSync(new URL('../vtm-chronicle-forge/docs/character-blueprint.example.json', import.meta.url), 'utf8'))
const ex = BP.readBlueprint(example, ctx)
ok(ex.ok && !ex.errors.length, 'example: reads')
ok(ex.warnings.length === 0, `example: no warnings (${ex.warnings.join(' | ')})`)
ok(ex.summary.skipsSheetStep, 'example: complete exact sheet skips the AI sheet step')
// 0.48.0: the quick SPC (Create tab) example reads cleanly too
const qs = BP.readBlueprint(JSON.parse(fs.readFileSync(new URL('../vtm-chronicle-forge/docs/quick-spc-blueprint.example.json', import.meta.url), 'utf8')), { ...ctx, tab: 'create' })
ok(qs.ok && qs.data.generator === 'create' && qs.summary.name === 'Marco Bellini', 'quick SPC example: reads for the Create tab')
ok(!qs.warnings.some(w => /tone|isn't an option|left out/i.test(w)), `quick SPC example: no tone or setting warnings (${qs.warnings.join(' | ')})`)

// ---- rejects
ok(!BP.readBlueprint([], ctx).ok, 'not an object')
ok(!BP.readBlueprint({ format: 'something-else' }, ctx).ok, 'wrong format')
ok(!BP.readBlueprint({ schemaVersion: 2 }, ctx).ok, 'newer schema version')
ok(BP.readBlueprint({}, ctx).warnings.some(w => /schemaVersion/.test(w)), 'missing version warns')

// ---- settings validated, never substituted
const r1 = BP.readBlueprint({ schemaVersion: 1, generator: 'profile', settings: { charType: 'Ghoul', importance: 'Notable', ageClass: 'ancilla', powerTier: 'Strong', coterie: 'The Neon Court' } }, ctx)
ok(JSON.stringify(r1.data.settings) === JSON.stringify({ charType: 'ghoul', detail: 'notable', ageClass: 'ancilla', powerTier: 'strong', coterieId: 'c1' }), 'profile settings by label or id')
const r2 = BP.readBlueprint({ schemaVersion: 1, generator: 'create', settings: { type: 'dragon', tier: 'nope', depth: 'detailed', coterie: 'Nowhere' } }, ctx)
ok(!r2.data.settings.spcType && !r2.data.settings.tier && r2.data.settings.depth === 'detailed', 'bad settings are left out')
ok(r2.warnings.filter(w => /isn't an option|No coterie/.test(w)).length === 3, 'bad settings warn')
ok(BP.readBlueprint({ generator: 'create', settings: { type: 'thinblood' } }, ctx).data.settings.spcType === 'vampire', 'thin-blood SPC -> vampire')

// ---- brief: every field, must/lean, aliases, unknowns kept
const r3 = BP.readBlueprint({
  schemaVersion: 1,
  generator: 'profile',
  brief: {
    fields: { clan: 'Toreador', Sect: { value: 'Camarilla', lean: true }, 'Who they answer to': 'the Prince', role: { value: 'casino host', must: true }, hairColour: 'silver' },
    tones: ['glamorous', 'Menacing', 'sparkly'],
    ties: [{ name: 'Old Lady Vance', role: 'sire' }, { name: 'Tony', role: 'Lover', note: 'in 1994' }, { name: 'Nobody Known', role: 'nemesis' }, { actorId: 'zzz', name: 'Old Lady Vance', role: 'mentor' }],
    avoid: ['no dead spouse', 'no Dominate'],
    notes: 'Was a showgirl.'
  },
  character: { canon: ['She owes the Prince a major boon'], history: { mortal: 'Grew up in Reno.' } }
}, ctx)
const f = r3.data.brief
ok(f.fields.clan === 'Toreador' && f.fields.sect === 'Camarilla' && f.fields.faction === 'the Prince' && f.fields.role === 'casino host', 'fields by id, label and alias')
ok(f.lean.sect === true && !f.lean.role && !f.lean.clan, 'must/lean kept')
ok(f.tones.join() === 'glamorous,menacing' && f.notes.includes('Tone: sparkly'), 'tones: known kept, unknown to notes')
ok(f.notes.includes('hairColour: silver') && f.notes.includes('Established canon') && f.notes.includes('- She owes the Prince a major boon') && f.notes.includes('Mortal history:\nGrew up in Reno.'), 'unknown field, canon and history go to the notes')
ok(f.avoid === 'no dead spouse; no Dominate', 'avoid list joined')
ok(f.ties[0].status === 'name' && f.ties[0].actorId === 'a1', 'tie by name')
ok(f.ties[1].status === 'ambiguous' && f.ties[1].choices.length === 2 && f.ties[1].role === 'lover', 'ambiguous tie offers choices, role by label')
ok(f.ties[2].status === 'unresolved' && f.ties[2].role === 'other' && f.ties[2].note.includes('nemesis'), 'unresolved tie kept, unknown role noted')
ok(f.ties[3].status === 'name' && r3.warnings.some(w => /zzz/.test(w)), 'missing actor id falls back to name, with a warning')
ok(r3.summary.must === 3 && r3.summary.lean === 1 && r3.summary.unresolvedTies === 1 && r3.summary.ambiguousTies === 1, 'summary counts')

// ---- apply: replace and merge
const fresh = () => ({ request: 'old request', charType: 'vampire', detail: 'major', ageClass: '', powerTier: 'average', coterieId: '', brief: { ...B.newBrief(), fields: { clan: 'Brujah', look: 'leather' }, lean: { clan: true }, tones: ['menacing'], ties: [{ actorId: 'a1', name: 'Old Lady Vance', role: 'sire', note: '' }], notes: 'Old note.', avoid: 'no guns' }, nightfeed: { mode: 'none', notes: 'x', history: 'few', open: false }, attachments: [{ kind: 'image', name: 'face.png' }] })
const rep = fresh()
BP.applyBlueprint(rep, r3.data, { tab: 'profile', mode: 'replace', tieChoices: { 1: 'a3' } })
ok(rep.request === '' && !rep.brief.fields.look && rep.brief.fields.clan === 'Toreador' && !rep.brief.lean.clan, 'replace: form becomes the blueprint')
ok(rep.attachments.length === 1, 'replace: attachments kept')
ok(rep.nightfeed.mode === 'auto', 'replace: no Nightfeed in the blueprint resets it')
ok(rep.brief.ties.length === 4 && rep.brief.ties[1].actorId === 'a3' && rep.brief.ties[2].unresolved, 'replace: chosen and unresolved ties')
const mer = fresh()
BP.applyBlueprint(mer, r3.data, { tab: 'profile', mode: 'merge' })
ok(mer.request === 'old request' && mer.brief.fields.look === 'leather' && mer.brief.fields.clan === 'Toreador' && !mer.brief.lean.clan, 'merge: blueprint wins where it gives a value, the rest stays')
ok(mer.brief.tones.join() === 'menacing,glamorous', 'merge: tones without duplicates')
ok(mer.brief.ties.filter(t => t.actorId === 'a1' && t.role === 'sire').length === 1 && mer.brief.ties.length === 4, 'merge: ties without duplicates')
ok(mer.brief.ties[1 + 1].unresolved === true, 'merge: an ambiguous tie with no choice stays unresolved')
ok(mer.brief.notes.startsWith('Old note.\n\n') && mer.brief.avoid === 'no guns; no dead spouse; no Dominate', 'merge: notes and avoid appended')
BP.applyBlueprint(mer, r3.data, { tab: 'profile', mode: 'merge' })
ok(mer.brief.notes.split('Was a showgirl.').length === 2 && mer.brief.ties.length === 4, 'merge twice: nothing duplicated')
ok(mer.nightfeed.mode === 'none', 'merge: Nightfeed untouched when the blueprint has none')

// ---- nightfeed and assets
const r4 = BP.readBlueprint({ generator: 'create', nightfeed: { mode: 'yes', history: 'loads', notes: 'private account' }, assets: { portrait: 'https://evil.example/x.png' } }, ctx)
ok(r4.data.nightfeed.mode === 'yes' && !r4.data.nightfeed.history && r4.data.nightfeed.notes === 'private account', 'nightfeed: valid keys only')
ok(!r4.data.assets.portrait && r4.warnings.some(w => /portrait/.test(w)), 'remote portrait refused')
ok(BP.safeImagePath('tokenizer/npc-images/SPCs/a b.jpg') === 'tokenizer/npc-images/SPCs/a b.jpg' && !BP.safeImagePath('../x.png') && !BP.safeImagePath('C:/x.png') && !BP.safeImagePath('x.exe'), 'image paths checked')
const editing = { ...fresh(), editActorId: 'e1', portraitPath: '' }
BP.applyBlueprint(editing, BP.readBlueprint({ assets: { portrait: 'a/b.png' } }, ctx).data, { tab: 'profile', mode: 'merge' })
ok(editing.portraitPath === '', 'editing: portrait kept unless replacePortrait')

// ---- XP
const r5 = BP.readBlueprint({ creation: { mode: 'guided', startingXP: 10, instructions: 'Standard fledgling', xp: { spent: [{ trait: 'Presence', from: 1, to: 2, cost: 10 }, { trait: 'Brawl', from: 2, to: 3, cost: 9 }] } } }, ctx)
ok(r5.data.creation.xpLog.length === 2 && r5.warnings.some(w => /19 XP/.test(w)), 'xp overspend warns')
ok(BP.blueprintRequestText({ creation: r5.data.creation }, 'profile').includes('Presence 1 → 2 (10 XP)'), 'xp log reaches the request')

// ---- export / reimport round trip keeps Must and Lean
const out = BP.exportBlueprint(rep, 'profile', { now: '2026-11-29T00:00:00Z' })
const back = BP.readBlueprint(JSON.parse(JSON.stringify(out)), ctx)
ok(back.ok && back.data.brief.fields.sect === 'Camarilla' && back.data.brief.lean.sect && !back.data.brief.lean.role, 'round trip: must and lean survive')
ok(back.data.settings.charType === rep.charType && back.data.brief.tones.join() === rep.brief.tones.join(), 'round trip: settings and tones')
ok(BP.blueprintFileName(out).endsWith('.blueprint.json'), 'file name')

// ---- locked mechanics: merge and conflicts (Profile sheet)
const locked = { clan: 'Ventrue', humanity: 5, attributes: { physical: { strength: 3 }, charisma: 4 }, skills: { leadership: { value: 4, specialties: ['Command'] } }, disciplines: [{ discipline: 'Dominate', dots: 3, powers: ['Compel'] }], advantages: [{ kind: 'background', name: 'Haven', points: 3 }] }
const ai = { name: 'X', clan: 'Brujah', humanity: 7, attributes: { strength: 1, stamina: 2, charisma: 2 }, skills: { brawl: 3, leadership: 1 }, disciplines: [{ discipline: 'dominate', dots: 1 }, { discipline: 'presence', dots: 2 }], merits: [{ name: 'Haven', points: 1 }, { name: 'Contacts', points: 2 }] }
const merged = L.mergeLocked(ai, locked, L.SHEET_SCHEMA, vocab)
const sheet = SS.normalizeSheet(merged, vocab, { charType: 'vampire', powerTier: 'average' })
ok(sheet.clan === 'Ventrue' && sheet.humanity === 5 && sheet.attributes.strength === 3 && sheet.attributes.charisma === 4 && sheet.attributes.stamina === 2, 'lock: scalars and attributes win, the rest stays')
ok(sheet.skills.leadership.value === 4 && sheet.skills.brawl.value === 3, 'lock: skills')
ok(sheet.disciplines.find(d => d.discipline === 'dominate').dots === 3 && sheet.disciplines.some(d => d.discipline === 'presence'), 'lock: disciplines replaced by key, others kept')
ok(sheet.advantages.filter(a => a.name === 'Haven').length === 1 && sheet.advantages.find(a => a.name === 'Haven').points === 3 && sheet.advantages.some(a => a.name === 'Contacts'), 'lock: merits alias, same-named entry replaced')
ok(L.lockConflicts(sheet, locked, L.SHEET_SCHEMA, vocab).length === 0, 'lock: no conflicts when every lock held')
const closed = SS.normalizeSheet(L.mergeLocked(ai, locked, L.SHEET_SCHEMA, vocab, { closed: ['disciplines', 'skills'] }), vocab, { charType: 'vampire' })
ok(closed.disciplines.length === 1 && Object.keys(closed.skills).join() === 'leadership', 'lock: closed lists hold only the locked entries')
// conflicts are reported, not hidden
const bad = { clan: 'Toreador', health: 9, skills: { basketWeaving: 3 }, disciplines: [{ discipline: 'Obtenebration', dots: 2 }] }
const mortal = SS.normalizeSheet(L.mergeLocked(ai, bad, L.SHEET_SCHEMA, vocab), vocab, { charType: 'mortal' })
const cs = L.lockConflicts(mortal, bad, L.SHEET_SCHEMA, vocab)
ok(cs.some(c => /Clan .*doesn't use it/.test(c)), 'conflict: clan on a mortal')
ok(cs.some(c => /Health .*Stamina \+ 3 = 5/.test(c)), 'conflict: derived health')
ok(cs.some(c => /basketWeaving/.test(c)) && cs.some(c => /Obtenebration/.test(c)), 'conflict: unknown skill and discipline')
// a hand edit after the fact shows as a conflict
const edited = { ...sheet, attributes: { ...sheet.attributes, strength: 2 } }
ok(L.lockConflicts(edited, locked, L.SHEET_SCHEMA, vocab).some(c => /strength is locked at 3/.test(c)), 'conflict: a locked value changed later')
ok(L.sheetIsComplete(example.mechanics.sheet, vocab) && !L.sheetIsComplete(locked, vocab), 'complete sheet detection')

// ---- locked mechanics on an SPC
const spcLocked = { health: 7, standardPools: { physical: 5 }, exceptionalPools: [{ skill: 'Brawl', value: 7 }], vampire: { clan: 'Brujah', generation: 11 } }
const spcAi = { name: 'Bouncer', spcType: 'vampire', tier: 'competent', health: 5, willpower: 4, standardPools: { physical: 3, social: 2, mental: 2 }, exceptionalPools: [{ skill: 'brawl', value: 5 }, { skill: 'intimidation', value: 5 }], vampire: { clan: 'Gangrel', generation: 12, hunger: 2 }, bio: {} }
const spec = SPC.normalizeSpc(L.mergeLocked(spcAi, spcLocked, L.SPC_SCHEMA, vocab), vocab, { spcType: 'vampire' })
ok(spec.health === 7 && spec.standardPools.physical === 5 && spec.standardPools.social === 2, 'spc lock: values and nested pools')
ok(spec.exceptionalPools.find(e => e.skill === 'brawl').value === 7 && spec.exceptionalPools.length === 2, 'spc lock: exceptional pools by skill')
ok(spec.vampire.clan === 'Brujah' && spec.vampire.hunger === 2, 'spc lock: vampire block merged')
ok(L.lockConflicts(spec, spcLocked, L.SPC_SCHEMA, vocab).length === 0, `spc lock: no conflicts (${L.lockConflicts(spec, spcLocked, L.SPC_SCHEMA, vocab).join(' | ')})`)
ok(BP.blueprintRequestText({ mechanics: { mode: 'exact', block: spcLocked, closed: [] } }, 'create').startsWith('LOCKED MECHANICS'), 'locked block reaches the request')

// 0.55.1: ties by a name with a nickname or a short form find the actor
const folks = [{ id: 'd1', name: 'Dahlia du Pont' }, { id: 's1', name: 'Sal Moretti' }, { id: 'v1', name: 'Vincent Morello' }]
ok(BP.looseMatches('Dahlia "Dolly" du Pont', folks).map(p => p.id).join() === 'd1', 'a quoted nickname is ignored')
ok(BP.looseMatches('Sal', folks).map(p => p.id).join() === 's1', 'a short name finds the one actor holding it')
ok(!BP.looseMatches('Nobody Here', folks).length, 'no match stays unresolved')

// 0.65.0: must-include details
ok(ex.data.brief.include.split('\n').length === 2 && /fingertip flame/.test(ex.data.brief.include), 'example blueprint include read')
const inc = { brief: B.newBrief() }
BP.applyBlueprint(inc, ex.data, { tab: 'profile', mode: 'replace' })
ok(inc.brief.include === ex.data.brief.include, 'include applied to the form')
BP.applyBlueprint(inc, ex.data, { tab: 'profile', mode: 'merge' })
ok(inc.brief.include.split('\n').length === 2, 'merge does not double include lines')
ok(BP.readBlueprint({ schemaVersion: 1, brief: { mustInclude: 'Motorcycle' } }, ctx).data.brief.include === 'Motorcycle', 'mustInclude alias')
console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
