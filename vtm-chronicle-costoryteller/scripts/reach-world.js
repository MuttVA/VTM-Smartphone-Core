/**
 * VtM Chronicle Suite — Co-Storyteller 1.2.0: reach into the whole chronicle
 *
 * read_app reads the suite's apps (Dead Drop, Tinder, Twitter, Airbnb, the
 * bank, the map, contacts, the clock) and read_session the Session Runner.
 * The appliers here write sheet edits, Tinder profiles, Twitter accounts,
 * Airbnb listings and phone contacts, each through its own module's API.
 * What a card made is kept on it (card.made) so Undo can take it back.
 */

import { APPS, editPassage, parseSheetLines, changedValue, changeLine, jobsText, profilesText, matchesText, postsText, holdingsText, pinsText, sessionText } from './reach.js'
import { promptsOf } from './cards.js'
import { findActor } from './tools.js'
import { forgeApi, tableSnapshot, tableText, TABLE_DEFAULTS } from './forge-bridge.js'
import { MODULE_ID } from './store.js'
import { getRun, listPeople, tableNow, allPcs, startRun } from './runner-world.js'
import { picturePrompt } from './runner.js'
import { makePicture } from './pictures.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const lc = s => String(s ?? '').toLowerCase().trim()
const mod = id => { const m = game.modules.get(id); return m?.active ? m : null }
const off = what => `${what} is not active in this world.`
const pcs = () => chronicleActors().filter(a => a.hasPlayerOwner && !['group', 'spc'].includes(a.type))
const nameMap = () => Object.fromEntries(chronicleActors().map(a => [a.id, a.name]))
const money = n => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`
const getProp = (obj, path) => path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj)

/** The player character a name points at (for "whose phone"). */
function findPc (name) {
  const n = lc(name)
  if (!n) return null
  const list = pcs()
  return list.find(a => lc(a.name) === n) ?? list.find(a => lc(a.name).startsWith(n)) ?? list.find(a => lc(a.name).includes(n)) ?? null
}

/** The player whose phone a character is. */
const userOf = actor => game.users?.find(u => !u.isGM && u.character?.id === actor?.id) ?? game.users?.find(u => !u.isGM && actor?.testUserPermission?.(u, 'OWNER')) ?? null

// ------------------------------------------------------------------ reading

export { APPS }

/** read_app: one app, as text. name narrows to a character (or a search, for twitter and map). */
export async function readApp ({ app = '', name = '', status = '' } = {}) {
  switch (lc(app).replace(/[^a-z]/g, '')) {
    case 'deaddrop': case 'jobs': {
      const m = mod('vtm-chronicle-phone-jobs')
      if (!m?.api?.jobs) return off('Dead Drop')
      let jobs = m.api.jobs() ?? []
      const who = name ? findActor(name) : null
      if (who) jobs = jobs.filter(j => j.giverActorId === who.id || j.crew?.includes(who.id) || j.offeredTo?.includes(who.id))
      return jobsText(jobs, nameMap(), { status })
    }
    case 'tinder': case 'dating': {
      const m = mod('vtm-chronicle-phone-dating')
      if (!m?.api?.roster) return off('Tinder')
      const roster = m.api.roster() ?? []
      const pc = name ? findPc(name) : null
      if (pc) return matchesText(pc.name, m.api.matches?.(pc) ?? [], id => roster.find(p => p.id === id)?.name ?? id)
      const secrets = Object.fromEntries(roster.map(p => [p.id, m.api.secret?.(p.id) ?? {}]))
      const list = name ? roster.filter(p => lc(p.name).includes(lc(name))) : roster
      return profilesText(list, secrets, nameMap())
    }
    case 'twitter': case 'nightfeed': case 'feed': {
      const m = mod('vtm-chronicle-phone-feed')
      if (!m?.api?.getPosts) return off('Twitter')
      const heat = m.api.getHeat?.()
      const who = name ? findActor(name) : null
      const parts = [heat ? `Heat ${heat.level}${heat.note ? ` ("${heat.note}")` : ''}` : '']
      if (who) {
        const p = m.api.getProfile?.(who.id)
        parts.push(p ? `${who.name}'s account: @${p.handle ?? '?'}, ${p.followersLabel ?? p.followers ?? 0} followers, ${p.postCount ?? 0} posts${p.isPrivate ? ', private' : ''}${p.bio ? `. Bio: ${p.bio}` : ''}` : `${who.name} has no account.`)
        parts.push(postsText((m.api.getPosts() ?? []).filter(x => x.authorActorId === who.id), { max: 15 }))
      } else {
        parts.push(postsText(m.api.getPosts() ?? [], { query: name }))
        const city = m.api.getCityAccounts?.() ?? []
        if (city.length && !name) parts.push(`City accounts (${city.length}): ${city.slice(0, 30).map(a => `${a.name} @${a.handle}`).join(', ')}${city.length > 30 ? '…' : ''}`)
      }
      return parts.filter(Boolean).join('\n\n')
    }
    case 'airbnb': case 'holdings': {
      const m = mod('vtm-chronicle-phone-holdings')
      if (!m?.api?.state) return off('Airbnb (Holdings)')
      return holdingsText(m.api.state() ?? {}, nameMap())
    }
    case 'bank': case 'money': {
      const bank = mod('vtm-chronicle-phone-bank')
      const life = mod('vtm-chronicle-phone-lifestyle')
      if (!bank?.api?.summary) return off('The bank')
      const who = name ? [findActor(name)].filter(Boolean) : pcs()
      if (!who.length) return 'No characters to read.'
      return who.map(a => {
        const s = bank.api.summary(a) ?? {}
        const f = life?.api?.facts?.(a)
        if (!s.hasAccount) return `- ${a.name}: no bank account`
        return `- ${a.name}: checking ${s.balanceText ?? money(s.balance)}, savings ${s.savingsText ?? money(s.savings)}${s.strain ? `, strained (${s.strain})` : ''}${s.frozen ? ', FROZEN' : ''}${f ? `; bills ${f.count} (${money(f.monthly)}/month${f.owed ? `, ${money(f.owed)} owed` : ''}${f.behind ? ', behind' : ''})` : ''}`
      }).join('\n')
    }
    case 'map': case 'pins': {
      const m = mod('vtm-chronicle-phone-map')
      if (!m?.api?.items) return off('The map')
      return pinsText(m.api.items() ?? [], { query: name })
    }
    case 'contacts': case 'phone': {
      const who = name ? [findPc(name)].filter(Boolean) : pcs()
      if (!who.length) return name ? `No player character called "${name}".` : 'No player characters.'
      return who.map(a => {
        const u = userOf(a)
        const list = u?.getFlag?.('vtm-chronicle-phone-contacts', 'contacts') ?? []
        return `- ${a.name}${u ? '' : ' (no player)'}: ${list.length ? list.map(c => `${c.name}${c.notes ? ` (${String(c.notes).slice(0, 80)})` : ''}`).join(', ') : 'no contacts saved'}`
      }).join('\n')
    }
    case 'clock': case 'time': case 'calendar': {
      const parts = [tableText(tableSnapshot({ parts: TABLE_DEFAULTS }), TABLE_DEFAULTS)]
      try {
        const tonight = mod('vtm-chronicle-phone-calendar')?.api?.getTonight?.()
        const items = Array.isArray(tonight) ? tonight : tonight?.items ?? tonight?.events ?? []
        if (items.length) parts.push(`Tonight on the calendar: ${items.map(e => `${e.time ? `${e.time} ` : ''}${e.text}`).join('; ')}`)
      } catch { /* optional */ }
      const heat = mod('vtm-chronicle-phone-feed')?.api?.getHeat?.()
      if (heat) parts.push(`Heat ${heat.level}${heat.note ? ` ("${heat.note}")` : ''}`)
      return parts.filter(Boolean).join('\n') || 'The clock is not running.'
    }
    default: return `Pick an app: ${APPS.join(', ')}.`
  }
}

/** read_session: tonight's Session Runner log and the people it remembers. */
export function readSession () {
  return sessionText(getRun(), listPeople())
}

// ------------------------------------------------------------------ facts for the auto rule

export function autoFacts (card) {
  const d = card.data ?? {}
  if (card.type === 'sheet') return { pcSheet: !!findActor(d.name)?.hasPlayerOwner }
  if (card.type === 'journal' || (card.type === 'edit' && d.where !== 'memory')) {
    const j = game.journal?.find(x => lc(x.name) === lc(card.type === 'edit' ? d.name : d.journal))
    const shared = !!j && ((j.ownership?.default ?? 0) > 0 || Object.entries(j.ownership ?? {}).some(([k, v]) => k !== 'default' && v > 0 && !game.users?.get(k)?.isGM))
    return { journalShared: shared }
  }
  if (card.type === 'profile') return { shown: !!sameProfile(d.name)?.active }
  if (card.type === 'listing') return { shown: sameListing(d.name) ? !sameListing(d.name).hidden : false }
  return {}
}

/** The Tinder profile / Airbnb listing a card's name already points at (cards update it instead of making a twin). */
const sameProfile = name => (mod('vtm-chronicle-phone-dating')?.api?.roster?.() ?? []).find(p => !p.gone && lc(p.name) === lc(name)) ?? null
const sameListing = name => (mod('vtm-chronicle-phone-holdings')?.api?.state?.()?.listings ?? []).find(l => l && lc(l.name) === lc(name)) ?? null

// ------------------------------------------------------------------ applying

/** Sheet edits ("Hunger = 3"), then the Forge's Revise window when asked. Keeps the old values on card.made. */
export async function applySheet (d, card) {
  const a = findActor(d.name)
  if (!a) throw new Error(`No character called "${d.name}". Fix the name and apply again.`)
  const { changes, bad } = parseSheetLines(d.changes)
  const update = {}
  const rows = []
  const before = {}
  const skipped = []
  const added = []
  const removed = []
  const missing = []
  for (const c of changes) {
    if (c.op === 'addItem') {
      const src = await findItem(c.value)
      if (!src) { missing.push(c.value); continue }
      const [made] = await a.createEmbeddedDocuments('Item', [src])
      if (made) { added.push(made.id); rows.push({ label: 'Added', from: '', to: made.name }) }
      continue
    }
    if (c.op === 'removeItem') {
      const it = a.items.find(i => lc(i.name) === lc(c.value)) ?? a.items.find(i => lc(i.name).includes(lc(c.value)))
      if (!it) { missing.push(c.value); continue }
      removed.push(it.toObject())
      await it.delete()
      rows.push({ label: 'Removed', from: it.name, to: '—' })
      continue
    }
    const cur = getProp(a, c.path)
    if (cur === undefined && !c.text) { skipped.push(c.label); continue }
    const to = changedValue(cur, c)
    if (to === cur) continue
    before[c.path] = cur ?? ''
    update[c.path] = to
    rows.push({ label: c.label, from: cur, to })
  }
  if (Object.keys(update).length) await a.update(update)
  if (card) card.made = { kind: 'sheet', id: a.id, before, added, removed }
  if (d.revise === 'yes') {
    try { forgeApi()?.revise?.(a) } catch (err) { console.warn('Co-Storyteller | revise', err) }
  }
  const parts = [rows.length ? `${a.name}: ${changeLine(rows)}` : `${a.name}: nothing changed`]
  if (skipped.length) parts.push(`not on this sheet: ${skipped.join(', ')}`)
  if (missing.length) parts.push(`not found: ${missing.join(', ')} (open Revise to write it)`)
  if (bad.length) parts.push(`couldn't read: ${bad.join('; ')}`)
  if (d.revise === 'yes') parts.push('opened Revise')
  return parts.join('; ')
}

/** A Tinder profile (off the deck unless live = yes). */
export async function applyProfile (d, card) {
  const m = mod('vtm-chronicle-phone-dating')
  if (!m?.api?.addProfile) throw new Error(off('Tinder'))
  const forActors = d.forActors.map(n => findPc(n)?.id).filter(Boolean)
  // 1.2.1: a profile with this name is updated, keeping what the card leaves blank
  const old = sameProfile(d.name)
  const oldSecret = old ? (m.api.secret?.(old.id) ?? null) : null
  const keep = (v, k) => (v === '' || v == null || (Array.isArray(v) && !v.length) ? old?.[k] : v)
  const active = d.live === 'yes' ? true : d.live === 'no' ? false : (old ? old.active : false)
  const prompts = promptsOf(d.prompts)
  const profile = {
    ...(old ?? {}), name: d.name, age: d.age, job: keep(d.job, 'job'), area: keep(d.area, 'area'), bio: keep(d.bio, 'bio'), prompts: prompts.length ? prompts : old?.prompts ?? [],
    opener: keep(d.opener, 'opener'), intent: keep(d.intent, 'intent'), resonance: old && d.resonance === 'none' ? old.resonance : d.resonance,
    intensity: old && d.intensity === 'none' ? old.intensity : d.intensity, forActors: forActors.length ? forActors : old?.forActors ?? [], active
  }
  const secret = { ...(oldSecret ?? {}), ...(d.interest ? { interest: d.interest } : old ? {} : { interest: 60 }), replyMode: d.replyMode, ...(d.secret ? { secret: d.secret } : {}) }
  const id = await m.api.addProfile(profile, secret)
  if (card) card.made = old ? { kind: 'profileEdit', profile: old, secret: oldSecret } : { kind: 'profile', id }
  const state = active ? `live on Tinder${profile.forActors.length ? ' for the characters named' : ''}` : 'hidden (turn it on in the Roster)'
  return old ? `updated ${d.name}'s Tinder profile, ${state}` : `${d.name}'s Tinder profile saved, ${state}`
}

/** A Twitter account and post history for a character (it goes public). */
export async function applyAccount (d) {
  const m = mod('vtm-chronicle-phone-feed')
  if (!m?.api?.writeSocial) throw new Error(off('Twitter'))
  const a = findActor(d.name)
  if (!a) throw new Error(`No character called "${d.name}".`)
  await m.api.writeSocial(a.id, { mode: 'yes', notes: d.notes, history: d.history })
  return `writing ${a.name}'s Twitter account${d.history !== 'none' ? ' and post history' : ''}`
}

/** An Airbnb listing (hidden unless hidden = no). */
export async function applyListing (d, card) {
  const m = mod('vtm-chronicle-phone-holdings')
  if (!m?.api?.saveListing) throw new Error('This needs Holdings 0.4.6 or later (its saveListing).')
  const host = d.host ? findActor(d.host) : null
  // 1.2.1: a listing with this name is updated, keeping what the card leaves blank
  const old = sameListing(d.name)
  const keep = (v, k) => (v === '' || v == null || v === 0 ? old?.[k] : v)
  const hidden = d.hidden === 'yes' ? true : d.hidden === 'no' ? false : (old ? !!old.hidden : true)
  const res = await m.api.saveListing({
    ...(old ?? {}), name: d.name, type: d.type, area: keep(d.area, 'area'), address: keep(d.address, 'address'), blurb: keep(d.blurb, 'blurb'), price: keep(d.price, 'price') ?? 0, rent: keep(d.rent, 'rent') ?? 0, rentEvery: d.rentEvery,
    haven: keep(d.haven, 'haven') ?? 0, herd: keep(d.herd, 'herd') ?? 0, hidden, host: d.host ? { name: host?.name ?? d.host, actorId: host?.id ?? null } : old?.host ?? null
  })
  if (res?.status !== 'ok') throw new Error('Airbnb could not save the listing.')
  if (card) card.made = old ? { kind: 'listingEdit', listing: old } : { kind: 'listing', id: res.id }
  return `${d.name} ${old ? 'updated' : 'saved'} in Airbnb${hidden ? ', hidden from players' : ', listed'}`
}

/** A contact in a player character's phone. */
export async function applyContact (d) {
  const pc = findPc(d.owner)
  if (!pc) throw new Error(`No player character called "${d.owner}".`)
  const who = findActor(d.name)
  if (!who) throw new Error(`No character called "${d.name}" (make the SPC first).`)
  const user = userOf(pc)
  if (!user) throw new Error(`${pc.name} has no player, so no phone.`)
  const list = foundry.utils.deepClone(user.getFlag('vtm-chronicle-phone-contacts', 'contacts') ?? [])
  const i = list.findIndex(c => c.actorId === who.id)
  if (d.remove === 'yes') {
    if (i < 0) return `${who.name} was not in ${pc.name}'s contacts`
    list.splice(i, 1)
    await user.setFlag('vtm-chronicle-phone-contacts', 'contacts', list)
    return `removed ${who.name} from ${pc.name}'s contacts`
  }
  if (i >= 0) {
    if (d.shownAs) list[i].name = d.shownAs
    if (d.notes) list[i].notes = `${list[i].notes ? `${list[i].notes}\n` : ''}${d.notes}`
  } else {
    list.push({ id: foundry.utils.randomID(), name: d.shownAs || who.name, actorId: who.id, img: '', ...(d.notes ? { notes: d.notes } : {}) })
  }
  await user.setFlag('vtm-chronicle-phone-contacts', 'contacts', list)
  return i >= 0 ? `updated ${who.name} in ${pc.name}'s contacts` : `${who.name} saved in ${pc.name}'s contacts`
}

/** 1.2.1: settle a Dead Drop job (pays the crew and texts them through Dead Drop). */
export async function applySettle (d) {
  const m = mod('vtm-chronicle-phone-jobs')
  if (!m?.api?.resolve) throw new Error(off('Dead Drop'))
  const jobs = m.api.jobs() ?? []
  const live = j => ['offered', 'active', 'draft', 'waiting'].includes(j.status)
  const job = jobs.find(j => j.id === d.job) ?? jobs.filter(live).find(j => lc(j.title) === lc(d.job)) ?? jobs.filter(live).find(j => lc(j.title).includes(lc(d.job)))
  if (!job) throw new Error(`No open Dead Drop job called "${d.job}".`)
  const res = await m.api.resolve(job.id, d.outcome, d.note, { grade: d.grade })
  if (res?.status !== 'ok') throw new Error(`Dead Drop could not settle "${job.title}" (it is ${job.status}).`)
  return `"${job.title}" ${d.outcome === 'done' ? `done (${d.grade})` : d.outcome}`
}

/** 1.2.1: the city's Heat. */
export async function applyHeat (d) {
  const m = mod('vtm-chronicle-phone-feed')
  if (!m?.api?.setHeat) throw new Error(off('Twitter'))
  const was = m.api.getHeat?.()?.level
  await m.api.setHeat({ level: d.level, ...(d.note ? { note: d.note } : {}) })
  return `Heat ${was ?? '?'} → ${d.level}`
}

// ------------------------------------------------------------------ 1.3.0: everything else

/** An item for a sheet by name: the world's items first, then every Item compendium. Returns plain data or null. */
export async function findItem (name) {
  const n = lc(name)
  const world = (game.items?.contents ?? []).find(i => lc(i.name) === n)
  if (world) return world.toObject()
  for (const pack of game.packs?.filter?.(p => p.documentName === 'Item') ?? []) {
    const index = await pack.getIndex()
    const hit = index.find(e => lc(e.name) === n)
    if (hit) return (await pack.getDocument(hit._id))?.toObject() ?? null
  }
  return null
}

/** Money into or out of a character's bank account. */
export async function applyMoney (d) {
  const m = mod('vtm-chronicle-phone-bank')
  if (!m?.api?.deposit) throw new Error(off('The bank'))
  const a = findActor(d.who)
  if (!a) throw new Error(`No character called "${d.who}".`)
  const res = await m.api[d.how]({ actorId: a.id, amount: d.amount, from: d.from || (d.how === 'deposit' ? 'Transfer' : 'Card payment'), meta: d.note, account: d.account })
  if (res?.status && res.status !== 'ok') throw new Error(`The bank refused it${res.reason ? ` (${res.reason})` : ''}.`)
  return `${d.how === 'deposit' ? 'paid' : 'charged'} ${a.name} $${d.amount.toLocaleString('en-US')} (${d.account})`
}

/** The date key for "tonight" / "tomorrow" / "2024-10-31". */
function eventKey (cal, date, time) {
  const t = lc(date)
  if (!t || t === 'tonight' || t === 'today') return cal.tonightKey?.(time) ?? cal.dateKey?.()
  const now = cal.getCurrentDate?.() ?? new Date()
  if (t === 'tomorrow') { const n = new Date(now); n.setDate(n.getDate() + 1); return cal.dateKey(n) }
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t)
  if (m) return `${Number(m[1])}-${Number(m[2])}-${Number(m[3])}`
  throw new Error(`Can't read the date "${date}" (use tonight, tomorrow or YYYY-MM-DD).`)
}

export async function applyEvent (d, card) {
  const cal = mod('vtm-chronicle-phone-calendar')?.api
  if (!cal?.addEvent) throw new Error(off('The calendar'))
  const key = eventKey(cal, d.date, d.time)
  const ev = await cal.addEvent(key, d.text, { time: d.time || undefined, place: d.place || undefined, private: d.private === 'yes' })
  if (!ev) throw new Error('The calendar did not save it.')
  if (card) card.made = { kind: 'event', id: ev.id }
  return `on the calendar ${key}${d.time ? ` at ${d.time}` : ''}${d.private === 'yes' ? ' (GM only)' : ''}`
}

/** Move the chronicle clock: "+30m", "+2h", "23:30", "dusk", "dawn". */
export async function applyTime (d) {
  const cal = mod('vtm-chronicle-phone-calendar')?.api
  if (!cal?.advanceSeconds) throw new Error(off('The calendar'))
  const t = lc(d.to)
  const rel = /^\+\s*(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hrs?|hours?)$/.exec(t)
  const hm = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(t)
  if (rel) await cal.advanceSeconds(Math.round(Number(rel[1]) * (rel[2].startsWith('h') ? 3600 : 60)))
  else if (t === 'dusk' || t === 'dawn') await cal.advanceToSun(t)
  else if (hm) {
    let h = Number(hm[1])
    if (hm[3] === 'pm' && h < 12) h += 12
    if (hm[3] === 'am' && h === 12) h = 0
    await cal.advanceToHour(h, Number(hm[2] ?? 0))
  } else throw new Error(`Can't read "${d.to}" (use +30m, +2h, 23:30, dusk or dawn).`)
  const now = cal.getCurrentDate?.()
  return `clock moved to ${now && cal.formatTime ? cal.formatTime(now) : d.to}`
}

export async function applyWeather (d) {
  const w = mod('vtm-chronicle-phone-weather')?.api
  if (!w?.setWeatherState) throw new Error(off('Weather'))
  if (d.roll === 'yes') { const r = await w.rollWeather(); return `rolled: ${r?.condition ?? '?'}${r?.temp != null ? `, ${r.temp}°F` : ''}` }
  await w.setWeatherState({ ...(d.condition ? { condition: d.condition } : {}), ...(d.temp !== '' ? { temp: Number(d.temp) } : {}) })
  return `weather now ${[d.condition, d.temp !== '' && `${d.temp}°F`].filter(Boolean).join(', ')}`
}

export async function applyGrant (d) {
  const m = mod('vtm-chronicle-phone-holdings')
  if (!m?.api?.grant) throw new Error(off('Airbnb (Holdings)'))
  const l = sameListing(d.listing) ?? (m.api.state()?.listings ?? []).find(x => lc(x.name).includes(lc(d.listing)))
  if (!l) throw new Error(`No Airbnb listing called "${d.listing}".`)
  const owner = findActor(d.to)
  if (!owner) throw new Error(`No character or coterie called "${d.to}".`)
  const res = await m.api.grant(l.id, owner.id, { tenure: d.tenure, bills: d.bills === 'yes' })
  if (res?.status && res.status !== 'ok') throw new Error(`Airbnb could not hand it over${res.reason ? ` (${res.reason})` : ''}.`)
  return `${l.name} now ${d.tenure === 'rent' ? 'rented by' : d.tenure === 'squat' ? 'squatted by' : 'held by'} ${owner.name}`
}

export async function applyBill (d) {
  const m = mod('vtm-chronicle-phone-lifestyle')
  if (!m?.api?.addBill) throw new Error(off('Lifestyle'))
  const a = findActor(d.who)
  if (!a) throw new Error(`No character called "${d.who}".`)
  const bills = m.api.plan(a)?.bills ?? []
  const same = bills.find(b => lc(b.name) === lc(d.name))
  if (d.remove === 'yes') {
    if (!same) throw new Error(`${a.name} has no bill called "${d.name}".`)
    await m.api.removeBill(a, same.id)
    return `dropped ${same.name} from ${a.name}'s bills`
  }
  await m.api.addBill(a, { ...(same ?? {}), name: d.name, payee: d.payee || same?.payee || '', amount: d.amount, every: d.every })
  return `${same ? 'changed' : 'added'} ${d.name}: $${d.amount.toLocaleString('en-US')}/${d.every} on ${a.name}'s plan`
}

/** A Twitter profile key for a name: a character's actor id, or a city account's p_<handle>. */
function feedKey (feed, name) {
  const a = findActor(name)
  if (a) return { key: a.id, label: a.name }
  const city = feed.cityAccount?.(name)
  if (city) return { key: `p_${city.handle}`, label: `${city.name} (@${city.handle})` }
  return null
}

export async function applyDm (d) {
  const feed = mod('vtm-chronicle-phone-feed')?.api
  if (!feed?.sendMessage) throw new Error(off('Twitter'))
  const from = feedKey(feed, d.from)
  const to = feedKey(feed, d.to)
  if (!from) throw new Error(`No character or city account called "${d.from}".`)
  if (!to) throw new Error(`No character called "${d.to}".`)
  const ok = await feed.sendMessage(from.key, to.key, d.text)
  if (!ok) throw new Error('Twitter did not send the DM.')
  return `DM from ${from.label} to ${to.label}`
}

export async function applyScene (d) {
  const all = game.scenes?.contents ?? []
  const s = all.find(x => lc(x.name) === lc(d.name)) ?? all.find(x => lc(x.name).includes(lc(d.name)))
  if (!s) throw new Error(`No scene called "${d.name}".`)
  await s.activate()
  return `switched everyone to ${s.name}`
}

const MARKDOWN = () => globalThis.CONST?.JOURNAL_ENTRY_PAGE_FORMATS?.MARKDOWN ?? 2

/** 1.8.1: change words in place in a journal page (any format) or a Memory section. Undo puts the old text back. */
export async function applyEdit (d, card, { sections, update } = {}) {
  if (d.where === 'memory') {
    const s = sections().find(x => lc(x.title) === lc(d.name)) ?? sections().find(x => lc(x.title).includes(lc(d.name)))
    if (!s) throw new Error(`No Memory section called "${d.name}".`)
    const next = editPassage(s.text, d.find, d.replace)
    if (next == null) throw new Error(`Couldn't find those exact words (once) in "${s.title}". Open the card and fix the quote.`)
    if (card) card.made = { kind: 'section', id: s.id, text: s.text }
    await update(s.id, { text: next })
    return `changed the words in Memory › ${s.title}`
  }
  const all = game.journal?.contents ?? []
  const j = all.find(x => lc(x.name) === lc(d.name)) ?? all.find(x => lc(x.name).includes(lc(d.name)))
  if (!j) throw new Error(`No journal called "${d.name}".`)
  const pages = j.pages.contents.filter(p => p.type === 'text')
  const named = d.page ? pages.filter(p => lc(p.name) === lc(d.page) || lc(p.name).includes(lc(d.page))) : []
  for (const p of (named.length ? named : pages)) {
    const md = p.text?.format === MARKDOWN() || (!p.text?.content && p.text?.markdown)
    const next = md ? editPassage(String(p.text?.markdown ?? ''), d.find, d.replace) : editPassage(String(p.text?.content ?? ''), d.find, d.replace, { html: true })
    if (next == null) continue
    if (card) card.made = { kind: 'pageText', journalId: j.id, pageId: p.id, text: foundry.utils.deepClone(p.text ?? {}) }
    await p.update(md ? { 'text.markdown': next } : { 'text.content': next })
    return `changed the words in ${j.name} › ${p.name}`
  }
  throw new Error(`Couldn't find those exact words (once) in "${j.name}"${d.page ? ` › ${d.page}` : ''}. Open the card and fix the quote.`)
}

/**
 * 1.8.0: start tonight's run from a card, with the plan agreed in Talk. Opens the Run tab and starts there
 * (so the progress and Stop show), without waiting for the outline (a few minutes).
 */
export function applySession (d) {
  if (getRun()) throw new Error('A session is already running. Close it or end it first, then apply this again.')
  const pcs = allPcs()
  // NFKC: "Dr. Sailor Sinclair / 𝐒𝐚𝐥𝐞𝐦" answers to "Salem"
  const low = n => String(n ?? '').normalize('NFKC').toLowerCase().trim()
  const want = (d.who ?? []).map(low).filter(Boolean)
  const picked = want.length ? pcs.filter(p => want.some(w => low(p.name).includes(w) || w.includes(low(p.name).split(' ')[0]))) : pcs
  if (want.length && !picked.length) throw new Error(`None of these are player characters: ${d.who.join(', ')}.`)
  const args = { focus: d.focus ?? '', plan: d.plan ?? '', pcIds: picked.map(p => p.id), minutes: Math.round((Number(d.hours) || 4) * 60) }
  const app = game.modules.get(MODULE_ID)?.api?.open?.({ tab: 'run' })
  const go = (signal, onStatus) => startRun(args, { signal, onStatus })
  if (app?.work) app.work(game.i18n.localize(`${MODULE_ID}.Runner.Starting`), go)
  else go(undefined, () => {}).catch(err => console.error(`${MODULE_ID} | start session`, err))
  return `Starting the session with ${picked.map(p => p.name).join(', ') || 'no one'}: the Run tab is writing the outline`
}

const pictureNow = () => { try { const t = tableNow(getRun()); return { time: t.time, weather: t.weather } } catch { return {} } }

/** 1.6.0: a picture of a place, made by Scene Scout's Generate. Doesn't wait for the picture (about a minute). */
export function applyPicture (d, card) {
  const prompt = picturePrompt({ name: d.place, sight: d.description }, pictureNow())
  makePicture(`card:${card?.id || Date.now()}`, { prompt, title: d.place })
  return `Scene Scout is making a picture of ${d.place || 'the place'} (about a minute)`
}

/** Delete something, keeping a copy on the card for Undo. */
export async function applyRemove (d, card) {
  const n = d.name
  const keep = (what, backup, extra = {}) => { if (card) card.made = { kind: 'deleted', what, backup, ...extra } }
  switch (d.kind) {
    case 'actor': {
      const a = game.actors.get(n) ?? findActor(n)
      if (!a) throw new Error(`No character called "${n}".`)
      if (lc(a.name) !== lc(n) && a.id !== n) throw new Error(`Give the exact name to delete (closest is "${a.name}").`)
      keep('actor', a.toObject()); await a.delete(); return `deleted ${a.name}`
    }
    case 'journal': {
      const j = game.journal.get(n) ?? game.journal.find(x => lc(x.name) === lc(n))
      if (!j) throw new Error(`No journal called exactly "${n}".`)
      keep('journal', j.toObject()); await j.delete(); return `deleted the journal ${j.name}`
    }
    case 'job': {
      const api = mod('vtm-chronicle-phone-jobs')?.api
      const j = (api?.jobs?.() ?? []).find(x => x.id === n || lc(x.title) === lc(n))
      if (!j) throw new Error(`No Dead Drop job called "${n}".`)
      if (!(await api.remove(j.id))) throw new Error(`"${j.title}" was already sent; cancel it with a Settle card instead.`)
      keep('job', j); return `deleted the draft "${j.title}"`
    }
    case 'profile': {
      const api = mod('vtm-chronicle-phone-dating')?.api
      const p = (api?.roster?.() ?? []).find(x => x.id === n || lc(x.name) === lc(n))
      if (!p) throw new Error(`No Tinder profile called "${n}".`)
      keep('profile', { profile: p, secret: api.secret?.(p.id) ?? null }); await api.removeProfile(p.id); return `deleted ${p.name}'s Tinder profile`
    }
    case 'listing': {
      const api = mod('vtm-chronicle-phone-holdings')?.api
      const l = (api?.state?.()?.listings ?? []).find(x => x.id === n || lc(x.name) === lc(n))
      if (!l) throw new Error(`No Airbnb listing called "${n}".`)
      keep('listing', l); await api.deleteListing(l.id); return `deleted the listing ${l.name}`
    }
    case 'pin': {
      const api = mod('vtm-chronicle-phone-map')?.api
      const p = (api?.items?.() ?? []).find(x => x.id === n || lc(x.label) === lc(n))
      if (!p) throw new Error(`No map pin called "${n}".`)
      keep('pin', p); await api.removePin(p.id); return `removed the pin ${p.label}`
    }
    case 'event': {
      const cal = mod('vtm-chronicle-phone-calendar')?.api
      const e = (cal?.getEvents?.() ?? []).find(x => x.id === n || lc(x.text) === lc(n))
      if (!e) throw new Error(`No calendar event called "${n}".`)
      keep('event', e); await cal.removeEvent(e.id); return `removed "${e.text}" from the calendar`
    }
    case 'contact': {
      const pc = findPc(d.owner)
      const user = pc ? userOf(pc) : null
      if (!user) throw new Error('Say whose phone (a player character with a player).')
      const list = user.getFlag('vtm-chronicle-phone-contacts', 'contacts') ?? []
      const c = list.find(x => x.id === n || lc(x.name) === lc(n))
      if (!c) throw new Error(`${pc.name} has no contact called "${n}".`)
      keep('contact', c, { userId: user.id }); await user.setFlag('vtm-chronicle-phone-contacts', 'contacts', list.filter(x => x !== c)); return `removed ${c.name} from ${pc.name}'s contacts`
    }
    default: throw new Error('Pick what kind of thing to delete.')
  }
}

/** Take back what a card made (card.made). */
export async function undoMade (made) {
  switch (made?.kind) {
    case 'sheet': {
      const a = game.actors.get(made.id)
      if (a && Object.keys(made.before ?? {}).length) await a.update(made.before)
      if (a && made.added?.length) await a.deleteEmbeddedDocuments('Item', made.added.filter(id => a.items.get(id)))
      if (a && made.removed?.length) await a.createEmbeddedDocuments('Item', made.removed, { keepId: true })
      return
    }
    case 'pin': await mod('vtm-chronicle-phone-map')?.api?.removePin?.(made.id); return
    case 'event': await mod('vtm-chronicle-phone-calendar')?.api?.removeEvent?.(made.id); return
    case 'deleted': {
      const b = made.backup
      if (made.what === 'actor') await Actor.create(b, { keepId: true })
      else if (made.what === 'journal') await JournalEntry.create(b, { keepId: true })
      else if (made.what === 'job') await mod('vtm-chronicle-phone-jobs')?.api?.create?.(b)
      else if (made.what === 'profile') await mod('vtm-chronicle-phone-dating')?.api?.addProfile?.(b.profile, b.secret)
      else if (made.what === 'listing') await mod('vtm-chronicle-phone-holdings')?.api?.saveListing?.(b)
      else if (made.what === 'event') await mod('vtm-chronicle-phone-calendar')?.api?.addEvent?.(b.dateKey, b.text, b)
      else if (made.what === 'pin') await mod('vtm-chronicle-phone-map')?.api?.addPin?.(b)
      else if (made.what === 'contact') { const u = game.users.get(made.userId); if (u) await u.setFlag('vtm-chronicle-phone-contacts', 'contacts', [...(u.getFlag('vtm-chronicle-phone-contacts', 'contacts') ?? []), b]) }
      return
    }
    case 'actors':
      for (const id of made.ids ?? []) await game.actors.get(id)?.delete()
      return
    case 'job': {
      const ok = await mod('vtm-chronicle-phone-jobs')?.api?.remove?.(made.id)
      if (!ok) throw new Error('The job was already sent or taken, so it stays. Cancel it in Dispatch.')
      return
    }
    case 'profile': await mod('vtm-chronicle-phone-dating')?.api?.removeProfile?.(made.id); return
    case 'listing': await mod('vtm-chronicle-phone-holdings')?.api?.deleteListing?.(made.id); return
    case 'profileEdit': await mod('vtm-chronicle-phone-dating')?.api?.addProfile?.(made.profile, made.secret); return
    case 'listingEdit': await mod('vtm-chronicle-phone-holdings')?.api?.saveListing?.(made.listing); return
    default: throw new Error('Nothing to undo for this card.')
  }
}
