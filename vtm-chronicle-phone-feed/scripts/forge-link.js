/**
 * Nightfeed ↔ Forge: optional AI writing through the GM's Forge connection.
 *
 * Everything here is GM-only and runs in the GM's browser, which is the only
 * place the Forge API key lives. If Forge isn't installed, active or set up,
 * every function reports that and Nightfeed carries on with its built-in
 * lines.
 */

import { buildPrompt, systemPrompt, usesMemory, promptText } from './prompts.js'
import { setupLine } from './history.js'

const MODULE_ID = 'vtm-chronicle-phone-feed'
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

const SETTING = 'aiPrompts'

/** The GM's own prompt versions (Settings → AI prompts). */
export function promptOverrides () {
  try {
    return game.settings.get(MODULE_ID, SETTING) ?? {}
  } catch (err) {
    return {}
  }
}

/** The GM's per-job choice of sending the Chronicle Memory. */
export function memoryChoices () {
  try {
    return game.settings.get(MODULE_ID, 'aiMemory') ?? {}
  } catch (err) {
    return {}
  }
}

/** Where the chronicle is set: the Forge's City setting, else Las Vegas. Every prompt can use {city}. */
export function chronicleCity () {
  try {
    return String(game.settings.get(FORGE_ID, 'city') ?? '').trim() || 'Las Vegas'
  } catch (err) {
    return 'Las Vegas'
  }
}

const mem = id => usesMemory(id, memoryChoices())
const sys = () => systemPrompt(promptOverrides(), { city: chronicleCity() })
const build = (id, vars) => buildPrompt(id, { city: chronicleCity(), ...vars }, promptOverrides())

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
  const prompt = build('city', {
    event: String(event).trim(),
    count,
    accounts: accounts.length ? accounts.map(a => `- ${a.name} (@${a.handle})`).join('\n') : '(none yet; invent fitting ones)',
    heat: heat ? `How much the city is already talking about the supernatural (0 silent to 5 out of control): ${heat.level} (${heat.tier})${heat.note ? `, "${heat.note}"` : ''}. Match the tone to that.` : ''
  })
  const reply = await api.ask(prompt, { system: sys(), json: true, temperature: 1, withMemory: mem('city'), area: 'twitter.city' })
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
 * @param {object} post - { authorName, text, hasImage, isNews, followers, commenters: ['@handle (Name): who they are…'] }
 * @param {number} count
 * @returns {Promise<string[]>}
 */
export async function writeFanComments (post, count) {
  const api = forgeApi()
  if (!api || count < 1) return []
  const prompt = build('fans', {
    author: post.authorName,
    followers: post.followers,
    kind: post.isNews ? ', a news account' : '',
    text: String(post.text || '(no text)').slice(0, 500),
    photo: post.hasImage ? '(It includes a photo.)' : '',
    count,
    commenters: (post.commenters ?? []).length ? post.commenters.map((c, i) => `${i + 1}. ${c}`).join('\n') : '(strangers from around the city)'
  })
  // Fan chatter doesn't need the whole chronicle; it keeps these requests small and cheap.
  const reply = await api.ask(prompt, { system: sys(), json: true, temperature: 1, withMemory: mem('fans'), area: 'twitter.replies', timeout: 45000 })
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
    text = await api.ask(build('memory', { digest }), { json: false, temperature: 0.4, withMemory: mem('memory'), area: 'background.digest' })
    text = String(text ?? '').trim() || digest
  }
  await api.upsertSection(MEMORY_TITLE, text)
  return MEMORY_TITLE
}

/** The character's details as prompt lines ("key: value"). */
const characterLines = npc => Object.entries(npc)
  .filter(([, v]) => v && String(v).trim())
  .map(([k, v]) => `${k}: ${String(v).trim().slice(0, 400)}`)
  .join('\n')

/**
 * A job's prompt with the Storyteller's setup line in it: in {setup} when the
 * prompt has that placeholder, otherwise added at the end (an older custom
 * prompt still follows the setup).
 */
function withSetup (id, vars, setup, extra = '') {
  const line = setupLine(setup, extra)
  const hasSlot = promptText(id, promptOverrides()).includes('{setup}')
  const prompt = build(id, { ...vars, setup: hasSlot ? line : '' })
  return !hasSlot && line ? `${prompt}\n\n${line}` : prompt
}

/**
 * A Nightfeed account for an NPC: whether they'd have one at all, and if so
 * a handle, a public bio, a believable follower count and how they post.
 * @param {object} npc - name, title, summary, type, clan, concept, personality, appearance, ambition
 * @param {object} [setup] - the Storyteller's setup ({mode, notes, history}), see history.js
 * @returns {Promise<{hasAccount: boolean, handle: string, bio: string, followers: number, private: boolean, style: string}>}
 */
export async function writeNpcSocial (npc, setup = null) {
  const api = forgeApi()
  if (!api) throw new Error('Forge is not active.')
  const prompt = withSetup('npc', { character: characterLines(npc) }, setup)
  const reply = await api.ask(prompt, { system: sys(), json: true, temperature: 0.9, withMemory: mem('npc'), area: 'twitter.spc' })
  return {
    hasAccount: setup?.mode === 'yes' ? true : reply?.hasAccount !== false,
    handle: String(reply?.handle ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 20),
    bio: String(reply?.bio ?? '').trim().slice(0, 160),
    followers: Math.max(0, Math.min(5000000, Math.round(Number(reply?.followers) || 0))),
    private: reply?.private === true,
    style: String(reply?.style ?? '').trim().slice(0, 240)
  }
}

/**
 * Past posts for an account, so its profile has a history.
 * @param {object} account - name, handle, bio, followers (label), style, character (the npc details)
 * @param {number} count
 * @param {object} [setup]
 * @returns {Promise<{text: string, photo: string, location: string, daysAgo: number, comments: string[]}[]>}
 */
export async function writeHistory (account, count, setup = null, extra = '') {
  const api = forgeApi()
  if (!api || count < 1) return []
  const prompt = withSetup('history', {
    name: account.name,
    handle: account.handle,
    bio: account.bio || '(none)',
    followers: account.followers,
    style: account.style || '(decide from who they are)',
    character: characterLines(account.character ?? {}),
    count
  }, setup, extra)
  // 0.18: a longer wait, for long lists with replies (feed.js asks for 20 at a time)
  const reply = await api.ask(prompt, { system: sys(), json: true, temperature: 1, withMemory: mem('history'), area: 'twitter.spc', timeout: 180000 })
  return Array.isArray(reply?.posts) ? reply.posts.slice(0, count) : []
}

/**
 * 0.18: the Storyteller's setup note as exact settings (numbers, people, tweets), see setup-plan.js.
 * @returns {Promise<object|null>} the AI's plan, not yet normalized
 */
export async function writeSetupPlan (name, notes) {
  const api = forgeApi()
  if (!api || !String(notes ?? '').trim()) return null
  const reply = await api.ask(build('setupplan', { name, notes }), { system: sys(), json: true, temperature: 0.2, withMemory: mem('setupplan'), area: 'background.brief', timeout: 90000 })
  return reply && typeof reply === 'object' ? reply : null
}

/**
 * Live chat lines for a stream that just started.
 * @param {{author: string, followers: string, title: string}} live
 * @returns {Promise<string[]>}
 */
export async function writeLiveChat (live, count = 8) {
  const api = forgeApi()
  if (!api || count < 1) return []
  const reply = await api.ask(build('live', { ...live, count }), { system: sys(), json: true, temperature: 1, withMemory: mem('live'), area: 'twitter.live', timeout: 45000 })
  return (Array.isArray(reply?.comments) ? reply.comments : [])
    .map(c => String(c ?? '').trim().slice(0, 140))
    .filter(Boolean)
    .slice(0, count)
}

/**
 * Three replies the GM could send as a persona or NPC in a DM.
 * @param {object} chat - persona, personaBio, other, otherBio, history, heat
 * @returns {Promise<string[]>}
 */
export async function writeDmReplies (chat) {
  const api = forgeApi()
  if (!api) throw new Error('Forge is not active.')
  const reply = await api.ask(build('dm', chat), { system: sys(), json: true, temperature: 0.95, withMemory: mem('dm'), area: 'twitter.dm', timeout: 60000 })
  return (Array.isArray(reply?.replies) ? reply.replies : [])
    .map(r => String(r ?? '').trim().slice(0, 1000))
    .filter(Boolean)
    .slice(0, 3)
}

/**
 * A brand offer written for this account.
 * @returns {Promise<{brand: string, product: string, pitch: string, catch: string} | null>}
 */
export async function writeDeal (account) {
  const api = forgeApi()
  if (!api) return null
  const reply = await api.ask(build('deal', account), { system: sys(), json: true, temperature: 1, withMemory: mem('deal'), area: 'twitter.deal', timeout: 60000 })
  const brand = String(reply?.brand ?? '').trim().slice(0, 40)
  const pitch = String(reply?.pitch ?? '').trim().slice(0, 500)
  if (!brand || !pitch) return null
  return {
    brand,
    product: String(reply?.product ?? '').trim().slice(0, 80) || 'a new launch',
    pitch,
    catch: String(reply?.catch ?? '').trim().slice(0, 300)
  }
}

/**
 * A stranger's post about something odd they noticed.
 * @returns {Promise<{name: string, handle: string, text: string} | null>}
 */
export async function writeExposure (details) {
  const api = forgeApi()
  if (!api) return null
  const reply = await api.ask(build('exposure', details), { system: sys(), json: true, temperature: 1, withMemory: mem('exposure'), area: 'twitter.exposure', timeout: 60000 })
  const text = String(reply?.text ?? '').trim().slice(0, 500)
  if (!text) return null
  const name = String(reply?.name ?? '').trim().slice(0, 40) || 'someone'
  return {
    name,
    handle: String(reply?.handle ?? name).toLowerCase().replace(/[^a-z0-9_]+/g, '').slice(0, 20) || 'someone',
    text
  }
}

/**
 * An SPC's comment on a post, or their answer to a reply.
 * @param {object} details - name, handle, bio, style, character (npc details), author, post, thread, task
 * @returns {Promise<string>}
 */
export async function writeReaction (details) {
  const api = forgeApi()
  if (!api) return ''
  const reply = await api.ask(build('react', { ...details, character: characterLines(details.character ?? {}), thread: details.thread || '(none yet)' }), { system: sys(), json: true, temperature: 0.95, withMemory: mem('react'), area: 'twitter.react', timeout: 45000 })
  return String(reply?.text ?? '').trim().slice(0, 300)
}

/**
 * A hunter's next post or reply.
 * @param {object} details - persona, bio, target, place, recent, stage
 * @returns {Promise<string>}
 */
export async function writeHunterPost (details) {
  const api = forgeApi()
  if (!api) return ''
  const reply = await api.ask(build('hunter', details), { system: sys(), json: true, temperature: 1, withMemory: mem('hunter'), area: 'twitter.exposure', timeout: 60000 })
  return String(reply?.text ?? '').trim().slice(0, 400)
}

/** 0.17.0: which instruction-preset area each prompt writes for (Forge 0.50.0, preset-areas.js). */
export const FEED_AREAS = { city: 'twitter.city', fans: 'twitter.replies', memory: 'background.digest', npc: 'twitter.spc', history: 'twitter.spc', live: 'twitter.live', dm: 'twitter.dm', deal: 'twitter.deal', exposure: 'twitter.exposure', react: 'twitter.react', hunter: 'twitter.exposure', cityfeed: 'twitter.city', castimage: 'twitter.accounts', xrewrite: 'twitter.rewrite', xshot: 'background.screenshot', setupplan: 'background.brief', voice: 'twitter' }

/** For the prompt editor's "Try it": sends one job's prompt as written right now. */
export async function tryPrompt (id, text, vars, voiceText, withMemory = false) {
  const api = forgeApi()
  if (!api) throw new Error('Forge is not active.')
  const overrides = { ...promptOverrides(), [id]: text, ...(voiceText != null ? { voice: voiceText } : {}) }
  const json = !['memory', 'voice'].includes(id)
  const prompt = id === 'voice'
    ? 'Write one short post a local nightlife account might make tonight.'
    : buildPrompt(id, { city: chronicleCity(), ...vars }, overrides)
  const reply = await api.ask(prompt, { ...(id === 'memory' ? {} : { system: systemPrompt(overrides, { city: chronicleCity() }) }), json, temperature: 1, withMemory, timeout: 60000, area: FEED_AREAS[id] ?? 'twitter' })
  return typeof reply === 'string' ? reply : JSON.stringify(reply, null, 2)
}

// ------------------------------------------------------------------ 0.13: the city feed

const heatLine = heat => heat ? `How much the city is talking about the supernatural (0 silent to 5 out of control): ${heat.level} (${heat.tier})${heat.note ? `, "${heat.note}"` : ''}.` : ''

/**
 * A batch of everyday posts from the GM's city accounts.
 * @param {object[]} accounts - roster entries {name, handle, voice, bio, personality, voiceLabel}
 * @returns {Promise<{handle: string, text: string, photo: string, location: string}[]>}
 */
export async function writeCityFeed ({ count = 10, accounts = [], heat = null, theme = '', when = 'over the next few hours' } = {}) {
  const api = forgeApi()
  if (!api) throw new Error('Forge is not active.')
  const n = Math.max(1, Math.min(20, Math.round(count)))
  const lines = accounts.map(a => `- ${a.name} @${a.handle} (${a.voiceLabel || a.voice})${a.bio ? ` — ${a.bio}` : ''}${a.personality ? ` — How they post: ${a.personality}` : ''}`)
  const prompt = build('cityfeed', {
    count: n,
    accounts: lines.join('\n'),
    heat: heatLine(heat),
    theme: String(theme ?? '').trim() ? `Note from the Storyteller for this batch: ${String(theme).trim()}` : '',
    when
  })
  const reply = await api.ask(prompt, { system: sys(), json: true, temperature: 1, withMemory: mem('cityfeed'), area: 'twitter.city', timeout: 150000 })
  const known = new Set(accounts.map(a => a.handle))
  return (Array.isArray(reply?.posts) ? reply.posts : [])
    .map(p => ({
      handle: String(p?.handle ?? '').replace(/^@/, '').trim().toLowerCase(),
      text: String(p?.text ?? '').trim().slice(0, 500),
      photo: String(p?.photo ?? '').trim().slice(0, 200),
      location: String(p?.location ?? '').trim().slice(0, 60)
    }))
    .filter(p => p.text && known.has(p.handle))
    .slice(0, n)
}

/**
 * Who the person in a picture is on Nightfeed: an account and their first posts.
 * @param {string} imageUrl - a data: URL the model can see
 * @param {object} opts - notes (free text), voices [{id, label}], count
 */
export async function writeAccountFromImage (imageUrl, { notes = '', voices = [], count = 3 } = {}) {
  const api = forgeApi()
  if (!api) throw new Error('Forge is not active.')
  const prompt = build('castimage', {
    notes: String(notes ?? '').trim() ? `Notes from the Storyteller: ${String(notes).trim()}` : '',
    voices: voices.map(v => `- ${v.id}: ${v.label}`).join('\n'),
    count: Math.max(0, Math.min(6, Math.round(count)))
  })
  const reply = await api.ask(prompt, { system: sys(), json: true, temperature: 0.95, withMemory: mem('castimage'), area: 'twitter.accounts', timeout: 150000, images: [imageUrl] })
  if (!reply || typeof reply !== 'object') throw new Error('The AI sent back nothing usable.')
  return {
    name: String(reply.name ?? '').trim(),
    handle: String(reply.handle ?? '').replace(/^@/, '').trim(),
    voice: String(reply.voice ?? '').trim(),
    bio: String(reply.bio ?? '').trim(),
    personality: [String(reply.personality ?? '').trim(), reply.looks ? `Looks: ${String(reply.looks).trim()}` : ''].filter(Boolean).join(' '),
    followers: Number(reply.followers) || 0,
    posts: (Array.isArray(reply.posts) ? reply.posts : []).map(p => ({
      text: String(p?.text ?? '').trim().slice(0, 500),
      photo: String(p?.photo ?? '').trim().slice(0, 200),
      location: String(p?.location ?? '').trim().slice(0, 60)
    })).filter(p => p.text)
  }
}

/**
 * 0.14: a real post from X rewritten as a post by one of the city's accounts.
 * @returns {Promise<{handle: string, text: string, location: string}>}
 */
export async function writeXRewrite ({ original = '', accounts = [], note = '' } = {}) {
  const api = forgeApi()
  if (!api) throw new Error('Forge is not active.')
  const prompt = build('xrewrite', {
    original,
    accounts: accounts.map(a => `- ${a.name} @${a.handle} (${a.voiceLabel || a.voice})${a.bio ? ` — ${a.bio}` : ''}${a.personality ? ` — How they post: ${a.personality}` : ''}`).join('\n'),
    note: String(note ?? '').trim() ? `Note from the Storyteller: ${String(note).trim()}` : ''
  })
  const reply = await api.ask(prompt, { system: sys(), json: true, temperature: 0.9, withMemory: mem('xrewrite'), area: 'twitter.rewrite', timeout: 120000 })
  const text = String(reply?.text ?? '').trim().slice(0, 500)
  if (!text) throw new Error('The AI sent back nothing usable.')
  return {
    handle: String(reply?.handle ?? '').replace(/^@/, '').trim().toLowerCase(),
    text,
    location: String(reply?.location ?? '').trim().slice(0, 60)
  }
}

/**
 * 0.14: reads a screenshot of a social media post (needs a model that can see pictures).
 * Boxes come back as fractions of the picture; x-queue.js cleans them.
 */
export async function readPostScreenshot (imageUrl) {
  const api = forgeApi()
  if (!api) throw new Error('Forge is not active.')
  const reply = await api.ask(build('xshot', {}), { system: 'You read screenshots exactly and reply with JSON only.', json: true, temperature: 0.1, withMemory: false, timeout: 120000, images: [imageUrl], area: 'background.screenshot' })
  if (!reply || typeof reply !== 'object') throw new Error('The AI sent back nothing usable.')
  const likes = Number(reply.likes)
  return {
    name: String(reply.name ?? '').trim().slice(0, 50),
    handle: String(reply.handle ?? '').replace(/^@/, '').trim().slice(0, 30),
    verified: !!reply.verified,
    text: String(reply.text ?? '').trim().slice(0, 1000),
    likes: Number.isFinite(likes) && reply.likes !== null ? Math.round(likes) : null,
    when: '',
    photo: reply.photo ?? null,
    avatar: reply.avatar ?? null
  }
}
