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
import { getOrgs, getOrg, saveOrg, deleteOrg, getBoons, saveBoons, adoptable, peopleOf, findRegister, getThreads, saveThreads } from './register-world.js'
import { STATUSES, pressuresFor } from './threads.js'
import { STANDING, standingName, CATEGORIES, RELATIONS, CLOCK_SIZES, BOON_LEVELS, BOON_STATUS, stepStanding, advanceClock, resetClock, clockDue, boonsOf, namesOf, liveBoon, boonLine, orgKey } from './register.js'
import { saveRewrite, undoFor, undoRewrite, addMembers, adoptAsAlias, getNotSame, markNotSame, setGapDismissed } from './register-world.js'
import { ORG_DETAILS, ROLES, orgSystemPrompt, buildOrgRequest, buildOrgRewrite, normalizeDraft, duplicateOf, likelyMatch, rewriteRows, applyRows, untiedBack, tieBack, blankOrg, memberRequest, leaderOf, writeUpRequest } from './register-ai.js'
import { GAP_KINDS } from './gaps.js'
import { gatherGaps } from './gaps-world.js'
import { MODULE_ID, chat, extractJson, getConnection, isConfigured } from './ai.js'
import { requestContext } from './context.js'
import { loreSystemPrompt, buildLoreRequest } from './prompts-lore.js'
import { normalizeLore } from './spec-lore.js'
import { createLoreJournal, createCoterieFromLore } from './build-lore.js'
import { coteriesAvailable } from './memory.js'
import { drawImport, bindImport } from './coterie-import-ui.js'
import { buildPatchRevision, lastJson, applyPatch, compactHistory } from './polish.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const opts = (list, cur) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')

export function newRegisterState () {
  return { view: 'orgs', selected: '', search: '', note: '', busy: false, gen: null, imp: null, member: null, gapKind: '', showDismissed: false }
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
      <button type="button" class="vtm-forge-mode ${rs.view === 'gaps' ? 'active' : ''}" data-rv="gaps" title="What the world you have is missing, read without the AI"><i class="fa-solid fa-puzzle-piece"></i> World gaps${gapCount()}</button>
      ${findRegister() ? '<button type="button" data-ract="open-journal" title="Open the Register journal"><i class="fa-solid fa-book-open"></i></button>' : ''}</div>
    <p class="vtm-forge-quiet">The chronicle's organizations and debts, kept by you. Every request is told every organization's name, the records of the ones it bears on (named, or the group of someone it names), and the boons between the people it names. Their secrets are never sent. Kept in the GM-only journal <em>VtM Chronicle Register (GM only)</em>.</p>
    ${rs.note ? `<p class="vtm-forge-hint">${esc(rs.note)}</p>` : ''}`
  return `<div class="vtm-forge-register">${head}${rs.view === 'gaps' ? drawGaps(rs) : rs.view === 'people' ? drawPeople(people) : rs.view === 'boons' ? drawLedger(boons, orgs) : rs.view === 'threads' ? drawThreads(rs, threads, orgs, boons) : drawOrgs(rs, orgs, boons)}</div>`
}

function drawOrgs (rs, orgs, boons) {
  const q = rs.search.trim().toLowerCase()
  const shown = orgs.filter(o => !q || namesOf(o).some(n => n.toLowerCase().includes(q)))
  const sel = orgs.find(o => o.id === rs.selected) ?? null
  const list = CATEGORIES.map(([cat, label]) => {
    const here = shown.filter(o => o.category === cat)
    if (!here.length) return ''
    return `<div class="vtm-forge-reg-group"><h4>${esc(label)}</h4>${here.map(o => `<button type="button" class="vtm-forge-reg-item ${o.id === rs.selected ? 'active' : ''}" data-org="${o.id}" data-drop-org="${o.id}" title="Drop an actor or a folder of actors here to add them">${pip(o)}<span>${esc(o.name)}</span>${o.clock.label ? clockDots(o.clock) : ''}${clockDue(o) ? '<b class="vtm-forge-due" title="Their next move comes due">!</b>' : ''}</button>`).join('')}</div>`
  }).join('')
  const cand = candidates(orgs)
  const fresh = cand.filter(c => !c.like).length
  const adopt = cand.length ? `<div class="vtm-forge-reg-group vtm-forge-reg-adopt"><h4>Could be adopted (${cand.length})</h4>${cand.map(c => `<div class="vtm-forge-reg-cand"><span>${esc(c.name)}<small> from ${esc(c.from)}</small>${c.like ? `<small class="vtm-forge-like">Same as <strong>${esc(c.like.name)}</strong>? <a data-same-yes="${esc(c.key)}">Yes</a> · <a data-same-no="${esc(c.key)}">No</a></small>` : ''}</span><button type="button" data-adopt="${esc(c.key)}">Adopt</button></div>`).join('')}${fresh > 1 ? `<button type="button" data-ract="adopt-all" title="Adopts only the ones that look like no organization you keep">Adopt the ${fresh} new</button>` : ''}</div>` : ''
  return `<div class="vtm-forge-reg">
    <aside class="vtm-forge-reg-list">
      <div class="vtm-forge-row"><input type="search" data-rf="search" value="${esc(rs.search)}" placeholder="Find by name (Enter opens, Esc clears)"><button type="button" data-ract="new" title="A new, empty organization"><i class="fa-solid fa-plus"></i></button></div>
      <button type="button" class="vtm-forge-primary vtm-forge-reg-gen" data-ract="gen-new" ${isConfigured() ? '' : 'disabled title="Set up the AI connection first"'}><i class="fa-solid fa-wand-magic-sparkles"></i> Generate organization</button>
      <button type="button" class="vtm-forge-reg-gen" data-ract="imp-open" title="Bring in a coterie you wrote (a coterie file or a write-up): the group, its story and its members, no stats"><i class="fa-solid fa-people-group"></i> Import coterie</button>
      ${list || '<p class="vtm-forge-quiet">No organizations yet. Adopt one below, or add your own with +. Organizations and coteries you make in the Lore tab can be adopted here.</p>'}
      ${adopt}
    </aside>
    <section class="vtm-forge-reg-dossier" ${sel && !rs.gen && !rs.imp ? `data-drop-org="${sel.id}"` : ''}>${rs.imp ? drawImport(rs) : rs.gen ? drawWriter(rs, orgs) : sel ? dossier(sel, boons, orgs, rs) : '<p class="vtm-forge-quiet">Choose an organization on the left, or Generate one.</p>'}</section>
  </div>`
}

const hasCoterie = o => { try { return (game.coteries?.getAllCoteries?.() ?? []).some(c => namesOf(o).some(n => orgKey(n) === orgKey(c.name))) } catch { return false } }

function dossier (o, boons, orgs, rs) {
  const cast = castOfWorld()
  const people = peopleOf(o, cast)
  const back = untiedBack(o, orgs)
  const undo = undoFor(o.id)
  const ai = isConfigured()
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
    ${blankOrg(o) ? `<p class="vtm-forge-hint vtm-forge-reg-blank"><i class="fa-solid fa-feather"></i> Nothing written yet on what they are, want, show or plan. ${ai ? '<button type="button" data-ract="gen-fleshout"><i class="fa-solid fa-wand-magic-sparkles"></i> Flesh out with AI</button>' : ''}</p>` : ''}
    ${undo ? `<p class="vtm-forge-hint">Rewritten ${esc(ago(undo.at))}. <button type="button" data-ract="undo-rewrite"><i class="fa-solid fa-rotate-left"></i> Undo</button></p>` : ''}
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
    ${back.length ? `<div class="vtm-forge-reg-back"><span class="vtm-forge-label">Tied to them, not yet back</span><ul>${back.map(b => `<li><strong>${esc(b.org.name)}</strong> calls them ${esc(RELATION_NAME[b.tie.relation] ?? b.tie.relation)}${b.tie.note ? `: ${esc(b.tie.note)}` : ''} <button type="button" data-tieback="${b.org.id}"><i class="fa-solid fa-arrow-right-arrow-left"></i> Tie back</button></li>`).join('')}</ul></div>` : ''}
    <label class="vtm-forge-label">People (${people.length})${leaderOf(people) ? '' : people.length ? ' <span class="vtm-forge-quiet">· no one leads it</span>' : ''}</label>
    ${people.length > 8 ? `<input type="search" data-rf="people-find" placeholder="Find among ${people.length}">` : ''}
    <ul class="vtm-forge-reg-people">${people.map(p => `<li data-person="${p.id}"><a data-ract="open-actor">${esc(p.name)}</a><small>${esc(p.what)}</small><input type="text" data-pf="rank" value="${esc(p.rank)}" placeholder="Rank or role"><button type="button" data-ract="person-remove" title="Not one of them"><i class="fa-solid fa-xmark"></i></button></li>`).join('') || '<li class="vtm-forge-quiet">No one yet. Anyone whose place or coterie is one of its names is listed by themselves; add others here.</li>'}</ul>
    <div class="vtm-forge-row"><select data-rf="add-person"><option value="">Add someone from the cast…</option>${others.map(e => `<option value="${e.id}">${esc(e.name)}${e.what ? ` (${esc(e.what)})` : ''}</option>`).join('')}</select>
      <button type="button" data-ract="member-open" title="Write a new member with a role; they join it when created"><i class="fa-solid fa-user-plus"></i> Make a new member</button></div>
    ${rs.member ? memberRow(o, people, rs.member) : ''}
    <p class="vtm-forge-quiet vtm-forge-reg-drophint"><i class="fa-solid fa-hand-pointer"></i> Drag actors, tokens or a folder of actors from the sidebar onto this dossier (or onto its name on the left) to add them.</p>
    ${theirs.owes.length || theirs.owed.length ? `<label class="vtm-forge-label">Boons</label><ul class="vtm-forge-reg-boonlist">${[...theirs.owes, ...theirs.owed].map(b => `<li class="${liveBoon(b) ? '' : 'settled'}">${esc(boonLine(b))}</li>`).join('')}</ul>` : ''}
    ${field('notes', 'Notes', 2)}
    <div class="vtm-forge-row vtm-forge-reg-foot">${o.source ? `<small>Adopted from ${esc(o.source)}.</small>` : ''}
      <span class="vtm-forge-reg-foot-ai">${ai ? `<button type="button" data-ract="gen-fleshout" title="Fill what is empty; you tick what to take"><i class="fa-solid fa-wand-magic-sparkles"></i> Flesh out with AI</button><button type="button" data-ract="gen-regen" title="A fresh version of the whole dossier; you tick what to take, with one Undo"><i class="fa-solid fa-arrows-rotate"></i> Regenerate</button><button type="button" data-ract="write-up" title="Write the long sourcebook-style journal from this dossier (Forge Lore folder)"><i class="fa-solid fa-book"></i> Write it up</button>${coteriesAvailable() && !hasCoterie(o) ? '<button type="button" data-ract="as-coterie" title="Make it a coterie in the Coteries module, with its Domain &amp; Politics written from this dossier"><i class="fa-solid fa-people-group"></i> Make it a coterie</button>' : ''}` : ''}</span>
      <button type="button" data-ract="delete" class="vtm-forge-danger"><i class="fa-solid fa-trash"></i> Delete</button></div>`
}

// ------------------------------------------------------- 0.40.0: the writer

const RELATION_NAME = Object.fromEntries(RELATIONS)
const ago = at => { const m = Math.round((Date.now() - (at || 0)) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago` }
let gapsCache = { at: 0, count: 0 }
const gapCount = () => {
  if (Date.now() - gapsCache.at > 60000) { try { gapsCache = { at: Date.now(), count: gatherGaps().count } } catch (err) { console.warn(`${MODULE_ID} | world gaps`, err); gapsCache = { at: Date.now(), count: 0 } } }
  return gapsCache.count ? ` (${gapsCache.count})` : ''
}

/** What could be adopted, each with the organization it looks like (unless said not to be). */
function candidates (orgs) {
  const notSame = getNotSame()
  return adoptable().map(c => ({ ...c, like: likelyMatch(c.name, orgs, notSame[c.key] ?? []) }))
}

function memberRow (o, people, m) {
  const lead = leaderOf(people)
  return `<div class="vtm-forge-cardlet vtm-forge-reg-member">
    <div class="vtm-forge-row"><label class="vtm-forge-inline">Role <select data-mf="role">${opts(ROLES, m.role)}</select></label>
      ${m.role === 'custom' ? `<input type="text" data-mf="post" value="${esc(m.post)}" placeholder="Their post (Keeper of the Ledger)">` : ''}
      <input type="text" data-mf="name" value="${esc(m.name)}" placeholder="Name (optional)"></div>
    <input type="text" data-mf="extra" value="${esc(m.extra)}" placeholder="Anything else (optional): a Toreador who runs the coat check and hears everything">
    ${m.role === 'leader' && lead ? `<p class="vtm-forge-warn">${esc(lead.name)} already leads it${lead.rank ? ` (${esc(lead.rank)})` : ''}. The new one will be a rival claimant, a co-leader or the head of one part.</p>` : ''}
    <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-ract="member-write"><i class="fa-solid fa-feather"></i> Write them</button><button type="button" data-ract="member-close">Cancel</button>
      <span class="vtm-forge-quiet">Opens the Create tab (SPC) with the request written. They join ${esc(o.name)} when you press Create.</span></div></div>`
}

const INTRO = {
  new: 'Describe the group. The AI is sent the chronicle (the Memory, the cast, the Register) and every organization you keep, as ones it must not write again and as ties to weigh. Nothing is written until Create.',
  fleshout: 'The AI keeps its name and what it says, writes what is empty and may extend what is written. Empty fields come ticked; a field you wrote is only replaced if you tick it. Places, holdings and ties are only added to. Nothing is written until Apply.',
  regenerate: 'A fresh version of the whole dossier, every change ticked: untick a field to keep the old one. Its people, ranks, standing, places and other names are always kept. Nothing is written until Apply, and there is one Undo after.'
}

function draftCard (d) {
  const p = (label, v) => (v ? `<h4>${label}</h4><p>${esc(v)}</p>` : '')
  return `<div class="vtm-forge-reg-draft">
    <h3>${esc(d.name)}</h3><small>${esc(CATEGORIES.find(([c]) => c === d.category)?.[1] ?? '')}${d.kindLine ? ` · ${esc(d.kindLine)}` : ''}</small>
    ${d.aliases.length ? `<p class="vtm-forge-quiet">Also called ${esc(d.aliases.join(', '))}</p>` : ''}
    ${p('What they want', d.wants)}${p('The face they show', d.face)}
    ${d.secrets ? `<div class="vtm-forge-gm"><h4><i class="fa-solid fa-lock"></i> Secret</h4><p>${esc(d.secrets)}</p></div>` : ''}
    ${d.clock.label ? `<h4>Their next move</h4><p>${clockDots(d.clock)} ${esc(d.clock.label)}</p>` : ''}
    ${d.places.length ? `<h4>Where</h4><p>${esc(d.places.join('; '))}</p>` : ''}
    ${d.holdings.length ? `<h4>Holds</h4><p>${esc(d.holdings.join('; '))}</p>` : ''}
    ${d.ties.length ? `<h4>Ties</h4><ul class="vtm-forge-items">${d.ties.map(t => `<li><strong>${esc(t.name)}</strong> (${esc(RELATION_NAME[t.relation])})${t.note ? `: ${esc(t.note)}` : ''}</li>`).join('')}</ul>` : ''}
    ${p('Notes', d.notes)}</div>`
}

function drawWriter (rs, orgs) {
  const g = rs.gen
  const org = g.orgId ? orgs.find(o => o.id === g.orgId) : null
  if (g.mode !== 'new' && !org) return '<p class="vtm-forge-quiet">That organization is gone. <button type="button" data-ract="gen-back">Back</button></p>'
  const busy = g.busy ? 'disabled' : ''
  const title = g.mode === 'new' ? 'Generate an organization' : g.mode === 'fleshout' ? `Flesh out ${org.name}` : `Regenerate ${org.name}`
  const places = [...new Set(orgs.flatMap(o => o.places))].sort()
  const form = g.mode === 'new'
    ? `<textarea data-gf="request" rows="3" placeholder="e.g. A Ministry cult working out of a wedding chapel on the Strip, buying the debts of desperate gamblers" ${busy}>${esc(g.request)}</textarea>
       <div class="vtm-forge-row"><label class="vtm-forge-inline">Where <input type="text" list="vtm-forge-orgplaces" data-gf="place" value="${esc(g.place)}" placeholder="Optional: a place or territory" ${busy}></label><datalist id="vtm-forge-orgplaces">${places.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
       <label class="vtm-forge-inline">Detail <select data-gf="detail" ${busy}>${opts(ORG_DETAILS, g.detail)}</select></label></div>`
    : `<input type="text" data-gf="steer" value="${esc(g.steer)}" placeholder="${g.mode === 'fleshout' ? 'Optional: what to lean into (their feud with the Anarchs, their money)' : 'Optional steer: darker, more mortal-facing, a cult rather than a club'}" ${busy}>
       <div class="vtm-forge-row"><label class="vtm-forge-inline">Detail <select data-gf="detail" ${busy}>${opts(ORG_DETAILS, g.detail)}</select></label>
       ${g.mode === 'regenerate' ? `<label class="vtm-forge-inline"><input type="checkbox" data-gf="rename" ${g.rename ? 'checked' : ''} ${busy}> Let it rename (the old name stays as one it goes by)</label>` : ''}</div>`
  let result = ''
  if (g.draft && g.mode === 'new') {
    const dup = g.dup ?? {}
    result = `${dup.exact ? `<p class="vtm-forge-error"><i class="fa-solid fa-clone"></i> You keep this one already: <strong>${esc(dup.exact.name)}</strong> goes by that name. <button type="button" data-ract="gen-dup-flesh" data-id="${dup.exact.id}">Flesh out ${esc(dup.exact.name)} instead</button></p>` : dup.like ? `<p class="vtm-forge-warn"><i class="fa-solid fa-clone"></i> It looks like <strong>${esc(dup.like.name)}</strong>, which you keep. Create it anyway only if it is a different group.</p>` : ''}
      ${draftCard(g.draft)}`
  } else if (g.draft) {
    result = g.rows.length
      ? `<table class="vtm-forge-reg-rows"><thead><tr><th></th><th>Field</th><th>Now</th><th>${g.mode === 'fleshout' ? 'With this' : 'New'}</th></tr></thead><tbody>${g.rows.map((r, i) => `<tr class="${r.ticked ? 'on' : ''}"><td><input type="checkbox" data-grow="${i}" ${r.ticked ? 'checked' : ''} ${busy}></td><th>${esc(r.label)}${r.add ? '<small> (added to)</small>' : ''}</th><td class="old">${esc(r.old) || '<em>empty</em>'}</td><td>${esc(r.next)}</td></tr>`).join('')}</tbody></table>
         ${g.mode === 'regenerate' && g.rename && g.draft.name !== org.name ? `<p class="vtm-forge-hint">Renamed <strong>${esc(g.draft.name)}</strong>; "${esc(org.name)}" stays as a name it goes by.</p>` : ''}`
      : '<p class="vtm-forge-quiet">The AI changed nothing worth offering. Try a different one, or steer it.</p>'
  }
  const foot = g.draft ? `<div class="vtm-forge-refine"><div class="vtm-forge-row"><input type="text" data-gf="revise" value="" placeholder="Change something: make the leader older, add a feud with the Baron" ${busy}><button type="button" data-ract="gen-revise" ${busy}><i class="fa-solid fa-pen-to-square"></i> Revise</button></div></div>
    <div class="vtm-forge-row vtm-forge-actions">${g.mode === 'new'
      ? `<label class="vtm-forge-inline" title="A second AI call writes the long sourcebook-style journal (structure, members, fractures, resources), in the Forge Lore folder"><input type="checkbox" data-gf="writeUp" ${g.writeUp ? 'checked' : ''} ${busy}> Also write it up as a journal</label>
         ${coteriesAvailable() ? `<label class="vtm-forge-inline" title="Makes a coterie in the Coteries module, with its Domain &amp; Politics filled in"><input type="checkbox" data-gf="asCoterie" ${g.asCoterie ?? g.draft?.category === 'coterie' ? 'checked' : ''} ${busy}> Also make it a coterie</label>` : ''}
         <button type="button" class="vtm-forge-primary" data-ract="gen-create" ${busy || g.dup?.exact ? 'disabled' : ''}><i class="fa-solid fa-landmark"></i> Create</button>`
      : `<button type="button" class="vtm-forge-primary" data-ract="gen-apply" ${busy || !g.rows.some(r => r.ticked) ? 'disabled' : ''}><i class="fa-solid fa-check"></i> Apply the ticked changes (${g.rows.filter(r => r.ticked).length})</button>`}
      <button type="button" data-ract="gen-run" ${busy}><i class="fa-solid fa-dice"></i> Try a different one</button><button type="button" data-ract="gen-discard" ${busy}>Discard</button></div>` : ''
  return `<div class="vtm-forge-reg-writer">
    <div class="vtm-forge-row"><button type="button" data-ract="gen-back" ${busy}><i class="fa-solid fa-arrow-left"></i> Back</button><h3>${esc(title)}</h3></div>
    <p class="vtm-forge-quiet">${INTRO[g.mode]}</p>
    ${form}
    <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-ract="gen-run" ${busy}><i class="fa-solid fa-wand-magic-sparkles"></i> ${g.draft ? 'Start over' : 'Generate'}</button></div>
    ${g.busy ? `<p class="vtm-forge-status"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(g.busy)}</p>` : ''}
    ${g.error ? `<p class="vtm-forge-error">${esc(g.error)}</p>` : ''}
    ${g.note ? `<p class="vtm-forge-hint">${esc(g.note)}</p>` : ''}
    ${g.dropped?.length ? `<p class="vtm-forge-quiet">Ties left out (no such organization in the chronicle): ${esc(g.dropped.join(', '))}.</p>` : ''}
    ${result}${foot}</div>`
}

// ------------------------------------------------------ 0.40.0: World gaps

const FIX = {
  fleshout: ['fa-wand-magic-sparkles', 'Flesh out'], member: ['fa-user-plus', 'Make a member'], profile: ['fa-book-open', 'Write a profile'],
  open: ['fa-arrow-up-right-from-square', 'Open'], threads: ['fa-route', 'Threads']
}

function drawGaps (rs) {
  let got
  try { got = gatherGaps({ withDismissed: rs.showDismissed }) } catch (err) { console.error(`${MODULE_ID} | world gaps`, err); return `<p class="vtm-forge-error">Couldn't read the world: ${esc(err.message)}</p>` }
  gapsCache = { at: Date.now(), count: rs.showDismissed ? got.gaps.filter(g => !got.dismissed.includes(g.key)).length : got.count }
  const shown = got.gaps.filter(g => !rs.gapKind || g.kind === rs.gapKind)
  const byKind = GAP_KINDS.map(([k, label]) => [k, label, got.gaps.filter(g => g.kind === k).length]).filter(([, , n]) => n)
  const row = g => {
    const dis = got.dismissed.includes(g.key)
    const [icon, label] = FIX[g.fix] ?? FIX.open
    return `<li class="vtm-forge-gap ${dis ? 'settled' : ''}" data-gap="${esc(g.key)}" data-gap-kind="${g.kind}" data-gap-id="${esc(g.id)}" data-gap-fix="${g.fix}">
      <div class="vtm-forge-row"><strong>${esc(g.subject)}</strong><span>${esc(g.what)}</span>
        <button type="button" data-gap-act="fix"><i class="fa-solid ${icon}"></i> ${label}</button>
        ${g.kind === 'person' && g.fix === 'profile' ? '<button type="button" data-gap-act="sheet"><i class="fa-solid fa-id-card"></i> Sheet</button>' : ''}
        ${costOn() ? '<button type="button" data-gap-act="ask" title="Open the Co-Storyteller with this gap"><i class="fa-solid fa-masks-theater"></i> Ask</button>' : ''}
        <button type="button" data-gap-act="${dis ? 'restore' : 'dismiss'}" title="${dis ? 'Bring it back' : 'Meant to be that way: leave it off the list'}"><i class="fa-solid ${dis ? 'fa-rotate-left' : 'fa-eye-slash'}"></i></button></div></li>`
  }
  return `<div class="vtm-forge-gaps">
    <div class="vtm-forge-cardlet vtm-forge-gaps-head"><div class="vtm-forge-meter" title="${got.settled}% of what the world keeps has no gap"><i style="width:${got.settled}%"></i></div>
      <span><strong>${got.settled}%</strong> settled · ${got.count} gap${got.count === 1 ? '' : 's'} in ${got.total} things read</span>
      <button type="button" data-ract="gaps-refresh"><i class="fa-solid fa-rotate"></i> Read the world again</button></div>
    <p class="vtm-forge-quiet">Read from what you keep, with no AI and no cost: organizations with no leader, nobody in them, no next move or no ties; people who are only a name or are nowhere; places nobody is at; open threads about no one; player characters nobody in the world names.</p>
    <div class="vtm-forge-row"><select data-rf="gap-kind"><option value="">Every kind (${got.gaps.length})</option>${byKind.map(([k, l, n]) => `<option value="${k}" ${rs.gapKind === k ? 'selected' : ''}>${esc(l)} (${n})</option>`).join('')}</select>
      ${got.dismissed.length ? `<label class="vtm-forge-inline"><input type="checkbox" data-rf="gap-dismissed" ${rs.showDismissed ? 'checked' : ''}> Show the ${got.dismissed.length} dismissed</label>` : ''}</div>
    <ul class="vtm-forge-threads">${shown.map(row).join('') || '<li class="vtm-forge-quiet">No gaps here. Everything you keep is connected.</li>'}</ul></div>`
}

const costOn = () => !!(game.modules.get('vtm-chronicle-costoryteller')?.active && game.modules.get('vtm-chronicle-costoryteller').api?.open)

/** The actors a drop carries: an Actor, a token, an actor link, or an Actor folder with its subfolders. null for anything else. */
async function droppedActors (data) {
  if (!data?.type) return null
  if (data.type === 'Actor') { const a = data.uuid ? await fromUuid(data.uuid) : game.actors.get(data.id); return a ? [a] : null }
  if (data.type === 'Token') { const t = data.uuid ? await fromUuid(data.uuid) : null; return t?.actor ? [game.actors.get(t.actor.id) ?? t.actor] : null }
  if (data.type === 'Folder') {
    const f = data.uuid ? await fromUuid(data.uuid) : game.folders.get(data.id)
    if (f?.type !== 'Actor') return null
    const folders = [f, ...(f.getSubfolders?.(true) ?? [])]
    return folders.flatMap(x => x.contents ?? []).filter(a => a.type !== 'group')
  }
  return null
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
  on('[data-org]', (e, n) => {
    if (rs.gen?.busy) return
    rs.selected = n.dataset.org
    rs.note = ''
    rs.gen = null
    rs.imp = null
    rs.member = null
    redraw()
  })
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
  on('[data-ract="delete"]', async () => {
    const o = current()
    if (!o || !confirm(`Delete "${o.name}" from the Register? Its people and boons are not touched.`)) return
    await deleteOrg(o.id)
    rs.selected = ''
    rs.note = `Deleted "${o.name}".`
    redraw()
  })

  // ---- 0.40.0: the writer (Generate, Flesh out, Regenerate)
  const g = () => rs.gen
  const keepGen = () => {
    if (!rs.gen) return
    for (const n of root.querySelectorAll('[data-gf]')) {
      const k = n.dataset.gf
      if (k === 'revise') continue
      rs.gen[k] = n.type === 'checkbox' ? n.checked : n.value
    }
  }
  const runGen = async (label, work) => {
    keepGen()
    const s = g()
    s.busy = label
    s.error = ''
    s.note = ''
    redraw()
    try { await work(s) } catch (err) { console.error(`${MODULE_ID} |`, err); s.error = err.message }
    s.busy = ''
    redraw()
  }
  const openGen = (mode, orgId = '') => {
    rs.gen = { mode, orgId, request: '', place: '', detail: 'standard', steer: '', rename: false, busy: '', error: '', note: '', draft: null, rows: [], history: [], dup: null, dropped: [] }
    rs.member = null
    rs.note = ''
    redraw()
  }
  /** Read a reply into the draft (and the rows, for a rewrite). */
  const takeDraft = (s, raw) => {
    const orgs = getOrgs()
    const self = s.orgId ? orgs.find(o => o.id === s.orgId) : null
    const got = normalizeDraft(raw, { orgs, place: s.mode === 'new' ? s.place : '', self })
    if (got.errors.length) throw new Error(`${got.errors.join(' ')} Try again.`)
    s.dropped = got.dropped
    if (s.mode === 'new') {
      s.draft = got.org
      s.dup = duplicateOf(got.org.name, orgs, { places: s.place ? [s.place] : [] })
    } else {
      const draft = s.mode === 'regenerate' && !s.rename ? { ...got.org, name: self.name } : got.org
      s.draft = draft
      s.rows = rewriteRows(s.mode, self, draft)
    }
  }
  const generateOrg = () => runGen(g()?.mode === 'new' ? 'Writing the organization…' : 'Writing…', async s => {
    if (!isConfigured()) throw new Error('Set up the AI connection first (Connection tab).')
    const orgs = getOrgs()
    const self = s.orgId ? orgs.find(o => o.id === s.orgId) : null
    if (s.mode === 'new' && !s.request.trim()) throw new Error('Describe the group first.')
    const about = s.mode === 'new' ? [s.request, s.place].filter(Boolean).join('\n') : [self.name, self.kindLine, self.wants, s.steer].filter(Boolean).join('\n')
    const { text: context } = await requestContext({ about, notes: getConnection().notes })
    const user = s.mode === 'new'
      ? buildOrgRequest({ request: s.request, place: s.place, orgs, mentions: adoptable().map(c => c.name), context })
      : buildOrgRewrite(s.mode, self, { orgs, members: peopleOf(self), steer: s.steer, rename: s.rename, context })
    const messages = [{ role: 'system', content: orgSystemPrompt(s.mode, s.detail) }, { role: 'user', content: user }]
    const reply = await chat(messages, { area: 'forge.register' })
    takeDraft(s, extractJson(reply))
    s.history = [...messages, { role: 'assistant', content: reply }]
  })
  on('[data-ract="gen-new"]', () => { rs.selected = ''; rs.imp = null; openGen('new') })
  // 0.63.0: Import coterie
  bindImport(root, on, rs, redraw)
  on('[data-ract="gen-fleshout"]', () => openGen('fleshout', rs.selected))
  on('[data-ract="gen-regen"]', () => openGen('regenerate', rs.selected))
  on('[data-ract="gen-back"]', () => { rs.gen = null; redraw() })
  on('[data-ract="gen-discard"]', () => { keepGen(); Object.assign(rs.gen, { draft: null, rows: [], history: [], dup: null, dropped: [], note: '' }); redraw() })
  on('[data-ract="gen-run"]', generateOrg)
  on('[data-gf="detail"], [data-gf="rename"], [data-gf="writeUp"], [data-gf="asCoterie"]', () => keepGen(), 'change')
  on('[data-grow]', (e, n) => { const r = g()?.rows[Number(n.dataset.grow)]; if (r) r.ticked = n.checked; keepGen(); redraw() }, 'change')
  on('[data-ract="gen-revise"]', () => {
    const ask = root.querySelector('[data-gf="revise"]')?.value?.trim()
    if (!ask) { rs.gen.error = 'Say what to change first.'; return redraw() }
    return runGen('Revising…', async s => {
      const base = lastJson(s.history, extractJson)
      if (!base) throw new Error("Couldn't read back the draft. Try a different one.")
      const reply = await chat([...s.history, { role: 'user', content: buildPatchRevision(ask, 'the organization above') }], { area: 'forge.register' })
      const { merged, fields } = applyPatch(base, extractJson(reply))
      takeDraft(s, merged)
      s.history = compactHistory(s.history, merged)
      s.note = fields.length ? `Changed: ${fields.slice(0, 8).join(', ')}.` : 'Nothing changed.'
    })
  })
  on('[data-ract="gen-dup-flesh"]', (e, n) => { rs.selected = n.dataset.id; openGen('fleshout', n.dataset.id) })
  on('[data-ract="gen-create"]', () => runGen('Creating…', async s => {
    const o = await saveOrg(s.draft)
    const asCoterie = coteriesAvailable() && (s.asCoterie ?? s.draft.category === 'coterie')
    let extra = ''
    if (s.writeUp || asCoterie) {
      s.busy = s.writeUp ? 'Created. Writing it up…' : 'Created. Writing its Domain & Politics…'
      redraw()
      try { extra = await writeUp(o, { journal: !!s.writeUp, coterie: asCoterie }) } catch (err) { console.error(`${MODULE_ID} |`, err); extra = ` The write-up failed (${err.message}); try Write it up on the dossier.` }
    }
    rs.gen = null
    rs.selected = o.id
    rs.note = `Created "${o.name}".${extra} Set its standing with the coterie, and add its people.`
  }))
  /** 0.40.0: the long write-up (the old Lore tab's Organization journal) and/or a Coteries-module coterie, from a record. */
  async function writeUp (org, { journal = true, coterie = false } = {}) {
    if (!isConfigured()) throw new Error('Set up the AI connection first.')
    const people = peopleOf(org)
    const { text: context } = await requestContext({ about: [org.name, org.kindLine, org.wants].filter(Boolean).join('\n'), notes: getConnection().notes })
    const messages = [{ role: 'system', content: loreSystemPrompt('organization') }, { role: 'user', content: buildLoreRequest({ request: writeUpRequest(org, people), subtype: org.category === 'coterie' ? 'coterie' : '', context }) }]
    const spec = normalizeLore(extractJson(await chat(messages, { area: 'forge.register' })), 'organization')
    spec.name = org.name
    const done = []
    if (journal) {
      const j = await createLoreJournal(spec, { prompt: `Written up from the Register's "${org.name}"`, model: getConnection().model, place: org.places[0] ?? '' })
      await saveOrg({ ...getOrg(org.id), source: org.source || `the lore journal "${j.name}"` })
      done.push(` Its write-up is the journal "${j.name}" (Forge Lore folder).`)
    }
    if (coterie) {
      const c = await createCoterieFromLore(spec)
      done.push(` It is now a coterie in Coteries, with its Domain & Politics.`)
      if (c?.id) game.coteries?.openCoterie?.(c.id)
    }
    return done.join('')
  }
  on('[data-ract="write-up"]', async () => {
    const o = current()
    if (!o) return
    rs.note = `Writing up "${o.name}"…`
    redraw()
    try { rs.note = `"${o.name}" written up.${await writeUp(o, { journal: true })}` } catch (err) { console.error(`${MODULE_ID} |`, err); rs.note = `Couldn't write it up: ${err.message}` }
    redraw()
  })
  on('[data-ract="as-coterie"]', async () => {
    const o = current()
    if (!o) return
    rs.note = `Writing the Domain & Politics of "${o.name}"…`
    redraw()
    try { rs.note = `"${o.name}" made a coterie.${await writeUp(o, { journal: false, coterie: true })}` } catch (err) { console.error(`${MODULE_ID} |`, err); rs.note = `Couldn't make the coterie: ${err.message}` }
    redraw()
  })
  on('[data-ract="gen-apply"]', () => runGen('Applying…', async s => {
    const before = getOrg(s.orgId)
    if (!before) throw new Error('That organization is gone.')
    const next = applyRows(before, s.rows, { rename: s.mode === 'regenerate' && s.rename, name: s.draft?.name })
    await saveRewrite(before, next)
    const n = s.rows.filter(r => r.ticked).length
    rs.gen = null
    rs.note = `${s.mode === 'regenerate' ? 'Regenerated' : 'Fleshed out'}: ${n} field${n === 1 ? '' : 's'} changed. Undo puts it back as it was.`
  }))
  on('[data-ract="undo-rewrite"]', async () => {
    const back = await undoRewrite(rs.selected)
    rs.note = back ? `"${back.name}" is back as it was.` : 'There is nothing to undo any more (it changed since).'
    redraw()
  })
  on('[data-tieback]', (e, n) => save(o => tieBack(o, getOrg(n.dataset.tieback)), 'Tied back.'))

  // ---- 0.40.0: Make a new member
  on('[data-ract="member-open"]', () => { rs.member = { role: 'member', post: '', name: '', extra: '' }; redraw() })
  on('[data-ract="member-close"]', () => { rs.member = null; redraw() })
  const keepMember = () => { for (const n of root.querySelectorAll('[data-mf]')) rs.member[n.dataset.mf] = n.value }
  on('[data-mf="role"]', () => { keepMember(); redraw() }, 'change')
  on('[data-ract="member-write"]', () => {
    const o = current()
    if (!o || !rs.member) return
    keepMember()
    const people = peopleOf(o)
    const { request, rank } = memberRequest(o, { ...rs.member, members: people })
    startSpc(app.st.create, { request, spcType: '', coterieId: '' })
    app.st.create.autostart = false // written, not sent: the Storyteller can still pick the type, threat and brief
    app.st.create.joinOrg = { id: o.id, name: o.name, rank }
    if (rs.member.name) { app.st.create.brief.fields.name = rs.member.name }
    rs.member = null
    app.st.tab = 'create'
    app.draw({ resetScroll: true })
  })
  on('[data-rf="people-find"]', (e, n) => {
    const q = n.value.trim().toLowerCase()
    for (const li of root.querySelectorAll('.vtm-forge-reg-people li[data-person]')) li.style.display = !q || li.textContent.toLowerCase().includes(q) || (li.querySelector('input')?.value ?? '').toLowerCase().includes(q) ? '' : 'none'
  }, 'input')

  // ---- 0.40.0: the search opens the first it finds (Enter) and clears (Escape)
  on('[data-rf="search"]', (e, n) => {
    if (e.key === 'Escape') { e.preventDefault(); rs.search = ''; redraw() } else if (e.key === 'Enter') {
      e.preventDefault()
      const q = n.value.trim().toLowerCase()
      const hit = getOrgs().find(o => namesOf(o).some(x => x.toLowerCase().includes(q)))
      rs.search = n.value
      if (hit) { rs.selected = hit.id; rs.gen = null }
      redraw()
    }
  }, 'keydown')

  // ---- 0.40.0: likely matches for what could be adopted
  on('[data-same-yes]', async (e, n) => {
    const c = candidates(getOrgs()).find(x => x.key === n.dataset.sameYes)
    if (!c?.like) return
    await adoptAsAlias(c.like.id, c.name)
    rs.note = `"${c.name}" is now a name ${c.like.name} goes by.`
    redraw()
  })
  on('[data-same-no]', async (e, n) => {
    const c = candidates(getOrgs()).find(x => x.key === n.dataset.sameNo)
    if (!c?.like) return
    await markNotSame(c.key, c.like.name)
    rs.note = `"${c.name}" won't be offered as ${c.like.name} again.`
    redraw()
  })

  // ---- 0.40.0: drag actors, tokens or a folder of actors onto an organization
  on('[data-drop-org]', (e, n) => { e.preventDefault(); n.classList.add('vtm-forge-dropping') }, 'dragover')
  on('[data-drop-org]', (e, n) => n.classList.remove('vtm-forge-dropping'), 'dragleave')
  on('[data-drop-org]', async (e, n) => {
    e.preventDefault()
    e.stopPropagation()
    n.classList.remove('vtm-forge-dropping')
    let data = null
    try { data = JSON.parse(e.dataTransfer.getData('text/plain')) } catch { return }
    const actors = await droppedActors(data)
    if (!actors) return
    const pcs = actors.filter(a => a.hasPlayerOwner && a.type !== 'spc')
    const ids = actors.filter(a => !pcs.includes(a)).map(a => a.id)
    if (pcs.length && !ids.length) return ui.notifications.warn(`${pcs.map(a => a.name).join(', ')}: a player's character isn't added to an organization's people (their tie is the coterie's standing).`)
    if (ids.length > 10 && !confirm(`Add ${ids.length} actors to this organization?`)) return
    const org = getOrg(n.dataset.dropOrg)
    const { added, already } = await addMembers(n.dataset.dropOrg, ids)
    const name = id => game.actors.get(id)?.name ?? id
    rs.note = [added.length ? `Added ${added.map(name).join(', ')} to ${org?.name}.` : '', already.length ? `${already.map(name).join(', ')} ${already.length === 1 ? 'is' : 'are'} in it already.` : '', pcs.length ? `${pcs.length} player character${pcs.length === 1 ? '' : 's'} left out.` : ''].filter(Boolean).join(' ')
    if (n.dataset.dropOrg !== rs.selected) rs.selected = n.dataset.dropOrg
    ui.notifications.info(rs.note)
    redraw()
  }, 'drop')

  // ---- 0.40.0: World gaps
  on('[data-ract="gaps-refresh"]', () => { gapsCache = { at: 0, count: 0 }; redraw() })
  on('[data-rf="gap-kind"]', (e, n) => { rs.gapKind = n.value; redraw() }, 'change')
  on('[data-rf="gap-dismissed"]', (e, n) => { rs.showDismissed = n.checked; redraw() }, 'change')
  on('[data-gap-act]', async (e, n) => {
    const li = n.closest('[data-gap]')
    const { gap, gapKind: kind, gapId: id, gapFix: fix } = li.dataset
    const act = n.dataset.gapAct
    if (act === 'dismiss' || act === 'restore') { await setGapDismissed(gap, act === 'dismiss'); gapsCache.at = 0; return redraw() }
    const subject = li.querySelector('strong')?.textContent ?? ''
    const what = li.querySelector('.vtm-forge-row > span')?.textContent ?? ''
    if (act === 'ask') return game.modules.get('vtm-chronicle-costoryteller').api.open({ message: `World gap: ${subject} (${kind}). ${what} What would fit the chronicle here? Propose it as cards.` })
    if (act === 'sheet') return game.actors.get(id)?.sheet.render(true)
    if (kind === 'org') {
      rs.view = 'orgs'
      rs.selected = id
      if (fix === 'fleshout') return openGen('fleshout', id)
      rs.gen = null
      rs.member = fix === 'member' ? { role: /lead/i.test(what) ? 'leader' : 'member', post: '', name: '', extra: '' } : null
      return redraw()
    }
    if (kind === 'person' && fix === 'profile') {
      startProfile(app.st.profile, { request: `${subject}. They already exist as an actor with almost nothing written; write who they are so it can fill their sheet.`, detail: 'minor' })
      app.st.tab = 'profile'
      return app.draw({ resetScroll: true })
    }
    if (kind === 'thread') { rs.view = 'threads'; rs.threadFilter = 'open'; return redraw() }
    if (kind === 'place') return game.journal.get(id)?.sheet.render(true)
    return game.actors.get(id)?.sheet.render(true)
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

