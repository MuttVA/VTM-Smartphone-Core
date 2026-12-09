/**
 * VtM Chronicle Suite — Forge: what is already true of the people a character mentions (0.51.1)
 *
 * A new or revised character is written next to people who already have sheets and Forge Lore
 * journals. Before 0.51.1 the AI only got the details of people the REQUEST named; anyone it chose
 * from the names-only list (Sterling's rival Sebastian St. Clair, say) got invented facts: "a
 * Toreador elder" when his sheet says otherwise. Now:
 *  - before the profile is written, the people the sheet, the request or the old version name are
 *    given with their sheet facts and their journal;
 *  - after it is written, every existing character it mentions is checked the same way, and the AI
 *    corrects whatever contradicts their sheets and drops what it made up about them.
 */

import { MODULE_ID } from './ai.js'
import { castOfWorld } from './cast-world.js'
import { names, norm } from './world-cast.js'
import { htmlToText } from './revise.js'

const PER_PERSON = 3200
const TOTAL = 18000
const MAX_PEOPLE = 10

/** Existing people a text mentions, by full name or a distinctive first or last name. Pure. */
export function mentionedPeople (text, entries, { selfName = '', selfId = '' } = {}) {
  const self = norm(selfName)
  return entries.filter(e => e.id !== selfId && norm(e.name) !== self && names(text, e.name)).slice(0, MAX_PEOPLE)
}

const firstSentences = (t, n = 260) => {
  const s = String(t ?? '').trim()
  if (s.length <= n) return s
  const cut = s.slice(0, n)
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '))
  return end > 80 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`
}

/**
 * Their relationships as lines, the ones with the character being written and with the other people
 * mentioned first (with more of their text), then the rest briefly. Pure.
 */
export function relationshipLines (e, { about = '', others = [] } = {}) {
  const rels = e.rels ?? []
  if (!rels.length) return ''
  const key = r => `${r.name} ${r.text}`
  const close = rels.filter(r => (about && names(r.name, about)) || others.some(o => names(r.name, o)))
  const rest = rels.filter(r => !close.includes(r))
  const line = (r, n) => `- ${r.name}${r.stance ? ` (${r.stance})` : ''}${r.text ? `: ${firstSentences(r.text, n)}` : ''}`
  return [...close.map(r => line(r, 1200)), ...rest.map(r => line(r, 220))].join('\n')
}

/** One person's block: their facts, their bonds, what their journal says. Pure. */
export function personBlock (e, journal = '', about = '', others = []) {
  const lines = [`### ${e.name}`]
  const facts = [...new Set([...String(e.what ?? '').split(', '), ...String(e.facts ?? '').split('; ')].map(x => x.trim()).filter(Boolean))]
  lines.push(`Facts from their sheet: ${facts.join('; ') || '(none recorded)'}`)
  if (e.epitaph) lines.push(`Who they are: ${e.epitaph}`)
  const rels = relationshipLines(e, { about, others })
  if (rels) lines.push(`Their relationships (from their own profile; true, and they shape how they treat anyone new):\n${rels}`)
  let left = PER_PERSON - rels.length
  const add = (label, text) => {
    const t = String(text ?? '').trim()
    if (!t || left < 200) return
    const cut = t.length > left ? `${t.slice(0, left - 1)}…` : t
    lines.push(`${label}:\n${cut}`)
    left -= cut.length
  }
  if (about && journal) {
    const hits = journal.split(/\n\s*\n/).filter(p => names(p, about)).join('\n\n')
    add(`Their journal, where it mentions ${about}`, hits)
  }
  add('Their Forge Lore journal', journal)
  if (!journal) add('Their sheet', e.bio)
  return lines.join('\n')
}

/** The whole block for the AI, or '' when nobody is mentioned. Pure. */
export function peopleBlock (people, journalOf = () => '', about = '') {
  const out = []
  let total = 0
  for (const e of people) {
    const b = personBlock(e, journalOf(e), about, people.filter(x => x !== e).map(x => x.name))
    if (total + b.length > TOTAL) break
    out.push(b)
    total += b.length
  }
  return out.length ? `PEOPLE ALREADY IN THE CHRONICLE THAT THIS CHARACTER TOUCHES (from their own sheets and journals: these are TRUE, and so are their relationships: who they love, serve, owe, fear or hate, and so where their loyalty lies. Write how they deal with this character to fit those bonds. Never contradict them, and never add facts about these people that are not given here: no clan, age, Generation, age class, rank, title or history of your own invention. Where something about them is not given, leave it unsaid.)\n${out.join('\n\n')}` : ''
}

/** The revision that brings a finished profile in line with the people it mentions. */
export const peopleFixInstruction = block => `${block}\n\nCheck everything this profile says about the people above against those facts. Correct anything that contradicts them (clan, Generation, age, how long they have been Kindred, rank, title, where they stand, who they are loyal to, love or serve, their history with this character), and remove claims about them that the facts do not support. Where this character's dealings with them assume something their bonds rule out (courting the vote of someone devoted to the Prince, say), rewrite those dealings to fit. Change nothing else.`

const journalText = actorId => {
  const a = game.actors.get(actorId)
  const j = game.journal.find(x => x.getFlag(MODULE_ID, 'kind') === 'profile' && x.getFlag(MODULE_ID, 'actorId') === actorId) ??
    game.journal.find(x => x.getFlag(MODULE_ID, 'kind') === 'profile' && a && x.name === a.name)
  if (!j) return ''
  return j.pages.contents.filter(p => p.type === 'text').map(p => htmlToText(p.text?.content)).join('\n\n')
}

/**
 * The block for the people `text` mentions (everyone in the world with a story, player characters
 * included), leaving out the character being written. '' when nobody is mentioned.
 */
export function peopleFactsFor (text, { selfName = '', selfId = '' } = {}) {
  try {
    const people = mentionedPeople(String(text ?? ''), castOfWorld({ all: true }), { selfName, selfId })
    return peopleBlock(people, e => journalText(e.id), selfName)
  } catch (err) {
    console.warn(`${MODULE_ID} | people facts`, err)
    return ''
  }
}
