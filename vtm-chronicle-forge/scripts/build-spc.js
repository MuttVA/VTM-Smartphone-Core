/**
 * VtM Chronicle Suite — Forge: building SPCs
 *
 * Builds a WoD5e `spc` actor from a validated spec: standard and exceptional
 * dice pools, Disciplines and their powers, merits/flaws, traits, gear, and
 * biography — with the real compendium/world entries reused wherever the AI
 * named something that already exists. Ported from the DnD Bestiary's build.js.
 *
 * Facts this relies on (read from the installed wod5e system):
 *  - An SPC's Disciplines section only shows when `settings.enableDisciplines`
 *    is true, and a Discipline row only shows when its `visible` is true.
 *  - Clan is not a field: it is an embedded `clan` Item.
 *  - Generation lives in `headers.generation`; SPC tokens are unlinked.
 */

import { MODULE_ID } from './ai.js'
import { findItem, itemData } from './packs.js'
import { buildItemData, ensureFolder, fitHitToSpec, zeroDropped } from './build-item.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')
const section = (label, text) => (text ? `<h3>${label}</h3>${paragraphs(text)}` : '')
const line = (label, value) => (value ? `<p><strong>${label}:</strong> ${esc(value)}</p>` : '')

/**
 * Hunter Perks and Werewolf Gifts, for a NEWLY INVENTED one (a real compendium match is copied
 * wholesale instead — see `embed` in buildActorData — so these only need to look reasonable on
 * their own, not match any particular convention). Icons reuse the same generic item-default icon
 * build-item.js falls back to elsewhere in this module; wod5e ships no Edge/Gift-specific ones.
 */
export const perkItemData = (perk, edgeId) => ({
  name: perk.name,
  type: 'perk',
  img: 'systems/wod5e/assets/icons/items/item-default.svg',
  system: { edge: edgeId, description: paragraphs(perk.description), bonuses: [] }
})

export const giftItemData = (power, giftId) => ({
  name: power.name,
  type: 'gift',
  img: 'systems/wod5e/assets/icons/items/item-default.svg',
  system: {
    giftType: giftId,
    level: power.level,
    cost: power.cost,
    willpowercost: power.willpowerCost,
    renown: power.renown,
    description: [paragraphs(power.description), line('Cost', `${power.cost} Rage${power.willpowerCost ? ` + ${power.willpowerCost} Willpower` : ''}`), line('Renown', power.renown[0].toUpperCase() + power.renown.slice(1))].join(''),
    bonuses: []
  }
})

/**
 * Look up what the spec names in the world/compendiums. Returns the same
 * structure with a `hit` (or null) beside each name, for the preview's ticks
 * and for the builder to copy from.
 */
export async function resolveSpcItems (spec) {
  const powers = []
  for (const d of spec.disciplines) {
    for (const power of d.powers) powers.push({ spec: power, discipline: d.discipline, hit: await findItem(power.name, 'power', { discipline: d.discipline }) })
  }
  const perks = []
  for (const e of spec.edges) {
    for (const perk of e.perks) perks.push({ spec: perk, edge: e.edge, hit: await findItem(perk.name, 'perk') })
  }
  const gifts = []
  for (const g of spec.gifts) {
    for (const power of g.powers) gifts.push({ spec: power, gift: g.gift, hit: await findItem(power.name, 'gift') })
  }
  const features = []
  for (const f of spec.features) features.push({ spec: f, hit: await findItem(f.name, f.kind) })
  const gear = []
  for (const g of spec.gear) gear.push({ spec: g, hit: await findItem(g.name, g.kind) })
  const clan = spec.vampire?.clan ? { name: spec.vampire.clan, hit: await findItem(spec.vampire.clan, 'clan') } : null
  const predator = spec.vampire?.predatorType ? { name: spec.vampire.predatorType, hit: await findItem(spec.vampire.predatorType, 'predatorType') } : null
  return { powers, perks, gifts, features, gear, clan, predator }
}

/** The biography as the actor's public bio, appearance, and GM-only notes. */
export function biographyParts (spec, resolved, place) {
  const b = spec.bio
  const v = spec.vampire
  const h = spec.hunter
  const w = spec.werewolf
  const facts = []
  if (place) facts.push(`<p><strong>Found at:</strong> ${esc(place)}</p>`)
  if (v?.predatorType && !resolved?.predator?.hit) facts.push(`<p><strong>Predator type:</strong> ${esc(v.predatorType)}</p>`)
  // Creed/Drive (Hunter) and Auspice/Tribe (Werewolf) are never a mechanical Item on an SPC — wod5e
  // excludes those Item types from the `spc` actor type outright — so they're flavor facts here,
  // same treatment as a predator type with no compendium match.
  if (h?.creed) facts.push(`<p><strong>Creed:</strong> ${esc(h.creed)}</p>`)
  if (h?.drive) facts.push(`<p><strong>Drive:</strong> ${esc(h.drive)}</p>`)
  if (w?.auspice) facts.push(`<p><strong>Auspice:</strong> ${esc(w.auspice)}</p>`)
  if (w?.tribe) facts.push(`<p><strong>Tribe:</strong> ${esc(w.tribe)}</p>`)
  return {
    biography: [spec.summary ? `<p><em>${esc(spec.summary)}</em></p>` : '', ...facts, section('Personality', b.personality), section('History', b.history)].join(''),
    appearance: paragraphs(b.appearance),
    privatenotes: [section('Secrets (GM only)', b.secrets), b.hooks.length ? `<h3>Hooks</h3><ul>${b.hooks.map(h => `<li>${esc(h)}</li>`).join('')}</ul>` : ''].join('')
  }
}

/** The complete actor data, with items embedded. */
export async function buildActorData (spec, { vocab, resolved, folder, place, prompt, model, img, flags = null } = {}) {
  const isVampire = spec.spcType === 'vampire'
  const isVampireType = isVampire || spec.spcType === 'ghoul'
  const isHunter = spec.spcType === 'hunter'
  const isWerewolf = spec.spcType === 'werewolf'
  const items = []
  const meta = { vocab, prompt, model, place }

  // An existing entry is copied as it is; only new things are generated
  const embed = async (hit, generate, spec = null, opts = {}) => {
    const copied = hit ? await itemData(hit) : null
    const data = copied ? fitHitToSpec(copied, spec, opts) : generate()
    if (data) items.push(data)
  }

  for (const p of resolved?.powers ?? []) await embed(p.hit, () => buildItemData(p.spec, meta), p.spec, { discipline: p.discipline })
  for (const p of resolved?.perks ?? []) await embed(p.hit, () => perkItemData(p.spec, p.edge))
  for (const g of resolved?.gifts ?? []) await embed(g.hit, () => giftItemData(g.spec, g.gift))
  for (const f of resolved?.features ?? []) await embed(f.hit, () => buildItemData(f.spec, meta), f.spec)
  for (const g of resolved?.gear ?? []) await embed(g.hit, () => buildItemData(g.spec, meta), g.spec)

  for (const t of spec.traits) {
    items.push({ name: t.name, type: 'trait', img: 'systems/wod5e/assets/icons/items/item-default.svg', system: { description: paragraphs(t.text), dice: t.dice } })
  }

  if (spec.vampire?.clan) {
    const hit = resolved?.clan?.hit
    await embed(hit, () => ({ name: spec.vampire.clan, type: 'clan', img: 'systems/wod5e/assets/icons/items/feature.svg', system: { description: '', bane: '' } }))
  }
  if (resolved?.predator?.hit) await embed(resolved.predator.hit, () => null)

  const bio = biographyParts(spec, resolved, place)
  const system = {
    spcType: spec.spcType,
    settings: { enableDisciplines: isVampireType, enableEdges: isHunter, enableGifts: isWerewolf, generalDifficultyEnabled: true },
    standarddicepools: Object.fromEntries(Object.entries(spec.standardPools).map(([k, value]) => [k, { value }])),
    exceptionaldicepools: Object.fromEntries(spec.exceptionalPools.map(e => [e.skill, { value: e.value, active: true }])),
    generaldifficulty: { normal: spec.generalDifficulty.normal, strongest: spec.generalDifficulty.strongest },
    health: { max: spec.health, value: spec.health, superficial: 0, aggravated: 0 },
    willpower: { max: spec.willpower, value: spec.willpower, superficial: 0, aggravated: 0 },
    headers: { concept: spec.bio.concept || spec.title, ambition: spec.bio.ambition, desire: spec.bio.desire },
    biography: bio.biography,
    appearance: bio.appearance,
    privatenotes: bio.privatenotes
  }

  if (isVampireType) {
    const v = spec.vampire
    system.headers.sire = v.sire
    if (isVampire) system.headers.generation = v.generation
    system.hunger = { value: v.hunger, max: 5 }
    system.humanity = { value: v.humanity, stains: 0 }
    if (isVampire) system.blood = { potency: v.bloodPotency }
    system.disciplines = Object.fromEntries(spec.disciplines.map(d => [d.discipline, { value: d.dots, visible: true }]))
  } else if (isHunter) {
    const h = spec.hunter
    system.despair = { value: h.despair ? 1 : 0 }
    system.desperation = { value: h.desperation }
    system.danger = { value: h.danger, max: 5 }
    system.edges = Object.fromEntries(spec.edges.map(e => [e.edge, { value: e.dots, visible: true }]))
  } else if (isWerewolf) {
    const w = spec.werewolf
    system.rage = { value: w.rage, max: 5 }
    system.renown = { glory: { value: w.renown.glory }, honor: { value: w.renown.honor }, wisdom: { value: w.renown.wisdom } }
    system.gifts = Object.fromEntries(spec.gifts.map(g => [g.gift, { value: g.dots, visible: true }]))
  }

  return {
    name: spec.name,
    type: 'spc',
    ...(img ? { img } : {}),
    ...(folder ? { folder } : {}),
    system,
    items,
    prototypeToken: { name: spec.name, actorLink: false, disposition: 0, displayName: 20, ...(img ? { texture: { src: img } } : {}) },
    // The spec itself rides along as a flag (not just its rendered stats), so Roster's "Edit" can
    // pull this actor back into the Create tab later without trying to reverse-engineer it from the sheet.
    // `flags`: other modules' flags for a new actor (0.41.0: the Nightfeed account setup)
    flags: { ...(flags ?? {}), [MODULE_ID]: { generated: true, kind: 'spc', prompt: prompt ?? '', model: model ?? '', at: Date.now(), title: spec.title, place: place ?? '', spec } }
  }
}

/** A brand-new actor always gets SOME portrait — the GM's upload if they picked one this time, otherwise Foundry's own default — since there's no prior image to preserve. */
export async function createSpc (spec, options) {
  const folder = await ensureFolder('Actor', 'Forge', '#7a5a14')
  const data = await buildActorData(spec, { ...options, folder, img: options?.img || 'icons/svg/mystery-man.svg' })
  return Actor.create(data)
}

/**
 * Rewrites an EXISTING SPC actor to match a (possibly revised) spec, in place:
 * same actor, same folder. Embedded items are replaced wholesale (deleted,
 * then recreated from the new spec) rather than reconciled item by item, so
 * this is for "the Storyteller edited/revised this character in the Forge",
 * not for preserving hand-tweaks made directly on an individual item after creation.
 *
 * img/prototypeToken are only included in the update when the GM explicitly
 * picked a new portrait this time (`data.img` truthy) — an edit/revise pass
 * that didn't touch the portrait must never reset it back to a default or
 * stomp a token image the GM customized separately from the portrait.
 */
export async function updateSpcActor (actor, spec, options = {}) {
  const data = await buildActorData(spec, options)
  const currentItemIds = Array.from(actor.items, i => i.id)
  if (currentItemIds.length) await actor.deleteEmbeddedDocuments('Item', currentItemIds)
  await actor.update({
    name: data.name,
    system: zeroDropped(data.system, actor.system?.toObject?.() ?? actor.system),
    flags: data.flags,
    ...(data.img ? { img: data.img, prototypeToken: data.prototypeToken } : {})
  })
  if (data.items.length) await actor.createEmbeddedDocuments('Item', data.items)
  return actor
}

const escapeRegExp = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Make `count` more actors with exactly the same stats. Each is a separate
 * actor named "Thug 2", "Thug 3"... (continuing from any already in the
 * world). With `numberFirst`, the original is numbered too so the group matches.
 */
export async function makeCopies (actor, count, { numberFirst = true } = {}) {
  count = Math.max(1, Math.min(50, Math.floor(Number(count) || 1)))
  const base = actor.name.replace(/\s+\d+$/, '')
  const numbered = new RegExp(`^${escapeRegExp(base)} (\\d+)$`)
  const taken = new Set(chronicleActors().map(a => numbered.exec(a.name)?.[1]).filter(Boolean).map(Number))
  const nextFree = () => {
    let n = 1
    while (taken.has(n)) n++
    taken.add(n)
    return n
  }
  if (numberFirst && actor.name === base) {
    const n = nextFree()
    await actor.update({ name: `${base} ${n}`, 'prototypeToken.name': `${base} ${n}` })
  }
  const source = actor.toObject()
  for (const key of ['_id', '_stats', 'sort']) delete source[key]
  const docs = Array.from({ length: count }, () => {
    const name = `${base} ${nextFree()}`
    const copy = foundry.utils.deepClone(source)
    copy.name = name
    copy.prototypeToken = { ...copy.prototypeToken, name }
    copy.flags = { ...copy.flags, [MODULE_ID]: { ...copy.flags?.[MODULE_ID], copyOf: actor.id } }
    return copy
  })
  return Actor.createDocuments(docs)
}
