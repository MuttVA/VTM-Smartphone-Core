/**
 * Dead Drop: the player's side. 0.4 look (Poorly picked "Signal + DoorDash"):
 *   Chats   one row per job, like a messenger's chat list (filter: All / Offers / Running / Done)
 *   Board   open work anyone can pick up
 *   Rep     your record, like a driver rating
 * Tapping an offer opens the job sheet over a map (slide to take it); a running job opens its
 * encrypted chat; the chat's pinned card opens the sheet.
 *
 * A phone can stand for more than one character (a player who owns two): every list covers all of
 * them, each row says whose it is, and taking a job takes it as the character it was offered to.
 */

import { jobsFor, statsFor, canAccept, payLine, money, JOB_TYPES, typeOf, payoutFor, boardFor, giverKey, trustWith, trustList, coldEntry, TRUST_TIERS, REP_TIERS, hasSpot } from './rules.js'
import { MODULE_ID, getJobs, getJob, getCold, request, appName, faceOf, actorName, nowCtx, chatMembers, chatOpen, chatOf } from './store.js'
import { chatScreen, bindChat, unreadIn } from './chat.js'
import { miniMapHtml, mountMiniMaps, tripLine } from './minimap.js'

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const STAMPS = { done: 'Paid', failed: 'Blown', cancelled: 'Called off', expired: 'Went cold' }
const stampOf = (job) => (job.status === 'done' && job.grade === 'messy' ? 'Messy' : job.status === 'done' && job.grade === 'bonus' ? 'Bonus' : STAMPS[job.status] ?? job.status)

/** 0.4: risk as words, not blood drops. */
export const RISK_WORDS = ['', 'Low risk', 'Some risk', 'High risk', 'Very high risk', 'Deadly']
export function riskFangs (risk) {
  const r = Math.max(1, Math.min(5, Number(risk) || 1))
  return `<span class="hj-risk is-r${r}">${RISK_WORDS[r]}</span>`
}

export function mugshot (job, size = '') {
  const img = job.giverImg || faceOf(job.giverActorId)
  const initial = esc((job.giverName || '?').trim().charAt(0).toUpperCase())
  return img
    ? `<span class="hj-mug ${size}"><img src="${esc(img)}" alt=""></span>`
    : `<span class="hj-mug ${size} is-blank">${initial}</span>`
}

/** 0.4: the header is the app's name in plain type, like a real app; no drawn mark. */
export function logo () { return '' }

export function ago (at) {
  if (!at) return ''
  const m = Math.round((Date.now() - at) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

/** "8:22 PM" today, "Yesterday", a weekday this week, else a date. */
function stamp (at) {
  if (!at) return ''
  const d = new Date(at)
  const now = new Date()
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(now) - day(d)) / 86400000)
  if (diff <= 0) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (diff === 1) return 'Yesterday'
  if (diff < 7) return d.toLocaleDateString([], { weekday: 'short' })
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

const first = (name) => String(name ?? '').split(' ')[0]

/** Pay the short way, for a row: "$5,000", or the boon when there's no cash. */
function payShort (job) {
  if (job.pay.cash) return money(job.pay.cash)
  if (job.pay.boon) return `${job.pay.boon} boon`
  return ''
}

/** Which of my characters a job is about: the one in the crew, else the one it's offered to. */
function whoseJob (job, actors) {
  return actors.find(a => job.crew.includes(a.id)) ?? actors.find(a => job.offeredTo.includes(a.id) && !job.declined.includes(a.id)) ?? actors[0]
}

/** A character's standing with a job's giver, for canAccept. */
function standingOf (job, actorId) {
  return { tier: trustWith(getJobs(), actorId, giverKey(job)).id, cold: !!coldEntry(getCold(), giverKey(job), actorId, nowCtx()) }
}

/** Offers, running jobs and history across all my characters, each with whose it is. */
function myLists (jobs, actors) {
  const out = { offers: [], active: [], history: [] }
  for (const a of actors) {
    const m = jobsFor(jobs, a.id)
    for (const k of Object.keys(out)) for (const j of m[k]) if (!out[k].some(x => x.job.id === j.id)) out[k].push({ job: j, actor: a })
  }
  return out
}

/** The open board across my characters: each job once, as the character best placed to take it. */
function myBoard (jobs, actors, mine) {
  const cold = getCold()
  const ctx = nowCtx()
  const taken = new Set([...mine.offers, ...mine.active].map(x => x.job.id))
  const best = new Map()
  for (const a of actors) {
    const list = boardFor(jobs, a.id, { tierOf: key => trustWith(jobs, a.id, key).id, coldOf: key => !!coldEntry(cold, key, a.id, ctx) })
    for (const e of list) {
      if (taken.has(e.job.id) || jobs.find(j => j.id === e.job.id)?.crew.some(id => actors.some(x => x.id === id))) continue
      const prev = best.get(e.job.id)
      if (!prev || (prev.locked && !e.locked)) best.set(e.job.id, { ...e, actor: a })
    }
  }
  return [...best.values()].sort((x, y) => (x.locked - y.locked) || (y.job.offeredAt - x.job.offeredAt))
}

// ------------------------------------------------------------------ the chat list (home)

function lastLine (job) {
  return chatOpen(job) ? chatOf(job.id).at(-1) ?? null : null
}

function row (job, actor, kind, many, { locked = false, mine = [] } = {}) {
  const line = lastLine(job)
  const unread = (kind === 'offer' || kind === 'active') && chatOpen(job) && chatMembers(job).includes(actor.id) ? unreadIn(job.id, mine) : 0
  const at = line?.at || (kind === 'history' ? job.resolvedAt : kind === 'active' ? job.acceptedAt : job.offeredAt) || job.createdAt
  const tag = kind === 'offer' ? '<span class="dd-tag is-offer">Offer</span>'
    : kind === 'active' ? '<span class="dd-tag is-run">Running</span>'
      : kind === 'board' ? `<span class="dd-tag is-board">${locked ? '<i class="fa-solid fa-lock"></i> ' : ''}Board</span>`
        : `<span class="dd-tag is-${job.status}${job.grade ? ` is-${job.grade}` : ''}">${stampOf(job)}</span>`
  let preview
  if (line) {
    const who = line.sys ? '' : !line.by ? `${first(job.giverName)}: ` : mine.includes(line.by) ? 'You: ' : `${first(actorName(line.by))}: `
    preview = who + line.text.replace(/\u{1F4CD}️?\s*/u, '')
  } else if (kind === 'history') {
    preview = job.status === 'done' ? 'Paid · chat deleted' : 'Chat deleted'
  } else if (kind === 'board') {
    preview = locked ? `Only for people ${first(job.giverName)} calls ${TRUST_TIERS[job.minTrust].label.toLowerCase()}` : job.pitch || 'Anyone can take it.'
  } else {
    preview = job.pitch || JOB_TYPES[typeOf(job)].label
  }
  const whose = many ? `<span class="dd-for">${esc(first(actor.name))}</span>` : ''
  return `<button class="dd-row${kind === 'history' ? ' is-closed' : ''}${locked ? ' is-locked' : ''}" data-open="${esc(job.id)}" data-as="${esc(actor.id)}" data-kind="${kind}">
    ${mugshot(job, 'is-row')}
    <span class="dd-row-main">
      <span class="dd-r1"><b>${esc(job.giverName)}</b><time class="${unread ? 'is-new' : ''}">${esc(stamp(at))}</time></span>
      <span class="dd-r2"><span class="dd-t">${esc(job.title)}</span><span class="dd-pay">${esc(payShort(job))}</span></span>
      <span class="dd-r3">${tag}${whose}<span class="dd-t">${esc(preview)}</span>${unread ? `<b class="dd-dot">${unread}</b>` : ''}</span>
    </span>
  </button>`
}

const FILTERS = [['all', 'All'], ['offers', 'Offers'], ['running', 'Running'], ['done', 'Done']]

function chatsBody (mine, many, state, ids) {
  const f = state.filter ?? 'all'
  const rows = []
  if (f === 'all' || f === 'offers') rows.push(...mine.offers.map(x => ({ ...x, kind: 'offer' })))
  if (f === 'all' || f === 'running') rows.push(...mine.active.map(x => ({ ...x, kind: 'active' })))
  if (f === 'all' || f === 'done') rows.push(...mine.history.map(x => ({ ...x, kind: 'history' })))
  const when = (x) => lastLine(x.job)?.at || x.job.resolvedAt || x.job.acceptedAt || x.job.offeredAt || x.job.createdAt
  rows.sort((a, b) => (a.kind === 'history') - (b.kind === 'history') || when(b) - when(a))
  const shown = f === 'all' ? rows.slice(0, mine.offers.length + mine.active.length + 8) : rows
  const chips = `<div class="dd-chips">${FILTERS.map(([id, label]) => {
    const n = id === 'offers' ? mine.offers.length : 0
    return `<button class="dd-chip${f === id ? ' on' : ''}" data-filter="${id}">${label}${n ? ` ${n}` : ''}</button>`
  }).join('')}</div>`
  const empty = {
    all: ['fa-regular fa-comments', 'No jobs yet', 'When someone has work for you, it shows up here as a chat.'],
    offers: ['fa-regular fa-envelope', 'No offers', 'Work comes to those who get known.'],
    running: ['fa-solid fa-mug-hot', 'Nothing running', 'Take an offer and it lands here.'],
    done: ['fa-regular fa-folder-open', 'Nothing done yet', 'Finished jobs stay here. Their chats don\'t.']
  }[f]
  return chips + (shown.length
    ? `<div class="dd-list">${shown.map(x => row(x.job, x.actor, x.kind, many, { mine: ids })).join('')}</div><p class="dd-e2e"><i class="fa-solid fa-lock"></i> Chats are end-to-end encrypted</p>`
    : `<div class="dd-empty"><i class="${empty[0]}"></i><b>${empty[1]}</b><span>${empty[2]}</span></div>`)
}

function boardBody (board, many) {
  return board.length
    ? `<p class="dd-hint">Open work. Whoever takes it first gets it.</p><div class="dd-list">${board.map(b => row(b.job, b.actor, 'board', many, { locked: b.locked })).join('')}</div>`
    : '<div class="dd-empty"><i class="fa-solid fa-thumbtack"></i><b>The board is bare</b><span>Jobs anyone can take show up here. The ones from people who trust you come first.</span></div>'
}

function tabBar (state, counts) {
  const tab = (id, icon, label, n) => `<button class="dd-tab${state.tab === id ? ' on' : ''}" data-tab="${id}"><span class="dd-tab-i"><i class="${icon}"></i>${n ? `<b class="dd-dot">${n}</b>` : ''}</span>${label}</button>`
  return `<nav class="dd-tabs">${tab('chats', 'fa-regular fa-comment', 'Chats', counts.chats)}${tab('board', 'fa-solid fa-thumbtack', 'Board', counts.board)}${tab('rep', 'fa-regular fa-star', 'Rep', 0)}</nav>`
}

function avatarOf (actor) {
  const img = actor?.img && !/mystery-man|default/i.test(actor.img) ? actor.img : null
  return img ? `<span class="dd-me"><img src="${esc(img)}" alt=""></span>` : `<span class="dd-me is-blank">${esc((actor?.name ?? '?').charAt(0))}</span>`
}

function homeScreen (actors, state) {
  const jobs = getJobs()
  const many = actors.length > 1
  const ids = actors.map(a => a.id)
  const mine = myLists(jobs, actors)
  const board = myBoard(jobs, actors, mine)
  if (!['chats', 'board', 'rep'].includes(state.tab)) state.tab = !mine.offers.length && !mine.active.length && board.some(b => !b.locked) ? 'board' : 'chats'
  const unreadJobs = [...mine.offers, ...mine.active].filter(x => chatOpen(x.job) && unreadIn(x.job.id, ids)).length
  const counts = { chats: Math.max(unreadJobs, mine.offers.length), board: board.filter(b => !b.locked).length }
  const repActor = actors.find(a => a.id === state.repActor) ?? actors[0]
  let title = appName()
  let body
  if (state.tab === 'board') { title = 'Board'; body = boardBody(board, many) } else if (state.tab === 'rep') { title = 'Rep'; body = repBody(actors, repActor, mine) } else body = chatsBody(mine, many, state, ids)
  return `<header class="dd-head"><h1>${esc(title)}</h1>${state.tab === 'chats' ? avatarOf(actors[0]) : ''}</header>
    <div class="hj-body dd-body">${body}</div>
    ${tabBar(state, counts)}`
}

// ------------------------------------------------------------------ rep

function repBody (actors, actor, mine) {
  const jobs = getJobs()
  const stats = statsFor(jobs, actor.id)
  const tierIdx = Math.max(0, REP_TIERS.findIndex(t => t.label === stats.rep.label))
  const stars = tierIdx ? `<span class="dd-stars" title="${esc(stats.rep.label)}">${'<i class="fa-solid fa-star"></i>'.repeat(Math.min(5, tierIdx))}${'<i class="fa-regular fa-star"></i>'.repeat(Math.max(0, 5 - tierIdx))}</span>` : '<span class="dd-new">New</span>'
  const span = stats.rep.ceil - stats.rep.floor
  const pct = stats.rep.next && span > 0 ? Math.round(100 * (stats.done - stats.rep.floor) / span) : 100
  // Earnings over the last 7 nights (by the night the job was settled).
  const days = []
  const today = new Date()
  for (let i = 6; i >= 0; i--) { const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i); days.push({ start: d.getTime(), end: d.getTime() + 86400000, label: d.toLocaleDateString([], { weekday: 'narrow' }), cash: 0 }) }
  for (const j of jobs) {
    if (j.status !== 'done' || !(j.present ?? j.crew).includes(actor.id)) continue
    const d = days.find(x => j.resolvedAt >= x.start && j.resolvedAt < x.end)
    if (d) d.cash += j.paid?.each?.[actor.id] ?? j.paid?.cash ?? 0
  }
  const week = days.reduce((s, d) => s + d.cash, 0)
  const top = Math.max(1, ...days.map(d => d.cash))
  const chart = `<div class="dd-chart">${days.map((d, i) => `<i class="${i === 6 ? 'is-today' : ''}" style="height:${d.cash ? Math.max(6, Math.round(100 * d.cash / top)) : 2}%" title="${esc(money(d.cash))}"></i>`).join('')}</div><div class="dd-days">${days.map(d => `<span>${esc(d.label)}</span>`).join('')}</div>`
  const cold = getCold()
  const ctx = nowCtx()
  const list = trustList(jobs, actor.id)
  const givers = list.length
    ? list.map(g => {
      const c = coldEntry(cold, g.key, actor.id, ctx)
      return `<li class="dd-trust${c ? ' is-cold' : ''}">${mugshot({ giverName: g.name, giverImg: g.img, giverActorId: g.actorId }, 'is-s')}<span class="dd-trust-n"><b>${esc(g.name)}</b><small>${c ? `<i class="fa-solid fa-snowflake"></i> Not answering${c.until ? ` till night ${c.until}` : ' for now'}` : g.tier.bonus ? `+${Math.round(g.tier.bonus * 100)}% pay` : g.tier.next ? `${g.tier.toNext} more to ${esc(g.tier.next)}` : 'As close as it gets'}</small></span><em class="dd-pill is-t${g.tier.id}">${esc(g.tier.label)}</em></li>`
    }).join('')
    : '<li class="dd-muted">Nobody yet.</li>'
  const switcher = actors.length > 1 ? `<div class="dd-chips is-center">${actors.map(a => `<button class="dd-chip${a.id === actor.id ? ' on' : ''}" data-rep="${esc(a.id)}">${esc(first(a.name))}</button>`).join('')}</div>` : ''
  const past = mine.history.filter(x => x.actor.id === actor.id)
  return `${switcher}<section class="dd-prof">${avatarOf(actor).replace('dd-me', 'dd-me is-xl')}<b>${esc(actor.name)}</b>${stars}
      <small>${esc(stats.rep.label)}${stats.rep.next ? ` · ${stats.rep.toNext} more job${stats.rep.toNext === 1 ? '' : 's'} to ${esc(stats.rep.next)}` : ''}</small>
      <span class="dd-bar"><i style="width:${Math.max(4, Math.min(100, pct))}%"></i></span></section>
    <div class="dd-tiles"><div><b>${stats.done}</b>jobs done</div><div><b>${esc(money(stats.cash))}</b>earned</div><div><b>${stats.boons}</b>boons</div><div><b>${stats.failed}</b>blown</div></div>
    <div class="dd-lab"><span>Earnings, last 7 nights</span><span>${esc(money(week))}</span></div>
    ${chart}
    <div class="dd-lab"><span>Who trusts you</span></div>
    <ul class="dd-trusts">${givers}</ul>
    ${past.length ? `<div class="dd-lab"><span>Past jobs</span></div><div class="dd-list">${past.map(x => row(x.job, x.actor, 'history', false)).join('')}</div>` : ''}`
}

// ------------------------------------------------------------------ the job sheet

function myLocation (ctx) {
  try { return ctx.phone?.getLocation?.(game.user) ?? game.modules.get('vtm-chronicle-phone')?.api?.getLocation?.(game.user) ?? null } catch { return null }
}

function jobScreen (actors, state, ctx) {
  const job = getJob(state.jobId)
  if (!job) { state.screen = 'home'; return homeScreen(actors, state) }
  const actor = actors.find(a => a.id === state.asActor && (job.crew.includes(a.id) || job.offeredTo.includes(a.id) || job.open)) ?? whoseJob(job, actors)
  state.asActor = actor.id
  const t = JOB_TYPES[typeOf(job)]
  const inCrew = job.crew.includes(actor.id)
  const verdict = canAccept(job, actor.id, standingOf(job, actor.id))
  const myTier = trustWith(getJobs(), actor.id, giverKey(job))
  const passed = job.declined.includes(actor.id) && !inCrew
  const each = payoutFor({ ...job, crew: inCrew ? job.crew : [...job.crew, actor.id] })
  const inChat = chatOpen(job) && chatMembers(job).includes(actor.id)
  const unread = inChat ? unreadIn(job.id, actors.map(a => a.id)) : 0
  const closed = !!STAMPS[job.status]
  const me = myLocation(ctx)
  const spot = hasSpot(job.place) ? job.place : null
  const trip = spot && me ? tripLine(me, spot) : null
  const map = spot ? miniMapHtml({ spot, me, cls: 'is-top' }) : ''
  const mapsOn = !!game.modules.get('vtm-chronicle-phone-map')?.active
  const extras = [job.pay.split === 'split' && job.crewMax > 1 && job.pay.cash ? (inCrew || job.crew.length ? `split · ${money(each.cash)} each` : 'split') : '', job.pay.cash && job.pay.boon ? `+ a ${job.pay.boon} boon` : '', myTier.bonus && job.pay.cash && !closed ? `+${Math.round(myTier.bonus * 100)}% trust` : ''].filter(Boolean).join(' · ')
  const big = job.pay.cash ? money(job.pay.cash) : job.pay.boon ? `${job.pay.boon} boon` : 'Favor'
  const facts = [
    trip ? `<div><b>${esc(trip.dist)}</b>${esc(trip.time)}</div>` : job.place ? `<div><b>${esc(job.place.area || 'In town')}</b>${spot ? 'on the map' : 'no pin yet'}</div>` : '',
    `<div><b>${job.crew.length} of ${job.crewMax}</b>crew</div>`,
    `<div><b>${esc(job.deadline || 'Tonight')}</b>due</div>`
  ].filter(Boolean).join('')
  const crew = job.crew.length ? `<div class="dd-sec">Crew</div><div class="dd-crew">${job.crew.map(id => `<span class="dd-face">${mugshot({ giverName: actorName(id), giverActorId: id }, 'is-s')}<span>${esc(actorName(id))}</span></span>`).join('')}</div>` : ''
  const steps = inCrew && job.steps.length
    ? `<div class="dd-sec">The job <span>${job.steps.filter(s => s.done).length} of ${job.steps.length}</span></div><ul class="dd-steps">${job.steps.map(s => `<li><label class="dd-step${s.done ? ' is-done' : ''}"><input type="checkbox" data-step="${esc(s.id)}"${s.done ? ' checked' : ''}${job.status !== 'active' || state.busy ? ' disabled' : ''}><span>${esc(s.text)}</span></label></li>`).join('')}</ul>`
    : ''
  const brief = inCrew && job.brief ? `<div class="dd-sec">Details</div><p class="dd-brief">${esc(job.brief).replace(/\n/g, '<br>')}</p>` : ''
  const lockedNote = !inCrew && (job.brief || job.steps.length) && (verdict === 'accept' || verdict === 'join') ? '<p class="dd-note"><i class="fa-solid fa-lock"></i> The details come once you\'re in.</p>' : ''
  let take = ''
  if (!closed && (verdict === 'accept' || verdict === 'join')) {
    take = `<div class="dd-slide${state.busy ? ' is-busy' : ''}" data-slide><span class="dd-knob"><i class="fa-solid fa-chevron-right"></i></span><span class="dd-slide-t">${state.busy ? 'Taking it…' : verdict === 'join' ? 'Slide to join the crew' : 'Slide to take the job'}</span></div>`
  } else if (verdict === 'full' && !inCrew && !closed) {
    take = '<p class="dd-note">The crew is full.</p>'
  } else if (verdict === 'locked') {
    take = `<p class="dd-note"><i class="fa-solid fa-lock"></i> ${esc(first(job.giverName))} only gives this to people they call ${esc(TRUST_TIERS[job.minTrust].label.toLowerCase())}. You're ${esc(myTier.label.toLowerCase())}.</p>`
  } else if (verdict === 'cold') {
    take = `<p class="dd-note"><i class="fa-solid fa-snowflake"></i> ${esc(first(job.giverName))} isn't taking your calls right now.</p>`
  }
  const canPass = !closed && !inCrew && !passed && job.offeredTo.includes(actor.id)
  const buttons = [
    inChat ? `<button class="dd-ghost" data-act="chat"><i class="fa-solid fa-lock"></i> Open chat${unread ? `<b class="dd-dot">${unread}</b>` : ''}</button>` : '',
    spot && mapsOn ? '<button class="dd-ghost" data-act="map"><i class="fa-solid fa-diamond-turn-right"></i> Directions</button>' : '',
    canPass ? `<button class="dd-ghost" data-act="decline"${state.busy ? ' disabled' : ''}>Pass</button>` : ''
  ].filter(Boolean)
  const myCash = job.paid?.each?.[actor.id] ?? job.paid?.cash ?? 0
  const result = closed
    ? `<div class="dd-result is-${job.status}${job.grade ? ` is-${job.grade}` : ''}"><b>${esc(stampOf(job))}</b><span>${job.status === 'done' && job.paid ? [myCash ? `${money(myCash)} paid in` : '', job.paid.boon ? `${esc(job.giverName)} owes you a ${esc(job.paid.boon)} boon` : ''].filter(Boolean).join(' · ') : ''}</span>${job.outcome ? `<p>${esc(job.outcome)}</p>` : ''}</div>`
    : ''
  const pitch = !inChat && job.pitch ? `<p class="dd-pitch">${esc(job.pitch).replace(/\n/g, '<br>')}</p>` : ''
  return `<div class="dd-job${map ? ' has-map' : ''}">
    ${map}
    <button class="dd-back" data-act="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button>
    <div class="dd-sheet hj-body">
      ${map ? '<span class="dd-grab"></span>' : ''}
      <div class="dd-kick"><i class="${t.icon}"></i> ${esc(t.label)} · ${riskFangs(job.risk)}${actors.length > 1 ? ` · for ${esc(first(actor.name))}` : ''}</div>
      <h2 class="dd-title">${esc(job.title)}</h2>
      <div class="dd-giver">${mugshot(job, 'is-s')}<span>${esc(job.giverName)} <small>· calls you ${esc(myTier.label.toLowerCase())}</small></span></div>
      ${result}
      <div class="dd-money"><b>${esc(big)}</b>${extras ? `<span>${esc(extras)}</span>` : ''}</div>
      <div class="dd-facts">${facts}</div>
      ${job.place && !trip ? `<div class="dd-place"><i class="fa-solid fa-location-dot"></i> ${esc(job.place.label)}</div>` : job.place ? `<div class="dd-place"><i class="fa-solid fa-location-dot"></i> ${esc(job.place.label)}${job.place.area ? ` · ${esc(job.place.area)}` : ''}</div>` : ''}
      ${pitch}
      ${crew}${brief}${steps}${lockedNote}
      ${buttons.length ? `<div class="dd-ghosts">${buttons.join('')}</div>` : ''}
      ${take}
    </div>
  </div>`
}

function coreSound (name) {
  try { game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.(name) } catch { /* sound is a nicety */ }
}

/** Slide to take: drag the knob to the end (or tap it twice quickly, for a mouse that can't drag well). */
function bindSlide (root, onDone) {
  const track = root.querySelector('[data-slide]')
  const knob = track?.querySelector('.dd-knob')
  if (!track || !knob || track.classList.contains('is-busy')) return
  let startX = 0
  let dx = 0
  let dragging = false
  let lastTap = 0
  const max = () => track.clientWidth - knob.offsetWidth - 8
  const set = (x) => { knob.style.left = `${4 + x}px`; track.style.setProperty('--dd-fill', `${Math.round(100 * x / Math.max(1, max()))}%`) }
  knob.addEventListener('pointerdown', (e) => { dragging = true; startX = e.clientX; dx = 0; knob.setPointerCapture?.(e.pointerId); track.classList.add('is-drag') })
  knob.addEventListener('pointermove', (e) => { if (!dragging) return; dx = Math.max(0, Math.min(max(), e.clientX - startX)); set(dx) })
  const end = () => {
    if (!dragging) return
    dragging = false
    track.classList.remove('is-drag')
    if (dx >= max() * 0.85) { set(max()); onDone(); return }
    if (dx < 4) { const now = Date.now(); if (now - lastTap < 450) { set(max()); onDone(); return } lastTap = now }
    set(0)
  }
  knob.addEventListener('pointerup', end)
  knob.addEventListener('pointercancel', end)
}

/** actors: the characters this phone stands for (see charactersOf in store.js). */
export function renderPlayer (el, actors, state, ctx) {
  if (!actors.length) {
    el.innerHTML = `<div class="hj dd"><header class="dd-head"><h1>${esc(appName())}</h1></header><div class="hj-body dd-body"><div class="dd-empty"><i class="fa-solid fa-user-slash"></i><b>No character on this phone</b><span>Ask the Storyteller to assign you one.</span></div></div></div>`
    return
  }
  let chatJob = null
  let chatMe = null
  if (state.screen === 'chat') {
    chatJob = getJob(state.jobId)
    const ids = chatJob ? chatMembers(chatJob) : []
    chatMe = actors.find(a => a.id === state.asActor && ids.includes(a.id))?.id ?? actors.find(a => ids.includes(a.id))?.id ?? null
    if (!chatJob || (!chatMe && chatOpen(chatJob))) state.screen = 'job'
    else if (!chatMe) chatMe = actors.find(a => chatJob.crew.includes(a.id) || chatJob.offeredTo.includes(a.id))?.id ?? actors[0].id
    if (chatMe) state.asActor = chatMe
  }
  if (state.screen !== 'chat' && state.screen !== 'job') state.screen = 'home'
  const key = `${state.screen}:${state.jobId ?? ''}:${state.tab ?? ''}:${state.filter ?? ''}`
  const scroll = el.querySelector('.hj-body')?.scrollTop ?? 0
  const sameScreen = el.dataset.hjScreen === key
  const html = state.screen === 'chat' ? chatScreen(chatJob, chatMe, state) : state.screen === 'job' ? jobScreen(actors, state, ctx) : homeScreen(actors, state)
  el.innerHTML = `<div class="hj dd hj-screen-${state.screen}">${html}</div>`
  el.dataset.hjScreen = key
  const root = el.firstElementChild
  if (state.screen === 'chat') {
    bindChat(root, chatJob, chatMe, state, {
      back: () => { state.screen = 'home'; state.chatDraft = ''; state.chatFocus = false; ctx.rerender() },
      job: () => { state.screen = 'job'; ctx.rerender() },
      rerender: () => ctx.rerender(),
      openApp: ctx.openApp
    })
    mountMiniMaps(root)
    return
  }
  if (sameScreen) { const b = root.querySelector('.hj-body'); if (b) b.scrollTop = scroll }
  mountMiniMaps(root)
  root.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { state.tab = b.dataset.tab; ctx.rerender() }))
  root.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => { state.filter = b.dataset.filter; ctx.rerender() }))
  root.querySelectorAll('[data-rep]').forEach(b => b.addEventListener('click', () => { state.repActor = b.dataset.rep; ctx.rerender() }))
  root.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
    const job = getJob(b.dataset.open)
    state.jobId = b.dataset.open
    state.asActor = b.dataset.as
    // A running job opens its chat; an offer, the board and old jobs open the sheet.
    state.screen = b.dataset.kind === 'active' && job && chatOpen(job) && chatMembers(job).includes(b.dataset.as) ? 'chat' : 'job'
    ctx.rerender()
  }))
  const act = (name, fn) => root.querySelector(`[data-act="${name}"]`)?.addEventListener('click', fn)
  act('back', () => { state.screen = 'home'; ctx.rerender() })
  const run = async (op, payload, onOk) => {
    state.busy = true
    ctx.rerender()
    const res = await request(op, payload)
    state.busy = false
    if (res?.status === 'offline') ui.notifications.warn(`${appName()}: no Storyteller is online to take that. Try again when one is.`)
    else if (res?.status !== 'ok') ui.notifications.warn(`${appName()}: that didn't go through${{ full: ' (the crew is full)', closed: ' (the job is over)', locked: ' (they don\'t trust you enough yet)', cold: ' (they aren\'t taking your calls)' }[res?.reason] ?? ''}.`)
    else onOk?.(res)
    ctx.rerender()
  }
  const as = () => state.asActor
  bindSlide(root, () => run('accept', { jobId: state.jobId, actorId: as() }, () => { state.tab = 'chats'; state.screen = 'chat'; coreSound('confirm') }))
  act('decline', () => run('decline', { jobId: state.jobId, actorId: as() }, () => { state.screen = 'home' }))
  act('chat', () => { state.screen = 'chat'; ctx.rerender() })
  act('map', () => {
    const job = getJob(state.jobId)
    if (hasSpot(job?.place)) ctx.openApp?.('vtm-chronicle-phone-map', { focus: { lat: job.place.lat, lng: job.place.lng, label: `Job: ${job.title}` } })
  })
  root.querySelectorAll('[data-step]').forEach(box => box.addEventListener('change', () => {
    run('step', { jobId: state.jobId, stepId: box.dataset.step, done: box.checked, actorId: as() })
  }))
}

export { MODULE_ID }
