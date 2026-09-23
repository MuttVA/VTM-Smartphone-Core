/**
 * VtM Chronicle Suite — Forge: character summaries (Summarize tab)
 *
 * Pure logic, no Foundry calls. Unlike every other generator here, this one
 * does not invent anything: it takes reference material the Storyteller
 * already has for a character who ALREADY EXISTS in the chronicle (a PC, an
 * established SPC) — a pasted backstory, an exported character sheet, notes,
 * some mix — and compresses it into a short, faithful Chronicle Memory card.
 */

import { clip } from './vocab.js'

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max))

/** Clean up whatever the AI returned for a character summary. */
export function normalizeCharSummary (raw) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return a character summary.")
  const name = str(raw.name, 100)
  if (!name) throw new Error("The AI's summary had no character name.")
  // Free-running prose is clipped on a word boundary (never a raw slice) — see spec-profile.js's
  // `prose` for why: a hard cut can land mid-word/mid-sentence with no sign it happened.
  return { name, summary: clip(str(raw.summary ?? raw.markdown ?? raw.text, 6000), 2500) }
}
