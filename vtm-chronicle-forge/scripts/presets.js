/**
 * VtM Chronicle Suite — Forge: instruction presets (0.46.0, stronger in 0.49.0)
 *
 * Pure logic, no Foundry calls, so it is checked in Node.
 *
 * A preset is the Storyteller's own standing instructions for the model,
 * the way a SillyTavern chat-completion preset works: a main prompt placed
 * before the Forge's own system prompt, "how to think" rules, extra
 * instructions placed after the Forge's, post-history instructions added to
 * the end of the newest message (where a model weighs them most), and
 * sampling settings. The active preset wraps EVERY request the Forge sends
 * (ai.js chat()), so it applies to SPCs, profiles, lore, sessions and the
 * Co-GM alike. The Forge's own instructions (the JSON shape it needs back)
 * always stay in place between the preset's parts.
 *
 * A SillyTavern chat-completion preset (.json) can be imported: its Main
 * Prompt, its other enabled system prompts, its Post-History Instructions
 * and its sampling numbers are taken; markers (character card, chat history,
 * world info...) have no meaning here and are skipped.
 */

export const PRESET_FORMAT = 'vtm-forge-preset'
export const PRESET_VERSION = 1

const str = (v, max = 20000) => (v == null ? '' : String(v)).replace(/\r\n?/g, '\n').slice(0, max)
const num = (v, min, max) => {
  if (v === '' || v == null) return null
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null
}

/** The sampling settings a preset may set, with their ranges and the request key each becomes. */
export const SAMPLING = {
  temperature: { min: 0, max: 2, key: 'temperature', label: 'Temperature' },
  topP: { min: 0, max: 1, key: 'top_p', label: 'Top P' },
  topK: { min: 0, max: 500, key: 'top_k', label: 'Top K' },
  frequencyPenalty: { min: -2, max: 2, key: 'frequency_penalty', label: 'Frequency penalty' },
  presencePenalty: { min: -2, max: 2, key: 'presence_penalty', label: 'Presence penalty' }
}

/** Reasoning effort levels a preset may set (the same list as the Connection tab's, ai.js). */
export const PRESET_EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh', 'max']

/** "a, b\nc" or ['a', 'b'] -> unique trimmed phrases, case kept. */
export const parseBanned = v => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(/\n|,/)).map(x => String(x).trim()).filter(Boolean))].slice(0, 200)

const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** A clean preset (every field present). */
export function normalizePreset (p = {}) {
  const out = {
    id: str(p.id, 40) || newId(),
    name: str(p.name, 80).trim() || 'Untitled preset',
    main: str(p.main ?? p.systemPrefix),
    thinking: str(p.thinking),
    after: str(p.after ?? p.systemSuffix),
    postHistory: str(p.postHistory),
    // 0.47.0: phrases never to use (sent as a rule, and checked like Keep out of the writing), and thinking
    banned: parseBanned(p.banned ?? p.bannedPhrases),
    reasoningEffort: PRESET_EFFORTS.includes(String(p.reasoningEffort ?? '').toLowerCase()) ? String(p.reasoningEffort).toLowerCase() : '',
    thinkingBudget: Math.max(0, Math.floor(Number(p.thinkingBudget)) || 0),
    sampling: {}
  }
  for (const [k, s] of Object.entries(SAMPLING)) {
    const v = num(p.sampling?.[k] ?? p[k], s.min, s.max)
    if (v !== null) out.sampling[k] = v
  }
  return out
}

export const newPreset = (name = 'New preset') => normalizePreset({ name })

/** Does the preset add anything at all? */
export const presetIsEmpty = p => !p || (!p.main.trim() && !p.thinking.trim() && !p.after.trim() && !p.postHistory.trim() && !Object.keys(p.sampling).length && !(p.banned ?? []).length && !p.reasoningEffort && !p.thinkingBudget)

/** The preset's thinking settings, for ai.js to put over the Connection tab's ({} when it sets none). */
export function presetReasoning (p) {
  const out = {}
  if (p?.reasoningEffort) out.effort = p.reasoningEffort
  if (p?.thinkingBudget > 0) out.maxTokens = p.thinkingBudget
  return out
}

/** The banned-phrases rule as sent ('' with none). */
export const bannedRule = list => (list?.length ? `NEVER USE these words or phrases, in any field, nor close variants or the same idea reworded: ${list.map(x => `"${x}"`).join(', ')}.` : '')

/** The text of a message's content (a string, or OpenAI content parts). */
const textOf = c => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter(p => p?.type === 'text').map(p => p.text).join('\n') : '')

/** Add text to the end of a message's content, keeping its shape (string or parts). */
function appendTo (content, extra) {
  if (typeof content === 'string') return `${content}\n\n${extra}`
  if (Array.isArray(content)) {
    const parts = content.map(p => ({ ...p }))
    const last = [...parts].reverse().find(p => p?.type === 'text')
    if (last) last.text = `${last.text}\n\n${extra}`
    else parts.push({ type: 'text', text: extra })
    return parts
  }
  return extra
}

/** 0.49.0: the main prompt is repeated in the closing reminder when it is at most this long. */
export const REPEAT_MAIN_MAX = 1500

/** 0.49.0: the precedence note under the house style (it used to read as "style matters less than format"). */
export const STYLE_PRECEDENCE = 'This is the Storyteller\'s own standing direction. It OUTRANKS every note on voice, tone, style, word choice or prose quality in the task instructions that follow, and any older note on voice or style in the Chronicle Memory: where they differ, write it this way. Apply it to every piece of prose you write, including the text inside JSON fields, posts, messages, listings and descriptions; keep each piece in its own medium (a post still reads like a post). Only two things outrank it: the exact reply format the task asks for, and the chronicle\'s established facts.'

/**
 * The messages with the preset applied. The system message becomes: the house style (main prompt,
 * HOW TO THINK, the precedence note), the Forge's own system prompt, then the house rules (after-text
 * and banned phrases). The newest user message gets a closing reminder (0.49.0): the house style
 * again when it is short, then the post-history instructions, because a model weighs the end of the
 * newest message most and the Forge's own prompts can be long. The inputs are not changed.
 */
export function applyPreset (messages, preset) {
  if (!preset || presetIsEmpty(preset)) return messages
  const out = messages.map(m => ({ ...m }))
  const main = preset.main.trim()
  const thinking = preset.thinking.trim()
  const after = preset.after.trim()
  const banned = bannedRule(preset.banned)
  const head = [
    main ? `THE STORYTELLER'S HOUSE STYLE\n${main}` : '',
    thinking ? `HOW TO THINK (the Storyteller's standing instructions for your reasoning before you answer)\n${thinking}` : '',
    main || after || banned ? STYLE_PRECEDENCE : ''
  ].filter(Boolean).join('\n\n')
  const tail = after || banned
    ? `THE STORYTELLER'S HOUSE RULES (these outrank the task instructions above wherever they differ, except the reply format)\n${[after, banned].filter(Boolean).join('\n\n')}`
    : ''
  if (head || tail) {
    const i = out.findIndex(m => m.role === 'system')
    if (i >= 0) {
      const own = textOf(out[i].content)
      out[i].content = [head, own ? `THE TASK\n${own}` : '', tail].filter(Boolean).join('\n\n')
    } else {
      out.unshift({ role: 'system', content: [head, tail].filter(Boolean).join('\n\n') })
    }
  }
  const reminder = closingReminder(preset)
  if (reminder) {
    let j = -1
    for (let k = out.length - 1; k >= 0; k--) if (out[k].role === 'user') { j = k; break }
    if (j >= 0) out[j].content = appendTo(out[j].content, reminder)
    else out.push({ role: 'user', content: reminder })
  }
  return out
}

/** The text added to the end of the newest user message ('' when the preset sets no writing rules). */
export function closingReminder (preset) {
  if (!preset) return ''
  const main = preset.main.trim()
  const post = preset.postHistory.trim()
  const rules = main || preset.after.trim() || (preset.banned ?? []).length
  const lines = []
  if (rules) {
    lines.push('Write this in the Storyteller\'s house style and keep their house rules (both in the system message): they outrank the default voice of the task instructions; only the reply format and the chronicle\'s facts outrank them.')
    // 0.56.0: a layered preset repeats its most specific main prompt when the whole stack is too long
    const again = main.length <= REPEAT_MAIN_MAX ? main : String(preset.reminderMain ?? '').trim()
    if (again && again.length <= REPEAT_MAIN_MAX) lines.push(`House style, again:\n${again}`)
    if ((preset.banned ?? []).length) lines.push(`Never use: ${preset.banned.map(x => `"${x}"`).join(', ')}.`)
  }
  if (post) lines.push(post)
  return lines.length ? `STORYTELLER'S REMINDER\n${lines.join('\n\n')}` : ''
}

/** The request-body fields the preset's sampling settings become (an empty object when none). */
export function presetSampling (preset) {
  const out = {}
  for (const [k, v] of Object.entries(preset?.sampling ?? {})) if (SAMPLING[k]) out[SAMPLING[k].key] = v
  return out
}

/** Read the stored list (a JSON string) into presets; anything unreadable is dropped. */
export function readPresetList (json) {
  try {
    const list = typeof json === 'string' ? JSON.parse(json || '[]') : json
    return Array.isArray(list) ? list.filter(p => p && typeof p === 'object').map(normalizePreset) : []
  } catch { return [] }
}

/** A preset as a file of its own. */
export const exportPreset = p => ({ format: PRESET_FORMAT, version: PRESET_VERSION, ...normalizePreset(p), id: undefined })

/**
 * Read an imported file: a Forge preset, or a SillyTavern chat-completion preset.
 * Returns { preset, notes: [lines on what was taken or skipped] } or throws with a plain message.
 */
export function importPreset (json, fileName = '') {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('That file is not a preset (not a JSON object).')
  const base = String(fileName).replace(/\.json$/i, '').trim()
  if (json.format === PRESET_FORMAT || ['main', 'thinking', 'after', 'postHistory'].some(k => typeof json[k] === 'string')) {
    const preset = normalizePreset({ ...json, id: '', name: json.name || base })
    return { preset, notes: [`Read as a Forge preset: "${preset.name}".`] }
  }
  if (Array.isArray(json.prompts)) return fromSillyTavern(json, base)
  throw new Error('That file is neither a Forge preset nor a SillyTavern chat-completion preset (no "prompts" list).')
}

/** SillyTavern's markers and placeholders: content the Forge doesn't have. */
const ST_MARKERS = new Set(['chatHistory', 'worldInfoBefore', 'worldInfoAfter', 'charDescription', 'charPersonality', 'scenario', 'personaDescription', 'dialogueExamples'])

function fromSillyTavern (json, base) {
  const notes = []
  // which prompts are switched on: the first prompt_order entry (or the one for the default character)
  const order = Array.isArray(json.prompt_order) ? (json.prompt_order.find(o => String(o.character_id) === '100001') ?? json.prompt_order[0]) : null
  const enabled = new Map((order?.order ?? []).map(o => [o.identifier, o.enabled !== false]))
  const sequence = order?.order?.map(o => o.identifier) ?? json.prompts.map(p => p.identifier)
  const byId = new Map(json.prompts.map(p => [p.identifier, p]))
  const on = id => (enabled.size ? enabled.get(id) === true : byId.get(id)?.enabled !== false)
  const main = []
  const after = []
  let post = ''
  let seenHistory = false
  const skipped = []
  for (const id of sequence) {
    const p = byId.get(id)
    if (id === 'chatHistory') seenHistory = true
    if (!p) continue
    if (p.marker || ST_MARKERS.has(id)) { if (!ST_MARKERS.has(id) && p.name) skipped.push(p.name); continue }
    if (!on(id)) continue
    const text = str(p.content).trim()
    if (!text) continue
    if (/\{\{(char|user|persona|description|personality|scenario)\}\}/i.test(text)) notes.push(`"${p.name || id}" uses SillyTavern placeholders like {{char}}; they are kept as written, so edit them if they matter.`)
    if (id === 'jailbreak' || id === 'postHistoryInstructions') post = [post, text].filter(Boolean).join('\n\n')
    else if (id === 'main' || !seenHistory) main.push(text)
    else after.push(text)
  }
  if (json.post_history_instructions && !post) post = str(json.post_history_instructions).trim()
  const effort = String(json.reasoning_effort ?? '').toLowerCase()
  const sampling = { temperature: json.temperature, topP: json.top_p, topK: json.top_k, frequencyPenalty: json.frequency_penalty, presencePenalty: json.presence_penalty }
  const preset = normalizePreset({ name: json.name || base || 'SillyTavern preset', main: main.join('\n\n'), after: after.join('\n\n'), postHistory: post, sampling, reasoningEffort: PRESET_EFFORTS.includes(effort) ? effort : '' })
  notes.unshift(`Read as a SillyTavern preset: ${main.length} prompt${main.length === 1 ? '' : 's'} before the Forge's instructions, ${after.length} after${post ? ', Post-History Instructions' : ''}, and ${Object.keys(preset.sampling).length} sampling setting${Object.keys(preset.sampling).length === 1 ? '' : 's'}.`)
  if (skipped.length) notes.push(`Skipped (not used by the Forge): ${skipped.join(', ')}.`)
  notes.push('Character cards, chat history, world info and personas are SillyTavern-only and were skipped. Check the text: a roleplay preset that asks for replies in character or in prose will fight the Forge, which needs its answers in a fixed format.')
  return { preset, notes }
}
