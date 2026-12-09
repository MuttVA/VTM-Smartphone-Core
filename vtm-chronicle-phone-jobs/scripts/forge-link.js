/**
 * Hustle ↔ Forge: optional AI writing of a job through the GM's Forge connection. Without the Forge,
 * the job types' own text and the Storyteller's words do the job.
 */

import { JOB_TYPES, typeOf, normalizeSteps } from './rules.js'

const FORGE_ID = 'vtm-chronicle-forge'

function forgeApi () {
  const mod = game.modules.get(FORGE_ID)
  return mod?.active && typeof mod.api?.ask === 'function' ? mod.api : null
}

export function forgeReady () {
  if (!game.user.isGM) return false
  const api = forgeApi()
  try { return !!api && api.isConfigured?.() !== false } catch { return false }
}

function city () {
  try { return String(game.settings.get(FORGE_ID, 'city') ?? '').trim() || 'Las Vegas' } catch { return 'Las Vegas' }
}

/** A short sketch of the giver, from their sheet, so the voice fits. */
function giverSketch (actorId) {
  const a = game.actors.get(actorId)
  if (!a) return ''
  const sys = a.system ?? {}
  const clan = a.items?.find?.(i => i.type === 'clan')?.name ?? ''
  const kind = a.type === 'spc' ? (sys.spcType || 'mortal') : a.type
  const plain = (html) => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  const bio = plain(sys.biography || sys.description).slice(0, 500)
  return [
    `A ${clan ? `${clan} ` : ''}${kind}.`,
    sys.headers?.concept && `Concept: ${plain(sys.headers.concept).slice(0, 200)}.`,
    sys.headers?.ambition && `Ambition: ${plain(sys.headers.ambition).slice(0, 160)}.`,
    bio
  ].filter(Boolean).join(' ')
}

/** Writes title, pitch, brief, steps and secret for a draft. */
export async function draftJob (draft, note = '', { trust = '' } = {}) {
  const api = forgeApi()
  if (!api) throw new Error('the Forge is not active')
  const t = JOB_TYPES[typeOf(draft)]
  const sketch = giverSketch(draft.giverActorId)
  const system = `You write job offers for a Vampire: The Masquerade 5th edition chronicle set in ${city()} in 2024, played like a vampire crime story: blood, money, sex appeal and danger, never cartoonish. ` +
    'The offer is a text message from a Storyteller character to a player character. Texts are short, in the sender\'s own voice, careful about what they say on a phone (no "vampire", "blood" or "Masquerade" in the text itself). Answer in JSON only.'
  const prompt = `Write a ${t.label.toLowerCase()} job.
From: ${draft.giverName}${sketch ? ` (${sketch})` : ''}.
Where: ${draft.place ? `${draft.place.label}${draft.place.area ? `, ${draft.place.area}` : ''}` : 'somewhere in the city, your choice'}.
Risk: ${draft.risk} of 5. Pay: ${draft.pay.cash ? `$${draft.pay.cash}` : 'no cash'}${draft.pay.boon ? ` and a ${draft.pay.boon} boon` : ''}.
${trust ? `How far the giver trusts the crew: ${trust}. Trusted and inner-circle crews get bigger, more delicate jobs; strangers get small tests.\n` : ''}${note ? `The Storyteller wants: ${note}\n` : ''}${draft.pitch ? `Their draft of the text, to improve or replace: ${draft.pitch}\n` : ''}
Return {
 "title": 2-5 word job name, punchy,
 "pitch": the text message, 1-3 sentences,
 "brief": what the crew learns once they accept: names, the target, a complication they know about (2-4 sentences),
 "steps": 2-5 short objectives,
 "secret": one or two sentences only the Storyteller sees: what is really going on or what will go wrong
}`
  const reply = await api.ask(prompt, { system, json: true, temperature: 0.95, withMemory: true, timeout: 90000, area: 'deaddrop.jobs' })
  const out = {}
  if (reply?.title) out.title = String(reply.title).slice(0, 80)
  if (reply?.pitch) out.pitch = String(reply.pitch).slice(0, 600)
  if (reply?.brief) out.brief = String(reply.brief).slice(0, 1200)
  if (reply?.secret) out.secret = String(reply.secret).slice(0, 1200)
  const steps = normalizeSteps(Array.isArray(reply?.steps) ? reply.steps.map(String) : [])
  if (steps.length) out.steps = steps
  return out
}

/**
 * With no Co-Storyteller: the Forge suggests a few jobs from tonight's events on the Chronicle Wire.
 * Returns [{ giver, type, title, pitch, place, cash, boon, brief, secret, why }].
 */
export async function suggestJobs ({ givers = [], players = [], count = 3 } = {}) {
  const api = forgeApi()
  if (!api) throw new Error('the Forge is not active')
  const events = (game.modules.get('vtm-chronicle-core')?.api?.wire?.recent?.({ limit: 30 }) ?? [])
    .filter(e => !String(e.type).startsWith('job.'))
    .map(e => `- ${e.title}${e.detail ? `: ${String(e.detail).slice(0, 140)}` : ''}`).join('\n')
  const kinds = Object.keys(JOB_TYPES).filter(k => k !== 'custom').join(', ')
  const system = `You are the Storyteller's assistant for a Vampire: The Masquerade 5th edition chronicle set in ${city()} in 2024, played like a vampire crime story. Answer in JSON only.`
  const prompt = `Suggest ${count} jobs that Storyteller characters could text the players tonight, grown from what happened.
What happened lately:
${events || '- Nothing on the wire yet. Use the chronicle memory.'}
Storyteller characters who could give work (use these names exactly when they fit): ${givers.slice(0, 40).join(', ') || 'anyone fitting'}.
Player characters: ${players.join(', ') || 'unknown'}.
Kinds: ${kinds}.
Return { "jobs": [ { "giver": name, "type": kind, "title": 2-5 words, "pitch": the text, 1-3 sentences, careful on a phone, "place": a real ${city()} spot, "cash": dollars, "boon": "" | "Trivial" | "Minor", "brief": what the crew learns once in, "secret": what is really going on, "why": one line on which event it grows from } ] }`
  const reply = await api.ask(prompt, { system, json: true, temperature: 0.9, withMemory: true, timeout: 90000, area: 'deaddrop.suggest' })
  const list = Array.isArray(reply?.jobs) ? reply.jobs : Array.isArray(reply) ? reply : []
  return list.slice(0, count)
}
