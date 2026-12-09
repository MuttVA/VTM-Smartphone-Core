/**
 * Bleedr: what a player sees. An ordinary swipe-dating app. The game underneath only shows through:
 *   Resonance  -> the vibe tags on a profile, and the "Top Pick" / "Rare Find" badges
 *   Hunger     -> the app itself: a pulse on the photos at 3, a red edge and nearest-first at 4,
 *                 at 5 the Beast sometimes swipes for you
 *   The hunt   -> "Make your move" once a date is set: a real roll, posted to chat
 */

import {
  vibesFor, badgeFor, distanceOf, buildDeck, beastOverrides, initials, avatarColors, countPool, hungerDiceIn, RESONANCE_INFO
} from './data.js'
import {
  MODULE_ID, roster, profileById, swipesOf, matchesOf, matchOf, myProfile, hungerOf, isVampire, appName, setting, spice,
  swipe, sendMessage, askDate, unmatch, saveMe, markRead, setMatch
} from './store.js'
import { renderTinder, look } from './tinder-view.js'

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export const LOGO = `<svg class="nc-logo" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="ncg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5470"/><stop offset="1" stop-color="#b0134a"/></linearGradient></defs><path d="M5 7h22l-9.4 10.2V25h4.4v2H10v-2h4.4v-7.8z" fill="url(#ncg)"/><circle cx="21.5" cy="6.5" r="3.2" fill="#f5b041"/><path d="M21.5 3.3c.6-1.6 1.8-2.4 3.4-2.3" stroke="#3fa58c" stroke-width="1.2" fill="none" stroke-linecap="round"/></svg>`

export const PLACES = ['Lounge at the Cosmo', 'A dive bar on Fremont East', 'The Arts District, First Friday', 'Rooftop bar off the Strip', 'Late-night tacos', 'My place', 'Your place', 'A drive out to Red Rock']
const WHENS = ['Tonight', 'After midnight', 'Tomorrow night', 'This weekend']
export const POOLS = [
  { id: 'cha-sub', label: 'Charm them', attr: 'charisma', skill: 'subterfuge' },
  { id: 'man-per', label: 'Talk them into it', attr: 'manipulation', skill: 'persuasion' },
  { id: 'cha-per', label: 'Be genuinely lovely', attr: 'charisma', skill: 'persuasion' },
  { id: 'wit-str', label: 'Get them somewhere quiet', attr: 'wits', skill: 'streetwise' }
]

export function photoHtml (p, cls = '') {
  if (p?.photo) return `<div class="nc-photo ${cls}" style="background-image:url('${esc(p.photo)}')"></div>`
  const [a, b] = avatarColors(p)
  return `<div class="nc-photo nc-photo-drawn ${cls}" style="--a:${a};--b:${b}"><span>${esc(initials(p?.name))}</span></div>`
}

export function toast (text) {
  const t = game.modules.get('vtm-chronicle-core')?.api?.ui?.toast
  if (t) t(text, { icon: setting('look') === 'classic' ? 'fa-solid fa-martini-glass' : 'fa-solid fa-fire-flame-curved' })
  else ui.notifications?.info(text)
}

export function when (at) {
  const mins = (Date.now() - at) / 60000
  if (mins < 1) return 'now'
  if (mins < 60) return `${Math.round(mins)}m`
  if (mins < 1440) return `${Math.round(mins / 60)}h`
  return new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export function chipsHtml (p) {
  const mode = setting('resonanceDisplay') ?? 'vibes'
  const chips = []
  if (mode !== 'hidden') for (const v of vibesFor(p)) chips.push(`<span class="nc-chip">${esc(v)}</span>`)
  if (mode === 'plain') {
    const R = RESONANCE_INFO[p.resonance] ?? RESONANCE_INFO.none
    chips.unshift(`<span class="nc-chip nc-chip-res" style="--res:${R.color}"><i class="fa-solid fa-droplet"></i> ${esc(R.label)}${p.intensity !== 'fleeting' && p.intensity !== 'none' ? ` · ${esc(p.intensity)}` : ''}</span>`)
  }
  return chips.join('')
}

export const visibleMatches = (actor) => matchesOf(actor).filter(m => ['matched', 'date', 'dateSet', 'fed', 'drained', 'ghosted'].includes(m.status) && profileById(m.id))

/** The badge on the app icon: unread messages. */
export function unreadCount (actor) {
  return visibleMatches(actor).reduce((n, m) => n + (m.unread || 0), 0)
}

/* --------------------------------------------------------------- screens */

function header (title, { back = false, right = '' } = {}) {
  return `<header class="nc-head">
    ${back ? '<button class="nc-icon-btn" data-nc="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button>' : `${LOGO}`}
    <strong class="nc-title">${esc(title)}</strong>
    <span class="nc-head-right">${right}</span>
  </header>`
}

function tabbar (screen, unread) {
  const tab = (id, icon, label, badge = 0) => `<button class="nc-tab${screen === id ? ' on' : ''}" data-nc="tab" data-tab="${id}"><i class="${icon}"></i><span>${label}</span>${badge ? `<b class="nc-dot">${badge}</b>` : ''}</button>`
  return `<nav class="nc-tabs">${tab('discover', 'fa-solid fa-martini-glass', 'Discover')}${tab('matches', 'fa-solid fa-comment', 'Matches', unread)}${tab('me', 'fa-solid fa-user', 'Profile')}</nav>`
}

/** Bleedr 0.2: what they're here for, as a glowing chip. */
const intentHtml = (p) => (p.intent ? `<div class="nc-intent"><i class="fa-solid fa-${spice() === 'steamy' ? 'fire-flame-curved' : 'martini-glass'}"></i> ${esc(p.intent)}</div>` : '')

function cardHtml (p, i) {
  const badge = badgeFor(p)
  return `<article class="nc-card" data-id="${esc(p.id)}" style="--i:${i}">
    ${photoHtml(p)}
    <div class="nc-stamp nc-stamp-like">Into it</div><div class="nc-stamp nc-stamp-pass">Pass</div><div class="nc-stamp nc-stamp-shot">Last call</div>
    ${badge ? `<div class="nc-badge${badge === 'Rare Find' ? ' rare' : ''}"><i class="fa-solid fa-star"></i> ${badge}</div>` : ''}
    <div class="nc-card-info">
      <div class="nc-card-name"><strong>${esc(p.name)}</strong> <span>${esc(p.age)}</span></div>
      <div class="nc-card-meta">${p.job ? `<span><i class="fa-solid fa-briefcase"></i> ${esc(p.job)}</span>` : ''}<span><i class="fa-solid fa-location-dot"></i> ${esc(distanceOf(p))} mi away${p.area ? ` · ${esc(p.area)}` : ''}</span></div>
      ${intentHtml(p)}
      <div class="nc-chips">${chipsHtml(p)}</div>
      <button class="nc-more" data-nc="profile" data-id="${esc(p.id)}" aria-label="See profile"><i class="fa-solid fa-circle-arrow-up"></i></button>
    </div>
  </article>`
}

function discoverHtml (actor, state) {
  const hunger = isVampire(actor) ? hungerOf(actor) : 0
  const seen = { ...Object.fromEntries(matchesOf(actor).map(m => [m.id, { v: 'like' }])), ...swipesOf(actor) }
  const deck = buildDeck(roster(), { actorId: actor.id, swipes: seen, hunger })
  const top = deck.slice(0, 3).reverse()
  const tagline = hunger >= 4 ? 'Feeling thirsty? Nearest first.' : (spice() === 'steamy' ? 'Who\'s still up and wants company' : 'People near you tonight')
  if (!deck.length) {
    return `<div class="nc-empty"><div class="nc-radar">${photoHtml(myProfile(actor), 'nc-radar-me')}</div>
      <strong>You've seen everyone nearby</strong><span>Check back later tonight. The city never runs out of lonely people.</span></div>`
  }
  return `<div class="nc-sub">${esc(tagline)}</div>
    <div class="nc-deck">${top.map((p, i) => cardHtml(p, top.length - 1 - i)).join('')}</div>
    <div class="nc-actions">
      <button class="nc-act nc-act-pass" data-nc="swipe" data-kind="pass" aria-label="Pass"><i class="fa-solid fa-xmark"></i></button>
      <button class="nc-act nc-act-shot" data-nc="swipe" data-kind="shot" aria-label="Last call"><i class="fa-solid fa-martini-glass-citrus"></i></button>
      <button class="nc-act nc-act-like" data-nc="swipe" data-kind="like" aria-label="Like"><i class="fa-solid fa-heart"></i></button>
    </div>`
}

function profileHtml (p) {
  const badge = badgeFor(p)
  return `<div class="nc-profile">
    <div class="nc-profile-photo">${photoHtml(p)}${badge ? `<div class="nc-badge${badge === 'Rare Find' ? ' rare' : ''}"><i class="fa-solid fa-star"></i> ${badge}</div>` : ''}</div>
    <div class="nc-profile-body">
      <div class="nc-card-name"><strong>${esc(p.name)}</strong> <span>${esc(p.age)}</span></div>
      <div class="nc-card-meta">${p.job ? `<span><i class="fa-solid fa-briefcase"></i> ${esc(p.job)}</span>` : ''}<span><i class="fa-solid fa-location-dot"></i> ${esc(distanceOf(p))} mi away${p.area ? ` · ${esc(p.area)}` : ''}</span></div>
      ${intentHtml(p)}
      ${p.bio ? `<p class="nc-bio">${esc(p.bio)}</p>` : ''}
      <div class="nc-chips">${chipsHtml(p)}</div>
      ${p.prompts.map(x => `<div class="nc-prompt"><span>${esc(x.q)}</span><strong>${esc(x.a)}</strong></div>`).join('')}
    </div>
  </div>`
}

function matchesHtml (actor) {
  const list = visibleMatches(actor)
  if (!list.length) return '<div class="nc-empty"><i class="fa-regular fa-comments"></i><strong>No matches yet</strong><span>Swipe on a few people. Someone always says yes eventually.</span></div>'
  const fresh = list.filter(m => !m.msgs.some(x => x.from === 'me') && m.status === 'matched')
  const rest = list.filter(m => !fresh.includes(m))
  const row = (m) => {
    const p = profileById(m.id)
    const last = m.msgs.at(-1)
    const gone = m.status === 'drained'
    const line = gone ? 'This account no longer exists' : m.status === 'ghosted' ? `${p.name} unmatched you` : last ? `${last.from === 'me' ? 'You: ' : ''}${last.text}` : 'Say hi'
    return `<li><button class="nc-row${m.unread ? ' unread' : ''}${gone ? ' gone' : ''}" data-nc="chat" data-id="${esc(m.id)}">
      ${photoHtml(p, 'nc-avatar')}
      <span class="nc-row-main"><strong>${esc(p.name)}${m.status === 'dateSet' ? ' <i class="fa-solid fa-calendar-check nc-row-date"></i>' : ''}</strong><span>${esc(line)}</span></span>
      <span class="nc-row-side">${esc(when(m.last))}${m.unread ? `<b class="nc-dot">${m.unread}</b>` : ''}</span>
    </button></li>`
  }
  return `${fresh.length ? `<div class="nc-label">New matches</div><div class="nc-fresh">${fresh.map(m => {
    const p = profileById(m.id)
    return `<button class="nc-fresh-one" data-nc="chat" data-id="${esc(m.id)}">${photoHtml(p, 'nc-avatar-lg')}<span>${esc(p.name)}</span></button>`
  }).join('')}</div>` : ''}
    ${rest.length ? `<div class="nc-label">Messages</div><ul class="nc-rows">${rest.map(row).join('')}</ul>` : ''}`
}

function chatHtml (actor, m, state) {
  const p = profileById(m.id)
  const closed = ['drained', 'ghosted'].includes(m.status)
  let banner = ''
  if (m.status === 'date') banner = `<div class="nc-banner"><i class="fa-solid fa-hourglass-half"></i> You asked ${esc(p.name)} to ${esc(m.date?.place ?? 'meet')}${m.date?.when ? `, ${esc(m.date.when.toLowerCase())}` : ''}. Waiting on them…</div>`
  if (m.status === 'dateSet') {
    banner = `<div class="nc-banner nc-banner-date"><i class="fa-solid fa-calendar-check"></i><span><strong>It's a date</strong>${esc(m.date?.place ?? '')}${m.date?.when ? ` · ${esc(m.date.when)}` : ''}</span>
      ${isVampire(actor) && !m.hunt ? '<button class="nc-pill" data-nc="move">Make your move</button>' : m.hunt ? '<span class="nc-pill nc-pill-done"><i class="fa-solid fa-check"></i> Moved</span>' : ''}</div>`
  }
  if (m.status === 'fed') banner = `<div class="nc-banner nc-banner-soft"><i class="fa-solid fa-moon"></i> You met ${esc(p.name)}.</div>`
  if (m.status === 'drained') banner = '<div class="nc-banner nc-banner-gone"><i class="fa-solid fa-user-slash"></i> This account no longer exists.</div>'
  if (m.status === 'ghosted') banner = `<div class="nc-banner nc-banner-gone"><i class="fa-solid fa-ghost"></i> ${esc(p.name)} unmatched you.</div>`

  const bubbles = m.msgs.map(x => `<div class="nc-msg ${x.from === 'me' ? 'me' : 'them'}"><span>${esc(x.text)}</span></div>`).join('')
  const matchedOn = m.matchedAt ? `<div class="nc-msg-sys">You matched with ${esc(p.name)} · ${esc(new Date(m.matchedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }))}</div>` : ''
  const canAsk = ['matched'].includes(m.status)
  return `<header class="nc-head nc-head-chat">
      <button class="nc-icon-btn" data-nc="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button>
      <button class="nc-chat-who" data-nc="profile" data-id="${esc(p.id)}">${photoHtml(p, 'nc-avatar-sm')}<strong>${esc(p.name)}</strong></button>
      <span class="nc-head-right">
        ${canAsk ? '<button class="nc-icon-btn nc-accent" data-nc="ask" aria-label="Ask out"><i class="fa-solid fa-calendar-plus"></i></button>' : ''}
        ${!closed ? '<button class="nc-icon-btn" data-nc="unmatch" aria-label="Unmatch"><i class="fa-solid fa-heart-crack"></i></button>' : ''}
      </span>
    </header>
    ${banner}
    <div class="nc-thread">${matchedOn}${bubbles}${m.waiting && !closed ? '<div class="nc-msg them nc-typing"><span><i></i><i></i><i></i></span></div>' : ''}</div>
    ${closed ? '' : `<form class="nc-compose" data-nc="send"><input type="text" name="text" placeholder="Message ${esc(p.name)}" autocomplete="off" maxlength="600"><button type="submit" aria-label="Send"><i class="fa-solid fa-paper-plane"></i></button></form>`}
    ${state.sheet === 'ask' ? askSheet(p) : ''}${state.sheet === 'move' ? moveSheet(actor, p) : ''}`
}

export function askSheet (p) {
  return `<div class="nc-sheet-bg" data-nc="close"></div><form class="nc-sheet" data-nc="askform">
    <strong>Ask ${esc(p.name)} out</strong>
    <label>Where<select name="place">${PLACES.map(x => `<option>${esc(x)}</option>`).join('')}<option value="">Somewhere else…</option></select></label>
    <input type="text" name="placeOther" placeholder="Somewhere else" maxlength="80">
    <label>When<select name="when">${WHENS.map(x => `<option>${esc(x)}</option>`).join('')}</select></label>
    <button type="submit" class="nc-primary">Send the invite</button>
  </form>`
}

export function moveSheet (actor, p) {
  const sys = actor.system ?? {}
  const val = (o) => Number(o?.value) || 0
  return `<div class="nc-sheet-bg" data-nc="close"></div><div class="nc-sheet">
    <strong>Your move on ${esc(p.name)}</strong>
    <span class="nc-sheet-sub">Pick how you play it. The dice go to chat; the Storyteller takes it from there.</span>
    ${POOLS.map(x => {
      const pool = val(sys.attributes?.[x.attr]) + val(sys.skills?.[x.skill])
      return `<button class="nc-pool" data-nc="roll" data-pool="${x.id}"><strong>${esc(x.label)}</strong><span>${esc(cap(x.attr))} + ${esc(cap(x.skill))} · ${pool} ${pool === 1 ? 'die' : 'dice'}</span></button>`
    }).join('')}
  </div>`
}
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1)

function meHtml (actor) {
  const me = myProfile(actor)
  const sent = Object.values(swipesOf(actor)).filter(s => s.v !== 'pass').length
  return `<form class="nc-me" data-nc="meform">
    <button type="button" class="nc-me-photo" data-nc="photo">${photoHtml(me, 'nc-avatar-xl')}<span><i class="fa-solid fa-camera"></i></span></button>
    <div class="nc-me-stats"><span><strong>${sent}</strong> likes sent</span><span><strong>${visibleMatches(actor).length}</strong> matches</span></div>
    <label>Name on your profile<input type="text" name="name" value="${esc(me.name)}" maxlength="40"></label>
    <label>Age<input type="number" name="age" value="${esc(me.age)}" min="18" max="99"></label>
    <label>Looking for<select name="lookingFor">${['Something tonight', 'Just tonight', 'No names, no strings', 'Something casual', 'New friends', 'Not sure yet', 'A long-term thing'].map(x => `<option${x === me.lookingFor ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
    <label>About you<textarea name="bio" rows="3" maxlength="400" placeholder="What should people know?">${esc(me.bio)}</textarea></label>
    <input type="hidden" name="photo" value="${esc(me.photo)}">
    <button type="submit" class="nc-primary">Save</button>
  </form>`
}

function matchOverlay (actor, p) {
  const me = myProfile(actor)
  return `<div class="nc-itsamatch">
    <div class="nc-itsamatch-title">It's a date<span>night</span></div>
    <div class="nc-itsamatch-sub">You and ${esc(p.name)} like each other.</div>
    <div class="nc-itsamatch-pics">${photoHtml(me, 'nc-avatar-xl')}${photoHtml(p, 'nc-avatar-xl')}</div>
    <button class="nc-primary" data-nc="chat" data-id="${esc(p.id)}">Send a message</button>
    <button class="nc-ghost" data-nc="tab" data-tab="discover">Keep swiping</button>
  </div>`
}

/* ---------------------------------------------------------------- render */

export function renderPlayer (el, actor, state, ctx) {
  if (look() === 'tinder') return renderTinder(el, actor, state, ctx)
  if (!actor) {
    el.innerHTML = `<div class="nc nc-solo">${header(appName())}<div class="nc-empty"><i class="fa-solid fa-user-slash"></i><strong>No character</strong><span>Pick a character to use ${esc(appName())}.</span></div></div>`
    return
  }
  const hunger = isVampire(actor) ? hungerOf(actor) : 0
  state.screen ??= 'discover'
  let body = ''
  let full = false
  const s = state.screen
  if (s === 'chat') {
    const m = matchOf(actor, state.candId)
    if (!m || !profileById(m.id)) { state.screen = 'matches'; return renderPlayer(el, actor, state, ctx) }
    body = chatHtml(actor, m, state)
    full = true
    if (m.unread) markRead(actor, m.id)
  } else if (s === 'profile') {
    const p = profileById(state.candId)
    if (!p) { state.screen = 'discover'; return renderPlayer(el, actor, state, ctx) }
    body = header(p.name, { back: true }) + profileHtml(p)
    full = true
  } else if (s === 'match') {
    const p = profileById(state.candId)
    body = p ? matchOverlay(actor, p) : ''
    full = true
  } else {
    const title = s === 'matches' ? 'Matches' : s === 'me' ? 'Profile' : appName()
    body = header(title) + `<div class="nc-body">${s === 'matches' ? matchesHtml(actor) : s === 'me' ? meHtml(actor) : discoverHtml(actor, state)}</div>`
  }
  el.innerHTML = `<div class="nc nc-h${hunger} nc-screen-${s}">${body}${full ? '' : tabbar(s, unreadCount(actor))}</div>`
  wire(el, actor, state, ctx)
  if (s === 'chat') { const t = el.querySelector('.nc-thread'); if (t) t.scrollTop = t.scrollHeight }
}

function go (state, ctx, patch) { Object.assign(state, { sheet: null }, patch); ctx.rerender() }

function wire (el, actor, state, ctx) {
  const root = el.querySelector('.nc')
  root.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-nc]')
    if (!b || b.tagName === 'FORM') return
    const what = b.dataset.nc
    if (what === 'tab') return go(state, ctx, { screen: b.dataset.tab, candId: null })
    if (what === 'back') return go(state, ctx, { screen: state.screen === 'profile' && state.from === 'chat' ? 'chat' : state.screen === 'chat' ? 'matches' : 'discover', candId: state.screen === 'profile' && state.from === 'chat' ? state.candId : null, from: null })
    if (what === 'profile') { ev.stopPropagation(); return go(state, ctx, { screen: 'profile', candId: b.dataset.id, from: state.screen }) }
    if (what === 'chat') return go(state, ctx, { screen: 'chat', candId: b.dataset.id })
    if (what === 'swipe') return doSwipe(el, actor, state, ctx, b.dataset.kind)
    if (what === 'ask') return go(state, ctx, { sheet: 'ask' })
    if (what === 'move') return go(state, ctx, { sheet: 'move' })
    if (what === 'close') return go(state, ctx, {})
    if (what === 'unmatch') {
      b.disabled = true
      await unmatch(actor, state.candId)
      return go(state, ctx, { screen: 'matches', candId: null })
    }
    if (what === 'roll') {
      b.disabled = true
      await huntRoll(actor, state.candId, b.dataset.pool)
      return go(state, ctx, {})
    }
    if (what === 'photo') {
      const path = await ctx.phone?.pickImage?.({ title: 'Profile photo', crop: { aspectRatio: 1, shape: 'circle' } })
      if (path) { await saveMe(actor, { ...myProfile(actor), photo: path }); ctx.rerender() }
    }
  })
  root.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const f = ev.target
    const data = Object.fromEntries(new FormData(f).entries())
    if (f.dataset.nc === 'send') {
      const text = String(data.text ?? '').trim()
      if (!text) return
      f.querySelector('input').value = ''
      await sendMessage(actor, state.candId, text)
    } else if (f.dataset.nc === 'askform') {
      const place = String(data.place || data.placeOther || '').trim() || 'Somewhere quiet'
      await askDate(actor, state.candId, { place, when: data.when })
      go(state, ctx, {})
    } else if (f.dataset.nc === 'meform') {
      await saveMe(actor, { name: data.name, age: data.age, bio: data.bio, lookingFor: data.lookingFor, photo: data.photo })
      toast('Profile saved')
      ctx.rerender()
    }
  })
  wireDrag(el, actor, state, ctx)
}

/** Drag the top card: past ~90px left/right (or up) it goes. */
function wireDrag (el, actor, state, ctx) {
  const card = [...el.querySelectorAll('.nc-card')].at(-1)
  if (!card) return
  let x0 = 0; let y0 = 0; let dx = 0; let dy = 0; let dragging = false
  card.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return
    dragging = true; x0 = e.clientX; y0 = e.clientY; dx = dy = 0
    card.setPointerCapture?.(e.pointerId)
    card.classList.add('dragging')
  })
  card.addEventListener('pointermove', (e) => {
    if (!dragging) return
    dx = e.clientX - x0; dy = e.clientY - y0
    card.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 14}deg)`
    card.dataset.lean = dy < -70 && Math.abs(dx) < 60 ? 'shot' : dx > 30 ? 'like' : dx < -30 ? 'pass' : ''
  })
  const end = () => {
    if (!dragging) return
    dragging = false
    card.classList.remove('dragging')
    const kind = dy < -90 && Math.abs(dx) < 70 ? 'shot' : dx > 90 ? 'like' : dx < -90 ? 'pass' : null
    if (kind) doSwipe(el, actor, state, ctx, kind, { dx, dy })
    else { card.style.transform = ''; card.dataset.lean = '' }
  }
  card.addEventListener('pointerup', end)
  card.addEventListener('pointercancel', end)
}

let swiping = false
export async function doSwipe (el, actor, state, ctx, kind, { dx = 0, dy = 0, extra = null } = {}) {
  if (swiping) return
  const card = [...el.querySelectorAll('.nc-card')].at(-1)
  if (!card) return
  const id = card.dataset.id
  const hunger = isVampire(actor) ? hungerOf(actor) : 0
  if (kind === 'pass' && setting('beastSwipes') !== false && beastOverrides(hunger, Math.random())) {
    kind = 'like'
    toast('Your thumb slipped. Or something did.')
  }
  swiping = true
  state.busy = true
  card.dataset.lean = kind
  card.classList.add('gone', `gone-${kind}`)
  if (dx || dy) card.style.transform = `translate(${dx * 4}px, ${dy * 4}px) rotate(${dx / 8}deg)`
  try {
    await new Promise(r => setTimeout(r, 260))
    await swipe(actor, id, kind, typeof extra === 'function' ? extra(id) : (extra ?? {}))
    state.lastSwipe = { id, kind }
    state.rewound = null
  } finally {
    swiping = false
    state.busy = false
    ctx.rerender()
  }
}

/** The hunt: a real pool with Hunger dice, on this player's client, posted to chat. */
export async function huntRoll (actor, candId, poolId) {
  const P = POOLS.find(x => x.id === poolId) ?? POOLS[0]
  const sys = actor.system ?? {}
  const pool = Math.max(1, (Number(sys.attributes?.[P.attr]?.value) || 0) + (Number(sys.skills?.[P.skill]?.value) || 0))
  const hungerDice = hungerDiceIn(pool, hungerOf(actor))
  const roll = await new Roll(`${pool}d10`).evaluate()
  const values = roll.dice[0]?.results?.map(r => r.result) ?? []
  const hungerVals = values.slice(0, hungerDice)
  const normalVals = values.slice(hungerDice)
  const out = countPool(normalVals, hungerVals, 0)
  const prof = profileById(candId)
  await setMatch(actor, candId, { hunt: { pool: P.id, label: `${cap(P.attr)} + ${cap(P.skill)}`, dice: pool, hungerDice, successes: out.successes, critical: out.critical, messyChance: hungerVals.includes(10), bestialChance: hungerVals.includes(1), at: Date.now() } })
  const die = (v, h) => `<span class="nc-die${h ? ' hunger' : ''}${v === 10 ? ' crit' : v >= 6 ? ' hit' : v === 1 && h ? ' skull' : ''}">${v}</span>`
  try {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      rolls: [roll],
      flags: { [MODULE_ID]: { hunt: true } },
      content: `<div class="nc-chat"><div class="nc-chat-head"><i class="fa-solid fa-martini-glass"></i> The hunt: ${esc(prof?.name ?? 'a date')}</div>
        <div class="nc-chat-pool">${esc(P.label)}: ${esc(cap(P.attr))} + ${esc(cap(P.skill))}, ${pool} dice (${hungerDice} Hunger)</div>
        <div class="nc-chat-dice">${hungerVals.map(v => die(v, true)).join('')}${normalVals.map(v => die(v, false)).join('')}</div>
        <div class="nc-chat-result">${out.successes} ${out.successes === 1 ? 'success' : 'successes'}${out.critical ? ' (critical)' : ''}. The Storyteller sets the Difficulty.</div></div>`
    })
  } catch (err) { console.warn(`${MODULE_ID} | couldn't post the hunt roll`, err) }
  return out
}
