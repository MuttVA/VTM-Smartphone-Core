/**
 * Hustle: the player's side. Offers from SPCs, the job you're on, and your record.
 */

import { jobsFor, statsFor, canAccept, payLine, money, JOB_TYPES, typeOf, payoutFor } from './rules.js'
import { MODULE_ID, getJobs, getJob, request, appName, faceOf, actorName } from './store.js'

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const STAMPS = { done: 'Paid', failed: 'Blown', cancelled: 'Called off', expired: 'Went cold' }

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

export function logo () {
  return `<svg class="hj-logo" viewBox="0 0 32 32" aria-hidden="true"><defs><linearGradient id="hjg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff2e88"/><stop offset="1" stop-color="#b3001b"/></linearGradient></defs><rect x="2" y="2" width="28" height="28" rx="8" fill="url(#hjg)"/><path d="M9 9v14M23 9v14M9 16h14" stroke="#fff" stroke-width="3" stroke-linecap="round"/><path d="M13 22l1.5 4 1.5-4M17 22l1.5 4 1.5-4" fill="#fff"/></svg>`
}

function placeLine (job) {
  if (!job.place) return ''
  return `<div class="hj-place"><i class="fa-solid fa-location-dot"></i> ${esc(job.place.label)}${job.place.area ? ` <span class="hj-muted">· ${esc(job.place.area)}</span>` : ''}</div>`
}

function jobCard (job, actorId, kind) {
  const t = JOB_TYPES[typeOf(job)]
  const verdict = kind === 'offer' ? canAccept(job, actorId) : null
  const stamp = kind === 'history' ? `<span class="hj-stamp is-${job.status}">${STAMPS[job.status] ?? job.status}</span>` : ''
  return `<button class="hj-card is-${kind}" data-open="${esc(job.id)}">
    ${mugshot(job)}
    <span class="hj-card-main">
      <span class="hj-card-from">${esc(job.giverName)}${verdict === 'join' ? ' <span class="hj-chip is-hot">Crew wanted</span>' : ''}</span>
      <span class="hj-card-title">${esc(job.title)}</span>
      <span class="hj-card-meta"><i class="${t.icon}"></i> ${esc(t.label)} · <b class="hj-gold">${esc(payLine(job))}</b></span>
    </span>
    ${stamp || riskFangs(job.risk)}
  </button>`
}

function tabs (state, counts) {
  const tab = (id, icon, label, n) => `<button class="hj-tab${state.tab === id ? ' on' : ''}" data-tab="${id}"><i class="${icon}"></i>${label}${n ? `<b class="hj-dot">${n}</b>` : ''}</button>`
  return `<nav class="hj-tabs">${tab('offers', 'fa-solid fa-envelope-open-text', 'Offers', counts.offers)}${tab('active', 'fa-solid fa-crosshairs', 'On the job', counts.active)}${tab('record', 'fa-solid fa-crown', 'Rep', 0)}</nav>`
}

function homeScreen (actor, state) {
  const jobs = getJobs()
  const mine = jobsFor(jobs, actor.id)
  const stats = statsFor(jobs, actor.id)
  if (!state.tab) state.tab = mine.active.length && !mine.offers.length ? 'active' : 'offers'
  let body = ''
  if (state.tab === 'offers') {
    body = mine.offers.length
      ? mine.offers.map(j => jobCard(j, actor.id, 'offer')).join('')
      : `<div class="hj-empty"><i class="fa-solid fa-phone-slash"></i><p>Nobody's calling.</p><p class="hj-muted">Work comes to those who get known. Keep your phone close.</p></div>`
  } else if (state.tab === 'active') {
    body = mine.active.length
      ? mine.active.map(j => jobCard(j, actor.id, 'active')).join('')
      : `<div class="hj-empty"><i class="fa-solid fa-mug-hot"></i><p>No job on.</p><p class="hj-muted">Take an offer and it lands here, with the spot on your map.</p></div>`
  } else {
    body = recordBody(stats, mine.history, actor)
  }
  return `<header class="hj-head">${logo()}<span class="hj-title">${esc(appName())}</span><span class="hj-rep-chip">${esc(stats.rep.label)}</span></header>
    <div class="hj-body">${body}</div>
    ${tabs(state, { offers: mine.offers.length, active: mine.active.length })}`
}

function recordBody (stats, history, actor) {
  const givers = stats.givers.length
    ? stats.givers.map(g => `<li class="hj-giver">${mugshot({ giverName: g.name, giverImg: g.img, giverActorId: g.actorId }, 'is-s')}<span>${esc(g.name)}</span><b>${g.count}</b></li>`).join('')
    : '<li class="hj-muted">Nobody yet.</li>'
  return `<section class="hj-rep">
      <div class="hj-rep-name">${esc(actor.name)}</div>
      <div class="hj-rep-tier">${esc(stats.rep.label)}</div>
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
    ${history.length ? history.map(j => jobCard(j, actor.id, 'history')).join('') : '<p class="hj-muted">Nothing yet.</p>'}`
}

function detailScreen (actor, state, ctx) {
  const job = getJob(state.jobId)
  if (!job) { state.screen = 'home'; return homeScreen(actor, state) }
  const t = JOB_TYPES[typeOf(job)]
  const inCrew = job.crew.includes(actor.id)
  const verdict = canAccept(job, actor.id)
  const each = payoutFor({ ...job, crew: inCrew ? job.crew : [...job.crew, actor.id] })
  const crew = job.crew.map(id => `<span class="hj-crew-face" title="${esc(actorName(id))}">${mugshot({ giverName: actorName(id), giverActorId: id }, 'is-s')}</span>`).join('')
  const map = job.place && Number.isFinite(job.place.lat) ? `<button class="hj-btn is-ghost" data-act="map"><i class="fa-solid fa-map-location-dot"></i> Show on map</button>` : ''
  const text = job.giverActorId && game.modules.get('vtm-chronicle-phone-messages')?.active ? `<button class="hj-btn is-ghost" data-act="text"><i class="fa-solid fa-comment"></i> Text ${esc(job.giverName.split(' ')[0])}</button>` : ''
  const steps = inCrew && job.steps.length
    ? `<div class="hj-label">The job</div><ul class="hj-steps">${job.steps.map(s => `<li><label class="hj-step${s.done ? ' is-done' : ''}"><input type="checkbox" data-step="${esc(s.id)}"${s.done ? ' checked' : ''}${job.status !== 'active' ? ' disabled' : ''}><span>${esc(s.text)}</span></label></li>`).join('')}</ul>`
    : ''
  const brief = inCrew && job.brief ? `<div class="hj-label">Details</div><p class="hj-brief">${esc(job.brief).replace(/\n/g, '<br>')}</p>` : ''
  let actions = ''
  if (verdict === 'accept' || verdict === 'join') {
    actions = `<div class="hj-actions"><button class="hj-btn is-go" data-act="accept"${state.busy ? ' disabled' : ''}><i class="fa-solid fa-handshake"></i> ${verdict === 'join' ? 'Join the crew' : 'Take the job'}</button><button class="hj-btn is-ghost" data-act="decline"${state.busy ? ' disabled' : ''}>Pass</button></div>`
  }
  const stamp = STAMPS[job.status] ? `<div class="hj-big-stamp is-${job.status}">${STAMPS[job.status]}</div>` : ''
  const paid = job.status === 'done' && job.paid ? `<p class="hj-paid">${job.paid.cash ? `<b class="hj-gold">${money(job.paid.cash)}</b> paid in` : ''}${job.paid.cash && job.paid.boon ? ' · ' : ''}${job.paid.boon ? `${esc(job.giverName)} owes you a ${esc(job.paid.boon)} boon` : ''}</p>` : ''
  return `<header class="hj-head"><button class="hj-icon-btn" data-act="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button><span class="hj-title is-small">${esc(t.label)}</span>${riskFangs(job.risk)}</header>
    <div class="hj-body">
      <section class="hj-slab is-${job.status}">
        ${mugshot(job, 'is-l')}
        <div class="hj-slab-from">${esc(job.giverName)}</div>
        <h2 class="hj-slab-title">${esc(job.title)}</h2>
        ${stamp}
      </section>
      ${job.pitch ? `<blockquote class="hj-pitch">${esc(job.pitch).replace(/\n/g, '<br>')}</blockquote>` : ''}
      <div class="hj-facts">
        ${placeLine(job)}
        ${job.deadline ? `<div><i class="fa-solid fa-hourglass-half"></i> ${esc(job.deadline)}</div>` : ''}
        <div><i class="fa-solid fa-sack-dollar"></i> <b class="hj-gold">${esc(payLine(job))}</b>${job.pay.split === 'split' && job.crewMax > 1 ? ` <span class="hj-muted">(${money(each.cash)} each)</span>` : ''}</div>
        ${job.crewMax > 1 ? `<div><i class="fa-solid fa-people-group"></i> Crew of up to ${job.crewMax}</div>` : ''}
      </div>
      ${paid}
      ${job.outcome && STAMPS[job.status] ? `<p class="hj-muted">${esc(job.outcome)}</p>` : ''}
      ${crew ? `<div class="hj-label">Crew</div><div class="hj-crew">${crew}</div>` : ''}
      ${brief}
      ${steps}
      ${actions}
      <div class="hj-actions is-row">${map}${text}</div>
    </div>`
}

export function renderPlayer (el, actor, state, ctx) {
  if (!actor) {
    el.innerHTML = `<div class="hj"><header class="hj-head">${logo()}<span class="hj-title">${esc(appName())}</span></header><div class="hj-body"><div class="hj-empty"><i class="fa-solid fa-user-slash"></i><p>No character on this phone.</p></div></div></div>`
    return
  }
  el.innerHTML = `<div class="hj hj-screen-${state.screen}">${state.screen === 'job' ? detailScreen(actor, state, ctx) : homeScreen(actor, state)}</div>`
  const root = el.firstElementChild
  root.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { state.tab = b.dataset.tab; ctx.rerender() }))
  root.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { state.screen = 'job'; state.jobId = b.dataset.open; ctx.rerender() }))
  const act = (name, fn) => root.querySelector(`[data-act="${name}"]`)?.addEventListener('click', fn)
  act('back', () => { state.screen = 'home'; ctx.rerender() })
  const run = async (op, payload, okMsg) => {
    state.busy = true
    ctx.rerender()
    const res = await request(op, payload)
    state.busy = false
    if (res?.status === 'offline') ui.notifications.warn(`${appName()}: no Storyteller is connected to take that.`)
    else if (res?.status !== 'ok') ui.notifications.warn(`${appName()}: that didn't go through.`)
    else if (okMsg) okMsg(res)
    ctx.rerender()
  }
  act('accept', () => run('accept', { jobId: state.jobId, actorId: actor.id }, () => { state.tab = 'active'; ctx.phone?.ui?.sound?.('confirm') }))
  act('decline', () => run('decline', { jobId: state.jobId, actorId: actor.id }, () => { state.screen = 'home' }))
  act('map', () => {
    const job = getJob(state.jobId)
    if (job?.place) ctx.openApp?.('vtm-chronicle-phone-map', { focus: { lat: job.place.lat, lng: job.place.lng, label: `Job: ${job.title}` } })
  })
  act('text', () => {
    const job = getJob(state.jobId)
    if (job?.giverActorId) ctx.openApp?.('vtm-chronicle-phone-messages', { actorId: job.giverActorId })
  })
  root.querySelectorAll('[data-step]').forEach(box => box.addEventListener('change', () => {
    run('step', { jobId: state.jobId, stepId: box.dataset.step, done: box.checked, actorId: actor.id })
  }))
}

export { MODULE_ID }
