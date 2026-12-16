/**
 * Session Runner dry run (2026-12-16). Runs one test session with the GM's own AI connection and
 * presets, so the writing can be judged as it really comes out. GM console:
 *
 *   import('/modules/vtm-chronicle-costoryteller/updates/dry-run.js').then(m => m.run())
 *
 * Nothing reaches players (no chat posts, texts or rolls). The test run stays in the Runner's list
 * as "DRY RUN" so it can be read, then it is deleted. What the Runner remembers about people met and
 * the used real names are put back as they were at the end.
 */
const W = '/modules/vtm-chronicle-costoryteller/scripts/runner-world.js'
const ST = 'vtm-chronicle-costoryteller'

export async function run () {
  if (!game.user.isGM) return ui.notifications.error('GM only')
  const w = await import(W)
  const store = game.journal.find(j => j.flags?.[ST]?.isRunner)
  const peopleBefore = foundry.utils.deepClone(store?.getFlag(ST, 'people') ?? {})
  let namesBefore = null
  try { namesBefore = foundry.utils.deepClone(game.settings.get('vtm-chronicle-forge', 'realNamesStore')) } catch {}
  const pcIds = w.allPcs().filter(p => ['Astraea Vasiliou', 'Graves', 'Melony Martins', 'Velvet'].includes(p.name)).map(p => p.id)
  const times = []
  const step = async (label, fn) => {
    const t0 = Date.now()
    ui.notifications.info(`Dry run: ${label}…`)
    try { const r = await fn(); times.push(`${label}: ${Math.round((Date.now() - t0) / 1000)}s`); return r } catch (err) { times.push(`${label}: FAILED ${err.message}`); console.error('dry run', label, err); return null }
  }
  const focus = 'DRY RUN. Velvet and Graves look for Sunday Love on the Westside for Pretty Ricky. Astraea and Melony work the domain race for the Lucky Seven.'
  const r = await step('outline', () => w.startRun({ focus, pcIds, minutes: 240 }))
  const runNow = w.getRun()
  if (!runNow) { ui.notifications.error('Dry run: no run started'); return times }
  await step('place', () => w.describePlace(runNow, 'The strip club on the Westside where Sunday Love used to dance', { doing: 'Velvet and Graves walk in asking about Sunday Love' }))
  const d = await step('dialogue', () => w.writeDialogue(runNow, 'Pretty Ricky', { situation: 'Velvet and Graves call Ricky from the club to ask what exactly he gave Sunday Love' }))
  if (d?.id) await step('dialogue turn', () => w.continueDialogue(runNow, d.id, 'Graves: "What did you give her, Ricky? Money, blood, or something worse? I need to know what I am taking back."'))
  await step('encounter', () => w.writeEncounter(runNow))
  await step('event', () => w.writeEvent(runNow))
  await step('mission', () => w.writeMission(runNow, null, { about: 'domain race work Astraea and Melony could take on for a Primogen' }))
  w.logNote(runNow, `DRY RUN timings: ${times.join(' | ')}`)
  await w.saveRun({ now: true })
  // leave the run in the list for reading, but not as the current run
  await game.settings.set(ST, 'runner', {})
  if (store) { await store.unsetFlag(ST, 'people'); await store.setFlag(ST, 'people', peopleBefore) }
  if (namesBefore) await game.settings.set('vtm-chronicle-forge', 'realNamesStore', namesBefore)
  ui.notifications.info('Dry run done. Tell Claude.')
  console.log('DRY RUN', runNow.id, times)
  return { id: runNow.id, times }
}
