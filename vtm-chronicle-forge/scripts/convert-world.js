/**
 * VtM Chronicle Suite — Forge: turn a Quick SPC into a full character (0.53.0)
 *
 * A Quick SPC is wod5e's "spc" actor type; a full profile is a vampire, ghoul, mortal (...) actor,
 * and Foundry never lets an actor change type. So the Profile tab writes a NEW actor from the SPC,
 * and this moves everything the suite tied to the old one over to it:
 *  - the old actor's own flags (phone number, Twitter account, cast place and stance...), its
 *    ownership, coterie group and token look, and any item another suite module put on its sheet
 *    (Holdings merits, say), kept under the same ids;
 *  - every world setting of the suite's modules (Maps' SPC dots, Holdings owners, Bank, Dead Drop,
 *    Calls...), every user's suite flags, and the suite flags of every journal, actor and item:
 *    any value (or key) that is the old actor's id or uuid now names the new one;
 *  - journal text links (@UUID[Actor.old]), coterie member lists, and tokens on scenes.
 * The old SPC is not deleted: it is renamed "(converted)", hidden from the cast and moved to a
 * "Converted SPCs" folder, so nothing is lost if something was missed.
 */

import { MODULE_ID } from './ai.js'
import { spcRawFromActor, notesFromActor } from './revise.js'
import { normalizeSpc } from './spec-spc.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const SUITE = k => k.startsWith('vtm-chronicle-') || k.startsWith('minds-theater')
// Forge flags that describe the old SPC itself, never carried over
const FORGE_OWN = new Set(['generated', 'kind', 'spec', 'sheet', 'profile', 'prompt', 'model', 'at', 'place', 'tier', 'charType', 'spcType', 'blueprint', 'convertedTo', 'convertedFrom'])

/**
 * A copy of `value` with every string that is `oldId` (or holds "Actor.oldId") pointing at the new
 * actor instead, object keys included. Returns { value, changed }. Pure.
 */
export function rewriteIds (value, oldId, newId) {
  if (!oldId || !newId || oldId === newId) return { value, changed: false }
  let changed = false
  const uuidOld = `Actor.${oldId}`
  const uuidNew = `Actor.${newId}`
  const walk = v => {
    if (typeof v === 'string') {
      if (v === oldId) { changed = true; return newId }
      if (v.includes(uuidOld)) { changed = true; return v.split(uuidOld).join(uuidNew) }
      return v
    }
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') {
      const out = {}
      for (const [k, x] of Object.entries(v)) {
        const key = k === oldId ? (changed = true, newId) : k
        out[key] = walk(x)
      }
      return out
    }
    return v
  }
  const out = walk(value)
  return { value: changed ? out : value, changed }
}

/** The suite's flag scopes of a document's flags, rewritten: { patch, scopes } ({} when nothing changed). Pure. */
export function rewriteFlags (flags, oldId, newId) {
  const patch = {}
  const scopes = []
  for (const [scope, data] of Object.entries(flags ?? {})) {
    if (!SUITE(scope)) continue
    const r = rewriteIds(data, oldId, newId)
    if (r.changed) { patch[scope] = r.value; scopes.push(scope) }
  }
  return { patch, scopes }
}

/** What carries over from the old actor's own flags to the new one. Pure. */
export function carriedFlags (oldFlags = {}, newFlags = {}) {
  const out = {}
  for (const [scope, data] of Object.entries(oldFlags ?? {})) {
    if (!data || typeof data !== 'object') continue
    if (scope === MODULE_ID) {
      const keep = Object.fromEntries(Object.entries(data).filter(([k]) => !FORGE_OWN.has(k) && !(k in (newFlags[MODULE_ID] ?? {}))))
      if (Object.keys(keep).length) out[scope] = keep
    } else if (!(scope in (newFlags ?? {}))) out[scope] = data
    else out[scope] = { ...data, ...newFlags[scope] }
  }
  return out
}

/**
 * The Profile tab's request for a conversion: the SPC as it stands, to be rebuilt as a full
 * character that is unmistakably the same person. Pure.
 */
export function conversionRequest (spc, notes = '', journal = '') {
  const json = JSON.stringify(spc)
  return [
    `CONVERSION: turn this existing Quick SPC, ${spc.name}, into a full character with a complete sheet and book profile. They are already in play, so they must stay unmistakably the same person.`,
    `Keep exactly: their name, kind (${spc.spcType}${spc.vampire?.clan ? `, ${spc.vampire.clan}` : ''}${spc.vampire?.generation ? `, Generation ${spc.vampire.generation}` : ''}), concept, role, looks, personality, history, every relationship and every secret below, and every Discipline they have at the same dots, with the same powers. Their traits and specialties become Merits, Flaws, Backgrounds or specialties that say the same thing.`,
    `Their dice pools become Attributes and Skills: an exceptional pool of N should come from an Attribute + Skill adding up to about N, and the physical / social / mental pools set how strong each Attribute group is. Health and Willpower should come out close to what they have now. Fill in everything a Quick SPC leaves out (Predator type, Convictions, Touchstones, Ambition, Desire, the rest of the Skills) to fit who they already are, never against it.`,
    `The SPC as it is now:\n${json}`,
    notes ? `What is written on their sheet now:\n${notes}` : '',
    journal ? `Their journal:\n${journal.slice(0, 6000)}` : ''
  ].filter(Boolean).join('\n\n')
}

/** The Profile tab's character type for an SPC kind. Pure. */
export function charTypeForSpc (spc) {
  if (spc.spcType === 'vampire') return /thin/i.test(spc.vampire?.clan ?? '') ? 'thinblood' : 'vampire'
  return ['ghoul', 'mortal', 'hunter', 'werewolf'].includes(spc.spcType) ? spc.spcType : 'mortal'
}

// ------------------------------------------------------------------ the world

/** What the Profile tab needs to start a conversion: { request, charType, img, name }. */
export function conversionStart (actor, vocab) {
  if (actor?.type !== 'spc') throw new Error(`${actor?.name ?? 'That actor'} is not a Quick SPC.`)
  const data = actor.toObject()
  const stored = data.flags?.[MODULE_ID]?.spec
  const live = normalizeSpc(spcRawFromActor(data), vocab, { spcType: data.system?.spcType })
  const spc = stored ? { ...normalizeSpc(stored, vocab, { spcType: data.system?.spcType ?? stored.spcType }), name: actor.name, standardPools: live.standardPools, health: live.health, willpower: live.willpower } : live
  delete spc.warnings
  const j = game.journal.find(x => x.getFlag(MODULE_ID, 'actorId') === actor.id) ?? game.journal.find(x => x.getFlag(MODULE_ID, 'kind') === 'profile' && x.name === actor.name)
  const journal = j ? j.pages.contents.filter(p => p.type === 'text').map(p => String(p.text?.content ?? '').replace(/<[^>]+>/g, ' ')).join('\n').replace(/[ \t]+/g, ' ').trim() : ''
  return { request: conversionRequest(spc, notesFromActor(data), journal), charType: charTypeForSpc(spc), img: actor.img, name: actor.name }
}

async function convertedFolder () {
  return game.folders.find(f => f.type === 'Actor' && f.getFlag(MODULE_ID, 'converted')) ??
    Folder.create({ name: 'Converted SPCs', type: 'Actor', color: '#555555', flags: { [MODULE_ID]: { converted: true } } })
}

/**
 * Move everything the suite tied to `oldActor` over to `newActor`, then retire the old one.
 * Returns a list of what moved, for the Storyteller.
 */
export async function moveActorLinks (oldActor, newActor) {
  const oldId = oldActor.id
  const newId = newActor.id
  const report = []
  const note = (n, what) => { if (n) report.push(`${n} ${what}`) }
  const safe = async (what, fn) => { try { await fn() } catch (err) { console.warn(`${MODULE_ID} | converting: ${what}`, err); report.push(`could not move ${what} (see the console)`) } }

  // 1. the old actor's own flags, ownership, coterie, token look, and other modules' sheet items
  await safe('the actor\'s own data', async () => {
    const old = oldActor.toObject()
    const carried = carriedFlags(old.flags, newActor.toObject().flags)
    const flags = {}
    for (const [scope, data] of Object.entries(carried)) flags[scope] = rewriteIds(data, oldId, newId).value
    const update = { flags, ownership: old.ownership }
    if (old.system?.group) update['system.group'] = old.system.group
    const t = old.prototypeToken ?? {}
    update.prototypeToken = { name: t.name || newActor.name, ...(t.texture?.src ? { texture: { src: t.texture.src } } : {}), ...(t.disposition != null ? { disposition: t.disposition } : {}) }
    await newActor.update(update)
    const items = old.items.filter(i => Object.keys(i.flags ?? {}).some(k => SUITE(k) && k !== MODULE_ID) && !newActor.items.get(i._id))
    if (items.length) await newActor.createEmbeddedDocuments('Item', items, { keepId: true })
    note(items.length, `sheet item${items.length === 1 ? '' : 's'} from other modules`)
  })

  // 2. world settings of the suite's modules
  await safe('module settings', async () => {
    let n = 0
    for (const s of game.settings.settings.values()) {
      if (s.scope !== 'world' || !SUITE(s.namespace)) continue
      let v
      try { v = game.settings.get(s.namespace, s.key) } catch { continue }
      if (v == null || typeof v !== 'object') {
        if (v === oldId) { await game.settings.set(s.namespace, s.key, newId); n++ }
        continue
      }
      const plain = typeof v.toObject === 'function' ? v.toObject() : JSON.parse(JSON.stringify(v))
      const r = rewriteIds(plain, oldId, newId)
      if (r.changed) { await game.settings.set(s.namespace, s.key, r.value); n++ }
    }
    note(n, `module record${n === 1 ? '' : 's'} (maps, properties, bank, jobs, calls...)`)
  })

  // 3. users' suite flags
  await safe('player settings', async () => {
    let n = 0
    for (const u of game.users) {
      const { patch } = rewriteFlags(u.toObject().flags, oldId, newId)
      if (Object.keys(patch).length) { await u.update({ flags: patch }); n++ }
    }
    note(n, `user${n === 1 ? '' : 's'}' saved links`)
  })

  // 4. journals: suite flags and text links
  await safe('journals', async () => {
    let n = 0
    for (const j of game.journal) {
      const data = j.toObject()
      const { patch } = rewriteFlags(data.flags, oldId, newId)
      const pages = data.pages.filter(p => String(p.text?.content ?? '').includes(`Actor.${oldId}`)).map(p => ({ _id: p._id, 'text.content': p.text.content.split(`Actor.${oldId}`).join(`Actor.${newId}`) }))
      if (Object.keys(patch).length) await j.update({ flags: patch })
      if (pages.length) await j.updateEmbeddedDocuments('JournalEntryPage', pages)
      if (Object.keys(patch).length || pages.length) n++
    }
    note(n, `journal${n === 1 ? '' : 's'}`)
  })

  // 5. other actors (coterie member lists, their suite flags) and world items
  await safe('other characters and coteries', async () => {
    let n = 0
    for (const a of chronicleActors()) {
      if (a.id === oldId || a.id === newId) continue
      const data = a.toObject()
      const update = {}
      const { patch } = rewriteFlags(data.flags, oldId, newId)
      if (Object.keys(patch).length) update.flags = patch
      const members = data.system?.members
      if (Array.isArray(members) && members.some(m => m === oldId || String(m).includes(`Actor.${oldId}`))) {
        update['system.members'] = rewriteIds(members, oldId, newId).value
      }
      if (Object.keys(update).length) { await a.update(update); n++ }
    }
    for (const i of game.items) {
      const { patch } = rewriteFlags(i.toObject().flags, oldId, newId)
      if (Object.keys(patch).length) { await i.update({ flags: patch }); n++ }
    }
    note(n, `other character${n === 1 ? '' : 's'}, coteries or items`)
  })

  // 6. tokens on scenes
  await safe('tokens', async () => {
    let n = 0
    for (const scene of game.scenes) {
      const ups = scene.tokens.filter(t => t.actorId === oldId).map(t => ({ _id: t.id, actorId: newId, name: t.name === oldActor.name ? newActor.name : t.name }))
      if (ups.length) { await scene.updateEmbeddedDocuments('Token', ups); n += ups.length }
    }
    note(n, `token${n === 1 ? '' : 's'} on scenes`)
  })

  // 7. retire the old SPC (kept, not deleted)
  await safe('the old SPC', async () => {
    const folder = await convertedFolder()
    await oldActor.update({ name: `${oldActor.name} (converted)`, folder: folder.id, [`flags.${MODULE_ID}.castHidden`]: true, [`flags.${MODULE_ID}.convertedTo`]: newId })
    await newActor.setFlag(MODULE_ID, 'convertedFrom', oldId)
  })
  return report
}
