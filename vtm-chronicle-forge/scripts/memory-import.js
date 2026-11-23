/**
 * VtM Chronicle Suite — Forge: importing into (and exporting from) the Chronicle Memory.
 *
 * Pure text handling, so it can be tested without Foundry: pasted text or a file's text goes in,
 * a list of { title, text, always? } sections comes out. The Memory editor (memory.js) shows the
 * list as a preview, matches each title against the sections already there and writes them.
 *
 * Accepted: Markdown or plain text (split at headings), JSON (an array of { title, text } or an
 * object of title → text, or the { sections: [...] } this module exports), HTML (its headings
 * become Markdown headings first) and PDF (read by attachments.js before it gets here).
 */

/** "**Places**" → "Places"; trims stray Markdown emphasis and a trailing colon. */
export function cleanTitle (title) {
  return String(title ?? '')
    .replace(/^[\s*_`#]+|[\s*_`:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** File name without its extension, as a section title. */
export function titleFromFileName (name) {
  return cleanTitle(String(name ?? '').replace(/\.[^./\\]+$/, '').replace(/[_]+/g, ' ')) || 'Imported notes'
}

/** Case- and punctuation-insensitive key for matching an imported title to an existing section. */
export const titleKey = title => cleanTitle(title).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * Markdown or plain text → sections, cut at the headings.
 * It cuts at the shallowest heading level used; deeper headings stay inside their section.
 * A document with a single title heading over several sub-headings ("# Las Vegas by Night" then
 * "## Places", "## Key people") is cut at the sub-headings, and its title and any intro become
 * their own section only when there is text under them.
 * Headings inside ``` code fences are ignored. With no headings, the whole text is one section.
 */
export function splitByHeadings (text, fallbackTitle = 'Imported notes') {
  const lines = String(text ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/\r\n?/g, '\n').split('\n')
  const heads = []
  let fence = false
  lines.forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence
    if (fence) return
    const m = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (m && cleanTitle(m[2])) heads.push({ i, level: m[1].length, title: cleanTitle(m[2]) })
  })
  const whole = lines.join('\n').trim()
  if (!heads.length) return whole ? [{ title: fallbackTitle, text: whole }] : []

  let level = Math.min(...heads.map(h => h.level))
  let docTitle = ''
  if (heads.filter(h => h.level === level).length === 1) {
    const deeper = heads.filter(h => h.level > level)
    const next = deeper.length ? Math.min(...deeper.map(h => h.level)) : 0
    if (next && deeper.filter(h => h.level === next).length >= 2) {
      docTitle = heads.find(h => h.level === level).title
      level = next
    }
  }
  const cuts = heads.filter(h => h.level === level)
  const out = []
  // Anything above the first cut: an intro (minus the document's own title line)
  const intro = lines.slice(0, cuts[0].i)
    .filter(l => !(docTitle && /^ {0,3}#{1,6}\s+/.test(l) && cleanTitle(l.replace(/^ {0,3}#{1,6}\s+/, '')) === docTitle))
    .join('\n').trim()
  if (intro) out.push({ title: docTitle || fallbackTitle, text: intro })
  cuts.forEach((h, n) => {
    const end = n + 1 < cuts.length ? cuts[n + 1].i : lines.length
    const body = lines.slice(h.i + 1, end).join('\n').trim()
    out.push({ title: h.title, text: body })
  })
  return out
}

/** JSON → sections, or null when it isn't a shape we know. */
export function sectionsFromJson (data, fallbackTitle = 'Imported notes') {
  const list = Array.isArray(data) ? data
    : Array.isArray(data?.sections) ? data.sections
      : Array.isArray(data?.pages) ? data.pages
        : null
  const str = v => typeof v === 'string' ? v : (v && typeof v === 'object' ? (v.markdown ?? v.content ?? '') : '')
  if (list) {
    const out = list.map((s, i) => {
      if (typeof s === 'string') return { title: `${fallbackTitle} ${i + 1}`, text: s.trim() }
      const item = { title: cleanTitle(s?.title ?? s?.name ?? '') || `${fallbackTitle} ${i + 1}`, text: str(s?.text ?? s?.content ?? s?.markdown ?? s?.body).trim() }
      if (typeof s?.always === 'boolean') item.always = s.always
      if (typeof s?.enabled === 'boolean') item.enabled = s.enabled
      return item
    })
    return out.length ? out : null
  }
  if (data && typeof data === 'object') {
    const out = Object.entries(data).filter(([, v]) => typeof v === 'string').map(([k, v]) => ({ title: cleanTitle(k) || fallbackTitle, text: v.trim() }))
    return out.length ? out : null
  }
  return null
}

/** HTML → Markdown-ish text, keeping headings as "#" lines so they can be split. Needs a DOM. */
export function htmlToText (html) {
  const marked = String(html ?? '')
    .replace(/<h([1-6])[^>]*>/gi, (_, n) => `\n\n${'#'.repeat(Number(n))} `)
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|li|ul|ol|blockquote|tr)>|<br\s*\/?>/gi, '\n')
  const el = document.createElement('div')
  el.innerHTML = marked
  return (el.textContent ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * One source (pasted text or a file's text) → sections.
 * kind: 'json' | 'html' | 'text'. split: false keeps the whole thing as one section.
 */
export function parseImport (text, { kind = 'text', name = '', split = true } = {}) {
  const fallback = name ? titleFromFileName(name) : 'Imported notes'
  const raw = String(text ?? '')
  if (kind === 'json' || (kind === 'text' && /^\s*[[{]/.test(raw))) {
    try {
      const fromJson = sectionsFromJson(JSON.parse(raw), fallback)
      if (fromJson) return fromJson.filter(s => s.title || s.text)
    } catch (err) {
      if (kind === 'json') throw new Error(`not valid JSON (${err.message})`)
    }
  }
  const body = kind === 'html' ? htmlToText(raw) : raw
  if (!split) return body.trim() ? [{ title: fallback, text: body.trim() }] : []
  return splitByHeadings(body, fallback)
}

/** What kind of file this is, by its name. */
export function importKind (name = '') {
  const n = String(name).toLowerCase()
  if (n.endsWith('.json')) return 'json'
  if (n.endsWith('.html') || n.endsWith('.htm')) return 'html'
  if (n.endsWith('.pdf')) return 'pdf'
  return 'text'
}

/** Sections → one Markdown file that this importer reads back (a section's own "#" headings move down a level so only section titles use "#") ("# Title" per section). */
export function sectionsToMarkdown (sections, heading = 'Chronicle Memory') {
  const bump = text => String(text ?? '').replace(/^( {0,3})(#{1,5})(\s)/gm, '$1#$2$3')
  return [`<!-- ${heading}, exported ${new Date().toISOString().slice(0, 10)}. Each "# " heading is one section. -->`,
    ...sections.map(s => `# ${s.title}\n\n${bump(s.text).trim()}\n`)].join('\n\n')
}
