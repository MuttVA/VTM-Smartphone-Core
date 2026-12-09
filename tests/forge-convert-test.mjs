// Forge 0.53.0: Quick SPC -> full character; every suite link moves to the new actor
import { strict as assert } from 'node:assert'
globalThis.game ??= { settings: { get: () => ({}) }, user: { isGM: true } }
const S = new URL('../vtm-chronicle-forge/scripts/', import.meta.url).href
const C = await import(`${S}convert-world.js`)
let n = 0
const ok = (c, m) => { assert.ok(c, m); n++ }

const OLD = 'aaaaaaaaaaaaaaaa'
const NEW = 'bbbbbbbbbbbbbbbb'
const maps = { spcs: { [OLD]: { lat: 1, lng: 2 }, other: { x: 1 } }, items: [{ spcActorId: OLD, label: 'Bellagio' }, { creatorActorId: 'zzz' }] }
const r = C.rewriteIds(maps, OLD, NEW)
ok(r.changed, 'changed')
ok(r.value.spcs[NEW] && !r.value.spcs[OLD], 'object keys move')
ok(r.value.items[0].spcActorId === NEW && r.value.items[1].creatorActorId === 'zzz', 'values move, others stay')
ok(maps.spcs[OLD], 'the original is not touched')
ok(C.rewriteIds({ uuid: `Actor.${OLD}`, text: `see @UUID[Actor.${OLD}]{Dolly}` }, OLD, NEW).value.text.includes(`Actor.${NEW}`), 'uuids and text links move')
ok(!C.rewriteIds({ a: 'nothing' }, OLD, NEW).changed, 'unchanged stays unchanged')

const f = C.rewriteFlags({ 'vtm-chronicle-phone-holdings': { ownerId: OLD }, core: { sheetClass: OLD }, 'minds-theater': { who: [OLD] } }, OLD, NEW)
ok(f.scopes.length === 2 && f.patch['vtm-chronicle-phone-holdings'].ownerId === NEW && !f.patch.core, 'only the suite\'s flag scopes')

const carried = C.carriedFlags({ 'vtm-chronicle-forge': { spec: {}, generated: true, castPlace: 'Bellagio', stance: 'ally' }, 'vtm-chronicle-phone-calls': { number: '702-555-0101' } }, { 'vtm-chronicle-forge': { generated: true, sheet: {} } })
ok(carried['vtm-chronicle-forge'].castPlace === 'Bellagio' && !('spec' in carried['vtm-chronicle-forge']) && !('generated' in carried['vtm-chronicle-forge']), 'Forge keeps the cast flags, not the old SPC data')
ok(carried['vtm-chronicle-phone-calls'].number === '702-555-0101', 'other modules\' flags carry over')

const spc = { name: 'Dahlia du Pont', spcType: 'vampire', vampire: { clan: 'Toreador', generation: 11 }, standardPools: { physical: 3, social: 6, mental: 4 } }
const req = C.conversionRequest(spc, 'Biography:\nVincent\'s lover.', '')
ok(req.startsWith('CONVERSION') && req.includes('Dahlia du Pont') && req.includes('Toreador, Generation 11') && req.includes("Vincent's lover"), 'the request')
ok(C.charTypeForSpc(spc) === 'vampire' && C.charTypeForSpc({ spcType: 'vampire', vampire: { clan: 'Thin-Blood' } }) === 'thinblood' && C.charTypeForSpc({ spcType: 'ghoul' }) === 'ghoul', 'character type')
console.log(`forge convert: ${n} checks passed`)
