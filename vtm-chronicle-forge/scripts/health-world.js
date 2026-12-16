/**
 * VtM Chronicle Suite — Forge: the health check, read from the world
 *
 * Gathers the facts health.js turns into findings. Every part is read on its
 * own, so one that fails is left out instead of stopping the check. Nothing
 * is written. GM's client only.
 */

import { MODULE_ID, isConfigured, getConnection } from './ai.js'
import { getSections, getSettings } from './memory.js'
import { loreJournals, rulesAvailable } from './libraries.js'
import { castOfWorld } from './cast-world.js'
import { getOrgs, getBoons, getThreads, adoptable, peopleOf } from './register-world.js'
import { clockDue, namesOf, liveBoon } from './register.js'
import { recapProposals } from './threads.js'
import { getRecaps, getDigest, historySettings } from './history.js'
import { peopleQueue } from './polish-world.js'
import { healthReport } from './health.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const safe = (fn, fallback) => { try { return fn() } catch (err) { console.warn(`${MODULE_ID} | health check`, err); return fallback } }
const isSession = j => j.getFlag(MODULE_ID, 'generated') && j.getFlag(MODULE_ID, 'kind') === 'session'

/** The facts for healthReport. */
export function healthFacts () {
  const settings = safe(() => getSettings(), null)
  const cast = safe(() => castOfWorld({ all: true }), [])
  const orgs = safe(() => getOrgs(), [])
  const f = {
    connection: safe(() => ({ configured: isConfigured(), model: getConnection().model }), undefined),
    rules: settings ? { installed: safe(() => rulesAvailable(), false), enabled: settings.rules?.enabled !== false } : undefined,
    memory: safe(() => ({ sections: getSections().length, filled: getSections().filter(s => s.enabled && String(s.text ?? '').trim()).length }), undefined),
    lore: settings ? safe(() => ({ on: loreJournals(settings.lore).filter(j => j.on).length }), undefined) : undefined,
    cast: cast.filter(c => !c.pc && !game.actors.get(c.id)?.getFlag(MODULE_ID, 'castHidden')).map(c => ({ name: c.name, place: c.place })),
    orgs: orgs.map(o => ({ name: o.name, people: safe(() => peopleOf(o, cast).length, 0) + o.listed.length, clock: o.clock.label, due: clockDue(o) })),
    missingMembers: orgs.map(o => ({ org: o.name, count: o.members.filter(id => !game.actors.get(id)).length })).filter(m => m.count),
    adoptable: safe(() => adoptable().length, 0),
    boons: safe(() => getBoons().map(b => ({ debtor: b.debtor, creditor: b.creditor, live: liveBoon(b) })), []),
    known: [...safe(() => chronicleActors().map(a => a.name), []), ...orgs.flatMap(namesOf)],
    history: safe(() => {
      const hs = historySettings()
      const live = getRecaps().filter(r => r.enabled && r.text.trim())
      return { recaps: live.length, stale: live.filter(r => !r.notesFresh || r.at > hs.digestAt).length, digest: !!getDigest().trim() }
    }, undefined),
    sessions: safe(() => game.journal.contents.filter(isSession).map(j => {
      const recap = j.getFlag(MODULE_ID, 'recap')
      const applied = new Set(j.getFlag(MODULE_ID, 'proposalsApplied') ?? [])
      const pending = recap?.proposed ? safe(() => recapProposals(recap.proposed, { threads: getThreads(), orgs, boons: getBoons(), castNames: cast.map(c => c.name) }).filter(r => !applied.has(r.key)).length, 0) : 0
      return { name: j.name, log: (j.getFlag(MODULE_ID, 'liveLog') ?? []).length > 0, recap: !!recap, saved: !!j.getFlag(MODULE_ID, 'recapSavedToMemory'), pending }
    }), []),
    toCreate: safe(() => peopleQueue().length, 0),
    threads: safe(() => getThreads(), [])
  }
  return f
}

/** The findings for the Memory tab's health check. */
export const healthCheck = () => healthReport(healthFacts())
