/**
 * One-off pass (Forge 0.57.0): rewrites the purple passages of every Forge profile in plain voice.
 * Run as GM from a Script macro:
 *
 *   import('/modules/vtm-chronicle-forge/updates/plain-voice-pass.js').then(m => m.run())
 *
 * By default it does the 12 SPC profiles the Session 03 update touched (SESSION3_SPCS below).
 * Other characters:   m.run({ names: ['Sebastian St. Clair', 'Vincent Morello'] })
 * Every Forge profile in the world (player characters too):   m.run({ names: 'all' })
 * Just look, change nothing: m.run({ dryRun: true })
 * Undo everything it changed:
 *
 *   import('/modules/vtm-chronicle-forge/updates/plain-voice-pass.js').then(m => m.restore())
 *
 * It finds the fields the Forge's after-write check flags (two or more purple tics, or a banned word),
 * has the AI rewrite ONLY those fields (keeping facts, names and ratings), then writes the new text to
 * the actor's GM notes, appearance, Forge Lore journal and Chronicle Memory summary. The sheet,
 * stats and items are never touched. Before it writes anything it saves every actor and page it will
 * change into a GM-only journal, "Plain voice backup".
 */
import { chat, extractJson } from '../scripts/ai.js'
import { profileMotifHits, motifRewriteInstruction, plainCheckOn, setPlainCheck } from '../scripts/style.js'
import { getMotifs } from '../scripts/style-ui.js'
import { profileSystemPrompt, sheetForProse, buildProfilePatch } from '../scripts/prompts-profile.js'
import { normalizeProfile, condenseProfile } from '../scripts/spec-profile.js'
import { mergePatch, patchIsEmpty } from '../scripts/patch.js'
import { privateNotes, publicNotes, profileJournalData } from '../scripts/build-profile.js'
import { liveVocab } from '../scripts/vocab.js'
import { withLibrary } from '../scripts/library-menu.js'

const F = 'vtm-chronicle-forge'
const BACKUP_NAME = 'Plain voice backup'
const MARKDOWN = globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2
const clone = x => foundry.utils.deepClone(x)
const AT_ONCE = 3

/** The SPC profiles the Session 03 chronicle update brought up to date (id, then name as a fallback). */
export const SESSION3_SPCS = {
  'Sebastian St. Clair': 'L7uth3xKxnrgP9CY', 'Vincent Morello': 'DScpPRQHzZPiRJLm', 'Quinn Wycliffe': 'HGQRfIMrVYjsyN0F',
  'Miriam Heller': 'cneFca3GndPJBYqd', 'Pretty Ricky': 'NplrJAcIcMQA2XIn', 'Gideon Rourke': 'kLJH343U2joVKMdX',
  'Mia Lawrence': 'zSQy67RI4EXxL5V4', 'Sienna Chambers': 'qjl607qLRZj6iXRW', 'Evelyn Rockefeller': 'bksMhy9SmbM1UyU9',
  'Travis Davenport': 'Rdcu1TD8vOreMwty', 'Billie Scott': 'TQgrAtBgpgxJLg6p', 'Lamar “Blud” Kingston': 'HATny8dXejpB33lt'
}

function toHtml (markdown) {
  try { return new showdown.Converter({ tables: true, strikethrough: true }).makeHtml(markdown) } catch { return '' }
}
const memoryJournal = () => game.journal.find(j => j.getFlag(F, 'isMemory'))
const summaryPage = (mem, name) => mem?.pages.find(p => p.name === `Character (summary): ${name}`)
const profileJournals = actor => game.journal.filter(j => j.getFlag(F, 'kind') === 'profile' && !/before revision/i.test(j.name) && (j.getFlag(F, 'actorId') === actor.id || j.name === actor.name))
const pageSnap = p => ({ journal: p.parent.id, id: p.id, name: p.name, text: clone(p.toObject().text) })

/** Keeps only the fields that were asked for, so a rewrite can't wander into the rest. Pure. */
export function onlyFields (patch, fields) {
  if (!patch || typeof patch !== 'object') return {}
  return Object.fromEntries(Object.entries(patch).filter(([k]) => fields.includes(k)))
}

/** Rewrites the flagged fields of one profile: 4 fields per request, 2 rounds. Returns { profile, found, left, calls }. */
export async function plainProfile ({ sheet, profile, tier, vocab, motifs, ask = chat }) {
  let out = profile
  const first = profileMotifHits(out, motifs)
  let calls = 0
  for (let round = 0; round < 2; round++) {
    const hits = profileMotifHits(out, motifs)
    if (!hits.length) break
    const fields = [...new Set(hits.map(h => h.field))]
    for (let i = 0; i < fields.length; i += 4) {
      const group = fields.slice(i, i + 4)
      const now = profileMotifHits(out, motifs).filter(h => group.includes(h.field))
      if (!now.length) continue
      const pj = JSON.stringify(out)
      try {
        calls++
        const reply = await ask([
          { role: 'system', content: profileSystemPrompt(tier) },
          { role: 'user', content: `Here is the locked character sheet and the profile:\n${sheetForProse(sheet, vocab)}\n\nProfile:\n${pj}\n\nFirst, return the profile exactly as it is.` },
          { role: 'assistant', content: pj },
          { role: 'user', content: buildProfilePatch(motifRewriteInstruction(now, motifs)) }
        ], { area: 'forge.profile.prose', timeout: 240000 })
        const patch = onlyFields(extractJson(reply), group)
        if (!patchIsEmpty(patch)) out = normalizeProfile(mergePatch(out, patch))
      } catch (err) { console.error(`${F} | plain voice: ${sheet?.name}`, err) }
    }
  }
  const words = list => [...new Set(list.flatMap(h => h.hits))]
  return { profile: out, found: words(first), left: words(profileMotifHits(out, motifs)), fields: [...new Set(first.map(h => h.field))], calls }
}

export async function run ({ names = SESSION3_SPCS, dryRun = false, ask = chat } = {}) {
  try { return await apply({ names, dryRun, ask }) } catch (err) {
    console.error('Plain voice pass failed', err)
    ui.notifications.error(`Plain voice pass stopped: ${err.message}. See the console (F12); restore() undoes what was written.`, { permanent: true })
  }
}

async function apply ({ names, dryRun, ask }) {
  if (!game.user.isGM) return ui.notifications.error('Only the GM can run the plain voice pass.')
  const old = game.journal.getName(BACKUP_NAME)
  if (!dryRun && old?.getFlag(F, 'plainBackup') && !old.getFlag(F, 'plainRestored')) return ui.notifications.warn(`Already run. To run it again, restore() first, or delete the "${BACKUP_NAME}" journal.`)
  if (!plainCheckOn()) setPlainCheck(true) // this pass is the purple check, whatever the tick box says
  let vocab
  try { vocab = await withLibrary(liveVocab()) } catch { vocab = liveVocab() }
  const motifs = getMotifs('forge.profile.prose')
  // names: 'all', a list of names, or { name: id }
  const all = names === 'all'
  const ids = new Set(all || Array.isArray(names) ? [] : Object.values(names ?? {}))
  const wanted = new Set(all ? [] : Array.isArray(names) ? names : Object.keys(names ?? {}))
  const actors = game.actors.filter(a => a.flags?.[F]?.profile && a.flags?.[F]?.sheet && !/\(converted\)/i.test(a.name) && (all || ids.has(a.id) || wanted.has(a.name)))
  const plans = actors.map(actor => {
    const f = actor.flags[F]
    return { actor, sheet: clone(f.sheet), profile: clone(f.profile), tier: f.tier || 'notable', hits: profileMotifHits(f.profile, motifs) }
  }).filter(p => p.hits.length)
  const clean = actors.length - plans.length

  if (dryRun) {
    const lines = plans.map(p => `<li><strong>${p.actor.name}</strong>: ${p.hits.map(h => `${h.label} (${h.hits.length})`).join(', ')}</li>`)
    await ChatMessage.create({ content: `<h3>Plain voice pass: dry run</h3><p>${plans.length} of ${actors.length} profiles have purple or banned passages; ${clean} are clean. Nothing was changed.</p><ul>${lines.join('')}</ul>`, whisper: [game.user.id], speaker: { alias: 'Plain voice pass' } })
    return { plans: plans.map(p => ({ name: p.actor.name, hits: p.hits })) }
  }
  if (!plans.length) return ui.notifications.info(`All ${actors.length} profiles are already plain. Nothing to do.`)

  // ---- backup everything first
  const mem = memoryJournal()
  const backup = { pages: [], actors: [] }
  for (const pl of plans) {
    const sp = summaryPage(mem, pl.actor.name)
    if (sp) backup.pages.push(pageSnap(sp))
    for (const j of profileJournals(pl.actor)) for (const p of j.pages) backup.pages.push(pageSnap(p))
    backup.actors.push({ id: pl.actor.id, name: pl.actor.name, privatenotes: pl.actor.system.privatenotes, appearance: pl.actor.system.appearance ?? '', profile: clone(pl.actor.flags[F].profile) })
  }
  const NONE = CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE
  const bj = old ?? await JournalEntry.create({ name: BACKUP_NAME, ownership: { default: NONE }, pages: [{ name: 'What this is', type: 'text', text: { format: 1, content: '<p>Backup made by the Forge plain voice pass. To undo it, run:</p><pre>import(\'/modules/vtm-chronicle-forge/updates/plain-voice-pass.js\').then(m =&gt; m.restore())</pre><p>Delete this journal once you are happy with the new text.</p>' } }] })
  await bj.unsetFlag(F, 'plainBackup'); await bj.unsetFlag(F, 'plainRestored')
  await bj.setFlag(F, 'plainBackup', backup)

  // ---- rewrite, a few characters at a time
  const done = []
  const warnings = []
  let next = 0
  let finished = 0
  ui.notifications.info(`Plain voice pass: rewriting ${plans.length} profiles. This can take a while; keep this tab open.`)
  const worker = async () => {
    while (next < plans.length) {
      const pl = plans[next++]
      try {
        const r = await plainProfile({ sheet: pl.sheet, profile: pl.profile, tier: pl.tier, vocab, motifs, ask })
        if (JSON.stringify(r.profile) !== JSON.stringify(pl.profile)) {
          await save(pl, r.profile, vocab, mem)
          done.push(`${pl.actor.name}: rewrote ${r.fields.join(', ')}`)
        } else warnings.push(`${pl.actor.name}: the AI changed nothing`)
        if (r.left.length) warnings.push(`${pl.actor.name}: still has ${r.left.join(', ')}`)
      } catch (err) {
        console.error(`${F} | plain voice: ${pl.actor.name}`, err)
        warnings.push(`${pl.actor.name}: failed (${err.message}); left as it was`)
      }
      ui.notifications.info(`Plain voice pass: ${++finished} of ${plans.length} done (${pl.actor.name}).`)
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, plans.length) }, worker))

  const esc = s => foundry.utils.escapeHTML?.(s) ?? s
  const msg = `<h3>Plain voice pass done</h3><p>${done.length} profiles rewritten, ${clean} were already clean. Backup: <em>${BACKUP_NAME}</em>.</p><ul>${done.map(d => `<li>${esc(d)}</li>`).join('')}</ul>${warnings.length ? `<p><strong>Check:</strong></p><ul>${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}`
  await ChatMessage.create({ content: msg, whisper: [game.user.id], speaker: { alias: 'Plain voice pass' } })
  ui.notifications.info(`Plain voice pass done: ${done.length} profiles rewritten${warnings.length ? `, ${warnings.length} notes (see chat)` : ''}.`)
  return { done, warnings }
}

/** Writes the new profile text everywhere the profile shows; the sheet and items stay as they are. */
async function save (pl, profile, vocab, mem) {
  const { actor, sheet } = pl
  // everything is built before anything is written, so a failure leaves the actor as it was
  const notesHtml = privateNotes(sheet, profile, vocab)
  const appearance = publicNotes(sheet, profile).appearance
  const jd = profileJournalData(sheet, profile, vocab)
  const md = condenseProfile(sheet, profile)
  await actor.update({ [`flags.${F}.-=profile`]: null })
  await actor.update({ 'system.privatenotes': notesHtml, 'system.appearance': appearance, [`flags.${F}.profile`]: profile, [`flags.${F}.revisedAt`]: Date.now() })
  for (const j of profileJournals(actor)) {
    for (const np of jd.pages) {
      const p = j.pages.getName(np.name)
      if (p) await p.update({ text: np.text })
    }
  }
  const sp = summaryPage(mem, actor.name)
  if (sp) await sp.update({ text: { format: MARKDOWN, markdown: md, content: toHtml(md) } })
}

export async function restore () {
  if (!game.user.isGM) return ui.notifications.error('Only the GM can restore.')
  const bj = game.journal.getName(BACKUP_NAME)
  const backup = bj?.getFlag(F, 'plainBackup')
  if (!backup) return ui.notifications.error('No plain voice backup found.')
  if (bj.getFlag(F, 'plainRestored')) return ui.notifications.warn('That backup was already restored.')
  let n = 0
  for (const s of backup.pages ?? []) {
    const p = game.journal.get(s.journal)?.pages.get(s.id)
    if (p) { await p.update({ name: s.name, text: s.text }); n++ }
  }
  for (const a of backup.actors ?? []) {
    const actor = game.actors.get(a.id)
    if (!actor) continue
    await actor.update({ [`flags.${F}.-=profile`]: null })
    await actor.update({ 'system.privatenotes': a.privatenotes, 'system.appearance': a.appearance, [`flags.${F}.profile`]: a.profile }); n++
  }
  await bj.setFlag(F, 'plainRestored', true)
  ui.notifications.info(`Plain voice pass undone (${n} documents restored).`)
  return n
}
