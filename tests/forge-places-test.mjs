// Forge 0.52.0: places the request or the character names get their own facts block
import { strict as assert } from 'node:assert'
globalThis.game ??= { settings: { get: () => ({}) }, user: { isGM: true } }
const S = new URL('../vtm-chronicle-forge/scripts/', import.meta.url).href
const P = await import(`${S}places-facts.js`)
let n = 0
const ok = (c, m) => { assert.ok(c, m); n++ }

ok(P.namesPlace('She deals out of the Velvet Room most nights.', 'The Velvet Room'), 'matches without "the"')
ok(!P.namesPlace('a haven downtown', 'Haven'), 'generic names never match')
ok(!P.namesPlace('the velvet roomba', 'Velvet Room'), 'whole words only')

const index = P.placeIndex({
  lore: [{ name: 'The Velvet Room', spec: { kind: 'location', subtype: 'club', name: 'The Velvet Room', summary: 'A members-only lounge under the Bellagio.', sections: [{ title: 'Who runs it', text: 'Vincent Morello owns it through a shell company.' }], entries: [], gm: { secrets: '', entries: [], hooks: [] }, domain: null } }],
  pins: [{ type: 'marker', kind: 'nightlife', label: 'Velvet Room', address: '3600 S Las Vegas Blvd', description: 'Back entrance by the loading dock.' }, { type: 'marker', kind: 'pin', label: 'Dropped pin' }],
  props: [{ name: 'Bellagio Penthouse', type: 'haven', ownerId: 'v1', tenure: 'own', haven: 4, uses: ['sleep'], upgrades: ['blackout'], traits: [{ name: 'Postern', dots: 2 }] }],
  listings: [{ name: 'Desert Rose Motel', type: 'front', city: 'Las Vegas', blurb: 'Cash only.' }],
  orgs: [{ name: 'The Morello Family', places: ['The Velvet Room'], holdings: [] }],
  cast: [{ name: 'Dahlia du Pont', place: 'Velvet Room' }],
  actorName: id => (id === 'v1' ? 'Vincent Morello' : '')
})
const room = index.find(p => p.key === 'velvet room')
ok(room && room.facts.length >= 4, 'lore, pin, org and people merge under one name')
ok(room.facts.some(f => f.includes('Vincent Morello owns it')), 'lore text kept')
ok(room.facts.some(f => f.includes('Back entrance')), 'pin description kept')
ok(room.facts.some(f => f.includes('Organizations based here: The Morello Family')), 'org based here')
ok(room.facts.some(f => f.includes('People based here: Dahlia du Pont')), 'people based here')
ok(!index.some(p => p.key === 'dropped pin'), 'generic pins dropped')
const pent = index.find(p => p.key === 'bellagio penthouse')
ok(pent.facts[0].includes('held by Vincent Morello, owned outright') && pent.facts[0].includes('Haven 4') && pent.facts[0].includes('Postern 2'), 'property facts')
ok(index.some(p => p.key === 'desert rose motel' && p.facts[0].startsWith('Listing')), 'listing kept')

const hit = P.mentionedPlaces('Sterling wants a seat at the Velvet Room and a room at the Bellagio Penthouse.', index)
ok(hit.length === 2 && hit[0].key === 'bellagio penthouse', 'longest names first')
const block = P.placesBlock(hit)
ok(block.startsWith('PLACES ALREADY IN THE CHRONICLE') && block.includes('### The Velvet Room'), 'the block')
ok(P.placesBlock([]) === '', 'empty when none')
ok(P.worldFixInstruction({}) === '' && P.worldFixInstruction({ places: block }).includes('who owns, runs or rules'), 'fix instruction')
ok(P.placeKey('The Tuxedo (Nosferatu)') === 'tuxedo', 'a trailing note is not part of the name')
const idx2 = P.placeIndex({ props: [{ name: '1-Bedroom Condo at The Ogden', type: 'haven' }], pins: [{ type: 'marker', kind: 'nightlife', label: 'The Tuxedo (Nosferatu)', description: 'Nosferatu bar.' }] })
ok(P.mentionedPlaces('She keeps a condo at the Ogden.', idx2).length === 1, '"X at Y" also answers to Y')
ok(P.mentionedPlaces('Meet me at the Tuxedo.', idx2).length === 1, 'the Tuxedo matches its pin')
console.log(`forge places: ${n} checks passed`)
