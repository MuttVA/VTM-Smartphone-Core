/**
 * Dead Drop 0.3: the encrypted chat. Each mission has one chat inside Dead Drop (not in Messages):
 * the SPC's pitch, everyone it went to, and the crew once they're in. When the mission ends (paid,
 * blown, called off or gone cold) the chat deletes itself, for everyone, at once.
 */

import { MODULE_ID, chatOf, chatMembers, chatOpen, request, appName, actorName, faceOf, findAddress } from './store.js'
import { pinnedAddress, hasSpot, money, payLine } from './rules.js'
import { miniMapHtml } from './minimap.js'
import { esc, mugshot } from './player-view.js'

// ---- read marks (per user, this browser)
const READ_KEY = () => `${MODULE_ID}.read.${game.user?.id ?? 'x'}`
function readMarks () { try { return JSON.parse(localStorage.getItem(READ_KEY()) ?? '{}') ?? {} } catch { return {} } }
export function markRead (jobId) {
  const lines = chatOf(jobId)
  const marks = readMarks()
  marks[jobId] = lines.at(-1)?.at ?? Date.now()
  try { localStorage.setItem(READ_KEY(), JSON.stringify(marks)) } catch { /* private mode */ }
}
/** Lines in a job's chat after this user last looked, not said by `mine` (their characters, or null for the GM). */
export function unreadIn (jobId, mine = []) {
  const since = Number(readMarks()[jobId]) || 0
  return chatOf(jobId).filter(l => l.at > since && !(l.by ? (Array.isArray(mine) && mine.includes(l.by)) : mine === null)).length
}

/** A message's text, with a "📍 address" made tappable (opens the map there). */
function textHtml (text) {
  const safe = esc(text).replace(/\n/g, '<br>')
  const addr = pinnedAddress(text)
  if (!addr) return safe
  const a = esc(addr)
  return safe.replace(/\u{1F4CD}\uFE0F?\s*/u, '').replace(a, `<button type="button" class="hj-loc-link" data-loc="${a}"><i class="fa-solid fa-location-dot"></i> ${a}</button>`)
}

/** The shared-location card under the giver's pitch: where the job is, tap for the map. */
function locCard (job) {
  const p = job.place
  if (!p || (!hasSpot(p) && (!p.label || p.label === 'Somewhere in town'))) return ''
  // 0.4: a map preview on top, like a shared location in a real messenger.
  return `<button type="button" class="hj-loc-card" data-loc="${esc(p.label)}">${hasSpot(p) ? miniMapHtml({ spot: p, cls: 'is-bubble' }) : ''}<span class="hj-loc-t"><i class="fa-solid fa-location-dot"></i><span><b>${esc(p.label)}</b><small>${p.area ? `${esc(p.area)} · ` : ''}Tap for directions</small></span></span></button>`
}

const clock = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

/**
 * The chat screen. me: the character speaking (a player), or null for the Storyteller speaking as the giver.
 */
export function chatScreen (job, me, state) {
  const lines = chatOf(job.id)
  const open = chatOpen(job)
  const member = me === null || chatMembers(job).includes(me)
  const crew = chatMembers(job)
  const bubble = (l) => {
    if (l.sys) return `<li class="hj-msg is-sys"><span>${esc(l.text)}</span></li>`
    const mine = me === null ? !l.by : l.by === me
    const name = l.by ? actorName(l.by) : job.giverName
    const face = l.by ? mugshot({ giverName: name, giverActorId: l.by, giverImg: faceOf(l.by) }, 'is-s') : mugshot(job, 'is-s')
    return `<li class="hj-msg${mine ? ' is-mine' : ''}">${mine ? '' : face}<div class="hj-msg-body">${mine ? '' : `<b>${esc(name.split(' ')[0])}</b>`}<p>${textHtml(l.text)}</p>${l.loc ? locCard(job) : ''}<time>${clock(l.at)}</time></div></li>`
  }
  const body = !open
    ? `<div class="hj-burned"><i class="fa-solid fa-fire"></i><p>This chat deleted itself.</p></div>`
    : `<div class="hj-e2e"><i class="fa-solid fa-lock"></i> Messages disappear when the job ends</div>
      <ul class="hj-msgs">${lines.length ? lines.map(bubble).join('') : '<li class="hj-msg is-sys"><span>No messages yet.</span></li>'}</ul>`
  const who = crew.map(id => (me !== null && id === me ? 'you' : actorName(id).split(' ')[0])).join(', ')
  const STATUS = { offered: 'Offer', active: 'Running', done: 'Paid', failed: 'Blown', cancelled: 'Called off', expired: 'Went cold' }
  const doneSteps = job.steps.filter(s => s.done).length
  const pinned = `<button class="hj-chat-pin" data-chat="job"><span class="hj-chat-pin-i"><i class="fa-solid fa-location-dot"></i></span><span class="hj-chat-pin-t"><b>${esc(job.pay.cash ? money(job.pay.cash) : payLine(job))} · ${esc(STATUS[job.status] ?? '')}</b><small>${esc(job.place?.label ?? job.title)}${job.status === 'active' && job.steps.length ? ` · ${doneSteps} of ${job.steps.length} steps done` : ''}</small></span><span class="hj-chat-pin-go">Job <i class="fa-solid fa-chevron-right"></i></span></button>`
  return `<header class="hj-head is-chat"><button class="hj-icon-btn" data-chat="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button>
      ${mugshot(job, 'is-s')}<span class="hj-chat-title"><b>${esc(job.giverName)}</b><small>${esc(job.title)}${who ? ` · ${esc(who)}` : ''}</small></span></header>
    ${open ? pinned : ''}
    <div class="hj-body hj-chat-body">${body}</div>
    ${open && member ? `<form class="hj-chat-bar" autocomplete="off"><textarea class="hj-chat-in" rows="1" placeholder="${me === null ? `As ${esc(job.giverName.split(' ')[0])}…` : 'Encrypted message'}" maxlength="1000">${esc(state.chatDraft ?? '')}</textarea><button type="submit" class="hj-chat-send" aria-label="Send"${state.chatBusy ? ' disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button></form>` : ''}`
}

/** Wires the chat. back() leaves it. */
export function bindChat (root, job, me, state, { back, rerender, openApp, job: toJob }) {
  root.querySelector('[data-chat="back"]')?.addEventListener('click', back)
  root.querySelector('[data-chat="job"]')?.addEventListener('click', () => (toJob ?? back)())
  // 0.3.2: a location in the chat opens Maps on that spot (the job's own spot, else the address looked up).
  root.querySelectorAll('[data-loc]').forEach(b => b.addEventListener('click', async () => {
    if (!game.modules.get('vtm-chronicle-phone-map')?.active) return ui.notifications.info(`${appName()}: the Maps app is off.`)
    const q = b.dataset.loc
    let spot = hasSpot(job.place) && job.place.label === q ? { lat: job.place.lat, lng: job.place.lng } : null
    if (!spot) {
      b.disabled = true
      const hit = (await findAddress(q))[0]
      b.disabled = false
      if (hit) spot = { lat: hit.lat, lng: hit.lng }
    }
    if (!spot) return ui.notifications.warn(`${appName()}: couldn't find ${q} on the map.`)
    openApp?.('vtm-chronicle-phone-map', { focus: { ...spot, label: `Job: ${q}` } })
  }))
  const list = root.querySelector('.hj-chat-body')
  if (list) list.scrollTop = list.scrollHeight
  markRead(job.id)
  const input = root.querySelector('.hj-chat-in')
  const form = root.querySelector('.hj-chat-bar')
  if (input) {
    const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(96, input.scrollHeight)}px` }
    grow()
    if (state.chatFocus) { input.focus(); input.setSelectionRange(input.value.length, input.value.length) }
    input.addEventListener('input', () => { state.chatDraft = input.value; grow() })
    input.addEventListener('focus', () => { state.chatFocus = true })
    input.addEventListener('blur', () => { state.chatFocus = false })
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form?.requestSubmit() } })
  }
  form?.addEventListener('submit', async (e) => {
    e.preventDefault()
    const text = String(input?.value ?? '').trim()
    if (!text || state.chatBusy) return
    state.chatBusy = true
    const res = await request('say', { jobId: job.id, actorId: me, text })
    state.chatBusy = false
    if (res?.status === 'ok') { state.chatDraft = ''; state.chatFocus = true } else if (res?.status === 'offline') ui.notifications.warn(`${appName()}: no Storyteller is online to pass that on.`)
    else ui.notifications.warn(`${appName()}: that didn't send${res?.reason === 'closed' ? ' (the job is over)' : ''}.`)
    rerender()
  })
}

