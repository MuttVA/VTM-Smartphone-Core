/**
 * VtM Chronicle Suite — Co-Storyteller: applying a card
 *
 * The only place the Co-Storyteller writes to the chronicle, and only when the
 * Storyteller presses Apply. Each card updates what already exists (matched by
 * id or name) instead of making a duplicate, through the Forge's own savers,
 * so the Register pages, threads page and Cast journal stay in step.
 * Returns a short line saying what was done.
 */

import { getSections, addSection, updateSection, getThreads, saveThreads, normalizeThread, getOrgs, saveOrg, normalizeOrg, claims, getBoons, saveBoons, personNoteHtml, forgeApi, normalizeLore, condenseLore, loreToHtml, loreGmHtml, createLoreJournal } from './forge-bridge.js'
import { putEntry, markPorted } from './board-world.js'
import { lineKey, mergeLine } from './board.js'
import { cardProblem } from './cards.js'
import { findActor } from './tools.js'
import { MODULE_ID } from './store.js'
import { sendPhone, sendPost, dropPin, pickPortrait } from './suite.js'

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

async function applyNpc (d) {
  const api = forgeApi()
  if (!api?.quickSpc) throw new Error('This needs Forge 0.35.0 or later (its quickSpc).')
  const { actor, copies } = await api.quickSpc({ request: d.request, spcType: d.spcType, tier: d.tier, stance: d.stance, place: d.place, depth: 'detailed', ...(d.social ? { nightfeed: { mode: d.social } } : {}) })
  if (!actor) throw new Error('The Forge made no character.')
  // 0.8: a face from the portraits drawer (the sheet is already made, so a closed drawer just leaves the Forge's art)
  let face = ''
  if (d.portrait === 'pick') { try { face = await pickPortrait(actor) } catch (err) { console.warn(`${MODULE_ID} | portrait`, err) } }
  return `made ${actor.name}${copies?.length ? ` and ${copies.length} copies` : ''}${face ? ` ${face}` : ''}`
}

async function applyJournal (d) {
  const pageName = d.page || d.journal
  let j = game.journal.find(x => lc(x.name) === lc(d.journal))
  if (!j) {
    j = await JournalEntry.create({ name: d.journal, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, pages: [{ name: pageName, type: 'text', text: { format: MARKDOWN(), markdown: d.text, content: '' } }] })
    return `new journal "${j.name}" (GM only)`
  }
  const p = j.pages.find(x => lc(x.name) === lc(pageName))
  if (!p) {
    await j.createEmbeddedDocuments('JournalEntryPage', [{ name: pageName, type: 'text', sort: Math.max(0, ...j.pages.contents.map(x => x.sort)) + 1000, text: { format: MARKDOWN(), markdown: d.text, content: '' } }])
    return `new page "${pageName}" in "${j.name}"`
  }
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
  const job = await jobs.api.suggest({ ...d, why: card?.why ?? '' })
  if (!job) throw new Error('Dead Drop could not save the job.')
  return `saved in Dead Drop as a suggested job${job.offeredTo?.length ? '' : ' for the open board'}; send it from Dispatch`
}

const APPLY = { phone: sendPhone, post: sendPost, pin: dropPin, job: applyJob, board: applyBoard, place: applyPlace, memory: applyMemory, thread: applyThread, org: applyOrg, boon: applyBoon, person: applyPerson, npc: applyNpc, journal: applyJournal, chat: applyChat }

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
