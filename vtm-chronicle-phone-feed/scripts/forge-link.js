/**
 * Nightfeed ↔ Forge: optional AI writing through the GM's Forge connection.
 *
 * Everything here is GM-only and runs in the GM's browser, which is the only
 * place the Forge API key lives. If Forge isn't installed, active or set up,
 * every function reports that and Nightfeed carries on with its built-in
 * lines.
 */

const FORGE_ID = 'vtm-chronicle-forge'
const MEMORY_TITLE = 'Nightfeed: what the city is saying'

export function forgeApi () {
  const mod = game.modules.get(FORGE_ID)
  return mod?.active && typeof mod.api?.ask === 'function' ? mod.api : null
}

/** True when the GM can use AI writing right now. */
export function forgeReady () {
  if (!game.user.isGM) return false
  const api = forgeApi()
  try {
    return !!api && api.isConfigured?.() !== false
  } catch (err) {
    return false
  }
}

const VOICE = `You write in-world social media for a Vampire: The Masquerade chronicle, as the city's ordinary mortal residents, outlets and accounts would post it.
Rules:
- Mortals don't know vampires exist. Strange events can be rumors, jokes, conspiracy theories or eyewitness weirdness, never confirmed fact.
- Keep every detail consistent with the chronicle memory when it's given. Don't invent major plot facts; react to what you're told.
- Sound like real people on a phone: short, varied, lowercase is fine, a hashtag now and then, an emoji sometimes. No more than 260 characters per post.
- Invent original outlet and account names. Never use real-world brands, real news organizations or real people.`

/**
 * Turns a plain-words event into a batch of posts from different voices.
 * @param {string} event - what happened, in the GM's words
 * @param {object} opts
 * @param {number} opts.count - how many posts (2–8)
 * @param {{name: string, handle: string}[]} opts.accounts - existing GM personas to reuse where they fit
 * @param {{level: number, tier: string, note: string}} opts.heat - the current Masquerade heat
 * @returns {Promise<{name: string, handle: string, text: string, breaking: boolean}[]>}
 */
export async function writeCityReaction (event, { count = 4, accounts = [], heat = null } = {}) {
  const api = forgeApi()
  if (!api) throw new Error('Forge is not active.')
  const known = accounts.length
    ? `Existing accounts you may reuse when they fit (keep their names and handles exactly):\n${accounts.map(a => `- ${a.name} (@${a.handle})`).join('\n')}`
    : 'There are no existing accounts yet; invent fitting ones.'
  const heatLine = heat
    ? `How much the city is already talking about the supernatural (0 silent to 5 out of control): ${heat.level} (${heat.tier})${heat.note ? `, "${heat.note}"` : ''}. Match the tone to that.`
    : ''
  const prompt = `Something just happened in the city:
"""${String(event).trim()}"""

Write ${count} posts reacting to it, each from a different voice: for example a local news outlet, a gossip or nightlife account, a conspiracy theorist, an eyewitness, a jokester, a worried neighbor. Mix them; don't use all of those every time.
${known}
${heatLine}
At most one post should be "breaking" news, and only from a news-style outlet, and only if it suits the event.

Reply with JSON only, in this shape:
{"posts":[{"name":"Display Name","handle":"handlewithoutat","text":"the post","breaking":false}]}`
  const reply = await api.ask(prompt, { system: VOICE, json: true, temperature: 1 })
  const posts = Array.isArray(reply?.posts) ? reply.posts : []
  return posts
    .map(p => ({
      name: String(p?.name ?? '').trim().slice(0, 40) || 'Anonymous',
      handle: String(p?.handle ?? p?.name ?? '').replace(/^@/, '').trim().slice(0, 20),
      text: String(p?.text ?? '').trim().slice(0, 500),
      breaking: !!p?.breaking
    }))
    .filter(p => p.text)
    .slice(0, 8)
}

/**
 * Fan comments written for one specific post.
 * @param {object} post - { authorName, text, hasImage, isNews, followers }
 * @param {number} count
 * @returns {Promise<string[]>}
 */
export async function writeFanComments (post, count) {
  const api = forgeApi()
  if (!api || count < 1) return []
  const prompt = `A post on the city's social network:
Author: ${post.authorName} (${post.followers} followers)${post.isNews ? ', a news account' : ''}
Text: """${String(post.text || '(no text)').slice(0, 500)}"""${post.hasImage ? '\n(It includes a photo.)' : ''}

Write ${count} short comments strangers leave on it. Each is 2 to 15 words, a different kind of person, reacting to this post specifically. No hashtags. At most one emoji each.
Reply with JSON only: {"comments":["...","..."]}`
  // Fan chatter doesn't need the whole chronicle; it keeps these requests small and cheap.
  const reply = await api.ask(prompt, { system: VOICE, json: true, temperature: 1, withMemory: false, timeout: 45000 })
  return (Array.isArray(reply?.comments) ? reply.comments : [])
    .map(c => String(c ?? '').trim().slice(0, 140))
    .filter(Boolean)
    .slice(0, count)
}

/**
 * Writes (or rewrites) the "what the city is saying" section of the Chronicle Memory.
 * @param {string} digest - a plain-text dump of notable posts and accounts
 * @param {{useAi: boolean}} opts - false stores the digest as-is
 */
export async function syncMemory (digest, { useAi = true } = {}) {
  const api = forgeApi()
  if (!api?.upsertSection) throw new Error('This needs a newer Forge (with the upsertSection API).')
  let text = digest
  if (useAi && forgeReady()) {
    text = await api.ask(`Below is what has been happening on the city's social network ("Nightfeed") in this chronicle.

${digest}

Summarize it for the Storyteller's reference in at most 220 words: the stories the city is talking about, which characters and accounts are famous or rising, and anything that brushes against the Masquerade. Plain prose and short bullet points, no preamble.`, { json: false, temperature: 0.4, withMemory: false })
    text = String(text ?? '').trim() || digest
  }
  await api.upsertSection(MEMORY_TITLE, text)
  return MEMORY_TITLE
}

/**
 * A Nightfeed account for an NPC: whether they'd have one at all, and if so
 * a handle, a public bio and a believable follower count.
 * @param {object} npc - name, title, summary, type, clan, concept, personality, appearance, ambition
 * @returns {Promise<{hasAccount: boolean, handle: string, bio: string, followers: number}>}
 */
export async function writeNpcSocial (npc) {
  const api = forgeApi()
  if (!api) throw new Error('Forge is not active.')
  const lines = Object.entries(npc)
    .filter(([, v]) => v && String(v).trim())
    .map(([k, v]) => `${k}: ${String(v).trim().slice(0, 400)}`)
    .join('\n')
  const prompt = `A character in the chronicle:
${lines}

Decide how this character presents on the city's social network, "Nightfeed".
- Many Kindred avoid social media entirely (old, paranoid, or careful about the Masquerade); others use a mortal-facing persona. Mortals usually have an account. Decide what fits this character.
- The bio is what strangers see: public-facing, in the character's own voice or their persona's, at most 150 characters. Never reveal supernatural secrets in it.
- The handle is lowercase letters and digits only, at most 20 characters.
- Followers should fit who they are in the city: a nobody has tens or hundreds; a local name has thousands; a club owner, artist or public figure has tens of thousands; only real celebrities have hundreds of thousands.
Reply with JSON only: {"hasAccount":true,"handle":"...","bio":"...","followers":1234}`
  const reply = await api.ask(prompt, { system: VOICE, json: true, temperature: 0.9 })
  return {
    hasAccount: reply?.hasAccount !== false,
    handle: String(reply?.handle ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20),
    bio: String(reply?.bio ?? '').trim().slice(0, 160),
    followers: Math.max(0, Math.min(5000000, Math.round(Number(reply?.followers) || 0)))
  }
}
