/**
 * Bleedr ↔ Forge: optional AI writing through the GM's Forge connection (GM's browser only).
 * Without Forge, the built-in generator and the GM's own words do the job.
 */

import { MODULE_ID, profileById, secretOf, matchOf, myProfile, appName, spice } from './store.js'
import { normalizeProfile, RESONANCE_INFO, RESONANCES } from './data.js'

const FORGE_ID = 'vtm-chronicle-forge'

export function forgeApi () {
  const mod = game.modules.get(FORGE_ID)
  return mod?.active && typeof mod.api?.ask === 'function' ? mod.api : null
}

export function forgeReady () {
  if (!game.user.isGM) return false
  const api = forgeApi()
  try { return !!api && api.isConfigured?.() !== false } catch { return false }
}

export function chronicleCity () {
  try { return String(game.settings.get(FORGE_ID, 'city') ?? '').trim() || 'Las Vegas' } catch { return 'Las Vegas' }
}

const system = () => `You write for a Vampire: The Masquerade 5th edition chronicle set in ${chronicleCity()} in 2024. ` +
  `You play ordinary mortals on a dating app called ${appName()}. They have no idea vampires exist. ` +
  'Write like real people on a dating app: casual, specific to the city, a little messy, no purple prose, no mention of vampires or blood. ' +
  TONE[spice()] + ' Answer in JSON only.'

/** Bleedr 0.2: how much heat the writing carries. Never explicit at any setting. */
const TONE = {
  sweet: 'Keep it warm and sweet.',
  flirty: 'Keep it flirty: teasing, playful, a little suggestive.',
  steamy: 'Make it steamy: confident, seductive, full of innuendo and late-night tension, Vegas after midnight. Suggestive only: nothing sexually explicit, no graphic descriptions.'
}

/**
 * A batch of new profiles. `brief` is the GM's own steer ("nurses off night shift", "lonely tourists").
 * Resolves to profiles with a `secret` half split off: { profile, secret }.
 */
export async function generateProfiles ({ count = 3, brief = '', resonance = '' } = {}) {
  const api = forgeApi()
  if (!api) throw new Error('Forge is not active.')
  const res = RESONANCES.includes(resonance) ? resonance : ''
  const prompt = `Write ${count} dating-app profiles of mortals in ${chronicleCity()} who could become a vampire's vessel.
${brief ? `The Storyteller wants: ${brief}\n` : ''}${res ? `Every one should carry ${RESONANCE_INFO[res].label} Resonance (${RESONANCE_INFO[res].emotion}) in how they write and what they are going through.\n` : 'Mix their emotional states; each one\'s mood should come through in the bio.\n'}
Return {"profiles":[{
 "name": first name only,
 "age": 21-55,
 "job": short job,
 "area": a real ${chronicleCity()} neighborhood,
 "bio": 1-2 sentences in their own voice,
 "prompts": [{"q": a dating-app prompt, "a": their answer}, {"q":..., "a":...}],
 "opener": their first message after a match, lower case and casual,
 "intent": what they are here for in a few words (e.g. Just tonight, Something real),
 "resonance": one of sanguine|choleric|melancholic|phlegmatic|animal|none (the emotion behind them),
 "intensity": fleeting|intense|acute (most fleeting, acute is rare),
 "interest": 0-100 how keen they are to meet a stranger tonight,
 "difficulty": 2-5 how hard they are to get alone,
 "secret": one sentence only the Storyteller sees: a complication (a jealous ex, a hunter's cousin, on parole, already being fed on, a cop, nothing at all)
}]}`
  const reply = await api.ask(prompt, { system: system(), json: true, temperature: 1, withMemory: false, timeout: 90000, area: 'bleedr.profiles' })
  const list = Array.isArray(reply?.profiles) ? reply.profiles : []
  return list.slice(0, 8).map(p => ({
    profile: normalizeProfile({ ...p, id: '' }),
    secret: { interest: p?.interest, difficulty: p?.difficulty, secret: p?.secret, replyMode: 'auto' }
  }))
}

/** The profile's next message in this chat, in their voice. */
export async function draftReply (actor, candId) {
  const api = forgeApi()
  const prof = profileById(candId)
  const m = matchOf(actor, candId)
  if (!api || !prof || !m) return ''
  const sec = secretOf(candId)
  const me = myProfile(actor)
  const R = RESONANCE_INFO[prof.resonance] ?? RESONANCE_INFO.none
  const chat = m.msgs.slice(-14).map(x => `${x.from === 'me' ? me.name || 'Them' : prof.name}: ${x.text}`).join('\n') || '(nothing yet)'
  // 0.6.3: a profile a Forge character plays: the chat stays in their voice, without giving them away
  const who = prof.actorId ? game.actors.get(prof.actorId) : null
  const behind = who ? `\nWho is really behind this profile (never say it, never hint at anything supernatural): ${who.name}. ${characterSketch(who)}` : ''
  const date = m.date ? `\nThey have ${m.status === 'dateSet' ? 'agreed to meet' : 'been asked to meet'} at ${m.date.place}${m.date.when ? `, ${m.date.when}` : ''}.` : ''
  const prompt = `You are ${prof.name}, ${prof.age}, ${prof.job} in ${prof.area || chronicleCity()}. Bio: "${prof.bio}".
Your mood right now: ${R.emotion}. How keen you are on this person (0-100): ${sec.interest}.${sec.secret ? `\nSomething true about you that you would not say outright: ${sec.secret}` : ''}${behind}${date}
You matched with ${me.name || 'someone'}${me.bio ? ` (their bio: "${me.bio}")` : ''}.
The chat so far:
${chat}

Write ${prof.name}'s next message: one or two short texts' worth, casual, lower case is fine, emoji sparingly.
Return {"text": "..."}`
  const reply = await api.ask(prompt, { system: system(), json: true, temperature: 0.95, withMemory: false, timeout: 45000, area: 'bleedr.chat' })
  return String(reply?.text ?? '').trim().slice(0, 600)
}

/** A few plain lines about a character from their sheet (the Forge's concept and description), for the voice. */
function characterSketch (actor) {
  const sys = actor?.system ?? {}
  const strip = v => String(v ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const bits = [sys.concept, sys.headers?.concept, sys.biography, sys.description, sys.bio].map(strip).filter(Boolean)
  return bits.join(' ').slice(0, 500)
}

export const FORGE_MODULE = FORGE_ID
export { MODULE_ID }
