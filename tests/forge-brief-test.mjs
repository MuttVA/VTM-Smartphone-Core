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

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
