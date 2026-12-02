/**
 * Hustle: the Storyteller's side, on the GM's own phone. Write jobs, send them to players, watch
 * them run, and settle them: pay out, blow them (Heat), or call them off.
 */

import { JOB_TYPES, VEGAS_SPOTS, BOON_LEVELS, typeOf, payLine, draftFromType, fillPlace, normalizeJob, parseCash, money, defaultHeat, OPEN, CLOSED } from './rules.js'
import { getJobs, getJob, request, appName, actorName, playerCharacters, possibleGivers, faceOf } from './store.js'
import { esc, riskFangs, mugshot, logo } from './player-view.js'
import { forgeReady, draftJob } from './forge-link.js'

const STATUS_LABEL = { draft: 'Draft', offered: 'Offered', active: 'Running', done: 'Paid', failed: 'Blown', cancelled: 'Called off', expired: 'Went cold' }

function row (job) {
  const t = JOB_TYPES[typeOf(job)]
  const crew = job.crew.length ? job.crew.map(actorName).join(', ') : job.status === 'offered' ? `to ${job.offeredTo.map(actorName).join(', ') || 'nobody'}` : ''
  return `<button class="hj-card" data-open="${esc(job.id)}">
    ${mugshot(job)}
    <span class="hj-card-main">
      <span class="hj-card-from">${esc(job.giverName)} <span class="hj-pill is-${job.status}">${STATUS_LABEL[job.status]}</span></span>
      <span class="hj-card-title"><i class="${t.icon}"></i> ${esc(job.title)}</span>
      <span class="hj-card-meta">${esc(crew)}${crew ? ' · ' : ''}<b class="hj-gold">${esc(payLine(job))}</b></span>
    </span>
  </button>`
}

function listScreen (state) {
  const jobs = getJobs()
  const groups = { live: jobs.filter(j => OPEN.includes(j.status)), drafts: jobs.filter(j => j.status === 'draft'), closed: jobs.filter(j => CLOSED.includes(j.status)) }
  const seg = state.seg ?? 'live'
  const list = groups[seg]
  const segBtn = (id, label) => `<button class="hj-seg${seg === id ? ' on' : ''}" data-seg="${id}">${label}${groups[id].length ? ` <b>${groups[id].length}</b>` : ''}</button>`
  return `<header class="hj-head">${logo()}<span class="hj-title">${esc(appName())} <span class="hj-muted is-sub">Dispatch</span></span><button class="hj-icon-btn is-accent" data-act="new" aria-label="New job" title="New job"><i class="fa-solid fa-plus"></i></button></header>
    <div class="hj-segs">${segBtn('live', 'Live')}${segBtn('drafts', 'Drafts')}${segBtn('closed', 'Closed')}</div>
    <div class="hj-body">
      ${list.length ? list.map(row).join('') : `<div class="hj-empty"><i class="fa-solid fa-briefcase"></i><p>${seg === 'live' ? 'No jobs out tonight.' : seg === 'drafts' ? 'No drafts.' : 'Nothing closed yet.'}</p>${seg !== 'closed' ? '<button class="hj-btn is-go" data-act="new"><i class="fa-solid fa-plus"></i> Write a job</button>' : ''}</div>`}
    </div>`
}

function opt (value, label, current) {
  return `<option value="${esc(value)}"${String(value) === String(current ?? '') ? ' selected' : ''}>${esc(label)}</option>`
}

function editScreen (state) {
  const d = state.draft
  const givers = possibleGivers()
  const pcs = playerCharacters()
  const spotId = VEGAS_SPOTS.find(s => d.place && s.label === d.place.label)?.id ?? (d.place ? 'custom' : '')
  const forge = forgeReady()
  return `<header class="hj-head"><button class="hj-icon-btn" data-act="cancel-edit" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button><span class="hj-title is-small">${d.id && getJob(d.id) ? 'Edit job' : 'New job'}</span></header>
    <form class="hj-body hj-form" autocomplete="off">
      <div class="hj-types">${Object.entries(JOB_TYPES).map(([id, t]) => `<button type="button" class="hj-type${d.type === id ? ' on' : ''}" data-type="${id}"><i class="${t.icon}"></i><span>${esc(t.label)}</span></button>`).join('')}</div>
      <label>Title<input name="title" value="${esc(d.title)}" maxlength="80"></label>
      <div class="hj-two">
        <label>From<select name="giverActorId">${opt('', 'Someone not in Actors…', d.giverActorId)}${givers.map(a => opt(a.id, a.name, d.giverActorId)).join('')}</select></label>
        <label>Name they go by<input name="giverName" value="${esc(d.giverActorId ? (d.giverName === 'Unknown number' ? actorName(d.giverActorId) : d.giverName) : d.giverName)}" maxlength="60"></label>
      </div>
      <label>Where<select name="spot">${opt('', 'No place', spotId)}${VEGAS_SPOTS.map(s => opt(s.id, `${s.label} (${s.area})`, spotId)).join('')}${opt('custom', d.place && spotId === 'custom' ? `${d.place.label} (searched)` : 'Somewhere else…', spotId)}</select></label>
      <div class="hj-search${spotId === 'custom' ? '' : ' hidden'}">
        <div class="hj-two"><input class="hj-search-q" placeholder="Search Las Vegas for a place" value=""><button type="button" class="hj-btn is-ghost" data-act="search"><i class="fa-solid fa-magnifying-glass"></i></button></div>
        <ul class="hj-search-results">${(state.results ?? []).map((r, i) => `<li><button type="button" data-pick="${i}">${esc(r.label)}</button></li>`).join('')}</ul>
      </div>
      ${forge ? `<div class="hj-forge"><input name="aiNote" placeholder="Steer the AI (optional): who, why, what's really going on" value="${esc(state.aiNote ?? '')}"><button type="button" class="hj-btn is-ghost" data-act="ai"${state.aiBusy ? ' disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i> ${state.aiBusy ? 'Writing…' : 'Write it'}</button></div>` : ''}
      <label>The pitch (what they text)<textarea name="pitch" rows="3" maxlength="600">${esc(d.pitch)}</textarea></label>
      <label>Details the crew gets once they take it<textarea name="brief" rows="3" maxlength="1200">${esc(d.brief)}</textarea></label>
      <label>Steps, one per line<textarea name="steps" rows="3">${esc(d.steps.map(s => s.text).join('\n'))}</textarea></label>
      <label>What's really going on (Storyteller only)<textarea name="secret" rows="2" maxlength="1200">${esc(d.secret)}</textarea></label>
      <div class="hj-two">
        <label>Pays<input name="cash" value="${d.pay.cash ? esc(money(d.pay.cash)) : ''}" placeholder="$0"></label>
        <label>Plus a boon<select name="boon">${BOON_LEVELS.map(b => opt(b, b || 'No boon', d.pay.boon)).join('')}</select></label>
      </div>
      <div class="hj-two">
        <label>Crew size<select name="crewMax">${[1, 2, 3, 4, 5, 6].map(n => opt(n, n === 1 ? 'Solo' : `Up to ${n}`, d.crewMax)).join('')}</select></label>
        <label>Money<select name="split">${opt('each', 'Each gets it', d.pay.split)}${opt('split', 'Split it', d.pay.split)}</select></label>
      </div>
      <div class="hj-two">
        <label>Risk<select name="risk">${[1, 2, 3, 4, 5].map(n => opt(n, `${n} · ${['', 'easy', 'some risk', 'dangerous', 'deadly', 'suicide'][n]}`, d.risk)).join('')}</select></label>
        <label>Heat if blown<select name="heat">${[0, 1, 2, 3].map(n => opt(n, n ? `+${n}` : 'None', d.heat)).join('')}</select></label>
      </div>
      <label>Due<input name="deadline" value="${esc(d.deadline)}" placeholder="Before 4 AM" maxlength="60"></label>
      <div class="hj-label">Offer to</div>
      <div class="hj-pcs">${pcs.length ? pcs.map(a => `<label class="hj-pc"><input type="checkbox" name="offeredTo" value="${esc(a.id)}"${d.offeredTo.includes(a.id) ? ' checked' : ''}>${mugshot({ giverName: a.name, giverActorId: a.id }, 'is-s')}<span>${esc(a.name)}</span></label>`).join('') : '<p class="hj-muted">No player characters yet.</p>'}</div>
      <label class="hj-check"><input type="checkbox" name="expireAtDawn"${d.expireAtDawn ? ' checked' : ''}> The offer goes cold at dawn if nobody takes it</label>
      <div class="hj-actions">
        <button type="button" class="hj-btn is-go" data-act="save-offer"${state.busy ? ' disabled' : ''}><i class="fa-solid fa-paper-plane"></i> ${getJob(d.id) && getJob(d.id).status !== 'draft' ? 'Save (and send to anyone new)' : 'Save and send'}</button>
        <button type="button" class="hj-btn is-ghost" data-act="save"${state.busy ? ' disabled' : ''}>Save as draft</button>
      </div>
    </form>`
}

function detailScreen (state) {
  const job = getJob(state.jobId)
  if (!job) { state.screen = 'list'; return listScreen(state) }
  const t = JOB_TYPES[typeOf(job)]
  const open = OPEN.includes(job.status) || job.status === 'draft'
  const people = (ids) => ids.map(id => `<span class="hj-crew-face">${mugshot({ giverName: actorName(id), giverActorId: id }, 'is-s')}<span>${esc(actorName(id))}</span></span>`).join('') || '<span class="hj-muted">Nobody</span>'
  const waiting = job.offeredTo.filter(id => !job.crew.includes(id) && !job.declined.includes(id))
  return `<header class="hj-head"><button class="hj-icon-btn" data-act="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button><span class="hj-title is-small">${esc(t.label)} <span class="hj-pill is-${job.status}">${STATUS_LABEL[job.status]}</span></span>${riskFangs(job.risk)}</header>
    <div class="hj-body">
      <section class="hj-slab is-${job.status}">
        ${mugshot(job, 'is-l')}
        <div class="hj-slab-from">${esc(job.giverName)}</div>
        <h2 class="hj-slab-title">${esc(job.title)}</h2>
      </section>
      ${job.pitch ? `<blockquote class="hj-pitch">${esc(job.pitch)}</blockquote>` : ''}
      <div class="hj-facts">
        ${job.place ? `<div><i class="fa-solid fa-location-dot"></i> ${esc(job.place.label)}</div>` : ''}
        ${job.deadline ? `<div><i class="fa-solid fa-hourglass-half"></i> ${esc(job.deadline)}</div>` : ''}
        <div><i class="fa-solid fa-sack-dollar"></i> <b class="hj-gold">${esc(payLine(job))}</b></div>
        <div><i class="fa-solid fa-fire"></i> ${job.heat ? `+${job.heat} Heat if blown` : 'No Heat if blown'}</div>
      </div>
      ${job.secret ? `<div class="hj-label">Really going on</div><p class="hj-brief is-secret">${esc(job.secret)}</p>` : ''}
      ${job.brief ? `<div class="hj-label">Crew details</div><p class="hj-brief">${esc(job.brief)}</p>` : ''}
      <div class="hj-label">Crew</div><div class="hj-crew is-names">${people(job.crew)}</div>
      ${waiting.length && OPEN.includes(job.status) ? `<div class="hj-label">Not answered yet</div><div class="hj-crew is-names">${people(waiting)}</div>` : ''}
      ${job.declined.length ? `<div class="hj-label">Passed</div><div class="hj-crew is-names">${people(job.declined)}</div>` : ''}
      ${job.steps.length ? `<div class="hj-label">Steps</div><ul class="hj-steps">${job.steps.map(s => `<li><label class="hj-step${s.done ? ' is-done' : ''}"><input type="checkbox" data-step="${esc(s.id)}"${s.done ? ' checked' : ''}${job.status !== 'active' ? ' disabled' : ''}><span>${esc(s.text)}</span></label></li>`).join('')}</ul>` : ''}
      ${job.outcome ? `<p class="hj-muted">${esc(job.outcome)}</p>` : ''}
      ${open
        ? `<textarea class="hj-note" rows="2" placeholder="A last word from ${esc(job.giverName)} (optional)">${esc(state.note ?? '')}</textarea>
          <div class="hj-actions">
            ${job.status === 'draft' ? `<button class="hj-btn is-go" data-act="offer"${state.busy ? ' disabled' : ''}><i class="fa-solid fa-paper-plane"></i> Send the offer</button>` : ''}
            ${job.status === 'active' ? `<button class="hj-btn is-go" data-act="done"${state.busy ? ' disabled' : ''}><i class="fa-solid fa-sack-dollar"></i> Done, pay them</button><button class="hj-btn is-bad" data-act="failed"${state.busy ? ' disabled' : ''}><i class="fa-solid fa-burst"></i> Blown</button>` : ''}
            ${job.status === 'offered' && waiting.length ? `<button class="hj-btn is-ghost" data-act="nudge"${state.busy ? ' disabled' : ''}><i class="fa-solid fa-bell"></i> Nudge ${waiting.length === 1 ? esc(actorName(waiting[0]).split(' ')[0]) : `the ${waiting.length} who haven't answered`}</button>` : ''}
            <div class="hj-actions is-row">
              <button class="hj-btn is-ghost" data-act="edit"><i class="fa-solid fa-pen"></i> Edit</button>
              ${job.status !== 'draft' ? `<button class="hj-btn is-ghost" data-act="cancelled"${state.busy ? ' disabled' : ''}><i class="fa-solid fa-xmark"></i> Call it off</button>` : `<button class="hj-btn is-ghost" data-act="remove"><i class="fa-solid fa-trash"></i> Delete</button>`}
            </div>
          </div>`
        : `<div class="hj-actions is-row"><button class="hj-btn is-ghost" data-act="again"><i class="fa-solid fa-copy"></i> Run it again</button><button class="hj-btn is-ghost" data-act="remove"><i class="fa-solid fa-trash"></i> Delete</button></div>`}
    </div>`
}

/** Reads the form back into state.draft. */
function readForm (form, state) {
  const d = state.draft
  const fd = new FormData(form)
  d.title = String(fd.get('title') ?? '')
  d.giverActorId = String(fd.get('giverActorId') ?? '') || null
  d.giverName = String(fd.get('giverName') ?? '').trim() || (d.giverActorId ? actorName(d.giverActorId) : 'Unknown number')
  d.giverImg = d.giverActorId ? faceOf(d.giverActorId) : null
  const spot = String(fd.get('spot') ?? '')
  if (!spot) d.place = null
  else if (spot !== 'custom') {
    const s = VEGAS_SPOTS.find(x => x.id === spot)
    d.place = s ? { label: s.label, area: s.area, lat: s.lat, lng: s.lng } : null
  }
  d.pitch = String(fd.get('pitch') ?? '')
  d.brief = String(fd.get('brief') ?? '')
  d.secret = String(fd.get('secret') ?? '')
  const prevSteps = d.steps
  d.steps = String(fd.get('steps') ?? '').split('\n').map(s => s.trim()).filter(Boolean)
    .map((text, i) => ({ id: prevSteps.find(p => p.text === text)?.id ?? `s${i}${Date.now().toString(36)}`, text, done: !!prevSteps.find(p => p.text === text)?.done }))
  const cash = parseCash(fd.get('cash'))
  d.pay = { cash: Number.isFinite(cash) ? cash : d.pay.cash, boon: String(fd.get('boon') ?? ''), split: String(fd.get('split') ?? 'each') }
  d.crewMax = Number(fd.get('crewMax')) || 1
  d.risk = Number(fd.get('risk')) || 1
  d.heat = Number(fd.get('heat')) || 0
  d.deadline = String(fd.get('deadline') ?? '')
  d.offeredTo = fd.getAll('offeredTo').map(String)
  d.expireAtDawn = !!fd.get('expireAtDawn')
  state.aiNote = String(fd.get('aiNote') ?? state.aiNote ?? '')
}

async function geocode (query) {
  const box = '-115.48,36.45,-114.80,35.90'
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=6&bounded=1&viewbox=${box}&q=${encodeURIComponent(query)}`
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`search ${res.status}`)
  const list = await res.json()
  return (Array.isArray(list) ? list : []).map(r => {
    const parts = String(r.display_name ?? '').split(',').map(s => s.trim()).filter(p => p && !/^(United States|Nevada|Clark County|\d{5})$/i.test(p))
    return { label: parts.slice(0, 2).join(', ').slice(0, 100), area: parts[2] ?? '', lat: Number(r.lat), lng: Number(r.lon) }
  }).filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lng))
}

export function renderStoryteller (el, state, ctx) {
  const screen = state.screen === 'edit' && state.draft ? editScreen(state) : state.screen === 'job' ? detailScreen(state) : listScreen(state)
  el.innerHTML = `<div class="hj is-st hj-screen-${state.screen}">${screen}</div>`
  const root = el.firstElementChild
  const act = (name, fn) => root.querySelectorAll(`[data-act="${name}"]`).forEach(b => b.addEventListener('click', fn))
  const form = root.querySelector('form.hj-form')
  const go = (patch) => { Object.assign(state, patch); ctx.rerender() }

  root.querySelectorAll('[data-seg]').forEach(b => b.addEventListener('click', () => go({ seg: b.dataset.seg })))
  root.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => go({ screen: 'job', jobId: b.dataset.open, note: '' })))
  act('back', () => go({ screen: 'list' }))
  act('new', () => go({ screen: 'edit', draft: draftFromType('pickup', { now: Date.now() }), results: [], aiNote: '' }))
  act('cancel-edit', () => go({ screen: state.draft?.id && getJob(state.draft.id) ? 'job' : 'list', jobId: state.draft?.id, draft: null }))

  const run = async (op, payload) => {
    state.busy = true
    ctx.rerender()
    let res
    try { res = await request(op, payload) } finally { state.busy = false }
    if (res?.status !== 'ok') ui.notifications.warn(res?.reason === 'noone' ? 'Pick at least one character to offer it to.' : res?.reason === 'active' ? 'Settle a running job before deleting it.' : `${appName()}: that didn't work.`)
    for (const p of res?.problems ?? []) ui.notifications.warn(p)
    return res
  }

  // ---- the job page
  if (state.screen === 'job') {
    const note = () => root.querySelector('.hj-note')?.value ?? ''
    root.querySelector('.hj-note')?.addEventListener('input', (e) => { state.note = e.target.value })
    act('offer', async () => { await run('offer', { jobId: state.jobId }); ctx.rerender() })
    act('nudge', async () => {
      const res = await run('offer', { jobId: state.jobId, nudge: true })
      if (res?.status === 'ok') ui.notifications.info(`Nudged ${res.sent} character${res.sent === 1 ? '' : 's'}.`)
      ctx.rerender()
    })
    for (const outcome of ['done', 'failed', 'cancelled']) {
      act(outcome, async () => {
        const res = await run('resolve', { jobId: state.jobId, outcome, note: note() })
        if (res?.status === 'ok') state.note = ''
        ctx.rerender()
      })
    }
    act('edit', () => { const j = getJob(state.jobId); if (j) go({ screen: 'edit', draft: structuredClone(j), results: [] }) })
    act('again', () => {
      const j = getJob(state.jobId)
      if (!j) return
      const copy = normalizeJob({ ...structuredClone(j), id: '', status: 'draft', crew: [], declined: [], sentTo: [], pins: {}, paid: null, outcome: '', offeredAt: 0, acceptedAt: 0, resolvedAt: 0, createdAt: Date.now(), steps: j.steps.map(s => ({ ...s, done: false })) })
      go({ screen: 'edit', draft: copy, results: [] })
    })
    act('remove', async () => {
      const DialogV2 = foundry.applications?.api?.DialogV2
      const ok = DialogV2 ? await DialogV2.confirm({ window: { title: 'Delete job' }, content: '<p>Delete this job for good? It disappears from everyone\'s Hustle history too.</p>' }).catch(() => false) : true
      if (!ok) return
      const res = await run('remove', { jobId: state.jobId })
      if (res?.status === 'ok') go({ screen: 'list' })
      else ctx.rerender()
    })
    root.querySelectorAll('[data-step]').forEach(box => box.addEventListener('change', async () => {
      await run('step', { jobId: state.jobId, stepId: box.dataset.step, done: box.checked })
      ctx.rerender()
    }))
  }

  // ---- the editor
  if (form) {
    root.querySelectorAll('[data-type]').forEach(b => b.addEventListener('click', () => {
      readForm(form, state)
      const d = state.draft
      const old = JOB_TYPES[d.type]
      const fresh = draftFromType(b.dataset.type, { place: d.place })
      // Swap the template text only where the Storyteller hasn't written their own.
      const untouched = (field, tmpl) => !d[field] || d[field] === fillPlace(tmpl, d.place)
      d.type = fresh.type
      if (!d.title || d.title === old.title) d.title = fresh.title
      if (untouched('pitch', old.pitch)) d.pitch = fresh.pitch
      if (!d.steps.length || d.steps.map(s => s.text).join('\n') === old.steps.map(s => fillPlace(s, d.place)).join('\n')) d.steps = fresh.steps
      if (d.risk === old.risk) { d.risk = fresh.risk; d.heat = defaultHeat(fresh.risk) }
      if (!getJob(d.id) && (!d.pay.cash || d.pay.cash === draftFromType(Object.keys(JOB_TYPES).find(k => JOB_TYPES[k] === old)).pay.cash)) d.pay = { ...d.pay, cash: fresh.pay.cash, boon: d.pay.boon || fresh.pay.boon }
      ctx.rerender()
    }))
    form.querySelector('[name="spot"]')?.addEventListener('change', (e) => {
      const before = state.draft.place
      readForm(form, state)
      // A new place goes into template text that still names the old one.
      const d = state.draft
      if (before?.label && d.place?.label && before.label !== d.place.label) {
        d.pitch = d.pitch.replaceAll(before.label, d.place.label)
        d.steps = d.steps.map(s => ({ ...s, text: s.text.replaceAll(before.label, d.place.label) }))
      } else if (!before && d.place) {
        d.pitch = fillPlace(d.pitch.replaceAll('the usual spot', '{place}'), d.place)
        d.steps = d.steps.map(s => ({ ...s, text: fillPlace(s.text.replaceAll('the usual spot', '{place}'), d.place) }))
      }
      if (e.target.value === 'custom') root.querySelector('.hj-search')?.classList.remove('hidden')
      ctx.rerender()
    })
    form.querySelector('[name="giverActorId"]')?.addEventListener('change', (e) => {
      const name = form.querySelector('[name="giverName"]')
      if (name) name.value = e.target.value ? actorName(e.target.value) : ''
    })
    const doSearch = async () => {
      const q = root.querySelector('.hj-search-q')?.value?.trim()
      if (!q) return
      readForm(form, state)
      try { state.results = await geocode(q) } catch { state.results = []; ui.notifications.warn('The map search is not answering.') }
      if (!state.results.length) ui.notifications.info('Nothing found in Las Vegas for that.')
      ctx.rerender()
    }
    act('search', doSearch)
    root.querySelector('.hj-search-q')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doSearch() } })
    root.querySelectorAll('[data-pick]').forEach(b => b.addEventListener('click', () => {
      readForm(form, state)
      const r = state.results?.[Number(b.dataset.pick)]
      if (!r) return
      const before = state.draft.place
      state.draft.place = r
      if (before?.label) {
        state.draft.pitch = state.draft.pitch.replaceAll(before.label, r.label)
        state.draft.steps = state.draft.steps.map(s => ({ ...s, text: s.text.replaceAll(before.label, r.label) }))
      }
      state.results = []
      ctx.rerender()
    }))
    act('ai', async () => {
      readForm(form, state)
      state.aiBusy = true
      ctx.rerender()
      try {
        const out = await draftJob(state.draft, state.aiNote)
        Object.assign(state.draft, out)
      } catch (err) {
        ui.notifications.warn(`The Forge couldn't write it: ${err.message}`)
      }
      state.aiBusy = false
      ctx.rerender()
    })
    const save = async (send) => {
      readForm(form, state)
      if (send && !state.draft.offeredTo.length) return ui.notifications.warn('Pick at least one character to offer it to.')
      const res = await run('save', { job: state.draft })
      if (res?.status !== 'ok') return ctx.rerender()
      const job = res.job
      if (send) {
        const sent = await run('offer', { jobId: job.id })
        if (sent?.status === 'ok') ui.notifications.info(sent.sent ? `Sent to ${sent.sent} character${sent.sent === 1 ? '' : 's'}.` : 'Saved. Everyone on the list already has it.')
      }
      go({ screen: 'job', jobId: job.id, draft: null })
    }
    act('save', () => save(false))
    act('save-offer', () => save(true))
  }
}
