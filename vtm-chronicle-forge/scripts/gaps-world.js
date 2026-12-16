/**
 * VtM Chronicle Suite — Forge: World gaps in Foundry
 *
 * 0.40.0. Gathers what gaps.js reads: the Register's organizations and their
 * people, every actor (the players' characters marked), the Forge's location
 * lore journals, the threads and the boons. Reads only; dismissing a gap is
 * kept on the Register journal (register-world.js).
 */

import { MODULE_ID } from './ai.js'
import { castOfWorld } from './cast-world.js'
import { getOrgs, peopleOf, getThreads, getBoons, getDismissedGaps } from './register-world.js'
import { boonLine } from './register.js'
import { worldGaps } from './gaps.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const plain = html => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()

export function gatherGaps ({ withDismissed = false } = {}) {
  const cast = castOfWorld({ all: true })
  const byId = new Map(cast.map(e => [e.id, e]))
  const people = chronicleActors().filter(a => a.type !== 'group' && !a.getFlag(MODULE_ID, 'copyOf')).map(a => {
    const e = byId.get(a.id)
    const h = a.system?.headers ?? {}
    return {
      id: a.id, name: a.name,
      pc: a.hasPlayerOwner && a.type !== 'spc',
      story: [plain(a.system?.biography), plain(a.system?.privatenotes), plain(h.concept), plain(h.ambition)].filter(Boolean).join(' '),
      place: e?.place ?? a.getFlag(MODULE_ID, 'place') ?? '',
      groups: e?.groups ?? []
    }
  })
  const orgs = getOrgs().map(o => ({ ...o, people: peopleOf(o, cast) }))
  const places = (game.journal?.contents ?? []).filter(j => j.getFlag(MODULE_ID, 'kind') === 'lore' && j.getFlag(MODULE_ID, 'spec')?.kind === 'location').map(j => ({ id: j.id, name: j.getFlag(MODULE_ID, 'spec')?.name || j.name }))
  const texts = getBoons().map(boonLine)
  const dismissed = getDismissedGaps()
  const got = worldGaps({ orgs, people, places, threads: getThreads(), texts, dismissed: withDismissed ? [] : dismissed })
  return { ...got, dismissed }
}
