/**
 * Dead Drop: the settle sheet. Clean, Messy (half pay and a little Heat), Bonus or Blown, plus who
 * actually showed up (only they are paid, gain trust or take Heat). Used on the phone's Dispatch and
 * on the Night Desk's Tonight tab.
 */

import { GRADES, settlePay, trustWith, giverKey, money, parseCash } from './rules.js'
import { getJobs, actorName, request, appName } from './store.js'
import { esc, mugshot } from './player-view.js'

const OUTCOMES = [
  { id: 'clean', label: 'Clean', icon: 'fa-solid fa-check' },
  { id: 'messy', label: 'Messy', icon: 'fa-solid fa-droplet' },
  { id: 'bonus', label: 'Bonus', icon: 'fa-solid fa-gem' },
  { id: 'failed', label: 'Blown', icon: 'fa-solid fa-burst' },
  { id: 'cancelled', label: 'Call off', icon: 'fa-solid fa-xmark' }
]

export function settleState (job) {
  return { pick: 'clean', present: [...job.crew], cash: null, heat: null, note: '', busy: false }
}

const isDone = (pick) => !!GRADES[pick]

/** The total to pay for this pick (what the Pay box shows until it's edited). */
function totalFor (job, s) {
  if (s.cash != null) return s.cash
  return Math.round(job.pay.cash * (GRADES[s.pick]?.mult ?? 0))
}
function heatFor (job, s) {
  if (s.heat != null) return s.heat
  return s.pick === 'failed' ? job.heat : s.pick === 'messy' ? GRADES.messy.heat : 0
}

export function settleHtml (job, s) {
  const jobs = getJobs()
  const key = giverKey(job)
  const done = isDone(s.pick)
  const lines = done ? settlePay(job, { grade: s.pick, present: s.present, cash: totalFor(job, s), bonusOf: id => trustWith(jobs, id, key).bonus }) : []
  const heat = heatFor(job, s)
  const crew = job.crew.length
    ? `<div class="hj-label">Who showed up</div><div class="hj-showed">${job.crew.map(id => `<button type="button" class="hj-toggle${s.present.includes(id) ? ' on' : ''}" data-present="${esc(id)}">${mugshot({ giverName: actorName(id), giverActorId: id }, 'is-s')}<span>${esc(actorName(id))}</span><i class="fa-solid ${s.present.includes(id) ? 'fa-check' : 'fa-minus'}"></i></button>`).join('')}</div>`
    : '<p class="hj-muted">Nobody took it.</p>'
  const preview = done && lines.length
    ? `<ul class="hj-payout">${lines.map(l => `<li><span>${esc(actorName(l.actorId).split(' ')[0])}</span><b class="hj-gold">${money(l.cash)}</b>${l.bonus ? `<small>+${Math.round(l.bonus * 100)}% trust</small>` : ''}${l.boon ? `<small>${esc(l.boon)} boon</small>` : ''}</li>`).join('')}</ul>`
    : ''
  const go = s.pick === 'failed' ? `<i class="fa-solid fa-burst"></i> Blow it` : s.pick === 'cancelled' ? '<i class="fa-solid fa-xmark"></i> Call it off' : `<i class="fa-solid fa-sack-dollar"></i> ${lines.length ? `Pay ${lines.length === 1 ? money(lines[0].cash) : 'them'}` : 'Close it'}`
  return `<div class="hj-settle" data-settle="${esc(job.id)}">
    <div class="hj-outcomes">${OUTCOMES.map(o => `<button type="button" class="hj-outcome is-${o.id}${s.pick === o.id ? ' on' : ''}" data-pick="${o.id}"><i class="${o.icon}"></i><span>${o.label}</span></button>`).join('')}</div>
    ${s.pick !== 'cancelled' ? crew : ''}
    ${done ? `<label class="hj-field">Pays in all <span class="hj-muted">(${esc(GRADES[s.pick].label.toLowerCase())}: ${Math.round(GRADES[s.pick].mult * 100)}% of ${money(job.pay.cash)}${job.pay.split === 'split' ? ', split' : ' each'})</span><input class="hj-settle-cash" value="${esc(money(totalFor(job, s)))}" inputmode="numeric"></label>${preview}` : ''}
    ${s.pick === 'failed' || s.pick === 'messy' ? `<div class="hj-field">Heat each<div class="hj-stepper"><button type="button" data-heat="-1" aria-label="Less">−</button><b>${heat ? `+${heat}` : 'None'}</b><button type="button" data-heat="1" aria-label="More">+</button></div></div>` : ''}
    <textarea class="hj-note" rows="2" placeholder="A last word from ${esc(job.giverName)} (optional)">${esc(s.note)}</textarea>
    <button type="button" class="hj-btn ${s.pick === 'failed' ? 'is-bad' : s.pick === 'cancelled' ? 'is-ghost' : 'is-go'}" data-settle-go${s.busy ? ' disabled' : ''}>${go}</button>
  </div>`
}

/** Wires up a settle sheet drawn by settleHtml. redraw() draws it again; done(res) after it went through. */
export function bindSettle (root, job, s, { redraw, done }) {
  const box = root.querySelector(`[data-settle="${CSS.escape(job.id)}"]`)
  if (!box) return
  box.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => { s.pick = b.dataset.pick; s.cash = null; s.heat = null; redraw() }))
  box.querySelectorAll('[data-present]').forEach(b => b.addEventListener('click', () => {
    const id = b.dataset.present
    s.present = s.present.includes(id) ? s.present.filter(x => x !== id) : [...s.present, id]
    redraw()
  }))
  box.querySelectorAll('[data-heat]').forEach(b => b.addEventListener('click', () => { s.heat = Math.max(0, Math.min(3, heatFor(job, s) + Number(b.dataset.heat))); redraw() }))
  box.querySelector('.hj-settle-cash')?.addEventListener('change', (e) => {
    const n = parseCash(e.target.value)
    if (Number.isFinite(n)) s.cash = n
    redraw()
  })
  box.querySelector('.hj-note')?.addEventListener('input', (e) => { s.note = e.target.value })
  box.querySelector('[data-settle-go]')?.addEventListener('click', async () => {
    const cashEl = box.querySelector('.hj-settle-cash')
    if (cashEl) { const n = parseCash(cashEl.value); if (Number.isFinite(n)) s.cash = n }
    if (isDone(s.pick) && job.crew.length && !s.present.length) return ui.notifications.warn('Nobody showed up? Then it\'s Blown or Call off.')
    s.busy = true
    redraw()
    const payload = isDone(s.pick)
      ? { jobId: job.id, outcome: 'done', grade: s.pick, present: s.present, cash: totalFor(job, s), heat: heatFor(job, s), note: s.note }
      : { jobId: job.id, outcome: s.pick, present: s.present, heat: heatFor(job, s), note: s.note }
    let res
    try { res = await request('resolve', payload) } finally { s.busy = false }
    if (res?.status !== 'ok') { ui.notifications.warn(`${appName()}: that didn't work.`); return redraw() }
    for (const p of res.problems ?? []) ui.notifications.warn(p)
    if (res.unlocked) ui.notifications.info(`${res.unlocked} follow-up job${res.unlocked === 1 ? '' : 's'} sent.`)
    done?.(res)
  })
}
