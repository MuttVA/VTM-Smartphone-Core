/**
 * VtM Chronicle Suite — Forge: the cast a profile creates
 *
 * Pure logic, no Foundry calls. A profile names people who don't exist yet
 * (the sire, Touchstones, thralls, rivals...). This turns them into a to-do
 * list — each can become a full profile or a quick SPC — and writes the request
 * for that next character so it inherits everything the source profile already
 * established about them.
 */

import { squash } from './vocab.js'

const words = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9'’ ]/g, ' ').split(/\s+/).filter(Boolean)

/** Does `text` mention this person, by full name or by first name (at least 3 letters)? */
export function mentions (text, name) {
  const t = ` ${words(text).join(' ')} `
  const full = words(name).join(' ')
  if (!full) return false
  if (t.includes(` ${full} `)) return true
  const first = words(name)[0]
  return first.length >= 3 && t.includes(` ${first} `)
}

/** The sentences of `text` that mention the person. */
const sentencesAbout = (text, name) => String(text ?? '').split(/(?<=[.!?])\s+/).filter(s => mentions(s, name))

/**
 * The people still to be created: the profile's `cast`, minus the character
 * themself and duplicates, each marked `exists` if an actor already has that name.
 */
export function castMembers (profile, sheet, existingNames = []) {
  const have = new Set(existingNames.map(n => squash(String(n).replace(/\s+\d+$/, ''))))
  const seen = new Set([squash(sheet.name)])
  const out = []
  for (const c of profile.cast ?? []) {
    const key = squash(c.name)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push({ ...c, exists: have.has(key) })
  }
  return out
}

/** Everything the source character's sheet and profile already say about this person. */
export function establishedFacts (member, sheet, profile) {
  const facts = []
  const name = member.name
  if (sheet.sire && mentions(sheet.sire, name)) facts.push(`${name} is ${sheet.name}'s ${sheet.charType === 'ghoul' ? 'domitor' : 'sire'}.`)
  for (const c of sheet.convictions) if (mentions(c.touchstone, name)) facts.push(`${name} is ${sheet.name}'s Touchstone (${c.touchstone}), tied to the Conviction "${c.conviction}".`)
  for (const r of profile.relationships) if (mentions(r.name, name)) facts.push(`Relationship with ${sheet.name}${r.stance ? ` (${r.stance})` : ''}: ${r.text}`)
  for (const t of profile.tools) if (mentions(t.name, name) || mentions(t.text, name)) facts.push(`In ${sheet.name}'s Thralls and Tools (${t.name}${t.rating ? `, ${t.rating}` : ''}): ${t.text}`)
  for (const s of profile.schemes) for (const line of sentencesAbout(`${s.title}. ${s.text}`, name)) facts.push(`In the scheme "${s.title}": ${line}`)
  for (const w of profile.whispers) for (const line of sentencesAbout(w.text, name)) facts.push(`In the rumor "${w.title}": ${line}`)
  for (const [label, text] of [['Mortal Days', profile.mortalDays], ['Kindred Nights', profile.nights]]) for (const line of sentencesAbout(text, name).slice(0, 2)) facts.push(`In ${label}: ${line}`)
  return [...new Set(facts)]
}

/** The request for the next character in the chain, carrying the established facts with it. */
export function castRequestText (member, sheet, profile) {
  const source = [sheet.clan || { ghoul: 'ghoul', mortal: 'mortal', hunter: 'hunter', werewolf: 'werewolf' }[sheet.charType] || '', sheet.sect, sheet.concept].filter(Boolean).join(', ')
  const facts = establishedFacts(member, sheet, profile).join('\n- ').slice(0, 2400)
  return [
    `Create ${member.name}${member.role ? `, ${member.role}` : ''}. ${member.brief}`,
    `Use exactly the name "${member.name}".`,
    `${member.name} appears in the profile of ${sheet.name}${source ? ` (${source})` : ''}. What that profile already establishes is fixed, so stay consistent with it:${facts ? `\n- ${facts}` : ' nothing beyond the description above.'}`
  ].join('\n')
}
