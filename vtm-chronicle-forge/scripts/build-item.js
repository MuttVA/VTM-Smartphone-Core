/**
 * VtM Chronicle Suite — Forge: building items
 *
 * Turns a validated item spec into real WoD5e Item data. buildItemData() is
 * pure (spec + vocab in, plain data out) so its output can be tested without
 * Foundry; the async helpers below it do the actual world writes.
 *
 * Field names and shapes were read from the installed wod5e data models, not
 * guessed. Powers follow the Storyteller's own "Disciplines Redux" compendium
 * convention (Description line, plain rules paragraphs, then bold Amalgam /
 * Prerequisite / Type / Tag / Range & Targets / Conditions / Risk / Cost /
 * Test / Resistance Roll / Duration lines) rather than a rollable dice pool —
 * their whole library leaves `dicepool` empty and rolls off the Test line.
 */

import { MODULE_ID } from './ai.js'
import { POWER_KINDS, titledName } from './spec-item.js'
import { findPreferredPowerPack } from './packs.js'

const ICON = {
  power: 'systems/wod5e/assets/icons/items/discipline.png',
  uniquePower: 'systems/wod5e/assets/icons/items/discipline.png',
  merit: 'systems/wod5e/assets/icons/items/feature.svg',
  flaw: 'systems/wod5e/assets/icons/items/feature.svg',
  background: 'systems/wod5e/assets/icons/items/feature.svg',
  boon: 'systems/wod5e/assets/icons/items/boon.svg',
  weapon: 'systems/wod5e/assets/icons/items/item-default.svg',
  armor: 'systems/wod5e/assets/icons/items/item-default.svg',
  gear: 'systems/wod5e/assets/icons/items/item-default.svg'
}

/** The WoD5e item type each kind is stored as (a Unique Ability is still a plain "power" item, just discipline-less). */
const ITEM_TYPE = { power: 'power', uniquePower: 'power', merit: 'feature', flaw: 'feature', background: 'feature', boon: 'boon', weapon: 'weapon', armor: 'armor', gear: 'gear' }

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const randomID = () => foundry.utils.randomID(8)
const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')
const line = (label, value) => (value ? `<p><strong>${label}:</strong> ${esc(value)}</p>` : '')

const COST_TEXT = ['Free', 'One Rouse Check', 'Two Rouse Checks', 'Three Rouse Checks']

/** `{ <randomID>: { path } }` — the shape wod5e's dice-pool builder writes (item/scripts/dicepools.js). */
export const dicepoolFrom = paths => Object.fromEntries(paths.map(path => [randomID(), { path }]))

/**
 * Flat modifiers as wod5e situational bonuses — the exact shape of its own
 * shipped Health Impairment condition (also used by Coteries' Injury Engine).
 * "Always" auto-applies; otherwise it shows as an unchecked toggle in the
 * roll dialog (activeWhen check that a real roll never satisfies + displayWhenInactive).
 */
export function bonusesFrom (item) {
  return item.bonuses.map(b => ({
    source: b.note ? `${item.name} (${b.note})` : item.name,
    value: String(b.value),
    paths: b.paths,
    displayWhenInactive: !b.always,
    activeWhen: b.always ? { check: 'always', path: '', value: '' } : { check: 'isPath', path: '__vtm-forge-manual__', value: '' }
  }))
}

/**
 * The power/Unique Ability description, matching the Storyteller's own
 * "Disciplines Redux" convention: an italic Description line, the plain rules
 * text, then a fixed run of bold-labelled lines. Every line prints (with a
 * plain default like "None") so a new entry reads exactly like the rest of
 * that library rather than having gaps only Forge-made ones have.
 */
function powerDescription (item, vocab) {
  const pool = item.pool.map(vocab.label).join(' + ')
  const test = pool ? `${pool}${item.difficulty ? ` (${item.difficulty})` : ''}` : 'None'
  const resistance = [item.poolVersus || 'None', item.resistanceNote && `(${item.resistanceNote})`].filter(Boolean).join(' ')
  return [
    item.flavor ? `<p><strong>Description:</strong> <em>${esc(item.flavor)}</em></p>` : '',
    item.system ? paragraphs(item.system) : '',
    item.description ? paragraphs(item.description) : '',
    line('Amalgam', item.amalgam),
    line('Prerequisite', item.prerequisite),
    line('Type', item.powerType || 'Ability'),
    line('Tag', item.tag || 'Physical'),
    line('Range & Targets', item.range || 'Self'),
    line('Conditions', item.conditions || 'None'),
    line('Risk', item.risk || 'Low'),
    line('Cost', item.costNote || COST_TEXT[item.cost]),
    line('Test', test),
    line('Resistance Roll', resistance),
    line('Duration', item.duration || 'Instant')
  ].join('')
}

const plainDescription = item => [item.flavor ? `<p><em>${esc(item.flavor)}</em></p>` : '', paragraphs(item.description)].join('')

/** The complete Item data (for Item.create / embedding), from a validated spec. */
export function buildItemData (item, { vocab, folder, prompt, model, place } = {}) {
  const isPower = POWER_KINDS.includes(item.kind)
  const system = { description: isPower ? powerDescription(item, vocab) : plainDescription(item), bonuses: bonusesFrom(item) }

  if (isPower) {
    // Matches the Storyteller's own library: no rollable dice pool, the Test/Resistance Roll lines in the description carry it
    Object.assign(system, { level: item.level, cost: item.cost, discipline: item.discipline, dicepool: {} })
  } else if (item.kind === 'merit' || item.kind === 'flaw' || item.kind === 'background') {
    Object.assign(system, { featuretype: item.kind, points: item.points })
  } else if (item.kind === 'boon') {
    Object.assign(system, { boontype: item.boontype, points: item.points })
  } else if (item.kind === 'weapon') {
    Object.assign(system, { weaponType: item.weaponType, weaponvalue: item.weaponValue, quantity: item.quantity, dicepool: dicepoolFrom(item.pool) })
  } else if (item.kind === 'armor') {
    Object.assign(system, { armorvalue: item.armorValue, quantity: item.quantity })
  } else {
    Object.assign(system, { quantity: item.quantity, dicepool: dicepoolFrom(item.pool) })
    if (item.uses) system.uses = { enabled: true, max: item.uses.max, current: item.uses.max }
  }

  return {
    name: titledName(item),
    type: ITEM_TYPE[item.kind],
    img: ICON[item.kind],
    ...(folder ? { folder } : {}),
    system,
    flags: { [MODULE_ID]: { generated: true, kind: item.kind, prompt: prompt ?? '', model: model ?? '', at: Date.now(), place: place ?? '', ...(item.grants ? { grants: item.grants } : {}) } }
  }
}

// ------------------------------------------------- compendium copies (0.51.0)

const FEATURE_KINDS = ['merit', 'flaw', 'background']
const GEAR_KINDS = ['weapon', 'armor', 'gear']
const plainEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const plainParagraphs = text => String(text ?? '').split(/\n\s*\n|\n/).map(t => t.trim()).filter(Boolean).map(t => `<p>${plainEsc(t)}</p>`).join('')

/**
 * A compendium entry copied onto a character, fitted to what the sheet says about it. Before
 * 0.51.0 the copy was taken as it was, so every Background came out at the compendium's own 1 dot
 * and lost the in-world source the AI wrote ("Resources 5 — Darling Enterprises" became a bare
 * Resources 1). Now the sheet's dots win, the character's own text (what it is for THEM, its
 * source or consequence) is put above the book text, a power always sits under the sheet's
 * Discipline, and gear keeps its quantity. Pure: `data` is changed and returned.
 */
export function fitHitToSpec (data, spec, { discipline = '' } = {}) {
  if (!data || !spec) return data
  data.system ??= {}
  const own = [spec.flavor ? `<p><em>${plainEsc(spec.flavor)}</em></p>` : '', plainParagraphs(spec.description)].join('')
  const withOwn = () => {
    if (!own) return
    const book = String(data.system.description ?? '')
    if (book.includes('vtm-forge-own')) return
    data.system.description = `<div class="vtm-forge-own">${own}</div>${book ? `<hr>${book}` : ''}`
  }
  if (FEATURE_KINDS.includes(spec.kind)) {
    if (Number.isFinite(Number(spec.points))) data.system.points = Number(spec.points)
    if (spec.title) data.name = titledName({ name: data.name, title: spec.title })
    if (!data.system.featuretype) data.system.featuretype = spec.kind
    withOwn()
  } else if (GEAR_KINDS.includes(spec.kind)) {
    if (Number.isFinite(Number(spec.quantity))) data.system.quantity = Number(spec.quantity)
    withOwn()
  } else if (data.type === 'power' && discipline) {
    data.system.discipline = discipline
  }
  data.flags = { ...(data.flags ?? {}), [MODULE_ID]: { ...(data.flags?.[MODULE_ID] ?? {}), fromLibrary: true, specName: spec.name } }
  return data
}

/**
 * 0.51.0: an update MERGES into the actor's system data, so a Skill, Discipline, Edge or Gift the
 * new sheet dropped would keep its old dots. This fills `system` with an explicit 0 for every one
 * the actor has rated that the new data leaves out. Pure: `system` is changed and returned.
 */
export function zeroDropped (system, current) {
  for (const group of ['skills', 'disciplines', 'edges', 'gifts', 'exceptionaldicepools']) {
    const have = current?.[group]
    if (!have || typeof have !== 'object') continue
    for (const [id, v] of Object.entries(have)) {
      if (!(Number(v?.value) > 0) || system[group]?.[id]) continue
      system[group] ??= {}
      system[group][id] = group === 'skills' ? { value: 0, bonuses: [] } : group === 'exceptionaldicepools' ? { value: 0, active: false } : { value: 0 }
    }
  }
  return system
}

// --------------------------------------------------------------- world writes

/** A named folder of the given document type ('Item' or 'Actor'), made on first use. */
export async function ensureFolder (type, name, color) {
  const existing = game.folders.find(f => f.type === type && f.name === name && !f.folder)
  if (existing) return existing.id
  return (await Folder.create({ name, type, color })).id
}

// ------------------------------------------------------- power compendium

/**
 * A folder inside a COMPENDIUM (as opposed to ensureFolder's world folders),
 * found by name under the given parent (or at the top level), or created.
 * `cache` (keyed "parentId:name") is shared across one createItems() batch so
 * two powers filed into the same new Discipline/Level don't each create their
 * own copy of that folder.
 */
async function ensureCompendiumFolder (pack, name, parent, cache) {
  const parentId = parent?.id ?? null
  const key = `${parentId}:${name.toLowerCase()}`
  if (cache.has(key)) return cache.get(key)
  const existing = pack.folders.find(f => f.name.toLowerCase() === name.toLowerCase() && (f.toObject().folder ?? null) === parentId)
  const folder = existing ?? (await Folder.createDocuments([{ name, type: 'Item', folder: parentId }], { pack: pack.collection }))[0]
  cache.set(key, folder)
  return folder
}

/** The "<Discipline> / Level N" folder a Discipline power files under, matching how the rest of the library is organized. */
async function disciplineLevelFolder (pack, vocab, item, cache) {
  const name = vocab?.disciplines?.find(d => d.id === item.discipline)?.name ?? item.discipline ?? 'Unsorted'
  const top = await ensureCompendiumFolder(pack, name, null, cache)
  const sub = await ensureCompendiumFolder(pack, `Level ${item.level}`, top, cache)
  return sub.id
}

/** The existing "Unique Abilities" folder (created at the top level if this world genuinely has none yet). */
async function uniqueAbilitiesFolder (pack, cache) {
  const existing = pack.folders.find(f => f.name.toLowerCase() === 'unique abilities')
  if (existing) return existing.id
  return (await ensureCompendiumFolder(pack, 'Unique Abilities', null, cache)).id
}

/**
 * Files powers into the Storyteller's preferred power compendium (e.g.
 * "Disciplines Redux"), in that library's own folder convention. Falls back
 * to the world's plain "Forge" item folder if no such compendium is
 * installed, so power generation still works in a world without one.
 */
async function createPowers (items, options) {
  const pack = findPreferredPowerPack()
  if (!pack) {
    const folder = await ensureFolder('Item', 'Forge', '#7a5a14')
    return Item.createDocuments(items.map(item => buildItemData(item, { ...options, folder })))
  }
  const cache = new Map()
  const created = []
  for (const item of items) {
    const folder = item.kind === 'uniquePower' ? await uniqueAbilitiesFolder(pack, cache) : await disciplineLevelFolder(pack, options.vocab, item, cache)
    const [doc] = await Item.createDocuments([buildItemData(item, { ...options, folder })], { pack: pack.collection })
    created.push(doc)
  }
  return created
}

/** Create the chosen items: powers go to the power compendium's Discipline/Level (or Unique Abilities) folders; everything else goes to the world's "Forge" item folder. */
export async function createItems (items, options = {}) {
  const powers = items.filter(i => POWER_KINDS.includes(i.kind))
  const rest = items.filter(i => !POWER_KINDS.includes(i.kind))
  const created = []
  if (rest.length) {
    const folder = await ensureFolder('Item', 'Forge', '#7a5a14')
    created.push(...await Item.createDocuments(rest.map(item => buildItemData(item, { ...options, folder }))))
  }
  if (powers.length) created.push(...await createPowers(powers, options))
  return created
}

/** Copy an item onto an actor's sheet. */
export async function giveToActor (item, actor) {
  const data = item.toObject()
  for (const key of ['_id', 'folder', 'sort', 'ownership', '_stats']) delete data[key]
  const [created] = await actor.createEmbeddedDocuments('Item', [data])
  return created
}
