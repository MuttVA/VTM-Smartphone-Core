// Forge: sourcebook-style profiles (importance tiers, book stat block, click-to-edit stats), in Node.
//   node tests/forge-profile-book-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const S = '../vtm-chronicle-forge/scripts/'
const [V, SS, SP, PP, SE, PA] = await Promise.all(['vocab', 'spec-sheet', 'spec-profile', 'prompts-profile', 'stat-edit', 'patch'].map(m => import(`${S}${m}.js`)))

const attrs = [['strength', 'Strength', 'physical'], ['dexterity', 'Dexterity', 'physical'], ['stamina', 'Stamina', 'physical'], ['charisma', 'Charisma', 'social'], ['manipulation', 'Manipulation', 'social'], ['composure', 'Composure', 'social'], ['intelligence', 'Intelligence', 'mental'], ['wits', 'Wits', 'mental'], ['resolve', 'Resolve', 'mental']]
const skills = [['athletics', 'Athletics', 'physical'], ['brawl', 'Brawl', 'physical'], ['firearms', 'Firearms', 'physical'], ['intimidation', 'Intimidation', 'social'], ['leadership', 'Leadership', 'social'], ['streetwise', 'Streetwise', 'social'], ['politics', 'Politics', 'mental'], ['technology', 'Technology', 'mental']]
const vocab = V.buildVocab({
  attributes: attrs.map(([id, name, type]) => ({ id, name, type })),
  skills: skills.map(([id, name, type]) => ({ id, name, type })),
  disciplines: [{ id: 'dominate', name: 'Dominate' }, { id: 'fortitude', name: 'Fortitude' }, { id: 'presence', name: 'Presence' }, { id: 'auspex', name: 'Auspex' }]
})

const raw = {
  name: 'Marcus Hale', charType: 'vampire', clan: 'Ventrue', sire: 'Old Lady Vance', generation: 9, bloodPotency: 2, humanity: 5,
  born: '1961', embraced: '1987', ambition: 'Make the Strip answer to one hand', desire: 'Find the leak', predatorType: 'Siren',
  convictions: [{ conviction: 'Never abandon the old block', touchstone: 'Denise Hale, his sister, a nurse at Sunrise' }],
  attributes: { strength: 3, dexterity: 3, stamina: 3, charisma: 4, manipulation: 4, composure: 3, intelligence: 3, wits: 3, resolve: 4 },
  skills: { brawl: 3, intimidation: { value: 4, specialties: ['Insults'] }, leadership: 4, politics: 2 },
  disciplines: [{ discipline: 'dominate', dots: 3, powers: [{ name: 'Compel', level: 1 }, { name: 'Mesmerize', level: 2 }, { name: 'The Forgetful Mind', level: 3 }] }, { discipline: 'presence', dots: 2, powers: [] }],
  advantages: [{ kind: 'background', name: 'Haven', points: 3, source: 'a house in Paradise Palms' }, { kind: 'background', name: 'Mawla', points: 3 }]
}
const sheet = SS.normalizeSheet(raw, vocab, { charType: 'vampire', powerTier: 'strong' })

// --- tiers
const T = SP.PROFILE_TIERS
ok(Object.keys(T).join() === 'prince,major,notable,minor', 'four importance tiers, longest first')
// 0.65.0: each tier raised again for the Manner bullet, a fuller Mien and more relationships
ok(T.prince.words.join() === '3000,3500' && T.major.words.join() === '2400,2950' && T.notable.words.join() === '1800,2150' && T.minor.words.join() === '1450,1700', 'tier totals (book scale + 200, + manner/mien/relationships)')
ok(SP.profileTier('full') === 'major' && SP.profileTier('supporting') === 'minor' && SP.profileTier('prince') === 'prince' && SP.profileTier(undefined) === 'major', 'old detail levels map onto tiers')
const mid = t => {
  const b = T[t].budget
  const c = T[t].counts
  const m = r => { const [lo, hi] = r.split('-').map(Number); return (lo + hi) / 2 }
  const avg = ([lo, hi]) => (lo + hi) / 2
  return m(b.mortalDays) + m(b.nights) + m(b.scheme) * avg(c.schemes) + m(b.domain) * avg(c.domain) + m(b.tool) * avg(c.tools) + m(b.relationship) * avg(c.relationships) + m(b.whisper) * avg(c.whispers) + m(b.mask) + m(b.mien) + m(b.manner)
}
for (const t of Object.keys(T)) ok(Math.abs(mid(t) - (T[t].words[0] + T[t].words[1]) / 2) < T[t].words[1] * 0.15, `${t}: the section budgets add up to about the tier total (${Math.round(mid(t))})`)

// --- prompts
for (const t of Object.keys(T)) {
  const p = PP.profileSystemPrompt(t)
  ok(p.includes(`${T[t].words[0].toLocaleString()}-${T[t].words[1].toLocaleString()} words`), `${t}: the prompt states the tier total`)
  ok(p.includes(`mortalDays (about ${T[t].budget.mortalDays} words`), `${t}: the prompt carries the tier's section budget`)
}
ok(!/Chicago|Jackson|Lodin/.test(PP.profileSystemPrompt('prince')), 'the prompt never names the reference book or its characters')
ok(/MORTAL DAYS: <subtitle>.*KINDRED RELATIONSHIPS; MASK AND MIEN; WHISPERS/s.test(PP.profileSystemPrompt('major')), 'the prompt describes the printed order')
ok(PP.profileSystemPrompt('full') === PP.profileSystemPrompt('major'), 'the old "full" prompt is the Major prompt')
ok(/Importance tier: Notable/.test(PP.buildProfileRequest({ request: 'x', detail: 'notable', sheetJson: '{}', context: '' })), 'the request names the tier')

// --- profile normalizing: grouped relationships, statNote
const profile = SP.normalizeProfile({
  epitaph: 'The New Hand on the Strip', quote: 'Power is a habit.', mortalTitle: 'The Block', mortalDays: 'A.\n\nB.', nightsTitle: 'The Crown', nights: 'C.',
  schemes: [{ title: 'Favor Trading', text: 'He trades favors.' }],
  domain: [{ name: 'Paradise Palms House', rating: 'Haven 3', text: 'A ranch house.' }],
  tools: [{ name: 'The Desk', rating: 'Retainers 2', text: 'Bouncers.' }],
  relationships: [{ people: [{ name: 'Ava', stance: 'loyal' }, { name: 'Ben', stance: 'Love' }], text: 'His childer.' }, { name: 'Old Lady Vance', stance: 'Mawla 3, Wary', text: 'His sire.' }],
  whispers: [{ title: 'Diablerie', text: 'They say...', verdict: 'false', explanation: 'No.' }],
  mask: 'Bishop Blake (Mask 2).', mien: 'Tall, white suit.', presentation: 'Goes still.', statNote: 'Weak blood, deep pockets.'
})
ok(profile.relationships[0].people.length === 2 && profile.relationships[0].name === 'Ava, Ben' && profile.relationships[0].stance === 'Loyal', 'a relationship bullet can group several people')
ok(SP.relationshipLabel(profile.relationships[0]) === 'Ava (Loyal) Ben (Love)', 'grouped label reads like the book')
ok(SP.relationshipLabel({ name: 'Old', stance: 'Wary' }) === 'Old (Wary)', 'old saved relationships still render')
ok(profile.statNote === 'Weak blood, deep pockets.', 'statNote kept')
const warns = SP.checkProfile(profile, sheet, 'major')
ok(warns.some(w => /Only 1 scheme\(s\); a Major profile should have 4-5/.test(w)), 'counts are checked against the tier')
ok(warns.some(w => /"Retainers" is rated under Thralls and Tools/.test(w)) && !warns.some(w => /"Mawla" is rated/.test(w)) && !warns.some(w => /"Haven" is rated/.test(w)), 'ratings checked, including a Mawla stance')
ok(SP.checkProfile({ ...profile, relationships: [{ name: 'Old', stance: 'Wary', text: 'x' }] }, sheet, 'full').length > 0, 'old profiles without people still check')

// --- book layout
const md = SP.blocksToMarkdown(SP.profileBlocks(sheet, profile, vocab, { stOnly: false }))
const order = ['## Marcus Hale', '**Epitaph:**', '**Quote:**', '**Clan:** Ventrue', '### MORTAL DAYS: The Block', '### KINDRED NIGHTS: The Crown', '### PLOTS AND SCHEMES', '### DOMAIN AND HAVEN', '### THRALLS AND TOOLS', '### KINDRED RELATIONSHIPS', '### MASK AND MIEN', '### WHISPERS', '### TRAITS', '**Sire:** Old Lady Vance', '**Embraced:** 1987 (Born 1961)', '**Ambition:**', '**Convictions:** Never abandon the old block', '**Touchstones:** Denise Hale', '**Humanity:** 5', '**Generation:** 9th', '**Blood Potency:** 2', '**Attributes:** Strength 3, Dexterity 3, Stamina 3; Charisma 4', '**Secondary Attributes:** Health 6, Willpower 7', '**Skills:** Brawl 3; Intimidation (Insults) 4, Leadership 4; Politics 2', '**Disciplines:** Dominate 3, Presence 2', '**Note:** Weak blood, deep pockets.']
let at = -1
for (const o of order) {
  const i = md.indexOf(o, at + 1)
  ok(i > at, `book copy in order: ${o}`)
  if (i > at) at = i
}
ok(md.includes('- **Paradise Palms House (Haven 3)** A ranch house.') && md.includes('- **Ava (Loyal) Ben (Love)** His childer.') && md.includes('- **Favor Trading:** He trades favors.'), 'labels without a colon where the book prints none')
ok(md.includes('- Bishop Blake (Mask 2).') && md.includes('- Tall, white suit.'), 'Mask and Mien are two plain bullets')
ok(!/Predator|Desire|Compel|Sect \/|Presentation|Under Pressure|STORYTELLER/.test(md), 'the book copy leaves out what the book never prints')
const full = SP.blocksToMarkdown(SP.profileBlocks(sheet, profile, vocab, { stOnly: true }))
ok(/### STORYTELLER UTILITY/.test(full) && /Predator Type:\*\* Siren/.test(full) && /Compel/.test(full) && /\*\*Under Pressure:\*\* Goes still\./.test(full) && /Diablerie — FALSE/.test(full), 'the Storyteller block keeps the rest')
const html = SP.blocksToHtml(SP.profileBlocks(sheet, profile, vocab, { stOnly: false, stats: false }))
ok(!/TRAITS/.test(html) && /<li><strong>Ava \(Loyal\) Ben \(Love\)<\/strong> His childer\.<\/li>/.test(html), 'html, and the stat block can be left out for the clickable one')

// --- click-to-edit
const apply = (s, path, input) => {
  const r = SE.statPatch(s, path, input, vocab)
  const rawNext = PA.mergePatch(s === sheet ? raw : s._raw, r.patch)
  const next = SS.normalizeSheet(rawNext, vocab, { charType: 'vampire', powerTier: 'strong' })
  next._raw = rawNext
  return { r, next }
}
let { r, next } = apply(sheet, 'attributes.stamina', '5')
ok(next.attributes.stamina === 5 && next.health === 8 && r.from === '3' && r.to === '5', 'an Attribute edit, Health follows')
ok(next.skills.brawl.value === 3 && next.disciplines.length === 2 && next.name === 'Marcus Hale', 'nothing else changed')
;({ r, next } = apply(next, 'skills.intimidation', '5 (Insults, Threats)'))
ok(next.skills.intimidation.value === 5 && next.skills.intimidation.specialties.join() === 'Insults,Threats', 'a Skill edit with specialties')
;({ next } = apply(next, 'skills.politics', '0'))
ok(!next.skills.politics, '0 removes a Skill')
;({ next } = apply(next, 'skills.technology', '2 (Computers)'))
ok(next.skills.technology.value === 2, 'a new Skill is added')
;({ r, next } = apply(next, 'disciplines.dominate', '2'))
ok(next.disciplines.find(d => d.discipline === 'dominate').dots === 2 && next.disciplines.find(d => d.discipline === 'dominate').powers.length === 3 && /The Forgetful Mind is now above/.test(r.note), 'Discipline dots change, powers kept and flagged')
;({ next } = apply(next, 'disciplines.auspex', '1'))
ok(next.disciplines.some(d => d.discipline === 'auspex' && d.dots === 1), 'a new Discipline is added')
;({ next } = apply(next, 'disciplines.presence', '0'))
ok(!next.disciplines.some(d => d.discipline === 'presence'), '0 removes a Discipline')
;({ next } = apply(next, 'generation', '8'))
ok(next.generation === '8th', 'Generation')
;({ next } = apply(next, 'bloodPotency', '3'))
ok(next.bloodPotency === 3, 'Blood Potency')
;({ next } = apply(next, 'sire', 'Someone Else'))
ok(next.sire === 'Someone Else', 'a text field')
let threw = ''
try { SE.statPatch(next, 'attributes.strength', '7', vocab) } catch (e) { threw = e.message }
ok(/from 1 to 5/.test(threw), 'out-of-range values are refused with a plain message')
threw = ''
try { SE.statPatch(next, 'skills.brawl', 'lots', vocab) } catch (e) { threw = e.message }
ok(/0 to 5|number of dots/.test(threw), 'a Skill needs a number')
const rows = SE.statRows(next, vocab)
ok(rows.map(x => x.label).join() === 'Clan,Sire,Embraced,Ambition,Convictions,Touchstones,Humanity,Generation,Blood Potency,Attributes,Secondary Attributes,Skills,Disciplines', 'clickable rows in book order')
ok(rows.find(x => x.label === 'Attributes').groups.flat().every(i => i.path.startsWith('attributes.')) && rows.find(x => x.label === 'Secondary Attributes').items.every(i => !i.path), 'Attributes clickable; Health and Willpower derived, not editable')
ok(rows.find(x => x.label === 'Skills').add.options.some(o => o[0] === 'athletics') && !rows.find(x => x.label === 'Skills').add.options.some(o => o[0] === 'brawl'), 'the add list offers only Skills not yet rated')
ok(SE.parseSkill('Grappling, Boxing 3').specialties.join() === 'Grappling,Boxing', 'specialties before the number')

// 0.55.3: long Domain entries are kept, and an overrun ends on a whole sentence
const longText = 'Evelyn keeps the floor. '.repeat(60)
const lp = SP.normalizeProfile({ domain: [{ name: 'Penthouse 47', text: longText.slice(0, 1400) }] })
ok(lp.domain[0].text.length >= 1350 && !lp.domain[0].text.endsWith('…'), 'a 1,400-character Domain entry is kept whole')
ok(SP.sentenceClip('One two three. Four five six seven. Eight nine ten eleven', 45) === 'One two three. Four five six seven.', 'an overrun ends on the last whole sentence')

console.log(`${pass} passed, ${fail} failed`)
if (fail) process.exit(1)
