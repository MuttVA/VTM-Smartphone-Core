/**
 * VtM Chronicle Suite — Forge: creation polish, read from the world
 *
 * The names the world already has (for near-duplicate warnings), the people
 * the chronicle mentions who have no actor yet, and real powers of the same
 * Discipline and level from the Chronicle Library. GM's client only.
 */

import { MODULE_ID } from './ai.js'
import { coteriesList } from './memory.js'
import { loadRules, rulesAvailable } from './libraries.js'
import { findRegister, ensureRegister, getOrgs } from './register-world.js'
import { calibrationPicks, calibrationBlock, loreMentions, peopleToCreate, nameKey } from './polish.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const safe = (fn, fallback) => { try { return fn() } catch (err) { console.warn(`${MODULE_ID} | polish`, err); return fallback } }
const loreJournal = j => j.getFlag(MODULE_ID, 'generated') && j.getFlag(MODULE_ID, 'kind') === 'lore'
const sessionJournal = j => j.getFlag(MODULE_ID, 'generated') && j.getFlag(MODULE_ID, 'kind') === 'session'

/** Every name the world has: [{ name, kind, id }]. */
export function nameRegistry () {
  return [
    ...safe(() => chronicleActors().filter(a => a.type !== 'group').map(a => ({ name: a.name, kind: 'actor', id: a.id })), []),
    ...safe(() => getOrgs().flatMap(o => [o.name, ...(o.aliases ?? [])].filter(Boolean).map(n => ({ name: n, kind: 'organization', id: o.id }))), []),
    ...safe(() => game.journal.contents.filter(loreJournal).map(j => ({ name: j.name, kind: 'lore', id: j.id })), []),
    ...safe(() => coteriesList().map(c => ({ name: c.name, kind: 'coterie', id: c.id })), [])
  ]
}

/** Everyone the chronicle mentions: in Forge lore, session prep and recap proposals. */
export function peopleMentions () {
  const out = []
  for (const j of game.journal.contents) {
    if (loreJournal(j)) out.push(...safe(() => loreMentions(j.getFlag(MODULE_ID, 'spec'), j.name), []))
    else if (sessionJournal(j)) {
      for (const n of safe(() => j.getFlag(MODULE_ID, 'session')?.npcNotes ?? [], [])) out.push({ name: n.name, role: n.role, note: [n.want && `Wants: ${n.want}`, n.portrayal].filter(Boolean).join('. '), from: j.name })
      for (const p of safe(() => j.getFlag(MODULE_ID, 'recap')?.proposed?.people ?? [], [])) out.push({ name: p.name, role: '', note: p.note ?? '', from: `${j.name} (recap)` })
    }
  }
  return out
}

export const getDismissedPeople = () => findRegister()?.getFlag(MODULE_ID, 'dismissedPeople') ?? []

/** Set someone aside (or bring them back with `undo`). */
export async function dismissPerson (name, { undo = false } = {}) {
  const j = await ensureRegister()
  const key = nameKey(name)
  const now = new Set(j.getFlag(MODULE_ID, 'dismissedPeople') ?? [])
  if (undo) now.delete(key)
  else now.add(key)
  await j.setFlag(MODULE_ID, 'dismissedPeople', [...now])
}

/** The people to create, for the Register's To create view. */
export function peopleQueue () {
  return peopleToCreate(peopleMentions(), { have: nameRegistry().map(r => r.name), dismissed: getDismissedPeople() })
}

/** Real powers of the same Discipline and level, as a prompt block ('' without the Chronicle Library). */
export async function calibrationContext ({ discipline, level, skip } = {}) {
  if (!discipline || !level || !rulesAvailable()) return { text: '', picks: [] }
  try {
    const picks = calibrationPicks(await loadRules(), { discipline, level, skip })
    return { text: calibrationBlock(picks, { discipline, level }), picks }
  } catch (err) {
    console.warn(`${MODULE_ID} | calibration`, err)
    return { text: '', picks: [] }
  }
}

/** Bring back everyone set aside. */
export async function restorePeople () {
  const j = findRegister()
  if (j) await j.setFlag(MODULE_ID, 'dismissedPeople', [])
}
