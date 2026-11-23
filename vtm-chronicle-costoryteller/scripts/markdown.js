/**
 * VtM Chronicle Suite — Co-Storyteller: a small, safe markdown renderer (pure logic)
 *
 * Everything is escaped first, then a handful of shapes are turned into HTML:
 * paragraphs, "- " and "1. " lists, "### " headings, **bold**, *italic*,
 * `code`, and "> " read-aloud lines, which become a boxed passage with a
 * "Send to chat" button (that only opens a card; nothing is sent from here).
 */

export const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

function inline (s) {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_([^_\n]+)_(?!\w)/g, '$1<em>$2</em>')
}

/**
 * Markdown-ish text to HTML. `readAloud` gets each read-aloud passage's index so the caller can add its own
 * button; the passages come back in `out.passages`.
 */
export function renderMarkdown (text, { readAloudButton = '' } = {}) {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n')
  const html = []
  const passages = []
  let para = []
  let listType = ''
  let listItems = []
  let quote = []
  const flushPara = () => { if (para.length) html.push(`<p>${para.map(inline).join('<br>')}</p>`); para = [] }
  const flushList = () => { if (listItems.length) html.push(`<${listType}>${listItems.map(i => `<li>${inline(i)}</li>`).join('')}</${listType}>`); listItems = []; listType = '' }
  const flushQuote = () => {
    if (!quote.length) return
    const i = passages.length
    passages.push(quote.join('\n'))
    html.push(`<blockquote class="vtm-cost-readaloud" data-passage="${i}">${quote.map(inline).join('<br>')}${readAloudButton ? readAloudButton.replace('{i}', String(i)) : ''}</blockquote>`)
    quote = []
  }
  const flushAll = () => { flushPara(); flushList(); flushQuote() }
  for (const raw of lines) {
    const line = raw.trimEnd()
    const q = /^\s*>\s?(.*)$/.exec(line)
    if (q) { flushPara(); flushList(); quote.push(q[1]); continue }
    flushQuote()
    if (!line.trim()) { flushPara(); flushList(); continue }
    const h = /^\s*(#{1,4})\s+(.*)$/.exec(line)
    if (h) { flushAll(); html.push(`<h4>${inline(h[2])}</h4>`); continue }
    const ul = /^\s*[-*•]\s+(.*)$/.exec(line)
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (ul || ol) {
      flushPara()
      const type = ul ? 'ul' : 'ol'
      if (listType && listType !== type) flushList()
      listType = type
      listItems.push((ul ?? ol)[1])
      continue
    }
    if (/^\s*(---|\*\*\*)\s*$/.test(line)) { flushAll(); html.push('<hr>'); continue }
    flushList()
    para.push(line.trim())
  }
  flushAll()
  return { html: html.join(''), passages }
}
