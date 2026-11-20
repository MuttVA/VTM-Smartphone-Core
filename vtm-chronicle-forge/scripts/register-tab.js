/**
 * VtM Chronicle Suite — Forge: the Register tab
 *
 * Left, the chronicle's organizations in groups, each with its standing pip
 * and its clock, and what could be adopted (the Forge's organization lore
 * journals and the Coteries module's coteries). Right, the dossier of the one
 * chosen: every field edited in place, standing on a seven-step track, the
 * next-move clock, ties, people and their ranks, holdings, its boons. A second
 * view is the boons ledger. Everything is saved as it is changed; nothing is
 * written by opening the tab.
 */

import { castOfWorld } from './cast-world.js'
import { peopleQueue, dismissPerson, getDismissedPeople, restorePeople } from './polish-world.js'
import { personRequest } from './polish.js'
import { startSpc } from './create-tab.js'
import { startProfile } from './profile-tab.js'
import { getOrgs, saveOrg, deleteOrg, getBoons, saveBoons, adoptable, peopleOf, findRegister, getThreads, saveThreads } from './register-world.js'
import { STATUSES, pressuresFor } from './threads.js'
import { STANDING, standingName, CATEGORIES, RELATIONS, CLOCK_SIZES, BOON_LEVELS, BOON_STATUS, stepStanding, advanceClock, resetClock, clockDue, boonsOf, namesOf, liveBoon, boonLine } from './register.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const opts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')

export function newRegisterState () {
  return { view: 'orgs', selected: '', search: '', note: '', busy: false }
}

const pip = o => `<span class="vtm-forge-pip ${o.standing > 0 ? 'good' : o.standing < 0 ? 'bad' : ''}" title="${esc(standingName(o.standing))}"></span>`
const clockDots = c => `<span class="vtm-forge-clock" title="${esc(c.label)}">${Array.from({ length: c.size }, (_, i) => `<i class="${i < c.filled ? 'on' : ''}"></i>`).join('')}</span>`

export function drawRegister (app) {
  const rs = app.st.register
  const orgs = getOrgs()
  const boons = getBoons()
  const threads = getThreads()
  const people = safeQueue()
  const head = `<div class="vtm-forge-modes">
      <button type="button" class="vtm-forge-mode ${rs.view === 'orgs' ? 'active' : ''}" data-rv="orgs"><i class="fa-solid fa-landmark"></i> Organizations (${orgs.length})</button>
      <button type="button" class="vtm-forge-mode ${rs.view === 'boons' ? 'active' : ''}" data-rv="boons"><i class="fa-solid fa-scale-unbalanced"></i> Boons ledger (${boons.filter(liveBoon).length} in play)</button>
      <button type="button" class="vtm-forge-mode ${rs.view === 'threads' ? 'active' : ''}" data-rv="threads"><i class="fa-solid fa-route"></i> Threads (${threads.filter(t => t.status === 'open').length} open)</button>
      <button type="button" class="vtm-forge-mode ${rs.view === 'people' ? 'active' : ''}" data-rv="people" title="People the chronicle mentions who have no actor yet"><i class="fa-solid fa-user-plus"></i> To create (${people.length})</button>
      ${findRegister() ? '<button type="button" data-ract="open-journal" title="Open the Register journal"><i class="fa-solid fa-book-open"></i></button>' : ''}</div>
    <p class="vtm-forge-quiet">The chronicle's organizations and debts, kept by you. Every request is told every organization's name, the records of the ones it bears on (named, or the group of someone it names), and the boons between the people it names. Their secrets are never sent. Kept in the GM-only journal <em>VtM Chronicle Register (GM only)</em>.</p>
    ${rs.note ? `<p class="vtm-forge-hint">${esc(rs.note)}</p>` : ''}`
  return `<div class="vtm-forge-register">${head}${rs.view === 'people' ? drawPeople(people) : rs.view === 'boons' ? drawLedger(boons, orgs) : rs.view === 'threads' ? drawThreads(rs, threads, orgs, boons) : drawOrgs(rs, orgs, boons)}</div>`
}

function drawOrgs (rs, orgs, boons) {
  const q = rs.search.trim().toLowerCase()
  const shown = orgs.filter(o => !q || namesOf(o).some(n => n.toLowerCase().includes(q)))
  const sel = orgs.find(o => o.id === rs.selected) ?? null
  const list = CATEGORIES.map(([cat, label]) => {
    const here = shown.filter(o => o.category === cat)
    if (!here.length) return ''
    return `<div class="vtm-forge-reg-group"><h4>${esc(label)}</h4>${here.map(o => `<button type="button" class="vtm-forge-reg-item ${o.id === rs.selected ? 'active' : ''}" data-org="${o.id}">${pip(o)}<span>${esc(o.name)}</span>${o.clock.label ? clockDots(o.clock) : ''}${clockDue(o) ? '<b class="vtm-forge-due" title="Their next move comes due">!</b>' : ''}</button>`).join('')}</div>`
  }).join('')
  const cand = adoptable()
  const adopt = cand.length ? `<div class="vtm-forge-reg-group vtm-forge-reg-adopt"><h4>Could be adopted (${cand.length})</h4>${cand.map(c => `<div class="vtm-forge-reg-cand"><span>${esc(c.name)}<small> from ${esc(c.from)}</small></span><button type="button" data-adopt="${esc(c.key)}">Adopt</button></div>`).join('')}${cand.length > 1 ? '<button type="button" data-ract="adopt-all">Adopt all</button>' : ''}</div>` : ''
  return `<div class="vtm-forge-reg">
    <aside class="vtm-forge-reg-list">
      <div class="vtm-forge-row"><input type="search" data-rf="search" value="${esc(rs.search)}" placeholder="Find by name"><button type="button" data-ract="new" title="A new organization"><i class="fa-solid fa-plus"></i></button></div>
      ${list || '<p class="vtm-forge-quiet">No organizations yet. Adopt one below, or add your own with +. Organizations and coteries you make in the Lore tab can be adopted here.</p>'}
      ${adopt}
    </aside>
    <section class="vtm-forge-reg-dossier">${sel ? dossier(sel, boons) : '<p class="vtm-forge-quiet">Choose an organization on the left.</p>'}</section>
  </div>`
}

function dossier (o, boons) {
  const cast = castOfWorld()
  const people = peopleOf(o, cast)
  const theirs = boonsOf(boons, namesOf(o))
  const others = cast.filter(e => !people.some(p => p.id === e.id) && !e.pc)
  const field = (k, label, rows = 2, ph = '') => `<label class="vtm-forge-label">${label}</label><textarea data-of="${k}" rows="${rows}" placeholder="${esc(ph)}">${esc(o[k])}</textarea>`
  return `<div class="vtm-forge-reg-title"><input type="text" data-of="name" value="${esc(o.name)}" class="vtm-forge-reg-name">
      <select data-of="category">${opts(CATEGORIES, o.category)}</select></div>
    <input type="text" data-of="kindLine" value="${esc(o.kindLine)}" placeholder="What they are, in a line (a Ventrue-run investment club; the Baron's enforcers)">
    <input type="text" data-of="aliases" value="${esc(o.aliases.join('; '))}" placeholder="Other names, separated by ;">
    <div class="vtm-forge-reg-standing"><span class="vtm-forge-label">Standing with the coterie</span>
      <button type="button" data-ract="standing-down" ${o.standing <= -3 ? 'disabled' : ''}><i class="fa-solid fa-minus"></i></button>
      <span class="vtm-forge-track">${STANDING.map((s, i) => `<i class="${i - 3 === o.standing ? 'now' : ''} ${i < 3 ? 'bad' : i > 3 ? 'good' : ''}" title="${s}"></i>`).join('')}</span>
      <strong>${esc(standingName(o.standing))}</strong>
      <button type="button" data-ract="standing-up" ${o.standing >= 3 ? 'disabled' : ''}><i class="fa-solid fa-plus"></i></button></div>
    ${field('wants', 'What they want', 3)}
    ${field('face', 'The face they show outsiders', 2)}
    ${field('secrets', 'Secret (GM only; never sent to the AI)', 2)}
    <label class="vtm-forge-label">Their next move</label>
    <div class="vtm-forge-row"><input type="text" data-of="clock.label" value="${esc(o.clock.label)}" placeholder="e.g. Seize the Rack from the Anarchs">
      <select data-of="clock.size">${opts(CLOCK_SIZES.map(n => [String(n), `${n} segments`]), String(o.clock.size))}</select></div>
    <div class="vtm-forge-row">${clockDots(o.clock)} <span>${o.clock.filled} of ${o.clock.size}${clockDue(o) ? ' · <strong>comes due</strong>' : ''}</span>
      <button type="button" data-ract="advance" ${!o.clock.label || clockDue(o) ? 'disabled' : ''}><i class="fa-solid fa-forward-step"></i> Advance</button>
      <button type="button" data-ract="reset" ${o.clock.filled ? '' : 'disabled'}><i class="fa-solid fa-rotate-left"></i> Reset</button></div>
    <label class="vtm-forge-label">Where (places, territory) and what they hold</label>
    <input type="text" data-of="places" value="${esc(o.places.join('; '))}" placeholder="Places, separated by ;">
    <input type="text" data-of="holdings" value="${esc(o.holdings.join('; '))}" placeholder="Holdings and resources, separated by ;">
    <label class="vtm-forge-label">Ties to others</label>
    <ul class="vtm-forge-reg-ties">${o.ties.map((t, i) => `<li data-tie="${i}"><input type="text" data-tf="name" value="${esc(t.name)}"><select data-tf="relation">${opts(RELATIONS, t.relation)}</select><input type="text" data-tf="note" value="${esc(t.note)}" placeholder="Why, in a line"><button type="button" data-ract="tie-remove" title="Remove"><i class="fa-solid fa-xmark"></i></button></li>`).join('')}</ul>
    <button type="button" data-ract="tie-add"><i class="fa-solid fa-plus"></i> Add a tie</button>
    <label class="vtm-forge-label">People (${people.length})</label>
    <ul class="vtm-forge-reg-people">${people.map(p => `<li data-person="${p.id}"><a data-ract="open-actor">${esc(p.name)}</a><small>${esc(p.what)}</small><input type="text" data-pf="rank" value="${esc(p.rank)}" placeholder="Rank or role"><button type="button" data-ract="person-remove" title="Not one of them"><i class="fa-solid fa-xmark"></i></button></li>`).join('') || '<li class="vtm-forge-quiet">No one yet. Anyone whose place or coterie is one of its names is listed by themselves; add others here.</li>'}</ul>
    <div class="vtm-forge-row"><select data-rf="add-person"><option value="">Add someone from the cast…</option>${others.map(e => `<option value="${e.id}">${esc(e.name)}${e.what ? ` (${esc(e.what)})` : ''}</option>`).join('')}</select>
      <button type="button" data-ract="make-member" title="Open the Create tab with a request for a new member"><i class="fa-solid fa-user-plus"></i> Make a member</button></div>
    ${theirs.owes.length || theirs.owed.length ? `<label class="vtm-forge-label">Boons</label><ul class="vtm-forge-reg-boonlist">${[...theirs.owes, ...theirs.owed].map(b => `<li class="${liveBoon(b) ? '' : 'settled'}">${esc(boonLine(b))}</li>`).join('')}</ul>` : ''}
    ${field('notes', 'Notes', 2)}
    <div class="vtm-forge-row vtm-forge-reg-foot">${o.source ? `<small>Adopted from ${esc(o.source)}.</small>` : ''}<button type="button" data-ract="delete" class="vtm-forge-danger"><i class="fa-solid fa-trash"></i> Delete</button></div>`
}

const safeQueue = () => { try { return peopleQueue() } catch (err) { console.warn('vtm-chronicle-forge | people to create', err); return [] } }

/** 0.31.0: the people the chronicle mentions (in Forge lore, session prep and recaps) who have no actor yet. */
function drawPeople (people) {
  const aside = getDismissedPeople().length
  const row = p => `<li class="vtm-forge-person">
      <div class="vtm-forge-row"><strong>${esc(p.name)}</strong>${p.role ? `<span class="vtm-forge-quiet">${esc(p.role)}</span>` : ''}
        <button type="button" data-person-make="${esc(p.key)}" title="Open the Create tab with them filled in"><i class="fa-solid fa-wand-magic-sparkles"></i> Create</button>
        <button type="button" data-person-profile="${esc(p.key)}" title="Open the Profile tab with them filled in, for a full sourcebook entry"><i class="fa-solid fa-book-open"></i> Full profile</button>
        <button type="button" data-person-dismiss="${esc(p.key)}" title="Not someone to make; leave them off this list"><i class="fa-solid fa-eye-slash"></i> Set aside</button></div>
      ${p.note ? `<p>${esc(p.note)}</p>` : ''}<small>Mentioned in ${esc(p.from.join('; '))}</small></li>`
  return `<p class="vtm-forge-quiet">People your Forge lore (its People, Members and ties), your session prep and your recaps name, who have no actor in the world yet, most mentioned first. Create opens the Create tab with what is known about them; the new actor takes them off this list.</p>
    ${aside ? `<div class="vtm-forge-row"><span class="vtm-forge-quiet">${aside} set aside.</span><button type="button" data-ract="people-restore">Bring them back</button></div>` : ''}
    <ul class="vtm-forge-threads">${people.map(row).join('') || '<li class="vtm-forge-quiet">Nobody waiting. Everyone the chronicle names has an actor.</li>'}</ul>`
}

function drawThreads (rs, threads, orgs, boons) {
  const press = pressuresFor({ orgs, boons })
  const show = rs.threadFilter ?? 'live'
  const shown = threads.map((t, i) => ({ t, i })).filter(({ t }) => show === 'all' || (show === 'live' ? t.status !== 'resolved' : t.status === show))
  const row = ({ t, i }) => `<li data-thread="${i}" class="vtm-forge-thread ${t.status}">
      <div class="vtm-forge-row"><input type="text" data-thf="title" value="${esc(t.title)}"><select data-thf="status">${opts(STATUSES, t.status)}</select><button type="button" data-ract="thread-remove" title="Delete this thread"><i class="fa-solid fa-xmark"></i></button></div>
      <textarea data-thf="detail" rows="2" placeholder="Where it stands now and what could happen next">${esc(t.detail)}</textarea>
      <input type="text" data-thf="ties" value="${esc(t.ties.join('; '))}" placeholder="Who and what it involves, separated by ;">${t.source ? `<small>From ${esc(t.source)}</small>` : ''}</li>`
  return `${press ? `<div class="vtm-forge-cardlet vtm-forge-pressures"><h4><i class="fa-solid fa-hourglass-half"></i> Pressing now</h4><ul>${press.split('\n').slice(1).map(l => `<li>${esc(l.replace(/^- /, ''))}</li>`).join('')}</ul><small>The Co-GM and the Session tab are told these with every request.</small></div>` : ''}
    <p class="vtm-forge-quiet">The chronicle's open questions. Every request is told the open threads, and the dormant ones (kept for later) that bear on it. A session's wrap-up proposes new and changed threads; the Hooks tab can keep a hook as a dormant thread.</p>
    <div class="vtm-forge-row"><select data-rf="thread-filter">${opts([['live', 'Open and dormant'], ['open', 'Open'], ['dormant', 'Dormant'], ['resolved', 'Resolved'], ['all', 'All']], show)}</select><button type="button" data-ract="thread-add"><i class="fa-solid fa-plus"></i> Add a thread</button></div>
    <ul class="vtm-forge-threads">${shown.map(row).join('') || '<li class="vtm-forge-quiet">No threads here yet.</li>'}</ul>`
}

function drawLedger (boons, orgs) {
  const parties = [...new Set([...orgs.map(o => o.name), ...castOfWorld().map(e => e.name)])].sort()
  const row = (b, i) => `<tr data-boon="${i}" class="${liveBoon(b) ? '' : 'settled'}">
      <td><input type="text" list="vtm-forge-parties" data-bf="debtor" value="${esc(b.debtor)}" placeholder="Who owes"></td>
      <td><input type="text" list="vtm-forge-parties" data-bf="creditor" value="${esc(b.creditor)}" placeholder="To whom"></td>
      <td><select data-bf="level">${opts(BOON_LEVELS.map(l => [l, l]), b.level)}</select></td>
      <td><input type="text" data-bf="what" value="${esc(b.what)}" placeholder="For what"></td>
      <td><select data-bf="status">${opts(BOON_STATUS, b.status)}</select></td>
      <td><button type="button" data-ract="boon-remove" title="Remove"><i class="fa-solid fa-xmark"></i></button></td></tr>`
  return `<datalist id="vtm-forge-parties">${parties.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <p class="vtm-forge-quiet">Prestation between anyone: a person, a coterie, an organization. Boons owed or called in go to every request that names either side; paid and broken ones are kept for the record but not sent.</p>
    <table class="vtm-forge-ledger"><thead><tr><th>Owes</th><th>To</th><th>Weight</th><th>For</th><th>Status</th><th></th></tr></thead>
    <tbody>${boons.map(row).join('') || '<tr><td colspan="6" class="vtm-forge-quiet">No boons yet.</td></tr>'}</tbody></table>
    <button type="button" data-ract="boon-add"><i class="fa-solid fa-plus"></i> Add a boon</button>`
}

export function bindRegister (app, root, on) {
  const rs = app.st.register
  const redraw = () => app.draw()
  const current = () => getOrgs().find(o => o.id === rs.selected)
  const save = async (patch, note = 'Saved.') => {
    const o = current()
    if (!o) return
    await saveOrg({ ...o, ...(typeof patch === 'function' ? patch(o) : patch) })
    rs.note = note
    redraw()
  }

  on('[data-rv]', (e, n) => { rs.view = n.dataset.rv; rs.note = ''; redraw() })
  on('[data-person-make]', (e, n) => {
    const p = safeQueue().find(x => x.key === n.dataset.personMake)
    if (!p) return
    startSpc(app.st.create, { request: personRequest(p), spcType: '', coterieId: '' })
    app.st.create.autostart = false // filled in, not sent: the Storyteller picks the type and threat first
    app.st.tab = 'create'
    app.draw({ resetScroll: true })
  })
  on('[data-person-profile]', (e, n) => {
    const p = safeQueue().find(x => x.key === n.dataset.personProfile)
    if (!p) return
    startProfile(app.st.profile, { request: personRequest(p), detail: 'notable' })
    app.st.tab = 'profile'
    app.draw({ resetScroll: true })
  })
  on('[data-person-dismiss]', async (e, n) => {
    const p = safeQueue().find(x => x.key === n.dataset.personDismiss)
    await dismissPerson(p?.name ?? n.dataset.personDismiss)
    rs.note = `${p?.name ?? 'They'} set aside.`
    redraw()
  })
  on('[data-ract="people-restore"]', async () => {
    await restorePeople()
    rs.note = 'Everyone set aside is back on the list.'
    redraw()
  })
  on('[data-ract="open-journal"]', () => findRegister()?.sheet.render(true))
  on('[data-org]', (e, n) => { rs.selected = n.dataset.org; rs.note = ''; redraw() })
  on('[data-rf="search"]', (e, n) => { rs.search = n.value; redraw() }, 'change')
  on('[data-ract="new"]', async () => {
    const o = await saveOrg({ name: 'New organization' })
    rs.selected = o.id
    rs.note = 'A new organization. Name it and fill in what you know; it is saved as you go.'
    redraw()
  })
  const adoptOne = async key => {
    const c = adoptable().find(x => x.key === key)
    if (!c) return null
    return saveOrg(c.make())
  }
  on('[data-adopt]', async (e, n) => {
    const o = await adoptOne(n.dataset.adopt)
    if (o) { rs.selected = o.id; rs.note = `Adopted "${o.name}". Set its standing and next move, and check its ties.` }
    redraw()
  })
  on('[data-ract="adopt-all"]', async () => {
    let n = 0
    for (const c of adoptable()) { await saveOrg(c.make()); n++ }
    rs.note = `Adopted ${n} organizations.`
    redraw()
  })

  // the dossier's fields
  on('[data-of]', (e, n) => {
    const k = n.dataset.of
    const v = n.value
    if (k === 'clock.label') return save(o => ({ clock: { ...o.clock, label: v } }))
    if (k === 'clock.size') return save(o => ({ clock: { ...o.clock, size: Number(v) } }))
    if (k === 'aliases' || k === 'places' || k === 'holdings') return save({ [k]: v.split(';') })
    return save({ [k]: v })
  }, 'change')
  on('[data-ract="standing-down"]', () => save(o => stepStanding(o, -1)))
  on('[data-ract="standing-up"]', () => save(o => stepStanding(o, 1)))
  on('[data-ract="advance"]', () => save(o => advanceClock(o), 'Advanced.'))
  on('[data-ract="reset"]', () => save(o => resetClock(o), 'The clock is reset.'))
  on('[data-ract="tie-add"]', () => save(o => ({ ties: [...o.ties, { name: 'Someone', relation: 'wary', note: '' }] })))
  on('[data-tf]', (e, n) => {
    const i = Number(n.closest('[data-tie]').dataset.tie)
    return save(o => ({ ties: o.ties.map((t, k) => (k === i ? { ...t, [n.dataset.tf]: n.value } : t)) }))
  }, 'change')
  on('[data-ract="tie-remove"]', (e, n) => {
    const i = Number(n.closest('[data-tie]').dataset.tie)
    return save(o => ({ ties: o.ties.filter((t, k) => k !== i) }))
  })
  on('[data-pf="rank"]', (e, n) => {
    const id = n.closest('[data-person]').dataset.person
    return save(o => ({ ranks: { ...o.ranks, [id]: n.value }, members: o.members.includes(id) ? o.members : [...o.members, id] }))
  }, 'change')
  on('[data-ract="person-remove"]', (e, n) => {
    const id = n.closest('[data-person]').dataset.person
    return save(o => ({ members: o.members.filter(x => x !== id), excluded: [...o.excluded, id] }))
  })
  on('[data-rf="add-person"]', (e, n) => {
    const id = n.value
    if (!id) return
    return save(o => ({ members: [...o.members, id], excluded: o.excluded.filter(x => x !== id) }))
  }, 'change')
  on('[data-ract="open-actor"]', (e, n) => game.actors.get(n.closest('[data-person]').dataset.person)?.sheet.render(true))
  on('[data-ract="make-member"]', () => {
    const o = current()
    if (!o) return
    const cs = app.st.create
    cs.mode = 'spc'
    cs.request = `A member of ${o.name}${o.kindLine ? ` (${o.kindLine})` : ''}: `
    app.st.tab = 'create'
    app.draw({ resetScroll: true })
  })
  on('[data-ract="delete"]', async () => {
    const o = current()
    if (!o || !confirm(`Delete "${o.name}" from the Register? Its people and boons are not touched.`)) return
    await deleteOrg(o.id)
    rs.selected = ''
    rs.note = `Deleted "${o.name}".`
    redraw()
  })

  // the threads
  const saveTh = async (fn, note = 'Saved.') => {
    await saveThreads(fn(getThreads()))
    rs.note = note
    redraw()
  }
  on('[data-rf="thread-filter"]', (e, n) => { rs.threadFilter = n.value; redraw() }, 'change')
  on('[data-ract="thread-add"]', () => saveTh(t => [{ title: 'A new thread', status: 'open', updated: Date.now() }, ...t], 'A new thread: name it and say where it stands.'))
  on('[data-thf]', (e, n) => {
    const i = Number(n.closest('[data-thread]').dataset.thread)
    const k = n.dataset.thf
    return saveTh(list => list.map((t, x) => (x === i ? { ...t, [k]: k === 'ties' ? n.value.split(';') : n.value, updated: Date.now() } : t)))
  }, 'change')
  on('[data-ract="thread-remove"]', (e, n) => {
    const i = Number(n.closest('[data-thread]').dataset.thread)
    return saveTh(list => list.filter((t, x) => x !== i), 'Deleted.')
  })

  // the ledger
  const saveLedger = async (fn, note = 'Saved.') => {
    await saveBoons(fn(getBoons()))
    rs.note = note
    redraw()
  }
  on('[data-ract="boon-add"]', () => saveLedger(b => [...b, { debtor: '', creditor: '', level: 'Minor', what: '', status: 'owed' }], 'A new boon: fill in who owes whom.'))
  on('[data-bf]', (e, n) => {
    const i = Number(n.closest('[data-boon]').dataset.boon)
    return saveLedger(b => b.map((x, k) => (k === i ? { ...x, [n.dataset.bf]: n.value } : x)))
  }, 'change')
  on('[data-ract="boon-remove"]', (e, n) => {
    const i = Number(n.closest('[data-boon]').dataset.boon)
    return saveLedger(b => b.filter((x, k) => k !== i), 'Removed.')
  })
}

