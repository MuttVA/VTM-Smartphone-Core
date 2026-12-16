/**
 * VtM Chronicle Suite — Co-Storyteller: applying a card
 *
 * The only place the Co-Storyteller writes to the chronicle, and only when the
 * Storyteller presses Apply. Each card updates what already exists (matched by
 * id or name) instead of making a duplicate, through the Forge's own savers,
 * so the Register pages, threads page and Cast journal stay in step.
 * Returns a short line saying what was done.
 */

import { getSections, addSection, updateSection, removeSection, getThreads, saveThreads, normalizeThread, getOrgs, saveOrg, deleteOrg, normalizeOrg, claims, getBoons, saveBoons, personNoteHtml, forgeApi, normalizeLore, condenseLore, loreToHtml, loreGmHtml, createLoreJournal } from './forge-bridge.js'
import { putEntry, markPorted, getBoard, saveBoard } from './board-world.js'
import { lineKey, mergeLine, portPlan, normalizeEntry } from './board.js'
import { cardProblem, normalizeData } from './cards.js'
import { findActor } from './tools.js'
import { MODULE_ID } from './store.js'
import { sendPhone, sendPost, dropPin, pickPortrait } from './suite.js'
import { applySheet, applyProfile, applyAccount, applyListing, applyContact, applySettle, applyHeat, applyMoney, applyEvent, applyTime, applyWeather, applyGrant, applyBill, applyDm, applyScene, applyPicture, applySession, applyEdit, applyRemove, undoMade, autoFacts } from './reach-world.js'
import { autoOK } from './reach.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const lc = s => String(s ?? '').toLowerCase().trim()
const MARKDOWN = () => globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2

async function applyMemory (d) {
  const s = getSections().find(x => lc(x.title) === lc(d.title))
  if (s && d.mode === 'append' && lineKey(d.text) && !d.text.includes('\n')) {
    await updateSection(s.id, { text: mergeLine(s.text, d.text) })
    return `updated "${s.title}"`
  }
  if (s && d.mode !== 'new') {
    await updateSection(s.id, { text: d.mode === 'replace' ? d.text : `${s.text.trim()}\n\n${d.text}`.trim() })
    return d.mode === 'replace' ? `replaced "${s.title}"` : `added to "${s.title}"`
  }
  const page = await addSection(s ? `${d.title} (2)` : d.title)
  await updateSection(page.id, { text: d.text })
  return `new section "${page.name ?? d.title}"`
}

async function applyThread (d) {
  const list = getThreads()
  const now = Date.now()
  const i = d.id ? list.findIndex(t => t.id === d.id) : list.findIndex(t => lc(t.title) === lc(d.title))
  const t = normalizeThread({ ...d, source: 'Co-Storyteller', updated: now })
  if (i >= 0) {
    list[i] = { ...list[i], ...t, detail: d.detail || list[i].detail, ties: d.ties.length ? d.ties : list[i].ties, id: list[i].id, at: list[i].at, source: list[i].source || t.source }
    await saveThreads(list)
    return `updated "${list[i].title}"`
  }
  await saveThreads([...list, { ...t, at: now }])
  return `new thread "${t.title}"`
}

async function applyOrg (d) {
  const o = (d.id && getOrgs().find(x => x.id === d.id)) || getOrgs().find(x => claims(x, d.name))
  const set = {}
  for (const k of ['category', 'kindLine', 'wants', 'face', 'secrets']) if (d[k]) set[k] = d[k]
  if (o) {
    const next = { ...o, ...set }
    if (d.clockLabel && d.clockLabel !== o.clock.label) next.clock = { ...o.clock, label: d.clockLabel, filled: 0 }
    if (d.standing) next.standing = Math.max(-3, Math.min(3, (o.standing ?? 0) + d.standing))
    if (d.notes) next.notes = `${o.notes ? `${o.notes}\n\n` : ''}${d.notes}`
    await saveOrg({ ...next, id: o.id })
    return `updated "${o.name}" in the Register`
  }
  await saveOrg(normalizeOrg({ name: d.name, ...set, notes: d.notes, standing: d.standing, clock: d.clockLabel ? { label: d.clockLabel, size: 6, filled: 0 } : undefined, source: 'the Co-Storyteller' }))
  return `added "${d.name}" to the Register`
}

async function applyBoon (d) {
  const list = getBoons()
  const same = b => lc(b.debtor) === lc(d.debtor) && lc(b.creditor) === lc(d.creditor) && (b.status === 'owed' || b.status === 'called')
  const i = d.id ? list.findIndex(b => b.id === d.id) : list.findIndex(same)
  if (i >= 0 && d.status !== 'owed') {
    list[i] = { ...list[i], status: d.status, note: d.note || list[i].note }
    await saveBoons(list)
    return `marked ${list[i].debtor}'s boon to ${list[i].creditor} as ${d.status}`
  }
  await saveBoons([...list, { ...d, id: '', at: Date.now() }])
  return `added to the boons ledger`
}

async function applyPerson (d) {
  const a = findActor(d.name)
  if (!a) throw new Error(`No character called "${d.name}". Fix the name and apply again.`)
  await a.update({ 'system.privatenotes': `${a.system?.privatenotes ?? ''}${personNoteHtml('Co-Storyteller', d.note)}` })
  return `added to ${a.name}'s GM notes`
}

async function applyNpc (d, card) {
  const api = forgeApi()
  if (!api?.quickSpc) throw new Error('This needs Forge 0.35.0 or later (its quickSpc).')
  // 1.2.0: made on its own (no window opens, and no public account unless one was asked for)
  const auto = !!card?.autoRun
  const social = auto && !d.social ? 'none' : d.social
  const { actor, copies } = await api.quickSpc({ request: d.request, spcType: d.spcType, tier: d.tier, stance: d.stance, place: d.place, depth: 'detailed', ...(social ? { nightfeed: { mode: social } } : {}) })
  if (!actor) throw new Error('The Forge made no character.')
  if (card) card.made = { kind: 'actors', ids: [actor.id, ...(copies ?? []).map(c => c.id)].filter(Boolean) }
  // 0.8: a face from the portraits drawer (the sheet is already made, so a closed drawer just leaves the Forge's art)
  let face = ''
  if (d.portrait === 'pick' && !auto) { try { face = await pickPortrait(actor) } catch (err) { console.warn(`${MODULE_ID} | portrait`, err) } }
  return `made ${actor.name}${copies?.length ? ` and ${copies.length} copies` : ''}${face ? ` ${face}` : ''}`
}

async function applyJournal (d, card) {
  const pageName = d.page || d.journal
  let j = game.journal.find(x => lc(x.name) === lc(d.journal))
  if (!j) {
    j = await JournalEntry.create({ name: d.journal, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, pages: [{ name: pageName, type: 'text', text: { format: MARKDOWN(), markdown: d.text, content: '' } }] })
    if (card) card.made = { kind: 'journal', id: j.id }
    return `new journal "${j.name}" (GM only)`
  }
  const p = j.pages.find(x => lc(x.name) === lc(pageName))
  if (!p) {
    const [np] = await j.createEmbeddedDocuments('JournalEntryPage', [{ name: pageName, type: 'text', sort: Math.max(0, ...j.pages.contents.map(x => x.sort)) + 1000, text: { format: MARKDOWN(), markdown: d.text, content: '' } }])
    if (card && np) card.made = { kind: 'page', journalId: j.id, pageId: np.id }
    return `new page "${pageName}" in "${j.name}"`
  }
  if (card) card.made = { kind: 'pageText', journalId: j.id, pageId: p.id, text: foundry.utils.deepClone(p.text ?? {}) }
  const old = p.text?.format === MARKDOWN() || (!p.text?.content && p.text?.markdown) ? String(p.text.markdown ?? '') : null
  if (d.mode === 'append') {
    if (old !== null) await p.update({ text: { format: MARKDOWN(), markdown: `${old.trim()}\n\n${d.text}`, content: '' } })
    else await p.update({ 'text.content': `${p.text?.content ?? ''}${await foundry.applications.ux.TextEditor.implementation.enrichHTML(d.text.replace(/\n/g, '<br>'))}` })
    return `added to "${j.name} › ${p.name}"`
  }
  await p.update({ text: { format: MARKDOWN(), markdown: d.text, content: '' } })
  return `replaced "${j.name} › ${p.name}"`
}

const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

async function applyChat (d) {
  const body = d.text.split(/\n\s*\n/).map(p => `<p>${escapeHtml(p.replace(/^\s*>\s?/gm, '')).replace(/\n/g, '<br>')}</p>`).join('')
  const content = `<div class="vtm-cost-chat ${d.speaker ? 'is-spc' : 'is-narration'}">${body}</div>`
  let whisper = []
  if (d.to === 'gm') whisper = game.users.filter(u => u.isGM).map(u => u.id)
  if (d.to === 'player') {
    const n = lc(d.player)
    const user = game.users.find(u => lc(u.name) === n) ?? game.users.find(u => !u.isGM && u.character && lc(u.character.name).includes(n)) ?? game.users.find(u => !u.isGM && lc(u.name).includes(n))
    if (!user) throw new Error(`No player or character called "${d.player}".`)
    whisper = [user.id, ...game.users.filter(u => u.isGM).map(u => u.id)]
  }
  const speaker = d.speaker ? { alias: d.speaker } : { alias: game.i18n.localize(`${MODULE_ID}.Narrator`) }
  await ChatMessage.create({ content, speaker, whisper, flags: { [MODULE_ID]: { card: true } } })
  return d.to === 'everyone' ? 'posted to chat' : d.to === 'gm' ? 'whispered to the GM' : `whispered to ${d.player}`
}

async function applyBoard (d) {
  const { entry, created } = await putEntry({ ...d, id: d.id || undefined, source: 'the Co-Storyteller' })
  return `${created ? 'added to' : 'updated on'} the city board (${entry.name})`
}

/** A place as a Forge Lore journal (the same shape the Forge's Lore tab makes), updated in place when one has its name. */
async function applyPlace (d) {
  const spec = normalizeLore({ name: d.name, subtype: d.subtype, summary: d.summary, description: d.description, atmosphere: d.atmosphere, holder: d.holder, feeding: d.feeding, secrets: d.secrets }, 'location')
  const same = game.journal.find(j => j.getFlag('vtm-chronicle-forge', 'kind') === 'lore' && lc(j.getFlag('vtm-chronicle-forge', 'spec')?.name ?? j.name) === lc(d.name))
  let journal = same
  let what
  if (same) {
    const pages = same.pages.contents.slice().sort((a, b) => a.sort - b.sort)
    const main = pages.find(p => p.name !== 'GM Secrets') ?? pages[0]
    if (main) await main.update({ 'text.content': loreToHtml(spec) || '<p></p>' })
    const gm = pages.find(p => p.name === 'GM Secrets')
    const gmHtml = loreGmHtml(spec)
    if (gm && gmHtml) await gm.update({ 'text.content': gmHtml })
    else if (gmHtml) await same.createEmbeddedDocuments('JournalEntryPage', [{ name: 'GM Secrets', type: 'text', sort: 200000, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, text: { format: 1, content: gmHtml } }])
    await same.setFlag('vtm-chronicle-forge', 'spec', spec)
    what = `updated the Forge Lore journal "${same.name}"`
  } else {
    journal = await createLoreJournal(spec, { prompt: '(Co-Storyteller)', model: '', place: d.holder })
    what = `new Forge Lore journal "${journal.name}"`
  }
  if (d.memory === 'yes') {
    const title = `Location: ${spec.name}`
    const s = getSections().find(x => lc(x.title) === lc(title))
    const id = s?.id ?? (await addSection(title)).id
    await updateSection(id, { text: condenseLore(spec) })
    what += s ? ' and its Memory section' : ' and a Memory section'
  }
  return what
}

/** A job for Dead Drop (vtm-chronicle-phone-jobs 0.2+): saved there as a suggested draft for the Storyteller to send. */
async function applyJob (d, card) {
  const jobs = game.modules.get('vtm-chronicle-phone-jobs')
  if (!jobs?.active || typeof jobs.api?.suggest !== 'function') throw new Error('Dead Drop (the jobs app, 0.2 or later) is not active.')
  // 1.2.1: send a draft that already exists
  if (d.id) {
    const was = (jobs.api.jobs?.() ?? []).find(j => j.id === d.id)
    if (!was) throw new Error(`No Dead Drop job with id ${d.id}.`)
    const res = await jobs.api.offer(d.id)
    if (res?.status !== 'ok') throw new Error(`"${was.title}" could not be sent (it is ${was.status}${res?.reason === 'noone' ? ', and offered to no one' : ''}).`)
    return `sent "${was.title}" in Dead Drop`
  }
  const job = await jobs.api.suggest({ ...d, why: card?.why ?? '' })
  if (!job) throw new Error('Dead Drop could not save the job.')
  if (card) card.made = { kind: 'job', id: job.id }
  // 1.2.0: "send" offers it now (the Storyteller's click on this card was the approval)
  if (d.send === 'yes' && typeof jobs.api.offer === 'function') {
    const res = await jobs.api.offer(job.id)
    if (res?.status === 'ok' || res?.job) return `sent "${job.title}" in Dead Drop${job.offeredTo?.length ? '' : ' to the open board'}`
    return `saved "${job.title}" in Dead Drop, but it could not be sent: send it from Dispatch`
  }
  return `saved "${job.title}" in Dead Drop as a draft${job.offeredTo?.length ? '' : ' for the open board'}; send it from Dispatch`
}

const APPLY = { money: applyMoney, event: applyEvent, time: applyTime, weather: applyWeather, grant: applyGrant, bill: applyBill, dm: applyDm, scene: applyScene, picture: applyPicture, session: applySession, edit: (d, card) => applyEdit(d, card, { sections: getSections, update: updateSection }), remove: applyRemove, settle: applySettle, heat: applyHeat, sheet: applySheet, profile: applyProfile, account: applyAccount, listing: applyListing, contact: applyContact, phone: sendPhone, post: sendPost, pin: dropPin, job: applyJob, board: applyBoard, place: applyPlace, memory: applyMemory, thread: applyThread, org: applyOrg, boon: applyBoon, person: applyPerson, npc: applyNpc, journal: applyJournal, chat: applyChat }

/** Apply a card (its data already edited). Returns the result line; throws with a message the GM can act on. */
export async function applyCard (card) {
  if (!game.user.isGM) throw new Error('Only the Storyteller can apply cards.')
  const problem = cardProblem(card.type, card.data)
  if (problem) throw new Error(problem)
  const fn = APPLY[card.type]
  if (!fn) throw new Error('Unknown card.')
  const result = await fn(card.data, card)
  // A card made by "port to the Forge" marks its board entry as ported
  if (card.link?.boardId) await markPorted(card.link.boardId, { kind: card.type, ref: '', result })
  try { game.modules.get('vtm-chronicle-core')?.api?.wire?.emit?.('costoryteller.applied', { type: card.type, result }) } catch { /* the wire is optional */ }
  return result
}

// ------------------------------------------------------------------ 0.11: applied at once, with Undo

/**
 * 0.11 applied the notes-only cards at once. 1.2.0 (Vesper's full reach): everything behind the scenes applies the
 * moment it arrives, each with an Undo: Memory, GM notes, threads, the city board, the Register, boons, Lore places,
 * GM-only journals, new SPCs, SPC sheet edits, Dead Drop drafts, hidden Tinder profiles and hidden Airbnb listings.
 * Anything a player could see (texts, posts, chat, pins, a job offered, a live profile or listing, a Twitter account,
 * a contact, a player character's sheet) still waits for the Storyteller's click. reach.js autoOK decides.
 */
export const AUTO_TYPES = ['memory', 'person', 'thread', 'board', 'org', 'boon', 'place', 'journal', 'npc', 'job', 'sheet', 'profile', 'listing', 'pin', 'event']

/** Does this card apply at once? */
export function appliesAtOnce (card) {
  if (!AUTO_TYPES.includes(card.type)) return false
  let facts = {}
  try { facts = autoFacts(card) } catch { /* no Foundry */ }
  return autoOK(card.type, card.data, facts)
}

/** What Undo needs to put back, taken just before the card is applied. */
export function snapshotFor (card) {
  const d = card.data ?? {}
  switch (card.type) {
    case 'memory': {
      const s = getSections().find(x => lc(x.title) === lc(d.title))
      return s && d.mode !== 'new' ? { kind: 'section', id: s.id, text: s.text } : { kind: 'newSection', ids: getSections().map(x => x.id) }
    }
    case 'person': {
      const a = findActor(d.name)
      return a ? { kind: 'actor', id: a.id, notes: a.system?.privatenotes ?? '' } : null
    }
    case 'thread': return { kind: 'threads', list: foundry.utils.deepClone(getThreads()) }
    case 'board': return { kind: 'board', list: foundry.utils.deepClone(getBoard()), memory: getSections().map(x => ({ id: x.id, text: x.text })) }
    // 1.2.0
    case 'org': {
      const o = (d.id && getOrgs().find(x => x.id === d.id)) || getOrgs().find(x => claims(x, d.name))
      return o ? { kind: 'org', org: foundry.utils.deepClone(o) } : { kind: 'newOrg', ids: getOrgs().map(x => x.id) }
    }
    case 'boon': return { kind: 'boons', list: foundry.utils.deepClone(getBoons()) }
    case 'place': {
      const lore = game.journal.filter(j => j.getFlag('vtm-chronicle-forge', 'kind') === 'lore')
      const same = lore.find(j => lc(j.getFlag('vtm-chronicle-forge', 'spec')?.name ?? j.name) === lc(d.name))
      return { kind: 'place', ids: lore.map(j => j.id), same: same ? { id: same.id, spec: foundry.utils.deepClone(same.getFlag('vtm-chronicle-forge', 'spec') ?? null), pages: same.pages.contents.map(p => ({ id: p.id, content: p.text?.content ?? '' })) } : null, memory: getSections().map(x => ({ id: x.id, text: x.text })) }
    }
    case 'edit': return { kind: 'made' }
    case 'journal': case 'npc': case 'job': case 'sheet': case 'profile': case 'listing': case 'pin': case 'event': case 'remove':
      return { kind: 'made' }
    default: return null
  }
}

/** Put back what a card changed. */
export async function undoCard (card) {
  const u = card.undo
  if (!u) throw new Error('Nothing to undo for this card.')
  // 1.2.0: what the card made, kept on it while it was applied
  if (u.kind === 'made') {
    const m = card.made
    if (m?.kind === 'journal') await game.journal.get(m.id)?.delete()
    else if (m?.kind === 'page') await game.journal.get(m.journalId)?.pages.get(m.pageId)?.delete()
    else if (m?.kind === 'pageText') await game.journal.get(m.journalId)?.pages.get(m.pageId)?.update({ text: m.text })
    else if (m?.kind === 'section') await updateSection(m.id, { text: m.text })
    else if (m) await undoMade(m)
    else throw new Error('Nothing was made, so there is nothing to undo.')
  }
  if (u.kind === 'org') await saveOrg(u.org)
  if (u.kind === 'newOrg') for (const o of getOrgs()) if (!u.ids.includes(o.id)) await deleteOrg(o.id)
  if (u.kind === 'boons') await saveBoons(u.list)
  if (u.kind === 'place') {
    for (const j of game.journal.filter(x => x.getFlag('vtm-chronicle-forge', 'kind') === 'lore' && !u.ids.includes(x.id))) await j.delete()
    if (u.same) {
      const j = game.journal.get(u.same.id)
      if (j) {
        for (const p of j.pages.contents) {
          const was = u.same.pages.find(x => x.id === p.id)
          if (!was) await p.delete()
          else if ((p.text?.content ?? '') !== was.content) await p.update({ 'text.content': was.content })
        }
        if (u.same.spec) await j.setFlag('vtm-chronicle-forge', 'spec', u.same.spec)
      }
    }
    const before = new Map((u.memory ?? []).map(x => [x.id, x.text]))
    for (const s of getSections()) {
      if (!before.has(s.id)) await removeSection(s.id)
      else if (before.get(s.id) !== s.text) await updateSection(s.id, { text: before.get(s.id) })
    }
  }
  if (u.kind === 'section') await updateSection(u.id, { text: u.text })
  if (u.kind === 'newSection') for (const s of getSections()) if (!u.ids.includes(s.id)) await removeSection(s.id)
  if (u.kind === 'actor') await game.actors.get(u.id)?.update({ 'system.privatenotes': u.notes })
  if (u.kind === 'threads') await saveThreads(u.list)
  if (u.kind === 'board') {
    await saveBoard(u.list.map(normalizeEntry))
    // a board card also wrote its Memory lines and notes: put the sections back as they were, drop new ones
    const before = new Map((u.memory ?? []).map(x => [x.id, x.text]))
    for (const s of getSections()) {
      if (!before.has(s.id)) await removeSection(s.id)
      else if (before.get(s.id) !== s.text) await updateSection(s.id, { text: before.get(s.id) })
    }
    for (const n of u.notes ?? []) await game.actors.get(n.id)?.update({ 'system.privatenotes': n.notes })
  }
  try { game.modules.get('vtm-chronicle-core')?.api?.wire?.emit?.('costoryteller.undone', { type: card.type }) } catch { /* optional */ }
  return 'undone'
}

/**
 * Apply a card now, keeping its Undo. For an agreed city board entry the safe parts of "port to the Forge" are done
 * at once (its Memory lines, and a GM note when the character's sheet exists), so the Forge holds the same truth;
 * the parts that make new documents come back as cards (returned in `more`).
 */
export async function applyNow (card, { has = { actor: n => chronicleActors().some(a => lc(a.name) === lc(n)) }, city = 'the city' } = {}) {
  const undo = snapshotFor(card)
  if (undo?.kind === 'board') undo.notes = []
  card.autoRun = true
  let result
  try { result = await applyCard(card) } finally { delete card.autoRun }
  const more = []
  const done = [result]
  if (card.type === 'board' && card.data.status === 'agreed') {
    const e = getBoard().find(x => lc(x.name) === lc(card.data.name) && x.area === card.data.area)
    if (e) {
      let all = true
      for (const [type, data] of portPlan(e, { has, city })) {
        if (type === 'memory') { done.push(await applyCard({ type, data: normalizeData(type, data) })); continue }
        if (type === 'person') {
          const a = findActor(data.name)
          if (a) undo.notes.push({ id: a.id, notes: a.system?.privatenotes ?? '' })
          done.push(await applyCard({ type, data: normalizeData(type, data) }))
          continue
        }
        all = false
        more.push([type, data, e.name])
      }
      if (all) await markPorted(e.id, { kind: 'auto', ref: '', result: done.join('; ') })
    }
  }
  return { result: done.join('; '), undo, more }
}
