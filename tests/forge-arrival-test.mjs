// Forge 0.64.0: a profile born outside the chronicle's city must say how they came to it.
//   node tests/forge-arrival-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }
const S = '../vtm-chronicle-forge/scripts/'
const A = await import(`${S}arrival.js`)
const PP = await import(`${S}prompts-profile.js`)
const SP = await import(`${S}spec-profile.js`)

const icarus = {
  mortalDays: 'Jesse Mercer was born in 1996 in a Winnebago outside Abilene, Texas, into a family that owned eleven trucks and a tent. By twenty he was one of the reasons people bought tickets. That July, at twenty, the woman from the comments Embraced him.',
  nights: 'His sire is Sofia Venegas. The Deadbeats began in 2018 in a rented cinderblock warehouse off Commerce Street.'
}
ok(A.cityNames('Las Vegas').join('|') === 'Las Vegas|Vegas', 'Las Vegas also answers to Vegas')
ok(/Abilene, Texas/.test(A.arrivalGap(icarus, 'Las Vegas')), 'Icarus is flagged')
ok(/when or why they came to Las Vegas/.test(A.arrivalInstruction(icarus, 'Las Vegas')), 'instruction names the city')
ok(/mortalDays/.test(A.arrivalInstruction(icarus, 'Las Vegas')) && /nights/.test(A.arrivalInstruction(icarus, 'Las Vegas')), 'instruction names the two fields')

const fixed = { ...icarus, mortalDays: `${icarus.mortalDays} The show was booked for a summer run off the Strip in Las Vegas in 2016, and it never left.` }
ok(A.arrivalGap(fixed, 'Las Vegas') === '', 'a stated move clears it')
ok(A.arrivalGap({ ...icarus, nights: 'In 2017 he followed Ambrose to Vegas and stayed.' }, 'Las Vegas') === '', 'a move in Kindred Nights, short name')
ok(A.arrivalGap({ mortalDays: 'Dana Ruiz was born in Las Vegas in 1979 to a pit boss.' }, 'Las Vegas') === '', 'a native is fine')
ok(A.arrivalGap({ mortalDays: 'Dana Ruiz was born in North Las Vegas in 1979.' }, 'Las Vegas') === '', 'a native of a suburb is fine')
ok(A.arrivalGap({ mortalDays: 'Dana Ruiz was born in 1979 to a pit boss and a showgirl.' }, 'Las Vegas') === '', 'no birthplace named: no flag')
ok(A.arrivalGap({ mortalDays: 'Dana was born in March 1979 to a pit boss.' }, 'Las Vegas') === '', 'a month is not a place')
ok(A.arrivalGap({ mortalDays: 'Dana grew up in Reno.' }, 'Las Vegas') !== '', 'grew up elsewhere counts')
ok(A.arrivalGap(null) === '' && A.arrivalInstruction({ mortalDays: '' }) === '', 'empty is fine')
ok(A.arrivalGap({ mortalDays: 'Born in Chicago in 1950.', nights: 'He came to Paris in 1990.' }, 'Paris') === '', 'any city')

const sys = PP.profileSystemPrompt('major')
ok(/grew up anywhere other than Las Vegas, the entry must say plainly when, why and how they came to Las Vegas/.test(sys), 'Mortal Days rule in the prompt')
ok(/if they came to Las Vegas after the Embrace, when, why and how they came/.test(sys), 'Kindred Nights rule in the prompt')

const SHEET = { advantages: [], flaws: [], distinctions: [] }
const base = SP.normalizeProfile({ epitaph: 'Masked Fire Artist', quote: 'x', ...icarus })
ok(SP.checkProfile(base, SHEET, 'major').some(w => /never says when or why they came to Las Vegas/.test(w)), 'preview warning')
ok(!SP.checkProfile(SP.normalizeProfile({ ...base, ...fixed }), SHEET, 'major').some(w => /came to Las Vegas/.test(w)), 'no warning once fixed')

console.log(`${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
