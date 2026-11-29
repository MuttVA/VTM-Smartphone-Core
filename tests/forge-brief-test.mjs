// Forge: the Character brief (brief.js), in Node.
//   node tests/forge-brief-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const B = await import('../vtm-chronicle-forge/scripts/brief.js')
const N = await import('../vtm-chronicle-forge/scripts/names.js')

// empty brief: nothing added
const empty = B.newBrief()
ok(B.briefText(empty) === '', 'empty brief adds nothing')
ok(B.requestWithBrief('  A casino host  ', empty) === 'A casino host', 'empty brief leaves the request as typed')
ok(!B.hasBrief(empty), 'empty brief is not a brief')

// fields, must and lean
const b = B.newBrief()
b.fields.clan = 'Toreador'
b.fields.sect = ' Camarilla '
b.fields.temperament = 'warm in public'
b.lean.temperament = true
b.fields.creed = 'Martial' // a hunter-only field
b.tones = ['glamorous', 'menacing']
b.avoid = 'no dead spouse'
b.notes = 'Was a showgirl at the Sands.\n\n- Knew the Rat Pack\n- Owes the Prince'
b.ties = [B.makeTie({ id: 'a1', name: 'Marcus Hale', what: 'Ventrue, Camarilla' }, 'sire', 'he chose her in 1962')]
const t = B.briefText(b, 'vampire')
ok(t.includes('MUST') && t.includes('- Clan or bloodline: Toreador'), 'must field listed')
ok(t.includes('- Sect or allegiance: Camarilla'), 'value trimmed')
ok(/LEAN[^\n]*\n- Temperament: warm in public/.test(t), 'lean field listed under LEAN')
ok(!t.includes('Martial'), 'hunter-only field left out of a vampire')
ok(B.briefText(b, 'hunter').includes('Creed: Martial') && !B.briefText(b, 'hunter').includes('Toreador'), 'type decides the fields')
ok(B.briefText(b, '').includes('Martial') && B.briefText(b, '').includes('Toreador'), 'any type keeps every field')
ok(t.includes('TONE: glamorous, menacing'), 'tones')
ok(t.includes('Marcus Hale (Ventrue, Camarilla) is their sire. he chose her in 1962.'), 'tie line')
ok(t.includes('AVOID') && t.includes('no dead spouse'), 'avoid')
ok(t.includes('BACKGROUND NOTES') && t.includes('- Knew the Rat Pack\n- Owes the Prince'), 'notes keep their bullets')
ok(B.requestWithBrief('', b, 'vampire').startsWith('Create the character the brief below describes.'), 'brief alone makes a request')
ok(B.requestWithBrief('A singer', b, 'vampire').startsWith('A singer\n\nCHARACTER BRIEF'), 'typed request first')

const c = B.briefCount(b, 'vampire')
ok(c.fields === 3 && c.tones === 2 && c.ties === 1 && c.avoid && c.notes > 5, 'counts')

// about: values, tie names, notes
const about = B.briefAbout(b, 'vampire')
ok(about.includes('Marcus Hale') && about.includes('Toreador') && about.includes('Sands'), 'about carries what retrieval needs')

// name field and the Real Names lookup
const n = B.newBrief()
n.fields.name = 'Rosa Delgado'
ok(N.requestNamesCharacter(B.requestWithBrief('', n)), 'a Must name stops a real name being offered')
n.lean.name = true
ok(!N.requestNamesCharacter(B.requestWithBrief('', n)), 'a Lean name still gets real names offered')
const notesOnly = B.newBrief()
notesOnly.notes = 'Her bartender, a man named Tony, keeps her secrets.'
ok(N.requestNamesCharacter(B.requestWithBrief('', notesOnly)), '(the notes would trip the name check)')
ok(!N.requestNamesCharacter(B.requestForNames('', notesOnly)), 'so the names lookup reads the brief without its notes')
notesOnly.fields.heritage = 'Filipino-American'
ok(B.requestForNames('', notesOnly).includes('Filipino-American'), 'heritage reaches the names lookup')

// notes cap and roles
const big = B.newBrief()
big.notes = 'x '.repeat(30000)
ok(B.briefText(big).length < B.NOTES_MAX + 600, 'notes capped')
ok(B.makeTie({ id: 'x', name: 'A' }, 'nonsense').role === 'other', 'unknown role becomes other')
ok(Object.values(B.TIE_ROLES).every(r => r.line('X').includes('X')), 'every role line names the person')
ok(new Set(B.BRIEF_FIELDS.map(f => f.id)).size === B.BRIEF_FIELDS.length, 'field ids unique')

// 0.42.0: paste-to-fill
{
  const p = B.parseBriefPaste([
    '**Name:** Delphine Okafor',
    '- Clan: Toreador (lean)',
    'Generation: 11th | Sect: Camarilla',
    'Age: looks about 40',
    'Personality - warm in public',
    '  cold arithmetic in private',
    'Job: casino host',
    'Tone: glamorous, Menacing, bittersweet',
    'Avoid: no dead spouse',
    'Type: Kindred',
    'Hair: silver',
    '',
    'Background:',
    'Was a showgirl at the Sands.',
    '- Knew the Rat Pack'
  ].join('\r\n'))
  ok(p.fields.name === 'Delphine Okafor', 'paste: markdown-bold label')
  ok(p.fields.clan === 'Toreador' && p.lean.clan === true, 'paste: bullet + (lean) tag')
  ok(p.fields.generation === '11th' && p.fields.sect === 'Camarilla', 'paste: two fields on one line with |')
  ok(p.fields.gender === 'looks about 40', 'paste: Age alias')
  ok(p.fields.temperament === 'warm in public; cold arithmetic in private', 'paste: dash label + continuation line')
  ok(p.fields.role === 'casino host', 'paste: Job alias')
  ok(p.tones.join() === 'glamorous,menacing' && p.unknownTones.join() === 'bittersweet', 'paste: tones, known vs unknown')
  ok(p.avoid === 'no dead spouse', 'paste: avoid')
  ok(p.type === 'vampire', 'paste: Type Kindred -> vampire')
  ok(p.notes.includes('Hair: silver') && p.notes.includes('Was a showgirl at the Sands.') && p.notes.includes('- Knew the Rat Pack') && p.notes.includes('Tone: bittersweet'), 'paste: unknown label, notes section and unknown tones kept in notes')
  ok(!('lean' in p.fields) && p.filled.length === 7, 'paste: filled list')

  const before = B.newBrief()
  before.fields.clan = 'Brujah'
  before.fields.look = 'leather'
  before.tones = ['menacing']
  before.notes = 'Old note.'
  before.avoid = 'no Dominate'
  const after = B.applyBriefPaste(before, p)
  ok(after.fields.clan === 'Toreador' && after.fields.look === 'leather', 'apply: pasted field replaces, others kept')
  ok(after.tones.join() === 'menacing,glamorous', 'apply: tones merged without duplicates')
  ok(after.notes.startsWith('Old note.\n\n') && after.avoid === 'no Dominate; no dead spouse', 'apply: notes and avoid appended')
  ok(before.fields.clan === 'Brujah', 'apply: does not mutate the old brief')
  ok(B.briefText(after, 'vampire').includes('- Clan or bloodline: Toreador'), 'apply: result reaches the brief text')

  const prose = B.parseBriefPaste('She arrived in 1955 - nobody knows why.\nClan: Ventrue')
  ok(prose.notes === 'She arrived in 1955 - nobody knows why.' && prose.fields.clan === 'Ventrue', 'paste: a prose line with a dash is not a label')
  ok(B.parseBriefPaste('').filled.length === 0 && B.parseBriefPaste('').notes === '', 'paste: empty')
}

// 0.43.0: the AI sort of a loose paste
{
  const msgs = B.briefSortMessages('A tired Brujah bartender, maybe a Camarilla turncoat.', 'mortal')
  ok(msgs.length === 2 && msgs[1].content.includes('tired Brujah bartender'), 'ai sort: the paste is sent')
  ok(!msgs[0].content.includes('- clan:') && msgs[0].content.includes('- role:'), 'ai sort: only boxes for the form type are offered')
  ok(msgs[0].content.includes('sympathetic') && msgs[0].content.includes('Never invent'), 'ai sort: tones and the no-invention rule')

  const text = 'Delphine runs the high-roller floor at the Flamingo. Toreador, maybe Camarilla. Warm in public, cold underneath. She was a showgirl at the Sands in 1962 and knew the Rat Pack. Never make her a victim.'
  const r = B.briefFromAi({ fields: { role: 'high-roller host at the Flamingo', clan: 'Toreador', sect: 'Camarilla', temperament: 'warm in public, cold underneath', bogus: 'x', look: '' }, lean: { sect: true, role: 'yes' }, tones: ['Glamorous', 'sparkly'], avoid: 'making her a victim', type: 'Kindred', notes: 'Showgirl at the Sands in 1962; knew the Rat Pack.' }, text)
  ok(r.filled.join() === 'role,clan,sect,temperament', 'ai sort: unknown and empty boxes dropped')
  ok(r.lean.sect === true && !r.lean.role, 'ai sort: only a true lean counts')
  ok(r.tones.join() === 'glamorous', 'ai sort: only known tones')
  ok(r.type === 'vampire' && r.avoid === 'making her a victim', 'ai sort: type word mapped, avoid kept')
  ok(!r.notes.includes('full paste'), 'ai sort: a full reply does not repeat the paste')
  const thin = B.briefFromAi({ fields: { clan: 'Toreador' } }, text)
  ok(thin.notes.includes(text), 'ai sort: a reply that dropped most of the text keeps the whole paste in the notes')
  ok(B.briefFromAi(null, '').filled.length === 0, 'ai sort: junk reply is empty')
}

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
