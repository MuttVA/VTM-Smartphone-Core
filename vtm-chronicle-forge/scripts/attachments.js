/**
 * VtM Chronicle Suite — Forge: reference attachments
 *
 * Lets any request carry a Storyteller-supplied PDF, text file or image as
 * extra material for the AI to read, alongside the Chronicle Memory. A PDF or
 * text file becomes plain reference text; its content is extracted client-side
 * using Foundry's OWN bundled pdf.js (the same copy Foundry uses for PDF
 * journal pages, served at scripts/pdfjs) — so this ships no extra library and
 * works with every AI service.
 *
 * An image is sent as an image content part instead of text, which only helps
 * if the connected model actually accepts images (most current chat models
 * do; whether the specific OpenAI-compatible router passes them through is
 * for the Storyteller to find out — the preview marks images so it's obvious
 * which attachments need that).
 */

const MAX_CHARS = 24000 // per text/PDF attachment — keeps one file from crowding out the memory and the request itself
const MAX_IMAGE_EDGE = 1280 // px, long edge — keeps the base64 payload (and token cost) reasonable

// .json covers a Foundry actor's own "Export Data" file — a raw document dump (name, system data,
// items, but also plenty of noise: ids, ownership, sort keys, effects). It's read as plain text like
// any other text file; the system prompts that use attachments already tell the AI to mine an export
// for substance and ignore the internals rather than reproduce them (see e.g. prompts-charsum.js).
const TEXT_EXT = ['.txt', '.md', '.markdown', '.json']
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.webp', '.gif']

/** 'pdf' | 'text' | 'image' | '' (not something the Forge can read) from a File's name/type. */
export function attachmentKind (file) {
  const name = String(file?.name ?? '').toLowerCase()
  if (name.endsWith('.pdf')) return 'pdf'
  if (TEXT_EXT.some(e => name.endsWith(e))) return 'text'
  if (IMAGE_EXT.some(e => name.endsWith(e)) || String(file?.type ?? '').startsWith('image/')) return 'image'
  return ''
}

function clipText (a) {
  if (a.text.length <= MAX_CHARS) return a
  return { ...a, text: a.text.slice(0, MAX_CHARS), truncated: true }
}

let pdfjsPromise = null

/** Foundry's own bundled pdf.js (it serves this for PDF-type journal pages). Loaded once, lazily. */
function pdfjs () {
  return (pdfjsPromise ??= import('/scripts/pdfjs/build/pdf.mjs').then(lib => {
    lib.GlobalWorkerOptions.workerSrc = '/scripts/pdfjs/build/pdf.worker.mjs'
    return lib
  }))
}

/** All the text in a PDF file, page by page. Only call in Foundry (needs the browser + pdf.js). */
export async function pdfText (file) {
  const lib = await pdfjs()
  const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise
  const pages = []
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent()
    pages.push(content.items.map(it => it.str).join(' '))
  }
  return pages.join('\n\n').replace(/[ \t]+/g, ' ').trim()
}

/** A File -> a base64 data: URL, downscaled so its long edge is at most MAX_IMAGE_EDGE. Needs the browser (canvas). */
export async function imageDataUrl (file) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height))
  const w = Math.max(1, Math.round(bitmap.width * scale))
  const h = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d').drawImage(bitmap, 0, 0, w, h)
  bitmap.close?.()
  return canvas.toDataURL('image/jpeg', 0.85)
}

/** Read one File into an attachment record: { name, kind, text?, truncated?, dataUrl?, error? }. */
export async function readAttachment (file) {
  const kind = attachmentKind(file)
  if (!kind) return { name: file.name, kind: '', error: `"${file.name}" isn't a PDF, text, JSON or image file the Forge can read.` }
  try {
    if (kind === 'pdf') {
      const text = await pdfText(file)
      if (!text) return { name: file.name, kind, text: '', error: `No readable text was found in "${file.name}" — it may be a scanned or image-only PDF.` }
      return clipText({ name: file.name, kind, text })
    }
    if (kind === 'text') return clipText({ name: file.name, kind, text: await file.text() })
    // 0.42.0: the original file rides along (not enumerable, so it never ends up in saved state) so an
    // attached image can become the character's portrait at full size (portrait.js)
    return Object.defineProperty({ name: file.name, kind, dataUrl: await imageDataUrl(file) }, 'file', { value: file, enumerable: false })
  } catch (err) {
    return { name: file.name, kind, error: `Couldn't read "${file.name}": ${err.message}` }
  }
}

/** The text/PDF attachments, as one block to append to the request. */
export function attachmentsText (attachments) {
  const texts = (attachments ?? []).filter(a => (a.kind === 'pdf' || a.kind === 'text') && a.text)
  if (!texts.length) return ''
  return texts.map(a => `REFERENCE MATERIAL (uploaded: ${a.name}${a.truncated ? ', truncated' : ''})\n${a.text}`).join('\n\n')
}

/** The image attachments as OpenAI-style content parts. */
export function attachmentsImageParts (attachments) {
  return (attachments ?? []).filter(a => a.kind === 'image' && a.dataUrl).map(a => ({ type: 'image_url', image_url: { url: a.dataUrl } }))
}

/**
 * A chat user message's `content`: the request text with any text/PDF
 * attachments appended, as a plain string — or, if there are images, a
 * content-parts array (text part first, then the images), the shape an
 * OpenAI-compatible vision request expects.
 */
export function withAttachments (text, attachments) {
  const full = [text, attachmentsText(attachments)].filter(Boolean).join('\n\n')
  const images = attachmentsImageParts(attachments)
  return images.length ? [{ type: 'text', text: full }, ...images] : full
}
