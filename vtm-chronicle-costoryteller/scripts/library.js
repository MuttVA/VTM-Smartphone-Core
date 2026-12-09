/**
 * VtM Chronicle Suite — Co-Storyteller: the reference library ("read & remember")
 *
 * The Storyteller drops in a PDF, a text, markdown or JSON file, or an image.
 * It is read with the Forge's own reader (Foundry's bundled pdf.js), kept whole
 * in the Library journal, and the model reads it once to remember it: a digest
 * of what a Storyteller would need from it, and keywords. Every conversation is
 * told what the library holds; search_library finds the passages themselves.
 * An image is saved to the world's files, the model describes it (a vision
 * model is needed for that), and the description is what is remembered.
 */

import { pdfText, imageDataUrl, attachmentKind, extractJson, pick, passages, chronicleCity } from './forge-bridge.js'
import { callModel } from './model.js'
import { addLibraryItem, updateLibraryItem, listLibrary, MODULE_ID } from './store.js'

const MAX_TEXT = 400000 // a whole sourcebook chapter, not a whole 300-page book
const CHUNK = 22000
const MAX_CHUNKS = 14

const REMEMBER_SYSTEM = city => `You read reference material for the Storyteller of a Vampire: The Masquerade 5th Edition chronicle set in ${city}, and remember what matters. Reply with one JSON object only.`

const rememberAsk = (name, text, part = '') => `Read this reference material${part} and write what the Storyteller needs to remember from it: the people (names, clans, roles, wants), places, organizations, events and dates, rules or mechanics it adds or changes, hooks, and anything that conflicts with standard V5. Dense notes, not prose: keep every name. Use your own words, never long quotes.

Reply as: {"digest": "the notes, 150 to 450 words, using \\n- for points", "keywords": ["up to 16 names and terms someone would search for"]}

MATERIAL: ${name}
${text}`

const combineAsk = (name, notes) => `These are your notes on the parts of one reference, "${name}". Merge them into one set of notes the Storyteller needs to remember: keep every name, drop repeats, 250 to 600 words, using \\n- for points.

Reply as: {"digest": "…", "keywords": ["up to 20 names and terms"]}

${notes.map((n, i) => `PART ${i + 1}\n${n}`).join('\n\n')}`

async function rememberText (name, text, { onStep, signal } = {}) {
  const city = chronicleCity()
  const ask = async content => {
    const r = await callModel([{ role: 'system', content: REMEMBER_SYSTEM(city) }, { role: 'user', content }], { json: true, temperature: 0.3, signal, area: 'background.library' })
    const o = extractJson(r.content)
    return { digest: String(o.digest ?? '').trim(), keywords: (Array.isArray(o.keywords) ? o.keywords : []).map(String).slice(0, 20) }
  }
  if (text.length <= CHUNK) {
    onStep?.('Reading it…')
    return ask(rememberAsk(name, text))
  }
  const parts = []
  for (let at = 0; at < text.length && parts.length < MAX_CHUNKS; at += CHUNK) parts.push(text.slice(at, at + CHUNK))
  const notes = []
  const keys = new Set()
  for (let i = 0; i < parts.length; i++) {
    onStep?.(`Reading part ${i + 1} of ${parts.length}…`)
    const got = await ask(rememberAsk(name, parts[i], ` (part ${i + 1} of ${parts.length})`))
    notes.push(got.digest)
    got.keywords.forEach(k => keys.add(k))
  }
  onStep?.('Putting the parts together…')
  const all = await ask(combineAsk(name, notes))
  return { digest: all.digest || notes.join('\n'), keywords: [...new Set([...all.keywords, ...keys])].slice(0, 24) }
}

async function describeImage (name, dataUrl, { signal } = {}) {
  const content = [
    { type: 'text', text: `This image ("${name}") is reference material for a Vampire: The Masquerade chronicle set in ${chronicleCity()}: a map, a handout, a portrait, a location photo or a note. Describe what it shows that a Storyteller would use: every readable word, the layout of a map with its labels, a person's look and the mood, the details a player would notice. Then give keywords.\n\nReply as: {"digest": "the description, 80 to 300 words", "keywords": ["up to 12"]}` },
    { type: 'image_url', image_url: { url: dataUrl } }
  ]
  const r = await callModel([{ role: 'system', content: REMEMBER_SYSTEM(chronicleCity()) }, { role: 'user', content }], { json: true, temperature: 0.3, signal, area: 'background.library' })
  const o = extractJson(r.content)
  return { digest: String(o.digest ?? '').trim(), keywords: (Array.isArray(o.keywords) ? o.keywords : []).map(String).slice(0, 12) }
}

/** Save an image file into the world's folder, so the library can show it again. Returns its path ('' if it couldn't). */
async function saveImage (file) {
  try {
    const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker
    const dir = `worlds/${game.world.id}/costoryteller`
    await FP.createDirectory('data', dir).catch(() => {})
    const safe = `${Date.now().toString(36)}-${file.name.replace(/[^\w.-]+/g, '_')}`
    const res = await FP.upload('data', dir, new File([file], safe, { type: file.type }), {}, { notify: false })
    return res?.path ?? `${dir}/${safe}`
  } catch (err) {
    console.warn(`${MODULE_ID} | couldn't save the image`, err)
    return ''
  }
}

/**
 * Read one file into the library and remember it. Returns { id, name, error? }. With remember false it is only
 * kept (the Storyteller can press Remember later, e.g. when the connection is down).
 */
export async function addFile (file, { remember = true, onStep, signal } = {}) {
  const kind = attachmentKind(file)
  if (!kind) return { name: file.name, error: `"${file.name}" isn't a PDF, text, markdown, JSON or image file.` }
  onStep?.(`Opening ${file.name}…`)
  if (kind === 'image') {
    const dataUrl = await imageDataUrl(file)
    const img = await saveImage(file)
    const id = await addLibraryItem({ name: file.name, kind, text: '', img })
    if (remember) {
      try {
        onStep?.('Looking at it…')
        const got = await describeImage(file.name, dataUrl, { signal })
        await updateLibraryItem(id, { ...got, text: got.digest })
      } catch (err) {
        return { id, name: file.name, error: `Kept, but not remembered: ${err.message} (describing an image needs a vision model).` }
      }
    }
    return { id, name: file.name }
  }
  let text = kind === 'pdf' ? await pdfText(file) : await file.text()
  if (!String(text).trim()) return { name: file.name, error: `No readable text was found in "${file.name}" (a scanned PDF has none).` }
  const cut = text.length > MAX_TEXT
  if (cut) text = text.slice(0, MAX_TEXT)
  const id = await addLibraryItem({ name: file.name, kind, text })
  if (remember) {
    try {
      const got = await rememberText(file.name, text, { onStep, signal })
      await updateLibraryItem(id, got)
    } catch (err) {
      return { id, name: file.name, error: `Kept, but not remembered: ${err.message}` }
    }
  }
  return { id, name: file.name, note: cut ? `Only the first ${MAX_TEXT.toLocaleString()} characters were kept.` : '' }
}

/** Read an item again and remember it (a new digest replaces the old one). */
export async function rememberItem (id, { onStep, signal } = {}) {
  const item = listLibrary({ withText: true }).find(i => i.id === id)
  if (!item) throw new Error('That item is gone.')
  if (item.kind === 'image') {
    if (!item.img) throw new Error('The image file was not saved, so it can\'t be looked at again. Add it again.')
    const blob = await (await fetch(item.img)).blob()
    const got = await describeImage(item.name, await imageDataUrl(blob), { signal })
    return updateLibraryItem(id, { ...got, text: got.digest })
  }
  const got = await rememberText(item.name, item.text, { onStep, signal })
  return updateLibraryItem(id, got)
}

/** What every conversation is told the library holds (titles and the start of each digest), at most `max` characters. */
export function libraryIndex (max = 3500) {
  const items = listLibrary().filter(i => i.on)
  if (!items.length) return ''
  const per = Math.max(160, Math.floor(max / items.length) - 40)
  const lines = items.map(i => {
    const d = i.digest.replace(/\s+/g, ' ').trim()
    return `- ${i.name}${i.kind === 'image' ? ' (image)' : ''}: ${d ? (d.length > per ? `${d.slice(0, per - 1)}…` : d) : '(kept, not yet read)'}`
  })
  let out = ''
  for (const l of lines) { if (out.length + l.length + 1 > max) break; out += `${l}\n` }
  return out.trim()
}

/** Passages of the library that bear on a query: the digests and the full texts. */
export function searchLibrary (query, { count = 6, maxChars = 7000 } = {}) {
  const items = []
  let order = 0
  for (const it of listLibrary({ withText: true }).filter(i => i.on)) {
    if (it.digest) items.push({ text: it.digest, title: `${it.name} (what you remembered)`, key: `lib:${it.id}:d`, order: order++ })
    if (it.kind !== 'image') for (const p of passages(it.text)) items.push({ text: p.text, title: it.name, key: `lib:${it.id}:${p.at}`, order: order++ })
  }
  const chosen = pick(query, items, { count, maxChars })
  return chosen.length ? chosen.map(c => `### ${c.title}\n${c.text}`).join('\n\n') : 'Nothing in the reference library bears on that.'
}
