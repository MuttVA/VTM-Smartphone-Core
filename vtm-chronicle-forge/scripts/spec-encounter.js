/**
 * VtM Chronicle Suite — Forge: hook/encounter specs
 *
 * Pure logic, no Foundry calls. A quick batch of Storyteller inspiration —
 * hooks (forward-looking threads), encounters (something with teeth to run
 * right now) and scenes (a vivid moment, conflict optional) — normalized into
 * one small, uniform shape. Deliberately NOT the Session Outline's depth: no
 * branches, no sub-schemas, nothing nested. The whole point is something a
 * Storyteller reads once and can run cold in under two minutes.
 */

const str = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : v == null ? '' : String(v).slice(0, max))
const list = v => (Array.isArray(v) ? v : v ? [v] : [])

export const ENCOUNTER_KINDS = { hook: 'Hook', encounter: 'Encounter', scene: 'Scene' }

const pickKind = v => (Object.keys(ENCOUNTER_KINDS).includes(str(v, 20).toLowerCase()) ? str(v, 20).toLowerCase() : 'hook')

function normalizeEncounterItem (raw) {
  if (!raw || typeof raw !== 'object') return null
  const title = str(raw.title ?? raw.name, 160)
  if (!title) return null
  return {
    kind: pickKind(raw.kind ?? raw.type),
    title,
    pitch: str(raw.pitch ?? raw.summary, 300),
    location: str(raw.location, 150),
    setup: str(raw.setup ?? raw.description, 800),
    complication: str(raw.complication ?? raw.twist, 500),
    tieIn: str(raw.tieIn ?? raw.connection, 300)
  }
}

/** Clean up whatever the AI returned for a batch of quick hooks/encounters/scenes. */
export function normalizeEncounterBatch (raw) {
  if (!raw || typeof raw !== 'object') throw new Error("The AI didn't return any hooks or encounters.")
  const items = list(raw.items).slice(0, 6).map(normalizeEncounterItem).filter(Boolean)
  if (!items.length) {
    // tolerate a reply shaped like a single item, not {items:[...]}
    const single = normalizeEncounterItem(raw)
    if (single) items.push(single)
  }
  return { items }
}

/** A compact line for the Chronicle Memory — enough for a later generation to know this exists, not the full pitch. */
export function summarizeEncounterItem (item) {
  const body = [item.pitch, item.setup, item.complication && `Complication: ${item.complication}`].filter(Boolean).join(' ')
  return [`${ENCOUNTER_KINDS[item.kind]}: ${item.title}`, item.location && `(${item.location})`, body, item.tieIn && `Ties to: ${item.tieIn}.`].filter(Boolean).join(' ')
}

/**
 * Seeds a full Session Outline request from one hook/encounter/scene, for the
 * Hooks tab's "Expand into full outline" handoff. What this item already
 * decided (location, setup, complication, tie-in) is stated as fixed, so the
 * outline builds a full session around it rather than inventing a different
 * premise that happens to share a title.
 */
export function encounterRequestText (item) {
  const facts = [
    item.location && `Location: ${item.location}`,
    item.setup,
    item.complication && `Complication: ${item.complication}`,
    item.tieIn && `Ties to: ${item.tieIn}`
  ].filter(Boolean)
  return [
    `Build a full session around this ${item.kind}: "${item.title}".${item.pitch ? ` ${item.pitch}` : ''}`,
    facts.length ? `What's already decided is fixed — build the outline around it, not a different premise:\n- ${facts.join('\n- ')}` : ''
  ].filter(Boolean).join('\n')
}
