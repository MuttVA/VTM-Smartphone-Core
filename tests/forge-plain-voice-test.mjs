// Forge 0.57.0: the plain-voice rule and the purple-writing check.
//   node tests/forge-plain-voice-test.mjs
let pass = 0
let fail = 0
const ok = (cond, what) => { if (cond) pass++; else { fail++; console.log(`FAIL: ${what}`) } }

const S = await import('../vtm-chronicle-forge/scripts/style.js')

// The Sebastian St. Clair Mortal Days that prompted this (2026-12-15)
const purple = 'Sebastian St. Clair was born in New Orleans in 1902. His mother played piano every evening before supper — not for anyone, just for herself. Sebastian grew up in that sound the way other children grow up with a grandmother\'s cooking: unremarked, essential, shaping everything that followed. He was talented at all of it and passionately devoted to none of it in the way that makes a person sacrifice everything. What he possessed instead was an almost unnatural quality of attention. He found all of them extraordinary and said so, sincerely, in the way people recognized as different from flattery.'
const plain = 'Sebastian St. Clair was born in New Orleans in 1902, the son of a Creole antiques dealer who sold paintings to Uptown widows. His mother played piano every night before supper. He learned piano, ballroom and oil painting, was good at all three, and never cared enough to starve for any of them. He did not pay the band, but he tipped the bartender fifty bucks. What he was really good at was watching people. Later, buying them.'

const labels = S.purpleMatches(purple).map(m => m.label)
for (const l of ['"not X, just Y"', '"the way others..." simile', '"in a way that"', '"almost unnatural..."', '"a quality of"', 'abstract triad', '"everything that followed"']) ok(labels.includes(l), `catches ${l}`)
ok(S.purpleHits(purple).length >= 5 && S.purpleHits(purple).every(h => h.startsWith('purple: "')), 'purple text reports hits')
ok(S.purpleMatches(plain).length === 0, `plain text is clean (got ${JSON.stringify(S.purpleMatches(plain))})`)
const longText = `${'He ran a pawn shop on Fremont for twenty years and paid the cops on Thursdays. '.repeat(12)}He wanted not money, but time.`
ok(S.purpleHits(longText).length === 0, 'one stray reversal in a long passage is under the threshold')
ok(S.purpleHits('He wanted not money, but time. Then he left town with the cash.').length === 1, 'a short passage is flagged on one tic')
// 0.57.5: Odewale's scheme (2026-12-16)
const bout = 'Blud Kingston runs the fight circuit, and he wants a bout on the card and a seat ringside. The money is not the obstacle. The crowd is, because the bout he wants ends with a body on the floor.'
ok(S.purpleMatches(bout).some(m => m.label === '"not A. B is." reversal'), 'catches "The money is not the obstacle. The crowd is."')
ok(S.purpleMatches('The money isn\'t the problem. The timing is.').length === 1, 'catches the contracted form')
ok(S.purpleMatches('He is not the owner. He rents the place from a cousin and pays late.').length === 0, 'a plain negative is fine')
ok(S.purpleMatches('Thin-Blood Alchemy and a luminous smile').length === 1, 'purple words match, Alchemy is not one')

// 0.57.3: the clipped, punchy tics (Evangeline Beaumont, 2026-12-16)
const clipped = 'The madness is the clan\'s. The coldness is hers. She had it at twenty-three.'
const scheme = 'She wants Salem to tell her the whole initiation. Her method: tea at her residence and questions rehearsed for a week. The problem: she wants the truth while hiding her own. Ignored, she asks more warmly each time, until warmth becomes pressure.'
const cl = S.purpleMatches(clipped).map(m => m.label)
ok(cl.includes('string of short sentences') && cl.includes('mirrored epigram'), 'catches clipped epigrams')
const sl = S.purpleMatches(scheme).map(m => m.label)
ok(sl.filter(l => l === 'colon label').length === 2 && sl.includes('"until X becomes Y"'), 'catches colon labels and the twist ending')
ok(S.purpleMatches(scheme).find(m => m.label === 'colon label').text === 'Her method:', 'label text is clean')
ok(S.purpleMatches('She lost the house, and she is enjoying it.').length === 1, 'catches "and she is enjoying it"')
const flowing = 'Her father owned shares in a few cargo ships, and her uncles held enough of his debt to tell him what to do, so most family dinners turned into fights about freight rates. She married a financier at twenty-three and buried him four years later. The money went into hotels.'
ok(S.purpleMatches(flowing).length === 0, 'flowing plain prose is clean')
ok(S.PLAIN_VOICE.includes('dossier') && S.PLAIN_VOICE.includes('ordinary sentences') && !S.PLAIN_VOICE.includes('mission brief'), 'the rule asks for a dossier in ordinary sentences, not mission-brief slogans')

// wired into the profile and SPC checks
const profile = { epitaph: 'Not a saint, just a buyer', mortalDays: purple, nights: plain, schemes: [{ title: 'Studio', text: plain }] }
const hits = S.profileMotifHits(profile, ['ledger'])
ok(hits.length === 1 && hits[0].field === 'mortalDays', 'profile: only the purple prose field is flagged, titles are not checked')
const spcHits = S.spcMotifHits({ title: 'x', summary: plain, bio: { history: purple, appearance: 'tall' } }, ['ledger'])
ok(spcHits.length === 1 && spcHits[0].label === 'bio.history', 'SPC: bio is checked')
const both = S.profileMotifHits({ mortalDays: `${purple} He kept a ledger.` }, ['ledger'])
ok(both[0].hits.includes('ledger') && both[0].hits.some(h => h.startsWith('purple')), 'banned words and purple hits together')

// the rewrite instruction
const ins = S.motifRewriteInstruction(hits, ['ledger'])
ok(ins.includes('read purple') && ins.includes('PLAIN VOICE') && !ins.includes('banned (ledger'), 'purple-only instruction talks about plain voice, not banned words')
const ins2 = S.motifRewriteInstruction(both, ['ledger'])
ok(ins2.includes('banned (ledger') && ins2.includes('read purple'), 'mixed instruction covers both')
ok(S.motifRewriteInstruction([{ label: 'x', field: 'x', hits: ['ledger'] }], ['ledger']).includes('banned (ledger') && !S.motifRewriteInstruction([{ label: 'x', field: 'x', hits: ['ledger'] }], ['ledger']).includes('read purple'), 'banned-only instruction unchanged in spirit')

// the switch
S.setPlainCheck(false)
ok(S.purpleHits(purple).length === 0 && S.profileMotifHits(profile, []).length === 0, 'switched off: no purple hits')
S.setPlainCheck(true)

// the prompts carry the rule (the prompts import Foundry-free modules only)
const PP = await import('../vtm-chronicle-forge/scripts/prompts-profile.js').catch(e => ({ err: e }))
if (!PP.err) {
  const sys = PP.profileSystemPrompt('major')
  ok(sys.includes('PLAIN VOICE') && !sys.includes('evocative') && !sys.includes('publishable'), 'profile prose prompt: plain voice, no evocative/publishable')
  ok(PP.sheetSystemPrompt({ promptText: () => '' }).includes('PLAIN VOICE'), 'sheet prompt carries plain voice for descriptions')
} else console.log('(prompts-profile.js needs Foundry; skipped)', PP.err.message)

// 0.61.0: riddle-style hooks and storybook lines (Poorly, 2026-12-16)
ok(S.purpleMatches('Her subscription content and the cash she took make her a liability with a camera and a mouth, and the Camarilla would rather not read her name in a story.').length >= 2, 'riddle hook caught')
ok(S.purpleMatches('The Paloma payout makes her a mark in a city full of them.').length === 1, '"a mark in a city full of them" caught')
ok(S.purpleMatches('She has explicit videos online and is holding cash that belongs to her old boss. The Sheriff wants it kept quiet.').length === 0, 'the plain version passes')
console.log(`forge-plain-voice: ${pass} passed, ${fail} failed`)
process.exit(fail ? 1 : 0)
