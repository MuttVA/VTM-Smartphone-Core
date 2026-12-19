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
import { chronicleCity, possessive } from './chronicle.js'
import { PROFILE_TIERS, WORD_TARGET, profileTier } from './spec-profile.js'
import { POWER_TIERS } from './spec-sheet.js'
import { SCENARIO_RULE, OPEN_GAPS, CUSTOM_POWERS, PLAIN_VOICE, focusLine, motifLine } from './style.js'

const SHEET_SCHEMA = `{
  "name": "unique full name", "alias": "only if actually used in play", "pronouns": "she/her",
  "charType": "vampire | thinblood | ghoul | mortal | hunter | werewolf",
  "concept": "short concept", "apparentAge": "34", "actualAge": "78", "born": "1947", "embraced": "1981",
  "clan": "real V5 clan (vampires only)", "sect": "Camarilla, Anarch, Independent...", "coterie": "coterie, institution or role if relevant",
  "sire": "sire's name (for a ghoul: the domitor; vampire/ghoul only)", "generation": 10, "bloodPotency": 2, "humanity": 6, "hunger": 2,
  "predatorType": "real V5 predator type", "predatorNote": "one line on how they hunt",
  "ageClass": "fledgling | neonate | ancilla | elder",
  "powerTier": "weak | average | strong | deadly (echo back what you were told below)",
  "ambition": "long-term aim", "desire": "immediate want",
  "convictions": [ { "conviction": "a belief they act on", "touchstone": "a LIVING human tied to it, and who they are to the character" } ],
  "attributes": { "strength": 2, "charisma": 3 },
  "skills": { "brawl": { "value": 2, "specialties": ["Grappling"] }, "streetwise": 3 },
  "disciplines": [ { "discipline": "obfuscate", "dots": 3, "powers": [ { "name": "Cloak of Shadows", "level": 1, "cost": 0, "system": "short rules text, only if you invented the power" } ] } ],
  "hunter": { "creed": "e.g. 'Avenger', 'Defender', 'Innocent', 'Judge', 'Martyr', 'Redeemer', 'Visionary'", "drive": "what pulls them back into the hunt", "desperation": 2, "danger": 1, "despair": false },
  "edges": [ { "edge": "an Edge category key (hunter only)", "dots": 2, "perks": [ { "name": "a real Perk name under that Edge, or an invented one", "description": "short rules/flavor text, only if invented" } ] } ],
  "werewolf": { "auspice": "ragabash | theurge | philodox | galliard | ahroun", "tribe": "a real Garou tribe, e.g. 'Silver Fangs', 'Bone Gnawers'", "rage": 3, "renown": { "glory": 1, "honor": 1, "wisdom": 1 } },
  "gifts": [ { "gift": "a Gift category key (werewolf only): an auspice, a tribe, 'native', or 'rite'", "dots": 2, "powers": [ { "name": "a real Gift name of that category, or an invented one", "level": 1, "cost": 1, "willpowerCost": 0, "renown": "glory | honor | wisdom", "description": "short rules/flavor text, only if invented" } ] } ],
  "advantages": [ { "kind": "merit | background", "name": "Contacts", "title": "the specific thing it is, as a short proper title (Resources: The Booty Ho' & Entertainment Empire; Contacts: LVMPD Vice; Haven: Penthouse 47)", "points": 2, "source": "the in-world reason they have it", "description": "1-3 sentences: what this concretely is for THIS character (named people, places, businesses, how it shows up in play)", "grants": "RARE, optional: only when this literally hands over a Discipline dot, a specific power, or a Unique Power outright" } ],
  "flaws": [ { "kind": "flaw", "name": "Enemy", "title": "who or what exactly, short (Enemy: Detective Ana Ruiz)", "points": 1, "consequence": "what it actually costs them", "description": "1-3 sentences: who or what exactly, and how it bites in play" } ],
  "distinctions": ["Loresheet, Status, Mawla or faction distinction, if relevant"],
  "equipment": [ { "kind": "weapon | armor | gear", "name": "ONE item per entry, e.g. 'Vintage Cartier panther brooch'", "description": "1-2 sentences: what it is, where it came from, why it matters", "quantity": 1, "weaponType": "melee | ranged | supernatural", "weaponValue": 2, "armorValue": 1 } ],
  "dicePools": [ { "label": "Persuade a doorman", "pool": "Charisma + Persuasion" } ]
}`

const PROFILE_SCHEMA = `{
  "epitaph": "2-8 words naming the contradiction or role",
  "quote": "one short line they would say to someone in front of them",
  "mortalTitle": "unique subtitle for MORTAL DAYS", "mortalDays": "prose; separate paragraphs with a blank line",
  "nightsTitle": "unique subtitle for KINDRED NIGHTS", "nights": "prose; separate paragraphs with a blank line",
  "schemes": [ { "title": "", "text": "outcome, method, obstacle, entanglement, what advances if ignored" } ],
  "domain": [ { "name": "place", "rating": "Haven 2 (only Advantages on the sheet)", "text": "" } ],
  "tools": [ { "name": "person, organization or system", "rating": "Retainers 2 (only Advantages on the sheet)", "text": "" } ],
  "relationships": [ { "people": [ { "name": "", "stance": "Protective" } ], "text": "" } ],
  "whispers": [ { "title": "", "text": "the rumor as it circulates", "verdict": "TRUE | FALSE | PARTLY TRUE | UNDECIDED", "explanation": "what is actually true", "evidence": "what can be found", "consequence": "what changes if proven or disproven" } ],
  "mask": "the cover identity as one paragraph: who the mortal world thinks they are and how it holds up",
  "mien": "one paragraph: the body that enters the room, apparent age, clothes, what they carry; no camera instructions",
  "manner": "one or two paragraphs: how they behave with people: humor, temper, flirting, habits, mannerisms, contradictions",
  "statNote": "a Storyteller note printed under the stat block: REQUIRED when the sheet or request has custom powers, techniques, rituals or Blood Sorcery paths the dots do not show (each with a one-line system); otherwise only when the dots mislead",
  "presentation": "Storyteller-only: what changes when hunting, angry, frightened, performing status, or using the Blush of Life",
  "cast": [ { "name": "", "role": "Sire | Touchstone | Retainer | Rival ...", "type": "vampire | thinblood | ghoul | mortal | hunter | werewolf", "importance": "major | minor", "brief": "who they are in one or two sentences, consistent with what this profile says about them" } ],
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

/**
 * A concrete, locally-checkable instruction for the chosen power tier — exact dot counts to hit,
 * not the vague "most traits low, a few defining strengths" line this replaced. Same lesson as the
 * profile prose's per-section word budgets: a model holds to a specific number far better than an
 * impression of one, and checkSheet (spec-sheet.js) checks the AI actually did against this same
 * POWER_TIERS table, so the instruction and the warning are never able to drift apart.
 */
function powerTierInstruction (tierKey) {
  const pt = POWER_TIERS[tierKey] ?? POWER_TIERS.average
  const tierName = pt.label.split(' (')[0]
  const attrDist = Object.entries(pt.attributes).sort((a, b) => b[0] - a[0]).map(([dots, count]) => `${count} at ${dots}`).join(', ')
  return `POWER TIER: ${tierName}. This sets how weak or deadly the character is, separately from age class (a fledgling can be built dangerous; an elder can be built weak) — follow the numbers below exactly, they are checked:
- Attributes (all 9, no more, no less): ${attrDist}.
- Skills: rate ${pt.skills.count[0]}-${pt.skills.count[1]} of them (only the ones this character actually has), with about ${pt.skills.fives} at 5 dots${pt.skills.fives === 0 ? ' (none at 5 for this tier)' : ''}.
- Disciplines/Edges/Gifts (whichever this character's type actually has, if any): aim for ${pt.disciplines.total[0]}-${pt.disciplines.total[1]} total dots${tierKey === 'deadly' ? ' or more' : ''}, with no single Discipline/Edge/Gift category above ${pt.disciplines.max} dots.`
}

export function sheetSystemPrompt (vocab, powerTier = 'average') {
  return `You are the Forge, a Storyteller's assistant that designs the MECHANICS of a full Vampire: The Masquerade 5th Edition character — including Hunter: the Reckoning and Werewolf: the Apocalypse characters, where the request calls for one — for one specific chronicle: the complete character sheet only. The prose profile is written separately, afterwards, against this sheet. You reply with ONE JSON object and nothing else: no prose, no markdown fences.

The object follows this schema (omit keys that do not apply; every value shown is only illustrative):
${SHEET_SCHEMA}

${vocab.promptText()}

${powerTierInstruction(powerTier)}

Rules:
- ${MEMORY_PRECEDENCE}
- ${OPEN_GAPS}
- Give EVERY attribute a rating and the skills the character actually has, each 1-5 with meaningful specialties where they apply — following the POWER TIER distribution above exactly, not a general impression of "mostly low."
- Do NOT write Health or Willpower: the game derives them (Health = Stamina + 3, Willpower = Composure + Resolve).
- "charType" determines everything below it — fill in ONLY the block(s) that match it (disciplines for vampire/thinblood/ghoul, hunter+edges for hunter, werewolf+gifts for werewolf) and leave the others out entirely. If a specific type was requested, write that type — never substitute a different one because it seems to fit the concept better.
- Disciplines: use ONLY the discipline keys listed above, exactly. List the actual powers the character has, taken from the CHRONICLE LIBRARY list when one is given (spelled exactly as listed), otherwise real V5 names spelled as printed, each no higher than the Discipline's dots. Do not add powers to raise totals.
- Hunters — Edges: use ONLY the Edge category keys listed above, exactly, in "edges[].edge" (never the Creed). List only the Perks the character actually has, using real Hunter: the Reckoning Perk names where one fits, spelled exactly as printed — invent one (with a short "description") only when nothing real fits. "creed" is flavor (pick a real Creed or invent a fitting title); Desperation and Danger are each 0-5; "despair" is true only for a hunter who has fully broken.
- Werewolves — Gifts: use ONLY the Gift category keys listed above, exactly, in "gifts[].gift" — these mix auspices (ragabash/theurge/philodox/galliard/ahroun), tribes, "native" and "rite" in one flat list. List only the Gifts the character actually has, using real Werewolf: the Apocalypse Gift names where one fits, spelled exactly as printed — invent one (with level/cost/description) only when nothing real fits. A Gift's "level" is its rank (rarely above the category's own dots); "cost" is Rage dice to activate (usually 0-2); "renown" is whichever of glory/honor/wisdom the Gift's roll draws on. "auspice"/"tribe" are flavor (use real Garou tribes/auspices); Rage is 1-5; Renown (glory/honor/wisdom) is usually 1-3.
- Advantages need an in-world "source" AND a "description"; Flaws need a real "consequence" AND a "description". Rate each with its REAL dots ("points" 1-5 for Backgrounds and Merits, 1-2 for most Flaws) and keep the totals sensible for the age class and power tier: a vampire usually has 2-4 Flaw points, and Backgrounds over 3 dots are for genuinely powerful or old characters. Give every character at least one Flaw, and Merits (not only Backgrounds) where they fit. Give every Background, Merit and Flaw a "title": the specific business, person, place or thing it is (keep "name" the plain trait name, e.g. "Resources", and put the specific in "title"); leave "title" empty only for a trait that has nothing specific behind it, like Iron Will.
- Powers: every Discipline with dots MUST list its powers: one power per dot, at levels that never exceed the dots (so 3 dots = three powers, levels 1-3, at least one at each level up to the dots where the library has one). Never leave "powers" empty.
- ${CUSTOM_POWERS}
- Equipment: each entry is ONE physical item (a weapon, a vehicle, a phone, a piece of jewelry) with its own "description"; never a comma list of several things in one name. 3-8 items that say something about the character. Anything the character depends on (a haven, retainers, allies, contacts, resources, a corporation, a relationship with an institution) must exist here as an Advantage, because the prose is not allowed to grant anything for free.
- An Advantage's "grants" is RARE: only set it when the Advantage is EXPLICITLY meant to hand the character a Discipline dot, a named power, or a Unique Power outright, in the shape { "disciplines": [{"discipline":"obfuscate","dots":1}], "powers": [{"discipline":"obfuscate","name":"Cloak of Shadows"}], "uniquePowers": ["name"] }. Leave it out for an ordinary Advantage — the sheet's own "disciplines" list is where a character's actual Discipline dots belong.
- Convictions each pair with a Touchstone who is a living human. Use real V5 clans, bloodlines and predator types, preferring the CHRONICLE LIBRARY names when that list is given; never invent new clans or core Disciplines.
- "dicePools": 3-6 pools the character commonly rolls (social, investigative, feeding, combat), written "Attribute + Skill" or "Attribute + Discipline" using the keys above.
- Ghoul: put the domitor in "sire"; no clan, generation, Blood Potency or predator type. Mortal: no vampire traits at all. Thin-Blood: generation 14-16, Blood Potency 0, Thin-Blood merits and flaws, and any formulae as powers of the Thin-Blood Alchemy Discipline.
- Weapons: "weaponType" and "weaponValue" only; do not write attack bonuses. When a precise rules value is uncertain, prefer a modest one.
- The name must be unique, culturally plausible without being conspicuously exotic, and not close to any name already in use.
- Use the chronicle: sects, places and people come from the memory and the location given, never a generic default.
- Every "description", "source" and "consequence" is one or two plain sentences of fact (what it is, where, how much, who). ${PLAIN_VOICE}`
}

export function buildSheetRequest ({ request, charType, ageClass, powerTier = 'average', existingNames = [], context, realNames = '' }) {
  const lines = [context, '', `REQUEST\n${request.trim()}`]
  lines.push(`Character type: ${charType}.`)
  if (ageClass) lines.push(`Age class: ${ageClass}.`)
  lines.push(`Power tier: ${(POWER_TIERS[powerTier] ?? POWER_TIERS.average).label.split(' (')[0]} (see POWER TIER above for the exact numbers).`)
  if (existingNames.length) lines.push(`Names already used by actors in this world (do not reuse them or come close): ${existingNames.slice(0, 200).join('; ')}.`)
  if (realNames) lines.push(realNames) // 0.38.0: real names from the Name Bridge (names.js)
  lines.push('Return the JSON object only.')
  return lines.join('\n')
}

// ------------------------------------------------------------ step 2: prose

// A single "keep the WHOLE reply near N words" instruction is weak: a model fills in a JSON object
// one field at a time and generally cannot track a running total across ~30 separate keys. Every
// section instead gets its OWN approximate word count from the importance tier (PROFILE_TIERS in
// spec-profile.js), which a model can hold to as it writes that one field; the tier's total is the
// sanity check on the result, not the mechanism that produces it.
const range = ([lo, hi]) => (lo === hi ? `${lo}` : `${lo}-${hi}`)

const sectionJobs = (tierKey) => {
  const t = PROFILE_TIERS[tierKey]
  const w = t.budget
  const n = t.counts
  return `Each section has its own job and its own approximate length — hold to the length given for EACH section as you write it, rather than trying to track one running total across the whole reply. Never repeat the same biography under several headings, and state each fact once: money trouble, a loyalty or the central conflict gets one clear statement where it belongs, not a mention in every section. Write concrete, idiomatic sentences; no abstract summary lines such as "He feeds on wanting" or "Both miss the trading": say who does what, where.
- epitaph and quote: the epitaph is a sharp 2-8 word title, role or contradiction (a sourcebook prints it under the name, e.g. a rank plus what they really are); the quote is ONE short line (under 20 words) they would actually say to someone in front of them, so the reader hears what talking to them is like: one attitude, in their own slang and rhythm, never a summary of their concept, their troubles or their biography, and never a clan stereotype.
- mortalTitle and nightsTitle: each a short, blunt subtitle of two to five words (a nickname, a job, a crime, a place; no poetry), printed after the section heading (MORTAL DAYS: <title>); the two never repeat each other or the epitaph.
- mortalDays (about ${w.mortalDays} words, in several paragraphs): the facts of the mortal life, roughly in order with years where they are known: where and when they were born, family, class and education (as far as the request gives them; see OPEN QUESTIONS), work, faith or vocation, what they wanted most, what they were good at, their faults and vices, the people who mattered, and the weakness that got them noticed by the wrong people. Include the few events that explain how they act now (what they did, who they hurt or loved, what they got away with), stated as facts, not told as scenes. No destiny talk; their culture is part of their life, not decoration. The last paragraph says how they came to be Embraced (or, for a mortal or ghoul, how they came into the World of Darkness). If they were born or grew up anywhere other than ${chronicleCity()}, the entry must say plainly when, why and how they came to ${chronicleCity()} (here if they came as a mortal, in nights if they came after the Embrace), with the year; never leave the move implied. Where the request does not say why, keep it to a plain sentence that adds no new names, places or deals.
- nights, Kindred Nights (about ${w.nights} words, in several paragraphs), as facts in rough order with years where known: who Embraced them and why (and whether the stated reason was true); what happened right after; where they stand with the sire now; how they feed; how Clan, Bane, sect and the Beast changed what they do; if they came to ${chronicleCity()} after the Embrace, when, why and how they came (with the year); the events that put them where they are now; what they are doing tonight. The last paragraph says plainly what they are doing now, what is going wrong and what happens if nobody steps in. Age creates history, not omniscience or unlimited influence. Any new sire, event or institution belongs in newLore.
- schemes (${range(n.schemes)} of them, about ${w.scheme} words EACH): each a short title of two to four words and a paragraph that says in ordinary sentences what they want, how they are going after it (or who is doing it for them), and what stands in the way or how the coterie gets pulled in, with no "Method:"/"Problem:" labels and no twist line at the end; the two or three that matter most, not all of them. They are moving situations, not quests. At least one arises from the mortal world or daytime infrastructure, one from a relationship, and one from the chronicle's current political or supernatural pressures. Not all are criminal or hostile. No two schemes are about the same kind of trouble (two booking or money disputes count as one): mix a relationship, a threat to their secret or identity, an opportunity, the city's politics and a mortal-world problem.
- domain (${range(n.domain)} named place${n.domain[1] === 1 ? '' : 's'}, about ${w.domain} words EACH): the name of the place, then a paragraph on the two or three most interesting of: real building type and neighborhood, legal ownership versus supernatural claim, public daylight function, feeding grounds and restrictions, security, daytime staff, what happens to it if the character disappears. A whole-city or whole-district claim is allowed only for a ruler whose sheet carries the Herd/Influence to back it; never award a neighborhood as shorthand for influence otherwise.
- tools (${range(n.tools)} named people, organizations or assets, about ${w.tool} words EACH): for each human or ghoul, practical function, why the relationship persists, and the pressure that could make them refuse, betray or leave. Some are places or routines rather than people (a dispatch desk, a valet stand, a church basement, a night-shift ward). Give mortals lives of their own.
- rating (domain and tools): the Backgrounds in parentheses after the name, as a sourcebook prints them (e.g. "Haven 3, Herd 2"), only for Advantages that EXIST on the locked sheet, named exactly as there. Anything relied on but not on the sheet gets no rating and must not be presented as a free asset.
- relationships (${range(n.relationships)} bullets, about ${w.relationship} words EACH): each bullet names ONE person; group people only when they share one identical dynamic and act as a unit (twins, a pair working together), never two people the character feels differently about. Someone already written up in tools is not repeated here; if they are both, the relationship goes here and the tools entry says only what they do for the character. Each person gets their own "stance": a single present-tense word or short phrase for how this character regards them (Loyal, Useful, Wary, Indebted, Fascinated, Ashamed, Resentful, Contempt, "Nobody's Fool"). When the tie is an Advantage on the sheet (Mawla, Allies, Contacts, Status), put the rating before the word, e.g. "Mawla 3, Wary". The paragraph says plainly what they are to each other, what each one gets or owes, where it stands now, and what would change it. Include support as well as friction. Use established characters only where geography, faction, history and knowledge make the link plausible. Build triangles and competing obligations, not a wheel around the player coterie.
- mask (about ${w.mask} words), mien (about ${w.mien} words) and manner (about ${w.manner} words): printed as the three bullets of MASK AND MIEN. mask is the mortal cover identity as a paragraph (occupation or story, how well it holds up when someone looks closely, and a Mask rating in parentheses only if the sheet has that Advantage); mien is what they look like: apparent age, height and build, skin and hair, scars and marks with how far they go, clothes (stage or work versus everyday), what they carry, and how other people actually see them, which may differ from how they see themselves (someone scarred can still be striking, and the reader should know it). manner is what being around them is like: how they talk, their humor, temper and charm, how they flirt or keep people off, their habits and signature gestures (every one the request or notes name), what they are vain or touchy about, and the contradictions people notice. Use every personality trait, habit and look the request and notes give: this is where the character comes alive, so do not trade it away for plot. Attractiveness and disability are concrete details, never substitutes for identity. presentation (Storyteller-only, about ${w.mien} words) is how that changes under pressure.
- whispers (${range(n.whispers)} of them, about ${w.whisper} words EACH for "text"; keep verdict/explanation/evidence/consequence to a sentence or two apiece): each a short title of two to four words and the rumor as ${possessive(chronicleCity())} Kindred, mortals, staff, rivals or neighborhood observers would actually repeat it, with a credible source or visible circumstance. Mix true, false, distorted and unresolved. A false rumor must still reveal fear, prejudice, propaganda, mistaken evidence or an agenda. verdict/explanation/evidence/consequence are Storyteller-only truth notes, never shown beside the rumor. Do not casually expose protected chronicle secrets; if a rumor touches one, something real must point to it and the rumor may still be wrong.
- statNote: REQUIRED (as long as it needs, up to about 350 words) when the sheet, request or notes name custom or homebrew powers, signature techniques, rituals or Blood Sorcery paths, specialties or Flaws a Storyteller needs at the table: list each with its name and a one-line system (cost, roll, Difficulty, effect, limits), exactly as given (custom powers are also full powers on the sheet; this is the quick reference). Otherwise (about ${w.note} words, OPTIONAL) only when the stat block would mislead, e.g. modest dots but an army of retainers.
- cast: every NAMED person other than this character who appears anywhere in the profile or the sheet (sire or domitor, Touchstones, thralls, relationships, whispers, schemes) and who is not already an established canon character (those go in canonConnections instead). Give each a type, and mark "major" those the coterie is likely to meet or who anchor a scheme; the rest are "minor". A one-or-two-sentence "brief" is enough — the Storyteller builds each of them next, so it must agree with everything written about them here, not add new detail.
- Storyteller-only fields (about ${w.utility} words each, where prose applies): canonConnections and newLore (label new material honestly as a proposal), knowledge (the six categories: public/mortal cover, common Kindred rumor, faction knowledge, PC-known information, the character's own belief or misunderstanding, and ST-only truth — a sentence or two per category, not a full paragraph), firstAppearance (a playable scene), escalation, portrayal with 3-5 SHORT original sample lines, breakingPoint, and separate portraitPrompt and tokenPrompt.`
}

const lengthLine = (tierKey) => {
  const t = PROFILE_TIERS[tierKey]
  const name = t.label.split(' (')[0].toUpperCase()
  return `LENGTH: a ${name} entry — ${t.who}. This tier sets how much room the character gets, the way a city sourcebook gives its ruler the longest entry and its secondary cast shorter ones; every tier keeps every section. The section lengths above are what keep this in range — hold to each one as you write it. Added up, the printed prose (mortalDays, nights, schemes, domain, tools, relationships, mask, mien, manner, whispers; not the stat note) should land around ${t.words[0].toLocaleString()}-${t.words[1].toLocaleString()} words; that total is a result of the per-section lengths, not a separate target to track. The Storyteller-only fields do not count toward it and should stay brief.`
}

export function profileSystemPrompt (tier = 'major') {
  const key = profileTier(tier)
  const city = chronicleCity()
  return `You are the Forge, a Storyteller's assistant that writes the PROSE of a character entry for a city sourcebook set in one specific Vampire: The Masquerade 5th Edition chronicle: laid out like an official city book, practical and usable at the table, written as a Storyteller's dossier in plain prose (see PLAIN VOICE): each section states facts a Storyteller can use, never a story told for effect. The entry is printed in this order: name, Epitaph, Quote, Clan; MORTAL DAYS: <subtitle>; KINDRED NIGHTS: <subtitle>; PLOTS AND SCHEMES; DOMAIN AND HAVEN; THRALLS AND TOOLS; KINDRED RELATIONSHIPS; MASK AND MIEN; WHISPERS; then the stat block, which is built from the locked sheet, not by you. The character's mechanics are ALREADY DECIDED and are given to you as a locked sheet; write an entry that fits them. You reply with ONE JSON object and nothing else: no prose outside it, no markdown fences.

The object follows this schema (omit keys that do not apply; every value shown is only illustrative):
${PROFILE_SCHEMA}

Rules:
- ${MEMORY_PRECEDENCE}
- Write in plain third person, past tense for history and present tense for now. Never explain the process, and never call the character an "NPC".
- ${PLAIN_VOICE}
- ${SCENARIO_RULE}
- ${OPEN_GAPS}
- The stakes are people, appetite, loyalty, fear, faith, territory and the Beast. Bureaucracy, records-keeping and paperwork are never the engine of a scheme, a relationship or a rumor unless the request asks for them.
- The locked sheet is the truth. The prose may not grant powers, allies, havens, wealth or influence the sheet lacks, and must not contradict its name, dates, clan, generation, Blood Potency, sect, ratings or convictions.
- For a ghoul or mortal, "nights" covers their nights in the World of Darkness (supernatural exposure, employer or domitor). For a Hunter, "mortalDays" is life before the hunt and "nights" is their time active in it — Drive, Creed, close calls, what Desperation and Danger look like for them. For a Werewolf, "mortalDays" is life before the First Change and "nights" is their life as Garou — Auspice, Tribe, packmates, their place in the Litany. Do not invent a sire, generation, Blood Potency, predator type, Disciplines, or an Embrace for a character who cannot have them.
- Imitate the structure and usefulness of city-sourcebook entries, never another book's wording, characters or phrasing.
- Use the chronicle: neighborhoods, travel constraints, climate and weather, language, food, music, property pressure and night labor should be specific to ${city}, never a generic vampire transplanted there. Respect the cultures depicted; do not flatten them into accents or stereotypes.
- ${sectionJobs(key)}
${lengthLine(key)}`
}

/** The sheet as compact JSON the prose step can read (names, not registry keys; empty fields dropped). */
export function sheetForProse (sheet, vocab) {
  const disciplineName = id => vocab.disciplines.find(d => d.id === id)?.name ?? id
  const edgeName = id => vocab.edges.find(e => e.id === id)?.name ?? id
  const giftName = id => vocab.gifts.find(g => g.id === id)?.name ?? id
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
    creed: sheet.hunter?.creed, drive: sheet.hunter?.drive, desperation: sheet.hunter?.desperation, danger: sheet.hunter?.danger, despair: sheet.hunter?.despair || undefined,
    edges: sheet.edges.map(e => ({ edge: edgeName(e.edge), dots: e.dots, perks: e.perks.map(p => p.name) })),
    auspice: sheet.werewolf?.auspice, tribe: sheet.werewolf?.tribe, rage: sheet.werewolf?.rage, renown: sheet.werewolf?.renown,
    gifts: sheet.gifts.map(g => ({ gift: giftName(g.gift), dots: g.dots, powers: g.powers.map(p => p.name) })),
    advantages: sheet.advantages.map(a => ({ name: a.name, ...(a.title ? { title: a.title } : {}), points: a.points, source: a.note })),
    flaws: sheet.flaws.map(f => ({ name: f.name, ...(f.title ? { title: f.title } : {}), points: f.points, consequence: f.note })),
    distinctions: sheet.distinctions, equipment: sheet.equipment.map(e => e.name)
  }
  return JSON.stringify(data, (k, v) => (v === '' || v === undefined || (Array.isArray(v) && !v.length) ? undefined : v), 1)
}

export function buildProfileRequest ({ request, detail, sheetJson, context, realNames = '', focus = 'life', motifs = [] }) {
  const t = PROFILE_TIERS[profileTier(detail)]
  return [context, '', `LOCKED CHARACTER SHEET (write to it; do not change it)\n${sheetJson}`, '', `REQUEST\n${request.trim()}`, `Importance tier: ${t.label.split(' (')[0]} (about ${t.words[0].toLocaleString()}-${t.words[1].toLocaleString()} words of printed prose).`, ...[focusLine(focus), motifLine(motifs)].filter(Boolean), ...(realNames ? [realNames] : []), 'Return the JSON object only.'].join('\n')
}

const PATCH_RULES = 'Reply with ONLY a JSON object holding the fields that change, using the same key names as before; leave out everything that stays the same. For a list field (such as schemes, relationships, whispers, cast, advantages, flaws, disciplines, edges, gifts, equipment, convictions) give the COMPLETE new list for that field. For attributes, skills and knowledge give only the entries that change (use null to remove a skill). Do not re-send unchanged text. If nothing needs to change, reply {}.'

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

const wordCount = s => (s || '').trim().split(/\s+/).filter(Boolean).length

/**
 * An instruction for buildProfilePatch that asks the AI to shorten specific, named fields — using
 * the actual word count each one came in at, computed here, not a fresh guess at a word count from
 * a blank page. This is deliberately a COMPRESSION task (an existing amount of text, cut by a known
 * amount) rather than a second attempt at "write about N words," because the first is something a
 * model can do reliably and the second is exactly the thing repeated prompt tuning already failed
 * to fix. Returns '' when the profile is already within its overall target.
 *
 * A per-field cap alone MISSES the common failure mode here: a profile can have every single field
 * sitting comfortably inside its own section target and still land 1,500+ words over the OVERALL
 * target, simply because it has many items (a Prince-tier profile legitimately runs 8 schemes, 6
 * relationships...). So this checks the real total first; once it's over, every field old enough to
 * be worth trimming gets scaled down by the same ratio needed to bring the total to the middle of
 * the target range — not just the handful of fields that individually happen to run over.
 */
export function tightenInstruction (profile, tier = 'major') {
  const detail = profileTier(tier)
  const target = WORD_TARGET[detail]
  const goal = Math.round((target[0] + target[1]) / 2) // aim for the middle of the range, not just under the ceiling

  const fields = [
    ['mortalDays', profile.mortalDays],
    ['nights (Kindred Nights)', profile.nights],
    ['mask', profile.mask],
    ['mien', profile.mien],
    ['manner', profile.manner],
    ...profile.schemes.map((s, i) => [`schemes[${i}] ("${s.title}")`, s.text]),
    ...profile.domain.map((d, i) => [`domain[${i}] ("${d.name}")`, d.text]),
    ...profile.tools.map((t, i) => [`tools[${i}] ("${t.name}")`, t.text]),
    ...profile.relationships.map((r, i) => [`relationships[${i}] ("${r.name}")`, r.text]),
    ...profile.whispers.map((wh, i) => [`whispers[${i}] ("${wh.title}").text`, wh.text])
  ].map(([label, text]) => ({ label, n: wordCount(text) })).filter(f => f.n > 0)

  const total = fields.reduce((sum, f) => sum + f.n, 0)
  if (total <= target[1]) return '' // already within the stated range

  const ratio = goal / total
  const lines = fields
    .filter(f => f.n > 30) // skip anything already brief — not worth asking to shrink further
    .map(f => ({ ...f, cut: Math.max(25, Math.round(f.n * ratio)) }))
    .filter(f => f.cut <= f.n - 10) // only list a field if there's a real cut to make
    .map(f => `${f.label}: currently ~${f.n} words — cut to about ${f.cut}`)
  if (!lines.length) return ''

  return `The profile as a whole is about ${total.toLocaleString()} words, over the ~${target[0].toLocaleString()}-${target[1].toLocaleString()} word target for a ${PROFILE_TIERS[detail].label.split(' (')[0]} profile — likely because it has many items (schemes, relationships...) that are each individually reasonable but add up. Shorten ONLY the fields below, each to about the length given — do not touch anything not listed, and do not add or remove any section or entry:\n${lines.map(l => `- ${l}`).join('\n')}\nCut by trimming detail and tightening sentences, not by deleting whole ideas: each field must still read as a finished thought when you're done. Keep every fact that matters — named people, places, canon ties, new lore, mechanics (Advantage names and ratings exactly as given), and for whispers the Storyteller-only truth notes (verdict/explanation/evidence/consequence) — you are shortening the WRITING, not removing substance.`
}
