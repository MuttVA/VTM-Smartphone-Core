/**
 * VtM Chronicle Suite — Forge: saving a hook/encounter to the Chronicle Memory
 *
 * No Foundry document is created for these — they're meant to be read and run,
 * not filed. The only persistence is an opt-in save into Memory, so a hook the
 * Storyteller actually wants to keep seeds every later generation.
 */

import { addSection, updateSection } from './memory.js'
import { ENCOUNTER_KINDS, summarizeEncounterItem } from './spec-encounter.js'

export async function saveEncounterItemToMemory (item) {
  const page = await addSection(`${ENCOUNTER_KINDS[item.kind]}: ${item.title}`)
  await updateSection(page.id, { text: summarizeEncounterItem(item) })
  return page
}
