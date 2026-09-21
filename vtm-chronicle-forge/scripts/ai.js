/**
 * VtM Chronicle Suite — Forge: the AI connection
 *
 * Talks to any OpenAI-compatible chat endpoint (POST {baseUrl}/chat/completions).
 * Ported from the DnD "Slate" modules' ai.js. The connection settings are
 * CLIENT settings: they live only in this GM's browser, so the API key never
 * goes into the world data.
 */

export const MODULE_ID = 'vtm-chronicle-forge'

export function getConnection () {
  const s = game.settings
  return {
    baseUrl: (s.get(MODULE_ID, 'baseUrl') || '').trim(),
    apiKey: (s.get(MODULE_ID, 'apiKey') || '').trim(),
    model: (s.get(MODULE_ID, 'model') || '').trim(),
    notes: s.get(MODULE_ID, 'notes') || '',
    maxTokens: Math.max(0, Math.floor(Number(s.get(MODULE_ID, 'maxTokens'))) || 0)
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
export async function chat (messages, { json = true, temperature = 0.85, timeout = 180000 } = {}) {
  const { baseUrl, apiKey, model, maxTokens } = getConnection()
  if (!baseUrl || !model) throw new Error('Set up the AI connection first (the Connection tab).')
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  // Newer OpenAI models want max_completion_tokens instead of max_tokens; switched automatically if the service says so
  let tokenKey = 'max_tokens'
  const send = async withJson => {
    const body = { model, messages, temperature, ...(withJson ? { response_format: { type: 'json_object' } } : {}), ...(maxTokens > 0 ? { [tokenKey]: maxTokens } : {}) }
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
    const data = await res.json()
    const choice = data?.choices?.[0]
    if (json && choice?.finish_reason === 'length') throw new Error('The AI stopped mid-answer because it hit its reply-length limit. Raise "Longest reply" in the Connection tab (or pick a model that allows longer answers) and try again.')
    const content = choice?.message?.content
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

/** Pull the JSON object out of a reply, tolerating code fences and chatter around it. */
export function extractJson (text) {
  let t = String(text).trim()
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) t = fenced[1].trim()
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error("The AI's answer wasn't a JSON object. Try again.")
  try {
    return JSON.parse(t.slice(start, end + 1))
  } catch (err) {
    throw new Error("The AI's answer was cut off or malformed. Try again, or pick a model that allows longer answers.")
  }
}
