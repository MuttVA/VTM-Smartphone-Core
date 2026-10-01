/**
 * VtM Chronicle Suite — Forge: the AI connection
 *
 * Talks to any OpenAI-compatible chat endpoint (POST {baseUrl}/chat/completions).
 * Ported from the DnD "Slate" modules' ai.js. The connection settings are
 * CLIENT settings: they live only in this GM's browser, so the API key never
 * goes into the world data.
 */

export const MODULE_ID = 'vtm-chronicle-forge'

export const REASONING_EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh', 'max']

export function getConnection () {
  const s = game.settings
  return {
    baseUrl: (s.get(MODULE_ID, 'baseUrl') || '').trim(),
    apiKey: (s.get(MODULE_ID, 'apiKey') || '').trim(),
    model: (s.get(MODULE_ID, 'model') || '').trim(),
    notes: s.get(MODULE_ID, 'notes') || '',
    maxTokens: Math.max(0, Math.floor(Number(s.get(MODULE_ID, 'maxTokens'))) || 0),
    // Both blank by default = send nothing (safe no-op for any service). Only meaningful for a
    // thinking-capable model behind a router that exposes a `reasoning` param (e.g. OpenRouter).
    // A thinking model shares ONE token ceiling ("Longest reply" above) between its reasoning and
    // its visible answer — reasoningMaxTokens gives that reasoning a known, hard budget instead of
    // an opaque "effort" level, so what's left for the actual answer is predictable rather than
    // "however much an effort dial happens to use this time."
    reasoningEffort: (s.get(MODULE_ID, 'reasoningEffort') || '').trim().toLowerCase(),
    reasoningMaxTokens: Math.max(0, Math.floor(Number(s.get(MODULE_ID, 'reasoningMaxTokens'))) || 0)
  }
}

export const isConfigured = () => {
  const c = getConnection()
  return !!(c.baseUrl && c.model)
}

const endpoint = (base, path) => `${base.replace(/\/+$/, '')}${path}`

/** Turn a failed request into a message the GM can act on. */
function explain (err, base) {
  if (err.name === 'AbortError') return 'The AI service took too long to answer.'
  if (err instanceof TypeError) {
    return `Couldn't reach ${base}. Check the address, and note that the service must allow requests from a web page (CORS). If you run it locally, enable its CORS setting.`
  }
  return err.message
}

/**
 * Ask the model. Returns the reply text. `json` asks the service for a JSON
 * object; services that don't support that setting are retried without it.
 */
/**
 * Read a streamed (server-sent events) reply. Streaming keeps bytes flowing
 * for the whole answer, so routers and proxies that cut a connection that sits
 * silent for minutes don't drop a long reply. `touch` restarts the idle timer.
 * `onProgress` gets the full accumulated reply text so far on every chunk (not
 * just its length), so a caller can show a live character count, attempt a
 * best-effort partial-JSON preview, or both.
 */
export async function readStream (res, { onProgress, touch } = {}) {
  if (!res.body?.getReader || /application\/json/i.test(res.headers?.get?.('content-type') ?? '')) {
    // The service ignored `stream` and sent one JSON body
    const choice = (await res.json())?.choices?.[0]
    return { content: choice?.message?.content ?? '', finish: choice?.finish_reason ?? '' }
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let finish = ''
  const take = line => {
    if (!line.startsWith('data:')) return
    const data = line.slice(5).trim()
    if (!data || data === '[DONE]') return
    let json
    try { json = JSON.parse(data) } catch (err) { return }
    if (json.error) throw new Error(`The AI service reported an error: ${String(json.error.message ?? json.error).slice(0, 300)}`)
    const choice = json.choices?.[0]
    content += choice?.delta?.content ?? choice?.message?.content ?? ''
    if (choice?.finish_reason) finish = choice.finish_reason
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      touch?.()
      buffer += decoder.decode(value, { stream: true })
      let i
      while ((i = buffer.indexOf('\n')) >= 0) {
        take(buffer.slice(0, i).trim())
        buffer = buffer.slice(i + 1)
      }
      onProgress?.(content)
    }
    take(buffer.trim())
  } catch (err) {
    if (err.name === 'AbortError' || /reported an error/.test(err.message)) throw err
    throw new Error(`The connection to the AI service dropped partway through the reply (after ${content.length.toLocaleString()} characters). Try again, or pick a faster model.`)
  }
  return { content, finish }
}

export async function chat (messages, { json = true, temperature = 0.85, timeout = 180000, stream = false, onProgress } = {}) {
  const { baseUrl, apiKey, model, maxTokens, reasoningEffort, reasoningMaxTokens } = getConnection()
  if (!baseUrl || !model) throw new Error('Set up the AI connection first (the Connection tab).')
  if (reasoningMaxTokens > 0 && maxTokens > 0 && maxTokens <= reasoningMaxTokens) {
    throw new Error(`"Longest reply" (${maxTokens.toLocaleString()} tokens) must be higher than the thinking budget (${reasoningMaxTokens.toLocaleString()} tokens) — raise "Longest reply" in the Connection tab so there's room left for the actual answer.`)
  }
  const controller = new AbortController()
  // When streaming this is an idle limit: it restarts whenever more of the reply arrives
  let timer
  const touch = () => {
    clearTimeout(timer)
    timer = setTimeout(() => controller.abort(), timeout)
  }
  touch()
  // Newer OpenAI models want max_completion_tokens instead of max_tokens; switched automatically if the service says so
  let tokenKey = 'max_tokens'
  // Passed through as-is; harmless for any service/model that doesn't recognize `reasoning` (it's
  // simply ignored), but on a thinking-capable model behind a router like OpenRouter this is the
  // only way to keep the model's own reasoning out of the visible reply — a model whose thinking
  // got left off entirely can leak that reasoning INTO the answer instead of a separate channel,
  // which looks exactly like "ignoring the requested length" from the outside. Reasoning and the
  // visible answer share ONE token ceiling ("Longest reply" / maxTokens below), so a thinking
  // budget that leaves too little of that ceiling for the answer itself can end a reply exactly
  // the same way an over-long answer would: cut off mid-JSON with finish_reason "length".
  const reasoning = REASONING_EFFORTS.includes(reasoningEffort) || reasoningMaxTokens > 0
    ? { ...(REASONING_EFFORTS.includes(reasoningEffort) ? { effort: reasoningEffort } : {}), ...(reasoningMaxTokens > 0 ? { max_tokens: reasoningMaxTokens } : {}) }
    : null
  const send = async withJson => {
    const body = { model, messages, temperature, ...(withJson ? { response_format: { type: 'json_object' } } : {}), ...(maxTokens > 0 ? { [tokenKey]: maxTokens } : {}), ...(reasoning ? { reasoning } : {}), ...(stream ? { stream: true } : {}) }
    return fetch(endpoint(baseUrl, '/chat/completions'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify(body),
      signal: controller.signal
    })
  }
  try {
    let res = await send(json)
    let errText = ''
    const readError = async () => { errText = res.ok ? '' : (await res.text().catch(() => '')).slice(0, 300) }
    await readError()
    if (!res.ok && maxTokens > 0 && res.status === 400 && tokenKey === 'max_tokens' && /max_completion_tokens/.test(errText)) {
      tokenKey = 'max_completion_tokens'
      res = await send(json)
      await readError()
    }
    if (!res.ok && json && [400, 404, 422].includes(res.status)) {
      res = await send(false)
      await readError()
    }
    if (!res.ok) throw new Error(`The AI service answered ${res.status}${errText ? `: ${errText}` : ''}`)
    let content
    let finish
    if (stream) {
      ;({ content, finish } = await readStream(res, { onProgress, touch }))
    } else {
      const choice = (await res.json())?.choices?.[0]
      content = choice?.message?.content
      finish = choice?.finish_reason
    }
    if (json && finish === 'length') throw new Error('The AI stopped mid-answer because it hit its reply-length limit. Raise "Longest reply" in the Connection tab (or pick a model that allows longer answers) and try again.')
    if (!content) throw new Error('The AI service sent back an empty answer.')
    return content
  } catch (err) {
    throw new Error(explain(err, baseUrl))
  } finally {
    clearTimeout(timer)
  }
}

/** Best-effort list of model names the service offers (GET /models). */
export async function listModels () {
  const { baseUrl, apiKey } = getConnection()
  if (!baseUrl) throw new Error('Enter the service address first.')
  try {
    const res = await fetch(endpoint(baseUrl, '/models'), { headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {} })
    if (!res.ok) throw new Error(`The service answered ${res.status}.`)
    const data = await res.json()
    return (data.data ?? data.models ?? []).map(m => m.id ?? m.name).filter(Boolean).sort()
  } catch (err) {
    throw new Error(explain(err, baseUrl))
  }
}

/** A short window of `s` around `pos`, with the exact spot marked, for a parse-error message. */
function around (s, pos, radius = 120) {
  const from = Math.max(0, pos - radius)
  const to = Math.min(s.length, pos + radius)
  return `${from > 0 ? '…' : ''}${s.slice(from, pos)} <<HERE>> ${s.slice(pos, to)}${to < s.length ? '…' : ''}`
}

/**
 * Fixes a small, well-known set of JSON syntax slips a model can make partway through an otherwise
 * intact long reply — never a guess, only transformations that are ALWAYS invalid-JSON-to-valid-JSON
 * (so this can't turn a genuinely different problem into a false "fixed"). Covers: a missing comma
 * between a closing string/`}`/`]` and the next key (`"...collapses." "mien": "..."` — the exact
 * shape a real reply hit); a missing comma between adjacent array objects (`}{`); and a trailing
 * comma before `}`/`]` (the model overshooting the fix in the other direction).
 */
function repairJson (s) {
  return s
    .replace(/(["}\]])(\s+)"(\w+)"\s*:/g, '$1,$2"$3":')
    .replace(/}(\s+){/g, '},$1{')
    .replace(/,(\s*)([}\]])/g, '$1$2')
}

/**
 * Is the character at `j` (after skipping whitespace) a plausible continuation
 * of JSON structure right after a string closes — i.e. does this `"` look like
 * a REAL closing quote rather than an unescaped one inside prose? Used only to
 * decide, never to validate the whole document (a wrong guess here just leaves
 * a quote unescaped, which is exactly the state extractJson was already in).
 */
function looksLikeStringBoundary (s, j) {
  while (j < s.length && /\s/.test(s[j])) j++
  if (j >= s.length) return true
  const c = s[j]
  if (c === '}' || c === ']') return true
  if (c !== ',' && c !== ':') return false
  let k = j + 1
  while (k < s.length && /\s/.test(s[k])) k++
  if (k >= s.length) return false
  return /["{[\-\d]|true|false|null/.test(s[k])
}

/**
 * The other common slip: the model drops a quoted phrase or nickname straight
 * into a text field ("...known as "The Butcher" to...") without escaping the
 * inner quotes, splitting what should be one string into pieces. Walks the
 * text tracking string/escape state; a `"` encountered mid-string is only
 * treated as the string's real end if what follows actually looks like JSON
 * continuing (a comma/colon leading into the next value, or a closing
 * `}`/`]`) — otherwise it's escaped in place and the string carries on.
 */
function escapeStrayQuotes (s) {
  let out = ''
  let inString = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (!inString) {
      out += c
      if (c === '"') inString = true
      continue
    }
    if (c === '\\') {
      out += c
      if (i + 1 < s.length) { out += s[i + 1]; i++ }
      continue
    }
    if (c === '"') {
      if (looksLikeStringBoundary(s, i + 1)) {
        out += c
        inString = false
      } else {
        out += '\\"'
      }
      continue
    }
    out += c
  }
  return out
}

/**
 * The third slip, seen on very long/deeply-nested replies (a full Session
 * Outline, with beats nested inside beats nested inside branches/clues/
 * escalation arrays, is exactly the shape that invites this): the model
 * closes one bracket too early or too late somewhere in a long run of
 * closers, e.g. closing an array (`]`) before closing the object it was
 * still inside (`}`) — `"...poisons you."]}]}],"hooks":...` where a `}`
 * was owed before that first `]`. A missing-comma or stray-quote fix can't
 * help here; the structure itself is unbalanced.
 *
 * Walks the text tracking a stack of open `{`/`[` (string/escape aware, same
 * technique as closePartialJson/escapeStrayQuotes). A closing bracket that
 * doesn't match what's actually open is dropped — it's already invalid
 * sitting there, so removing it only ever moves the text toward valid JSON,
 * never away from it. Whatever is still open at the very end gets closed,
 * the same fallback closePartialJson uses for a still-streaming reply.
 */
function repairBracketImbalance (s) {
  let out = ''
  let inString = false
  let escape = false
  const stack = []
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (inString) {
      out += c
      if (escape) escape = false
      else if (c === '\\') escape = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') { inString = true; out += c; continue }
    if (c === '{' || c === '[') { stack.push(c); out += c; continue }
    if (c === '}' || c === ']') {
      const expected = c === '}' ? '{' : '['
      if (stack.length && stack[stack.length - 1] === expected) { stack.pop(); out += c }
      // else: this closer doesn't match anything currently open — drop it silently
      continue
    }
    out += c
  }
  for (let i = stack.length - 1; i >= 0; i--) out += stack[i] === '{' ? '}' : ']'
  return out
}

/**
 * Pull the JSON object out of a reply, tolerating code fences and chatter around it.
 * `onRepaired`, when given, is called (with no arguments) whenever the JSON only parsed after one
 * of the repair strategies below ran — i.e. the reply was NOT syntactically clean JSON on arrival.
 * That's not necessarily a problem (a missing comma repairs perfectly safely), but it is the same
 * class of slip that a genuinely cut-off reply produces, so a caller generating something long
 * enough to risk truncation (a live table result, say) can use it to offer a "continue this" option
 * rather than silently trusting a reply that needed patching back together.
 */
export function extractJson (text, { onRepaired } = {}) {
  let t = String(text).trim()
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) t = fenced[1].trim()
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  if (start < 0 || end <= start) {
    const preview = t ? (t.length > 400 ? `${t.slice(0, 400)}…` : t) : '(empty reply)'
    throw new Error(`The AI's answer wasn't a JSON object. Try again, or pick a model that reliably follows a "reply with JSON only" instruction — a complex request can make a model explain itself in prose instead of complying. [what it said: ${preview}]`)
  }
  const body = t.slice(start, end + 1)
  try {
    return JSON.parse(body)
  } catch (err) {
    // Tried in order of how common/safe each slip is. Stray-quote escaping runs
    // before AND after the comma repairs since either slip can mask the other:
    // an unescaped quote can look like a missing-comma boundary, and a genuinely
    // missing comma can make an otherwise-fine quote look "stray" to the walker.
    // Bracket-imbalance repair runs after stray-quote escaping (it needs correct
    // string boundaries to track nesting right) and is tried both alone and
    // combined with the others, since a long/deeply-nested reply can combine a
    // structural slip with a comma or quote one.
    const attempts = [
      repairJson(body),
      escapeStrayQuotes(body),
      escapeStrayQuotes(repairJson(body)),
      repairJson(escapeStrayQuotes(body)),
      repairBracketImbalance(body),
      repairBracketImbalance(escapeStrayQuotes(body)),
      repairJson(repairBracketImbalance(escapeStrayQuotes(body)))
    ]
    for (const attempt of attempts) {
      try {
        const repaired = JSON.parse(attempt)
        console.warn(`${MODULE_ID} | The AI's JSON had a syntax slip (${err.message}) — repaired automatically.`)
        onRepaired?.()
        return repaired
      } catch { /* try the next strategy */ }
    }
    // Pinpoint exactly where JSON.parse choked, instead of a generic "it's broken somewhere".
    // "Unexpected end of JSON input", or a reported position that lands at/near the very end of
    // the text, both mean it ran off the end, i.e. truncated; a position well before the end
    // usually means something (like a stray reasoning fragment) broke the syntax there instead.
    const m = /position (\d+)/.exec(err.message)
    const pos = m ? Number(m[1]) : null
    const where = (pos !== null && pos >= body.length - 1) || /end of JSON input/i.test(err.message)
      ? `the reply ran out (${body.length.toLocaleString()} characters) before the JSON object was finished: …${body.slice(-200)}`
      : pos !== null
        ? `at character ${pos} of ${body.length.toLocaleString()}: ${around(body, pos)}`
        : `${err.message} (${body.length.toLocaleString()} characters)`
    throw new Error(`The AI's answer was cut off or malformed. Try again, or pick a model that allows longer answers. [${where}]`)
  }
}
