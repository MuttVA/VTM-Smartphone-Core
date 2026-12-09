/**
 * Dead Drop on the Night Desk (Tonight tab): the jobs out and running, with Settle right there, so a
 * job can be closed mid-scene without picking up the phone. Night Desk 0.6.2+ leaves a slot for it.
 */

import { OPEN, JOB_TYPES, typeOf, payLine } from './rules.js'
import { MODULE_ID, getJobs, getJob, request, appName, actorName } from './store.js'
import { esc, mugshot } from './player-view.js'
import { settleState, settleHtml, bindSettle } from './settle.js'
import { marks } from './st-view.js'

function rowHtml (job, open) {
  const t = JOB_TYPES[typeOf(job)]
  const who = job.crew.length ? job.crew.map(id => actorName(id).split(' ')[0]).join(', ') : job.offeredTo.length ? `waiting on ${job.offeredTo.filter(id => !job.declined.includes(id)).map(id => actorName(id).split(' ')[0]).join(', ') || 'nobody'}` : 'on the board'
  return `<li class="hj-desk-row${open ? ' is-open' : ''}" data-desk-job="${esc(job.id)}">
    <div class="hj-desk-line">
      ${mugshot(job, 'is-s')}
      <span class="hj-desk-main"><b><i class="${t.icon}"></i> ${esc(job.title)}</b><small>${esc(job.giverName)} · ${esc(who)} · <span class="hj-gold">${esc(payLine(job))}</span> <span class="hj-marks">${marks(job)}</span></small></span>
      ${job.status === 'active'
        ? `<button type="button" class="hj-btn is-go is-s" data-desk="settle">${open ? 'Close' : 'Settle'}</button>`
        : `<button type="button" class="hj-btn is-ghost is-s" data-desk="nudge" title="Remind whoever hasn't answered"><i class="fa-solid fa-bell"></i></button>`}
      <button type="button" class="hj-icon-btn is-s" data-desk="open" title="Open on the phone"><i class="fa-solid fa-mobile-screen"></i></button>
    </div>
    ${open ? `<div class="hj-desk-settle">${open}</div>` : ''}
  </li>`
}

/** Mounts the panel into el; returns { draw } for the jobs module to redraw on changes. */
export function mountDesk (el, mounts) {
  if (!el) return null
  const state = { openId: null, settle: null }
  const mount = { el, token: `desk-${foundry.utils.randomID()}`, state, draw: null }
  el.dataset.hjMount = mount.token
  mount.draw = () => {
    if (!el.isConnected) { mounts.delete(mount); return }
    if (state.settle?.busy) return
    const jobs = getJobs().filter(j => OPEN.includes(j.status)).sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || (b.acceptedAt || b.offeredAt) - (a.acceptedAt || a.offeredAt))
    const suggested = getJobs().filter(j => j.status === 'draft' && j.suggested).length
    if (state.openId && !jobs.some(j => j.id === state.openId && j.status === 'active')) { state.openId = null; state.settle = null }
    const openJob = state.openId ? getJob(state.openId) : null
    el.innerHTML = `<section class="hj hj-desk">
      <header class="hj-desk-head"><img class="hj-logo" src="modules/${MODULE_ID}/icons/dead-drop.svg" alt=""><strong>${esc(appName())}</strong><span class="hj-muted">${jobs.filter(j => j.status === 'active').length} running · ${jobs.filter(j => j.status === 'offered').length} out</span>
        ${suggested ? `<button type="button" class="hj-chip is-hot" data-desk="dispatch" title="Suggested jobs waiting for you"><i class="fa-solid fa-wand-magic-sparkles"></i> ${suggested}</button>` : ''}
        <button type="button" class="hj-btn is-ghost is-s" data-desk="new"><i class="fa-solid fa-plus"></i> Job</button></header>
      ${jobs.length ? `<ul class="hj-desk-list">${jobs.map(j => rowHtml(j, j.id === state.openId && openJob ? settleHtml(openJob, state.settle) : '')).join('')}</ul>` : '<p class="hj-muted hj-desk-empty">No jobs out tonight.</p>'}
    </section>`
    const root = el.firstElementChild
    const phone = () => game.modules.get(MODULE_ID)?.api
    root.querySelector('[data-desk="new"]')?.addEventListener('click', () => phone()?.open(null, { quick: true }))
    root.querySelector('[data-desk="dispatch"]')?.addEventListener('click', () => phone()?.open())
    root.querySelectorAll('[data-desk-job]').forEach(row => {
      const id = row.dataset.deskJob
      row.querySelector('[data-desk="open"]')?.addEventListener('click', () => phone()?.open(id))
      row.querySelector('[data-desk="nudge"]')?.addEventListener('click', async () => {
        const res = await request('offer', { jobId: id, nudge: true })
        ui.notifications.info(res?.status === 'ok' ? `Nudged ${res.sent}.` : `${appName()}: that didn't work.`)
      })
      row.querySelector('[data-desk="settle"]')?.addEventListener('click', () => {
        const job = getJob(id)
        if (state.openId === id) { state.openId = null; state.settle = null } else if (job) { state.openId = id; state.settle = settleState(job) }
        mount.draw()
      })
    })
    if (openJob) bindSettle(root, openJob, state.settle, { redraw: () => mount.draw(), done: () => { state.openId = null; state.settle = null; mount.draw() } })
  }
  mounts.add(mount)
  mount.draw()
  return mount
}
