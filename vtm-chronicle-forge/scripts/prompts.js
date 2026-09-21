/**
 * VtM Chronicle Suite — Forge: prompts
 *
 * The instructions the AI receives. As in the DnD Bestiary/Essence modules,
 * the AI writes a neutral, rules-level JSON spec (intent, not Foundry's raw
 * data) and is told NOT to compute anything the game derives; the spec layer
 * then repairs it and the builders turn it into real documents. The Disciplines,
 * attributes and skills come from the live registries (vocab.promptText()).
 */

import { TIER_GUIDE } from './spec-spc.js'
import { ITEM_KINDS } from './spec-item.js'

const range = ([lo, hi]) => (lo === hi ? String(lo) : `${lo}-${hi}`)

/**
 * Sent with every system prompt. The Forge's built-in rules are only defaults:
 * the Storyteller's own rules (in the Chronicle Memory) take precedence, so
 * house calibration, canon-precedence order and current-state locks are never
 * overridden by wording written before the Forge knew about them.
 */
export const MEMORY_PRECEDENCE = "The CHRONICLE MEMORY in the user message is the Storyteller's own reference. It may contain their rules for you, a canon-precedence order, hard current-state locks, and calibration numbers. Follow it. Where it conflicts with the defaults in these instructions, the memory wins."

const tierTable = () => Object.entries(TIER_GUIDE)
  .map(([id, g]) => `- ${id} (${g.label}): standard pools ${range(g.standard)}, best exceptional pools ${range(g.exceptional)}, Health ${range(g.health)}, Willpower ${range(g.willpower)}, general difficulty ${range(g.normal)} normal / ${range(g.strongest)} strongest`)
  .join('\n')

// ------------------------------------------------------------------- SPCs

const SPC_SCHEMA = `{
  "name": "string",
  "title": "short role or epithet, e.g. 'Fixer for the Ventrue court'",
  "summary": "one sentence pitch",
  "spcType": "mortal | ghoul | vampire",
  "tier": "minor | competent | dangerous | elite",
  "standardPools": { "physical": 4, "social": 3, "mental": 3 },
  "exceptionalPools": [ { "skill": "brawl", "value": 7 } ],
  "generalDifficulty": { "normal": 3, "strongest": 5 },
  "health": 6,
  "willpower": 5,
  "vampire": { "clan": "Nosferatu", "generation": 10, "bloodPotency": 2, "hunger": 2, "humanity": 6, "predatorType": "Sandman", "sire": "name (for a ghoul, put the domitor here)" },
  "disciplines": [ { "discipline": "obfuscate", "dots": 3, "powers": [ { "name": "Cloak of Shadows", "level": 1, "cost": 0, "system": "short rules text (only needed if you invent the power)" } ] } ],
  "traits": [ { "name": "Special ability or trait", "dice": 6, "text": "what it does" } ],
  "features": [ { "kind": "merit | flaw | background", "name": "Contacts", "points": 2, "text": "how it shows up" } ],
  "gear": [ { "kind": "weapon", "name": "Glock 19", "weaponType": "ranged", "weaponValue": 3, "text": "concealable" }, { "kind": "armor", "name": "Kevlar vest", "armorValue": 2 }, { "kind": "gear", "name": "Burner phone" } ],
  "bio": { "concept": "", "ambition": "", "desire": "", "appearance": "", "personality": "", "history": "", "secrets": "GM-only truths", "hooks": ["adventure hooks tied to the chronicle"] }
}`

export function spcSystemPrompt (vocab) {
  return `You are the Forge, a Storyteller's assistant that designs Vampire: The Masquerade 5th Edition Storyteller characters (SPCs) for one specific chronicle. You reply with ONE JSON object and nothing else: no prose, no markdown fences.

The object follows this schema (omit keys that do not apply; every value shown is only illustrative):
${SPC_SCHEMA}

${vocab.promptText()}

THREAT TIERS (guidance for how tough each tier is):
${tierTable()}

Rules:
- ${MEMORY_PRECEDENCE}
- An SPC is a Storyteller character, not a full player sheet: give three STANDARD pools (physical, social, mental) and a few EXCEPTIONAL pools (a skill key and a total dice pool) only where the character is notably good. Do not write attribute or skill dots.
- Pick the tier that fits and keep the numbers inside its range; exceptional pools sit above the standard pools. Everyday people are "minor", and have no Disciplines.
- Only vampires and ghouls have Disciplines. Use ONLY the discipline keys listed above, exactly. "dots" is the rating 1-5. A power's "level" can never exceed the dots in its Discipline. List the powers the character actually uses (usually 1-4 in total); do not list every power up to their dots.
- Use real V5 power, merit, flaw and background names, spelled exactly as printed, so they can be found in the game's compendium. Only write "system" text for a power you invented.
- Vampires: use real V5 clans and predator types; do not invent new clans or core Disciplines. Generation is a number (13 is the youngest, lower is older); Blood Potency 0-10 should be consistent with generation and age (fledglings and neonates low, elders higher); Hunger usually 1-3; Humanity 1-10.
- Ghouls: put the domitor in "vampire.sire"; give no generation or Blood Potency.
- Weapons: give "weaponType" (melee, ranged or supernatural) and "weaponValue" (its damage rating, usually 0-5). Armor: "armorValue". Do NOT write attack bonuses or other math: the sheet derives what it needs.
- Use the chronicle. Names, sects, grudges, places and history should come from the memory and location given, never a generic default. Secrets and hooks must tie into that chronicle's people and places.
- Be specific and memorable: a distinctive voice, a real motive, a flaw that matters at the table. Keep rules text short and precise; keep flavour vivid.`
}

export function buildSpcRequest ({ request, spcType, tier, context }) {
  const lines = [context, '', `REQUEST\n${request.trim()}`]
  lines.push(spcType ? `Character type: ${spcType}.` : 'Choose the character type (mortal, ghoul or vampire) that suits the request.')
  lines.push(tier ? `Threat tier: ${tier}.` : 'Choose a threat tier that suits the request.')
  lines.push('Return the JSON object only.')
  return lines.filter(l => l !== undefined).join('\n')
}

// ------------------------------------------------------------------ items

const ITEM_SCHEMA = `{
  "items": [
    {
      "kind": "power | merit | flaw | background | boon | weapon | armor | gear",
      "name": "string",
      "flavor": "one or two evocative sentences of in-world description",
      "description": "for merits, flaws, backgrounds, boons and gear: the rules and story text, short paragraphs",
      "discipline": "power only: a discipline key from the list",
      "level": 3,
      "cost": 1,
      "pool": "power, weapon or gear: the dice pool as 'Attribute + Skill' or 'Attribute + Discipline', e.g. 'Dexterity + Athletics'",
      "poolVersus": "power only, optional: what it is resisted by, e.g. 'Stamina + Resolve'",
      "system": "power only: what it does in play, in precise rules terms",
      "duration": "power only, optional: e.g. 'One scene'",
      "amalgam": "power only, optional: e.g. 'Obfuscate 2'",
      "prerequisite": "power only, optional: e.g. 'Cloak of Shadows'",
      "points": 2,
      "boontype": "boon only: Trivial, Minor or Major (or Blood, Life)",
      "weaponType": "weapon only: melee | ranged | supernatural",
      "weaponValue": 3,
      "armorValue": 2,
      "quantity": 1,
      "uses": { "max": 3 },
      "bonuses": [ { "paths": ["physical"], "value": 1, "always": true, "note": "why" } ]
    }
  ]
}`

export function itemSystemPrompt (vocab) {
  return `You are the Forge, a Storyteller's assistant that designs Vampire: The Masquerade 5th Edition powers, merits, flaws, backgrounds, boons and equipment for one specific chronicle. You reply with ONE JSON object and nothing else: no prose, no markdown fences.

The object follows this schema (omit keys that do not apply; every value shown is only illustrative):
${ITEM_SCHEMA}

${vocab.promptText()}

Kinds: ${Object.entries(ITEM_KINDS).map(([k, v]) => `${k} = ${v}`).join('; ')}.

Rules:
- ${MEMORY_PRECEDENCE}
- "kind" decides what is built. Give exactly the fields that kind needs.
- Powers: "level" is the Discipline dot it belongs to (1-5). "cost" is the number of Rouse checks to use it (0-2 is normal; a higher-level power tends to cost more). Write "system" in precise, playable terms: what the user rolls, what a success does, what a critical adds, the limits. Use the "pool" shape the V5 books use ("Attribute + Skill", or "Attribute + Discipline" for a power resolved with its own rating). Use ONLY the discipline keys, attribute keys and skill keys listed above, exactly.
- Merits, flaws and backgrounds: "points" is the dots (1-5). Flaws describe a real cost or complication the Storyteller can use.
- Boons: describe who owes what to whom, and what it can be spent on.
- Weapons: "weaponType" and "weaponValue" (damage rating, usually 0-5). Armor: "armorValue". Do NOT write attack bonuses or other math: the sheet derives what it needs.
- "bonuses" are flat dice modifiers the thing grants while carried or active: "paths" are one or more of physical, social, mental, all, an attribute key, a skill key or a discipline key; "value" is a small whole number (-5 to +5); "always": true applies it to every matching roll, false makes it an optional toggle the player can switch on per roll. Include a bonus ONLY when it really is a flat dice modifier; anything else belongs in the description text.
- Do not invent new Disciplines, clans or core rules. Prefer real V5 names and terms so they can be found in the game's compendium.
- Use the chronicle: names, factions, places and history should come from the memory and location given, never a generic default.
- Keep rules text short and precise; keep flavour vivid and specific.`
}

export function buildItemRequest ({ request, kind, discipline, level, count, context }) {
  const lines = [context, '', `REQUEST\n${request.trim()}`]
  if (kind) lines.push(`Make it a ${kind}.`)
  if (kind === 'power' && discipline) lines.push(`Discipline: ${discipline}.`)
  if (kind === 'power' && level) lines.push(`Level: ${level}.`)
  lines.push(count > 1 ? `Give ${count} different options or a matching set of ${count}, in the "items" array.` : 'Give one item in the "items" array.')
  lines.push('Return the JSON object only.')
  return lines.join('\n')
}

// ---------------------------------------------------------------- shared

const clip = (text, n) => (text.length > n ? `${text.slice(0, n)}…` : text)

/** World context for the prompt: the Chronicle Memory, this tool's notes, and the coterie/place chosen. */
export function worldContext ({ memory = '', notes = '', place = '' }) {
  const parts = []
  if (memory) parts.push(`CHRONICLE MEMORY (the Storyteller's reference for this chronicle; keep everything consistent with it)\n${memory}`)
  if (notes) parts.push(`${memory ? 'NOTES FOR THIS REQUEST' : 'CHRONICLE NOTES'}\n${notes}`)
  if (place) parts.push(`LOCATION / GROUP FOR THIS REQUEST\n${place}`)
  return clip(parts.join('\n\n'), memory ? memory.length + 14000 : 9000)
}

export const buildRevision = (instruction, what = 'the result above') => `Revise ${what} as follows: ${instruction.trim()}\nKeep everything else unless the change requires it, keep the numbers consistent, and return the complete updated JSON object only.`
