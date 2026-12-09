/**
 * Bleedr 0.4: the Tinder look (world setting `look` = tinder, the default).
 *
 * Same game underneath as the classic view (player-view.js), drawn like the real app:
 *   Home      the card stack, photo bars you tap through, LIKE / NOPE / SUPER LIKE stamps and the
 *             five round buttons (Rewind, Nope, Super Like, Like, Boost)
 *   Explore   big tiles by what people are here for; a tile filters the stack
 *   Top Picks the Top Pick / Rare Find profiles (that is where Resonance intensity quietly shows)
 *   Messages  search, New Matches row, message list with "Your Turn"
 *   Profile   photo ring, Settings / Edit profile / Add media, a Platinum upsell
 * The game stays out of sight: the droplet button in the top bar shows Hunger and the hunt.
 */

import { distanceOf, buildDeck, beastOverrides, initials, avatarColors, photosOf, boostLeft, vibesFor, badgeFor, hash } from './data.js'
import {
  MODULE_ID, roster, profileById, swipesOf, matchesOf, matchOf, myProfile, hungerOf, isVampire, appName, setting,
  swipe, sendMessage, askDate, unmatch, saveMe, markRead, unswipe, boost, boostUntil
} from './store.js'
import { TIERS, FEATURES, BOOST_PRICE, subOf, has, subscribe, cancel, freeBoostLeft, payForBoost, failWords, brand } from './subs.js'
import { esc, toast, when, visibleMatches, unreadCount, askSheet, moveSheet, doSwipe, huntRoll } from './player-view.js'

export const look = () => (setting('look') === 'classic' ? 'classic' : 'tinder')
const showGame = () => { try { return !!game.settings.get(MODULE_ID, 'showGame') } catch { return false } }

/** The flame, our own drawing in Tinder's pink-to-orange. */
export const FLAME = (id = 'ttf') => `<svg class="tt-flame" viewBox="0 0 24 28" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#fd267a"/><stop offset="1" stop-color="#ff7854"/></linearGradient></defs><path fill="url(#${id})" d="M7.2 10.6C5.3 12.8 3 15.6 3 19.3 3 24.1 7 27.5 12 27.5s9-3.4 9-8.6c0-6.6-4.9-10.3-7.6-17.9-.2-.6-.9-.8-1.3-.3-2.6 3-2.4 6.8-2.1 8.6.1.5-.5.8-.9.5-.8-.6-1.4-1.6-1.6-2.5-.1-.5-.7-.6-1-.2z"/></svg>`

const photoStyle = (url) => `background-image:url('${esc(url)}')`
function drawn (p, cls = '') {
  const [a, b] = avatarColors(p)
  return `<div class="nc-photo nc-photo-drawn ${cls}" style="--a:${a};--b:${b}"><span>${esc(initials(p?.name))}</span></div>`
}
function pic (p, cls = '', i = 0) {
  const all = photosOf(p)
  return all.length ? `<div class="nc-photo ${cls}" style="${photoStyle(all[Math.min(i, all.length - 1)])}"></div>` : drawn(p, cls)
}
/** Tinder's "Recently Active": a stable two in three profiles show it. */
const recentlyActive = (p) => hash(`${p.id}:active`) % 3 !== 0
const miles = (p) => { const d = distanceOf(p); return `${d} ${d === 1 ? 'mile' : 'miles'} away` }
const bars = (n, i) => (n > 1 ? `<div class="tt-bars">${Array.from({ length: n }, (_, k) => `<i${k === i ? ' class="on"' : ''}></i>`).join('')}</div>` : '')

/* ------------------------------------------------------------- chrome */

function topBar (state, { right = '' } = {}) {
  return `<header class="nc-head tt-top">
    <span class="tt-brand">${FLAME()}<b>${esc(appName().toLowerCase())}</b>${state.tier ? `<em class="tt-tiertag tt-tier-${state.tier}">${esc(TIERS[state.tier].label.toUpperCase())}</em>` : ''}</span>
    <span class="nc-head-right">
      <button class="tt-game${showGame() ? ' on' : ''}" data-nc="game" aria-label="Game details" title="Game details (Hunger, the hunt)"><i class="fa-solid fa-droplet"></i></button>
      ${right}
    </span>
  </header>`
}

function tabbar (screen, unread, picks) {
  const tab = (id, icon, label, badge = '') => `<button class="nc-tab tt-tab tt-tab-${id}${screen === id ? ' on' : ''}" data-nc="tab" data-tab="${id}" aria-label="${label}"><i class="${icon}"></i>${badge}</button>`
  return `<nav class="nc-tabs tt-tabs">
    ${tab('discover', 'fa-solid fa-fire-flame-curved', 'Home')}
    ${tab('explore', 'fa-solid fa-table-cells-large', 'Explore')}
    ${tab('likes', 'fa-solid fa-star', 'Likes', picks ? '<b class="tt-dot-gold"></b>' : '')}
    ${tab('matches', 'fa-solid fa-comments', 'Messages', unread ? `<b class="nc-dot">${unread}</b>` : '')}
    ${tab('me', 'fa-solid fa-user', 'Profile')}
  </nav>`
}

function gameStrip (actor) {
  if (!showGame() || !isVampire(actor)) return ''
  const h = hungerOf(actor)
  const notes = []
  if (h >= 3) notes.push('photos pulse')
  if (h >= 4) notes.push('nearest first')
  if (h >= 5 && setting('beastSwipes') !== false) notes.push('the Beast may swipe for you')
  return `<div class="tt-gamestrip"><i class="fa-solid fa-droplet"></i> Hunger ${h}${notes.length ? ` · ${esc(notes.join(', '))}` : ''}</div>`
}

/* ------------------------------------------------------------- home */

function deckFor (actor, state) {
  const hunger = isVampire(actor) ? hungerOf(actor) : 0
  const seen = { ...Object.fromEntries(matchesOf(actor).map(m => [m.id, { v: 'like' }])), ...swipesOf(actor) }
  let deck = buildDeck(roster(), { actorId: actor.id, swipes: seen, hunger })
  if (state.filter) deck = deck.filter(p => p.intent === state.filter)
  if (state.rewound) {
    const i = deck.findIndex(p => p.id === state.rewound)
    if (i > 0) deck.unshift(deck.splice(i, 1)[0])
  }
  return deck
}

function badgeHtml (p) {
  const b = badgeFor(p)
  return b ? `<div class="tt-badge${b === 'Rare Find' ? ' rare' : ''}"><i class="fa-solid fa-gem"></i> ${esc(b)}</div>` : ''
}

function vibeChips (p, max = 3) {
  if ((setting('resonanceDisplay') ?? 'vibes') === 'hidden') return ''
  return vibesFor(p).slice(0, max).map(v => `<span class="tt-chip">${esc(v)}</span>`).join('')
}

function cardHtml (p, i, pi = 0) {
  const all = photosOf(p)
  const n = Math.max(1, all.length)
  const page = Math.min(pi, n - 1)
  // Like the real card: the first picture shows the basics, the next ones the bio and interests.
  let info = ''
  if (page === 0) {
    info = `${recentlyActive(p) ? '<div class="tt-active"><i></i> Recently Active</div>' : ''}
      <div class="tt-line"><i class="fa-solid fa-location-dot"></i> ${esc(miles(p))}</div>
      ${p.job ? `<div class="tt-line"><i class="fa-solid fa-briefcase"></i> ${esc(p.job)}</div>` : ''}
      ${p.intent ? `<div class="tt-lookfor"><i class="fa-solid fa-fire-flame-curved"></i> ${esc(p.intent)}</div>` : ''}
      ${n === 1 ? `<div class="tt-chips">${vibeChips(p)}</div>` : ''}`
  } else if (page === 1 && p.bio) {
    info = `<p class="tt-cardbio">${esc(p.bio)}</p>`
  } else {
    info = `<div class="tt-chips">${vibeChips(p, 4)}</div>${p.area ? `<div class="tt-line"><i class="fa-solid fa-house"></i> Lives in ${esc(p.area)}</div>` : ''}`
  }
  return `<article class="nc-card tt-card" data-id="${esc(p.id)}" data-pi="${page}" data-pn="${n}" style="--i:${i}">
    ${pic(p, '', page)}
    ${bars(n, page)}
    <div class="nc-stamp tt-stamp nc-stamp-like">Like</div><div class="nc-stamp tt-stamp nc-stamp-pass">Nope</div><div class="nc-stamp tt-stamp nc-stamp-shot">Super<br>Like</div>
    ${badgeHtml(p)}
    <div class="nc-card-info tt-info">
      <div class="tt-name"><strong>${esc(p.name)}</strong> <span>${esc(p.age)}</span></div>
      ${info}
      <button class="nc-more tt-more" data-nc="profile" data-id="${esc(p.id)}" aria-label="Open profile"><i class="fa-solid fa-arrow-up"></i></button>
    </div>
  </article>`
}

function actionsHtml (actor, state, { canRewind = true, small = false } = {}) {
  const boosted = boostLeft(boostUntil(actor)) > 0
  return `<div class="nc-actions tt-actions${small ? ' tt-actions-float' : ''}">
    ${small ? '' : `<button class="tt-act tt-rewind" data-nc="rewind" aria-label="Rewind"${canRewind && state.lastSwipe ? '' : ' disabled'}><i class="fa-solid fa-rotate-left"></i></button>`}
    <button class="nc-act nc-act-pass tt-act tt-nope" data-nc="swipe" data-kind="pass" aria-label="Nope"><i class="fa-solid fa-xmark"></i></button>
    <button class="nc-act nc-act-shot tt-act tt-super" data-nc="swipe" data-kind="shot" aria-label="Super Like"><i class="fa-solid fa-star"></i></button>
    <button class="nc-act nc-act-like tt-act tt-like" data-nc="swipe" data-kind="like" aria-label="Like"><i class="fa-solid fa-heart"></i></button>
    ${small ? '' : `<button class="tt-act tt-boost${boosted ? ' on' : ''}" data-nc="boost" aria-label="Boost"><i class="fa-solid fa-bolt"></i></button>`}
  </div>`
}

function homeHtml (actor, state) {
  const deck = deckFor(actor, state)
  const filter = state.filter ? `<div class="tt-filter"><span>${esc(state.filter)}</span><button data-nc="clearfilter" aria-label="Clear"><i class="fa-solid fa-xmark"></i></button></div>` : ''
  if (!deck.length) {
    const me = myProfile(actor)
    return `${gameStrip(actor)}${filter}<div class="nc-empty tt-empty"><div class="nc-radar tt-radar">${pic(me, 'nc-radar-me')}</div>
      <span>${state.filter ? 'No one else here right now.' : 'There\'s no one new around you.'}</span>
      ${state.filter ? '<button class="tt-pillbtn" data-nc="clearfilter">Show everyone</button>' : ''}</div>`
  }
  const top = deck.slice(0, 3).reverse()
  const pi = state.pi && state.pi.id === deck[0].id ? state.pi.i : 0
  return `${gameStrip(actor)}${filter}
    <div class="nc-deck tt-deck">${top.map((p, k) => cardHtml(p, top.length - 1 - k, k === top.length - 1 ? pi : 0)).join('')}</div>
    ${actionsHtml(actor, state)}`
}

/* ------------------------------------------------------------- explore and top picks */

function exploreHtml (actor, state) {
  const deck = deckFor(actor, { ...state, filter: null, rewound: null })
  const groups = new Map()
  for (const p of deck) if (p.intent) groups.set(p.intent, [...(groups.get(p.intent) ?? []), p])
  const tiles = [...groups.entries()].sort((a, b) => b[1].length - a[1].length)
  if (!tiles.length) return '<div class="nc-empty tt-empty"><i class="fa-solid fa-table-cells-large"></i><strong>Nothing to explore yet</strong><span>Check back later tonight.</span></div>'
  return `<div class="tt-h1">Welcome to Explore</div><div class="tt-sub">My vibe is…</div>
    <div class="tt-tiles">${tiles.map(([intent, list], k) => `<button class="tt-tile${k === 0 ? ' big' : ''}" data-nc="filter" data-intent="${esc(intent)}">
      ${pic(list[0])}<strong>${esc(intent)}</strong><small>${list.length} ${list.length === 1 ? 'person' : 'people'}</small></button>`).join('')}</div>`
}

/** Tinder's paywalled Likes: blurred faces, a gold button. Stable per character, never names anyone. */
function likersOf (actor, state) {
  const deck = deckFor(actor, { ...state, filter: null, rewound: null })
  const n = deck.length ? 1 + (hash(`${actor.id}:likes:${new Date().toDateString()}`) % Math.min(9, deck.length + 2)) : 0
  const faces = [...deck].sort((a, b) => hash(`${actor.id}${a.id}`) - hash(`${actor.id}${b.id}`)).slice(0, Math.min(n, 6))
  return { n: faces.length, faces, ids: new Set(faces.map(p => p.id)) }
}

function likesHtml (actor, state) {
  const seg = state.seg === 'picks' ? 'picks' : 'likes'
  const picks = deckFor(actor, { ...state, filter: null, rewound: null }).filter(p => badgeFor(p))
  const likes = likersOf(actor, state)
  const head = `<div class="tt-seg"><button class="${seg === 'likes' ? 'on' : ''}" data-nc="seg" data-seg="likes">${likes.n} ${likes.n === 1 ? 'Like' : 'Likes'}</button><button class="${seg === 'picks' ? 'on' : ''}" data-nc="seg" data-seg="picks">${picks.length} Top Picks</button></div>`
  if (seg === 'likes') {
    if (!likes.n) return `${head}<div class="nc-empty tt-empty"><i class="fa-solid fa-heart"></i><strong>No likes yet</strong><span>Spot standout profiles and keep swiping.</span></div>`
    if (has(actor, 2)) {
      return `${head}<div class="tt-sub">Like them back to match instantly.</div>
      <div class="tt-grid">${likes.faces.map(p => `<button class="tt-pick" data-nc="profile" data-id="${esc(p.id)}">${pic(p)}<span class="tt-pick-info"><strong>${esc(p.name)}, ${esc(p.age)}</strong><small>${esc(miles(p))}</small></span></button>`).join('')}</div>`
    }
    return `${head}<div class="tt-sub">Upgrade to Gold to see people who already liked you.</div>
      <div class="tt-grid">${likes.faces.map(p => `<div class="tt-pick tt-blur">${pic(p)}</div>`).join('')}</div>
      <button class="tt-goldbtn" data-nc="plans" data-tier="gold">See Who Likes You</button>`
  }
  if (!picks.length) return `${head}<div class="nc-empty tt-empty"><i class="fa-solid fa-gem"></i><strong>No Top Picks today</strong><span>Featured profiles show up here. Check back tomorrow.</span></div>`
  return `${head}${has(actor, 2) ? '' : `<div class="tt-sub">Upgrade to ${esc(appName())} Gold™ for more Top Picks!</div>`}
    <div class="tt-grid">${picks.map(p => `<button class="tt-pick" data-nc="profile" data-id="${esc(p.id)}">${pic(p)}
      <span class="tt-pick-info"><strong>${esc(p.name)}, ${esc(p.age)}</strong>${p.intent ? `<small>${esc(p.intent)}</small>` : ''}</span>
      <span class="tt-badge sm${badgeFor(p) === 'Rare Find' ? ' rare' : ''}"><i class="fa-solid fa-gem"></i> ${esc(badgeFor(p))}</span></button>`).join('')}</div>
    <div class="tt-sub">Featured profiles of the day, picked just for you.</div>`
}

/* ------------------------------------------------------------- full profile */

function profileHtml (actor, p, state) {
  const all = photosOf(p)
  const n = Math.max(1, all.length)
  const page = state.pi && state.pi.id === p.id ? Math.min(state.pi.i, n - 1) : 0
  const swiped = !!swipesOf(actor)[p.id] || !!matchOf(actor, p.id)
  const section = (title, body) => (body ? `<section class="tt-sec"><h4>${title}</h4>${body}</section>` : '')
  const ess = [
    `<li><i class="fa-solid fa-location-dot"></i> ${esc(miles(p))}</li>`,
    p.job ? `<li><i class="fa-solid fa-briefcase"></i> ${esc(p.job)}</li>` : '',
    p.area ? `<li><i class="fa-solid fa-house"></i> Lives in ${esc(p.area)}</li>` : ''
  ].join('')
  const chips = vibeChips(p, 6)
  return `<div class="nc-profile tt-profile">
    <div class="nc-profile-photo tt-pphoto" data-id="${esc(p.id)}" data-pi="${page}" data-pn="${n}">${pic(p, '', page)}${bars(n, page)}${badgeHtml(p)}
      <button class="tt-down" data-nc="back" aria-label="Close profile"><i class="fa-solid fa-arrow-down"></i></button></div>
    <div class="nc-profile-body tt-pbody">
      <div class="tt-name dark"><strong>${esc(p.name)}</strong> <span>${esc(p.age)}</span></div>
      ${recentlyActive(p) ? '<div class="tt-active"><i></i> Recently Active</div>' : ''}
      ${section('Looking for', p.intent ? `<div class="tt-lookbig"><i class="fa-solid fa-fire-flame-curved"></i> ${esc(p.intent)}</div>` : '')}
      ${section('About me', p.bio ? `<p>${esc(p.bio)}</p>` : '')}
      ${section('Essentials', `<ul class="tt-ess">${ess}</ul>`)}
      ${section('Interests', chips ? `<div class="tt-chips out">${chips}</div>` : '')}
      ${p.prompts.map(x => `<section class="tt-sec tt-prompt"><h4>${esc(x.q)}</h4><p>${esc(x.a)}</p></section>`).join('')}
      <button class="tt-linkrow" data-nc="share">Share ${esc(p.name)}'s Profile<small>See what a friend thinks</small></button>
      <button class="tt-linkrow red" data-nc="report">Block ${esc(p.name)}</button>
      <button class="tt-linkrow red" data-nc="report">Report ${esc(p.name)}</button>
    </div>
  </div>
  ${swiped || state.from === 'chat' ? '' : actionsHtml(actor, state, { small: true })}`
}

/* ------------------------------------------------------------- messages */

function matchesHtml (actor, state) {
  const list = visibleMatches(actor)
  const fresh = list.filter(m => !m.msgs.some(x => x.from === 'me') && !m.msgs.length && m.status === 'matched')
  const rest = list.filter(m => !fresh.includes(m))
  const q = String(state.q ?? '').trim().toLowerCase()
  const search = `<label class="tt-search"><i class="fa-solid fa-magnifying-glass"></i><input type="text" data-nc-search placeholder="Search ${list.length} Matches" value="${esc(state.q ?? '')}" autocomplete="off"></label>`
  if (!list.length) return `${search}<div class="nc-empty tt-empty"><i class="fa-solid fa-comments"></i><strong>Get swiping</strong><span>When you match with other users they'll appear here, where you can send them a message.</span></div>`
  const row = (m) => {
    const p = profileById(m.id)
    const last = m.msgs.at(-1)
    const gone = m.status === 'drained'
    const line = gone ? 'This account no longer exists' : m.status === 'ghosted' ? `${p.name} unmatched you` : last ? `${last.from === 'me' ? '<i class="fa-solid fa-reply tt-you"></i> ' : ''}${esc(last.text)}` : 'Say something nice!'
    const yourTurn = !gone && m.status !== 'ghosted' && last && last.from !== 'me'
    return `<li data-name="${esc(p.name.toLowerCase())}"><button class="nc-row tt-row${m.unread ? ' unread' : ''}${gone ? ' gone' : ''}" data-nc="chat" data-id="${esc(m.id)}">
      ${pic(p, 'nc-avatar tt-av')}
      <span class="nc-row-main"><strong>${esc(p.name)}${yourTurn ? ' <em class="tt-turn">Your Turn</em>' : ''}${m.status === 'dateSet' ? ' <i class="fa-solid fa-calendar-check tt-datei"></i>' : ''}</strong><span>${line}</span></span>
      ${m.unread ? '<b class="tt-unread"></b>' : ''}
    </button></li>`
  }
  return `${search}
    <div class="tt-h2">New Matches</div>
    <div class="nc-fresh tt-fresh">${likesTile(actor, state)}${fresh.length ? fresh.map(m => {
      const p = profileById(m.id)
      return `<button class="nc-fresh-one tt-freshone" data-nc="chat" data-id="${esc(m.id)}" data-name="${esc(p.name.toLowerCase())}">${pic(p, 'tt-freshpic')}<span>${esc(p.name)}</span></button>`
    }).join('') : ''}</div>
    <div class="tt-h2">Messages</div>
    ${rest.length ? `<ul class="nc-rows tt-rows">${rest.map(row).join('')}</ul>` : '<div class="tt-sub left">No messages yet.</div>'}`
}

function likesTile (actor, state) {
  const l = likersOf(actor, state)
  if (!l.n) return ''
  return `<button class="nc-fresh-one tt-freshone tt-likestile" data-nc="tab" data-tab="likes">${l.faces[0] ? pic(l.faces[0], `tt-freshpic${has(actor, 2) ? '' : ' tt-blur'}`) : '<div class="tt-freshpic"></div>'}<b class="tt-likescount">${l.n}</b><span>${l.n} ${l.n === 1 ? 'Like' : 'Likes'}</span></button>`
}

function chatHtml (actor, m, state) {
  const p = profileById(m.id)
  const closed = ['drained', 'ghosted'].includes(m.status)
  let banner = ''
  if (m.status === 'date') banner = `<div class="nc-banner tt-banner"><i class="fa-regular fa-clock"></i><span>You asked ${esc(p.name)} out: ${esc(m.date?.place ?? 'somewhere')}${m.date?.when ? `, ${esc(m.date.when.toLowerCase())}` : ''}. Waiting on them…</span></div>`
  if (m.status === 'dateSet') {
    const move = isVampire(actor) && !m.hunt ? '<button class="tt-move" data-nc="move">Make your move</button>' : ''
    const moved = m.hunt && showGame() ? `<span class="tt-moved">${m.hunt.successes} ${m.hunt.successes === 1 ? 'success' : 'successes'} · ${esc(m.hunt.label)}</span>` : ''
    banner = `<div class="nc-banner tt-banner tt-banner-date"><i class="fa-solid fa-calendar-check"></i><span><strong>It's a date</strong>${esc(m.date?.place ?? '')}${m.date?.when ? ` · ${esc(m.date.when)}` : ''}</span>${move}${moved}</div>`
  }
  if (m.status === 'fed') banner = `<div class="nc-banner tt-banner"><i class="fa-solid fa-moon"></i><span>You met ${esc(p.name)}.</span></div>`
  if (m.status === 'drained') banner = '<div class="nc-banner tt-banner gone"><i class="fa-solid fa-user-slash"></i><span>This account no longer exists.</span></div>'
  if (m.status === 'ghosted') banner = `<div class="nc-banner tt-banner gone"><i class="fa-solid fa-heart-crack"></i><span>${esc(p.name)} unmatched you.</span></div>`

  const last = m.msgs.at(-1)
  const bubbles = m.msgs.map(x => `<div class="nc-msg tt-msg ${x.from === 'me' ? 'me' : 'them'}">${x.from === 'me' ? '' : pic(p, 'tt-bubav')}<span>${esc(x.text)}</span></div>`).join('')
  const sent = last?.from === 'me' && !m.waiting ? '<div class="tt-sent">Sent</div>' : ''
  const intro = `<div class="tt-intro">${pic(p, 'tt-introav')}<span>You matched with ${esc(p.name)}${m.matchedAt ? ` on ${esc(new Date(m.matchedAt).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', year: '2-digit' }))}` : ''}</span><small>${m.matchedAt ? esc(when(m.matchedAt)) + ' ago' : ''}</small></div>`
  const canAsk = m.status === 'matched'
  return `<header class="nc-head nc-head-chat tt-chathead">
      <button class="nc-icon-btn tt-back" data-nc="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button>
      <button class="nc-chat-who tt-who" data-nc="profile" data-id="${esc(p.id)}">${pic(p, 'nc-avatar-sm')}<strong>${esc(p.name)}</strong></button>
      <span class="nc-head-right">
        ${canAsk ? '<button class="nc-icon-btn tt-hicon" data-nc="ask" aria-label="Ask out" title="Ask out"><i class="fa-solid fa-calendar-plus"></i></button>' : ''}
        <button class="nc-icon-btn tt-hicon" data-nc="video" aria-label="Video chat" title="Video chat"><i class="fa-solid fa-video"></i></button>
        <button class="nc-icon-btn tt-hicon" data-nc="safety" aria-label="Safety Toolkit" title="Safety Toolkit"><i class="fa-solid fa-shield-halved"></i></button>
      </span>
    </header>
    ${banner}
    <div class="nc-thread tt-thread">${intro}${bubbles}${sent}${m.waiting && !closed ? `<div class="nc-msg tt-msg them nc-typing">${pic(p, 'tt-bubav')}<span><i></i><i></i><i></i></span></div>` : ''}</div>
    ${closed ? '' : `<form class="nc-compose tt-compose" data-nc="send"><span class="tt-gif">GIF</span><input type="text" name="text" placeholder="Type a message" autocomplete="off" maxlength="600"><button type="submit" class="tt-send">Send</button></form>`}
    ${state.sheet === 'ask' ? askSheet(p) : ''}${state.sheet === 'move' ? moveSheet(actor, p) : ''}${state.sheet === 'safety' ? safetySheet(p, closed) : ''}`
}

function safetySheet (p, closed) {
  return `<div class="nc-sheet-bg" data-nc="close"></div><div class="nc-sheet tt-sheet">
    <strong><i class="fa-solid fa-shield-halved"></i> Safety Toolkit</strong>
    <button class="tt-sheetrow" data-nc="profile" data-id="${esc(p.id)}"><i class="fa-solid fa-user"></i> View ${esc(p.name)}'s profile</button>
    ${closed ? '' : `<button class="tt-sheetrow red" data-nc="unmatch"><i class="fa-solid fa-heart-crack"></i> Unmatch</button>`}
    <button class="tt-sheetrow red" data-nc="report"><i class="fa-solid fa-flag"></i> Report</button>
    <button class="tt-sheetrow quiet" data-nc="close">Cancel</button>
  </div>`
}

/** Discovery Settings: what they're looking for filters the stack, like the real one's Relationship Goals. */
function discoverySheet (actor, state) {
  const deck = deckFor(actor, { ...state, filter: null, rewound: null })
  const far = deck.length ? Math.max(...deck.map(p => distanceOf(p))) : 0
  const goals = [...new Set(deck.map(p => p.intent).filter(Boolean))]
  return `<div class="nc-sheet-bg" data-nc="close"></div><div class="nc-sheet tt-sheet tt-disc">
    <strong>Discovery Settings</strong>
    <div class="tt-discrow"><span>Location</span><em>Las Vegas, NV</em></div>
    <div class="tt-discrow"><span>Maximum Distance</span><em>${Math.max(5, Math.ceil(far))} mi.</em></div>
    <div class="tt-discrow"><span>Show Me</span><em>Everyone</em></div>
    <div class="tt-h3">Relationship Goals</div>
    <div class="tt-chips out">${goals.map(g => `<button class="tt-chip${state.filter === g ? ' on' : ''}" data-nc="filter" data-intent="${esc(g)}">${esc(g)}</button>`).join('')}${state.filter ? '<button class="tt-chip" data-nc="clearfilter">Anyone</button>' : ''}</div>
    <button class="tt-save" data-nc="close">Done</button>
  </div>`
}

/* ------------------------------------------------------------- your profile */

function meHtml (actor) {
  const me = myProfile(actor)
  const filled = [me.photo, me.name, me.age, me.bio, me.lookingFor].filter(x => String(x ?? '').trim()).length
  const pct = Math.round((filled / 5) * 100)
  const sent = Object.values(swipesOf(actor)).filter(s => s.v !== 'pass').length
  return `<div class="tt-me">
    <div class="tt-ring" style="--pct:${pct}">${pic(me, 'tt-meav')}<span class="tt-pct">${pct}% complete</span></div>
    <div class="tt-name dark center"><strong>${esc(me.name || actor.name)}</strong>${me.age ? `, <span>${esc(me.age)}</span>` : ''} <i class="fa-solid fa-circle-check tt-verif"></i></div>
    <div class="tt-mebtns">
      <button data-nc="edit" class="small"><i class="fa-solid fa-gear"></i><span>Settings</span></button>
      <button data-nc="edit" class="main"><i class="fa-solid fa-pen"></i><span>Edit profile</span></button>
      <button data-nc="photo" class="small"><i class="fa-solid fa-camera"></i><span>Add media</span></button>
    </div>
    <div class="tt-stats"><span><strong>${sent}</strong> Likes sent</span><span><strong>${visibleMatches(actor).length}</strong> Matches</span></div>
    ${subOf(actor)
    ? `<button class="tt-upsell tt-upsell-on" data-nc="plans" data-tier="${subOf(actor).tier}"><span class="tt-plat">${FLAME('ttp')} ${esc(appName().toLowerCase())} <b class="tt-tier-${subOf(actor).tier}">${esc(TIERS[subOf(actor).tier].label.toUpperCase())}</b></span><small><i class="fa-solid fa-circle-check"></i> Active${freeBoostLeft(actor) ? ' · free Boost waiting' : ''}</small><em>Manage</em></button>`
    : `<button class="tt-upsell" data-nc="plans" data-tier="platinum"><span class="tt-plat">${FLAME('ttp')} ${esc(appName().toLowerCase())} <b>PLATINUM</b></span><small>Level up every action you take on ${esc(appName())}</small><em>Get ${esc(appName())} Platinum™</em></button>`}
    <div class="tt-dots"><i class="on"></i><i></i><i></i><i></i></div>
  </div>`
}

function editHtml (actor) {
  const me = myProfile(actor)
  return `<header class="nc-head tt-edithead"><strong>Edit Info</strong><button class="tt-done" data-nc="tab" data-tab="me">Done</button></header>
  <div class="nc-body"><form class="nc-me tt-editform" data-nc="meform">
    <button type="button" class="tt-editpic" data-nc="photo">${pic(me)}<span><i class="fa-solid fa-plus"></i></span></button>
    <div class="tt-h3">About ${esc(me.name || actor.name)}</div>
    <textarea name="bio" rows="3" maxlength="400" placeholder="About me">${esc(me.bio)}</textarea>
    <div class="tt-h3">Name on your profile</div><input type="text" name="name" value="${esc(me.name)}" maxlength="40">
    <div class="tt-h3">Age</div><input type="number" name="age" value="${esc(me.age)}" min="18" max="99">
    <div class="tt-h3">Relationship Goals</div><select name="lookingFor">${['Something tonight', 'Just tonight', 'No names, no strings', 'Something casual', 'New friends', 'Not sure yet', 'A long-term thing'].map(x => `<option${x === me.lookingFor ? ' selected' : ''}>${x}</option>`).join('')}</select>
    <input type="hidden" name="photo" value="${esc(me.photo)}">
    <button type="submit" class="tt-save">Save</button>
  </form></div>`
}

/* ------------------------------------------------------------- Plus / Gold / Platinum */

function plansHtml (actor, state) {
  const mine = subOf(actor)
  const t = TIERS[state.planTier] ?? TIERS[mine?.tier] ?? TIERS.platinum
  const current = mine?.tier === t.id
  const fmt = (n) => `$${n.toFixed(2)}`
  return `<div class="tt-plans tt-plans-${t.id}">
    <button class="tt-plans-x" data-nc="tab" data-tab="${['discover', 'explore', 'likes', 'matches', 'me'].includes(state.backTo) ? state.backTo : 'me'}" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>
    <div class="tt-plans-logo">${FLAME('ttq')}<b>${esc(appName().toLowerCase())}</b><em class="tt-tiertag tt-tier-${t.id}">${esc(t.label.toUpperCase())}</em></div>
    <div class="tt-plans-tabs">${Object.values(TIERS).map(x => `<button class="${x.id === t.id ? 'on' : ''}" data-nc="plantier" data-tier="${x.id}">${esc(x.label)}${mine?.tier === x.id ? ' <i class="fa-solid fa-circle-check"></i>' : ''}</button>`).join('')}</div>
    <div class="tt-plans-head">${current ? `You have ${esc(brand(t.id))}™` : `Upgrade to ${esc(brand(t.id))}™`}</div>
    <div class="tt-plans-price"><span>1 month</span><strong>${fmt(t.price)}<small>/mo</small></strong></div>
    <ul class="tt-feats">${FEATURES.map(f => `<li class="${f.rank <= t.rank ? 'yes' : 'no'}"><i class="fa-solid ${f.rank <= t.rank ? 'fa-check' : 'fa-lock'}"></i><span><strong>${esc(f.text)}</strong><small>${esc(f.sub)}</small></span></li>`).join('')}</ul>
    ${current
    ? '<button class="tt-plans-go quiet" data-nc="unsub">Cancel subscription</button>'
    : `<button class="tt-plans-go" data-nc="buy" data-tier="${t.id}"${state.paying ? ' disabled' : ''}>${state.paying ? 'Processing…' : `Continue · ${fmt(t.price)}`}</button>`}
    <p class="tt-fine">Charged to your checking account. ${mine && !current ? `Replaces ${esc(brand(mine.tier))}. ` : ''}Renews every month with your bills; cancel anytime in your profile.</p>
  </div>`
}

function boostSheet (actor) {
  return `<div class="nc-sheet-bg" data-nc="close"></div><div class="nc-sheet tt-sheet tt-boostsheet">
    <div class="tt-boostbolt"><i class="fa-solid fa-bolt"></i></div>
    <strong>Be a top profile in your area for 30 minutes to get more matches.</strong>
    <button class="tt-save tt-purple" data-nc="buyboost">1 Boost · $${BOOST_PRICE.toFixed(2)}</button>
    ${has(actor, 2) ? '' : `<button class="tt-sheetrow quiet" data-nc="plans" data-tier="gold">Get ${esc(appName())} Gold™ for a free Boost every month</button>`}
    <button class="tt-sheetrow quiet" data-nc="close">No thanks</button>
  </div>`
}

function noteSheet (p) {
  return `<div class="nc-sheet-bg" data-nc="close"></div><form class="nc-sheet tt-sheet tt-notesheet" data-nc="noteform">
    <strong><i class="fa-solid fa-star"></i> Super Like ${esc(p?.name ?? '')}</strong>
    <span class="tt-sub left">Add a note. They'll see it before you match.</span>
    <textarea name="note" rows="3" maxlength="140" placeholder="Say something nice…"></textarea>
    <button type="submit" class="tt-save tt-blue">Send Super Like</button>
  </form>`
}

/* ------------------------------------------------------------- it's a match */

function matchOverlay (actor, p) {
  const me = myProfile(actor)
  return `<div class="nc-itsamatch tt-match">
    <div class="tt-matchbg">${pic(p)}</div>
    <div class="tt-matchtitle">It's a<br>Match!</div>
    <div class="tt-matchsub">You and ${esc(p.name)} have liked each other.</div>
    <div class="nc-itsamatch-pics tt-matchpics">${pic(me, 'nc-avatar-xl')}${pic(p, 'nc-avatar-xl')}</div>
    <form class="tt-matchsay" data-nc="matchsay"><input type="text" name="text" placeholder="Say something nice!" autocomplete="off" maxlength="600"><button type="submit">Send</button></form>
    <button class="tt-keep" data-nc="tab" data-tab="discover"><i class="fa-solid fa-fire-flame-curved"></i> Keep Swiping</button>
  </div>`
}

/* ------------------------------------------------------------- render */

export function renderTinder (el, actor, state, ctx) {
  if (!actor) {
    el.innerHTML = `<div class="nc nc--t nc-solo">${topBar(state)}<div class="nc-empty tt-empty"><i class="fa-solid fa-user-slash"></i><strong>No character</strong><span>Pick a character to use ${esc(appName())}.</span></div></div>`
    return
  }
  const hunger = isVampire(actor) ? hungerOf(actor) : 0
  state.screen ??= 'discover'
  state.tier = subOf(actor)?.tier ?? null
  const s = state.screen
  let body = ''
  let full = false
  if (s === 'chat') {
    const m = matchOf(actor, state.candId)
    if (!m || !profileById(m.id)) { state.screen = 'matches'; return renderTinder(el, actor, state, ctx) }
    body = chatHtml(actor, m, state)
    full = true
    if (m.unread) markRead(actor, m.id)
  } else if (s === 'profile') {
    const p = profileById(state.candId)
    if (!p) { state.screen = 'discover'; return renderTinder(el, actor, state, ctx) }
    body = profileHtml(actor, p, state)
    full = true
  } else if (s === 'match') {
    const p = profileById(state.candId)
    body = p ? matchOverlay(actor, p) : ''
    full = true
  } else if (s === 'edit') {
    body = editHtml(actor)
    full = true
  } else if (s === 'plans') {
    body = plansHtml(actor, state)
    full = true
  } else {
    const inner = s === 'matches' ? matchesHtml(actor, state) : s === 'me' ? meHtml(actor) : s === 'explore' ? exploreHtml(actor, state) : s === 'likes' ? likesHtml(actor, state) : homeHtml(actor, state)
    const icon = (nc, i, label, extra = '') => `<button class="nc-icon-btn tt-hicon" data-nc="${nc}" ${extra} aria-label="${label}" title="${label}"><i class="fa-solid ${i}"></i></button>`
    const right = s === 'discover' ? icon('tab', 'fa-bell', 'Notifications', 'data-tab="matches"') + icon('discovery', 'fa-sliders', 'Discovery Settings')
      : s === 'matches' || s === 'likes' ? icon('safetyinfo', 'fa-shield-halved', 'Safety Center')
        : s === 'me' ? icon('safetyinfo', 'fa-shield-halved', 'Safety Center') + icon('edit', 'fa-gear', 'Settings') : ''
    body = topBar(state, { right }) + `<div class="nc-body tt-body">${inner}</div>`
  }
  const picks = s !== 'likes' && deckFor(actor, { filter: null }).some(p => badgeFor(p))
  const noteFor = state.sheet === 'note' ? profileById(state.noteFor) : null
  const sheet = state.sheet === 'discovery' && !full ? discoverySheet(actor, state)
    : state.sheet === 'boost' ? boostSheet(actor)
      : noteFor ? noteSheet(noteFor) : ''
  el.innerHTML = `<div class="nc nc--t nc-h${hunger} nc-screen-${s}${showGame() ? ' tt-showgame' : ''}">${body}${full ? '' : tabbar(s, unreadCount(actor), picks)}${sheet}</div>`
  wire(el, actor, state, ctx)
  if (s === 'chat') { const t = el.querySelector('.nc-thread'); if (t) t.scrollTop = t.scrollHeight }
}

function go (state, ctx, patch) { Object.assign(state, { sheet: null }, patch); ctx.rerender() }

const extraFor = (actor, state, note = '') => (id) => ({ likedYou: likersOf(actor, state).ids.has(id), note })

async function swipeById (actor, state, ctx, id, kind, note = '') {
  const hunger = isVampire(actor) ? hungerOf(actor) : 0
  if (kind === 'pass' && setting('beastSwipes') !== false && beastOverrides(hunger, Math.random())) {
    kind = 'like'
    toast('Your thumb slipped. Or something did.')
  }
  await swipe(actor, id, kind, extraFor(actor, state, note)(id))
  state.lastSwipe = { id, kind }
  state.rewound = null
  go(state, ctx, { screen: state.from === 'likes' ? 'likes' : 'discover', candId: null, from: null })
}

function wire (el, actor, state, ctx) {
  const root = el.querySelector('.nc')
  root.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-nc]')
    if (!b || b.tagName === 'FORM' || b.tagName === 'INPUT') return
    const what = b.dataset.nc
    if (what === 'tab') return go(state, ctx, { screen: b.dataset.tab, candId: null, from: null })
    if (what === 'back') {
      if (state.screen === 'profile' && state.from === 'chat') return go(state, ctx, { screen: 'chat', from: null })
      if (state.screen === 'profile' && state.from && state.from !== 'profile') return go(state, ctx, { screen: state.from, candId: null, from: null })
      return go(state, ctx, { screen: state.screen === 'chat' ? 'matches' : 'discover', candId: null, from: null })
    }
    if (what === 'profile') { ev.stopPropagation(); return go(state, ctx, { screen: 'profile', candId: b.dataset.id, from: state.screen === 'profile' ? state.from : state.screen }) }
    if (what === 'chat') return go(state, ctx, { screen: 'chat', candId: b.dataset.id })
    if (what === 'game') { await game.settings.set(MODULE_ID, 'showGame', !showGame()); return ctx.rerender() }
    if (what === 'swipe') {
      const topId = state.screen === 'profile' ? state.candId : [...el.querySelectorAll('.nc-card')].at(-1)?.dataset.id
      if (b.dataset.kind === 'shot' && has(actor, 3) && topId) return go(state, ctx, { sheet: 'note', noteFor: topId })
      if (state.screen === 'profile') return swipeById(actor, state, ctx, state.candId, b.dataset.kind)
      return doSwipe(el, actor, state, ctx, b.dataset.kind, { extra: extraFor(actor, state) })
    }
    if (what === 'plans') return go(state, ctx, { screen: 'plans', planTier: b.dataset.tier || null, backTo: state.screen === 'plans' ? state.backTo : state.screen })
    if (what === 'plantier') return go(state, ctx, { planTier: b.dataset.tier })
    if (what === 'buy') {
      state.paying = true; ctx.rerender()
      const res = await subscribe(actor, b.dataset.tier)
      state.paying = false
      if (['paid', 'covered'].includes(res?.status)) { toast(`Welcome to ${brand(b.dataset.tier)}™`); return go(state, ctx, { screen: 'me' }) }
      toast(failWords(res))
      return ctx.rerender()
    }
    if (what === 'unsub') { await cancel(actor); toast('Your subscription has been cancelled.'); return go(state, ctx, { screen: 'me' }) }
    if (what === 'buyboost') {
      b.disabled = true
      const res = await payForBoost(actor)
      if (['paid', 'covered', 'free'].includes(res?.status)) { await boost(actor); toast('You\'re being Boosted! More people will see you for the next 30 minutes.'); return go(state, ctx, {}) }
      toast(failWords(res))
      return go(state, ctx, {})
    }
    if (what === 'rewind') {
      const last = state.lastSwipe
      if (!last) return
      b.disabled = true
      if (!has(actor, 1)) return go(state, ctx, { screen: 'plans', planTier: 'plus', backTo: state.screen })
      if (await unswipe(actor, last.id)) { state.lastSwipe = null; state.rewound = last.id; return ctx.rerender() }
      toast('Too late to take that one back.')
      state.lastSwipe = null
      return ctx.rerender()
    }
    if (what === 'boost') {
      const left = boostLeft(boostUntil(actor))
      if (left > 0) return toast(`You're being Boosted. ${Math.ceil(left / 60000)} min left.`)
      if (freeBoostLeft(actor)) {
        await payForBoost(actor); await boost(actor)
        toast('Your free monthly Boost is on! More people will see you for the next 30 minutes.')
        return ctx.rerender()
      }
      return go(state, ctx, { sheet: 'boost' })
    }
    if (what === 'seg') return go(state, ctx, { seg: b.dataset.seg })
    if (what === 'video') return toast('Face to Face isn\'t turned on for this match yet.')
    if (what === 'discovery') return go(state, ctx, { sheet: 'discovery' })
    if (what === 'safetyinfo') return toast('Safety Center: meet in public, tell a friend, stay sober enough to leave.')
    if (what === 'filter') return go(state, ctx, { screen: 'discover', filter: b.dataset.intent, rewound: null, sheet: state.sheet === 'discovery' ? 'discovery' : null })
    if (what === 'clearfilter') return go(state, ctx, { filter: null })
    if (what === 'ask') return go(state, ctx, { sheet: 'ask' })
    if (what === 'move') return go(state, ctx, { sheet: 'move' })
    if (what === 'safety') return go(state, ctx, { sheet: 'safety' })
    if (what === 'close') return go(state, ctx, {})
    if (what === 'edit') return go(state, ctx, { screen: 'edit' })
    if (what === 'share') return toast('Profile link copied.')
    if (what === 'report') { go(state, ctx, {}); return toast('Thanks. We\'ll look into it.') }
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
  root.addEventListener('input', (ev) => {
    if (!ev.target.matches('[data-nc-search]')) return
    state.q = ev.target.value
    const q = state.q.trim().toLowerCase()
    root.querySelectorAll('.tt-rows > li, .tt-freshone').forEach(li => { li.hidden = !!q && !String(li.dataset.name ?? '').includes(q) })
  })
  root.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const f = ev.target
    const data = Object.fromEntries(new FormData(f).entries())
    if (f.dataset.nc === 'send' || f.dataset.nc === 'matchsay') {
      const text = String(data.text ?? '').trim()
      if (!text) return
      f.querySelector('input').value = ''
      await sendMessage(actor, state.candId, text)
      if (f.dataset.nc === 'matchsay') go(state, ctx, { screen: 'chat' })
    } else if (f.dataset.nc === 'noteform') {
      const id = state.noteFor
      const note = String(data.note ?? '').trim()
      state.sheet = null
      if (state.screen === 'profile') return swipeById(actor, state, ctx, id, 'shot', note)
      ctx.rerender()
      return doSwipe(el, actor, state, ctx, 'shot', { extra: extraFor(actor, state, note) })
    } else if (f.dataset.nc === 'askform') {
      const place = String(data.place || data.placeOther || '').trim() || 'Somewhere quiet'
      await askDate(actor, state.candId, { place, when: data.when })
      go(state, ctx, {})
    } else if (f.dataset.nc === 'meform') {
      await saveMe(actor, { name: data.name, age: data.age, bio: data.bio, lookingFor: data.lookingFor, photo: data.photo })
      toast('Profile saved')
      go(state, ctx, { screen: 'me' })
    }
  })
  wireCard(el, actor, state, ctx)
  wirePhotoTaps(el, state, ctx)
}

/** The profile page's big photo: tap the left or right side for the previous or next picture. */
function wirePhotoTaps (el, state, ctx) {
  const ph = el.querySelector('.tt-pphoto')
  if (!ph) return
  ph.addEventListener('click', (e) => {
    if (e.target.closest('button')) return
    const n = Number(ph.dataset.pn) || 1
    if (n < 2) return
    const r = ph.getBoundingClientRect()
    const i = Number(ph.dataset.pi) || 0
    const next = e.clientX - r.left > r.width / 2 ? Math.min(n - 1, i + 1) : Math.max(0, i - 1)
    if (next !== i) { state.pi = { id: ph.dataset.id, i: next }; ctx.rerender() }
  })
}

/** Drag the top card like Tinder: past ~90px it goes; a tap on its left or right side flips the picture. */
function wireCard (el, actor, state, ctx) {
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
    // The stamp fades in with the distance, like the real one.
    card.style.setProperty('--lean', String(Math.min(1, Math.max(Math.abs(dx), dy < 0 ? -dy : 0) / 110)))
  })
  const end = (e) => {
    if (!dragging) return
    dragging = false
    card.classList.remove('dragging')
    const kind = dy < -90 && Math.abs(dx) < 70 ? 'shot' : dx > 90 ? 'like' : dx < -90 ? 'pass' : null
    if (kind) return doSwipe(el, actor, state, ctx, kind, { dx, dy })
    card.style.transform = ''; card.dataset.lean = ''; card.style.removeProperty('--lean')
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6 && e?.type === 'pointerup') {
      const n = Number(card.dataset.pn) || 1
      const r = card.getBoundingClientRect()
      const right = e.clientX - r.left > r.width / 2
      const i = Number(card.dataset.pi) || 0
      if (n < 2) { card.classList.remove('tt-nudge-l', 'tt-nudge-r'); void card.offsetWidth; card.classList.add(right ? 'tt-nudge-r' : 'tt-nudge-l'); return }
      const next = right ? Math.min(n - 1, i + 1) : Math.max(0, i - 1)
      if (next !== i) { state.pi = { id: card.dataset.id, i: next }; ctx.rerender() }
    }
  }
  card.addEventListener('pointerup', end)
  card.addEventListener('pointercancel', end)
}
