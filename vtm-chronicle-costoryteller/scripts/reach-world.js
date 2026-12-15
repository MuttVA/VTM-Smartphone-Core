/**
 * VtM Chronicle Suite — Co-Storyteller 1.2.0: reach into the whole chronicle
 *
 * read_app reads the suite's apps (Dead Drop, Tinder, Twitter, Airbnb, the
 * bank, the map, contacts, the clock) and read_session the Session Runner.
 * The appliers here write sheet edits, Tinder profiles, Twitter accounts,
 * Airbnb listings and phone contacts, each through its own module's API.
 * What a card made is kept on it (card.made) so Undo can take it back.
 */

import { parseSheetLines, changedValue, changeLine, jobsText, profilesText, matchesText, postsText, holdingsText, pinsText, sessionText } from './reach.js'
import { promptsOf } from './cards.js'
import { findActor } from './tools.js'
import { forgeApi, tableSnapshot, tableText, TABLE_DEFAULTS } from './forge-bridge.js'
import { getRun, listPeople } from './runner-world.js'

const lc = s => String(s ?? '').toLowerCase().trim()
const mod = id => { const m = game.modules.get(id); return m?.active ? m : null }
const off = what => `${what} is not active in this world.`
const pcs = () => (game.actors?.contents ?? []).filter(a => a.hasPlayerOwner && !['group', 'spc'].includes(a.type))
const nameMap = () => Object.fromEntries((game.actors?.contents ?? []).map(a => [a.id, a.name]))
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

export const APPS = ['deaddrop', 'tinder', 'twitter', 'airbnb', 'bank', 'map', 'contacts', 'clock']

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
  if (card.type === 'journal') {
    const j = game.journal?.find(x => lc(x.name) === lc(d.journal))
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
  for (const c of changes) {
    const cur = getProp(a, c.path)
    if (cur === undefined && !c.text) { skipped.push(c.label); continue }
    const to = changedValue(cur, c)
    if (to === cur) continue
    before[c.path] = cur ?? ''
    update[c.path] = to
    rows.push({ label: c.label, from: cur, to })
  }
  if (Object.keys(update).length) await a.update(update)
  if (card) card.made = { kind: 'sheet', id: a.id, before }
  if (d.revise === 'yes') {
    try { forgeApi()?.revise?.(a) } catch (err) { console.warn('Co-Storyteller | revise', err) }
  }
  const parts = [rows.length ? `${a.name}: ${changeLine(rows)}` : `${a.name}: nothing changed`]
  if (skipped.length) parts.push(`not on this sheet: ${skipped.join(', ')}`)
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

/** Take back what a card made (card.made). */
export async function undoMade (made) {
  switch (made?.kind) {
    case 'sheet': {
      const a = game.actors.get(made.id)
      if (a && Object.keys(made.before ?? {}).length) await a.update(made.before)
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
