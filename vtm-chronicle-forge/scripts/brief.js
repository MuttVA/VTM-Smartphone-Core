/**
 * VtM Chronicle Suite — Forge: the Character brief (pure logic)
 *
 * The optional, structured half of a character request: who they are (clan,
 * sect, generation, heritage...), their place in the city, their personality,
 * the mechanics they must have, tone tags, ties to people already in the
 * world, an "avoid" list and a large free area for the Storyteller's own
 * background, lore and bullet points. Every field is optional; a blank one is
 * the AI's to decide. A filled field is either a MUST (a hard rule the sheet
 * and the prose follow) or a LEAN (a preference), per field.
 *
 * The brief becomes one text block appended to the request (briefText), so it
 * reaches every step that already carries the request: the sheet, the prose,
 * revisions, the context lookup, and the prompt saved on the actor.
 * No Foundry calls here, so it is checked in Node; brief-ui.js draws it.
 */

const VAMPIRE = ['vampire']
const KINDRED = ['vampire', 'thinblood']
const UNDEAD_OR_GHOUL = ['vampire', 'thinblood', 'ghoul']

/** The fields, by group. `types`: the character types it applies to (absent = all). `list`: suggestions (a datalist; any text is fine). `long`: a textarea. */
export const BRIEF_GROUPS = [
  {
    id: 'who', label: 'Who they are', icon: 'fa-id-card',
    fields: [
      { id: 'name', label: 'Name', placeholder: 'leave blank for a real name to be found' },
      { id: 'clan', label: 'Clan or bloodline', types: VAMPIRE, list: 'clans', placeholder: 'e.g. Toreador, or a Banu Haqim of the Vizier caste' },
      { id: 'generation', label: 'Generation', types: KINDRED, list: 'generations', placeholder: 'e.g. 11th' },
      { id: 'sect', label: 'Sect or allegiance', types: UNDEAD_OR_GHOUL, list: 'sects', placeholder: 'e.g. Camarilla, Anarch, unaligned' },
      { id: 'predator', label: 'Predator type', types: KINDRED, list: 'predators', placeholder: 'e.g. Siren' },
      { id: 'sire', label: 'Sire or domitor', types: UNDEAD_OR_GHOUL, placeholder: 'a name, or "someone the Prince destroyed"' },
      { id: 'embraced', label: 'Embraced (when, how)', types: KINDRED, placeholder: 'e.g. 1955, during the atomic tests' },
      { id: 'creed', label: 'Creed', types: ['hunter'], list: 'creeds', placeholder: 'e.g. Entrepreneurial' },
      { id: 'cell', label: 'Cell', types: ['hunter'], placeholder: 'who they hunt with' },
      { id: 'tribe', label: 'Tribe', types: ['werewolf'], list: 'tribes', placeholder: 'e.g. Glass Walkers' },
      { id: 'auspice', label: 'Auspice', types: ['werewolf'], list: 'auspices', placeholder: 'e.g. Ragabash' },
      { id: 'born', label: 'Born (when, where)', placeholder: 'e.g. 1931, Reno' },
      { id: 'heritage', label: 'Heritage or background', placeholder: 'e.g. Filipino-American, Navy family' },
      { id: 'gender', label: 'Gender and apparent age', placeholder: 'e.g. a woman who looks about 40' },
      { id: 'look', label: 'Look', placeholder: 'e.g. tailored suits, a burn scar on one hand' }
    ]
  },
  {
    id: 'city', label: 'Place in the city', icon: 'fa-city',
    fields: [
      { id: 'role', label: 'Role or job', placeholder: 'e.g. casino host, fixer, the Sheriff\'s hound' },
      { id: 'turf', label: 'Turf or domain', placeholder: 'e.g. Fremont Street after 2 AM' },
      { id: 'standing', label: 'Standing or title', placeholder: 'e.g. Harpy, Primogen, nobody yet' },
      { id: 'cover', label: 'Mortal cover', placeholder: 'how they pass among the living' },
      { id: 'faction', label: 'Who they answer to', placeholder: 'e.g. the Prince\'s court, a crime family' }
    ]
  },
  {
    id: 'self', label: 'Personality and drives', icon: 'fa-masks-theater',
    fields: [
      { id: 'concept', label: 'Concept', placeholder: 'e.g. a fallen showgirl turned power broker' },
      { id: 'temperament', label: 'Temperament', placeholder: 'e.g. warm in public, cold arithmetic in private' },
      { id: 'ambition', label: 'Ambition', placeholder: 'the long goal' },
      { id: 'desire', label: 'Desire', placeholder: 'what they want right now' },
      { id: 'conviction', label: 'A Conviction', placeholder: 'e.g. never let a child go hungry' },
      { id: 'secret', label: 'Secret', placeholder: 'what they would kill to keep hidden' },
      { id: 'vice', label: 'Weakness or vice', placeholder: 'e.g. gambling, a soft spot for strays' }
    ]
  },
  {
    id: 'mech', label: 'Mechanics to include', icon: 'fa-dice-d20',
    fields: [
      { id: 'powers', label: 'Disciplines or powers', placeholder: 'e.g. Presence 4 with Majesty, some Obfuscate' },
      { id: 'skills', label: 'Best at', placeholder: 'e.g. Persuasion, Insight, Firearms' },
      { id: 'signature', label: 'Signature trick', placeholder: 'the move people tell stories about' },
      { id: 'merits', label: 'Merits, flaws, backgrounds', placeholder: 'e.g. Herd 3, Prey Exclusion (children)' }
    ]
  }
]

export const BRIEF_FIELDS = BRIEF_GROUPS.flatMap(g => g.fields.map(f => ({ ...f, group: g.id })))
const FIELD = Object.fromEntries(BRIEF_FIELDS.map(f => [f.id, f]))

/** Suggestions for the datalists (any text is still accepted). */
export const BRIEF_LISTS = {
  clans: ['Banu Haqim', 'Brujah', 'Caitiff', 'Gangrel', 'Hecata', 'Lasombra', 'Malkavian', 'The Ministry', 'Nosferatu', 'Ravnos', 'Salubri', 'Toreador', 'Tremere', 'Tzimisce', 'Ventrue'],
  generations: ['8th', '9th', '10th', '11th', '12th', '13th', '14th', '15th', '16th'],
  sects: ['Camarilla', 'Anarch', 'Sabbat', 'Autarkis', 'Unaligned', 'Independent', 'Ashirra', 'Second Inquisition'],
  predators: ['Alleycat', 'Bagger', 'Blood Leech', 'Cleaver', 'Consensualist', 'Extortionist', 'Farmer', 'Graverobber', 'Grim Reaper', 'Montero', 'Osiris', 'Pursuer', 'Roadside Killer', 'Sandman', 'Scene Queen', 'Siren', 'Tithe Collector', 'Trapdoor'],
  creeds: ['Entrepreneurial', 'Faithful', 'Inquisitive', 'Martial', 'Underground'],
  tribes: ['Black Furies', 'Bone Gnawers', 'Children of Gaia', 'Galestalkers', 'Ghost Council', 'Glass Walkers', 'Hart Wardens', 'Red Talons', 'Shadow Lords', 'Silent Striders', 'Silver Fangs'],
  auspices: ['Ragabash', 'Theurge', 'Philodox', 'Galliard', 'Ahroun']
}

export const TONES = ['sympathetic', 'monstrous', 'tragic', 'darkly comic', 'glamorous', 'sleazy', 'menacing', 'paranoid', 'ruthless', 'seductive', 'noble', 'pitiable', 'weary', 'zealous', 'unhinged', 'cold', 'warm', 'eccentric', 'mysterious', 'decadent', 'haunted', 'humane']

/** Ties to people already in the world. `line`: how the brief says it, from the new character's side. */
export const TIE_ROLES = {
  sire: { label: 'Sire', line: n => `${n} is their sire.` },
  childe: { label: 'Childe', line: n => `${n} is their childe.` },
  domitor: { label: 'Domitor', line: n => `${n} is their domitor (they are ${n}'s ghoul).` },
  ghoul: { label: 'Their ghoul', line: n => `${n} is their ghoul.` },
  family: { label: 'Family', line: n => `${n} is family to them.` },
  lover: { label: 'Lover', line: n => `${n} is, or was, their lover.` },
  ally: { label: 'Ally', line: n => `${n} is an ally.` },
  friend: { label: 'Friend', line: n => `${n} is a friend.` },
  mentor: { label: 'Mentor', line: n => `${n} is their mentor.` },
  protege: { label: 'Protégé', line: n => `${n} is their protégé.` },
  patron: { label: 'Patron or boss', line: n => `They answer to ${n}.` },
  servant: { label: 'Works for them', line: n => `${n} works for them.` },
  owes: { label: 'They owe', line: n => `They owe ${n} a debt or a boon.` },
  owed: { label: 'Owes them', line: n => `${n} owes them a debt or a boon.` },
  rival: { label: 'Rival', line: n => `${n} is a rival.` },
  enemy: { label: 'Enemy', line: n => `${n} is an enemy.` },
  victim: { label: 'Victim', line: n => `${n} is someone they wronged.` },
  touchstone: { label: 'Touchstone', line: n => `${n} is one of their Touchstones.` },
  coterie: { label: 'Coterie-mate', line: n => `${n} is in their coterie.` },
  other: { label: 'Other', line: n => `They are tied to ${n}.` }
}

export const NOTES_MAX = 20000

export function newBrief () {
  return { open: false, fields: {}, lean: {}, tones: [], ties: [], avoid: '', notes: '' }
}

/** Whether a field shows for this character type ('' = any type, so everything shows). */
export const fieldApplies = (f, charType = '') => !f.types || !charType || f.types.includes(charType)

const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim()

/** The filled fields that apply to this type: [{ id, label, value, lean }]. */
export function filledFields (brief, charType = '') {
  if (!brief) return []
  return BRIEF_FIELDS
    .filter(f => fieldApplies(f, charType))
    .map(f => ({ id: f.id, label: f.label, value: clean(brief.fields?.[f.id]), lean: !!brief.lean?.[f.id] }))
    .filter(f => f.value)
}

/** How much of the brief is filled, for the fold-out's summary line. */
export function briefCount (brief, charType = '') {
  if (!brief) return { fields: 0, tones: 0, ties: 0, notes: 0, avoid: false, any: false }
  const c = {
    fields: filledFields(brief, charType).length,
    tones: (brief.tones ?? []).length,
    ties: (brief.ties ?? []).filter(t => t?.name).length,
    notes: clean(brief.notes).split(' ').filter(Boolean).length,
    avoid: !!clean(brief.avoid)
  }
  c.any = !!(c.fields || c.tones || c.ties || c.notes || c.avoid)
  return c
}

export const hasBrief = (brief, charType = '') => briefCount(brief, charType).any

export function tieLine (t) {
  const role = TIE_ROLES[t.role] ?? TIE_ROLES.other
  const who = `${t.name}${t.what ? ` (${t.what})` : ''}`
  return `${role.line(who)}${clean(t.note) ? ` ${clean(t.note).replace(/([^.!?])$/, '$1.')}` : ''}`
}

/** Keep the notes' own line breaks and bullets, tidy the rest. */
const notesText = s => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, NOTES_MAX)

/**
 * The brief as one block of the request ('' when nothing is filled).
 * `charType`: the type chosen on the form, so a Clan never reaches a mortal's request.
 */
export function briefText (brief, charType = '') {
  if (!hasBrief(brief, charType)) return ''
  const fields = filledFields(brief, charType)
  const must = fields.filter(f => !f.lean)
  const lean = fields.filter(f => f.lean)
  const ties = (brief.ties ?? []).filter(t => t?.name)
  const tones = (brief.tones ?? []).filter(Boolean)
  const out = ['CHARACTER BRIEF (from the Storyteller; it outranks your own ideas wherever the two meet)']
  const line = f => f.id === 'name' ? (f.lean ? `- Name: something like "${f.value}"` : `- Name: use exactly the name "${f.value}".`) : `- ${f.label}: ${f.value}`
  if (must.length) out.push('MUST (hard requirements; the sheet and the profile both follow them exactly):', ...must.map(line))
  if (lean.length) out.push('LEAN (preferences; follow them unless they clash with a MUST line or with the chronicle):', ...lean.map(line))
  if (tones.length) out.push(`TONE: ${tones.join(', ')}. Let it shape the voice, the schemes, the relationships and the rumors, not just the adjectives.`)
  if (ties.length) out.push('TIES TO PEOPLE ALREADY IN THE WORLD (use these exact names; what their own sheets say about them stays true; write each tie into the sheet where it belongs, such as the sire or a Touchstone, and into the relationships):', ...ties.map(t => `- ${tieLine(t)}`))
  const avoid = clean(brief.avoid)
  if (avoid) out.push(`AVOID (leave these out entirely, and do not swap in a near-copy): ${avoid}`)
  const notes = notesText(brief.notes)
  if (notes) out.push('BACKGROUND NOTES (the Storyteller\'s own lore, ideas and bullet points for this character; treat them as canon: build the history, schemes, relationships and rumors on them, expand them into finished prose in the book\'s voice, and never contradict them. Where they leave gaps, fill them to fit. Do not paste them back as a list.)', notes)
  return out.join('\n')
}

/** What the context lookup should search on: the brief's values, tie names and the start of the notes. */
export function briefAbout (brief, charType = '') {
  if (!brief) return ''
  return [
    ...filledFields(brief, charType).map(f => f.value),
    ...(brief.ties ?? []).filter(t => t?.name).map(t => t.name),
    clean(brief.notes).slice(0, 2000)
  ].filter(Boolean).join('\n')
}

/** The request as sent: what was typed, then the brief. With only a brief, the request says to follow it. */
export function requestWithBrief (request, brief, charType = '') {
  const typed = String(request ?? '').trim()
  const block = briefText(brief, charType)
  if (!block) return typed
  return `${typed || 'Create the character the brief below describes.'}\n\n${block}`
}

/** The request the Real Names lookup reads: the brief without its notes and ties (a person the notes call "named X" is not the character). */
export const requestForNames = (request, brief, charType = '') => requestWithBrief(request, brief ? { ...brief, notes: '', ties: [] } : brief, charType)

/** A tie from a cast entry ({ id, name, what }) and a role. */
export const makeTie = (entry, role = 'ally', note = '') => ({ actorId: entry.id ?? '', name: clean(entry.name), what: clean(entry.what), role: TIE_ROLES[role] ? role : 'other', note: clean(note) })

export const fieldLabel = id => FIELD[id]?.label ?? id
