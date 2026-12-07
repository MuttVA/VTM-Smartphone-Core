// Nocturne Maps 2.0 people (SPCs, groups, stacks, quick places): node tests/people-rules-test.mjs
import { spcKey, isSpcKey, actorIdOf, spcOf, cleanGroups, groupOf, partyOf, withGroup, withoutGroup, withoutMember, namesText, stacksOf, quickOf, quickMatch } from '../vtm-chronicle-phone-map/scripts/v2/people-rules.js'

let pass = 0; let fail = 0
const ok = (c, what) => { if (c) pass++; else { fail++; console.log('FAIL', what) } }

ok(spcKey('abc') === 'a:abc' && isSpcKey('a:abc') && !isSpcKey('u1') && actorIdOf('a:abc') === 'abc' && actorIdOf('u1') === null, 'SPC keys')
ok(spcOf({ lat: 36.1, lng: -115.1 }).hidden === true, 'a new SPC is hidden unless shown')
ok(spcOf({ lat: 36.1, lng: -115.1, hidden: false }).hidden === false, 'a shown SPC stays shown')
ok(spcOf({ lat: 'x', lng: 1 }) === null && spcOf(null) === null, 'an SPC with no spot is dropped')

const g1 = withGroup([], 'g1', ['u1', 'u2', 'a:x'], "Dez's car")
ok(g1.length === 1 && g1[0].members.length === 3 && g1[0].name === "Dez's car", 'a group of three')
ok(partyOf(g1, 'u2').join() === 'u1,u2,a:x' && partyOf(g1, 'u9').join() === 'u9', 'party: the group, or just yourself')
const g2 = withGroup(g1, 'g2', ['u2', 'u3'])
ok(g2.length === 2 && !groupOf(g2, 'u2').members.includes('u1') && groupOf(g2, 'u1').id === 'g1', 'joining a new group leaves the old one')
const g3 = withoutMember(withGroup([], 'g', ['u1', 'u2']), 'u1')
ok(g3.length === 0, 'a group of one ends')
ok(withoutGroup(g2, 'g2').length === 1, 'split up')
ok(cleanGroups([{ id: 'g', members: ['u1', 'gone'] }], new Set(['u1'])).length === 0, 'unknown members are dropped (deleted SPC)')
ok(cleanGroups([{ id: 'a', members: ['u1', 'u2'] }, { id: 'b', members: ['u2', 'u3', 'u4'] }]).find(g => g.id === 'b').members.join() === 'u3,u4', 'one group per person')

ok(namesText(['Dez']) === 'Dez' && namesText(['Dez', 'Lou']) === 'Dez and Lou' && namesText(['A', 'B', 'C']) === 'A, B and C' && namesText(['A', 'B', 'C', 'D']) === 'A and 3 others', 'names text')

const at = (id, lat, lng, extra = {}) => ({ userId: id, lat, lng, ...extra })
const st = stacksOf([at('u1', 36.1, -115.1), at('u2', 36.1001, -115.1), at('u3', 36.2, -115.1)])
ok(st.length === 2 && st[0].members.length === 2 && st[0].key.startsWith('stack:') && st[1].key === 'u3', 'people 11 m apart stack; far ones do not')
const road = stacksOf([at('u1', 36.1, -115.1, { onRoad: true, trip: { id: 't1' } }), at('u2', 36.1, -115.1, { onRoad: true, trip: { id: 't1' } }), at('u3', 36.1, -115.1)])
ok(road.length === 2 && road[0].members.length === 2 && road[0].onRoad && road[1].key === 'u3', 'travellers stack only with their own trip')
ok(stacksOf([at('u1', 36.1, -115.1, { onRoad: true, trip: { id: 't1' } }), at('u2', 36.1, -115.1, { onRoad: true, trip: { id: 't2' } })]).length === 2, 'two trips passing never stack')

const q = quickOf([{ id: 'q1', name: 'Elysium', lat: 36.1, lng: -115.1 }, { id: 'bad' }])
ok(q.length === 1 && quickMatch(q, { lat: 36.1001, lng: -115.1 })?.id === 'q1' && !quickMatch(q, { lat: 36.11, lng: -115.1 }), 'quick places: cleaned, matched within 25 m')

console.log(`${pass} passed${fail ? `, ${fail} failed` : ''}`)
if (fail) process.exit(1)
