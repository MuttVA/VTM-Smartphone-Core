/**
 * VtM Chronicle Suite — Forge: importing a coterie into the world (0.63.0)
 *
 * Carries out a coterie file (coterie-plan.js reads it): the Coteries-module
 * group with its Domain & Politics, member roles and who can see it; the
 * Register record; the Forge Lore journal (word for word, secrets on a hidden
 * page); a Chronicle Memory section; members placed in the group (existing
 * actors matched by name, the rest made as light characters with no stats);
 * the group's haven in Airbnb; each member's phone block. GM only.
 *
 * Everything made is kept on the Register journal (flag coterieImports) so
 * Undo takes the whole import back out, and leaves alone what was there
 * before it. Nothing here texts, rings or notifies a player.
 */

import { MODULE_ID, chat, extractJson } from './ai.js'
import { ensureFolder } from './build-item.js'
import { createLoreJournal, domainForCoteries } from './build-lore.js'
import { addSection, updateSection, removeSection, findJournal } from './memory.js'
import { saveOrg, getOrgs, getOrg, deleteOrg, ensureRegister, findRegister } from './register-world.js'
import { claims } from './register.js'
import { applyPhone, undoPhone } from './phone-world.js'
import { matchMembers, loreSpecOf, orgOf, memoryTextOf, lightActorData, SORT_SYSTEM, sortRequest, readCoterieFile } from './coterie-plan.js'

const COTERIES = 'vtm-chronicle-coteries'
const FLAG = 'coterieImports'
const lower = s => String(s ?? '').toLowerCase().trim()
const coteriesApi = () => (game.modules.get(COTERIES)?.active ? game.coteries ?? null : null)

/** The people a member can be matched to: every actor but groups and those kept out of the chronicle. */
export const worldPeople = () => (game.actors?.contents ?? []).filter(a => a.type !== 'group' && !a.flags?.['vtm-chronicle-core']?.keptOut).map(a => ({ id: a.id, name: a.name, type: a.type, pc: a.hasPlayerOwner }))

export const findCoterie = name => (coteriesApi()?.getAllCoteries?.() ?? []).find(c => lower(c.name) === lower(name)) ?? null
export const findOrg = plan => getOrgs().find(o => claims(o, plan.name) || plan.aliases.some(a => claims(o, a))) ?? null

/** What the preview needs: { rows, coterie, org }. */
export function previewOf (plan) {
  return { rows: matchMembers(plan, worldPeople()), coterie: findCoterie(plan.name), org: findOrg(plan) }
}

/** Every import kept for Undo, newest first. */
export const getImports = () => [...(findRegister()?.getFlag(MODULE_ID, FLAG) ?? [])].sort((a, b) => b.at - a.at)

async function keep (record) {
  const j = await ensureRegister()
  const all = (j.getFlag(MODULE_ID, FLAG) ?? []).filter(r => r.id !== record.id)
  await j.setFlag(MODULE_ID, FLAG, [...all, record])
}

async function forget (id) {
  const j = findRegister()
  if (!j) return
  await j.setFlag(MODULE_ID, FLAG, (j.getFlag(MODULE_ID, FLAG) ?? []).filter(r => r.id !== id))
}

/** Only the Domain & Politics fields that are empty now (a coterie the Storyteller already has). */
function fillEmpty (current, next) {
  const out = {}
  for (const [k, v] of Object.entries(next)) {
    const have = current?.[k]
    const empty = Array.isArray(have) ? !have.length : !have
    if (empty && (Array.isArray(v) ? v.length : v)) out[k] = v
  }
  return out
}

/**
 * Bring the coterie in. Returns { lines: [{ ok, text }], record }. Stops on nothing but a missing
 * Coteries module; any one part that fails is reported and the rest still happens.
 */
export async function importCoterie (plan, { onStep } = {}) {
  if (!game.user.isGM) throw new Error('Only the Storyteller can import a coterie.')
  const cot = coteriesApi()
  if (!cot?.createCoterie || !cot?.addMember) throw new Error('Turn on the Coteries module (and reload) to import a coterie.')
  const lines = []
  const say = (ok, text) => lines.push({ ok, text })
  const step = t => { try { onStep?.(t) } catch {} }
  const made = { coterieId: '', coterieNew: false, domainBefore: null, rolesBefore: null, orgId: '', orgNew: false, orgBefore: null, journalId: '', memoryId: '', folderId: '', created: [], joined: [], phones: [], havenOn: '' }
  const record = { id: foundry.utils.randomID(), name: plan.name, at: Date.now(), made }

  // ---- the group
  step('Making the group…')
  let group = findCoterie(plan.name)
  if (group) {
    made.domainBefore = foundry.utils.deepClone(cot.getDomain?.(group.id) ?? {})
    if (plan.domain) {
      const patch = fillEmpty(made.domainBefore, domainForCoteries(plan.domain))
      if (Object.keys(patch).length) await cot.updateDomain(group.id, patch)
    }
    say(true, `Using the ${plan.type} "${group.name}" you already had.`)
  } else {
    group = await cot.createCoterie(plan.name, plan.type)
    made.coterieNew = true
    if (plan.domain) await cot.updateDomain(group.id, domainForCoteries(plan.domain))
    say(true, `Made the ${plan.type} "${group.name}"${plan.domain ? ' with its Domain & Politics' : ''}.`)
  }
  made.coterieId = group.id
  await keep(record) // kept early, so a half-finished import can still be undone

  // ---- members
  step('Placing the members…')
  const rows = matchMembers(plan, worldPeople())
  const ids = {}
  const newOnes = rows.filter(r => !r.actorId)
  if (newOnes.length) made.folderId = await ensureFolder('Actor', plan.name, '#7a1f2b')
  for (const r of rows) {
    let actor = r.actorId ? game.actors.get(r.actorId) : null
    if (!actor) {
      try {
        const data = lightActorData(r.member, { coterieName: plan.name, moduleId: MODULE_ID })
        if (!data.img) data.img = 'icons/svg/mystery-man.svg'
        actor = await Actor.create({ ...data, folder: made.folderId })
        made.created.push(actor.id)
        say(true, `${actor.name}: new light character${r.member.role ? `, ${r.member.role}` : ''}.${r.note ? ` ${r.note}` : ''}`)
      } catch (err) {
        console.error(`${MODULE_ID} | coterie import: ${r.member.name}`, err)
        say(false, `${r.member.name} couldn't be made (${err.message}).`)
        continue
      }
    } else say(true, `${actor.name}: already in the world, placed in the group.`)
    ids[lower(r.member.name)] = actor.id
    if (!(group.system?.members ?? []).includes(actor.uuid)) {
      if (await cot.addMember(group.id, actor.uuid)) made.joined.push(actor.uuid)
      group = game.actors.get(group.id)
    }
  }
  await keep(record)

  // ---- member roles, shown in Coteries
  const roles = rows.filter(r => r.member.role && ids[lower(r.member.name)]).map(r => ({ uuid: game.actors.get(ids[lower(r.member.name)])?.uuid, role: r.member.role })).filter(x => x.uuid)
  if (roles.length) {
    const before = group.getFlag(COTERIES, 'roles') ?? []
    made.rolesBefore = before
    await group.setFlag(COTERIES, 'roles', [...before.filter(x => !roles.some(r => r.uuid === x.uuid)), ...roles])
  }

  // ---- who can see it
  if (plan.seenBy !== 'gm' && made.coterieNew && cot.setVisibility) {
    const players = game.users.filter(u => !u.isGM)
    const memberActors = Object.values(ids).map(id => game.actors.get(id)).filter(Boolean)
    let n = 0
    for (const u of players) {
      const owns = memberActors.some(a => a.testUserPermission?.(u, 'OWNER'))
      if (owns) { await cot.setVisibility(group.id, u.id, 'member'); n++ } else if (plan.seenBy === 'everyone') { await cot.setVisibility(group.id, u.id, 'known'); n++ }
    }
    say(true, n ? `${n} player${n === 1 ? '' : 's'} can see the group in Coteries.` : 'No player owns a member yet, so only you see the group. Set who can see it in Coteries.')
  }

  // ---- the Register
  step('Writing the Register record…')
  try {
    const next = orgOf(plan, ids)
    const old = findOrg(plan)
    if (old) {
      made.orgBefore = { ...old }
      const merged = { ...old }
      for (const [k, v] of Object.entries(next)) {
        if (k === 'id' || k === 'name') continue
        if (k === 'members') merged.members = [...new Set([...old.members, ...v])]
        else if (k === 'ranks') merged.ranks = { ...old.ranks, ...v }
        else if (k === 'aliases' || k === 'places' || k === 'holdings') merged[k] = [...new Set([...old[k], ...v])]
        else if (k === 'ties') merged.ties = [...old.ties, ...v.filter(t => !old.ties.some(o => lower(o.name) === lower(t.name)))]
        else if (k === 'clock') { if (v.label) merged.clock = v }
        else if (k === 'standing') { if (plan.standing) merged.standing = v }
        else if (k === 'category' || k === 'source') continue
        else if (v) merged[k] = v
      }
      const o = await saveOrg(merged)
      made.orgId = o.id
      say(true, `Updated "${o.name}" in the Register.`)
    } else {
      const o = await saveOrg(next)
      made.orgId = o.id
      made.orgNew = true
      say(true, `Added "${o.name}" to the Register.`)
    }
  } catch (err) {
    console.error(`${MODULE_ID} | coterie import: Register`, err)
    say(false, `The Register record failed (${err.message}).`)
  }
  await keep(record)

  // ---- the journal and Memory
  step('Writing the journal and Memory…')
  try {
    const j = await createLoreJournal(loreSpecOf(plan), { prompt: 'Imported from a coterie file', model: '', place: plan.domain?.territoryName ?? '' })
    await j.setFlag(MODULE_ID, 'savedToMemory', true)
    made.journalId = j.id
    say(true, `Journal "${j.name}" in the Forge Lore folder (GM only).`)
  } catch (err) {
    console.error(`${MODULE_ID} | coterie import: journal`, err)
    say(false, `The journal failed (${err.message}).`)
  }
  try {
    const page = await addSection(`Coterie: ${plan.name}`)
    await updateSection(page.id, { text: memoryTextOf(plan) })
    made.memoryId = page.id
    say(true, `Chronicle Memory section "Coterie: ${plan.name}" added.`)
  } catch (err) {
    console.error(`${MODULE_ID} | coterie import: memory`, err)
    say(false, `The Memory section failed (${err.message}).`)
  }
  await keep(record)

  // ---- the haven, held by the group
  if (plan.haven) {
    step('Setting up the haven…')
    try {
      const res = await applyPhone(group, { airbnb: [{ ...plan.haven.place, livesHere: false }] })
      for (const l of res.lines) say(l.ok, l.text)
      const st = group.getFlag(MODULE_ID, 'phone')
      const prop = Object.values(st?.made?.airbnb ?? {})[0]
      if (prop) {
        made.havenOn = group.id
        const sleepers = plan.haven.livesHere === true ? Object.values(ids) : Array.isArray(plan.haven.livesHere) ? plan.haven.livesHere.map(n => ids[lower(n)] ?? worldPeople().find(p => lower(p.name) === lower(n))?.id).filter(Boolean) : []
        const hold = game.modules.get('vtm-chronicle-phone-holdings')?.api
        if (sleepers.length && hold?.setHaven) {
          await hold.setHaven(prop.propId, { sleepers })
          say(true, `${sleepers.length} member${sleepers.length === 1 ? '' : 's'} sleep at ${plan.haven.place.name}.`)
        }
      }
    } catch (err) {
      console.error(`${MODULE_ID} | coterie import: haven`, err)
      say(false, `The haven couldn't be set up (${err.message}).`)
    }
    await keep(record)
  }

  // ---- each member's phone block
  const phoned = rows.filter(r => r.member.phone && ids[lower(r.member.name)])
  if (phoned.length) step('Setting up phones…')
  for (const r of phoned) {
    const actor = game.actors.get(ids[lower(r.member.name)])
    try {
      const res = await applyPhone(actor, r.member.phone, { coterieId: group.id })
      made.phones.push(actor.id)
      for (const l of res.lines) say(l.ok, `${actor.name}: ${l.text}`)
    } catch (err) {
      console.error(`${MODULE_ID} | coterie import: phone for ${actor?.name}`, err)
      say(false, `${actor?.name ?? r.member.name}: phone setup failed (${err.message}).`)
    }
  }
  record.lines = lines.map(l => `${l.ok ? '' : '✗ '}${l.text}`).slice(0, 80)
  await keep(record)
  return { lines, record }
}

/** Take an import back out. Returns the lines of what was undone. */
export async function undoImport (id) {
  if (!game.user.isGM) throw new Error('Only the Storyteller can undo an import.')
  const rec = getImports().find(r => r.id === id)
  if (!rec) return []
  const m = rec.made
  const out = []
  const cot = coteriesApi()
  for (const aid of m.phones ?? []) { const a = game.actors.get(aid); if (a) { await undoPhone(a); } }
  if (m.phones?.length) out.push(`phone setup taken back for ${m.phones.length}`)
  if (m.havenOn) { const g = game.actors.get(m.havenOn); if (g) { await undoPhone(g); out.push('the haven taken back from Airbnb') } }
  if (m.memoryId && findJournal()?.pages.get(m.memoryId)) { await removeSection(m.memoryId); out.push('the Memory section removed') }
  if (m.journalId) { const j = game.journal.get(m.journalId); if (j) { await j.delete(); out.push('the journal deleted') } }
  if (m.orgId && getOrg(m.orgId)) {
    if (m.orgNew) { await deleteOrg(m.orgId); out.push('the Register record removed') } else if (m.orgBefore) { await saveOrg({ ...m.orgBefore, id: m.orgId }); out.push('the Register record put back as it was') }
  }
  const group = m.coterieId ? game.actors.get(m.coterieId) : null
  if (group && cot) {
    for (const uuid of m.joined ?? []) await cot.removeMember?.(group.id, uuid)
    if (m.coterieNew) { await group.delete(); out.push('the group deleted') } else {
      if (m.rolesBefore) await group.setFlag(COTERIES, 'roles', m.rolesBefore)
      if (m.domainBefore && cot.updateDomain) await cot.updateDomain(group.id, m.domainBefore)
      if (m.joined?.length) out.push(`${m.joined.length} member${m.joined.length === 1 ? '' : 's'} taken out of the group`)
    }
  }
  let n = 0
  for (const aid of m.created ?? []) { const a = game.actors.get(aid); if (a) { await a.delete(); n++ } }
  if (n) out.push(`${n} light character${n === 1 ? '' : 's'} deleted`)
  const folder = m.folderId ? game.folders.get(m.folderId) : null
  if (folder && !folder.contents?.length && !folder.children?.length) await folder.delete()
  await forget(id)
  return out
}

/** Sort a pasted write-up into a coterie file with the AI (the Storyteller's wording kept). Returns readCoterieFile's result. */
export async function sortWriteUp (text) {
  const messages = [{ role: 'system', content: SORT_SYSTEM }, { role: 'user', content: sortRequest(text) }]
  const reply = await chat(messages, { area: 'forge.register', temperature: 0.1, usePreset: false, motifs: false })
  const json = extractJson(reply)
  return { json, ...readCoterieFile(json) }
}
