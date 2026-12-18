/**
 * VtM Chronicle Suite — Forge: carry out a character's "Phone & city" plan (0.62.0)
 *
 * Calls (number, caller ID), Contacts (who has them saved), Nocturne Maps (pins),
 * Airbnb/Holdings (places they hold) and Tinder (a profile on the deck), each only
 * when its module is on, through each app's public api. GM only.
 *
 * What was made is kept on the actor (flag phone: { plan, made, done, at }) so a second
 * run skips what is already there and Undo takes it all back. Nothing here texts,
 * rings or notifies a player.
 */

import { MODULE_ID } from './ai.js'
import { phoneChosen, phoneDigits, formatPhone, matchByName, PLACE_SHOW } from './phone-plan.js'

export const PHONE_APPS = {
  calls: 'vtm-chronicle-phone-calls',
  contacts: 'vtm-chronicle-phone-contacts',
  map: 'vtm-chronicle-phone-map',
  airbnb: 'vtm-chronicle-phone-holdings',
  tinder: 'vtm-chronicle-phone-dating'
}
const APP_LABEL = { calls: 'Calls', contacts: 'Contacts', map: 'Nocturne Maps', airbnb: 'Airbnb', tinder: 'Tinder' }
const FLAG = 'phone'
const lc = s => String(s ?? '').toLowerCase().trim()
const api = key => {
  const mod = game.modules.get(PHONE_APPS[key])
  return mod?.active ? mod.api ?? null : null
}

/** Which of the five apps are on: { calls: true, ... }. */
export function phoneAppsOn () {
  return Object.fromEntries(Object.keys(PHONE_APPS).map(k => [k, !!game.modules.get(PHONE_APPS[k])?.active]))
}
export const anyPhoneAppOn = () => Object.values(phoneAppsOn()).some(Boolean)

/** The last setup kept on an actor, or null. */
export const phoneSetupOf = actor => actor?.getFlag?.(MODULE_ID, FLAG) ?? null

const people = self => (game.actors?.contents ?? []).filter(a => a.id !== self?.id && a.type !== 'group' && a.name && !a.flags?.['vtm-chronicle-core']?.keptOut).map(a => ({ id: a.id, name: a.name }))

// The Las Vegas valley, for the address search: west, south, east, north
const VEGAS = [-115.45, 35.95, -114.85, 36.4]

/** Where a place is: an existing map pin or Airbnb listing of that name first, then the map's own address search. */
async function locate (where) {
  const n = lc(where)
  if (!n) return null
  const pin = (api('map')?.items?.() ?? []).find(i => i.type === 'marker' && lc(i.label) === n && Number.isFinite(i.lat))
  if (pin) return { lat: pin.lat, lng: pin.lng, address: pin.address || pin.label }
  if (!game.modules.get(PHONE_APPS.map)?.active) return null
  try {
    const geo = await import('../../vtm-chronicle-phone-map/scripts/v2/geo2.js')
    const q = /las vegas|henderson|nevada|\bnv\b/i.test(where) ? where : `${where}, Las Vegas`
    let hits = geo.hasKey?.() ? await geo.geocode(q, { box: VEGAS, full: true, limit: 1 }) : []
    if (!hits?.length) hits = await geo.photon(q, { box: VEGAS, limit: 1 })
    const p = hits?.[0]
    if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null
    return { lat: p.lat, lng: p.lng, address: [p.name, p.address].filter(x => typeof x === 'string' && x).join(', ') || where }
  } catch (err) {
    console.warn(`${MODULE_ID} | phone setup: address search`, err)
    return null
  }
}

/** The coterie a "coterie" pin is for: the one picked on the tab, else a group the character is in. */
function coterieOf (actor, coterieId) {
  if (coterieId && game.actors.get(coterieId)) return coterieId
  const g = (game.actors?.contents ?? []).find(a => a.type === 'group' && (a.system?.members ?? a.system?.groupMembers ?? []).some?.(m => (m?.id ?? m?.uuid ?? m) === actor.id || String(m?.uuid ?? m).endsWith(actor.id)))
  return g?.id ?? null
}

/**
 * Carry out a plan for an actor. opts: { coterieId }. Returns { lines: [{ ok, app, text }] }
 * and keeps what it made on the actor for Undo.
 */
export async function applyPhone (actor, plan, { coterieId = '' } = {}) {
  if (!game.user.isGM) throw new Error('Only the Storyteller can set up phones.')
  if (!actor || !phoneChosen(plan)) return { lines: [] }
  const old = phoneSetupOf(actor) ?? {}
  const made = foundry.utils.deepClone(old.made ?? {})
  made.pins ??= {}
  made.airbnb ??= {}
  made.contacts ??= []
  const lines = []
  const say = (ok, app, text) => lines.push({ ok, app, text })
  const off = app => say(false, app, `${APP_LABEL[app]} is off, so this was skipped.`)
  const folks = people(actor)

  // ---- Calls
  if (plan.number || plan.hideCallerId) {
    const calls = api('calls')
    if (!calls?.setNumber) off('calls')
    else {
      if (plan.number) {
        const before = calls.numberOf?.(actor.id) ?? ''
        if (phoneDigits(before) === phoneDigits(plan.number)) say(true, 'calls', `Number is already ${plan.number}.`)
        else {
          const err = await calls.setNumber(actor.id, phoneDigits(plan.number))
          if (err) say(false, 'calls', `Number ${plan.number}: ${err}`)
          else {
            if (!made.number) made.number = { prev: phoneDigits(before) }
            say(true, 'calls', `Number set to ${plan.number}.`)
          }
        }
      }
      if (plan.hideCallerId && calls.setHideId) {
        if (!calls.hidesId?.(actor.id)) {
          await calls.setHideId(actor.id, true)
          made.hideId = true
        }
        say(true, 'calls', 'Their calls show "No caller ID".')
      }
    }
  }

  // ---- Contacts
  if (plan.contacts?.length) {
    const contacts = api('contacts')
    if (!contacts?.addContact) off('contacts')
    else {
      for (const c of plan.contacts) {
        const owner = matchByName(c.who, folks)
        if (!owner) { say(false, 'contacts', `No single character called "${c.who}", so no one's phone got them.`); continue }
        const res = await contacts.addContact(owner.id, { actorId: actor.id, name: c.as || actor.name, titles: c.title ? [c.title] : [], notes: c.note, favorite: c.favorite })
        for (const r of res) if (r.added) made.contacts.push({ ref: r.ref, contactId: r.contactId })
        say(!!res.length, 'contacts', res.length ? `Saved in ${owner.name}'s phone as "${c.as || actor.name}"${c.favorite ? ', starred' : ''}.` : `Couldn't save them in ${owner.name}'s phone.`)
      }
    }
  }

  // ---- Nocturne Maps
  if (plan.places?.length) {
    const maps = api('map')
    if (!maps?.addPin) off('map')
    else {
      const have = new Set((maps.items?.() ?? []).map(i => i.id))
      for (const x of plan.places) {
        const key = lc(x.label)
        if (made.pins[key] && have.has(made.pins[key])) { say(true, 'map', `"${x.label}" is already on the map.`); continue }
        const p = await locate(x.where)
        if (!p) { say(false, 'map', `The map can't find "${x.where}". Try a street address.`); continue }
        let vis = x.show === 'everyone' ? 'public' : x.show === 'coterie' ? 'coterie' : 'gm'
        const cot = vis === 'coterie' ? coterieOf(actor, coterieId) : null
        if (vis === 'coterie' && !cot) vis = 'gm'
        const pin = await maps.addPin({ label: x.label, lat: p.lat, lng: p.lng, kind: x.kind, vis, coterieId: cot, address: p.address, description: [x.note, `${actor.name}'s`].filter(Boolean).join(' · ') })
        if (!pin?.id) { say(false, 'map', `The map didn't save "${x.label}".`); continue }
        made.pins[key] = pin.id
        say(true, 'map', `Pinned "${x.label}" at ${p.address} (${vis === 'public' ? 'everyone' : vis === 'coterie' ? 'their coterie' : PLACE_SHOW.gm.toLowerCase()} see${vis === 'gm' ? '' : 's'} it).`)
      }
    }
  }

  // ---- Airbnb (Holdings)
  if (plan.airbnb?.length) {
    const hold = api('airbnb')
    if (!hold?.grant || !hold?.saveListing) off('airbnb')
    else {
      for (const h of plan.airbnb) {
        const key = lc(h.name)
        const state = hold.state?.() ?? { listings: [], props: [] }
        const mine = made.airbnb[key]
        if (mine && state.props.some(p => p.id === mine.propId)) { say(true, 'airbnb', `${h.name} is already theirs.`); continue }
        // an existing listing of that name nobody holds yet is used as it is
        let listing = state.listings.find(l => lc(l.name) === key && !state.props.some(p => p.listingId === l.id))
        let createdListing = false
        if (!listing) {
          const p = h.where ? await locate(h.where) : null
          const res = await hold.saveListing({ name: h.name, type: h.type, area: h.area, address: p?.address || h.where, blurb: h.blurb, price: h.price, rent: h.rent, haven: h.haven, herd: h.herd, lat: p?.lat, lng: p?.lng, hidden: true, host: null })
          if (res?.status !== 'ok') { say(false, 'airbnb', `Airbnb wouldn't take ${h.name}.`); continue }
          listing = { id: res.id, name: h.name }
          createdListing = true
          if (h.where && !p) say(false, 'airbnb', `Couldn't find "${h.where}" on the map, so ${h.name} has no pin yet (set it in Airbnb).`)
        }
        // sheet: false, because the Forge already wrote their Backgrounds (no second "Haven (…)")
        const g = await hold.grant(listing.id, actor.id, { sheet: false, tenure: h.tenure, bills: false, quiet: true })
        if (g?.status !== 'ok' || !g.propId) {
          if (createdListing) await hold.deleteListing?.(listing.id)
          say(false, 'airbnb', `Couldn't hand ${h.name} to ${actor.name}.`)
          continue
        }
        if (h.livesHere || h.havenText) await hold.setHaven?.(g.propId, { ...(h.livesHere ? { sleepers: [actor.id] } : {}), ...(h.havenText ? { havenText: h.havenText } : {}) })
        made.airbnb[key] = { propId: g.propId, listingId: createdListing ? listing.id : null }
        say(true, 'airbnb', `${h.name} is theirs (${h.tenure === 'own' ? 'owned outright' : h.tenure === 'rent' ? 'renting' : h.tenure === 'mortgage' ? 'paying it off' : 'squatting'})${h.livesHere ? ', and they sleep there' : ''}.`)
      }
    }
  }

  // ---- Tinder
  if (plan.tinder) {
    const tinder = api('tinder')
    if (!tinder?.addProfile) off('tinder')
    else {
      const t = plan.tinder
      const forActors = []
      for (const who of t.for ?? []) {
        const m = matchByName(who, folks)
        if (m) forActors.push(m.id)
        else say(false, 'tinder', `No single character called "${who}"; the profile isn't limited to them.`)
      }
      const id = made.tinder && tinder.profile?.(made.tinder) ? made.tinder : null
      const photo = t.photo || (actor.img && !/mystery-man|default/i.test(actor.img) ? actor.img : '')
      const profile = {
        ...(id ? { id } : {}),
        name: t.name || actor.name.split(/\s+/)[0],
        age: t.age || 30,
        job: t.job,
        area: t.area,
        bio: t.bio,
        intent: t.intent,
        opener: t.opener,
        prompts: t.prompts,
        photo,
        ...(t.resonance ? { resonance: t.resonance } : {}),
        forActors,
        active: !t.hidden,
        actorId: actor.id
      }
      const secret = { interest: t.interest, difficulty: t.difficulty, secret: t.secret, notes: `Played by ${actor.name} (set up in the Forge).`, replyMode: 'auto' }
      const pid = await tinder.addProfile(profile, secret)
      if (pid) {
        made.tinder = pid
        say(true, 'tinder', `${id ? 'Updated' : 'Made'} a Tinder profile "${profile.name}, ${profile.age}"${forActors.length ? `, shown to ${forActors.map(i => game.actors.get(i)?.name).join(', ')}` : ''}${t.hidden ? ', kept off the deck' : ''}.`)
      } else say(false, 'tinder', 'Tinder didn\'t take the profile.')
    }
  }

  await actor.setFlag(MODULE_ID, FLAG, { plan: stripPlan(plan), made, done: lines, at: Date.now() })
  return { lines }
}

const stripPlan = p => { const { open, ...rest } = p ?? {}; return rest }

/** Take back everything the Forge set up on the phone apps for this actor. Returns the lines of what was undone. */
export async function undoPhone (actor) {
  if (!game.user.isGM) throw new Error('Only the Storyteller can undo a phone setup.')
  const st = phoneSetupOf(actor)
  if (!st?.made) return []
  const m = st.made
  const out = []
  const calls = api('calls')
  if (m.number && calls) {
    if (m.number.prev) await calls.setNumber(actor.id, m.number.prev)
    else await calls.clearNumber?.(actor.id)
    out.push(m.number.prev ? `number back to ${formatPhone(m.number.prev)}` : 'number taken back')
  }
  if (m.hideId && calls?.setHideId) { await calls.setHideId(actor.id, false); out.push('caller ID shown again') }
  const contacts = api('contacts')
  let nc = 0
  for (const c of m.contacts ?? []) if (await contacts?.removeContact?.(c.ref, c.contactId)) nc++
  if (nc) out.push(`${nc} saved contact${nc === 1 ? '' : 's'} removed`)
  const maps = api('map')
  let np = 0
  for (const id of Object.values(m.pins ?? {})) if (await maps?.removePin?.(id)) np++
  if (np) out.push(`${np} map pin${np === 1 ? '' : 's'} removed`)
  const hold = api('airbnb')
  let nh = 0
  for (const h of Object.values(m.airbnb ?? {})) {
    const r = await hold?.remove?.(h.propId, { why: 'Forge phone setup undone', quiet: true })
    if (r?.status === 'ok') nh++
    if (h.listingId) await hold?.deleteListing?.(h.listingId)
  }
  if (nh) out.push(`${nh} Airbnb place${nh === 1 ? '' : 's'} taken back`)
  if (m.tinder && api('tinder')?.removeProfile) { await api('tinder').removeProfile(m.tinder); out.push('Tinder profile deleted') }
  await actor.unsetFlag(MODULE_ID, FLAG)
  return out
}
