/**
 * VtM Chronicle Suite — Forge: the world a request is written in
 *
 * One place every tab gets its context from: the Chronicle Memory (lean or
 * full, see the Memory tab), the Lore library's and Rules library's passages
 * that bear on the request, the Connection tab's notes and the chosen
 * coterie. A revision reuses the first draft's conversation, so it is written
 * against exactly the same world.
 */

import { getConnection } from './ai.js'
import { gatherContext } from './memory.js'
import { worldContext } from './prompts.js'

/** The last request's context figures, for the Memory tab's "last request" line. */
export let lastContext = null

/**
 * The context text for a request. `about` is what the request is about: the GM's own words plus
 * anything that names the subject (the type, the Discipline, the chosen place's text).
 * Returns { text, keys, stats }; `keys` are the library passages sent (see gatherContext's skip).
 */
export async function requestContext ({ about = '', place = '', previousSession = '', skip, notes, present = [], pressures = false } = {}) {
  const query = [about, place].filter(Boolean).join('\n')
  const got = await gatherContext({ request: query, skip, present, pressures })
  const text = worldContext({ memory: got.memory, story: got.story, past: got.past, cast: got.cast, register: got.register, threads: got.threads, pressures: got.pressures, lore: got.lore, rules: got.rules, notes: notes ?? getConnection().notes, place, previousSession })
  lastContext = got.stats ? { ...got.stats, chars: text.length, at: Date.now() } : null
  return { text, keys: got.keys, stats: got.stats }
}

/**
 * For a later message in a conversation (the Co-GM): only the passages that bear on this message
 * and were not sent before (the Always sections, notes and place went with the first message).
 * Returns { text, keys }; text is '' when nothing new bears on it.
 */
export async function followUpContext ({ about = '', skip, present = [], pressures = false } = {}) {
  const got = await gatherContext({ request: about, skip, followUp: true, present, pressures })
  const parts = []
  if (got.memory) parts.push(`FROM THE CHRONICLE MEMORY\n${got.memory}`)
  if (got.past) parts.push(`FROM PAST SESSIONS\n${got.past}`)
  if (got.cast) parts.push(got.cast)
  if (got.register) parts.push(got.register)
  if (got.threads) parts.push(got.threads)
  if (got.pressures) parts.push(got.pressures)
  if (got.lore) parts.push(`FROM THE STORYTELLER'S JOURNALS\n${got.lore}`)
  if (got.rules) parts.push(`RULES REFERENCE (real entries; use them for the mechanics, never copy their wording)\n${got.rules}`)
  lastContext = got.stats ? { ...got.stats, chars: parts.join('\n\n').length, at: Date.now() } : null
  return { text: parts.join('\n\n'), keys: got.keys }
}
