/**
 * One-off (Poorly approved on 2026-12-16, decision card "Add the sentence"): add one sentence after the
 * NARRATIVE VOICE line of the Chronicle Memory page "STYLE, AESTHETIC & VOICE", so "Cinematic, vivid"
 * stops reaching character profiles, SPC notes and hooks. Nothing else on the page changes.
 *
 *   import('/modules/vtm-chronicle-forge/updates/style-page-scenes.js?v=1').then(m => m.run())
 *   import('/modules/vtm-chronicle-forge/updates/style-page-scenes.js?v=1').then(m => m.restore())
 *
 * run() copies the page into the GM-only journal "Chronicle update backup (STYLE page, 2026-12-16)"
 * first, and does nothing if the sentence is already there. restore() puts the copy back.
 */
const F = 'vtm-chronicle-forge'
const PAGE = 'STYLE, AESTHETIC & VOICE'
const BACKUP = 'Chronicle update backup (STYLE page, 2026-12-16)'
const ANCHOR = "Don't apologize for the excess or flatten it into grim misery."
export const SENTENCE = "This is for scenes and read-aloud. Character profiles, SPC notes, secrets and hooks are written plainly, as a Storyteller's dossier."

/** The text with the sentence added after the anchor, or null when the anchor is missing. Pure. */
export function addSentence (text) {
  const s = String(text ?? '')
  if (s.includes(SENTENCE)) return s
  const i = s.indexOf(ANCHOR)
  if (i < 0) return null
  const at = i + ANCHOR.length
  return `${s.slice(0, at)} ${SENTENCE}${s.slice(at)}`
}

function findPage () {
  const mem = game.journal.find(j => j.getFlag(F, 'isMemory'))
  return mem?.pages.find(p => p.name === PAGE) ?? null
}

export async function run () {
  if (!game.user.isGM) return ui.notifications.error('Only the GM can run this.')
  const page = findPage()
  if (!page) return ui.notifications.error(`No Chronicle Memory page named "${PAGE}".`)
  const content = String(page.text?.content ?? '')
  const markdown = page.text?.markdown
  if (content.includes(SENTENCE)) return ui.notifications.info('The STYLE page already has the sentence. Nothing changed.')
  const newContent = addSentence(content)
  if (newContent === null) return ui.notifications.error('Could not find the end of the NARRATIVE VOICE line, so nothing changed. Tell Claude.')
  const newMarkdown = typeof markdown === 'string' ? (addSentence(markdown) ?? markdown) : markdown
  let backup = game.journal.getName(BACKUP)
  if (!backup) backup = await JournalEntry.create({ name: BACKUP, ownership: { default: 0 } })
  await backup.createEmbeddedDocuments('JournalEntryPage', [{ name: PAGE, type: 'text', text: { content, markdown, format: page.text?.format }, flags: { [F]: { backupOf: page.uuid } } }])
  const update = { 'text.content': newContent }
  if (typeof markdown === 'string') update['text.markdown'] = newMarkdown
  await page.update(update)
  ui.notifications.info('STYLE page updated: the vivid line now covers scenes only. Backup saved.', { permanent: true })
  return true
}

export async function restore () {
  if (!game.user.isGM) return ui.notifications.error('Only the GM can run this.')
  const page = findPage()
  const copy = game.journal.getName(BACKUP)?.pages.contents.at(-1)
  if (!page || !copy) return ui.notifications.error('Nothing to restore.')
  const update = { 'text.content': copy.text.content }
  if (typeof copy.text.markdown === 'string') update['text.markdown'] = copy.text.markdown
  await page.update(update)
  ui.notifications.info('STYLE page restored from the backup.')
  return true
}
