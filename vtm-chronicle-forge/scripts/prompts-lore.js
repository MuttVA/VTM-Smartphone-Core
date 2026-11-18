/**
 * VtM Chronicle Suite — Forge: lore prompts
 *
 * Instructions for generating chronicle lore. Like the SPC and item prompts,
 * the AI writes a neutral JSON spec; the lore normalizer repairs it. The
 * chronicle's own memory is the context, so what is written fits the game.
 */

import { MEMORY_PRECEDENCE } from './prompts.js'
import { chronicleCity, possessive } from './chronicle.js'

const LOCATION_SCHEMA = `{
  "name": "string",
  "subtype": "haven | club | district | landmark | business | other",
  "summary": "one sentence pitch",
  "description": "what it looks like and how it is laid out",
  "atmosphere": "sights, sounds, smells, the mood at night",
  "history": "how it came to be and what has happened here",
  "holder": "who controls or owns it, and how firmly",
  "access": "who can enter, what it costs to be seen there, and what the place is by daylight (real building type, neighborhood, legal owner versus supernatural claim)",
  "feeding": "feeding access and restrictions, and the Masquerade pressures (cameras, staff, neighbors, police)",
  "security": ["entrances, service routes, defenses, and how each fails"],
  "features": [ { "name": "", "text": "a notable room, defense, resource or oddity" } ],
  "people": [ { "name": "", "role": "", "text": "who is found here and what they want" } ],
  "hooks": [ { "title": "", "text": "a situation the coterie can walk into", "ifIgnored": "what changes if they do nothing" } ],
  "canonConnections": ["established people, factions, places and events this is anchored to"],
  "newLore": ["every new person, business, place, event or secret this proposes"],
  "secrets": "GM-only truths the players do not know"
}`

const ORGANIZATION_SCHEMA = `{
  "name": "string",
  "subtype": "coterie | faction | cult | gang | agency | court | other",
  "summary": "one sentence pitch",
  "publicFace": "what outsiders and mortals believe it is",
  "purpose": "its goals and methods",
  "structure": "who leads it and how it is organised",
  "territory": "where it operates",
  "history": "where it came from",
  "members": [ { "name": "", "role": "", "text": "" } ],
  "allies": [ { "name": "", "text": "" } ],
  "rivals": [ { "name": "", "text": "" } ],
  "resources": [ { "name": "", "text": "" } ],
  "fractures": ["internal disagreements and loyalties that could split it"],
  "currentMoves": ["what it is doing this month, and what advances if no one interferes"],
  "hooks": [ { "title": "", "text": "a situation the coterie can walk into", "ifIgnored": "what changes if they do nothing" } ],
  "canonConnections": ["established people, factions, places and events this is anchored to"],
  "newLore": ["every new person, business, place, event or secret this proposes"],
  "secrets": "GM-only truths the players do not know",
  "domain": {
    "sect": "Camarilla, Anarch, Independent...",
    "territoryName": "short name of its turf",
    "territoryDescription": "",
    "rack": "its feeding grounds",
    "havenDescription": "",
    "havenTraits": [ { "name": "Panic Room", "type": "merit | flaw", "dots": 2, "description": "" } ],
    "threats": [ { "name": "", "status": "Monitoring | Active | Resolved", "description": "" } ],
    "resources": [ { "name": "", "description": "" } ],
    "knownRumors": "what outsiders have heard about this group, which may be incomplete or wrong"
  }
}`

const RELATIONSHIPS_SCHEMA = `{
  "name": "a title for this web, e.g. 'The Velvet Rope network'",
  "summary": "one sentence pitch",
  "ties": [ { "from": "name", "to": "name", "type": "ally | enemy | rival | sire | childe | lover | debtor | patron | blackmail | other", "text": "what binds them and how strongly", "secret": false } ],
  "tensions": ["conflicts likely to break into the open"],
  "hooks": [ { "title": "", "text": "a situation the coterie can walk into", "ifIgnored": "what changes if they do nothing" } ],
  "canonConnections": ["established people, factions, places and events this is anchored to"],
  "newLore": ["every new person, business, place, event or secret this proposes"],
  "secrets": "GM-only truths the players do not know"
}`

const SCHEMAS = { location: LOCATION_SCHEMA, organization: ORGANIZATION_SCHEMA, relationships: RELATIONSHIPS_SCHEMA }

const WHAT = {
  location: 'a location (a haven, club, district, landmark, business or other place)',
  organization: 'an organization, faction or coterie',
  relationships: 'a web of relationships among people and groups'
}

const KIND_RULES = {
  location: '- Make it a place the players can walk into: concrete details, who is there, what it costs to be seen there. Tie its holder and history to factions and people from the memory.',
  organization: '- Give it a purpose the players can run into and a structure with named members. For a coterie, fill in "domain" (sect, turf, rack, haven with merits/flaws, threats, resources, and the rumors outsiders have heard); "knownRumors" may be incomplete or wrong. For any other organization, omit "domain".',
  relationships: '- Use people and groups that already exist in the memory wherever they fit, and add only a few new names. Every tie names both ends. Mark a tie "secret": true when the players should not know it. Mix allies, rivalries, debts and grudges so there is real tension.'
}

export function loreSystemPrompt (kind) {
  const city = chronicleCity()
  return `You are the Forge, a Storyteller's assistant that writes chronicle lore for one specific Vampire: The Masquerade 5th Edition chronicle. Today you are writing ${WHAT[kind]}. You reply with ONE JSON object and nothing else: no prose, no markdown fences.

The object follows this schema (omit keys that do not apply; every value shown is only illustrative):
${SCHEMAS[kind]}

Rules:
- ${MEMORY_PRECEDENCE}
${KIND_RULES[kind]}
- Stay consistent with the chronicle memory below. Never contradict it, and never invent new clans, core Disciplines or rules. Use V5 terms (Kindred, the Masquerade, Camarilla, Anarchs, Blood Potency, Hunger, Rouse checks) correctly.
- Names, factions, grudges, places and history should come from the memory and the group or place given, never a generic default. Be specific and atmospheric: gothic-punk, not generic fantasy.
- Anything the players should not know belongs in "secrets" (or a "secret" tie). Everything else is written so it could be read aloud or shared.
- Give a few strong hooks that use the chronicle's people and places; every hook says what happens if the coterie ignores it. Hooks are moving situations, not quests.
- Anchor the piece to established canon in "canonConnections", and list everything you invent in "newLore" so the Storyteller can vet it as a proposal. Do not casually expose protected secrets from the memory. Use real places, plausible logistics and ${possessive(city)} actual geography and climate.
- Keep prose tight and vivid; avoid filler.`
}

export function buildLoreRequest ({ request, subtype, context }) {
  const lines = [context, '', `REQUEST\n${request.trim()}`]
  if (subtype) lines.push(`Kind of thing: ${subtype}.`)
  lines.push('Return the JSON object only.')
  return lines.join('\n')
}
