/**
 * VtM Chronicle Suite — Forge: revising an existing character (0.51.0), the world side
 *
 * Reads a character back (Forge data where there is some, the actor's own data
 * always), writes a chosen revision onto the SAME actor and its Forge Lore
 * journal, and keeps a copy of what was there before so it can be undone.
 *
 * Writing is careful with sheets that are played: Health and Willpower damage,
 * Hunger, Humanity stains and XP are never touched; only the item kinds of the
 * sections the Storyteller ticked are replaced (an item whose name is unchanged
 * is kept as it is, with its new dots); the journal's other pages are left
 * alone; and every save makes a GM-only copy in the "Forge Revisions" folder.
 */

import { MODULE_ID } from './ai.js'
import { normalizeSheet } from './spec-sheet.js'
import { normalizeSpc } from './spec-spc.js'
import { normalizeProfile, profileBlocks, blocksToHtml } from './spec-profile.js'
import { resolveSheetItems, buildProfileActor, saveCustomPowers } from './build-profile.js'
import { resolveSpcItems, buildActorData } from './build-spc.js'
import { ensureFolder, zeroDropped } from './build-item.js'
import { mergeEntry } from './blueprint-lock.js'
import { sheetRawFromActor, spcRawFromActor, notesFromActor, htmlToText, charTypeOf } from './revise.js'

const REVISION_FOLDER = 'Forge Revisions'
const KEEP_REVISIONS = 8
const lower = s => String(s ?? '').trim().toLowerCase()
const htmlFormat = () => globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.HTML ?? 1

// ------------------------------------------------------------------ reading

/** The Forge Lore journal written for this actor (by its id, else by its name), or null. */
export function findLoreJournal (actor) {
  const profiles = game.journal.filter(j => j.getFlag(MODULE_ID, 'kind') === 'profile')
  return profiles.find(j => j.getFlag(MODULE_ID, 'actorId') === actor.id) ?? profiles.find(j => j.name === actor.name) ?? null
}

/** The journal's pages as plain text (every page, so hand-written ones are seen too). */
export function journalText (journal, max = 14000) {
  if (!journal) return ''
  return journal.pages.contents.filter(p => p.type === 'text').map(p => `## ${p.name}\n${htmlToText(p.text?.content)}`).join('\n\n').slice(0, max)
}

/** Lay the actor's live values over the Forge's stored sheet: the sheet on screen is the truth, the stored one keeps the detail. */
function freshen (stored, live) {
  if (!stored) return live
  const out = { ...stored }
  for (const k of ['name', 'concept', 'ambition', 'desire', 'sire', 'generation', 'clan', 'predatorType', 'apparentAge', 'actualAge', 'born', 'embraced']) if (live[k]) out[k] = live[k]
  for (const k of ['bloodPotency', 'humanity', 'hunger', 'attributes', 'skills', 'health', 'willpower']) out[k] = live[k]
  if (live.convictions?.length) out.convictions = live.convictions
  const byName = (list, key = e => lower(e.name)) => new Map((list ?? []).map(e => [key(e), e]))
  for (const k of ['advantages', 'flaws', 'equipment']) {
    const old = byName(stored[k])
    out[k] = live[k].map(e => {
      const s = old.get(lower(e.name))
      return s ? { ...s, points: e.points ?? s.points, quantity: e.quantity ?? s.quantity } : e
    })
  }
  for (const k of ['disciplines', 'edges', 'gifts']) {
    const field = k === 'disciplines' ? 'discipline' : k === 'edges' ? 'edge' : 'gift'
    const old = byName(stored[k], e => e[field])
    out[k] = live[k].map(e => {
      const s = old.get(e[field])
      if (!s) return e
      return mergeEntry(s, { ...e, [k === 'edges' ? 'perks' : 'powers']: (e.powers ?? e.perks ?? []).map(p => mergeEntry((s.powers ?? s.perks ?? []).find(x => lower(x.name) === lower(p.name)), { name: p.name, level: p.level })) })
    })
  }
  return out
}

/**
 * Everything the window needs about one actor:
 * { kind: 'sheet'|'spc', before, profile, forgeMade, isPlayer, players, notes, journal, journalText, tier, exp }.
 * Throws for an actor type the Forge can't revise.
 */
export function readCharacter (actor, vocab) {
  const data = actor.toObject()
  const forge = data.flags?.[MODULE_ID] ?? {}
  const players = game.users.filter(u => !u.isGM && actor.testUserPermission(u, 'OWNER')).map(u => u.name)
  const base = { isPlayer: actor.hasPlayerOwner, players, exp: Number(data.system?.derivedXP?.remainingXP ?? data.system?.exp?.value ?? 0) }
  if (actor.type === 'spc') {
    const live = normalizeSpc(spcRawFromActor(data), vocab, { spcType: data.system?.spcType })
    const before = forge.spec ? { ...normalizeSpc(forge.spec, vocab, { spcType: data.system?.spcType ?? forge.spec.spcType }), name: actor.name } : live
    if (forge.spec) {
      before.standardPools = live.standardPools
      before.health = live.health
      before.willpower = live.willpower
    }
    return { ...base, kind: 'spc', before, profile: null, forgeMade: !!forge.spec, notes: forge.spec ? '' : notesFromActor(data), journal: null, journalText: '', tier: '' }
  }
  const charType = charTypeOf(data)
  if (!charType) throw new Error(`The Forge can't revise a ${actor.type} actor.`)
  const live = normalizeSheet(sheetRawFromActor(data), vocab, { charType, powerTier: forge.sheet?.powerTier })
  const stored = forge.sheet ? normalizeSheet(forge.sheet, vocab, { charType, powerTier: forge.sheet.powerTier }) : null
  const before = freshen(stored, live)
  const profile = forge.profile ? normalizeProfile(forge.profile) : null
  const journal = findLoreJournal(actor)
  return {
    ...base,
    kind: 'sheet',
    before,
    profile,
    forgeMade: !!(forge.sheet && forge.profile),
    notes: profile ? '' : notesFromActor(data),
    journal,
    journalText: journalText(journal),
    tier: forge.tier ?? ''
  }
}

// ---------------------------------------------------------------- snapshots

/** A GM-only copy of the actor (and its Forge Lore journal) as it is now, in the Forge Revisions folder. */
export async function snapshot (actor, journal, { note = '', mode = '' } = {}) {
  const folder = await ensureFolder('JournalEntry', REVISION_FOLDER, '#4a3a5a')
  const NONE = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0
  const at = Date.now()
  const when = new Date(at).toLocaleString()
  const entry = await JournalEntry.create({
    name: `${actor.name} (before revision, ${when})`,
    folder,
    ownership: { default: NONE },
    pages: [{ name: 'About this copy', type: 'text', text: { format: htmlFormat(), content: `<p>The Forge saved this copy of <strong>${foundry.utils.escapeHTML(actor.name)}</strong> before a revision${mode ? ` (${mode === 'concept' ? 'new concept' : mode === 'undo' ? 'undo' : 'fine-tune'})` : ''}.</p>${note ? `<p><em>${foundry.utils.escapeHTML(note)}</em></p>` : ''}<p>Undo it from the Revise window on the character's sheet.</p>` } }],
    flags: { [MODULE_ID]: { revisionOf: actor.id, actorName: actor.name, at, mode, note, actor: actor.toObject(), journal: journal ? { id: journal.id, pages: journal.pages.contents.map(p => ({ _id: p.id, name: p.name, content: p.text?.content ?? '' })) } : null } }
  })
  await pruneRevisions(actor.id)
  return entry
}

/** This actor's saved copies, newest first. */
export function listRevisions (actorId) {
  return game.journal.filter(j => j.getFlag(MODULE_ID, 'revisionOf') === actorId).sort((a, b) => (b.getFlag(MODULE_ID, 'at') ?? 0) - (a.getFlag(MODULE_ID, 'at') ?? 0))
}

async function pruneRevisions (actorId) {
  const old = listRevisions(actorId).slice(KEEP_REVISIONS)
  if (old.length) await JournalEntry.deleteDocuments(old.map(j => j.id))
}

/** Put the actor (and its journal) back exactly as a saved copy holds them. The current state is saved first, so an undo can be undone. */
export async function undoRevision (entry) {
  const f = entry.getFlag(MODULE_ID, 'actor')
  if (!f) throw new Error('That copy holds no character.')
  let actor = game.actors.get(entry.getFlag(MODULE_ID, 'revisionOf'))
  const journalSnap = entry.getFlag(MODULE_ID, 'journal')
  const created = entry.getFlag(MODULE_ID, 'createdJournalId')
  if (!actor) {
    actor = await Actor.create(f, { keepId: true })
  } else {
    await snapshot(actor, findLoreJournal(actor), { mode: 'undo', note: 'Saved automatically before an undo.' })
    const ids = Array.from(actor.items, i => i.id)
    if (ids.length) await actor.deleteEmbeddedDocuments('Item', ids)
    await actor.update({ [`flags.-=${MODULE_ID}`]: null })
    await actor.update({ name: f.name, img: f.img, system: f.system, prototypeToken: f.prototypeToken, flags: { [MODULE_ID]: f.flags?.[MODULE_ID] ?? {} } }, { recursive: false, diff: false })
    if (f.items?.length) await actor.createEmbeddedDocuments('Item', f.items, { keepId: true })
  }
  if (journalSnap) {
    const j = game.journal.get(journalSnap.id)
    if (j) {
      const keep = new Set(journalSnap.pages.map(p => p._id))
      const extra = j.pages.contents.filter(p => !keep.has(p.id) && p.getFlag?.(MODULE_ID, 'revised')).map(p => p.id)
      if (extra.length) await j.deleteEmbeddedDocuments('JournalEntryPage', extra)
      const updates = journalSnap.pages.filter(p => j.pages.get(p._id)).map(p => ({ _id: p._id, name: p.name, 'text.content': p.content }))
      if (updates.length) await j.updateEmbeddedDocuments('JournalEntryPage', updates)
    }
  }
  if (created) await game.journal.get(created)?.delete()
  return actor
}

// ------------------------------------------------------------------- saving

/** Which item types each section owns. A section that isn't taken never has its items touched. */
const SHEET_ITEMS = {
  powers: ['power', 'perk', 'gift'],
  advantages: [i => i.type === 'feature' && i.system?.featuretype !== 'flaw'],
  flaws: [i => i.type === 'feature' && i.system?.featuretype === 'flaw'],
  equipment: ['weapon', 'armor', 'gear'],
  identity: ['clan', 'predatorType', 'creed', 'tribe', 'auspice']
}
const SPC_ITEMS = {
  powers: ['power', 'perk', 'gift', 'trait'],
  features: ['feature'],
  gear: ['weapon', 'armor', 'gear'],
  identity: ['clan', 'predatorType']
}
const matcher = rules => i => rules.some(r => (typeof r === 'function' ? r(i) : i.type === r))

/**
 * The item changes for the taken sections: an item already on the actor with the same type and name
 * is kept (its dots, level and the character's own description updated), the rest are deleted and the
 * new ones created. Pure apart from reading `actor.items`.
 */
export function itemPlan (actorItems, newItems, take, kind) {
  const table = kind === 'spc' ? SPC_ITEMS : SHEET_ITEMS
  const del = []
  const create = []
  const update = []
  for (const [section, rules] of Object.entries(table)) {
    if (!take.has(section)) continue
    const is = matcher(rules)
    const have = actorItems.filter(is)
    const want = newItems.filter(is)
    const used = new Set()
    for (const w of want) {
      const m = have.find(h => !used.has(h.id ?? h._id) && h.type === w.type && lower(h.name) === lower(w.name))
      if (!m) { create.push(w); continue }
      used.add(m.id ?? m._id)
      const patch = { _id: m.id ?? m._id }
      for (const k of ['points', 'level', 'discipline', 'featuretype', 'quantity']) if (w.system?.[k] !== undefined && w.system[k] !== m.system?.[k]) patch[`system.${k}`] = w.system[k]
      const own = String(w.system?.description ?? '')
      if (own.includes('vtm-forge-own') && own !== m.system?.description) patch['system.description'] = own
      if (Object.keys(patch).length > 1) update.push(patch)
    }
    for (const h of have) if (!used.has(h.id ?? h._id)) del.push(h.id ?? h._id)
  }
  return { del, create, update }
}

/** The system update that keeps the live tracks (damage, Hunger, stains, XP) as they are. */
export function keepTracks (system, current) {
  const out = { ...system }
  for (const t of ['health', 'willpower']) {
    if (!out[t]) continue
    const sup = Number(current?.[t]?.superficial ?? 0)
    const agg = Number(current?.[t]?.aggravated ?? 0)
    out[t] = { ...out[t], superficial: sup, aggravated: agg, value: Math.max(0, Number(out[t].max ?? 0) - sup - agg) }
  }
  if (out.hunger && current?.hunger) out.hunger = { ...out.hunger, value: current.hunger.value ?? out.hunger.value }
  if (out.humanity && current?.humanity) out.humanity = { ...out.humanity, stains: current.humanity.stains ?? 0 }
  if (out.rage && current?.rage) out.rage = { ...out.rage, value: current.rage.value ?? out.rage.value }
  if (out.despair && current?.despair) out.despair = current.despair
  return out
}

const empty = s => !String(s ?? '').replace(/<[^>]*>/g, '').trim()

/** Write the Book Profile and Storyteller Utility pages into the journal, leaving every other page alone. */
async function writeJournal (journal, sheet, profile, vocab, actor) {
  const NONE = globalThis.CONST?.DOCUMENT_OWNERSHIP_LEVELS?.NONE ?? 0
  const pub = profileBlocks(sheet, profile, vocab, { stOnly: false })
  const st = profileBlocks(sheet, profile, vocab, { stOnly: true }).slice(pub.length)
  const pages = [['Book Profile', blocksToHtml(pub) || '<p></p>', null], ['Storyteller Utility', blocksToHtml(st) || '<p></p>', { default: NONE }]]
  const updates = []
  const creates = []
  for (const [name, content, ownership] of pages) {
    const page = journal.pages.find(p => p.name === name)
    if (page) updates.push({ _id: page.id, 'text.content': content })
    else creates.push({ name, type: 'text', text: { format: htmlFormat(), content }, ...(ownership ? { ownership } : {}), flags: { [MODULE_ID]: { revised: true } } })
  }
  if (updates.length) await journal.updateEmbeddedDocuments('JournalEntryPage', updates)
  if (creates.length) await journal.createEmbeddedDocuments('JournalEntryPage', creates)
  await journal.update({ name: sheet.name, [`flags.${MODULE_ID}.actorId`]: actor.id, [`flags.${MODULE_ID}.revisedAt`]: Date.now() })
}

/**
 * Save a revision onto the actor (and its journal). `take` is the set of ticked section ids; `sheet`
 * and `profile` are already combined (untaken sections hold their old values). Options:
 *  - rewriteNotes: replace the sheet's Biography and Appearance boxes with the profile's public text
 *    (off: they stay as they are; the GM-only notes always get the new profile);
 *  - makeJournal: write a Forge Lore journal when the character has none yet.
 * Returns { actor, journal, snapshot }.
 */
export async function saveRevision (actor, info, { sheet, profile, spec, take, vocab, note = '', mode = '', rewriteNotes = true, makeJournal = true, model = '' }) {
  const before = await snapshot(actor, info.journal, { note, mode })
  const current = actor.system?.toObject?.() ?? actor.system
  const forge = actor.flags?.[MODULE_ID] ?? {}
  let data
  if (info.kind === 'spc') {
    const resolved = await resolveSpcItems(spec)
    data = await buildActorData(spec, { vocab, resolved, prompt: forge.prompt ?? note, model, place: forge.place ?? '' })
  } else {
    const resolved = await resolveSheetItems(sheet)
    data = await buildProfileActor(sheet, profile, { vocab, resolved, prompt: forge.prompt ?? note, model, place: forge.place ?? '', tier: info.tier || 'notable' })
  }
  let system = keepTracks(zeroDropped(data.system, current), current)
  if (info.kind === 'spc') {
    const story = ['story', 'secrets', 'identity'].some(id => take.has(id))
    if (!story) for (const k of ['biography', 'appearance', 'privatenotes']) delete system[k]
  } else {
    if (!rewriteNotes) {
      delete system.biography
      delete system.appearance
    }
    if (!info.forgeMade && !empty(current?.privatenotes)) system.privatenotes = `${system.privatenotes}<h2>Earlier notes</h2>${current.privatenotes}`
  }
  const plan = itemPlan(Array.from(actor.items), data.items, take, info.kind)
  const ownFlags = data.flags?.[MODULE_ID] ?? {}
  const flags = info.kind === 'spc'
    ? { spec, kind: 'spc', revisedAt: Date.now(), ...(forge.generated ? {} : { madeByHand: true }) }
    : { sheet, profile, kind: 'profile', charType: sheet.charType, tier: ownFlags.tier ?? info.tier ?? 'notable', revisedAt: Date.now(), ...(forge.generated ? {} : { madeByHand: true }) }
  const update = { system, [`flags.${MODULE_ID}`]: flags }
  if (take.has('name')) {
    update.name = data.name
    update['prototypeToken.name'] = data.prototypeToken?.name ?? data.name
  }
  if (plan.del.length) await actor.deleteEmbeddedDocuments('Item', plan.del)
  // stored objects merge on update, so the old ones go first (a dropped skill would otherwise linger in them)
  await actor.update({ [`flags.${MODULE_ID}.-=sheet`]: null, [`flags.${MODULE_ID}.-=profile`]: null, [`flags.${MODULE_ID}.-=spec`]: null })
  await actor.update(update)
  if (plan.update.length) await actor.updateEmbeddedDocuments('Item', plan.update)
  if (plan.create.length) await actor.createEmbeddedDocuments('Item', plan.create)
  // 0.66.0: new custom powers are also filed under Items › Forge Custom Powers › <Discipline>
  if (info.kind !== 'spc') await saveCustomPowers(plan.create, vocab)

  let journal = info.journal
  if (info.kind === 'sheet' && profile) {
    if (journal) await writeJournal(journal, sheet, profile, vocab, actor)
    else if (makeJournal) {
      const { profileJournalData } = await import('./build-profile.js')
      const folder = await ensureFolder('JournalEntry', 'Forge Lore', '#7a5a14')
      journal = await JournalEntry.create(profileJournalData(sheet, profile, vocab, { folder, prompt: forge.prompt ?? note, model, place: forge.place ?? '', actorId: actor.id }))
      await before.setFlag(MODULE_ID, 'createdJournalId', journal.id)
    }
  }
  return { actor, journal, snapshot: before }
}
