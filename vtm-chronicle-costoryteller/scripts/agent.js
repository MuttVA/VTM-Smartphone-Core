/**
 * VtM Chronicle Suite — Co-Storyteller: one turn of the conversation
 *
 * The first message of a conversation carries the world (the Forge's own
 * context: Memory, the story so far, cast, Register, threads, pressures,
 * journals, rules) and the table; each later one carries only what newly
 * bears on it. Then the model works: it looks things up with its tools as
 * many rounds as the depth allows, may propose cards, and answers. With a
 * model that handles tool calls badly the same loop runs on the JSON protocol
 * (protocol.js), chosen in Persona → Tool calls, or learned automatically
 * the first time a service refuses the tools.
 */

import { requestContext, followUpContext, presentNames, coterieBlock, tableSnapshot, tableText, tableChanges, TABLE_DEFAULTS, withAttachments, extractJson, chronicleCity, getConnection, MEMORY_PRECEDENCE, takeRealNames, settleRealNames, realNamesOn } from './forge-bridge.js'
import { callModel, ToolsRefused } from './model.js'
import { ALL_TOOLS, runTool, namedActors, namedSheets } from './tools.js'
import { systemPrompt, depthOf, autoDepth } from './persona.js'
import { appliesAtOnce, applyNow } from './apply.js'
import { toolsAsText, parseJsonTurn, resultText } from './protocol.js'
import { cardOutcomes, cardProblem, blankCard } from './cards.js'
import { libraryIndex } from './library.js'
import { getBoard } from './board-world.js'
import { boardIndex } from './board.js'
import { MODULE_ID } from './store.js'
import { thinkingFor } from './runner.js'
import { pickPlaybooks, playbookText, PLAYBOOKS } from './playbooks.js'

// 1.7.1 (Poorly: Talk was draining credits): every turn re-sends the history, and every lookup round re-sends
// it again, so it is kept far shorter. Older turns keep only the Storyteller's words; the context they carried
// is sent again when it bears on a new question (its keys leave the skip list).
const HISTORY_CHARS = 60000
const KEEP_CONTEXT = 2 // the last two turns keep their full context (and the first, which carries the world)

const setting = (k, fallback) => { try { return game.settings.get(MODULE_ID, k) } catch { return fallback } }

/** 'native' or 'json' for the current model. */
export function toolMode () {
  const chosen = setting('toolMode', 'auto')
  if (chosen === 'native' || chosen === 'json') return chosen
  const learned = setting('learnedModes', {}) ?? {}
  return learned[getConnection('costoryteller.chat').model] === 'json' ? 'json' : 'native'
}

async function learnJson (reason) {
  const model = getConnection('costoryteller.chat').model
  const learned = { ...(setting('learnedModes', {}) ?? {}), [model]: 'json' }
  await game.settings.set(MODULE_ID, 'learnedModes', learned)
  ui.notifications.info(game.i18n.format(`${MODULE_ID}.LearnedJson`, { model }))
  console.warn(`${MODULE_ID} | switched ${model} to the JSON protocol: ${reason}`)
}

/** What the model is sent from earlier turns: user and assistant text only, trimmed from the oldest middle turns. */
/** Which user turns keep their full context: the first and the last KEEP_CONTEXT. */
function keptTurns (messages) {
  const users = messages.map((m, i) => (m.role === 'user' ? i : -1)).filter(i => i >= 0)
  return new Set([users[0], ...users.slice(-KEEP_CONTEXT)].filter(i => i !== undefined))
}

function historyMessages (messages) {
  const keep = keptTurns(messages)
  const shaped = messages.map((m, i) => ({ role: m.role, content: m.role === 'user' && !keep.has(i) && m.display ? `THE STORYTELLER\n${m.display}` : m.content ?? '' }))
  let total = shaped.reduce((n, m) => n + String(m.content).length, 0)
  // Keep the first exchange (it carries the world) and drop the oldest of the rest while too long
  while (total > HISTORY_CHARS && shaped.length > 4) {
    const [gone, reply] = shaped.splice(2, 2)
    total -= String(gone.content).length + String(reply?.content ?? '').length
  }
  return shaped
}

function tableNow (coterieId) {
  try {
    return tableText(tableSnapshot({ coterieId, parts: TABLE_DEFAULTS }), TABLE_DEFAULTS)
  } catch (err) {
    console.warn(`${MODULE_ID} | table`, err)
    return ''
  }
}

/** The user message: the context, what happened to earlier cards, the files, then the Storyteller's words. */
const TABLE_WORDS = /\b(the table|tonight|right now|this scene|the scene|at the table|in play|hunger|frenz\w*|the players? (are|is)|mid-?session)\b/i

/** 0.12.0: talk that may bring in new people gets names from the Forge's Real Names stock (unused ones go back after the turn). */
export const NEW_PEOPLE_WORDS = /\b(improvi\w*|invent\w*|creat\w*|make up|come up with|populat\w*|flesh\w* out|build\w*|new (spc|npc|character|person|people|face|ghoul|kindred|vampire|mortal|contact|retainer|rival|enemy|ally)s?|cast|someone|somebody|anyone|who (runs|owns|is|works|would)|names?|spcs?|npcs?|staff|crew|gang|members?|retainers?|ghouls?|contacts?)\b/i

export function namesForNewPeople (pool) {
  const names = (pool ?? []).map(p => p.name).filter(Boolean)
  if (!names.length) return ''
  return `NAMES FOR NEW PEOPLE (from the Storyteller's name generator)\nWhen you bring in a new person who is not already in the chronicle (an improvised SPC, staff, a contact, a rival, anyone you name for the first time), take their name from this list, exactly as written, the best fit for each: ${names.join('; ')}. Never rename someone who already exists. Only if the list runs out, or no name fits their heritage, invent a plain, realistic one. When you propose_npc for someone you named, write "named <their name>" in the request so the Forge keeps it.`
}

async function newPeopleNames (message) {
  if (!realNamesOn() || !NEW_PEOPLE_WORDS.test(message)) return { pool: [], note: '' }
  try {
    return await takeRealNames({ request: message, cast: 8, city: chronicleCity() })
  } catch (err) {
    console.warn(`${MODULE_ID} | real names`, err)
    return { pool: [], note: '' }
  }
}

async function userContent (convo, message, attachments, withTable = false, names = [], playbooks = '') {
  const isFirst = !convo.messages.length
  // 1.7.1: only what is still in the history counts as sent (older turns are sent as words only)
  const keep = keptTurns(convo.messages)
  const tracked = convo.messages.some(m => m.role === 'user' && Array.isArray(m.keys))
  const skip = new Set(tracked ? convo.messages.flatMap((m, i) => (m.role === 'user' && keep.has(i) ? m.keys ?? [] : [])) : convo.sentKeys ?? [])
  const present = presentNames()
  const got = isFirst
    ? await requestContext({ about: message, place: coterieBlock(convo.coterieId), present, pressures: true })
    : await followUpContext({ about: [message, ...convo.messages.filter(m => m.role === 'user').slice(-2).map(m => m.display)].join('\n'), skip, present, pressures: true })
  convo.sentKeys = [...new Set([...skip, ...got.keys])]
  // 0.11: the sheets of everyone the Storyteller names go with the message (once per conversation each)
  const named = namedActors(message).filter(a => !skip.has(`sheet:${a.id}`))
  const sheets = named.length ? namedSheets(named.map(a => a.name).join(', ')) : ''
  convo.sentKeys.push(...named.map(a => `sheet:${a.id}`))
  // 0.11: the live table only when the talk is about the table (it used to pull city building toward tonight's scene)
  let table = ''
  if (setting('includeTable', true) && (withTable || TABLE_WORDS.test(message))) {
    const now = tableNow(convo.coterieId)
    table = isFirst ? now : tableChanges(convo.lastTable ?? '', now)
    convo.lastTable = now
  }
  const cards = convo.messages.flatMap(m => m.cards ?? [])
  const outcomes = cardOutcomes(cards)
  for (const c of cards) if (c.status !== 'pending') c.told = true
  const parts = []
  if (got.text) parts.push(isFirst ? got.text : `WHAT BEARS ON THIS (adds to the context you already have)\n${got.text}`)
  // tableText and tableChanges carry their own headings
  if (sheets) parts.push(`SHEETS OF THE CHARACTERS NAMED (their current truth: where the Memory disagrees, the sheet wins)\n${sheets}`)
  if (table) parts.push(table)
  if (outcomes) parts.push(outcomes)
  const namesText = namesForNewPeople(names)
  if (namesText) parts.push(namesText)
  // 1.9.0: how to do this kind of work (playbooks.js), with this message only
  if (playbooks) parts.push(`HOW TO DO THIS KIND OF WORK (follow it for this answer)\n${playbooks}`)
  parts.push(`THE STORYTELLER'S MESSAGE\n${message.trim()}`)
  const text = parts.join('\n\n')
  return { text, send: withAttachments(text, attachments), keys: [...got.keys, ...named.map(a => `sheet:${a.id}`)] }
}

/**
 * Run one turn. `onEvent({ type: 'status' | 'text' | 'trace' | 'card', … })` drives the window. Pushes the user message
 * and the reply onto convo.messages and returns the reply message.
 */
export async function runTurn (convo, { message, attachments = [], depth = 'auto', table = false, autoApply = true, signal, onEvent = () => {} } = {}) {
  if (!depth || depth === 'auto') depth = autoDepth(message)
  const d = depthOf(depth)
  onEvent({ type: 'status', text: 'Gathering the chronicle…' })
  const names = await newPeopleNames(message)
  const books = depth === 'quick' ? [] : pickPlaybooks(message, convo.messages.filter(m => m.role === 'user').slice(-2).map(m => m.display ?? ''))
  if (books.length) onEvent({ type: 'trace', label: `Playbook: ${books.map(k => PLAYBOOKS[k].label).join(', ')}` })
  const { text, send, keys } = await userContent(convo, message, attachments, table, names.pool, playbookText(books))
  const history = historyMessages(convo.messages)
  convo.messages.push({ role: 'user', content: text, display: message, keys, files: attachments.map(a => a.name), at: Date.now() })
  const thinking = thinkingFor(depth)

  const trace = books.length ? [`Playbook: ${books.map(k => PLAYBOOKS[k].label).join(", ")}`] : []
  const cards = []
  const take = async (name, args) => {
    const res = await runTool(name, args)
    trace.push(res.label)
    onEvent({ type: 'trace', label: res.label })
    if (res.card) { cards.push(res.card); onEvent({ type: 'card', card: res.card }) }
    return res
  }
  const base = {
    persona: setting('persona', ''),
    name: setting('personaName', '') || game.i18n.localize(`${MODULE_ID}.DefaultName`),
    city: chronicleCity(),
    depth,
    precedence: MEMORY_PRECEDENCE,
    library: libraryIndex(),
    board: boardIndex(getBoard())
  }

  // 1.8.2: everything above the message is reference; a short message after a long context (or a new chat
  // that opens with "use your edit cards now") used to be read as a request for whatever the context held
  const closing = `ANSWER THIS (the Storyteller's own words; the chronicle text, past turns and style notes above are reference, not requests):\n${message.trim().slice(0, 1500)}\nIf it refers to something this conversation doesn't contain, or you can't tell what they want, ask one short question instead of guessing or writing new material.`
  const said = []
  const native = async () => {
    const work = [{ role: 'system', content: systemPrompt({ ...base, mode: 'native' }) }, ...history, { role: 'user', content: send }]
    for (let round = 0; round <= d.rounds; round++) {
      const last = round === d.rounds
      onEvent({ type: 'status', text: round ? `Looking deeper (step ${round + 1})…` : 'Thinking it through…' })
      onEvent({ type: 'text', text: '' })
      const r = await callModel(work, { tools: ALL_TOOLS, toolChoice: last ? 'none' : 'auto', temperature: d.temperature, signal, area: 'costoryteller.chat', thinking, closing, onText: t => onEvent({ type: 'text', text: t }) })
      // A model that writes its tool calls as text instead of making them is better off on the JSON protocol
      if (!r.toolCalls.length && /^\s*(<tool_call>|\{\s*"(name|tool)"\s*:\s*"(search_|read_|list_|propose_|table_now))/.test(r.content)) throw new ToolsRefused('it wrote its tool calls as text')
      if (!r.toolCalls.length || last) return [...said, r.content].filter(x => String(x ?? '').trim()).join('\n\n')
      // 0.11: words written beside tool calls (often the answer itself, next to its cards) are kept
      if (String(r.content ?? '').trim()) said.push(r.content.trim())
      work.push({ role: 'assistant', content: r.content || null, tool_calls: r.toolCalls.map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.raw || JSON.stringify(c.args) } })) })
      for (const c of r.toolCalls) {
        onEvent({ type: 'status', text: `Looking up ${c.name.replace(/_/g, ' ')}…` })
        const res = await take(c.name, c.args)
        work.push({ role: 'tool', tool_call_id: c.id, content: resultText(res.text) })
      }
    }
    return ''
  }

  const json = async () => {
    const work = [{ role: 'system', content: systemPrompt({ ...base, mode: 'json', toolsText: toolsAsText(ALL_TOOLS) }) }, ...history, { role: 'user', content: send }]
    for (let round = 0; round <= d.rounds; round++) {
      const last = round === d.rounds
      onEvent({ type: 'status', text: round ? `Looking deeper (step ${round + 1})…` : 'Thinking it through…' })
      const r = await callModel(work, { json: true, temperature: d.temperature, signal, area: 'costoryteller.chat', thinking, closing, onText: t => onEvent({ type: 'status', text: `Writing… (${t.length.toLocaleString()} characters)` }) })
      const t = parseJsonTurn(r.content, extractJson)
      if (t.lookups.length && !t.reply && !last) {
        work.push({ role: 'assistant', content: r.content })
        const results = []
        for (const l of t.lookups) {
          const res = await take(l.name, l.args)
          results.push(`### ${l.name} ${JSON.stringify(l.args ?? {})}\n${resultText(res.text, 7000)}`)
        }
        const nudge = round + 1 >= d.rounds ? 'That was your last lookup: answer now with {"reply": …}.' : 'Look up more, or answer with {"reply": …, "cards": […]}.'
        work.push({ role: 'user', content: `LOOKUP RESULTS\n${results.join('\n\n')}\n\n${nudge}` })
        continue
      }
      for (const c of t.cards) await take(c.name, c.args)
      if (t.reply) return [...said, t.reply].join('\n\n')
      if (t.plain) return r.content
      return t.lookups.length ? '(It kept looking things up without answering. Ask again, or try Deep.)' : ''
    }
    return ''
  }

  let reply
  const mode = toolMode()
  try {
    try {
      reply = mode === 'json' ? await json() : await native()
    } catch (err) {
      if (!(err instanceof ToolsRefused) || setting('toolMode', 'auto') !== 'auto') throw err
      await learnJson(err.message)
      trace.length = 0
      cards.length = 0
      said.length = 0
      onEvent({ type: 'reset' })
      reply = await json()
    }
  } finally {
    // 0.12.0: the names it used are marked taken in the Forge's stock; the rest go back
    if (names.pool?.length) {
      try {
        const used = await settleRealNames(names.pool, [reply ?? '', ...cards.map(c => JSON.stringify(c.data ?? {}))].join('\n'), 'Co-Storyteller')
        if (used.length) trace.push(`Names from your generator: ${used.map(u => u.name).join(', ')}`)
      } catch (err) {
        console.warn(`${MODULE_ID} | settle names`, err)
      }
    }
  }
  // 0.11: notes-only cards are applied at once (each keeps an Undo); the rest wait for Apply
  if (autoApply && game.user?.isGM) {
    for (const c of [...cards]) {
      if (cardProblem(c.type, c.data) || !appliesAtOnce(c)) continue
      try {
        const { result, undo, more } = await applyNow(c, { city: chronicleCity() })
        Object.assign(c, { status: 'applied', result, undo, auto: true })
        for (const [type, data, label] of more) { const nc = blankCard(type, data, { why: `To put "${label}" into the Forge.` }); if (nc) cards.push(nc) }
      } catch (err) {
        console.warn(`${MODULE_ID} | auto-apply`, err)
        c.error = err.message
      }
    }
  }
  if (!String(reply).trim()) reply = cards.length ? `I've put ${cards.length === 1 ? 'a card' : `${cards.length} cards`} below.` : '(No answer came back. Try again.)'
  const out = { role: 'assistant', content: String(reply).trim(), cards, trace, depth, mode: toolMode(), at: Date.now() }
  convo.messages.push(out)
  return out
}
