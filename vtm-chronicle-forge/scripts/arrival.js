/**
 * VtM Chronicle Suite — Forge: how an outsider came to the chronicle's city (0.64.0)
 *
 * Poorly's Icarus profile (2026-12-18) was born outside Abilene, Texas, toured the
 * fair circuit, and then simply was in Las Vegas: the move was only implied. The
 * profile prompt asks for it now, and this check catches a profile that still
 * leaves it out, so one short patch can add it (mortalDays / nights only, which
 * are plain text fields, never lists).
 */

import { chronicleCity } from './chronicle.js'
import { CUSTOM_POWERS } from './style.js'

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December'

/** The names a profile might use for the city: "Las Vegas" also answers to "Vegas". */
export function cityNames (city = chronicleCity()) {
  const c = String(city ?? '').trim()
  if (!c) return []
  const out = [c]
  const short = c.match(/^(?:Las|Los|El)\s+(.+)$/i)
  if (short) out.push(short[1])
  return out
}

const sentences = text => String(text ?? '').replace(/\s+/g, ' ').split(/(?<=[.!?])\s+(?=["“A-Z0-9])/).map(s => s.trim()).filter(Boolean)
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const mentions = (s, names) => names.some(n => new RegExp(`\\b${escape(n)}\\b`, 'i').test(s))

// a sentence that moves someone into the city
const ARRIVAL = /\b(mov(e|ed|ing)|came|come|comes|arriv(e|ed|ing)|relocat\w*|drove|driv(e|en|ing)|follow(ed|ing)?|brought|bring|sent|transferr?(ed|ing)?|settl(e|ed|ing)|land(ed|ing)?|ended up|end up|booked|tour(ed|ing)?|play(ed|ing)|hitchhik\w*|fled|flee|ran|took (a|the) (job|gig|bus|flight|contract)|hired|stationed|rolled|reach(ed)?|head(ed)?|bus|flew|flight|stayed|stuck|stranded|wash(ed)? up|drift(ed)?|summoned|called|posted|shipped|dragged|lured|recruited|invited|returned|back to|went to|go to|into)\b/i

/** The first sentence of Mortal Days that says where they were born (or grew up). */
export function birthSentence (profile) {
  const all = sentences(profile?.mortalDays)
  return all.find(s => /\bborn\b/i.test(s)) ?? all.find(s => /\b(grew up|raised)\b/i.test(s)) ?? ''
}

// "born in Abilene", "outside Abilene, Texas", "near the Rio Grande": a capitalised place, not a month
const namesAPlace = s => new RegExp(`\\b(in|outside|near|on|at|from)\\s+(?:the\\s+|a\\s+|an\\s+)?(?!(?:${MONTHS})\\b)[A-Z][a-z]`).test(s)

/**
 * '' when the profile is fine; otherwise the birth sentence that puts them
 * somewhere else while nothing in Mortal Days or Kindred Nights brings them
 * to the city.
 */
export function arrivalGap (profile, city = chronicleCity()) {
  const names = cityNames(city)
  if (!profile || !names.length) return ''
  const born = birthSentence(profile)
  if (!born || mentions(born, names) || !namesAPlace(born)) return ''
  const story = [...sentences(profile.mortalDays), ...sentences(profile.nights)]
  if (story.some(s => s !== born && mentions(s, names) && ARRIVAL.test(s))) return ''
  return born
}

/** The patch instruction that adds the move ('' when nothing is missing). */
export function arrivalInstruction (profile, city = chronicleCity()) {
  const born = arrivalGap(profile, city)
  if (!born) return ''
  return `The profile places their birth outside ${city} ("${born.length > 240 ? `${born.slice(0, 240)}…` : born}"), but never says when or why they came to ${city}; it is only implied. Add one to three plain sentences that state it as a fact: the year, why they came (work, family, a booking, a sire, running from something) and how they ended up staying. Put it in mortalDays if they came as a mortal, or in nights if they came after the Embrace, where it falls in the order of events, and name ${city} in it. Fit it to everything the profile already says (and the sheet). Where the request and notes do not say why they came, keep it plain and add no new named people, places, dates or deals (OPEN QUESTIONS). Do not change any other fact, name or field. Send back only the field(s) you changed, each as its complete new text.`
}

/**
 * 0.65.0: the brief's "must include" details (the cigarette lit from a fingertip flame, a signature
 * technique...). One patch call after writing: the AI adds any that is missing or only hinted at.
 */
export function includeInstruction (lines) {
  const list = (lines ?? []).map(x => String(x ?? '').trim()).filter(Boolean)
  if (!list.length) return ''
  return `Check the profile against each MUST INCLUDE detail below. Where one is missing, or only hinted at, add it plainly in the field where it belongs: looks in mien; habits, humor, temper and behavior in manner; history in mortalDays or nights; custom powers and techniques in statNote with a one-line system; a hook in schemes. Keep each detail as the Storyteller wrote it, add no new facts around it, and change nothing that is already there. Send back only the fields you changed, each complete (a list field as its complete list). If every detail is already clearly present, reply {}.\nMUST INCLUDE:\n${list.map(x => `- ${x}`).join('\n')}`
}

// a request that names a custom power, a technique or a Blood Sorcery path
const POWER_CUE = /\b(technique|custom (power|ability|discipline)|homebrew|signature (power|ability|move)|personal (power|ability)|path of \w+|blood sorcery|thaumaturgy|ritual|unique power)\b/i

/**
 * 0.66.0: the sheet patch that puts every custom power the request names on the sheet, under its
 * Discipline ('' when the request names none, so ordinary characters cost no extra call).
 */
export function customPowerCheck (request) {
  if (!POWER_CUE.test(String(request ?? ''))) return ''
  return `Check the sheet against the request for custom powers. ${CUSTOM_POWERS} If a named custom power, technique or Blood Sorcery path is missing from "disciplines", or is there without a full "system", add it (send the complete "disciplines" list). If every one is already there, reply {}.`
}
