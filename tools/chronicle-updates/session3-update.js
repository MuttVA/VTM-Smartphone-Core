/**
 * One-off chronicle update: brings the Forge's Chronicle History, Chronicle Memory and SPC
 * profiles up to Session 03 (the Prince's salon). Run as GM from a Script macro:
 *
 *   import('/modules/vtm-chronicle-forge/updates/session3-update.js').then(m => m.run())
 *
 * Undo everything it changed:
 *
 *   import('/modules/vtm-chronicle-forge/updates/session3-update.js').then(m => m.restore())
 *
 * Before it changes anything it saves every page and actor it will touch into a GM-only
 * journal, "Chronicle update backup (Session 03)". restore() puts them back from there.
 */
import { privateNotes, profileJournalData } from '../scripts/build-profile.js'
import { condenseProfile } from '../scripts/spec-profile.js'
import { liveVocab } from '../scripts/vocab.js'
import { withLibrary } from '../scripts/library-menu.js'

const F = 'vtm-chronicle-forge'
const BACKUP_NAME = 'Chronicle update backup (Session 03)'
const MARKDOWN = globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2
const clone = x => foundry.utils.deepClone(x)

function toHtml (markdown) {
  try { return new showdown.Converter({ tables: true, strikethrough: true }).makeHtml(markdown) } catch { return '' }
}
const mdText = markdown => ({ format: MARKDOWN, markdown, content: toHtml(markdown) })

// ------------------------------------------------------------- profile ops

function sel (list, s) {
  const [k, v] = Object.entries(s)[0]
  const hits = list.filter(x => x?.[k] === v)
  if (hits.length !== 1) throw new Error(`no single ${k} "${v}"`)
  return list.indexOf(hits[0])
}
function walk (obj, path) {
  for (const p of path.slice(0, -1)) obj = obj[typeof p === 'object' ? sel(obj, p) : p]
  let last = path[path.length - 1]
  if (typeof last === 'object') last = sel(obj, last)
  if (obj?.[last] === undefined) throw new Error(`nothing at ${JSON.stringify(path)}`)
  return [obj, last]
}
/** Applies the ops to a copy of the profile; returns { profile, warnings }. Pure. */
export function applyOps (profile, ops) {
  const p = clone(profile)
  const warnings = []
  for (const [kind, path, a, b] of ops) {
    try {
      if (kind === 'add') {
        let o = p
        for (const q of path) o = o[typeof q === 'object' ? sel(o, q) : q]
        const key = a.title ?? a.name ?? (typeof a === 'string' ? a : null)
        if (Array.isArray(o) && !o.some(x => x === a || (key && (x?.title === key || x?.name === key)))) o.push(a)
      } else {
        const tail = path[path.length - 1]
        if (kind === 'set' && typeof tail === 'object' && a && typeof a === 'object') {
          let o = p
          for (const q of path.slice(0, -1)) o = o[typeof q === 'object' ? sel(o, q) : q]
          if (Array.isArray(o) && o.some(x => x?.title === a.title && a.title)) continue // already replaced
        }
        const [o, k] = walk(p, path)
        if (kind === 'rep') {
          if (typeof o[k] !== 'string') throw new Error('not text')
          if (o[k].includes(b) && !o[k].includes(a)) continue // already applied
          if (!o[k].includes(a)) throw new Error(`text not found: "${a.slice(0, 60)}…"`)
          o[k] = o[k].replace(a, b)
        } else if (kind === 'set') o[k] = a
      }
    } catch (err) { warnings.push(`${JSON.stringify(path)}: ${err.message}`) }
  }
  return { profile: p, warnings }
}

// --------------------------------------------------------------- SPC html

function htmlOps (html, ops) {
  const doc = new DOMParser().parseFromString(`<div id="root">${html ?? ''}</div>`, 'text/html')
  const root = doc.getElementById('root')
  const warnings = []
  const frag = h => { const t = doc.createElement('template'); t.innerHTML = h; return t.content }
  for (const [kind, , a, b] of ops) {
    if (kind === 'li-replace') {
      const li = [...root.querySelectorAll('li')].find(x => x.textContent.includes(a))
      if (!li) { if (![...root.querySelectorAll('li')].some(x => frag(b).textContent.trim() === x.textContent.trim())) warnings.push(`hook not found: "${a}"`); continue }
      li.replaceWith(frag(b))
    } else if (kind === 'li-add') {
      const text = frag(a).textContent.trim()
      if ([...root.querySelectorAll('li')].some(x => x.textContent.trim() === text)) continue
      const uls = root.querySelectorAll('ul')
      if (uls.length) uls[uls.length - 1].append(frag(a))
      else root.append(frag(`<h3>Hooks</h3><ul>${a}</ul>`))
    }
  }
  return { html: root.innerHTML, warnings }
}

// ---------------------------------------------------------------- helpers

async function loadData () {
  const res = await fetch(new URL('./session3-update.json', import.meta.url))
  if (!res.ok) throw new Error(`couldn't read session3-update.json (${res.status})`)
  return res.json()
}
const findActor = (id, name) => game.actors.get(id) ?? game.actors.getName(name)
const summaryPage = (mem, name) => mem?.pages.find(p => p.name === `Character (summary): ${name}`)
const profileJournals = actor => game.journal.filter(j => j.getFlag(F, 'kind') === 'profile' && !/before revision/i.test(j.name) && (j.getFlag(F, 'actorId') === actor.id || j.name === actor.name))
const pageSnap = p => ({ journal: p.parent.id, id: p.id, name: p.name, text: clone(p.toObject().text), flags: clone(p.toObject().flags ?? {}) })

// -------------------------------------------------------------------- run

export async function run () {
  try { return await apply() } catch (err) {
    console.error('Chronicle update failed', err)
    ui.notifications.error(`Chronicle update stopped: ${err.message}. Nothing after that point was changed; see the console (F12).`, { permanent: true })
  }
}

async function apply () {
  if (!game.user.isGM) return ui.notifications.error('Only the GM can run the chronicle update.')
  const old = game.journal.getName(BACKUP_NAME)
  if (old && old.getFlag(F, 'updateBackup') && !old.getFlag(F, 'updateRestored')) return ui.notifications.warn(`Already applied. To run it again, restore first (or delete the "${BACKUP_NAME}" journal).`)
  const data = await loadData()
  const history = game.journal.get(data.historyJournal) ?? game.journal.find(j => j.getFlag(F, 'isHistory'))
  const mem = game.journal.get(data.memoryJournal) ?? game.journal.find(j => j.getFlag(F, 'isMemory'))
  if (!history || !mem) return ui.notifications.error('Chronicle History or Chronicle Memory journal not found.')
  let vocab
  try { vocab = await withLibrary(liveVocab()) } catch { vocab = liveVocab() }
  const warnings = []
  const done = []

  // ---- work out every change first, so the backup holds everything before anything is written
  const memUpdates = data.memory.map(m => ({ m, page: mem.pages.get(m.id) ?? mem.pages.getName(m.name) }))
  for (const { m, page } of memUpdates) if (!page) warnings.push(`Memory page not found: ${m.name}`)
  const digestPage = history.pages.get(data.digestPage) ?? history.pages.find(p => p.getFlag(F, 'digest'))

  const actorPlans = []
  for (const [name, { id, ops }] of Object.entries(data.profiles)) {
    const actor = findActor(id, name)
    const f = actor?.flags?.[F]
    if (!actor || !f?.profile || !f?.sheet) { warnings.push(`${name}: actor or Forge profile not found, skipped`); continue }
    const sheet = clone(f.sheet)
    for (const [path, v] of Object.entries(data.sheet[name]?.set ?? {})) if (path.startsWith('sheet.')) foundry.utils.setProperty(sheet, path.slice(6), v)
    const r = applyOps(f.profile, ops)
    r.warnings.forEach(w => warnings.push(`${name}: ${w}`))
    actorPlans.push({ name, actor, sheet, profile: r.profile, sheetSet: data.sheet[name]?.set ?? {} })
  }
  const spcPlans = []
  for (const [name, { id, ops }] of Object.entries(data.spc)) {
    const actor = findActor(id, name)
    if (!actor) { warnings.push(`${name}: actor not found, skipped`); continue }
    const r = htmlOps(actor.system.privatenotes, ops)
    r.warnings.forEach(w => warnings.push(`${name}: ${w}`))
    spcPlans.push({ name, actor, html: r.html })
  }

  // ---- backup
  const backup = { pages: [], actors: [], created: [], digestAt: history.getFlag(F, 'digestAt') ?? 0 }
  for (const { page } of memUpdates) if (page) backup.pages.push(pageSnap(page))
  if (digestPage) backup.pages.push(pageSnap(digestPage))
  for (const pl of actorPlans) {
    const sp = summaryPage(mem, pl.name)
    if (sp) backup.pages.push(pageSnap(sp))
    for (const j of profileJournals(pl.actor)) for (const p of j.pages) backup.pages.push(pageSnap(p))
    backup.actors.push({ id: pl.actor.id, name: pl.name, privatenotes: pl.actor.system.privatenotes, sire: pl.actor.system.headers?.sire ?? '', forge: clone(pl.actor.flags[F]) })
  }
  for (const pl of spcPlans) backup.actors.push({ id: pl.actor.id, name: pl.name, privatenotes: pl.actor.system.privatenotes })
  const NONE = CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE
  const bj = old ?? await JournalEntry.create({ name: BACKUP_NAME, ownership: { default: NONE }, pages: [{ name: 'What this is', type: 'text', text: { format: 1, content: '<p>Backup made by the Session 03 chronicle update. To undo the update, run:</p><pre>import(\'/modules/vtm-chronicle-forge/updates/session3-update.js\').then(m =&gt; m.restore())</pre><p>Delete this journal once you are happy with the update.</p>' } }] })
  await bj.unsetFlag(F, 'updateBackup'); await bj.unsetFlag(F, 'updateRestored')
  await bj.setFlag(F, 'updateBackup', backup)

  // ---- Chronicle History: Session 03 page + the story so far
  const existing = history.pages.getName(data.historyPage.name)
  if (existing) warnings.push('History already had a Session 03 page; left it as it was.')
  else {
    const last = Math.max(0, ...history.pages.contents.map(p => p.sort))
    const [page] = await history.createEmbeddedDocuments('JournalEntryPage', [{ name: data.historyPage.name, type: 'text', sort: last + 100000, text: mdText(data.historyPage.markdown), flags: { [F]: { enabled: true, at: Date.now(), source: 'file' } } }])
    backup.created.push({ journal: history.id, id: page.id })
    done.push('History: added "Session 03"')
  }
  if (digestPage) {
    await digestPage.update({ text: mdText(data.digest) })
    await history.setFlag(F, 'digestAt', Date.now())
    done.push('History: updated "The story so far"')
  }
  await bj.unsetFlag(F, 'updateBackup'); await bj.setFlag(F, 'updateBackup', backup)

  // ---- Chronicle Memory pages
  for (const { m, page } of memUpdates) {
    if (!page) continue
    await page.update({ text: mdText(m.markdown) })
    done.push(`Memory: ${page.name}`)
  }

  // ---- Forge profile actors (+ their profile journals and Memory summaries)
  for (const pl of actorPlans) {
    const update = { 'system.privatenotes': privateNotes(pl.sheet, pl.profile, vocab) }
    if (pl.sheetSet['system.headers.sire']) update['system.headers.sire'] = pl.sheetSet['system.headers.sire']
    await pl.actor.update({ [`flags.${F}.-=profile`]: null, [`flags.${F}.-=sheet`]: null })
    await pl.actor.update({ ...update, [`flags.${F}.profile`]: pl.profile, [`flags.${F}.sheet`]: pl.sheet, [`flags.${F}.revisedAt`]: Date.now() })
    const jd = profileJournalData(pl.sheet, pl.profile, vocab)
    for (const j of profileJournals(pl.actor)) {
      for (const np of jd.pages) {
        const p = j.pages.getName(np.name)
        if (p) await p.update({ text: np.text })
      }
    }
    const sp = summaryPage(mem, pl.name)
    if (sp) await sp.update({ text: mdText(condenseProfile(pl.sheet, pl.profile)) })
    done.push(`Profile: ${pl.name}`)
  }
  for (const pl of spcPlans) {
    await pl.actor.update({ 'system.privatenotes': pl.html })
    done.push(`SPC notes: ${pl.name}`)
  }

  const msg = `<h3>Chronicle update (Session 03) applied</h3><p>${done.length} changes. Backup: <em>${BACKUP_NAME}</em>.</p><ul>${done.map(d => `<li>${d}</li>`).join('')}</ul>${warnings.length ? `<p><strong>Skipped / check:</strong></p><ul>${warnings.map(w => `<li>${foundry.utils.escapeHTML?.(w) ?? w}</li>`).join('')}</ul>` : '<p>No warnings.</p>'}`
  await ChatMessage.create({ content: msg, whisper: [game.user.id], speaker: { alias: 'Chronicle update' } })
  ui.notifications.info(`Chronicle update applied: ${done.length} changes${warnings.length ? `, ${warnings.length} warnings (see chat)` : ''}.`)
  return { done, warnings }
}

// ---------------------------------------------------------------- restore

export async function restore () {
  if (!game.user.isGM) return ui.notifications.error('Only the GM can restore.')
  const bj = game.journal.getName(BACKUP_NAME)
  const backup = bj?.getFlag(F, 'updateBackup')
  if (!backup) return ui.notifications.error('No backup found.')
  if (bj.getFlag(F, 'updateRestored')) return ui.notifications.warn('That backup was already restored.')
  let n = 0
  for (const c of backup.created ?? []) { const p = game.journal.get(c.journal)?.pages.get(c.id); if (p) { await p.delete(); n++ } }
  for (const s of backup.pages ?? []) {
    const p = game.journal.get(s.journal)?.pages.get(s.id)
    if (p) { await p.update({ name: s.name, text: s.text, flags: s.flags }); n++ }
  }
  for (const a of backup.actors ?? []) {
    const actor = game.actors.get(a.id)
    if (!actor) continue
    const update = { 'system.privatenotes': a.privatenotes }
    if (a.sire !== undefined) update['system.headers.sire'] = a.sire
    if (a.forge) {
      await actor.update({ [`flags.-=${F}`]: null })
      update[`flags.${F}`] = a.forge
    }
    await actor.update(update); n++
  }
  const history = game.journal.find(j => j.getFlag(F, 'isHistory'))
  if (history && backup.digestAt) await history.setFlag(F, 'digestAt', backup.digestAt)
  await bj.setFlag(F, 'updateRestored', true)
  ui.notifications.info(`Chronicle update undone (${n} documents restored).`)
  return n
}
