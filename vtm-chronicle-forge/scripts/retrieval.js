/**
 * VtM Chronicle Suite — Forge: finding what bears on a request
 *
 * Pure logic, no Foundry calls, so it can be checked in Node. Long texts (the
 * Chronicle Memory, your journals, the Chronicle Library's rules) are cut into
 * passages, and each request is sent only the passages that share the most,
 * and the rarest, words with it (BM25, the ranking search engines use). The
 * approach is the DnD Slate Memory's lean mode and lore library, ported.
 */

const STOP = new Set(`a about above after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just let me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up upon us very was we were what when where which while who whom why will with would you your yours yourself yourselves one two three new get got make made like want wants give gives need needs let's lets into onto them it's i'm don't can't won't isn't aren't also just really much many way ways thing things something someone somebody anything anyone every everyone tonight night nights please write create creates generate`.split(/\s+/))

/** Lowercase words of three letters or more, apostrophes kept, stop words dropped. */
export function words (text) {
  return String(text ?? '').toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9à-ÿ' ]+/g, ' ')
    .split(/\s+/)
    .map(w => w.replace(/^'+|'+$/g, '').replace(/'s$/, ''))
    .filter(w => w.length >= 3 && !STOP.has(w))
}

/** A light stem so "havens"/"haven", "feeding"/"feed", "ruled"/"rule" meet. */
export function stem (w) {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3)
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('es') && !w.endsWith('ses')) return w.slice(0, -2)
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1)
  return w
}

export const terms = text => words(text).map(stem)

/**
 * Split a text into passages of about `size` characters, on paragraph lines.
 * A paragraph longer than `max` is split on sentences. Each passage keeps its
 * position (`at`) so chosen passages can be put back in their written order.
 */
export function passages (text, { size = 700, max = 1400 } = {}) {
  const paras = String(text ?? '').split(/\n\s*\n|\n(?=#{1,6} |[-*•] |\d+[.)] )/).map(p => p.trim()).filter(Boolean)
  const pieces = []
  for (const p of paras) {
    if (p.length <= max) { pieces.push(p); continue }
    let cur = ''
    for (const s of p.split(/(?<=[.!?…])\s+/)) {
      if (cur && cur.length + s.length + 1 > size) { pieces.push(cur); cur = '' }
      cur = cur ? `${cur} ${s}` : s
    }
    if (cur) pieces.push(cur)
  }
  const out = []
  let cur = ''
  for (const p of pieces) {
    if (cur && cur.length + p.length + 2 > size) { out.push(cur); cur = '' }
    cur = cur ? `${cur}\n\n${p}` : p
  }
  if (cur) out.push(cur)
  return out.map((t, at) => ({ text: t, at }))
}

const statsCache = new WeakMap()

/** Each document's words, its title's words, and how many documents hold each word (cached per array). */
function corpus (docs) {
  const hit = statsCache.get(docs)
  if (hit) return hit
  // A caller that ranks the same texts many times can pass them pre-split (toks / htoks)
  const toks = docs.map(d => d.toks ?? terms(d.text))
  const heads = docs.map(d => d.htoks ?? new Set(terms(d.title ?? '')))
  const avg = toks.reduce((n, t) => n + t.length, 0) / (docs.length || 1) || 1
  const df = new Map()
  for (const t of toks) for (const w of new Set(t)) df.set(w, (df.get(w) ?? 0) + 1)
  const tfs = toks.map(t => {
    const tf = new Map()
    for (const w of t) tf.set(w, (tf.get(w) ?? 0) + 1)
    return tf
  })
  const stats = { toks, heads, avg, df, tfs }
  statsCache.set(docs, stats)
  return stats
}

/**
 * Score every document against the request with BM25.
 * docs: [{ text, title?, boost?, toks?, htoks? }]. A word of the request that is also in the
 * document's title counts as one more match (a passage under "Elysium: the Larkspur" is about the
 * Larkspur). `boost` (or opts.boost(doc)) multiplies the final score. The word counts are cached
 * per docs array, so ranking the same library again is quick.
 * Returns the scores in the same order as docs.
 */
export function bm25 (request, docs, { k1 = 1.4, b = 0.75, boost } = {}) {
  const q = [...new Set(terms(request))]
  if (!q.length || !docs.length) return docs.map(() => 0)
  const { toks, heads, avg, df, tfs } = corpus(docs)
  const N = docs.length
  const idf = new Map(q.map(w => { const n = df.get(w) ?? 0; return [w, Math.log(1 + (N - n + 0.5) / (n + 0.5))] }))
  return toks.map((t, i) => {
    let score = 0
    for (const w of q) {
      const f = tfs[i].get(w) ?? 0
      const inTitle = heads[i].has(w)
      if (!f && !inTitle) continue
      score += idf.get(w) * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * t.length / avg)) + (inTitle ? 1 : 0))
    }
    return score ? score * (docs[i].boost ?? 1) * (boost ? boost(docs[i]) : 1) : 0
  })
}

/** 4 when the request writes this entry's name as a whole phrase ("Mesmerize", "Ventrue"), else 1. */
export function nameBoost (request, name) {
  const norm = x => ` ${String(x ?? '').toLowerCase().replace(/\s*\(.*?\)\s*/g, ' ').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim()} `
  const n = norm(name)
  return n.trim().length >= 4 && norm(request).includes(n) ? 4 : 1
}

/**
 * The best passages for a request, within a budget.
 * items: [{ text, title?, key?, order?, boost?, name? }] (order: the written order to put them back in).
 * Takes up to `count` items scoring above zero, best first, while they fit in `maxChars`
 * (a passage that would overflow is skipped, not cut, unless it is the first and only one).
 * `skip`: keys already sent. `byName`: also boost items whose `name` the request writes out.
 * Returns them in written order, each with its score.
 */
export function pick (request, items, { count = 5, maxChars = 6000, minScore = 0.0001, skip = new Set(), byName = false } = {}) {
  const scores = bm25(request, items, byName ? { boost: it => nameBoost(request, it.name) } : {})
  const ranked = items.map((it, i) => ({ it, score: scores[i] })).filter(x => x.score >= minScore && !skip.has(x.it.key)).sort((a, b) => b.score - a.score)
  const chosen = []
  let used = 0
  for (const { it, score } of ranked) {
    if (chosen.length >= count) break
    const len = it.text.length + (it.title ? it.title.length + 4 : 0)
    if (used + len > maxChars) {
      if (!chosen.length && maxChars > 400) {
        chosen.push({ ...it, score, text: `${it.text.slice(0, maxChars - (it.title?.length ?? 0) - 6)}…` })
        used = maxChars
      }
      continue
    }
    chosen.push({ ...it, score })
    used += len
  }
  return chosen.sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
}

/** Text of an HTML string without the tags (pure: no DOM). */
export function stripHtml (html) {
  return String(html ?? '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(p|h\d|li|div|tr|blockquote)>|<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/ /g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ------------------------------------------------------- the memory, in lean

/**
 * The Chronicle Memory for one request.
 * sections: [{ title, text, always }] (enabled, non-empty, in written order).
 * lean: Always sections whole, then the paragraphs of the others that bear on
 * the request, up to `leanChars`, under their section titles, in written order,
 * then one line naming what else the memory covers.
 * full: everything, but whole sections only: Always first, then the rest in
 * order while they fit in `maxChars`; what didn't fit is named, never cut
 * mid-sentence. (Before 0.25.0 the joined text was cut from the end, so the
 * newest sections, usually the latest recaps, were the first to be lost.)
 */
export function composeMemory (sections, { request = '', mode = 'lean', leanChars = 12000, maxChars = 80000, skip = new Set(), followUp = false } = {}) {
  const live = sections.filter(s => String(s.text ?? '').trim())
  const block = s => `## ${s.title}\n${String(s.text).trim()}`
  const always = live.filter(s => s.always)
  const rest = live.filter(s => !s.always)
  const out = []
  let used = 0
  // A follow-up in a conversation that already has the Always sections (the Co-GM) gets only new passages
  if (!followUp) for (const s of always) { out.push(block(s)); used += block(s).length + 2 }

  if (followUp && (mode === 'full' || !String(request).trim())) return { text: '', sent: 0, of: live.length, mode, keys: [] }
  if (mode === 'full' || !String(request).trim()) {
    const left = []
    for (const s of rest) {
      const t = block(s)
      if (used + t.length + 2 <= maxChars) { out.push(t); used += t.length + 2 } else left.push(s.title)
    }
    if (left.length) out.push(`(Also in the Chronicle Memory, not sent this time for room: ${left.join('; ')}.)`)
    return { text: out.join('\n\n'), sent: live.length - left.length, of: live.length, mode: 'full', keys: [] }
  }

  const items = []
  rest.forEach((s, si) => {
    for (const p of passages(s.text)) items.push({ text: p.text, title: s.title, key: `mem:${s.title}:${p.at}`, order: si * 10000 + p.at, section: si })
  })
  const chosen = pick(request, items, { count: 40, maxChars: leanChars, skip })
  const bySection = new Map()
  for (const c of chosen) {
    if (!bySection.has(c.section)) bySection.set(c.section, [])
    bySection.get(c.section).push(c.text)
  }
  for (const [si, texts] of [...bySection.entries()].sort((a, b) => a[0] - b[0])) {
    const whole = passages(rest[si].text).length === texts.length
    out.push(`## ${rest[si].title}${whole ? '' : ' (the parts that bear on this request)'}\n${texts.join('\n\n')}`)
  }
  const unsent = rest.filter((s, si) => !bySection.has(si)).map(s => s.title)
  if (unsent.length && !followUp) out.push(`(The Chronicle Memory also covers, not sent because it doesn't bear on this request: ${unsent.join('; ')}. Don't invent facts that would contradict those topics.)`)
  return { text: out.join('\n\n'), sent: (followUp ? 0 : always.length) + bySection.size, of: live.length, mode: 'lean', keys: chosen.map(c => c.key) }
}
