/**
 * VtM Chronicle Suite — Forge: building profiles
 *
 * A full-profile character becomes:
 *  - a real `vampire` / `ghoul` / `mortal` actor (Thin-Bloods are vampires with
 *    Blood Potency 0; only those sheets hold Attributes, Skills, Convictions and
 *    Touchstones), with Disciplines and their powers, Advantages, Flaws and
 *    gear embedded, reusing real compendium entries wherever the AI named one;
 *  - a GM-only journal: a "Book Profile" page in the exact template order (the
 *    manuscript text) and a separate "Storyteller Utility" page whose ownership
 *    is NONE, so sharing the journal later never leaks the truth ledger.
 *
 * The actor's biography and appearance fields are shown to players who only
 * have Limited permission, so they carry SAFE public text only (epitaph, quote,
 * cover identity, public knowledge, Mien). The full profile, secrets included,
 * goes into the GM-only private notes.
 */

import { MODULE_ID } from './ai.js'
import { findItem, itemData } from './packs.js'
import { buildItemData, ensureFolder, fitHitToSpec, zeroDropped } from './build-item.js'
import { perkItemData, giftItemData } from './build-spc.js'
import { profileBlocks, blocksToHtml, blocksToMarkdown } from './spec-profile.js'

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).map(t => t.trim()).filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('')
const htmlFormat = () => globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1

// ------------------------------------------------------------------ resolve

/**
 * Look up what the sheet names in the world/compendiums, keeping a `hit` (or null) beside each.
 * Unlike Create's SPC, Creed/Tribe/Auspice CAN be real embedded Items here (the actor's real
 * Foundry type is "hunter"/"werewolf", not "spc", which is the one wod5e excludes them from) — but
 * their own data models carry fields (a Creed's own Edges/Drives/Desperation text, a Tribe's patron
 * spirit) this module has no source material to responsibly invent, so buildProfileActor only
 * embeds one when a REAL compendium match exists; otherwise it stays flavor text in the biography,
 * same as it already is for Create's SPC.
 */
export async function resolveSheetItems (sheet) {
  const powers = []
  for (const d of sheet.disciplines) {
    for (const power of d.powers) powers.push({ spec: power, discipline: d.discipline, hit: await findItem(power.name, 'power', { discipline: d.discipline }) })
  }
  const perks = []
  for (const e of sheet.edges) {
    for (const perk of e.perks) perks.push({ spec: perk, edge: e.edge, hit: await findItem(perk.name, 'perk') })
  }
  const gifts = []
  for (const g of sheet.gifts) {
    for (const power of g.powers) gifts.push({ spec: power, gift: g.gift, hit: await findItem(power.name, 'gift') })
  }
  const advantages = []
  for (const f of [...sheet.advantages, ...sheet.flaws]) advantages.push({ spec: f, hit: await findItem(f.name, f.kind) })
  const equipment = []
  for (const g of sheet.equipment) equipment.push({ spec: g, hit: await findItem(g.name, g.kind) })
  const clan = sheet.clan ? { name: sheet.clan, hit: await findItem(sheet.clan, 'clan') } : null
  const predator = sheet.predatorType ? { name: sheet.predatorType, hit: await findItem(sheet.predatorType, 'predatorType') } : null
  const creed = sheet.hunter?.creed ? { name: sheet.hunter.creed, hit: await findItem(sheet.hunter.creed, 'creed') } : null
  const tribe = sheet.werewolf?.tribe ? { name: sheet.werewolf.tribe, hit: await findItem(sheet.werewolf.tribe, 'tribe') } : null
  const auspice = sheet.werewolf?.auspice ? { name: sheet.werewolf.auspice, hit: await findItem(sheet.werewolf.auspice, 'auspice') } : null
  return { powers, perks, gifts, advantages, equipment, clan, predator, creed, tribe, auspice }
}

// ------------------------------------------------------------- actor system

/** Conviction / Touchstone pairs as the HTML the sheet's touchstones box holds. */
export function touchstonesHtml (sheet) {
  if (!sheet.convictions.length) return ''
  return `<ul>${sheet.convictions.map(c => `<li><strong>${esc(c.conviction)}</strong>${c.touchstone ? ` — Touchstone: ${esc(c.touchstone)}` : ''}</li>`).join('')}</ul>`
}

/** A specialty is a skill bonus, exactly as the wod5e migration writes one. */
const specialtyBonus = (name, skillId) => ({ source: name, value: 1, paths: [`skills.${skillId}`], displayWhenInactive: true, activeWhen: { check: 'never' } })

/** The actor's `system` data from the sheet. Pure: no Foundry calls. */
export function sheetSystemData (sheet, notes = {}) {
  const isVampire = sheet.charType === 'vampire' || sheet.charType === 'thinblood'
  const supernatural = isVampire || sheet.charType === 'ghoul'
  const system = {
    attributes: Object.fromEntries(Object.entries(sheet.attributes).map(([id, value]) => [id, { value }])),
    skills: Object.fromEntries(Object.entries(sheet.skills).map(([id, s]) => [id, { value: s.value, bonuses: s.specialties.map(n => specialtyBonus(n, id)) }])),
    health: { max: sheet.health, value: sheet.health, superficial: 0, aggravated: 0 },
    willpower: { max: sheet.willpower, value: sheet.willpower, superficial: 0, aggravated: 0 },
    headers: { concept: sheet.concept, ambition: sheet.ambition, desire: sheet.desire, touchstones: touchstonesHtml(sheet) },
    bio: {
      age: { trueage: sheet.actualAge, apparent: sheet.apparentAge },
      dateof: { birth: sheet.born, death: isVampire ? sheet.embraced : '' }
    },
    biography: notes.biography ?? '',
    appearance: notes.appearance ?? '',
    privatenotes: notes.privatenotes ?? ''
  }
  if (supernatural) {
    system.headers[sheet.charType === 'ghoul' ? 'domitor' : 'sire'] = sheet.sire
    system.humanity = { value: sheet.humanity, stains: 0 }
    system.disciplines = Object.fromEntries(sheet.disciplines.map(d => [d.discipline, { value: d.dots, visible: true }]))
  } else if (sheet.charType === 'hunter') {
    system.despair = { value: sheet.hunter.despair ? 1 : 0 }
    system.desperation = { value: sheet.hunter.desperation }
    system.danger = { value: sheet.hunter.danger, max: 5 }
    system.edges = Object.fromEntries(sheet.edges.map(e => [e.edge, { value: e.dots, visible: true }]))
  } else if (sheet.charType === 'werewolf') {
    system.rage = { value: sheet.werewolf.rage, max: 5 }
    system.renown = { glory: { value: sheet.werewolf.renown.glory }, honor: { value: sheet.werewolf.renown.honor }, wisdom: { value: sheet.werewolf.renown.wisdom } }
    system.gifts = Object.fromEntries(sheet.gifts.map(g => [g.gift, { value: g.dots, visible: true }]))
  }
  if (isVampire) {
    system.headers.generation = sheet.generation
    system.hunger = { value: sheet.hunger, max: 5 }
    system.blood = { potency: sheet.bloodPotency }
  }
  return system
}

// ------------------------------------------------------------ public notes

/**
 * Everything a Limited-permission player may see: no secrets, no ledger, no
 * Storyteller truth. The Mask is left out on purpose — it describes what the
 * cover identity "cannot survive", which is Storyteller knowledge.
 */
export function publicNotes (sheet, profile) {
  const k = profile.knowledge
  const bio = blocksToHtml([
    ...(profile.epitaph ? [{ type: 'kv', label: 'Epitaph', text: profile.epitaph }] : []),
    ...(profile.quote ? [{ type: 'kv', label: 'Quote', text: `“${profile.quote}”` }] : []),
    ...(k.public ? [{ type: 'kv', label: 'Publicly known', text: k.public }] : [])
  ])
  return { biography: bio, appearance: paragraphs(profile.mien) }
}

/** The GM-only notes field: the complete profile with the Storyteller Utility block. */
export function privateNotes (sheet, profile, vocab) {
  return blocksToHtml(profileBlocks(sheet, profile, vocab, { stOnly: true }))
}

// -------------------------------------------------------------------- actor

/** The complete actor data with items embedded. */
export async function buildProfileActor (sheet, profile, { vocab, resolved, folder, place, prompt, model, img, tier, flags = null } = {}) {
  const items = []
  const meta = { vocab, prompt, model, place }
  const embed = async (hit, generate, spec = null, opts = {}) => {
    const copied = hit ? await itemData(hit) : null
    const data = copied ? fitHitToSpec(copied, spec, opts) : generate()
    if (data) items.push(data)
  }
  for (const p of resolved?.powers ?? []) await embed(p.hit, () => buildItemData(p.spec, meta), p.spec, { discipline: p.discipline })
  for (const p of resolved?.perks ?? []) await embed(p.hit, () => perkItemData(p.spec, p.edge))
  for (const g of resolved?.gifts ?? []) await embed(g.hit, () => giftItemData(g.spec, g.gift))
  for (const f of resolved?.advantages ?? []) await embed(f.hit, () => buildItemData(f.spec, meta), f.spec)
  for (const g of resolved?.equipment ?? []) await embed(g.hit, () => buildItemData(g.spec, meta), g.spec)
  if (sheet.clan) await embed(resolved?.clan?.hit, () => ({ name: sheet.clan, type: 'clan', img: 'systems/wod5e/assets/icons/items/feature.svg', system: { description: '', bane: '' } }))
  if (resolved?.predator?.hit) await embed(resolved.predator.hit, () => null)
  // Creed/Tribe only ever come from a real compendium match (see resolveSheetItems) — their own
  // data models carry fields this module has no source material to invent. Auspice's schema is
  // just a description, so (like clan/predator) it's safe to generate a bare one when uncaught.
  if (resolved?.creed?.hit) await embed(resolved.creed.hit, () => null)
  if (resolved?.tribe?.hit) await embed(resolved.tribe.hit, () => null)
  if (sheet.werewolf?.auspice) await embed(resolved?.auspice?.hit, () => ({ name: sheet.werewolf.auspice, type: 'auspice', img: 'systems/wod5e/assets/icons/items/feature.svg', system: { description: '' } }))

  const pub = publicNotes(sheet, profile)
  const facts = [
    sheet.predatorType && !resolved?.predator?.hit ? `<p><strong>Predator type:</strong> ${esc(sheet.predatorType)}${sheet.predatorNote ? ` — ${esc(sheet.predatorNote)}` : ''}</p>` : '',
    sheet.hunter?.creed && !resolved?.creed?.hit ? `<p><strong>Creed:</strong> ${esc(sheet.hunter.creed)}</p>` : '',
    sheet.hunter?.drive ? `<p><strong>Drive:</strong> ${esc(sheet.hunter.drive)}</p>` : '',
    sheet.werewolf?.tribe && !resolved?.tribe?.hit ? `<p><strong>Tribe:</strong> ${esc(sheet.werewolf.tribe)}</p>` : ''
  ].join('')
  const system = sheetSystemData(sheet, { biography: pub.biography + facts, appearance: pub.appearance, privatenotes: privateNotes(sheet, profile, vocab) })
  // 0.51.0: an empty Concept box (a blueprint sheet without one) takes the profile's epitaph
  if (!system.headers.concept && profile?.epitaph) system.headers.concept = profile.epitaph

  return {
    name: sheet.name,
    type: sheet.actorType,
    ...(img ? { img } : {}),
    ...(folder ? { folder } : {}),
    system,
    items,
    prototypeToken: { name: sheet.alias || sheet.name, actorLink: true, disposition: 0, displayName: 20, ...(img ? { texture: { src: img } } : {}) },
    // The sheet and profile ride along as flags (not just their rendered notes), so Roster's "Edit"
    // can pull this actor back into the Profile tab later without reverse-engineering HTML.
    // `flags`: other modules' flags for a new actor (0.41.0: the Nightfeed account setup)
    flags: { ...(flags ?? {}), [MODULE_ID]: { generated: true, kind: 'profile', charType: sheet.charType, prompt: prompt ?? '', model: model ?? '', at: Date.now(), place: place ?? '', ...(tier ? { tier } : {}), sheet, profile } }
  }
}

/** A brand-new actor always gets SOME portrait — the GM's upload if they picked one this time, otherwise Foundry's own default — since there's no prior image to preserve. */
export async function createProfileActor (sheet, profile, options) {
  const folder = await ensureFolder('Actor', 'Forge', '#7a5a14')
  const data = await buildProfileActor(sheet, profile, { ...options, folder, img: options?.img || 'icons/svg/mystery-man.svg' })
  await saveCustomPowers(data.items, options?.vocab)
  return Actor.create(data)
}

// ------------------------------------------------------------ custom powers

/** 0.66.0: the powers the Forge wrote itself (no library or compendium match): [item data]. Pure. */
export const customPowers = items => (items ?? []).filter(i => i?.type === 'power' && i.flags?.[MODULE_ID]?.generated && i.flags?.[MODULE_ID]?.kind === 'power')

/** "Forge Custom Powers" › <Discipline>: where a custom power is filed. Pure. */
export const customPowerFolder = (item, vocab) => vocab?.disciplines?.find(d => d.id === item?.system?.discipline)?.name || item?.system?.discipline || 'Other'

/**
 * 0.66.0: every custom power (Pyrophilia, a homebrew technique, a power the library lacks) is also
 * made as a world Item in Items › Forge Custom Powers › <its Discipline>, so it can be reused, given
 * to other characters, or edited. One copy per name and Discipline; an existing one is left alone.
 */
export async function saveCustomPowers (items, vocab) {
  const list = customPowers(items)
  if (!list.length || typeof Folder === 'undefined') return []
  const made = []
  try {
    const root = await ensureFolder('Item', 'Forge Custom Powers', '#7a1a3a')
    for (const item of list) {
      const sub = customPowerFolder(item, vocab)
      let folder = game.folders.find(f => f.type === 'Item' && f.name === sub && (f.folder?.id ?? f.folder) === root)
      if (!folder) folder = await Folder.create({ name: sub, type: 'Item', folder: root })
      const have = game.items.find(i => i.type === 'power' && i.name === item.name && i.system?.discipline === item.system?.discipline)
      if (have) continue
      const data = foundry.utils.deepClone(item)
      delete data._id
      data.folder = folder.id
      data.flags[MODULE_ID] = { ...data.flags[MODULE_ID], customPower: true }
      made.push(await Item.create(data))
    }
  } catch (err) {
    console.warn(`${MODULE_ID} | saving custom powers`, err)
  }
  return made
}

/**
 * Rewrites an EXISTING profile actor to match a (possibly revised) sheet/profile,
 * in place: same actor, same folder. Embedded items are replaced wholesale
 * (deleted, then recreated), same trade-off as updateSpcActor. Refuses if the
 * character type changed (vampire/ghoul/mortal is the actor's real Document
 * type in Foundry and can't be changed after creation) — make a new one instead.
 *
 * img/prototypeToken are only included in the update when the GM explicitly
 * picked a new portrait this time (`data.img` truthy) — same reasoning as
 * updateSpcActor: an edit pass that didn't touch the portrait must never
 * reset it to a default or stomp a separately-customized token image.
 */
export async function updateProfileActor (actor, sheet, profile, options = {}) {
  if (sheet.actorType !== actor.type) throw new Error(`Can't change ${actor.name} from a ${actor.type} to a ${sheet.actorType} — Foundry doesn't allow an actor's type to change after creation. Create a new actor instead.`)
  const data = await buildProfileActor(sheet, profile, options)
  await saveCustomPowers(data.items, options?.vocab)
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

// ------------------------------------------------------------------ journal

/** The two-page journal as plain data (pure apart from CONST lookups), so its shape can be tested. */
export function profileJournalData (sheet, profile, vocab, { folder, prompt, model, place, actorId } = {}) {
  const NONE = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0
  const pub = profileBlocks(sheet, profile, vocab, { stOnly: false })
  const full = profileBlocks(sheet, profile, vocab, { stOnly: true })
  const st = full.slice(pub.length)
  const pages = [{ name: 'Book Profile', type: 'text', sort: 100000, text: { format: htmlFormat(), content: blocksToHtml(pub) || '<p></p>' } }]
  if (st.length) pages.push({ name: 'Storyteller Utility', type: 'text', sort: 200000, ownership: { default: NONE }, text: { format: htmlFormat(), content: blocksToHtml(st) } })
  return {
    name: sheet.name,
    ...(folder ? { folder } : {}),
    ownership: { default: NONE },
    pages,
    flags: { [MODULE_ID]: { generated: true, kind: 'profile', charType: sheet.charType, prompt: prompt ?? '', model: model ?? '', at: Date.now(), place: place ?? '', actorId: actorId ?? '' } }
  }
}

export async function createProfileJournal (sheet, profile, vocab, options = {}) {
  const folder = await ensureFolder('JournalEntry', 'Forge Lore', '#7a5a14')
  return JournalEntry.create(profileJournalData(sheet, profile, vocab, { ...options, folder }))
}

/** The manuscript text: the book profile alone, or with the Storyteller Utility block appended. */
export const profileMarkdown = (sheet, profile, vocab, { stOnly = false } = {}) => blocksToMarkdown(profileBlocks(sheet, profile, vocab, { stOnly }))
