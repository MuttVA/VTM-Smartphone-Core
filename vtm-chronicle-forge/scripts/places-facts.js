/**
 * VtM Chronicle Suite — Forge: what is already true of the places a character mentions (0.52.0)
 *
 * Before 0.52.0 a club, casino or haven only reached the AI if the journal search happened to pick
 * a passage about it. Now every place the request (or the finished character) names by its full
 * name gets its own block, gathered from everywhere the suite keeps places:
 *  - Forge Lore journals (locations and organizations), and any hand-written journal named for it;
 *  - Nocturne Maps pins (label, kind, address, description, Heat, Resonance);
 *  - Airbnb / Holdings properties and listings (owner, how it's held, dots, uses, upgrades, notes);
 *  - the Register's organizations that are based there or hold it;
 *  - the people whose cast place it is.
 * The places check after writing corrects what contradicts those facts, like the people check.
 */

import { MODULE_ID } from './ai.js'
import { norm } from './world-cast.js'
import { condenseLore } from './spec-lore.js'
import { castOfWorld } from './cast-world.js'
import { getOrgs } from './register-world.js'
import { peopleFactsFor, peopleFixInstruction } from './people-facts.js'

const MAPS = 'vtm-chronicle-phone-map'
const HOLDINGS = 'vtm-chronicle-phone-holdings'
const PER_PLACE = 1800
const TOTAL = 9000
const MAX_PLACES = 8

// Names too generic to match on (Holdings' default listing names, Maps' default pin names, ...)
const GENERIC = new Set(['haven', 'front', 'club', 'blood source', 'pin', 'saved place', 'dropped pin', 'here', 'home', 'the haven', 'my haven', 'bar', 'casino', 'hotel', 'office', 'apartment', 'house', 'warehouse', 'elysium', 'downtown', 'the strip', 'strip', 'las vegas', 'vegas'])

const MAP_KIND = { pin: 'Pin', elysium: 'Elysium', feeding: 'Feeding ground', haven: 'Haven', heat: 'Heat hotspot', seen: 'Last seen', business: 'Business', nightlife: 'Nightlife', transit: 'Transit', watched: 'Watched', danger: 'Danger', kill: 'Kill site' }
const PROP_TYPE = { haven: 'Haven', front: 'Front business', club: 'Club', blood: 'Blood source' }
const TENURE = { rent: 'rented', mortgage: 'mortgaged', own: 'owned outright', squat: 'squatted' }

/** The key a place is matched by: normalized, without a leading "the" or a trailing "(note)". Pure. */
export const placeKey = name => norm(String(name ?? '').replace(/\s*\([^)]*\)\s*$/, '')).replace(/^the /, '').trim()

/** Other names it goes by: "1-Bedroom Condo at The Ogden" is also "the Ogden". Pure. */
export const placeAliases = name => {
  const m = String(name ?? '').match(/\s(?:at|in|above|under|inside)\s+(.{4,})$/i)
  return m ? [placeKey(m[1])].filter(usable) : []
}

const usable = key => key.length >= 4 && !GENERIC.has(key) && !GENERIC.has(`the ${key}`)

/** Does `text` name this place by its full name? Pure. */
export function namesPlace (text, name) {
  const k = placeKey(name)
  if (!usable(k)) return false
  const t = ` ${norm(text)} `
  return t.includes(` ${k} `) || t.includes(` ${k}'s `)
}

const cut = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

/**
 * Every place the world knows, merged by name: [{ key, name, facts: [string] }]. Pure: takes plain
 * data, so tests can run it. `lore`: [{ name, spec?, text? }]; `pins`: Maps items; `props`/`listings`:
 * Holdings records; `orgs`: Register orgs ({ name, places, holdings }); `cast`: entries ({ name, place, pc }).
 */
export function placeIndex ({ lore = [], pins = [], props = [], listings = [], orgs = [], cast = [], actorName = () => '' } = {}) {
  const map = new Map()
  const at = name => {
    const key = placeKey(name)
    if (!usable(key)) return null
    if (!map.has(key)) map.set(key, { key, name: String(name).trim(), aliases: [], facts: [] })
    const e = map.get(key)
    for (const a of placeAliases(name)) if (a !== key && !e.aliases.includes(a)) e.aliases.push(a)
    return e
  }
  for (const j of lore) {
    const p = at(j.spec?.name || j.name)
    if (!p) continue
    if (j.spec) p.facts.push(`Forge Lore journal:\n${condenseLore(j.spec, { maxChars: 1400 })}`)
    else if (j.text) p.facts.push(`Journal "${j.name}":\n${cut(j.text, 1200)}`)
  }
  for (const i of pins) {
    if (!i || (i.type && i.type !== 'marker')) continue
    const p = at(i.label)
    if (!p) continue
    const bits = [`Map pin (${MAP_KIND[i.kind] ?? 'Pin'})`]
    if (i.address) bits.push(`address: ${cut(i.address, 140)}`)
    if (i.description) bits.push(cut(i.description, 400))
    if (i.kind === 'heat' && i.heat != null) bits.push(`Heat ${i.heat}`)
    if (i.kind === 'feeding' && i.resonance) bits.push(`Resonance: ${i.resonance}`)
    if (i.spcName) bits.push(`last seen here: ${i.spcName}`)
    p.facts.push(bits.join('; '))
  }
  for (const r of props) {
    const p = at(r.name)
    if (!p) continue
    const bits = [`Property (${PROP_TYPE[r.type] ?? 'Property'})`]
    const owner = r.ownerId ? actorName(r.ownerId) : ''
    if (owner) bits.push(`held by ${owner}${TENURE[r.tenure] ? `, ${TENURE[r.tenure]}` : ''}`)
    if (r.area || r.city) bits.push([r.area, r.city].filter(Boolean).join(', '))
    if (r.address) bits.push(`address: ${cut(r.address, 140)}`)
    if (r.haven) bits.push(`Haven ${r.haven}`)
    if (r.herd) bits.push(`Herd ${r.herd}`)
    if (r.uses?.length) bits.push(`used as: ${r.uses.join(', ')}`)
    if (r.upgrades?.length) bits.push(`upgrades: ${r.upgrades.join(', ')}`)
    if (r.traits?.length) bits.push(`traits: ${r.traits.map(t => `${t.name}${t.dots ? ` ${t.dots}` : ''}${t.kind === 'flaw' ? ' (flaw)' : ''}${t.note ? ` - ${cut(t.note, 120)}` : ''}`).join('; ')}`)
    if (r.damaged) bits.push('currently damaged')
    if (r.blurb) bits.push(cut(r.blurb, 300))
    if (r.havenText) bits.push(cut(r.havenText, 500))
    if (r.note) bits.push(cut(r.note, 200))
    p.facts.push(bits.join('; '))
  }
  for (const l of listings) {
    if (l.hidden) continue
    const p = at(l.name)
    if (!p || p.facts.some(f => f.startsWith('Property'))) continue
    const bits = [`Listing (${PROP_TYPE[l.type] ?? 'Property'}), not owned by anyone in the chronicle`]
    if (l.area || l.city) bits.push([l.area, l.city].filter(Boolean).join(', '))
    if (l.address) bits.push(`address: ${cut(l.address, 140)}`)
    if (l.host?.name) bits.push(`host: ${l.host.name}`)
    if (l.blurb) bits.push(cut(l.blurb, 300))
    p.facts.push(bits.join('; '))
  }
  for (const p of map.values()) {
    const based = orgs.filter(o => (o.places ?? []).some(x => placeKey(x) === p.key || ` ${placeKey(x)} `.includes(` ${p.key} `))).map(o => o.name)
    const holds = orgs.filter(o => (o.holdings ?? []).some(x => ` ${placeKey(x)} `.includes(` ${p.key} `))).map(o => o.name)
    if (based.length) p.facts.push(`Organizations based here: ${[...new Set(based)].join(', ')}`)
    if (holds.length) p.facts.push(`Held by: ${[...new Set(holds)].join(', ')}`)
    const here = cast.filter(e => e.place && placeKey(e.place) === p.key).map(e => e.name)
    if (here.length) p.facts.push(`People based here: ${here.slice(0, 10).join(', ')}${here.length > 10 ? ` and ${here.length - 10} more` : ''}`)
  }
  return [...map.values()].filter(p => p.facts.length)
}

/** The places `text` names, longest names first (so "Bellagio Fountains" beats "Bellagio"). Pure. */
export function mentionedPlaces (text, index, { selfName = '' } = {}) {
  const self = placeKey(selfName)
  return index
    .filter(p => p.key !== self && [p.name, ...(p.aliases ?? [])].some(n => namesPlace(text, n)))
    .sort((a, b) => b.key.length - a.key.length)
    .slice(0, MAX_PLACES)
}

/** The block for the AI, or '' when no known place is named. Pure. */
export function placesBlock (places) {
  const out = []
  let total = 0
  for (const p of places) {
    let body = p.facts.join('\n')
    if (body.length > PER_PLACE) body = `${body.slice(0, PER_PLACE - 1)}…`
    const b = `### ${p.name}\n${body}`
    if (total + b.length > TOTAL) break
    out.push(b)
    total += b.length
  }
  return out.length ? `PLACES ALREADY IN THE CHRONICLE THAT THIS CHARACTER TOUCHES (from the Storyteller's journals, map and property records: these are TRUE. Who owns or runs a place, where it is, what it is used for and who is based there must fit them. Never contradict them, and never invent an owner, history or layout for these places that clashes with what is given. Where something is not given, you may add detail that fits, but no new owner or ruler.)\n${out.join('\n\n')}` : ''
}

/** The revision that brings a finished character in line with the people and places it mentions. */
export const placesFixInstruction = block => `${block}\n\nCheck everything this character says about the places above against those facts. Correct anything that contradicts them (who owns, runs or rules the place, where it is, what it is, who is based there), and change nothing else.`

// ------------------------------------------------------------------ the world

const loreJournals = () => game.journal.contents.flatMap(j => {
  const f = j.flags?.[MODULE_ID] ?? {}
  if (f.generated && f.kind === 'lore' && f.spec) return f.spec.kind === 'relationships' ? [] : [{ name: j.name, spec: f.spec }]
  // a hand-written journal named for a place (other suite records, Forge profiles and sessions are not)
  if (f.generated || f.isMemory || f.isHistory || f.isCast || f.isRegister) return []
  if (Object.keys(j.flags ?? {}).some(k => k !== MODULE_ID && k.startsWith('vtm-chronicle-'))) return []
  const text = j.pages.contents.filter(p => p.type === 'text').map(p => String(p.text?.content ?? '').replace(/<[^>]+>/g, ' ')).join(' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
  return text ? [{ name: j.name, text }] : []
})

const mapPins = () => {
  if (!game.modules.get(MAPS)?.active) return []
  return game.journal.contents.filter(j => j.flags?.[MAPS]?.isMapStore).flatMap(j => Object.values(j.flags[MAPS].items ?? {}))
}

const holdings = () => {
  if (!game.modules.get(HOLDINGS)?.active) return { props: [], listings: [] }
  try {
    const s = game.settings.get(HOLDINGS, 'state') ?? {}
    return { props: Array.isArray(s.props) ? s.props : [], listings: Array.isArray(s.listings) ? s.listings : [] }
  } catch { return { props: [], listings: [] } }
}

/** Everything the world knows of the places `text` names, as one block ('' when none). */
export function placesFactsFor (text, { selfName = '' } = {}) {
  try {
    const people = castOfWorld({ all: true })
    // a place named like a person (a club called "Dahlia") is left to the people check
    const personKeys = new Set(people.map(e => placeKey(e.name)))
    const { props, listings } = holdings()
    let orgs = []
    try { orgs = getOrgs() } catch { orgs = [] }
    const index = placeIndex({ lore: loreJournals(), pins: mapPins(), props, listings, orgs, cast: people, actorName: id => game.actors.get(id)?.name ?? '' })
      .filter(p => !personKeys.has(p.key))
    return placesBlock(mentionedPlaces(String(text ?? ''), index, { selfName }))
  } catch (err) {
    console.warn(`${MODULE_ID} | places facts`, err)
    return ''
  }
}

/**
 * 0.52.0: the people AND the places `text` mentions, for every step that writes a character
 * (Create-tab SPCs, Profile, Revise). Returns { people, places, text } ('' parts when none).
 */
export function worldFactsFor (text, { selfName = '', selfId = '' } = {}) {
  const people = peopleFactsFor(text, { selfName, selfId })
  const places = placesFactsFor(text, { selfName })
  return { people, places, text: [people, places].filter(Boolean).join('\n\n') }
}

/** The one check after writing: people and places together, or '' when neither is mentioned. */
export function worldFixInstruction ({ people = '', places = '' } = {}) {
  if (people && places) return `${peopleFixInstruction(people)}\n\n${placesFixInstruction(places)}`
  if (people) return peopleFixInstruction(people)
  if (places) return placesFixInstruction(places)
  return ''
}
