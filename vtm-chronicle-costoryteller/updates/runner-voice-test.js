/**
 * Session Runner voice test (Co-Storyteller 1.7.0 + Forge 0.58.0): does the read-aloud still come out
 * as a novel? Run as GM from a Script macro or the console:
 *
 *   import('/modules/vtm-chronicle-costoryteller/updates/runner-voice-test.js?v=1').then(m => m.run())
 *
 * Optional: m.run({ place: 'The Lucky Seven' })
 *
 * It asks for the same place description ("They go to") twice and writes nothing to any run:
 *   A. the way the Runner asked before 1.6.4: the old "sensory, a song bleeding through a wall" rule,
 *      the old novelist line in Vesper's persona, and only your House Voice preset on top
 *   B. the way it asks now: the 1.6.4 + 1.7.0 plain read-aloud rules and the "Session Runner — Table Talk" preset
 * Both answers go into the GM-only journal "Runner voice test", with a count per 100 words of what
 * read as purple in the dry runs: things acting like people, novelist similes, fragment roll-calls.
 */
import { placeVoiceSample, listRuns, getRun, placeChoices } from '../scripts/runner-world.js'
import { READ_ALOUD_VOICE } from '../scripts/runner.js'

const OLD_RULE = 'Read-aloud text is prose the Storyteller can speak as written: second person plural or present tense, concrete and sensory (light, sound, smell, temperature, the feel of the crowd), specific to this place in this city tonight. Never generic. Name real-feeling details: a brand of cigarette, a song bleeding through a wall, the exact colour of a neon sign.'
const NEW_NOVELIST = /- A novelist's instincts for story:[^\n]*/
const OLD_NOVELIST = "- A novelist's instincts: subtext, specific sensory detail, people whose wants collide, scenes that turn on a choice. Every SPC you write gets a voice you could pick out of a crowd, a want, a fear and a secret."
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** The system text as it was before 1.6.4 (persona line before 1.7.0). Pure. */
export const oldSystem = s => s.replace(READ_ALOUD_VOICE, `- ${OLD_RULE}`).replace(NEW_NOVELIST, OLD_NOVELIST)

/** What read as purple in the dry runs, per 100 words of read-aloud. Pure. */
export async function score (text) {
  const { purpleMatches } = await import('/modules/vtm-chronicle-forge/scripts/style.js')
  const t = String(text ?? '')
  const words = t.split(/\s+/).filter(Boolean).length
  const found = purpleMatches(t).map(m => `${m.label}: "${m.text}"`)
  const frags = t.split(/(?<=[.!?])\s+/).filter(x => x.split(/\s+/).length <= 4)
  const per = n => (words ? Math.round(n / words * 1000) / 10 : 0)
  return { words, tics: found.length, ticsPer100: per(found.length), fragments: frags.length, fragmentsPer100: per(frags.length), found, frags }
}

export async function run ({ place = null } = {}) {
  if (!game.user.isGM) return ui.notifications.error('Only the GM can run the voice test.')
  const r = getRun() ?? listRuns()[0]
  if (!r) return ui.notifications.error('No Session Runner run to take the table from. Start one first.')
  const where = place ?? placeChoices(r)?.[0]?.name ?? placeChoices(r)?.[0] ?? r.outline?.places?.[0]?.name ?? 'The Lucky Seven'
  ui.notifications.info(`Runner voice test: describing "${where}" twice. This takes a few minutes; the journal "Runner voice test" opens when done.`, { permanent: true })
  const setups = [
    { key: 'A', label: 'Before (old rule, old persona line, House Voice only)', mapSystem: oldSystem, area: 'voice-test.before' },
    { key: 'B', label: 'Now (plain read-aloud rule + Session Runner preset)', mapSystem: s => s, area: 'costoryteller.runner' }
  ]
  const out = []
  for (const s of setups) {
    const t0 = Date.now()
    try {
      const { data } = await placeVoiceSample(r, where, { mapSystem: s.mapSystem, area: s.area })
      const sc = await score(data.readAloud)
      out.push({ ...s, data, sc, secs: Math.round((Date.now() - t0) / 1000) })
      console.log(`Runner voice test ${s.key}`, sc, data.readAloud)
    } catch (err) {
      out.push({ ...s, error: err?.message ?? String(err) })
      console.warn(`Runner voice test ${s.key}`, err)
    }
  }
  const html = `<p>Place: <b>${esc(where)}</b>, from the run "${esc(r.outline?.title || r.focus || r.id)}". Nothing was written to the run.</p>` + out.map(o => o.error
    ? `<h2>${o.key}. ${esc(o.label)}</h2><p>Failed: ${esc(o.error)}</p>`
    : `<h2>${o.key}. ${esc(o.label)}</h2><p><b>${o.sc.ticsPer100}</b> purple tics and <b>${o.sc.fragmentsPer100}</b> fragments per 100 words (${o.sc.words} words, ${o.secs}s)</p>` +
      `<blockquote>${esc(o.data.readAloud).replace(/\n+/g, '</p><p>')}</blockquote>` +
      (o.sc.found.length ? `<p>Tics: ${o.sc.found.map(esc).join(' · ')}</p>` : '') +
      (o.sc.frags.length ? `<p>Fragments: ${o.sc.frags.map(esc).join(' · ')}</p>` : '')).join('')
  const name = 'Runner voice test'
  let j = game.journal.getName(name)
  if (!j) j = await JournalEntry.create({ name, ownership: { default: 0 } })
  await j.createEmbeddedDocuments('JournalEntryPage', [{ name: `${new Date().toLocaleString()} — ${where}`, type: 'text', text: { content: html } }])
  j.sheet.render(true)
  return out
}
