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
import { buildItemData, ensureFolder } from './build-item.js'
import { profileBlocks, blocksToHtml, blocksToMarkdown } from './spec-profile.js'

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).map(t => t.trim()).filter(Boolean).map(t => `<p>${esc(t)}</p>`).join('')
const htmlFormat = () => globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1

// ------------------------------------------------------------------ resolve

/** Look up what the sheet names in the world/compendiums, keeping a `hit` (or null) beside each. */
export async function resolveSheetItems (sheet) {
  const powers = []
  for (const d of sheet.disciplines) {
    for (const power of d.powers) powers.push({ spec: power, discipline: d.discipline, hit: await findItem(power.name, 'power', { discipline: d.discipline }) })
  }
  const advantages = []
  for (const f of [...sheet.advantages, ...sheet.flaws]) advantages.push({ spec: f, hit: await findItem(f.name, f.kind) })
  const equipment = []
  for (const g of sheet.equipment) equipment.push({ spec: g, hit: await findItem(g.name, g.kind) })
  const clan = sheet.clan ? { name: sheet.clan, hit: await findItem(sheet.clan, 'clan') } : null
  const predator = sheet.predatorType ? { name: sheet.predatorType, hit: await findItem(sheet.predatorType, 'predatorType') } : null
  return { powers, advantages, equipment, clan, predator }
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
export async function buildProfileActor (sheet, profile, { vocab, resolved, folder, place, prompt, model, img } = {}) {
  const items = []
  const meta = { vocab, prompt, model, place }
  const embed = async (hit, generate) => {
    const data = (hit ? await itemData(hit) : null) ?? generate()
    if (data) items.push(data)
  }
  for (const p of resolved?.powers ?? []) await embed(p.hit, () => buildItemData(p.spec, meta))
  for (const f of resolved?.advantages ?? []) await embed(f.hit, () => buildItemData(f.spec, meta))
  for (const g of resolved?.equipment ?? []) await embed(g.hit, () => buildItemData(g.spec, meta))
  if (sheet.clan) await embed(resolved?.clan?.hit, () => ({ name: sheet.clan, type: 'clan', img: 'systems/wod5e/assets/icons/items/feature.svg', system: { description: '', bane: '' } }))
  if (resolved?.predator?.hit) await embed(resolved.predator.hit, () => null)

  const pub = publicNotes(sheet, profile)
  const predatorFallback = sheet.predatorType && !resolved?.predator?.hit ? `<p><strong>Predator type:</strong> ${esc(sheet.predatorType)}${sheet.predatorNote ? ` — ${esc(sheet.predatorNote)}` : ''}</p>` : ''
  const system = sheetSystemData(sheet, { biography: pub.biography + predatorFallback, appearance: pub.appearance, privatenotes: privateNotes(sheet, profile, vocab) })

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
    flags: { [MODULE_ID]: { generated: true, kind: 'profile', charType: sheet.charType, prompt: prompt ?? '', model: model ?? '', at: Date.now(), place: place ?? '', sheet, profile } }
  }
}

/** A brand-new actor always gets SOME portrait — the GM's upload if they picked one this time, otherwise Foundry's own default — since there's no prior image to preserve. */
export async function createProfileActor (sheet, profile, options) {
  const folder = await ensureFolder('Actor', 'Forge', '#7a5a14')
  const data = await buildProfileActor(sheet, profile, { ...options, folder, img: options?.img || 'icons/svg/mystery-man.svg' })
  return Actor.create(data)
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
  const currentItemIds = Array.from(actor.items, i => i.id)
  if (currentItemIds.length) await actor.deleteEmbeddedDocuments('Item', currentItemIds)
  await actor.update({
    name: data.name,
    system: data.system,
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
