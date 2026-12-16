/**
 * Kept out of the Chronicle (Core 0.9.0).
 *
 * Some actors in the world belong to a different chronicle that uses none of the suite: their sheets
 * should roll like plain wod5e sheets and nothing else. An actor flagged
 * `flags.vtm-chronicle-core.keptOut = true` is skipped by every suite module: no phone, no contacts or
 * numbers, no Beast, Battle Mode, Combat FX or Wire events, no Forge cast, no Co-Storyteller roster,
 * no sheet buttons.
 *
 * Every module checks the flag itself (a one-line helper, so it works whatever order modules load in):
 *   const keptOut = a => !!a?.flags?.['vtm-chronicle-core']?.keptOut
 * Core adds the Actors directory menu entry (GM) and, when an actor is kept out, clears the suite data
 * already saved about it (other modules' flags, Wire and Beast log entries, phone numbers, Co-ST drafts).
 */

const SUITE_ID = 'vtm-chronicle-core'
const FLAG = 'keptOut'

// 2026-12-16: Poorly's three characters from another chronicle (Nicolette, Isabella, Vincenzo), kept out once on the first load.
const FIRST_KEPT_OUT = ['PWdlZjL0igvpmTZI', 'a5XV0BRk4Nl2AGbP', 'nAD0Hp1QJcu3ljS3']

const actorOf = x => (typeof x === 'string' ? game.actors?.get(x) : x) ?? null

/** True when this actor (or actor id) is kept out of the Chronicle. */
export function isKeptOut (actorOrId) {
  return !!actorOf(actorOrId)?.flags?.[SUITE_ID]?.[FLAG]
}

/** Actor ids that are kept out right now. */
export function keptOutIds () {
  return new Set((game.actors?.contents ?? []).filter(a => a.flags?.[SUITE_ID]?.[FLAG]).map(a => a.id))
}

const isSuiteFlag = key => key !== SUITE_ID && (key.startsWith('vtm-chronicle-') || key.startsWith('minds-theater'))

async function safe (label, fn) {
  try { await fn() } catch (err) { console.warn(`${SUITE_ID} | keep out: could not clear ${label}`, err) }
}

/** Clear what the suite already saved about these actors. GM only. */
export async function purgeSuiteData (ids) {
  ids = new Set([...ids].filter(Boolean))
  if (!ids.size || !game.user?.isGM) return
  const has = v => ids.has(v) || (typeof v === 'string' && [...ids].some(id => v === `Actor.${id}`))

  // 1. other suite modules' flags on the actors themselves
  for (const id of ids) {
    const a = game.actors?.get(id)
    if (!a) continue
    const drop = Object.fromEntries(Object.keys(a.flags ?? {}).filter(isSuiteFlag).map(k => [`flags.-=${k}`, null]))
    if (Object.keys(drop).length) await safe(`${a.name}'s flags`, () => a.update(drop))
  }

  // 2. world settings that list events or entries by actor
  const setting = async (mod, key, fix) => {
    if (!game.modules.get(mod)?.active) return
    await safe(`${mod}.${key}`, async () => {
      const was = game.settings.get(mod, key)
      const now = fix(was)
      if (JSON.stringify(now) !== JSON.stringify(was)) await game.settings.set(mod, key, now)
    })
  }
  await setting(SUITE_ID, 'wire', list => (list ?? []).filter(e => !has(e?.actorId)))
  await setting('vtm-chronicle-beast', 'nightLog', list => Array.isArray(list) ? list.filter(e => !has(e?.actorId)) : list)
  await setting('minds-theater', 'actorShelf', list => Array.isArray(list) ? list.filter(u => !has(u)) : list)

  // 3. journal stores: phone numbers, Co-Storyteller prep drafts
  for (const j of game.journal ?? []) {
    const calls = j.flags?.['vtm-chronicle-phone-calls']
    if (calls?.isCallStore && calls.numbers) {
      const gone = Object.keys(calls.numbers).filter(has)
      if (gone.length) await safe('phone numbers', () => j.update(Object.fromEntries(gone.map(id => [`flags.vtm-chronicle-phone-calls.numbers.-=${id}`, null]))))
    }
    const prep = j.flags?.['vtm-chronicle-costoryteller']
    if (prep?.isPrep && Array.isArray(prep.drafts)) {
      const names = new Set([...ids].map(id => game.actors?.get(id)?.name).filter(Boolean))
      const out = p => !has(p?.id) && !names.has(p?.name)
      const drafts = prep.drafts.map(d => ({
        ...d,
        ...(Array.isArray(d?.pcs) ? { pcs: d.pcs.filter(out) } : {}),
        ...(Array.isArray(d?.sheet?.pcs) ? { sheet: { ...d.sheet, pcs: d.sheet.pcs.filter(out) } } : {})
      }))
      if (JSON.stringify(drafts) !== JSON.stringify(prep.drafts)) await safe('Co-Storyteller drafts', () => j.setFlag('vtm-chronicle-costoryteller', 'drafts', drafts))
    }
  }
}

/** Keep an actor out of the Chronicle (true) or bring it back (false). GM only. */
export async function setKeptOut (actorOrId, out = true) {
  const a = actorOf(actorOrId)
  if (!a || !game.user?.isGM) return
  if (out) {
    await a.setFlag(SUITE_ID, FLAG, true)
    await purgeSuiteData([a.id])
  } else {
    await a.unsetFlag(SUITE_ID, FLAG)
  }
  Hooks.callAll(`${SUITE_ID}.keptOut`, a, out)
}

function menuEntries (options) {
  const actorFrom = li => {
    const el = li instanceof HTMLElement ? li : li?.[0]
    const id = el?.dataset?.entryId ?? el?.dataset?.documentId
    return id ? game.actors?.get(id) : null
  }
  options.push(
    {
      name: 'Keep out of the Chronicle',
      icon: '<i class="fa-solid fa-ban"></i>',
      condition: li => game.user.isGM && !!actorFrom(li) && !isKeptOut(actorFrom(li)),
      callback: li => setKeptOut(actorFrom(li), true).then(() => ui.notifications.info(`${actorFrom(li)?.name} is kept out of the Chronicle: the suite ignores this character now.`))
    },
    {
      name: 'Bring back into the Chronicle',
      icon: '<i class="fa-solid fa-rotate-left"></i>',
      condition: li => game.user.isGM && isKeptOut(actorFrom(li)),
      callback: li => setKeptOut(actorFrom(li), false).then(() => ui.notifications.info(`${actorFrom(li)?.name} is back in the Chronicle.`))
    }
  )
}

export function registerKeptOutSettings () {
  game.settings.register(SUITE_ID, 'keptOutSeeded', { scope: 'world', config: false, type: Boolean, default: false })
}

/** The Actors menu entries, and the one-time first keep-out. */
export function installKeptOut () {
  Hooks.on('getActorContextOptions', (app, options) => menuEntries(options))
  Hooks.on('getActorDirectoryEntryContext', (html, options) => menuEntries(options))
}

export async function seedKeptOut () {
  const lead = game.users?.activeGM
  if (!game.user?.isGM || (lead && lead.id !== game.user.id)) return
  let seeded = true
  try { seeded = game.settings.get(SUITE_ID, 'keptOutSeeded') } catch { return }
  if (seeded) return
  const found = FIRST_KEPT_OUT.map(id => game.actors?.get(id)).filter(Boolean)
  for (const a of found) if (!isKeptOut(a)) await a.setFlag(SUITE_ID, FLAG, true)
  if (found.length) await purgeSuiteData(found.map(a => a.id))
  await game.settings.set(SUITE_ID, 'keptOutSeeded', true)
  if (found.length) console.log(`${SUITE_ID} | kept out of the Chronicle: ${found.map(a => a.name).join(', ')}`)
}

export const KeptOut = { is: isKeptOut, ids: keptOutIds, set: setKeptOut, purge: purgeSuiteData, FLAG }
