/**
 * VtM Chronicle Suite — Forge: the pipeline
 *
 * raw AI JSON -> repaired spec -> (existing entries looked up) -> real
 * documents. Shared by the window and by the public console API, so a
 * hand-written spec can be built without spending an AI request.
 */

import { normalizeSpc } from './spec-spc.js'
import { normalizeItemResponse } from './spec-item.js'
import { resolveSpcItems, createSpc, makeCopies } from './build-spc.js'
import { createItems, giveToActor } from './build-item.js'
import { findItem } from './packs.js'

/** The generators offered, and which item kinds each may produce. */
export const MODES = {
  spc: { label: 'SPC', icon: 'fa-user-secret', kinds: [] },
  power: { label: 'Power', icon: 'fa-bolt', kinds: ['power'], fallback: 'power' },
  uniquePower: { label: 'Unique Power', icon: 'fa-star', kinds: ['uniquePower'], fallback: 'uniquePower' },
  feature: { label: 'Merit / Flaw', icon: 'fa-scale-balanced', kinds: ['merit', 'flaw', 'background', 'boon'], fallback: 'merit' },
  gear: { label: 'Gear', icon: 'fa-toolbox', kinds: ['weapon', 'armor', 'gear'], fallback: 'gear' }
}

export async function prepareSpc (raw, vocab, { spcType } = {}) {
  const spec = normalizeSpc(raw, vocab, { spcType })
  const resolved = await resolveSpcItems(spec)
  return { spec, resolved }
}

/** `kind` (optional) fixes what is built; otherwise the AI may choose among the mode's kinds. */
export async function prepareItems (raw, vocab, { mode, kind } = {}) {
  const m = MODES[mode]
  const items = normalizeItemResponse(raw, vocab, kind ? { forceKind: kind } : { allowed: m?.kinds ?? [], fallback: m?.fallback })
  const hits = []
  for (const i of items) hits.push(await findItem(i.name, i.kind, { discipline: i.discipline }))
  return { items, hits }
}

export async function commitSpc ({ spec, resolved }, { vocab, prompt, model, place, img, qty = 1, flags = null }) {
  const actor = await createSpc(spec, { vocab, resolved, prompt, model, place, img, flags })
  const group = qty > 1 ? await makeCopies(actor, qty - 1, { numberFirst: true }) : []
  return { actor, group }
}

/** Create the items; optionally also copy each onto an actor's sheet. */
export async function commitItems (items, { vocab, prompt, model, place }, actorId = '') {
  const unresolved = items.find(i => i.kind === 'power' && !i.discipline)
  if (unresolved) throw new Error(`Choose a Discipline for "${unresolved.name}" first.`)
  const docs = await createItems(items, { vocab, prompt, model, place })
  const actor = actorId ? game.actors.get(actorId) : null
  if (actor) for (const d of docs) await giveToActor(d, actor)
  return { docs, actor }
}
