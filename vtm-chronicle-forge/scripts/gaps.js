/**
 * VtM Chronicle Suite — Forge: World gaps (pure logic)
 *
 * 0.40.0. Reads the world that is already there, with no AI, and lists what
 * is missing, the way the Athenaeum's World gaps does (1.66.0): an
 * organization with no leader, nobody in it, no next move or no ties; a
 * person who is only a name or is nowhere; a place nobody is at; an open
 * thread about no one; a player character nobody in the world names.
 * gaps-world.js gathers the inputs from Foundry.
 */

import { norm, names } from './world-cast.js'
import { normalizeOrg, namesOf, claims, orgKey } from './register.js'
import { normalizeThread } from './threads.js'
import { leaderOf } from './register-ai.js'

export const GAP_KINDS = [['org', 'Organizations'], ['person', 'People'], ['place', 'Places'], ['thread', 'Threads'], ['pc', 'Player characters']]
const THIN = 40

/**
 * Every gap: [{ key, kind, id, subject, what, fix }], and how settled the world is: { gaps, count, settled, total }.
 * `orgs`: records with `people` [{ id, name, rank }]. `people`: [{ id, name, pc, story (plain text), place, groups }].
 * `places`: [{ id, name }] (location lore). `threads`: thread records. `texts`: other text that can name a PC (boons, recaps).
 */
export function worldGaps ({ orgs = [], people = [], places = [], threads = [], texts = [], dismissed = [] } = {}) {
  const out = []
  const add = g => { if (!dismissed.includes(g.key)) out.push(g) }
  const O = orgs.map(o => ({ ...normalizeOrg(o), people: o.people ?? [] }))
  const npcs = people.filter(p => !p.pc)
  const pcs = people.filter(p => p.pc)
  const T = threads.map(normalizeThread)

  for (const o of O) {
    const k = `org:${o.id || orgKey(o.name)}`
    const g = (what, fix, sub) => { add({ key: `${k}:${sub}`, kind: 'org', id: o.id, subject: o.name, what, fix }) }
    if (!o.people.length) g('Nobody is written in.', 'member', 'people')
    else if (!leaderOf(o.people)) g('No one leads it (no rank says leader, head, boss, Prince, Baron…).', 'member', 'leader')
    if (!o.wants && !o.kindLine) g('Its dossier is empty: nothing on what they are or want.', 'fleshout', 'blank')
    if (!o.clock.label) g('No next move: nothing is coming from them.', 'fleshout', 'move')
    if (O.length > 1 && !o.ties.length && !O.some(x => x.ties.some(t => claims(o, t.name)))) g('Tied to no other organization.', 'fleshout', 'ties')
  }

  for (const p of npcs) {
    const k = `person:${p.id}`
    if (String(p.story ?? '').trim().length < THIN) { add({ key: `${k}:thin`, kind: 'person', id: p.id, subject: p.name, what: 'Only a name: almost nothing on their sheet.', fix: 'profile' }) }
    const inOrg = O.some(o => o.people.some(m => m.id === p.id))
    if (!p.place && !(p.groups ?? []).length && !inOrg) { add({ key: `${k}:where`, kind: 'person', id: p.id, subject: p.name, what: 'Nowhere: no place, coterie or organization.', fix: 'open' }) }
  }

  for (const pl of places) {
    const here = people.some(p => p.place && (orgKey(p.place) === orgKey(pl.name) || names(p.place, pl.name))) || O.some(o => o.places.some(x => orgKey(x) === orgKey(pl.name)))
    if (!here) { add({ key: `place:${pl.id}:empty`, kind: 'place', id: pl.id, subject: pl.name, what: 'Nobody is there: no person or organization is placed in it.', fix: 'open' }) }
  }

  const known = [...people.map(p => p.name), ...O.flatMap(namesOf)]
  T.forEach((t, i) => {
    if (t.status !== 'open') return
    const about = t.ties.some(x => known.some(n => norm(n) === norm(x) || names(x, n) || names(n, x))) || known.some(n => n.length > 3 && names(`${t.title} ${t.detail}`, n))
    if (!about) { add({ key: `thread:${t.id || t.title}:about`, kind: 'thread', id: t.id || String(i), subject: t.title, what: 'About no one: it names no person or organization the world keeps.', fix: 'threads' }) }
  })

  const corpus = [...npcs.map(p => p.story ?? ''), ...T.map(t => `${t.title} ${t.detail} ${t.ties.join(' ')}`), ...O.map(o => `${o.wants} ${o.face} ${o.notes} ${o.ties.map(t => t.note).join(' ')}`), ...texts].join('\n')
  for (const p of pcs) {
    const inOrg = O.some(o => o.people.some(m => m.id === p.id))
    const first = String(p.name).split(/\s+/)[0]
    const named = names(corpus, p.name) || (first.length > 3 && names(corpus, first))
    if (!inOrg && !named) { add({ key: `pc:${p.id}:unnamed`, kind: 'pc', id: p.id, subject: p.name, what: 'Nobody in the world names them: no NPC, organization, thread or boon ties to them.', fix: 'open' }) }
  }

  const total = O.length + npcs.length + places.length + T.filter(t => t.status === 'open').length + pcs.length
  return { gaps: out, count: out.length, total, settled: total ? Math.round(100 * (total - new Set(out.map(g => g.key.split(':').slice(0, 2).join(':'))).size) / total) : 100 }
}
