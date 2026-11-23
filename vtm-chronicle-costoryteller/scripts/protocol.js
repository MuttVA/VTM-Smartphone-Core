/**
 * VtM Chronicle Suite — Co-Storyteller: talking to the model (pure logic)
 *
 * Two ways to use the tools. Native: OpenAI-style `tools` and `tool_calls`,
 * streamed. JSON: for a model that handles tool calls badly, every reply is
 * one JSON object, either lookups to run or the answer with its cards. This
 * file holds the parsing for both. No Foundry calls, so it is checked in Node.
 */

/** The tool definitions (OpenAI function format) as plain text for the JSON protocol. */
export function toolsAsText (defs = []) {
  return defs.map(d => {
    const f = d.function ?? d
    const props = f.parameters?.properties ?? {}
    const need = new Set(f.parameters?.required ?? [])
    const args = Object.entries(props).map(([k, p]) => `${k}${need.has(k) ? '' : '?'}: ${p.enum ? p.enum.map(e => JSON.stringify(e)).join(' | ') : p.type === 'array' ? 'list of text' : p.type ?? 'text'}${p.description ? ` (${p.description})` : ''}`)
    return `- ${f.name}(${args.join('; ')}): ${f.description}`
  }).join('\n')
}

/**
 * Fold one streamed chunk's `delta.tool_calls` into `calls` (an array by index). Each streamed piece carries an
 * index, and the id and name arrive once while the arguments arrive in fragments.
 */
export function foldToolDeltas (calls, deltas = []) {
  for (const d of deltas ?? []) {
    const i = Number.isInteger(d.index) ? d.index : calls.length
    const c = (calls[i] ??= { id: '', type: 'function', function: { name: '', arguments: '' } })
    if (d.id) c.id = d.id
    if (d.function?.name) c.function.name += d.function.name
    if (d.function?.arguments) c.function.arguments += d.function.arguments
  }
  return calls
}

/** Finished tool calls, each with an id (some services leave it out) and parsed arguments. */
export function finishToolCalls (calls = []) {
  return calls.filter(c => c?.function?.name).map((c, i) => {
    let args = {}
    const raw = String(c.function.arguments ?? '').trim()
    if (raw) {
      try { args = JSON.parse(raw) } catch { args = { _unparsed: raw } }
    }
    return { id: c.id || `call_${i}_${Date.now().toString(36)}`, name: c.function.name, args, raw: c.function.arguments ?? '' }
  })
}

/** Did the service refuse because of the tools themselves (not a bad key, a missing model)? */
export const refusedTools = (status, text = '') => [400, 404, 422, 501].includes(Number(status)) && /tool|function/i.test(String(text))

/** Pull the first balanced {...} object out of a reply that may carry prose or code fences around it. */
export function firstObject (text) {
  let t = String(text ?? '').trim()
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) t = fenced[1].trim()
  const start = t.indexOf('{')
  if (start < 0) return null
  let depth = 0
  let inString = false
  let escape = false
  for (let i = start; i < t.length; i++) {
    const c = t[i]
    if (inString) {
      if (escape) escape = false
      else if (c === '\\') escape = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return t.slice(start, i + 1)
  }
  return t.slice(start)
}

/**
 * One reply in the JSON protocol: { lookups: [{ name, args }], reply, cards: [{ name, args }] }. `parse` is a tolerant
 * JSON parser (the Forge's extractJson). A reply that isn't JSON at all is taken as the answer itself, so a model that
 * forgets the protocol still gets its words through.
 */
export function parseJsonTurn (text, parse = JSON.parse) {
  const body = firstObject(text)
  let obj = null
  if (body) {
    try { obj = parse(body) } catch { obj = null }
  }
  if (!obj || typeof obj !== 'object') return { lookups: [], reply: String(text ?? '').trim(), cards: [], plain: true }
  const asCall = x => (x && typeof x === 'object' ? { name: String(x.tool ?? x.name ?? ''), args: x.args ?? x.arguments ?? x.input ?? {} } : null)
  const lookups = (Array.isArray(obj.lookups) ? obj.lookups : obj.tool ? [obj] : []).map(asCall).filter(c => c?.name).slice(0, 6)
  const cards = (Array.isArray(obj.cards) ? obj.cards : []).map(asCall).filter(c => c?.name)
  const reply = typeof obj.reply === 'string' ? obj.reply : typeof obj.answer === 'string' ? obj.answer : ''
  return { lookups, reply: reply.trim(), cards, plain: false }
}

/** The text of a lookup result for the model, cut to `max`. */
export function resultText (result, max = 9000) {
  const t = typeof result === 'string' ? result : JSON.stringify(result, null, 1)
  return t.length > max ? `${t.slice(0, max - 40)}\n…(cut: ${t.length - max + 40} more characters)` : t
}
