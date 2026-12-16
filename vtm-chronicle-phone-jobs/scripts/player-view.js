/**
 * Hustle: the player's side. Offers from SPCs, the job you're on, and your rep.
 *
 * A phone can stand for more than one character (a player who owns two): every list covers all of
 * them, each card says whose it is, and taking a job takes it as the character it was offered to.
 */

import { jobsFor, statsFor, canAccept, payLine, money, JOB_TYPES, typeOf, payoutFor, boardFor, giverKey, trustWith, trustList, coldEntry, TRUST_TIERS } from './rules.js'
import { MODULE_ID, getJobs, getJob, getCold, request, appName, faceOf, actorName, nowCtx, chatMembers, chatOpen, chatOf } from './store.js'
import { chatScreen, bindChat, unreadIn } from './chat.js'

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const STAMPS = { done: 'Paid', failed: 'Blown', cancelled: 'Called off', expired: 'Went cold' }
const stampOf = (job) => (job.status === 'done' && job.grade === 'messy' ? 'Messy' : job.status === 'done' && job.grade === 'bonus' ? 'Bonus' : STAMPS[job.status] ?? job.status)

export function riskFangs (risk) {
  let out = ''
  for (let i = 1; i <= 5; i++) out += `<i class="fa-solid fa-droplet${i <= risk ? ' on' : ''}"></i>`
  return `<span class="hj-risk" title="Risk ${risk} of 5">${out}</span>`
}

export function mugshot (job, size = '') {
  const img = job.giverImg || faceOf(job.giverActorId)
  const initial = esc((job.giverName || '?').trim().charAt(0).toUpperCase())
  return img
    ? `<span class="hj-mug ${size}"><img src="${esc(img)}" alt=""></span>`
    : `<span class="hj-mug ${size} is-blank">${initial}</span>`
}

/** The app's mark: the black envelope with the fang seal (icons/dead-drop.svg). */
export function logo () {
  return `<img class="hj-logo" src="modules/${MODULE_ID}/icons/dead-drop.svg" alt="">`
}

export function ago (at) {
  if (!at) return ''
  const m = Math.round((Date.now() - at) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.round(h / 24)}d ago`
}

function placeLine (job) {
  if (!job.place) return ''
  return `<div class="hj-place"><i class="fa-solid fa-location-dot"></i> ${esc(job.place.label)}${job.place.area ? ` <span class="hj-muted">· ${esc(job.place.area)}</span>` : ''}</div>`
}

/** Which of my characters a job is about: the one in the crew, else the one it's offered to. */
function whoseJob (job, actors) {
  return actors.find(a => job.crew.includes(a.id)) ?? actors.find(a => job.offeredTo.includes(a.id) && !job.declined.includes(a.id)) ?? actors[0]
}

/** A character's standing with a job's giver, for canAccept. */
function standingOf (job, actorId) {
  const s = { tier: trustWith(getJobs(), actorId, giverKey(job)).id, cold: !!coldEntry(getCold(), giverKey(job), actorId, nowCtx()) }
  return s
}

function jobCard (job, actor, kind, many, { locked = false } = {}) {
  const t = JOB_TYPES[typeOf(job)]
  const verdict = kind === 'offer' || kind === 'board' ? canAccept(job, actor.id, standingOf(job, actor.id)) : null
  const stamp = kind === 'history' ? `<span class="hj-stamp is-${job.status}${job.grade ? ` is-${job.grade}` : ''}">${stampOf(job)}</span>` : ''
  const done = job.steps.filter(s => s.done).length
  const progress = kind === 'active' && job.steps.length
    ? `<span class="hj-progress" title="${done} of ${job.steps.length} done"><i style="width:${Math.round(100 * done / job.steps.length)}%"></i></span>`
    : ''
  const whose = many ? `<span class="hj-chip">${esc(actor.name.split(' ')[0])}</span>` : ''
  const when = kind === 'offer' || kind === 'board' ? `<span class="hj-when">${ago(job.offeredAt)}</span>` : ''
  const unread = (kind === 'offer' || kind === 'active') && chatOpen(job) && chatMembers(job).includes(actor.id) ? unreadIn(job.id, [actor.id]) : 0
  const lock = unread ? `<span class="hj-chip is-msg"><i class="fa-solid fa-lock"></i> ${unread}</span>` : ''
  return `<button class="hj-card is-${kind}${locked ? ' is-locked' : ''}" data-open="${esc(job.id)}" data-as="${esc(actor.id)}">
    ${mugshot(job)}
    <span class="hj-card-main">
      <span class="hj-card-from">${esc(job.giverName)}${when}${verdict === 'join' ? ' <span class="hj-chip is-hot">Crew wanted</span>' : ''}${lock}${locked ? ` <span class="hj-chip is-lock"><i class="fa-solid fa-lock"></i> ${esc(TRUST_TIERS[job.minTrust].label)}</span>` : ''}${whose}</span>
      <span class="hj-card-title">${esc(job.title)}</span>
      <span class="hj-card-meta"><i class="${t.icon}"></i> ${esc(t.label)} · <b class="hj-gold">${esc(payLine(job))}</b></span>
      ${progress}
    </span>
    ${stamp || riskFangs(job.risk)}
  </button>`
}

/** Offers, running jobs and history across all my characters, each with whose it is. */
function myLists (jobs, actors) {
  const out = { offers: [], active: [], history: [] }
  for (const a of actors) {
    const m = jobsFor(jobs, a.id)
    for (const k of Object.keys(out)) for (const j of m[k]) if (!out[k].some(x => x.job.id === j.id)) out[k].push({ job: j, actor: a })
  }
  const by = (k) => (x, y) => (y.job[k] || y.job.createdAt) - (x.job[k] || x.job.createdAt)
  out.offers.sort(by('offeredAt'))
  out.active.sort(by('acceptedAt'))
  out.history.sort(by('resolvedAt'))
  return out
}

function tabs (state, counts) {
  const tab = (id, icon, label, n) => `<button class="hj-tab${state.tab === id ? ' on' : ''}" data-tab="${id}"><i class="${icon}"></i>${label}${n ? `<b class="hj-dot">${n}</b>` : ''}</button>`
  return `<nav class="hj-tabs">${tab('offers', 'fa-solid fa-envelope-open-text', 'Offers', counts.offers)}${tab('board', 'fa-solid fa-thumbtack', 'Board', counts.board)}${tab('active', 'fa-solid fa-crosshairs', 'On it', counts.active)}${tab('record', 'fa-solid fa-crown', 'Rep', 0)}</nav>`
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

function homeScreen (actors, state) {
  const jobs = getJobs()
  const many = actors.length > 1
  const mine = myLists(jobs, actors)
  const repActor = actors.find(a => a.id === state.repActor) ?? actors[0]
  const stats = statsFor(jobs, repActor.id)
  const board = myBoard(jobs, actors, mine)
  if (!state.tab) state.tab = mine.active.length && !mine.offers.length ? 'active' : !mine.offers.length && board.some(b => !b.locked) ? 'board' : 'offers'
  let body = ''
  if (state.tab === 'offers') {
    body = mine.offers.length
      ? mine.offers.map(x => jobCard(x.job, x.actor, 'offer', many)).join('')
      : `<div class="hj-empty"><i class="fa-solid fa-phone-slash"></i><p>Nobody's calling.</p><p class="hj-muted">Work comes to those who get known. Keep your phone close.</p></div>`
  } else if (state.tab === 'board') {
    body = board.length
      ? `<p class="hj-hint">Work anyone can pick up. Whoever takes it first gets it.</p>${board.map(b => jobCard(b.job, b.actor, 'board', many, { locked: b.locked })).join('')}`
      : `<div class="hj-empty"><i class="fa-solid fa-thumbtack"></i><p>The board is bare.</p><p class="hj-muted">Jobs anyone can take show up here. The ones from people who trust you come first.</p></div>`
  } else if (state.tab === 'active') {
    body = mine.active.length
      ? mine.active.map(x => jobCard(x.job, x.actor, 'active', many)).join('')
      : `<div class="hj-empty"><i class="fa-solid fa-mug-hot"></i><p>No job on.</p><p class="hj-muted">Take an offer and it lands here, with the spot on your map.</p></div>`
  } else {
    const switcher = many ? `<div class="hj-segs is-inline">${actors.map(a => `<button class="hj-seg${a.id === repActor.id ? ' on' : ''}" data-rep="${esc(a.id)}">${esc(a.name.split(' ')[0])}</button>`).join('')}</div>` : ''
    body = switcher + recordBody(stats, mine.history.filter(x => x.actor.id === repActor.id), repActor)
  }
  const chipStats = statsFor(jobs, actors[0].id)
  return `<header class="hj-head">${logo()}<span class="hj-title">${esc(appName())}</span><span class="hj-rep-chip" title="Your rep">${esc(chipStats.rep.label)}</span></header>
    <div class="hj-body">${body}</div>
    ${tabs(state, { offers: mine.offers.length, active: mine.active.length, board: board.filter(b => !b.locked).length })}`
}

function recordBody (stats, history, actor) {
  const jobs = getJobs()
  const cold = getCold()
  const ctx = nowCtx()
  const list = trustList(jobs, actor.id)
  const givers = list.length
    ? list.map(g => {
      const c = coldEntry(cold, g.key, actor.id, ctx)
      return `<li class="hj-giver${c ? ' is-cold' : ''}">${mugshot({ giverName: g.name, giverImg: g.img, giverActorId: g.actorId }, 'is-s')}<span><b class="hj-giver-name">${esc(g.name)}</b><small>${c ? `<i class="fa-solid fa-snowflake"></i> Not answering${c.until ? ` till night ${c.until}` : ' for now'}` : g.tier.next ? `${g.tier.toNext} more to ${esc(g.tier.next)}` : 'As close as it gets'}${g.tier.bonus ? ` · +${Math.round(g.tier.bonus * 100)}% pay` : ''}</small></span><em class="hj-tier is-t${g.tier.id}">${esc(g.tier.label)}</em></li>`
    }).join('')
    : '<li class="hj-muted">Nobody yet.</li>'
  const span = stats.rep.ceil - stats.rep.floor
  const pct = stats.rep.next && span > 0 ? Math.round(100 * (stats.done - stats.rep.floor) / span) : 100
  return `<section class="hj-rep">
      <div class="hj-rep-name">${esc(actor.name)}</div>
      <div class="hj-rep-tier">${esc(stats.rep.label)}</div>
      <span class="hj-progress is-wide"><i style="width:${Math.max(4, Math.min(100, pct))}%"></i></span>
      ${stats.rep.next ? `<div class="hj-muted">${stats.rep.toNext} more job${stats.rep.toNext === 1 ? '' : 's'} to ${esc(stats.rep.next)}</div>` : '<div class="hj-muted">Everyone in town knows the name.</div>'}
      <div class="hj-stats">
        <span><b>${stats.done}</b>done</span>
        <span><b class="hj-gold">${money(stats.cash)}</b>earned</span>
        <span><b>${stats.boons}</b>boons</span>
        <span><b>${stats.failed}</b>blown</span>
      </div>
    </section>
    <div class="hj-label">Who trusts you</div>
    <ul class="hj-givers">${givers}</ul>
    <div class="hj-label">Past jobs</div>
    ${history.length ? history.map(x => jobCard(x.job, x.actor, 'history', false)).join('') : '<p class="hj-muted">Nothing yet.</p>'}`
}

function detailScreen (actors, state) {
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
  const crew = job.crew.map(id => `<span class="hj-crew-face">${mugshot({ giverName: actorName(id), giverActorId: id }, 'is-s')}<span>${esc(actorName(id))}</span></span>`).join('')
  const map = job.place && Number.isFinite(job.place.lat) && game.modules.get('vtm-chronicle-phone-map')?.active ? `<button class="hj-btn is-ghost" data-act="map"><i class="fa-solid fa-map-location-dot"></i> Show on map</button>` : ''
  // 0.3: the job's own encrypted chat (no more Messages texts). Open while the job runs; gone when it ends.
  const inChat = chatOpen(job) && chatMembers(job).includes(actor.id)
  const unread = inChat ? unreadIn(job.id, actors.map(a => a.id)) : 0
  // 0.3.2: while the chat is open the pitch lives there, not on this page: a peek at the latest line opens it.
  const last = inChat ? chatOf(job.id).filter(l => !l.sys).at(-1) : null
  const peek = inChat
    ? `<button class="hj-chat-peek" data-act="chat"><span class="hj-chat-peek-head"><i class="fa-solid fa-lock"></i> Encrypted chat${unread ? `<b class="hj-dot">${unread} new</b>` : ''}</span>${last ? `<span class="hj-chat-peek-line"><b>${esc((last.by ? actorName(last.by) : job.giverName).split(' ')[0])}:</b> ${esc(last.text.replace(/\u{1F4CD}\uFE0F?\s*/u, ''))}</span>` : '<span class="hj-chat-peek-line hj-muted">No messages yet.</span>'}</button>`
    : ''
  const text = ''
  const steps = inCrew && job.steps.length
    ? `<div class="hj-label">The job <span class="hj-muted">${job.steps.filter(s => s.done).length}/${job.steps.length}</span></div><ul class="hj-steps">${job.steps.map(s => `<li><label class="hj-step${s.done ? ' is-done' : ''}"><input type="checkbox" data-step="${esc(s.id)}"${s.done ? ' checked' : ''}${job.status !== 'active' || state.busy ? ' disabled' : ''}><span>${esc(s.text)}</span></label></li>`).join('')}</ul>`
    : ''
  const brief = inCrew && job.brief ? `<div class="hj-label">Details</div><p class="hj-brief">${esc(job.brief).replace(/\n/g, '<br>')}</p>` : ''
  const locked = !inCrew && (job.brief || job.steps.length) && (verdict === 'accept' || verdict === 'join')
    ? '<p class="hj-locked"><i class="fa-solid fa-lock"></i> The details come once you\'re in.</p>' : ''
  let actions = ''
  if (verdict === 'accept' || verdict === 'join') {
    actions = `<div class="hj-actions"><button class="hj-btn is-go" data-act="accept"${state.busy ? ' disabled' : ''}><i class="fa-solid fa-handshake"></i> ${verdict === 'join' ? 'Join the crew' : 'Take the job'}</button>${passed || !job.offeredTo.includes(actor.id) ? '' : `<button class="hj-btn is-ghost" data-act="decline"${state.busy ? ' disabled' : ''}>Pass</button>`}</div>`
  } else if (verdict === 'full' && !inCrew) {
    actions = '<p class="hj-muted hj-center">The crew is full.</p>'
  } else if (verdict === 'locked') {
    actions = `<p class="hj-locked"><i class="fa-solid fa-lock"></i> ${esc(job.giverName.split(' ')[0])} only gives this to people they call ${esc(TRUST_TIERS[job.minTrust].label.toLowerCase())}. You're ${esc(myTier.label.toLowerCase())}.</p>`
  } else if (verdict === 'cold') {
    actions = `<p class="hj-locked"><i class="fa-solid fa-snowflake"></i> ${esc(job.giverName.split(' ')[0])} isn't taking your calls right now.</p>`
  }
  const stamp = STAMPS[job.status] ? `<div class="hj-big-stamp is-${job.status}${job.grade ? ` is-${job.grade}` : ''}">${stampOf(job)}</div>` : ''
  const myCash = job.paid?.each?.[actor.id] ?? job.paid?.cash ?? 0
  const paid = job.status === 'done' && job.paid ? `<p class="hj-paid">${myCash ? `<b class="hj-gold">${money(myCash)}</b> paid in` : ''}${job.paid.cash && job.paid.boon ? ' · ' : ''}${job.paid.boon ? `${esc(job.giverName)} owes you a ${esc(job.paid.boon)} boon` : ''}</p>` : ''
  const forWho = actors.length > 1 ? `<div class="hj-for">for ${esc(actor.name)}</div>` : ''
  return `<header class="hj-head"><button class="hj-icon-btn" data-act="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button><span class="hj-title is-small"><i class="${t.icon}"></i> ${esc(t.label)}</span>${riskFangs(job.risk)}</header>
    <div class="hj-body">
      <div class="hj-col-a">
      <section class="hj-slab is-${job.status}">
        ${mugshot(job, 'is-l')}
        <div class="hj-slab-from">${esc(job.giverName)}</div>
        <h2 class="hj-slab-title">${esc(job.title)}</h2>
        ${forWho}
        ${stamp}
      </section>
      ${inChat ? peek : job.pitch ? `<blockquote class="hj-pitch">${esc(job.pitch).replace(/\n/g, '<br>')}</blockquote>` : ''}
      <div class="hj-facts">
        ${placeLine(job)}
        ${job.deadline ? `<div><i class="fa-solid fa-hourglass-half"></i> ${esc(job.deadline)}</div>` : ''}
        <div><i class="fa-solid fa-sack-dollar"></i> <b class="hj-gold">${esc(payLine(job))}</b>${job.pay.split === 'split' && job.crewMax > 1 && job.pay.cash ? ` <span class="hj-muted">(${money(each.cash)} each so far)</span>` : ''}${myTier.bonus && job.pay.cash && OPEN_OR_DRAFT(job) ? ` <span class="hj-chip is-trust">+${Math.round(myTier.bonus * 100)}% trust</span>` : ''}</div>
        ${job.giverActorId || job.giverName ? `<div><i class="fa-solid fa-handshake-simple"></i> ${esc(job.giverName.split(' ')[0])} calls you <b>${esc(myTier.label.toLowerCase())}</b></div>` : ''}
        ${job.crewMax > 1 ? `<div><i class="fa-solid fa-people-group"></i> Crew of up to ${job.crewMax}</div>` : ''}
      </div>
      ${paid}
      ${job.outcome && STAMPS[job.status] ? `<blockquote class="hj-pitch is-last">${esc(job.outcome)}</blockquote>` : ''}
      </div>
      <div class="hj-col-b">
      ${crew ? `<div class="hj-label">Crew</div><div class="hj-crew is-names">${crew}</div>` : ''}
      ${brief}
      ${steps}
      ${locked}
      ${actions}
      ${map || text ? `<div class="hj-actions is-row">${map}${text}</div>` : ''}
      </div>
    </div>`
}

const OPEN_OR_DRAFT = (job) => ['offered', 'active'].includes(job.status)

function coreSound (name) {
  try { game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.(name) } catch { /* sound is a nicety */ }
}

/** actors: the characters this phone stands for (see charactersOf in store.js). */
export function renderPlayer (el, actors, state, ctx) {
  if (!actors.length) {
    el.innerHTML = `<div class="hj"><header class="hj-head">${logo()}<span class="hj-title">${esc(appName())}</span></header><div class="hj-body"><div class="hj-empty"><i class="fa-solid fa-user-slash"></i><p>No character on this phone.</p><p class="hj-muted">Ask the Storyteller to assign you one.</p></div></div></div>`
    return
  }
  const scroll = el.querySelector('.hj-body')?.scrollTop ?? 0
  const sameScreen = el.dataset.hjScreen === `${state.screen}:${state.jobId ?? ''}:${state.tab ?? ''}`
  let chatJob = null
  let chatMe = null
  if (state.screen === 'chat') {
    chatJob = getJob(state.jobId)
    const ids = chatJob ? chatMembers(chatJob) : []
    chatMe = actors.find(a => a.id === state.asActor && ids.includes(a.id))?.id ?? actors.find(a => ids.includes(a.id))?.id ?? null
    // Not (or no longer) in this chat: show the job page. A closed chat still shows "deleted itself" to whoever was in it.
    if (!chatJob || (!chatMe && chatOpen(chatJob))) state.screen = 'job'
    else if (!chatMe) chatMe = actors.find(a => chatJob.crew.includes(a.id) || chatJob.offeredTo.includes(a.id))?.id ?? actors[0].id
    if (chatMe) state.asActor = chatMe
  }
  el.innerHTML = `<div class="hj hj-screen-${state.screen}">${state.screen === 'chat' ? chatScreen(chatJob, chatMe, state) : state.screen === 'job' ? detailScreen(actors, state) : homeScreen(actors, state)}</div>`
  el.dataset.hjScreen = `${state.screen}:${state.jobId ?? ''}:${state.tab ?? ''}`
  if (sameScreen) { const b = el.querySelector('.hj-body'); if (b) b.scrollTop = scroll }
  const root = el.firstElementChild
  if (state.screen === 'chat') {
    bindChat(root, chatJob, chatMe, state, { back: () => { state.screen = 'job'; state.chatDraft = ''; state.chatFocus = false; ctx.rerender() }, rerender: () => ctx.rerender(), openApp: ctx.openApp })
    return
  }
  root.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { state.tab = b.dataset.tab; ctx.rerender() }))
  root.querySelectorAll('[data-rep]').forEach(b => b.addEventListener('click', () => { state.repActor = b.dataset.rep; ctx.rerender() }))
  root.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { state.screen = 'job'; state.jobId = b.dataset.open; state.asActor = b.dataset.as; ctx.rerender() }))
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
  act('accept', () => run('accept', { jobId: state.jobId, actorId: as() }, () => { state.tab = 'active'; coreSound('confirm') }))
  act('decline', () => run('decline', { jobId: state.jobId, actorId: as() }, () => { state.screen = 'home' }))
  act('map', () => {
    const job = getJob(state.jobId)
    if (job?.place) ctx.openApp?.('vtm-chronicle-phone-map', { focus: { lat: job.place.lat, lng: job.place.lng, label: `Job: ${job.title}` } })
  })
  act('chat', () => { state.screen = 'chat'; ctx.rerender() })
  root.querySelectorAll('[data-step]').forEach(box => box.addEventListener('change', () => {
    run('step', { jobId: state.jobId, stepId: box.dataset.step, done: box.checked, actorId: as() })
  }))
}

export { MODULE_ID }
