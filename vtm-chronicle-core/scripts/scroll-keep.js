/**
 * Scroll keeper: the suite's windows keep their place when they redraw.
 *
 * Most of the suite's windows redraw by replacing their HTML. For a moment the scrolling box is empty, the browser throws its scroll
 * position away, and the list jumps back to the top after a click (deleting a scene, ticking a box, saving...). This fixes it for every
 * window in the suite at once, without touching each one:
 *
 *   - It notes where each scrolling box in a suite window was scrolled to (any element that scrolls, on any scroll).
 *   - When a box jumps up right after its contents were redrawn, and nobody scrolled it on purpose (you with the wheel, scrollbar,
 *     keys or touch, or the window's own code setting scrollTop or calling scrollTo or scrollIntoView), it is put back where it was.
 *     A jump like that is the browser clamping an emptied box, which never goes through those.
 *   - When a box is thrown away and drawn again as a new element (same window, same kind of box, same view), the new one starts
 *     where the old one was.
 *   - A different view in the same box (another tab, another conversation) is left at its own start.
 *
 * Only the suite's own windows are touched (ids and classes starting vtm / minds-theater / mt- / nf-), never Foundry's own sidebar,
 * chat or sheets. A box that should start at the top after a redraw can say so with the attribute data-scroll-reset, and code can
 * call api.scroll.forget(el) after scrolling a box to the top on purpose.
 */

const SCOPE = '[id^="vtm"], [class*="vtm"], [id^="minds-theater"], [class*="minds-theater"], [id^="mt-"], [id^="nf-"], [class*=" nf-"], [class^="nf-"]'
const INTENT_MS = 450 // a scroll this soon after your own wheel / scrollbar / key is yours
const CLAMP_MS = 1500 // a jump this soon after a redraw inside the box is the redraw's
const PENDING_MS = 3000 // a thrown-away box's place is kept this long for its replacement
const STATE = /^(is-|has-)|^(on|off|active|open|opened|shut|closed|sel|selected|hover|focus|focused|busy|loading|dragging|dragover|collapsed|expanded|hidden|show|shown|in|out|minimized|empty|disabled|checked|current|now|live|dirty|sv-over|sv-dragging|sc-busy)$/
const DATA = ['data-block', 'data-tab', 'data-pane', 'data-view', 'data-app', 'data-screen', 'data-page', 'data-mode', 'data-list']
const NAV_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '])

/** What kind of element this is, without the parts that change with its state: tag, id, steady classes, a few view attributes. */
export function sigOf (el) {
  if (!el || el.nodeType !== 1) return ''
  const classes = [...el.classList].filter(c => !STATE.test(c)).sort().join('.')
  const data = DATA.map(a => (el.hasAttribute(a) ? `[${a}=${el.getAttribute(a)}]` : '')).join('')
  return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${classes ? `.${classes}` : ''}${data}`
}

/** What the box is showing: the kind of its first child and grandchild (another tab or another conversation reads differently). */
export function contentSig (el) {
  const a = el?.firstElementChild
  return a ? `${sigOf(a)}>${sigOf(a.firstElementChild)}` : ''
}

/** Where to find the box again: the nearest ancestor with an id, the box's kind, and which one of that kind it is in there. */
export function keyOf (el) {
  const root = el.parentElement?.closest('[id]') ?? null
  const sig = sigOf(el)
  const tag = el.tagName.toLowerCase()
  const same = root ? [...root.querySelectorAll(tag)].filter(x => sigOf(x) === sig) : [el]
  return { rootId: root?.id ?? '', sig, tag, index: Math.max(0, same.indexOf(el)) }
}

const now = () => performance.now()
const tracked = new Map() // box -> { top, left, content, key, keyAt }
const lastMut = new WeakMap() // box -> time its contents last changed
const intent = new WeakMap() // box -> time you last scrolled it yourself
const pending = [] // { key, top, left, content, t }: boxes thrown away, waiting for their replacement
const wants = new Map() // box -> { top, t }: code asked for a place the box couldn't reach yet (its contents weren't drawn yet)
let installed = false

/** Inside one of the suite's windows? (The page itself doesn't count: Core puts vtmc-ui on <body>.) */
const inScope = el => {
  for (let x = el; x && x.nodeType === 1 && x !== x.ownerDocument.body && x !== x.ownerDocument.documentElement; x = x.parentElement) if (x.matches(SCOPE)) return true
  return false
}

function record (el) {
  const t = now()
  let rec = tracked.get(el)
  if (!rec) { rec = {}; tracked.set(el, rec) }
  rec.top = el.scrollTop
  rec.left = el.scrollLeft
  rec.content = contentSig(el)
  if (!rec.key || t - (rec.keyAt ?? 0) > 1000) { rec.key = keyOf(el); rec.keyAt = t }
}

/** Put a box back where it was: now, and once or twice more as the redraw settles. */
function restore (el, top, left) {
  let tries = 0
  const go = () => {
    if (!el.isConnected) return
    el.scrollTop = top
    el.scrollLeft = left
    const rec = tracked.get(el)
    if (rec) { rec.top = el.scrollTop; rec.left = el.scrollLeft }
    if (Math.abs(el.scrollTop - top) > 2 && ++tries < 2) requestAnimationFrame(go)
  }
  go()
}

function onScroll (ev) {
  const el = ev.target
  if (!(el instanceof Element) || !inScope(el)) return
  const rec = tracked.get(el)
  const t = now()
  if (rec && el.scrollTop < rec.top - 2 && !el.hasAttribute('data-scroll-reset') &&
      t - (lastMut.get(el) ?? -1e9) < CLAMP_MS && t - (intent.get(el) ?? -1e9) > INTENT_MS &&
      contentSig(el) === rec.content) {
    restore(el, rec.top, rec.left) // the redraw threw the place away: put it back
    return
  }
  record(el)
}

/** You scrolled (wheel, touch, keys): every box around what you're pointing at counts as scrolled by you. */
function markIntent (start) {
  const t = now()
  for (let el = start; el && el !== document.documentElement; el = el.parentElement) intent.set(el, t)
}

function onMutations (records) {
  const t = now()
  if (wants.size) {
    for (const [el, w] of wants) {
      if (!el.isConnected || t - w.t > CLAMP_MS) { wants.delete(el); continue }
      if (records.some(r => el === r.target || el.contains(r.target))) {
        requestAnimationFrame(() => {
          const still = wants.get(el)
          if (still !== w || !el.isConnected) return
          restore(el, w.top, el.scrollLeft)
          if (el.scrollTop >= w.top - 2) wants.delete(el)
        })
      }
    }
  }
  if (tracked.size) {
    for (const r of records) {
      const target = r.target
      for (const [el, rec] of tracked) {
        if (!el.isConnected) {
          tracked.delete(el)
          if (rec.top > 0 || rec.left > 0) pending.push({ key: rec.key ?? keyOf(el), top: rec.top, left: rec.left, content: rec.content, t })
        } else if (el === target || el.contains(target)) lastMut.set(el, t)
      }
    }
  }
  if (pending.length) requestAnimationFrame(findReplacements)
}

/** Boxes drawn again as new elements: start them where the old ones were. */
function findReplacements () {
  const t = now()
  for (let i = pending.length - 1; i >= 0; i--) {
    const p = pending[i]
    if (t - p.t > PENDING_MS) { pending.splice(i, 1); continue }
    const root = p.key.rootId ? document.getElementById(p.key.rootId) : document.body
    if (!root) continue
    const same = [...root.querySelectorAll(p.key.tag)].filter(x => sigOf(x) === p.key.sig)
    const el = same[p.key.index]
    if (!el || tracked.has(el) || !inScope(el)) continue
    pending.splice(i, 1)
    if (contentSig(el) !== p.content || el.hasAttribute('data-scroll-reset')) continue
    if (el.scrollTop === 0 && el.scrollLeft === 0) restore(el, p.top, p.left)
    record(el)
  }
}

/** Forget a box's place (after scrolling it to the top on purpose). */
export function forget (el) {
  tracked.delete(el)
  for (let i = pending.length - 1; i >= 0; i--) if (pending[i].key?.sig === sigOf(el)) pending.splice(i, 1)
}

/** Scrolling done by code counts as on purpose: wrap the ways code scrolls a box (a browser clamp goes through none of them). */
function patchScrolling () {
  const P = Element.prototype
  const mark = el => { try { intent.set(el, now()) } catch { /* not an element */ } }
  for (const prop of ['scrollTop', 'scrollLeft']) {
    const d = Object.getOwnPropertyDescriptor(P, prop)
    if (!d?.set || d.set.__vtmKeep) continue
    const set = function (v) {
      mark(this)
      const out = d.set.call(this, v)
      // a window putting its own place back before its contents are in: try again once they are
      if (prop === 'scrollTop' && Number(v) > 0 && inScope(this) && this.scrollTop < Number(v) - 2) wants.set(this, { top: Number(v), t: now() })
      else if (prop === 'scrollTop') wants.delete(this)
      return out
    }
    set.__vtmKeep = true
    Object.defineProperty(P, prop, { ...d, set })
  }
  for (const fn of ['scrollTo', 'scroll', 'scrollBy']) {
    const orig = P[fn]
    if (typeof orig !== 'function' || orig.__vtmKeep) continue
    const wrapped = function (...a) { mark(this); return orig.apply(this, a) }
    wrapped.__vtmKeep = true
    P[fn] = wrapped
  }
  // these scroll every box around the element
  for (const fn of ['scrollIntoView', 'scrollIntoViewIfNeeded']) {
    const orig = P[fn]
    if (typeof orig !== 'function' || orig.__vtmKeep) continue
    const wrapped = function (...a) { markIntent(this.parentElement); return orig.apply(this, a) }
    wrapped.__vtmKeep = true
    P[fn] = wrapped
  }
}

/** Start keeping places (once). */
export function installScrollKeeper (doc = document) {
  if (installed || !doc?.body) return
  installed = true
  patchScrolling()
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true })
  doc.addEventListener('wheel', ev => markIntent(ev.target), { capture: true, passive: true })
  doc.addEventListener('touchmove', ev => markIntent(ev.target), { capture: true, passive: true })
  doc.addEventListener('keydown', ev => { if (NAV_KEYS.has(ev.key)) markIntent(doc.activeElement) }, { capture: true, passive: true })
  // the scrollbar: a press on the box itself (not on something inside it)
  doc.addEventListener('pointerdown', ev => { if (ev.target instanceof Element && ev.target.scrollHeight > ev.target.clientHeight) intent.set(ev.target, now()) }, { capture: true, passive: true })
  new MutationObserver(onMutations).observe(doc.body, { childList: true, subtree: true })
}
