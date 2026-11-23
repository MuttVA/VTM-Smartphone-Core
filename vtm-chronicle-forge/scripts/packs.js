/**
 * VtM Chronicle Suite — Forge: finding existing entries
 *
 * When the AI names a power, merit, clan or piece of gear that already exists
 * — in this world's own items, the Vampire: the Masquerade 5e Compendium, or
 * any other pack — the real entry is copied instead of a new one being
 * invented, so rules text stays correct. Only genuinely new things are
 * generated. Ported from the DnD Bestiary's packs.js.
 */

/**
 * Normalize a name for matching. The community compendium prefixes and
 * decorates names ("•• Spare Plates (Prerequisite: Mobile)", "Flaw: (•••)
 * Bondslave"), so bullets, parentheticals and Merit:/Flaw: prefixes are dropped.
 */
export const norm = name =>
  String(name ?? '')
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/^[\s•·●○◦*\-–—]+/, '')
    .replace(/^(merit|flaw|background|boon|power)\s*:\s*/, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/**
 * A pack the Storyteller has said is their own authoritative replacement for
 * a stock one (e.g. a homebrewed "Disciplines Redux" instead of the community
 * compendium's "Disciplines"), matched by its label since a world compendium's
 * internal id can't be predicted. Ranked with the world's own items.
 */
const PREFERRED_LABELS = ['disciplines redux']

/** Compendium module ids whose packs are treated as the preferred, canonical source for their splat — ranked with the VtM compendium, same tier, below the world's own items. */
const PREFERRED_COMPENDIUMS = ['vampire-the-masquerade-5e-compendium', 'hunter-the-reckoning-5e-compendium', 'werewolf-the-apocalypse-5e-compendium']

/** Lower is better: the world's own items, the Chronicle Library and preferred packs, then the splat compendiums, then other packs, then the wod5e system's. */
export const rank = (collection, label = '') => {
  if (collection === 'world') return 0
  // The Storyteller's own Chronicle Library comes first, ahead of the stock compendiums: its
  // Remastered Disciplines share names with official powers, and those versions are the ones used.
  if (collection.startsWith('vtm-chronicle-library.')) return 0
  if (PREFERRED_LABELS.includes(String(label).trim().toLowerCase())) return 0
  if (PREFERRED_COMPENDIUMS.some(id => collection.startsWith(`${id}.`))) return 1
  if (collection.startsWith('wod5e.')) return 3
  return 2
}

const TYPES = {
  power: ['power'],
  merit: ['feature'],
  flaw: ['feature'],
  background: ['feature'],
  boon: ['boon', 'feature'],
  weapon: ['weapon'],
  armor: ['armor'],
  gear: ['gear', 'weapon', 'armor'],
  clan: ['clan'],
  predatorType: ['predatorType'],
  // Hunter: an SPC can only ever hold `perk` (Creed/Drive are excluded from the spc actor type by
  // wod5e itself), but a full Profile actor (real `hunter` document type) can hold all four.
  perk: ['perk'],
  creed: ['creed'],
  drive: ['drive'],
  // Werewolf: same split — an SPC can only hold `gift`; a full Profile actor (real `werewolf`
  // document type) can also hold Tribe/Auspice.
  gift: ['gift'],
  tribe: ['tribe'],
  auspice: ['auspice']
}

let indexPromise = null

async function buildIndex () {
  const map = new Map()
  const add = entry => {
    const key = norm(entry.name)
    if (!key) return
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(entry)
  }
  for (const item of game.items) {
    add({ source: 'world', uuid: item.uuid, type: item.type, name: item.name, discipline: item.system?.discipline ?? '', rank: rank('world') })
  }
  for (const pack of game.packs) {
    if (pack.documentName !== 'Item') continue
    let index
    try {
      index = await pack.getIndex({ fields: ['type', 'system.discipline'] })
    } catch (err) {
      continue
    }
    for (const e of index) {
      add({ source: pack.collection, uuid: e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`, type: e.type, name: e.name, discipline: e.system?.discipline ?? '', rank: rank(pack.collection, pack.metadata?.label) })
    }
  }
  return map
}

export const packIndex = () => (indexPromise ??= buildIndex())

/** Forget the index (e.g. after a pack was added or the GM asks for a rescan). */
export function resetIndex () {
  indexPromise = null
}

/**
 * The best existing match for a name, or null. `kind` limits it to the item
 * types that kind uses; for powers, `discipline` prefers the same Discipline.
 */
export async function findItem (name, kind, { discipline } = {}) {
  const index = await packIndex()
  const types = TYPES[kind]
  let hits = (index.get(norm(name)) ?? []).filter(h => !types || types.includes(h.type))
  if (kind === 'power' && discipline) {
    const same = hits.filter(h => !h.discipline || h.discipline === discipline)
    if (same.length) hits = same
  }
  if (!hits.length) return null
  return hits.sort((a, b) => a.rank - b.rank)[0]
}

/** A fresh copy of an existing item's data, ready to create or embed. */
export async function itemData (hit) {
  const doc = await fromUuid(hit.uuid)
  if (!doc) return null
  const data = doc.toObject()
  for (const key of ['_id', 'folder', 'sort', 'ownership', '_stats']) delete data[key]
  return data
}

/** The Storyteller's own preferred Item pack for Discipline powers (e.g. "Disciplines Redux"), or null if none is installed. */
export function findPreferredPowerPack () {
  for (const label of PREFERRED_LABELS) {
    const pack = game.packs.find(p => p.documentName === 'Item' && p.metadata?.label?.trim().toLowerCase() === label)
    if (pack) return pack
  }
  return null
}

/** Where a hit came from, in words the GM recognises. */
export function sourceLabel (hit) {
  if (hit.source === 'world') return 'your world'
  return game.packs.get(hit.source)?.metadata?.label ?? hit.source
}
