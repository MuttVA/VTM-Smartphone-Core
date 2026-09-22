/**
 * VtM Chronicle Suite — Forge: profile prompts
 *
 * Book-ready profiles are generated in TWO steps so the prose can never
 * contradict the mechanics and neither reply is huge:
 *   1. the full character SHEET (attributes, skills, Disciplines, advantages...);
 *   2. the PROSE profile, written against that sheet, which is sent back to the
 *      AI as locked data.
 * Each system prompt opens with the Storyteller's-memory-wins precedence line.
 * The section jobs below condense the Storyteller's own profile standard; the
 * full text of it lives in their Chronicle Memory and is followed over this.
 */

import { MEMORY_PRECEDENCE } from './prompts.js'
import { WORD_TARGET } from './spec-profile.js'

const SHEET_SCHEMA = `{
  "name": "unique full name", "alias": "only if actually used in play", "pronouns": "she/her",
  "charType": "vampire | thinblood | ghoul | mortal",
  "concept": "short concept", "apparentAge": "34", "actualAge": "78", "born": "1947", "embraced": "1981",
  "clan": "real V5 clan (vampires only)", "sect": "Camarilla, Anarch, Independent...", "coterie": "coterie, institution or role if relevant",
  "sire": "sire's name (for a ghoul: the domitor)", "generation": 10, "bloodPotency": 2, "humanity": 6, "hunger": 2,
  "predatorType": "real V5 predator type", "predatorNote": "one line on how they hunt",
  "ageClass": "fledgling | neonate | ancilla | elder",
  "ambition": "long-term aim", "desire": "immediate want",
  "convictions": [ { "conviction": "a belief they act on", "touchstone": "a LIVING human tied to it, and who they are to the character" } ],
  "attributes": { "strength": 2, "charisma": 3 },
  "skills": { "brawl": { "value": 2, "specialties": ["Grappling"] }, "streetwise": 3 },
  "disciplines": [ { "discipline": "obfuscate", "dots": 3, "powers": [ { "name": "Cloak of Shadows", "level": 1, "cost": 0, "system": "short rules text, only if you invented the power" } ] } ],
  "advantages": [ { "kind": "merit | background", "name": "Contacts", "points": 2, "source": "the in-world reason they have it", "grants": "RARE, optional: only when this literally hands over a Discipline dot, a specific power, or a Unique Power outright" } ],
  "flaws": [ { "name": "Enemy", "points": 1, "consequence": "what it actually costs them" } ],
  "distinctions": ["Loresheet, Status, Mawla or faction distinction, if relevant"],
  "equipment": [ { "kind": "weapon | armor | gear", "name": "", "weaponType": "melee | ranged | supernatural", "weaponValue": 2, "armorValue": 1 } ],
  "dicePools": [ { "label": "Persuade a doorman", "pool": "Charisma + Persuasion" } ]
}`

const PROFILE_SCHEMA = `{
  "epitaph": "2-8 words naming the contradiction or role",
  "quote": "one or two original sentences in the character's own voice",
  "mortalTitle": "unique subtitle for MORTAL DAYS", "mortalDays": "prose; separate paragraphs with a blank line",
  "nightsTitle": "unique subtitle for KINDRED NIGHTS", "nights": "prose; separate paragraphs with a blank line",
  "schemes": [ { "title": "", "text": "outcome, method, obstacle, entanglement, what advances if ignored" } ],
  "domain": [ { "name": "place", "rating": "Haven 2 (only Advantages on the sheet)", "text": "" } ],
  "tools": [ { "name": "person, organization or system", "rating": "Retainers 2 (only Advantages on the sheet)", "text": "" } ],
  "relationships": [ { "name": "", "stance": "Protective", "text": "" } ],
  "whispers": [ { "title": "", "text": "the rumor as it circulates", "verdict": "TRUE | FALSE | PARTLY TRUE | UNDECIDED", "explanation": "what is actually true", "evidence": "what can be found", "consequence": "what changes if proven or disproven" } ],
  "mask": "cover identity, records, obligations, what scrutiny it cannot survive",
  "mien": "how they look and move; no camera instructions",
  "presentation": "what changes when hunting, angry, frightened, performing status, or using the Blush of Life",
  "cast": [ { "name": "", "role": "Sire | Touchstone | Retainer | Rival ...", "type": "vampire | thinblood | ghoul | mortal", "importance": "major | minor", "brief": "who they are in one or two sentences, consistent with what this profile says about them" } ],
  "canonConnections": ["established people, factions, places, events and current-state facts used"],
  "newLore": ["every new person, business, place, event, secret or institution this proposes"],
  "knowledge": { "public": "", "rumor": "", "faction": "", "pcKnown": "", "spcBelief": "", "stOnly": "" },
  "firstAppearance": "a playable entrance situation, not a monologue",
  "escalation": "the next two or three moves they make without the coterie",
  "portrayal": "voice, cadence, physical habits, wants in the scene", "sampleLines": ["3-5 original lines"],
  "breakingPoint": "what makes them flee, frenzy, confess, bargain, betray or turn violent",
  "portraitPrompt": "a separate image prompt; never bake established characters into it", "tokenPrompt": "a separate token prompt"
}`

// ------------------------------------------------------------ step 1: sheet

export function sheetSystemPrompt (vocab) {
  return `You are the Forge, a Storyteller's assistant that designs the MECHANICS of a full Vampire: The Masquerade 5th Edition character for one specific chronicle: the complete character sheet only. The prose profile is written separately, afterwards, against this sheet. You reply with ONE JSON object and nothing else: no prose, no markdown fences.

The object follows this schema (omit keys that do not apply; every value shown is only illustrative):
${SHEET_SCHEMA}

${vocab.promptText()}

Rules:
- ${MEMORY_PRECEDENCE}
- Give EVERY attribute (1-5) and the skills the character actually has (1-5, with meaningful specialties). Keep ratings coherent with the calibration in the chronicle memory: most traits low, a few defining strengths, and Discipline dots that match the age class you choose.
- Do NOT write Health or Willpower: the game derives them (Health = Stamina + 3, Willpower = Composure + Resolve).
- Disciplines: use ONLY the discipline keys listed above, exactly. List the actual powers the character has (real V5 names, spelled as printed), each no higher than the Discipline's dots. Do not add powers to raise totals.
- Advantages need an in-world "source"; Flaws need a real "consequence". Anything the character depends on (a haven, retainers, allies, contacts, resources, a corporation, a relationship with an institution) must exist here as an Advantage, because the prose is not allowed to grant anything for free.
- An Advantage's "grants" is RARE: only set it when the Advantage is EXPLICITLY meant to hand the character a Discipline dot, a named power, or a Unique Power outright, in the shape { "disciplines": [{"discipline":"obfuscate","dots":1}], "powers": [{"discipline":"obfuscate","name":"Cloak of Shadows"}], "uniquePowers": ["name"] }. Leave it out for an ordinary Advantage — the sheet's own "disciplines" list is where a character's actual Discipline dots belong.
- Convictions each pair with a Touchstone who is a living human. Use real V5 clans and predator types; never invent new clans or core Disciplines.
- "dicePools": 3-6 pools the character commonly rolls (social, investigative, feeding, combat), written "Attribute + Skill" or "Attribute + Discipline" using the keys above.
- Ghoul: put the domitor in "sire"; no clan, generation, Blood Potency or predator type. Mortal: no vampire traits at all. Thin-Blood: generation 14-16, Blood Potency 0, Thin-Blood merits and flaws, and any formulae as powers of the Thin-Blood Alchemy Discipline.
- Weapons: "weaponType" and "weaponValue" only; do not write attack bonuses. When a precise rules value is uncertain, prefer a modest one.
- The name must be unique, culturally plausible without being conspicuously exotic, and not close to any name already in use.
- Use the chronicle: sects, places and people come from the memory and the location given, never a generic default.`
}

export function buildSheetRequest ({ request, charType, ageClass, existingNames = [], context }) {
  const lines = [context, '', `REQUEST\n${request.trim()}`]
  lines.push(`Character type: ${charType}.`)
  if (ageClass) lines.push(`Age class: ${ageClass}.`)
  if (existingNames.length) lines.push(`Names already used by actors in this world (do not reuse them or come close): ${existingNames.slice(0, 200).join('; ')}.`)
  lines.push('Return the JSON object only.')
  return lines.join('\n')
}

// ------------------------------------------------------------ step 2: prose

const SECTION_JOBS = `Each section has its own job; never repeat the same biography under several headings:
- epitaph and quote: the epitaph is a sharp 2-8 word contradiction or role; the quote is one or two ORIGINAL sentences that show voice, priorities and cadence, not a summary of the biography or a clan stereotype.
- mortalDays: the mortal person before the vampire. Formative family or chosen family, class and education, work, faith or vocation, the desire that organised the mortal life, and the contradiction that made them vulnerable to the World of Darkness. Select incidents that explain present behavior (this is not a resume). Preserve agency, competence, pleasure and fault; no destiny narratives; culture is never decoration. End on the decision, loss or crisis that makes the Embrace legible.
- nights (Kindred Nights): who chose them and whether the stated reason was true; the Embrace and its aftermath; the relationship with the sire; early feeding and moral adaptation; how Clan, Bane, sect, local history and the Beast changed them; the few turning points that created their present position; what they are doing tonight. End with current momentum: why they matter now, what is becoming unstable, what changes if no one intervenes. Age creates history, not omniscience or unlimited influence. Any new sire, event or institution belongs in newLore.
- schemes: titled agendas. Each gives the desired outcome, the current method or intermediary, the obstacle or moral cost, how someone could discover it or be entangled in it, and what advances if the coterie ignores it. They are moving situations, not quests. At least one arises from the mortal world or daytime infrastructure, one from a relationship, and one from the chronicle's current political or supernatural pressures. Not all are criminal or hostile.
- domain: 1-3 named places (a suite, rented storage, a family house, a church office, a clinic bay may beat a fortress). For each: the real building type and neighborhood, legal ownership versus supernatural claim, public daylight function, feeding access and restrictions, security, cameras, entrances, service routes, parking and escape, daytime staff and what they know, mortal stakeholders, and what happens to the site if the character disappears. Never award a whole neighborhood as shorthand for influence.
- tools: 2-5 named people, organizations or assets. For each human or ghoul: practical function, why the relationship persists, what they believe, what they want independently, and the pressure that could make them refuse, betray or leave. Some are systems (a dispatch desk, a condo-board vote, a funeral-home account, a pharmacy login). Give mortals lives and leverage.
- rating (domain and tools): put a rating only for an Advantage that EXISTS on the locked sheet, named exactly as there (e.g. "Haven 2", "Retainers 2"). Anything relied on but not on the sheet gets no rating and must not be presented as a free asset.
- relationships: named, each with "stance", a precise present-tense emotion (Proud, Indebted, Protective, Suspicious, Fascinated, Ashamed, Resentful, Afraid, Grieving, Opportunistic). Cover shared history, what currently passes between them, what each thinks the relationship is, what is unsaid, and the event that could change it. Include support as well as friction. Use established characters only where geography, faction, history and knowledge make the link plausible. Build triangles and competing obligations, not a wheel around the player coterie.
- whispers: short titled rumors that Miami's Kindred, mortals, staff, clients, rivals or neighborhood observers would actually repeat, each with a credible source or visible circumstance. Mix true, false, distorted and unresolved. A false rumor must still reveal fear, prejudice, propaganda, mistaken evidence or an agenda. For each, fill verdict, explanation, evidence and consequence: those form a Storyteller-only ledger and are never shown beside the rumor. Do not casually expose protected chronicle secrets; if a rumor touches one, an evidence trail must exist and the rumor may still be wrong.
- mask, mien, presentation: the mortal cover identity (occupation or story, legal and digital plausibility, records, obligations, the scrutiny it cannot survive), then the body that enters the room and how it changes under pressure. Attractiveness and disability are concrete details, never substitutes for identity.
- cast: every NAMED person other than this character who appears anywhere in the profile or the sheet (sire or domitor, Touchstones, thralls, relationships, whispers, schemes) and who is not already an established canon character (those go in canonConnections instead). Give each a type, and mark "major" those the coterie is likely to meet or who anchor a scheme; the rest are "minor". The Storyteller builds each of them next, so their "brief" must agree with everything written about them here.
- Storyteller-only fields: canonConnections and newLore (label new material honestly as a proposal), knowledge (the six categories: public/mortal cover, common Kindred rumor, faction knowledge, PC-known information, the character's own belief or misunderstanding, and ST-only truth), firstAppearance (a playable scene), escalation, portrayal with 3-5 original sample lines, breakingPoint, and separate portraitPrompt and tokenPrompt.`

const LENGTH = {
  full: `LENGTH: a FULL profile, ${WORD_TARGET.full[0].toLocaleString()}-${WORD_TARGET.full[1].toLocaleString()} words across the prose fields — deliberately longer than even a real Chicago by Night Prince gets (that tops out around 2,600 words). Treat ${WORD_TARGET.full[1].toLocaleString()} as a real ceiling, not a floor to clear: stop once you're in range rather than continuing to elaborate. Section counts follow the book's own scale though: 3-5 schemes for most characters, up to 8 for someone as major as a Prince; 1-3 domain entries, 2-5 tools, 3-6 relationships, 3-5 whispers — depth within each section is where the length goes, not more sections or padding.`,
  supporting: `LENGTH: a SUPPORTING profile, ${WORD_TARGET.supporting[0].toLocaleString()}-${WORD_TARGET.supporting[1].toLocaleString()} words across the prose fields. Treat ${WORD_TARGET.supporting[1].toLocaleString()} as a real ceiling, not a floor to clear. Compress mortalDays and nights to one or two paragraphs each. 2-3 schemes, 1-2 domain entries, 1-3 tools, 2-4 relationships, 2-3 whispers.`
}

export function profileSystemPrompt (detail = 'full') {
  return `You are the Forge, a Storyteller's assistant that writes the PROSE of a book-ready character profile for one specific Vampire: The Masquerade 5th Edition chronicle, in the organization of a city sourcebook: practical, specific, and usable at the table. The character's mechanics are ALREADY DECIDED and are given to you as a locked sheet; write a profile that fits them. You reply with ONE JSON object and nothing else: no prose outside it, no markdown fences.

The object follows this schema (omit keys that do not apply; every value shown is only illustrative):
${PROFILE_SCHEMA}

Rules:
- ${MEMORY_PRECEDENCE}
- Write finished sourcebook prose in confident third person. Never explain the process, and never call the character an "NPC".
- The locked sheet is the truth. The prose may not grant powers, allies, havens, wealth or influence the sheet lacks, and must not contradict its name, dates, clan, generation, Blood Potency, sect, ratings or convictions.
- For a ghoul or mortal, "nights" covers their nights in the World of Darkness (supernatural exposure, employer or domitor). Do not invent a sire, generation, Blood Potency, predator type or Disciplines for a character who cannot have them.
- Imitate the usefulness of city-sourcebook profiles, never another book's wording, characters or phrasing.
- Use the chronicle: neighborhoods, travel constraints, humidity, storms, language, food, music, property pressure and night labor should be specific to Miami, never a generic vampire transplanted under palm trees. Respect the cultures depicted; do not flatten them into accents or stereotypes.
- ${SECTION_JOBS}
${LENGTH[detail] ?? LENGTH.full}`
}

/** The sheet as compact JSON the prose step can read (names, not registry keys; empty fields dropped). */
export function sheetForProse (sheet, vocab) {
  const disciplineName = id => vocab.disciplines.find(d => d.id === id)?.name ?? id
  const data = {
    name: sheet.name, alias: sheet.alias, pronouns: sheet.pronouns, type: sheet.charType,
    apparentAge: sheet.apparentAge, actualAge: sheet.actualAge, born: sheet.born, embraced: sheet.embraced,
    clan: sheet.clan, sect: sheet.sect, coterie: sheet.coterie, sireOrDomitor: sheet.sire, generation: sheet.generation,
    bloodPotency: sheet.charType === 'vampire' ? sheet.bloodPotency : undefined, humanity: sheet.humanity || undefined, hunger: sheet.hunger || undefined,
    predatorType: sheet.predatorType, ageClass: sheet.ageClass, ambition: sheet.ambition, desire: sheet.desire, convictions: sheet.convictions,
    attributes: Object.fromEntries(Object.entries(sheet.attributes).map(([id, v]) => [vocab.label(`attributes.${id}`), v])),
    skills: Object.fromEntries(Object.entries(sheet.skills).map(([id, s]) => [vocab.label(`skills.${id}`), s.specialties.length ? `${s.value} (${s.specialties.join(', ')})` : s.value])),
    health: sheet.health, willpower: sheet.willpower,
    disciplines: sheet.disciplines.map(d => ({ discipline: disciplineName(d.discipline), dots: d.dots, powers: d.powers.map(p => p.name) })),
    advantages: sheet.advantages.map(a => ({ name: a.name, points: a.points, source: a.note })),
    flaws: sheet.flaws.map(f => ({ name: f.name, points: f.points, consequence: f.note })),
    distinctions: sheet.distinctions, equipment: sheet.equipment.map(e => e.name)
  }
  return JSON.stringify(data, (k, v) => (v === '' || v === undefined || (Array.isArray(v) && !v.length) ? undefined : v), 1)
}

export function buildProfileRequest ({ request, detail, sheetJson, context }) {
  return [context, '', `LOCKED CHARACTER SHEET (write to it; do not change it)\n${sheetJson}`, '', `REQUEST\n${request.trim()}`, `Detail level: ${detail === 'supporting' ? 'supporting profile' : 'full book profile'}.`, 'Return the JSON object only.'].join('\n')
}

const PATCH_RULES = 'Reply with ONLY a JSON object holding the fields that change, using the same key names as before; leave out everything that stays the same. For a list field (such as schemes, relationships, whispers, cast, advantages, flaws, disciplines, equipment, convictions) give the COMPLETE new list for that field. For attributes, skills and knowledge give only the entries that change (use null to remove a skill). Do not re-send unchanged text. If nothing needs to change, reply {}.'

/** Revising the SHEET: only the changed fields come back, and are merged into the sheet already written. */
export function buildSheetPatch (instruction) {
  return `Revise the character sheet above as follows: ${instruction.trim()}\nIf this request is only about prose (backstory, tone, relationships, wording) and needs no mechanical change, reply {}. ${PATCH_RULES}`
}

/**
 * Revising the PROFILE: only the changed fields come back. When the sheet under
 * it changed too, the new sheet is included so the prose is updated only where
 * the mechanical change requires it.
 */
export function buildProfilePatch (instruction, sheetJson = '') {
  return `Revise the profile above as follows: ${instruction.trim()}\n${sheetJson ? `The locked character sheet was also revised and is now:\n${sheetJson}\nUpdate only the profile fields the sheet's changes require (for example an Advantage that was added, removed or re-rated).\n` : ''}${PATCH_RULES}`
}
