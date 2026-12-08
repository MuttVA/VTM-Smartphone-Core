/**
 * VtM Chronicle Suite — Coteries: the coterie's Haven, kept in Holdings.
 *
 * When the phone's Holdings app (vtm-chronicle-phone-holdings 0.2.2+) is on and the coterie holds a
 * place someone lives in, that place IS the coterie's Haven: its description and its merits and
 * flaws are read from Holdings and written back there, so the Coteries window and the phone show the
 * same haven. Without Holdings (or without a haven there) the Haven section works as before, on the
 * coterie's own flags.
 */

const HOLDINGS_ID = 'vtm-chronicle-phone-holdings'

function api () {
  const m = game.modules.get(HOLDINGS_ID)
  return m?.active && typeof m.api?.havenFor === 'function' ? m.api : null
}

/** The coterie's haven in Holdings, or null. */
export function linkedHaven (coterieId) {
  try { return api()?.havenFor(coterieId) ?? null } catch { return null }
}

/** What the Haven section shows about the place itself. */
export function havenCard (prop) {
  const sleepers = (prop.sleepers ?? []).map(id => game.actors.get(id)?.name).filter(Boolean)
  const dots = Math.max(0, (prop.haven ?? 0) - (prop.damaged ? 1 : 0))
  return {
    id: prop.id,
    name: prop.name,
    img: prop.img || '',
    area: prop.area || prop.city || '',
    dots: dots ? '●'.repeat(dots) : '',
    damaged: !!prop.damaged,
    sleepers: sleepers.join(', ')
  }
}

/** Holdings' traits in the shape the Coteries templates use. */
export function traitsOf (prop) {
  return (prop.traits ?? []).map(t => ({ id: t.id, type: t.kind, name: t.name, dots: t.dots, description: t.note }))
}

const toHoldings = (t) => ({ id: t.id, kind: t.type === 'flaw' ? 'flaw' : 'merit', name: t.name, dots: t.dots, note: t.description ?? '' })

/** The acting character for a player (Holdings checks they may manage the place). */
const myActorId = () => game.user.character?.id ?? null

async function save (prop, patch) {
  const res = await api()?.setHaven?.(prop.id, patch, myActorId())
  if (res && res.status !== 'ok') ui.notifications?.warn(res.status === 'offline' ? 'The Storyteller needs to be online to change the haven.' : 'The haven could not be changed.')
  return res
}

export const setDescription = (prop, text) => save(prop, { havenText: String(text ?? '') })
export const addTrait = (prop, t) => save(prop, { traits: [...(prop.traits ?? []), toHoldings(t)] })
export const removeTrait = (prop, id) => save(prop, { traits: (prop.traits ?? []).filter(t => t.id !== id) })

/**
 * The first time a coterie's haven shows up in Holdings, what the coterie already wrote about its
 * Haven moves over (GM only, once, and only when the Holdings side is still empty).
 */
const moved = new Set()
export async function adoptOldHaven (prop, domain) {
  if (!game.user.isGM || moved.has(prop.id)) return false
  if (prop.havenText || (prop.traits ?? []).length) return false
  const traits = (domain.havenTraits ?? []).map(toHoldings)
  if (!domain.havenDescription && !traits.length) return false
  moved.add(prop.id)
  await save(prop, { havenText: domain.havenDescription ?? '', traits })
  return true
}
