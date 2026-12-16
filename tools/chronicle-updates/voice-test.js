/**
 * Forge voice test (0.57.6): which part of what the Forge sends makes profile writing purple?
 * Run as GM from a Script macro:
 *
 *   import('/modules/vtm-chronicle-forge/updates/voice-test.js').then(m => m.run())
 *
 * Optional: m.run({ actor: 'Ọdẹwálé Akínyẹmí', runs: 2 })
 *
 * It asks the AI for the same thing (fresh Plots and Schemes plus the first Mortal Days paragraph
 * for one existing Forge profile) four ways, and changes nothing on the character:
 *   A. exactly as the Forge sends it now (your presets + the whole Chronicle Memory)
 *   B. without your Instruction Presets
 *   C. without the Memory page "STYLE, AESTHETIC & VOICE"
 *   D. without both
 * Every answer goes into a GM-only journal, "Forge voice test", with a count of the purple and
 * clipped tics the Forge's check finds per 100 words, so the setups can be compared side by side.
 */
import { chat, extractJson } from '../scripts/ai.js'
import { purpleMatches } from '../scripts/style.js'
import { profileSystemPrompt, sheetForProse } from '../scripts/prompts-profile.js'
import { requestContext } from '../scripts/context.js'
import { liveVocab } from '../scripts/vocab.js'

const F = 'vtm-chronicle-forge'
const STYLE_PAGE = 'STYLE, AESTHETIC & VOICE'
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** The context without the STYLE page: cut from its first line to its last. Pure. */
export function withoutPage (context, pageText) {
  const lines = String(pageText ?? '').split('\n').map(l => l.trim()).filter(Boolean)
  if (!lines.length) return { text: context, cut: false }
  const a = context.indexOf(lines[0].slice(0, 60))
  const lastLine = lines[lines.length - 1]
  const b = a < 0 ? -1 : context.indexOf(lastLine.slice(-60), a)
  if (a < 0 || b < 0) return { text: context, cut: false }
  return { text: context.slice(0, a) + context.slice(b + lastLine.slice(-60).length), cut: true }
}

/** Tics per 100 words, and which. Pure. */
export function score (text) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean).length
  const m = purpleMatches(text)
  return { words, tics: m.length, per100: words ? Math.round(m.length / words * 1000) / 10 : 0, found: m.map(x => `${x.label}: "${x.text}"`) }
}

const TASK = 'Write this character\'s PLOTS AND SCHEMES fresh (three schemes) and a fresh first paragraph of MORTAL DAYS, from the locked sheet and the chronicle. Reply with ONE JSON object: { "mortalDays": "one paragraph", "schemes": [{ "title": "", "text": "" }] }.'

export async function run ({ actor: who = null, runs = 1, ask = chat } = {}) {
  if (!game.user.isGM) return ui.notifications.error('Only the GM can run the voice test.')
  const actor = (who ? game.actors.getName(who) ?? game.actors.get(who) : null) ??
    game.actors.find(a => a.flags?.[F]?.profile && a.flags?.[F]?.sheet && a.name.includes('Ọdẹwálé')) ??
    game.actors.find(a => a.flags?.[F]?.profile && a.flags?.[F]?.sheet)
  const f = actor?.flags?.[F]
  if (!f?.profile || !f?.sheet) return ui.notifications.error('No Forge profile character found for the voice test.')
  const vocab = liveVocab()
  const tier = f.tier || 'notable'
  const mem = game.journal.find(j => j.getFlag(F, 'isMemory'))
  const stylePage = mem?.pages.find(p => p.name === STYLE_PAGE)
  const styleText = stylePage ? (stylePage.text?.markdown || String(stylePage.text?.content ?? '').replace(/<\/(p|h\d|li)>/g, '\n').replace(/<[^>]+>/g, '')) : ''
  const { text: context } = await requestContext({ about: `${actor.name}\n${f.sheet.concept ?? ''}` })
  const noStyle = withoutPage(context, styleText)
  const user = ctx => `${ctx}\n\nLOCKED CHARACTER SHEET (write to it; do not change it)\n${sheetForProse(f.sheet, vocab)}\n\nREQUEST\n${TASK}`
  const setups = [
    ['A. As the Forge sends it now', true, context],
    ['B. Without your Instruction Presets', false, context],
    ['C. Without the STYLE, AESTHETIC & VOICE page', true, noStyle.text],
    ['D. Without both', false, noStyle.text]
  ]
  ui.notifications.info(`Forge voice test: ${setups.length * runs} requests for ${actor.name}. This takes a few minutes.`)
  const results = await Promise.all(setups.flatMap(([label, usePreset, ctx]) => Array.from({ length: runs }, async (_, i) => {
    try {
      const reply = await ask([{ role: 'system', content: profileSystemPrompt(tier) }, { role: 'user', content: user(ctx) }], { area: 'forge.profile.prose', usePreset, timeout: 240000 })
      const j = extractJson(reply)
      const text = [j.mortalDays, ...(j.schemes ?? []).map(s => `${s.title}: ${s.text}`)].filter(Boolean).join('\n\n')
      return { label, i, text, s: score(text) }
    } catch (err) { return { label, i, text: `(failed: ${err.message})`, s: score('') } }
  })))
  const rows = setups.map(([label]) => {
    const mine = results.filter(r => r.label === label)
    const avg = mine.reduce((n, r) => n + r.s.per100, 0) / Math.max(1, mine.length)
    return { label, avg: Math.round(avg * 10) / 10, mine }
  })
  const html = `<p>${esc(actor.name)}, ${new Date().toLocaleString()}. Same task four ways; "tics" are the purple and clipped patterns the Forge checks for (per 100 words, lower is plainer). STYLE page cut from the context: ${noStyle.cut ? 'yes' : 'NOT FOUND, so C and D still had it'}.</p>
<table><tr><th>Setup</th><th>Tics per 100 words</th></tr>${rows.map(r => `<tr><td>${esc(r.label)}</td><td>${r.avg}</td></tr>`).join('')}</table>
${rows.map(r => `<h2>${esc(r.label)}</h2>${r.mine.map(m => `<p><em>${m.s.words} words, ${m.s.tics} tics${m.s.found.length ? `: ${esc(m.s.found.join('; '))}` : ''}</em></p>${m.text.split('\n\n').map(p => `<p>${esc(p)}</p>`).join('')}`).join('<hr>')}`).join('')}`
  const NONE = CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE
  const j = await JournalEntry.create({ name: `Forge voice test (${actor.name})`, ownership: { default: NONE }, pages: [{ name: 'Results', type: 'text', text: { format: 1, content: html } }] })
  j.sheet?.render(true)
  ui.notifications.info('Forge voice test done: see the "Forge voice test" journal.')
  return rows.map(r => ({ label: r.label, per100: r.avg }))
}
