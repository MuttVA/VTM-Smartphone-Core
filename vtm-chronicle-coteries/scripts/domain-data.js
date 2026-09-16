/**
 * VtM Chronicle Suite — Coteries: Domain & Politics
 *
 * All GM-authored, coterie-level narrative/tracking data — not derived
 * from any Actor's mechanical fields, so it lives entirely as flags on
 * the coterie Actor itself (same document, no second store). Stored as
 * one object under a single flag key rather than many small flags, and
 * always read-modify-written as a whole, since it contains arrays
 * (Haven traits, Threats, Resources) that Foundry's dotted-path flag
 * updates can't cleanly target by index.
 *
 * Visibility split (see the Known-view template): everything here is
 * GM/Member-visible. A Known-tier viewer (not a member) only ever sees
 * `sect`, `territoryName`, and `knownRumors` — pulled separately in
 * coterie-app.js — never the Haven, Heat, Threats, or Resources detail.
 */

const MODULE_ID = 'vtm-chronicle-coteries'
const FLAG_KEY = 'domain'

function emptyDomain () {
  return {
    sect: '',
    territoryName: '',
    territoryDescription: '',
    rack: '',
    havenDescription: '',
    havenTraits: [],
    heat: 0,
    heatNotes: '',
    threats: [],
    resources: [],
    knownRumors: ''
  }
}

export function getDomain (coterie) {
  return foundry.utils.mergeObject(emptyDomain(), coterie.getFlag(MODULE_ID, FLAG_KEY) ?? {}, { inplace: false })
}

export async function updateDomain (coterieId, partial) {
  const coterie = game.actors.get(coterieId)
  if (!coterie) return
  const current = getDomain(coterie)
  await coterie.setFlag(MODULE_ID, FLAG_KEY, { ...current, ...partial })
}

export async function setHeat (coterieId, delta) {
  const coterie = game.actors.get(coterieId)
  if (!coterie) return
  const current = getDomain(coterie)
  const heat = Math.max(0, (current.heat ?? 0) + delta)
  await coterie.setFlag(MODULE_ID, FLAG_KEY, { ...current, heat })
}

async function addListEntry (coterieId, listKey, entry) {
  const coterie = game.actors.get(coterieId)
  if (!coterie) return
  const current = getDomain(coterie)
  const list = [...(current[listKey] ?? []), { id: foundry.utils.randomID(), ...entry }]
  await coterie.setFlag(MODULE_ID, FLAG_KEY, { ...current, [listKey]: list })
}

async function removeListEntry (coterieId, listKey, entryId) {
  const coterie = game.actors.get(coterieId)
  if (!coterie) return
  const current = getDomain(coterie)
  const list = (current[listKey] ?? []).filter(e => e.id !== entryId)
  await coterie.setFlag(MODULE_ID, FLAG_KEY, { ...current, [listKey]: list })
}

export const addHavenTrait = (coterieId, entry) => addListEntry(coterieId, 'havenTraits', entry)
export const removeHavenTrait = (coterieId, entryId) => removeListEntry(coterieId, 'havenTraits', entryId)

export const addThreat = (coterieId, entry) => addListEntry(coterieId, 'threats', entry)
export const removeThreat = (coterieId, entryId) => removeListEntry(coterieId, 'threats', entryId)

export const addResource = (coterieId, entry) => addListEntry(coterieId, 'resources', entry)
export const removeResource = (coterieId, entryId) => removeListEntry(coterieId, 'resources', entryId)
