/**
 * Scene Scout's rules, with no Foundry in them (tests/scout-rules-test.mjs): the order results are
 * shown in, reading the helper's streamed answer, the recent-search list, and the save queue's words.
 */

/** At or below this, the AI look says a picture isn't the place (0.11.0). */
export const AI_REJECT = 3

/** Nothing from the Avoid list first, then not turned down by the AI look, then the AI look's mark, then on-topic, then how on-topic, then the VtM night score. Negative: a comes first. */
export function rankCompare (a, b) {
  const va = a?.avoided ? 1 : 0
  const vb = b?.avoided ? 1 : 0
  if (va !== vb) return va - vb // a picture that seems to show something on the Avoid list sinks to the bottom
  const xa = a?.ai?.fit != null && a.ai.fit <= AI_REJECT ? 1 : 0
  const xb = b?.ai?.fit != null && b.ai.fit <= AI_REJECT ? 1 : 0
  if (xa !== xb) return xa - xb // the AI look said it isn't the place: down with the Avoid ones
  const fa = a?.ai?.fit ?? null
  const fb = b?.ai?.fit ?? null
  if (fa != null || fb != null) { // the AI look's mark leads; an unrated picture counts as middling
    const d = (fb ?? 5) - (fa ?? 5)
    if (d) return d
  }
  const ra = Number(a?.relevance ?? 0)
  const rb = Number(b?.relevance ?? 0)
  const oa = ra >= 0.5 ? 1 : 0
  const ob = rb >= 0.5 ? 1 : 0
  if (oa !== ob) return ob - oa
  if (ra !== rb) return rb - ra
  return Number(b?.score ?? 0) - Number(a?.score ?? 0)
}

/**
 * Put a newly scored picture where it belongs in an already ranked list (in place), so a card that
 * arrives late lands among its equals instead of at the bottom. A picture already in the list (same
 * id) is replaced. Returns the index it went to.
 */
export function insertRanked (list, c) {
  const old = list.findIndex(x => x.id === c.id)
  if (old >= 0) list.splice(old, 1)
  let i = list.findIndex(x => rankCompare(c, x) < 0)
  if (i < 0) i = list.length
  list.splice(i, 0, c)
  return i
}

/**
 * Split a growing text into whole lines of JSON. Returns { events, rest }: the events from the whole
 * lines, and the unfinished last line to keep for the next chunk.
 */
export function readLines (buffer) {
  const parts = String(buffer ?? '').split('\n')
  const rest = parts.pop() ?? ''
  const events = []
  for (const line of parts) {
    const t = line.trim()
    if (!t) continue
    try { events.push(JSON.parse(t)) } catch { /* a broken line is skipped */ }
  }
  return { events, rest }
}

/** The recent-search list with this search at the front (no repeats, ignoring case), at most `max`. */
export function pushRecent (list, query, max = 8) {
  const q = String(query ?? '').trim()
  if (!q) return [...(list ?? [])].slice(0, max)
  const rest = (list ?? []).filter(x => String(x).trim().toLowerCase() !== q.toLowerCase())
  return [q, ...rest].slice(0, max)
}

/**
 * Where a queued save goes. A batch never takes over the stage: "make it the backdrop" becomes
 * "add it to the Library" so five saves in a row don't flick the backdrop five times. Without Mind's
 * Theater, the Library choices fall back to a Foundry scene.
 */
export function saveTarget (saveTo, { batch = false, theater = true } = {}) {
  let to = saveTo || 'theater'
  if ((to === 'theater' || to === 'library') && !theater) to = 'scene'
  if (batch && to === 'theater') to = 'library'
  return to
}

/** The line the batch bar shows while the queue runs: "Saving 2 of 5…", or '' when idle. */
export function queueLine ({ done = 0, total = 0, running = false } = {}) {
  if (!running || !total) return ''
  return `Saving ${Math.min(done + 1, total)} of ${total}…`
}

/** Tags a saved picture gets in the Library: Scout, and the city. */
export function libraryTags (city) {
  const c = String(city ?? '').trim()
  return c ? ['Scout', c] : ['Scout']
}

/** The Avoid box as a list of phrases (commas, semicolons or new lines between them). */
export function avoidList (text) {
  const out = []
  for (const part of String(text ?? '').split(/[,;\n]+/)) {
    const p = part.replace(/\s+/g, ' ').trim().replace(/^[.\-\s]+|[.\-\s]+$/g, '').replace(/^(no|without|not any)\s+/i, '')
    if (p && !out.some(x => x.toLowerCase() === p.toLowerCase())) out.push(p)
  }
  return out.slice(0, 60)
}

/** The AI look's summary line: "The AI looked at 40 pictures: 12 fit well, 9 set aside." */
export function aiSummary (ratings) {
  const fits = Object.values(ratings ?? {}).map(r => Number(r?.fit)).filter(n => Number.isFinite(n))
  if (!fits.length) return ''
  const good = fits.filter(n => n >= 7).length
  const out = fits.filter(n => n <= AI_REJECT).length
  return `The AI looked at ${fits.length} picture${fits.length === 1 ? '' : 's'}: ${good} fit well, ${out} set aside.`
}

/**
 * 0.14.0 Auto upgrade: should a picture be checked (and touched up if it needs it) before it is saved?
 * `mode` is the autoUpgrade setting: 'off', 'needed' (small under 2K, blurry or watermarked) or 'under4k'
 * (also anything under 4K wide). Pictures an AI already made are 2K/4K and clean, so they are never checked.
 * Returns '' (save as it is) or the size to aim for: '2K' or '4K'.
 */
export function upgradeAim (c, mode) {
  if (!c || !mode || mode === 'off') return ''
  if (c.source === 'openrouter' || c.source === 'higgsfield') return ''
  return mode === 'under4k' ? '4K' : '2K'
}

/** The words on the card while it is being upgraded, from the helper's reasons ('small (850×478)', 'blurry', 'watermark'). */
export function upgradeLabel (reasons) {
  const r = (reasons ?? []).map(x => String(x).replace(/\s*\(.*\)$/, ''))
  return r.length ? `Touching it up first (${r.join(', ')})…` : 'Touching it up first…'
}

/**
 * 0.15.0 Send to Scout: the code behind the bookmark. On any web page it lists the pictures (the largest of each
 * srcset, og:image, links to image files, big CSS backgrounds), biggest first, and opens the helper's small
 * "Send to Scout" window with them (in the address's #part, so nothing leaves this PC until you press Send).
 */
export function sendToScoutCode (helper) {
  const H = String(helper || 'http://127.0.0.1:30777').replace(/\/+$/, '')
  return `(()=>{const H=${JSON.stringify(H)},S=new Set(),L=[],T=document.title||location.hostname;` +
    'const add=(u,t,w,h)=>{if(!u)return;try{u=new URL(u,location.href).href}catch(e){return}' +
    'if(!/^https?:/.test(u)||/\\.(svg|gif|ico)(\\?|$)/i.test(u)||S.has(u))return;S.add(u);L.push({url:u,title:String(t||"").trim().slice(0,80),w:w||0,h:h||0})};' +
    'const big=s=>{let b="",v=-1;String(s||"").split(",").forEach(p=>{const q=p.trim().split(/\\s+/);if(!q[0])return;const d=q[1]||"1x",n=parseFloat(d)*(/x$/.test(d)?1000:1)||0;if(n>=v){v=n;b=q[0]}});return b};' +
    'if(/^image\\//.test(document.contentType||""))add(location.href,T,0,0);' +
    'document.querySelectorAll("meta[property^=\'og:image\'],meta[name^=\'twitter:image\']").forEach(m=>add(m.content,T,0,0));' +
    'document.querySelectorAll("a[href]").forEach(a=>{if(/\\.(jpe?g|png|webp|avif)(\\?|#|$)/i.test(a.href))add(a.href,a.title||a.textContent,0,0)});' +
    'document.querySelectorAll("img").forEach(i=>{const w=i.naturalWidth,h=i.naturalHeight;if(w&&w<250&&!i.srcset)return;' +
    'add(big(i.getAttribute("srcset")||i.dataset.srcset)||i.dataset.full||i.dataset.large||i.dataset.original||i.currentSrc||i.src||i.dataset.src,i.alt||i.title||T,w,h)});' +
    'let n=0;for(const e of document.querySelectorAll("div,section,figure,header,a,span,li")){if(++n>4000)break;' +
    'if(e.offsetWidth<400||e.offsetHeight<220)continue;const m=/url\\(["\']?([^"\')]+)/.exec(getComputedStyle(e).backgroundImage||"");if(m)add(m[1],T,e.offsetWidth,e.offsetHeight)}' +
    'L.sort((a,b)=>b.w*b.h-a.w*a.h);' +
    'window.open(H+"/send#"+encodeURIComponent(JSON.stringify({page:location.href,title:T,items:L.slice(0,80)})),"scoutsend","width=780,height=660")})()'
}

/** The bookmark itself: a javascript: address made from sendToScoutCode. */
export const sendToScoutHref = helper => 'javascript:' + encodeURIComponent(sendToScoutCode(helper))

/** What arrived in the inbox that the list doesn't have yet (by id), newest first. */
export function inboxNew (list, arrived) {
  const have = new Set((list ?? []).map(c => c.id))
  const out = []
  for (const c of arrived ?? []) if (c?.id && !have.has(c.id)) { have.add(c.id); out.push(c) }
  return out.reverse()
}
