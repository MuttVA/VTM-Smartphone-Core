/**
 * VtM Chronicle Suite — Forge: the "Phone & city" plan for a character (0.62.0)
 *
 * Pure logic, no Foundry calls, so it is checked in Node. phone-world.js carries a
 * plan out (Calls, Contacts, Nocturne Maps, Airbnb/Holdings, Tinder) and phone-ui.js
 * draws the fold-out and the Phone setup window.
 *
 * A plan is the blueprint's `phone` block, cleaned:
 *   number        their phone number ("(702) 555-0142"); blank = Calls hands one out as before
 *   hideCallerId  their calls show "No caller ID"
 *   contacts      [{ who, as, title, note, favorite }]   who already has them saved, and as what
 *   places        [{ label, where, kind, show, note }]   pins on Nocturne Maps
 *   airbnb        [{ name, type, tenure, where, area, blurb, haven, herd, price, rent, livesHere, havenText }]
 *   tinder        { name, age, job, area, bio, intent, opener, prompts, photo, for, interest, difficulty, resonance, secret } or null
 * Only what the plan spells out is set up. Nothing is invented and nothing is sent to a player.
 */

export const PLACE_KINDS = ['pin', 'elysium', 'feeding', 'haven', 'heat', 'seen', 'business', 'nightlife', 'transit', 'watched', 'danger', 'kill']
export const PLACE_SHOW = { gm: 'Only you', everyone: 'Everyone', coterie: 'Their coterie' }
export const AIRBNB_TYPES = { haven: 'Haven', front: 'Front', club: 'Club', blood: 'Blood source' }
export const AIRBNB_TENURES = { own: 'Owned outright', rent: 'Renting', mortgage: 'Paying it off', squat: 'Squatting' }
export const TINDER_RESONANCES = ['sanguine', 'choleric', 'melancholic', 'phlegmatic', 'animal', 'none']

const MAX = { contacts: 12, places: 8, airbnb: 6, prompts: 3, for: 12 }

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v, max = 400) => (v == null || typeof v === 'object' ? '' : String(v).trim().slice(0, max))
const lower = v => str(v, 80).toLowerCase()
const int = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && v !== '' && v != null ? Math.min(hi, Math.max(lo, n)) : dflt
}
const money = v => {
  const n = Number(String(v ?? '').replace(/[$,\s]/g, ''))
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0
}
const list = v => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v])

/** A fresh, empty plan. */
export const newPhone = () => ({ number: '', hideCallerId: false, contacts: [], places: [], airbnb: [], tinder: null, open: false })

/** Just the digits of a number, when it has 7 or 10 (a leading 1 is dropped). '' otherwise. */
export function phoneDigits (v) {
  let d = String(v ?? '').replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  return d.length === 7 || d.length === 10 ? d : ''
}

/** "(702) 555-0142" for ten digits, "555-0142" for seven. */
export function formatPhone (digits) {
  const d = phoneDigits(digits)
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`
  if (d.length === 7) return `${d.slice(0, 3)}-${d.slice(3)}`
  return ''
}

function readContact (c, warnings, i) {
  if (typeof c === 'string') c = { who: c }
  if (!isObj(c)) return null
  const who = str(c.who ?? c.name ?? c.pc ?? c.character, 80)
  if (!who) { warnings.push(`Phone contact ${i + 1} has no "who" (the character who has them saved); left out.`); return null }
  return {
    who,
    as: str(c.as ?? c.nickname ?? c.savedAs, 60),
    title: str(c.title ?? c.role, 60),
    note: str(c.note ?? c.notes, 300),
    favorite: c.favorite === true || c.favourite === true
  }
}

function readPlace (p, warnings, i) {
  if (typeof p === 'string') p = { where: p }
  if (!isObj(p)) return null
  const where = str(p.where ?? p.address, 160)
  const label = str(p.label ?? p.name, 80)
  if (!where && !label) { warnings.push(`Map place ${i + 1} has no "where" or "label"; left out.`); return null }
  let kind = lower(p.kind)
  if (kind && !PLACE_KINDS.includes(kind)) { warnings.push(`Map place "${label || where}": kind "${str(p.kind, 30)}" isn't one of ${PLACE_KINDS.join(', ')}; made a plain pin.`); kind = '' }
  let show = lower(p.show ?? p.vis)
  if (show === 'public' || show === 'all') show = 'everyone'
  if (show === 'storyteller' || show === 'private' || show === 'only me') show = 'gm'
  if (show && !PLACE_SHOW[show]) { warnings.push(`Map place "${label || where}": show "${str(p.show ?? p.vis, 30)}" isn't gm, everyone or coterie; kept to you only.`); show = '' }
  return { label: label || where, where: where || label, kind: kind || 'pin', show: show || 'gm', note: str(p.note ?? p.description, 300) }
}

function readAirbnb (h, warnings, i) {
  if (typeof h === 'string') h = { name: h }
  if (!isObj(h)) return null
  const name = str(h.name ?? h.label, 80)
  if (!name) { warnings.push(`Airbnb place ${i + 1} has no "name"; left out.`); return null }
  let type = lower(h.type)
  if (type === 'business') type = 'front'
  if (type === 'nightclub' || type === 'bar') type = 'club'
  if (type && !AIRBNB_TYPES[type]) { warnings.push(`Airbnb place "${name}": type "${str(h.type, 30)}" isn't haven, front, club or blood; made a haven.`); type = '' }
  let tenure = lower(h.tenure)
  if (tenure === 'owned' || tenure === 'buy') tenure = 'own'
  if (tenure === 'rented' || tenure === 'renting') tenure = 'rent'
  if (tenure && !AIRBNB_TENURES[tenure]) { warnings.push(`Airbnb place "${name}": tenure "${str(h.tenure, 30)}" isn't own, rent, mortgage or squat; owned outright.`); tenure = '' }
  type = type || 'haven'
  return {
    name,
    type,
    tenure: tenure || 'own',
    where: str(h.where ?? h.address, 160),
    area: str(h.area, 60),
    blurb: str(h.blurb ?? h.description, 500),
    haven: int(h.haven, 0, 5, type === 'haven' ? 1 : 0),
    herd: int(h.herd, 0, 5, 0),
    price: money(h.price),
    rent: money(h.rent),
    livesHere: h.livesHere === false ? false : h.livesHere === true || type === 'haven',
    havenText: str(h.havenText ?? h.inside, 1500)
  }
}

function readTinder (t, warnings) {
  if (t === false || t == null) return null
  if (t === true) t = {}
  if (!isObj(t)) return null
  if (t.on === false) return null
  let resonance = lower(t.resonance)
  if (resonance && !TINDER_RESONANCES.includes(resonance)) { warnings.push(`Tinder resonance "${str(t.resonance, 30)}" isn't ${TINDER_RESONANCES.join(', ')}; left to Tinder.`); resonance = '' }
  const prompts = list(t.prompts).map(p => (isObj(p) ? { q: str(p.q ?? p.question, 60), a: str(p.a ?? p.answer, 160) } : null)).filter(p => p && p.q && p.a).slice(0, MAX.prompts)
  return {
    name: str(t.name, 40),
    age: int(t.age, 18, 99, 0),
    job: str(t.job, 60),
    area: str(t.area, 50),
    bio: str(t.bio, 400),
    intent: str(t.intent ?? t.lookingFor, 40),
    opener: str(t.opener, 200),
    prompts,
    photo: str(t.photo, 500),
    for: list(t.for ?? t.forPCs ?? t.shownTo).map(x => str(x, 80)).filter(Boolean).slice(0, MAX.for),
    interest: int(t.interest, 0, 100, 60),
    difficulty: int(t.difficulty, 1, 9, 3),
    resonance,
    secret: str(t.secret, 600),
    hidden: t.hidden === true || t.active === false
  }
}

/**
 * Read a blueprint's `phone` block (or the fold-out's JSON). Returns { plan, warnings };
 * plan is null when the block is missing or says nothing usable.
 */
export function readPhoneBlock (raw, warnings = []) {
  if (!isObj(raw)) return { plan: null, warnings }
  const plan = newPhone()
  const num = str(raw.number ?? raw.phoneNumber, 30)
  if (num) {
    if (phoneDigits(num)) plan.number = formatPhone(num)
    else warnings.push(`Phone number "${num}" needs 7 or 10 digits; left for Calls to hand out.`)
  }
  plan.hideCallerId = raw.hideCallerId === true || raw.unlisted === true
  const take = (key, alias, reader, max) => {
    const all = list(raw[key] ?? raw[alias])
    if (all.length > max) warnings.push(`Only the first ${max} ${key} are used (${all.length} given).`)
    return all.slice(0, max).map((x, i) => reader(x, warnings, i)).filter(Boolean)
  }
  plan.contacts = take('contacts', 'knownBy', readContact, MAX.contacts)
  plan.places = take('places', 'pins', readPlace, MAX.places)
  plan.airbnb = take('airbnb', 'holdings', readAirbnb, MAX.airbnb)
  plan.tinder = readTinder(raw.tinder ?? raw.dating, warnings)
  return { plan: phoneChosen(plan) ? plan : null, warnings }
}

/** True when the plan asks for anything at all. */
export const phoneChosen = p => !!p && (!!p.number || !!p.hideCallerId || !!p.contacts?.length || !!p.places?.length || !!p.airbnb?.length || !!p.tinder)

/** The plan as a blueprint `phone` block (what Export writes, and the fold-out's JSON box). */
export function phoneBlock (p) {
  if (!phoneChosen(p)) return {}
  const out = {}
  if (p.number) out.number = p.number
  if (p.hideCallerId) out.hideCallerId = true
  if (p.contacts?.length) out.contacts = p.contacts.map(c => drop({ ...c, favorite: c.favorite || undefined }))
  if (p.places?.length) out.places = p.places.map(x => drop({ ...x }))
  if (p.airbnb?.length) out.airbnb = p.airbnb.map(x => drop({ ...x }))
  if (p.tinder) out.tinder = drop({ ...p.tinder, age: p.tinder.age || undefined, hidden: p.tinder.hidden || undefined, prompts: p.tinder.prompts?.length ? p.tinder.prompts : undefined, for: p.tinder.for?.length ? p.tinder.for : undefined })
  return out
}

/** Leave out empty strings, empty lists and undefined, so an exported block stays short. */
function drop (o) {
  for (const [k, v] of Object.entries(o)) if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) delete o[k]
  return o
}

/** One short line per thing the plan will set up, for the fold-out, the import preview and the done list. */
export function phoneLines (p) {
  if (!phoneChosen(p)) return []
  const out = []
  if (p.number || p.hideCallerId) out.push({ app: 'calls', text: [p.number ? `Number ${p.number}` : 'Number from Calls', p.hideCallerId && 'no caller ID'].filter(Boolean).join(', ') })
  for (const [i, c] of (p.contacts ?? []).entries()) out.push({ app: 'contacts', i, text: `Saved in ${c.who}'s phone${c.as ? ` as "${c.as}"` : ''}${c.favorite ? ' (favourite)' : ''}` })
  for (const [i, x] of (p.places ?? []).entries()) out.push({ app: 'places', i, text: `Map pin: ${x.label}${x.where && x.where !== x.label ? ` (${x.where})` : ''}, ${PLACE_SHOW[x.show].toLowerCase()} see it` })
  for (const [i, h] of (p.airbnb ?? []).entries()) out.push({ app: 'airbnb', i, text: `Airbnb: ${h.name}, ${AIRBNB_TYPES[h.type].toLowerCase()}, ${AIRBNB_TENURES[h.tenure].toLowerCase()}${h.livesHere ? ', sleeps there' : ''}` })
  if (p.tinder) out.push({ app: 'tinder', text: `Tinder profile${p.tinder.name ? ` as "${p.tinder.name}"` : ''}${p.tinder.for?.length ? `, shown to ${p.tinder.for.join(', ')}` : ', shown to everyone'}${p.tinder.hidden ? ' (kept off the deck)' : ''}` })
  return out
}

/** The import preview's one-line summary. */
export function phoneSummary (p) {
  if (!phoneChosen(p)) return 'Not set'
  const n = k => p[k]?.length || 0
  return [
    (p.number || p.hideCallerId) && (p.number ? `number ${p.number}` : 'no caller ID'),
    n('contacts') && `${n('contacts')} contact${n('contacts') === 1 ? '' : 's'}`,
    n('places') && `${n('places')} map pin${n('places') === 1 ? '' : 's'}`,
    n('airbnb') && `${n('airbnb')} Airbnb place${n('airbnb') === 1 ? '' : 's'}`,
    p.tinder && 'Tinder profile'
  ].filter(Boolean).join(', ')
}

/** Remove one entry (from the fold-out's ×). app: calls | contacts | places | airbnb | tinder. */
export function dropPhoneEntry (p, app, i) {
  if (app === 'calls') { p.number = ''; p.hideCallerId = false } else if (app === 'tinder') p.tinder = null
  else if (Array.isArray(p[app])) p[app].splice(Number(i), 1)
  return p
}

/** Merge an imported plan into the tab's (merge mode): the blueprint wins where it gives a value, lists are added. */
export function mergePhone (have, next) {
  const out = { ...newPhone(), ...(have ?? {}) }
  if (!next) return out
  if (next.number) out.number = next.number
  if (next.hideCallerId) out.hideCallerId = true
  const key = { contacts: c => lower(c.who), places: x => lower(x.label), airbnb: h => lower(h.name) }
  for (const k of Object.keys(key)) {
    const seen = new Map((out[k] ?? []).map((x, i) => [key[k](x), i]))
    out[k] = [...(out[k] ?? [])]
    for (const x of next[k] ?? []) {
      if (seen.has(key[k](x))) out[k][seen.get(key[k](x))] = x
      else out[k].push(x)
    }
  }
  if (next.tinder) out.tinder = next.tinder
  return out
}

/** Find a character by name among [{ id, name }]: exact, then first name / starts-with, then contains. Null when none or more than one fit. */
export function matchByName (name, people) {
  const n = lower(name)
  if (!n) return null
  const exact = people.filter(p => lower(p.name) === n)
  if (exact.length === 1) return exact[0]
  if (exact.length > 1) return null
  const first = people.filter(p => lower(p.name).split(/\s+/)[0] === n || lower(p.name).startsWith(`${n} `))
  if (first.length === 1) return first[0]
  const inside = people.filter(p => lower(p.name).includes(n))
  return inside.length === 1 ? inside[0] : null
}

/** The example block the fold-out's "Show an example" fills in, and the docs repeat. */
export const PHONE_EXAMPLE = {
  number: '(702) 555-0142',
  hideCallerId: false,
  contacts: [
    { who: 'Vincent Graves', as: 'Marco (Golden Calf)', title: 'pit boss', note: 'Owes Vincent for the 2019 favour', favorite: true }
  ],
  places: [
    { label: 'Golden Calf back room', where: 'Golden Calf Casino, Fremont Street', kind: 'business', show: 'everyone', note: 'High-stakes table, invite only' }
  ],
  airbnb: [
    { name: 'Marco\'s condo', type: 'haven', tenure: 'rent', where: '200 W Sahara Ave, Las Vegas', area: 'Sahara', rent: 1800, livesHere: true, havenText: 'Blackout curtains, a gun safe behind the wardrobe.' }
  ],
  tinder: { name: 'Marc', age: 49, job: 'Hospitality', area: 'Downtown', bio: 'Old Vegas. I know where the good tables are.', intent: 'Drinks, then we\'ll see', for: ['Vincent Graves'], secret: 'Works for his domitor; reports every date back.' }
}
