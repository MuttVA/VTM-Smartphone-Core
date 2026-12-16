/**
 * VtM Chronicle Suite — Co-Storyteller: one request to the Forge's AI connection, with tools
 *
 * The Forge's own chat() returns text only, so tool calls need this sibling:
 * the same connection settings (address, key, model, longest reply, reasoning),
 * the same cache marks for Claude models, the same usage log and hook, plus
 * `tools` and streamed `tool_calls`. A service that refuses the tools throws a
 * ToolsRefused error so the caller can switch to the JSON protocol.
 */

import { getConnection, readUsage, usageLog, wantsCacheMarks, withCacheMarks, FORGE_ID, activePreset, rememberSent, applyPreset, presetSampling, presetReasoning, presetIsEmpty, areaLabel, withMotifRule } from './forge-bridge.js'
import { foldToolDeltas, finishToolCalls, refusedTools } from './protocol.js'

export class ToolsRefused extends Error {}

const endpoint = (base, path) => `${base.replace(/\/+$/, '')}${path}`

// A service that refused the cache marks or the usage request once isn't sent them again this session
let plainOnly = false

function explain (err, base) {
  if (err instanceof ToolsRefused) return err
  if (err.name === 'AbortError') return new Error(err.stopped ? 'Stopped.' : 'The AI service took too long to answer.')
  if (err instanceof TypeError) return new Error(`Couldn't reach ${base}. Check the address in the Forge's Connection tab, and that the service allows requests from a web page (CORS).`)
  return err
}

/** Read a streamed reply: { content, toolCalls, finish, usage }. */
async function readStream (res, { onText, touch, prog = {} }) {
  if (!res.body?.getReader || /application\/json/i.test(res.headers?.get?.('content-type') ?? '')) {
    const body = await res.json()
    const choice = body?.choices?.[0]
    return { content: choice?.message?.content ?? '', calls: choice?.message?.tool_calls ?? [], finish: choice?.finish_reason ?? '', usage: body?.usage ?? null }
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let finish = ''
  let usage = null
  const calls = []
  const take = line => {
    if (!line.startsWith('data:')) return
    const data = line.slice(5).trim()
    if (!data || data === '[DONE]') return
    let json
    try { json = JSON.parse(data) } catch { return }
    if (json.error) throw new Error(`The AI service reported an error: ${String(json.error.message ?? json.error).slice(0, 300)}`)
    if (json.usage) usage = json.usage
    const choice = json.choices?.[0]
    const piece = choice?.delta?.content ?? choice?.message?.content ?? ''
    if (piece) content += piece
    // 1.6.2: the model's thinking, when the service streams it, so the status can show it is alive
    const d = choice?.delta ?? {}
    const think = (typeof d.reasoning === 'string' ? d.reasoning : '') || (typeof d.reasoning_content === 'string' ? d.reasoning_content : '') || (Array.isArray(d.reasoning_details) ? d.reasoning_details.map(x => x?.text ?? x?.summary ?? '').join('') : '')
    if (think) prog.thinking = (prog.thinking ?? 0) + think.length
    foldToolDeltas(calls, choice?.delta?.tool_calls ?? choice?.message?.tool_calls)
    if (choice?.finish_reason) finish = choice.finish_reason
  }
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      touch()
      buffer += decoder.decode(value, { stream: true })
      let i
      while ((i = buffer.indexOf('\n')) >= 0) {
        take(buffer.slice(0, i).trim())
        buffer = buffer.slice(i + 1)
      }
      prog.content = content
      onText?.(content, { thinking: prog.thinking ?? 0, secs: Math.round((Date.now() - (prog.start ?? Date.now())) / 1000) })
    }
    take(buffer.trim())
  } catch (err) {
    if (err.name === 'AbortError' || /reported an error/.test(err.message)) throw err
    throw new Error(`The connection to the AI service dropped partway through the reply (after ${content.length.toLocaleString()} characters). Try again.`)
  }
  return { content, calls, finish, usage }
}

/**
 * One request. `tools`: OpenAI function definitions (none for the JSON protocol). `toolChoice`: 'auto' | 'none'.
 * `signal`: an AbortSignal from the Stop button. Returns { content, toolCalls: [{ id, name, args }], finish, usage }.
 */
export async function callModel (messages, { tools = null, toolChoice = 'auto', json = false, temperature = 0.85, timeout = 180000, onText, signal, area = 'costoryteller.chat', beat: wantBeat = false, thinking = null, closing = '' } = {}) {
  const conn = getConnection(area)
  const { baseUrl, apiKey, model, maxTokens } = conn
  if (!baseUrl || !model) throw new Error('Set up the AI connection first (Forge → Connection tab).')
  // 0.7.0: the Forge's instruction preset in use wraps these requests too (it used to skip them),
  // with its sampling and thinking settings, the same way the Forge's own chat() applies it
  // 0.9.0: the preset the Storyteller picked for this area (the chat, Prep, or a background job)
  const preset = activePreset(area)
  const pr = presetReasoning(preset)
  // 1.6.3: the Runner's dial can ask for less thinking than the Connection tab ('none' | 'low'); null keeps the setting
  // It only ever lowers: with thinking off in the Forge it stays off.
  const ORDER = ['none', 'low', 'medium', 'high', 'xhigh', 'max']
  const setEffort = pr.effort ?? conn.reasoningEffort
  const setMax = pr.maxTokens ?? conn.reasoningMaxTokens
  const thinkingOn = ORDER.includes(setEffort) ? setEffort !== 'none' : setMax > 0
  const lower = thinking && thinkingOn && (!ORDER.includes(setEffort) || ORDER.indexOf(thinking) < ORDER.indexOf(setEffort)) ? thinking : null
  const reasoningEffort = lower ?? setEffort
  const reasoningMaxTokens = lower ? 0 : setMax
  if (preset) messages = applyPreset(messages, preset)
  // 0.10.1: the Forge's "Keep out of the writing" list too
  if (withMotifRule) messages = withMotifRule(messages)
  // 1.8.2: the last words of the newest user message (after the preset's reminder): what to answer
  if (closing) {
    let j = -1
    for (let k = messages.length - 1; k >= 0; k--) if (messages[k].role === 'user') { j = k; break }
    if (j >= 0) {
      messages = messages.slice()
      const c = messages[j].content
      messages[j] = { ...messages[j], content: Array.isArray(c) ? [...c, { type: 'text', text: closing }] : `${c ?? ''}\n\n${closing}` }
    }
  }
  rememberSent?.(area, messages)
  const sampling = presetSampling(preset)
  if (sampling.temperature != null) temperature = sampling.temperature
  delete sampling.temperature
  let useSampling = Object.keys(sampling).length > 0
  const controller = new AbortController()
  let timer
  const touch = () => {
    clearTimeout(timer)
    timer = setTimeout(() => controller.abort(), timeout)
  }
  const stop = () => { controller.stopped = true; controller.abort() }
  signal?.addEventListener('abort', stop)
  touch()
  // 1.6.2: while nothing has been written (the model is thinking, or the service is busy) the status
  // still ticks once a second with the time waited, so a slow answer doesn't look frozen
  const prog = { content: '', thinking: 0, start: Date.now() }
  const beat = onText && wantBeat ? setInterval(() => { try { onText(prog.content, { thinking: prog.thinking, secs: Math.round((Date.now() - prog.start) / 1000) }) } catch { /* the window closed */ } }, 1000) : null
  let tokenKey = 'max_tokens'
  const efforts = ['none', 'low', 'medium', 'high', 'xhigh', 'max']
  const reasoning = efforts.includes(reasoningEffort) || reasoningMaxTokens > 0
    ? { ...(efforts.includes(reasoningEffort) ? { effort: reasoningEffort } : {}), ...(reasoningMaxTokens > 0 ? { max_tokens: reasoningMaxTokens } : {}) }
    : null
  let extras = !plainOnly
  let withJson = json
  const send = () => {
    const body = {
      model,
      messages: extras && wantsCacheMarks(model) ? withCacheMarks(messages) : messages,
      temperature,
      ...(useSampling ? sampling : {}),
      stream: true,
      ...(extras ? { stream_options: { include_usage: true } } : {}),
      ...(tools?.length ? { tools, tool_choice: toolChoice } : {}),
      ...(withJson ? { response_format: { type: 'json_object' } } : {}),
      ...(maxTokens > 0 ? { [tokenKey]: maxTokens } : {}),
      ...(reasoning ? { reasoning } : {})
    }
    return fetch(endpoint(baseUrl, '/chat/completions'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify(body),
      signal: controller.signal
    })
  }
  try {
    let res = await send()
    let errText = ''
    const readError = async () => { errText = res.ok ? '' : (await res.text().catch(() => '')).slice(0, 400) }
    await readError()
    if (!res.ok && tools?.length && refusedTools(res.status, errText)) throw new ToolsRefused(`The service refused tool calls: ${errText.slice(0, 200)}`)
    if (!res.ok && extras && [400, 422].includes(res.status)) {
      extras = false
      res = await send()
      await readError()
      if (res.ok) plainOnly = true
      else extras = true
    }
    if (!res.ok && useSampling && [400, 422].includes(res.status) && !(tools?.length && refusedTools(res.status, errText))) {
      // The service refused one of the preset's sampling settings: ask without them
      useSampling = false
      res = await send()
      await readError()
      if (res.ok) console.warn(`${FORGE_ID} | The AI service refused the preset's sampling settings; sent without them.`)
    }
    if (!res.ok && maxTokens > 0 && res.status === 400 && /max_completion_tokens/.test(errText)) {
      tokenKey = 'max_completion_tokens'
      res = await send()
      await readError()
    }
    if (!res.ok && withJson && [400, 404, 422].includes(res.status)) {
      withJson = false
      res = await send()
      await readError()
    }
    if (!res.ok && tools?.length && refusedTools(res.status, errText)) throw new ToolsRefused(`The service refused tool calls: ${errText.slice(0, 200)}`)
    if (!res.ok) throw new Error(`The AI service answered ${res.status}${errText ? `: ${errText}` : ''}`)
    const { content, calls, finish, usage } = await readStream(res, { onText, touch, prog })
    const u = readUsage(usage, model)
    if (u && preset && !presetIsEmpty(preset)) u.preset = preset.name
    if (u && area) u.area = areaLabel(area)
    usageLog.push(u ?? { none: true, model, at: Date.now() })
    if (usageLog.length > 50) usageLog.splice(0, usageLog.length - 50)
    Hooks.callAll(`${FORGE_ID}.usage`, u)
    const toolCalls = finishToolCalls(calls)
    if (!content && !toolCalls.length) throw new Error(finish === 'length' ? 'The AI hit its reply-length limit before saying anything. Raise "Longest reply" in the Forge\'s Connection tab.' : 'The AI service sent back an empty answer.')
    return { content: content ?? '', toolCalls, finish, usage: u }
  } catch (err) {
    throw explain(err, baseUrl)
  } finally {
    clearTimeout(timer)
    if (beat) clearInterval(beat)
    signal?.removeEventListener('abort', stop)
  }
}
