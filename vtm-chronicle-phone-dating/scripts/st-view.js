/**
 * Bleedr: the Storyteller's side, on the GM's own phone.
 *   Inbox   everything waiting on you: likes and date invites set to "GM", messages, hunt rolls
 *   Roster  the profiles: write, generate (built-in or Forge), hide, target at one character
 *   Chats   every character's matches; answer as the profile, accept dates, feed, ghost
 */

import {
  RESONANCES, INTENSITIES, RESONANCE_INFO, INTENSITY_INFO, STATUS_WORDS, generateProfile, countPool, distanceOf, vibesFor, INTENTS
} from './data.js'
import {
  roster, profileById, secretOf, saveProfile, removeProfile, setProfileField, matchesOf, matchOf, hungerOf, isVampire, appName,
  decide, answerDate, reply, ghost, feed, myProfile, resetCharacter, MODULE_ID, setting, spice
} from './store.js'
import { esc, photoHtml, LOGO } from './player-view.js'
import { forgeReady, generateProfiles, draftReply } from './forge-link.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const characters = () => chronicleActors().filter(a => a.hasPlayerOwner || a.getFlag?.(MODULE_ID, 'matches'))

/** Everything waiting on the Storyteller, newest first. */
export function inboxItems () {
  const out = []
  for (const actor of characters()) {
    for (const m of matchesOf(actor)) {
      const p = profileById(m.id)
      if (!p) continue
      const sec = secretOf(m.id)
      const base = { actor, m, p }
      if (m.status === 'pending' && m.asked && sec.replyMode === 'gm') out.push({ ...base, kind: 'like', at: m.at, text: `${m.kind === 'shot' ? 'Sent a Last Call' : 'Liked'} ${p.name}` })
      else if (m.status === 'date' && m.date && sec.replyMode === 'gm') out.push({ ...base, kind: 'date', at: m.date.at, text: `Asked ${p.name} out: ${m.date.place}${m.date.when ? `, ${m.date.when}` : ''}` })
      else if (m.waiting && !['drained', 'ghosted', 'unmatched'].includes(m.status)) out.push({ ...base, kind: 'msg', at: m.waiting, text: `"${m.msgs.at(-1)?.text ?? ''}"` })
      if (m.hunt && !m.hunt.seen && m.status === 'dateSet') out.push({ ...base, kind: 'hunt', at: m.hunt.at, text: `Made their move on ${p.name}: ${m.hunt.successes} successes vs Difficulty ${sec.difficulty}` })
    }
  }
  return out.sort((a, b) => b.at - a.at)
}

const ICON = { like: 'fa-heart', date: 'fa-calendar-plus', msg: 'fa-comment', hunt: 'fa-dice-d10' }

function head (title, { back = false, right = '' } = {}) {
  return `<header class="nc-head">${back ? '<button class="nc-icon-btn" data-st="back" aria-label="Back"><i class="fa-solid fa-chevron-left"></i></button>' : LOGO}
    <strong class="nc-title">${esc(title)}</strong><span class="nc-head-right">${right}</span></header>`
}

function tabs (screen, n) {
  const t = (id, icon, label, badge = 0) => `<button class="nc-tab${screen === id ? ' on' : ''}" data-st="tab" data-tab="${id}"><i class="${icon}"></i><span>${label}</span>${badge ? `<b class="nc-dot">${badge}</b>` : ''}</button>`
  return `<nav class="nc-tabs">${t('inbox', 'fa-solid fa-inbox', 'Inbox', n)}${t('roster', 'fa-solid fa-address-book', 'Roster')}${t('chats', 'fa-solid fa-comments', 'Chats')}</nav>`
}

function inboxHtml () {
  const items = inboxItems()
  if (!items.length) return '<div class="nc-empty"><i class="fa-solid fa-mug-hot"></i><strong>Nothing waiting on you</strong><span>Likes, invites and messages set to "GM answers" land here, with every message and hunt roll.</span></div>'
  return `<ul class="nc-rows">${items.map(i => `<li><button class="nc-row" data-st="thread" data-actor="${i.actor.id}" data-id="${esc(i.p.id)}">
    ${photoHtml(i.p, 'nc-avatar')}<span class="nc-row-main"><strong>${esc(i.actor.name)} <span class="nc-muted">→</span> ${esc(i.p.name)}</strong><span>${esc(i.text)}</span></span>
    <span class="nc-row-side"><i class="fa-solid ${ICON[i.kind]} nc-accent"></i></span></button></li>`).join('')}</ul>`
}

function rosterHtml (state) {
  const list = roster()
  const busy = state.generating
  const forge = forgeReady()
  return `<div class="nc-st-tools">
      <button class="nc-pill" data-st="new"><i class="fa-solid fa-plus"></i> New</button>
      <button class="nc-pill" data-st="random"><i class="fa-solid fa-dice"></i> Random</button>
      ${forge ? `<button class="nc-pill nc-pill-forge" data-st="forge"${busy ? ' disabled' : ''}><i class="fa-solid fa-${busy ? 'spinner fa-spin' : 'wand-magic-sparkles'}"></i> ${busy ? 'Writing…' : 'Forge'}</button>` : ''}
    </div>
    ${state.forgeOpen && forge ? `<form class="nc-st-forge" data-st="forgeform">
      <label>How many<select name="count">${[1, 2, 3, 4, 5, 6].map(n => `<option${n === 3 ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Resonance<select name="resonance"><option value="">A mix</option>${RESONANCES.map(r => `<option value="${r}">${RESONANCE_INFO[r].label}</option>`).join('')}</select></label>
      <textarea name="brief" rows="2" placeholder="Optional steer: nurses off the night shift at Sunrise, tourists on a bender…"></textarea>
      <button class="nc-primary" type="submit">Write profiles</button></form>` : ''}
    ${list.length ? `<ul class="nc-rows">${list.map(p => {
      const R = RESONANCE_INFO[p.resonance]
      const sec = secretOf(p.id)
      const tag = p.gone ? 'Dead' : p.active === false ? 'Hidden' : p.forActors.length ? `For ${p.forActors.map(id => game.actors.get(id)?.name ?? '?').join(', ')}` : 'Everyone'
      return `<li><button class="nc-row${p.gone || p.active === false ? ' gone' : ''}" data-st="edit" data-id="${esc(p.id)}">${photoHtml(p, 'nc-avatar')}
        <span class="nc-row-main"><strong>${esc(p.name)}, ${esc(p.age)}</strong>${p.actorId && game.actors.get(p.actorId) ? ` <span class="nc-row-actor" title="Played by this character (set up in the Forge)"><i class="fa-solid fa-masks-theater"></i> ${esc(game.actors.get(p.actorId).name)}</span>` : ''}<span><b class="nc-res" style="--res:${R.color}">${esc(R.label)}${p.intensity !== 'fleeting' && p.intensity !== 'none' ? ` · ${esc(INTENSITY_INFO[p.intensity].label)}` : ''}</b> ${esc(p.job)}</span></span>
        <span class="nc-row-side nc-row-tag">${esc(tag)}<br>${sec.replyMode === 'gm' ? 'GM answers' : `${sec.interest}% keen`}</span></button></li>`
    }).join('')}</ul>` : `<div class="nc-empty"><i class="fa-solid fa-address-book"></i><strong>No profiles yet</strong><span>Add one, roll a random one${forge ? ', or have the Forge write a few' : ''}. Players only see who you put here.</span></div>`}`
}

function editHtml (state) {
  const p = state.draft
  const s = state.draftSecret
  const sel = (name, opts, cur, labels = {}) => `<select name="${name}">${opts.map(o => `<option value="${o}"${o === cur ? ' selected' : ''}>${esc(labels[o] ?? o)}</option>`).join('')}</select>`
  const pcs = chronicleActors().filter(a => a.hasPlayerOwner)
  const R = RESONANCE_INFO[p.resonance] ?? RESONANCE_INFO.none
  return `<form class="nc-st-edit" data-st="editform">
    <button type="button" class="nc-me-photo" data-st="photo">${photoHtml(p, 'nc-avatar-xl')}<span><i class="fa-solid fa-camera"></i></span></button>
    <div class="nc-st-photos" title="More pictures: players tap through them on the card">${(p.photos ?? []).map((u, i) => `<span class="nc-st-thumb" style="background-image:url('${esc(u)}')"><button type="button" data-st="rmphoto" data-i="${i}" aria-label="Remove"><i class="fa-solid fa-xmark"></i></button></span>`).join('')}${(p.photos ?? []).length < 5 ? '<button type="button" class="nc-st-thumb nc-st-add" data-st="addphoto" aria-label="Add a picture"><i class="fa-solid fa-plus"></i></button>' : ''}</div>
    <div class="nc-grid2"><label>Name<input name="name" value="${esc(p.name)}" maxlength="40"></label><label>Age<input type="number" name="age" value="${esc(p.age)}" min="18" max="99"></label></div>
    <label>Job<input name="job" value="${esc(p.job)}" maxlength="60"></label>
    <div class="nc-grid2"><label>Neighborhood<input name="area" value="${esc(p.area)}" maxlength="50"></label><label>Miles away<input type="number" name="distance" value="${esc(p.distance || distanceOf(p))}" min="0" max="99" step="0.5"></label></div>
    <label>Bio<textarea name="bio" rows="3" maxlength="400">${esc(p.bio)}</textarea></label>
    ${[0, 1].map(i => `<div class="nc-grid2"><label>Prompt ${i + 1}<input name="q${i}" value="${esc(p.prompts[i]?.q ?? '')}" maxlength="60"></label><label>Answer<input name="a${i}" value="${esc(p.prompts[i]?.a ?? '')}" maxlength="160"></label></div>`).join('')}
    <label>First message after a match<input name="opener" value="${esc(p.opener)}" maxlength="200" placeholder="Leave empty to let the player go first"></label>
    <label>Here for <span class="nc-muted">(a chip on the card, e.g. Just tonight)</span><input name="intent" value="${esc(p.intent ?? '')}" maxlength="40" list="nc-intents"><datalist id="nc-intents">${[...new Set(Object.values(INTENTS).flat())].map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>

    <div class="nc-label">The blood <span class="nc-muted">(players see it only as vibes)</span></div>
    <div class="nc-grid2"><label>Resonance${sel('resonance', RESONANCES, p.resonance, Object.fromEntries(RESONANCES.map(r => [r, RESONANCE_INFO[r].label])))}</label>
      <label>Intensity${sel('intensity', INTENSITIES, p.intensity, Object.fromEntries(INTENSITIES.map(r => [r, INTENSITY_INFO[r].label])))}</label></div>
    <div class="nc-st-res" style="--res:${R.color}">${esc(R.emotion)}${R.disciplines.length ? ` · ${esc(R.disciplines.join(', '))}` : ''} · shows as: ${esc(vibesFor(p).join(', '))}</div>

    <div class="nc-label">Storyteller only</div>
    <div class="nc-grid2"><label>Who answers${sel('replyMode', ['auto', 'gm'], s.replyMode, { auto: 'Automatic', gm: 'I do (inbox)' })}</label>
      <label>Hunt Difficulty<input type="number" name="difficulty" value="${esc(s.difficulty)}" min="1" max="9"></label></div>
    <label>How keen (automatic likes and dates): <b data-st-out="interest">${s.interest}%</b><input type="range" name="interest" min="0" max="100" value="${esc(s.interest)}"></label>
    <label>Secret<textarea name="secret" rows="2" maxlength="600" placeholder="A complication: a jealous ex, a cop, already someone's herd…">${esc(s.secret)}</textarea></label>
    <label>Notes<textarea name="notes" rows="2" maxlength="600">${esc(s.notes)}</textarea></label>
    <div class="nc-label">Who sees this profile</div>
    <div class="nc-checks"><label class="nc-check"><input type="checkbox" name="active"${p.active !== false && !p.gone ? ' checked' : ''}> Live in the app</label>
      ${pcs.map(a => `<label class="nc-check"><input type="checkbox" name="for" value="${a.id}"${p.forActors.includes(a.id) ? ' checked' : ''}> Only ${esc(a.name)}</label>`).join('')}</div>
    <input type="hidden" name="photo" value="${esc(p.photo)}">
    <div class="nc-st-row"><button type="submit" class="nc-primary">Save</button>${p.id ? '<button type="button" class="nc-ghost nc-danger" data-st="delete">Delete</button>' : ''}</div>
  </form>`
}

function chatsHtml () {
  const groups = characters().map(a => ({ a, list: matchesOf(a).filter(m => profileById(m.id) && m.status !== 'unmatched') })).filter(g => g.list.length)
  if (!groups.length) return '<div class="nc-empty"><i class="fa-regular fa-comments"></i><strong>No matches yet</strong><span>When a character likes a profile, it shows up here.</span></div>'
  return groups.map(({ a, list }) => `<div class="nc-label">${esc(a.name)}${isVampire(a) ? ` <span class="nc-muted">· Hunger ${hungerOf(a)}</span>` : ''}<button class="nc-link" data-st="reset" data-actor="${a.id}">Reset</button></div>
    <ul class="nc-rows">${list.map(m => {
      const p = profileById(m.id)
      return `<li><button class="nc-row" data-st="thread" data-actor="${a.id}" data-id="${esc(m.id)}">${photoHtml(p, 'nc-avatar')}
        <span class="nc-row-main"><strong>${esc(p.name)}</strong><span>${esc(m.msgs.at(-1)?.text ?? '')}</span></span>
        <span class="nc-row-side nc-row-tag">${esc(STATUS_WORDS[m.status] ?? m.status)}${m.waiting ? '<br><b class="nc-accent">Your turn</b>' : ''}</span></button></li>`
    }).join('')}</ul>`).join('')
}

function threadHtml (state) {
  const actor = game.actors.get(state.actorId)
  const m = matchOf(actor, state.candId)
  const p = profileById(state.candId)
  if (!actor || !m || !p) return '<div class="nc-empty"><strong>That chat is gone</strong></div>'
  const sec = secretOf(p.id)
  const R = RESONANCE_INFO[p.resonance]
  const I = INTENSITY_INFO[p.intensity]
  const hunger = isVampire(actor) ? hungerOf(actor) : 0
  const me = myProfile(actor)
  let acts = ''
  if (m.status === 'pending' || m.status === 'declined') acts = '<button class="nc-pill" data-st="match">Match</button>' + (m.status === 'pending' ? '<button class="nc-pill nc-pill-quiet" data-st="pass">Pass</button>' : '')
  else if (m.status === 'date') acts = '<button class="nc-pill" data-st="dateyes">Accept the date</button><button class="nc-pill nc-pill-quiet" data-st="dateno">Turn it down</button>'
  if (['matched', 'date', 'dateSet', 'fed'].includes(m.status)) acts += '<button class="nc-pill" data-st="feedopen"><i class="fa-solid fa-droplet"></i> Feed</button><button class="nc-pill nc-pill-quiet" data-st="ghost">Ghost</button>'
  let hunt = ''
  if (m.hunt) {
    const ok = m.hunt.successes >= sec.difficulty
    const messy = ok && m.hunt.critical && m.hunt.messyChance
    const bestial = !ok && m.hunt.bestialChance
    hunt = `<div class="nc-st-hunt ${ok ? 'ok' : 'fail'}"><i class="fa-solid fa-dice-d10"></i> ${esc(m.hunt.label)}: <b>${m.hunt.successes}</b> vs Difficulty ${sec.difficulty}, ${ok ? 'they get them alone' : 'it falls apart'}${messy ? '. <b>Messy critical</b>' : ''}${bestial ? '. <b>Bestial failure</b>' : ''}${m.hunt.critical && !messy && ok ? '. Critical' : ''}.</div>`
  }
  const feedPanel = state.feedOpen ? `<form class="nc-st-feed" data-st="feedform">
      <div class="nc-grid2"><label>Hunger slaked<input type="number" name="slake" min="0" max="5" value="${Math.max(1, Math.min(hunger, sec.difficulty))}"></label>
      <label class="nc-check"><input type="checkbox" name="drained"> Drained (they die)</label></div>
      <label class="nc-check"><input type="checkbox" name="reveal" checked> Tell the player how it tasted</label>
      <button class="nc-primary" type="submit">Feed: Hunger ${hunger} → <span data-st-out="after">${Math.max(1, hunger - Math.max(1, Math.min(hunger, sec.difficulty)))}</span></button></form>` : ''
  return `${head(`${actor.name} · ${p.name}`, { back: true })}
    <div class="nc-st-card" style="--res:${R.color}">
      <div><b class="nc-res">${esc(R.label)} · ${esc(I.label)}</b> ${esc(R.emotion)}${R.disciplines.length ? ` · ${esc(R.disciplines.join(', '))}` : ''}</div>
      <div class="nc-muted">${esc(STATUS_WORDS[m.status] ?? m.status)} · ${sec.replyMode === 'gm' ? 'you answer' : `automatic, ${sec.interest}% keen`} · Difficulty ${sec.difficulty}${m.date ? ` · ${esc(m.date.place)}${m.date.when ? `, ${esc(m.date.when)}` : ''}` : ''}</div>
      ${sec.secret ? `<div class="nc-st-secret"><i class="fa-solid fa-user-secret"></i> ${esc(sec.secret)}</div>` : ''}
      <div class="nc-st-acts">${acts}</div>
    </div>
    ${hunt}${feedPanel}
    <div class="nc-thread">${m.msgs.map(x => `<div class="nc-msg ${x.from === 'me' ? 'them' : 'me'}"><span>${esc(x.text)}</span></div>`).join('') || `<div class="nc-msg-sys">No messages yet. ${esc(me.name)} sees ${esc(p.name)}'s side on the right.</div>`}</div>
    <form class="nc-compose" data-st="reply"><input type="text" name="text" placeholder="Reply as ${esc(p.name)}" autocomplete="off" maxlength="600" value="${esc(state.draftText ?? '')}">
      ${forgeReady() && setting('aiReplies') !== 'off' ? `<button type="button" data-st="draft" aria-label="Draft with Forge"${state.drafting ? ' disabled' : ''}><i class="fa-solid fa-${state.drafting ? 'spinner fa-spin' : 'wand-magic-sparkles'}"></i></button>` : ''}
      <button type="submit" aria-label="Send"><i class="fa-solid fa-paper-plane"></i></button></form>`
}

export function renderStoryteller (el, state, ctx) {
  state.screen ??= 'inbox'
  const s = state.screen
  let html
  if (s === 'edit') html = head(state.draft?.id ? state.draft.name : 'New profile', { back: true }) + `<div class="nc-body">${editHtml(state)}</div>`
  else if (s === 'thread') html = threadHtml(state)
  else {
    const title = s === 'roster' ? 'Roster' : s === 'chats' ? 'Chats' : `${appName()} · Storyteller`
    html = head(title) + `<div class="nc-body">${s === 'roster' ? rosterHtml(state) : s === 'chats' ? chatsHtml() : inboxHtml()}</div>` + tabs(s, inboxItems().length)
  }
  el.innerHTML = `<div class="nc nc-st nc-screen-${s}">${html}</div>`
  if (s === 'thread') {
    const t = el.querySelector('.nc-thread'); if (t) t.scrollTop = t.scrollHeight
    const actor = game.actors.get(state.actorId)
    const m = matchOf(actor, state.candId)
    if (m?.hunt && !m.hunt.seen) actor.update({ [`flags.${MODULE_ID}.matches.${state.candId}.hunt.seen`]: true })
  }
  wireSt(el, state, ctx)
}

function openEditor (state, id) {
  const p = id ? profileById(id) : null
  state.draft = p ? foundry.utils.deepClone(p) : { ...generateProfile({ spice: spice() }), id: '', photo: '', forActors: [], active: true, prompts: [] }
  if (!p) state.draft.prompts = []
  state.draftSecret = id ? secretOf(id) : { interest: 60, replyMode: 'auto', difficulty: 3, secret: '', notes: '' }
  state.screen = 'edit'
}

function readEditor (form, state) {
  const d = Object.fromEntries(new FormData(form).entries())
  const prompts = [0, 1].map(i => ({ q: d[`q${i}`], a: d[`a${i}`] }))
  const profile = {
    ...state.draft, name: d.name, age: d.age, job: d.job, area: d.area, distance: d.distance, bio: d.bio, prompts, opener: d.opener, intent: d.intent,
    resonance: d.resonance, intensity: d.intensity, photo: d.photo, active: !!d.active, forActors: new FormData(form).getAll('for')
  }
  if (profile.active) profile.gone = false
  const secret = { interest: d.interest, replyMode: d.replyMode, difficulty: d.difficulty, secret: d.secret, notes: d.notes }
  return { profile, secret }
}

function wireSt (el, state, ctx) {
  const root = el.querySelector('.nc')
  const go = (patch) => { Object.assign(state, patch); ctx.rerender() }
  const actor = () => game.actors.get(state.actorId)
  root.addEventListener('input', (ev) => {
    const f = ev.target.form
    if (ev.target.name === 'interest') { const o = root.querySelector('[data-st-out="interest"]'); if (o) o.textContent = `${ev.target.value}%` }
    if (f?.dataset.st === 'feedform') {
      const a = actor(); const h = hungerOf(a)
      const drained = f.elements.drained.checked
      const o = root.querySelector('[data-st-out="after"]'); if (o) o.textContent = Math.max(drained ? 0 : 1, h - Number(f.elements.slake.value || 0))
    }
    if (ev.target.name === 'text' && f?.dataset.st === 'reply') state.draftText = ev.target.value
    if (f?.dataset.st === 'editform' && ['resonance', 'intensity'].includes(ev.target.name)) {
      Object.assign(state.draft, readEditor(f, state).profile); state.draftSecret = readEditor(f, state).secret; ctx.rerender()
    }
  })
  root.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-st]')
    if (!b || b.tagName === 'FORM') return
    const what = b.dataset.st
    const a = actor()
    try {
      if (what === 'tab') return go({ screen: b.dataset.tab, forgeOpen: false })
      if (what === 'back') return go({ screen: state.screen === 'edit' ? 'roster' : state.from || 'inbox', feedOpen: false, draftText: '' })
      if (what === 'thread') return go({ screen: 'thread', actorId: b.dataset.actor, candId: b.dataset.id, from: state.screen, feedOpen: false, draftText: '' })
      if (what === 'new') { openEditor(state, null); state.draft = { ...state.draft, name: '', bio: '', job: '', area: '', opener: '', intent: '' }; return ctx.rerender() }
      if (what === 'random') { openEditor(state, null); const g = generateProfile({ spice: spice() }); state.draft = { ...state.draft, ...g, id: '' }; state.draftSecret = { ...state.draftSecret, interest: g.interest, difficulty: g.difficulty }; return ctx.rerender() }
      if (what === 'edit') { openEditor(state, b.dataset.id); return ctx.rerender() }
      if (what === 'forge') return go({ forgeOpen: !state.forgeOpen })
      if (what === 'photo') {
        const path = await ctx.phone?.pickImage?.({ title: 'Profile photo', crop: { aspectRatio: 3 / 4 } })
        if (path) { const f = root.querySelector('form[data-st="editform"]'); Object.assign(state.draft, readEditor(f, state).profile, { photo: path }); state.draftSecret = readEditor(f, state).secret; ctx.rerender() }
        return
      }
      if (what === 'addphoto' || what === 'rmphoto') {
        const f = root.querySelector('form[data-st="editform"]')
        Object.assign(state.draft, readEditor(f, state).profile); state.draftSecret = readEditor(f, state).secret
        const list = [...(state.draft.photos ?? [])]
        if (what === 'rmphoto') list.splice(Number(b.dataset.i), 1)
        else { const path = await ctx.phone?.pickImage?.({ title: 'Another picture', crop: { aspectRatio: 3 / 4 } }); if (!path) return; list.push(path) }
        state.draft.photos = list.slice(0, 5)
        return ctx.rerender()
      }
      if (what === 'delete') { await removeProfile(state.draft.id); return go({ screen: 'roster' }) }
      if (what === 'reset') { await resetCharacter(game.actors.get(b.dataset.actor)); return ctx.rerender() }
      if (what === 'match') { await decide(a, state.candId, true); return ctx.rerender() }
      if (what === 'pass') { await decide(a, state.candId, false); return go({ screen: state.from || 'inbox' }) }
      if (what === 'dateyes') { await answerDate(a, state.candId, true); return ctx.rerender() }
      if (what === 'dateno') { await answerDate(a, state.candId, false); return ctx.rerender() }
      if (what === 'ghost') { await ghost(a, state.candId); return ctx.rerender() }
      if (what === 'feedopen') return go({ feedOpen: !state.feedOpen })
      if (what === 'draft') {
        state.drafting = true; ctx.rerender()
        try { state.draftText = await draftReply(a, state.candId) } catch (err) { ui.notifications.warn(`Forge couldn't write a reply: ${err.message ?? err}`) }
        state.drafting = false; return ctx.rerender()
      }
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      ui.notifications.error(`${appName()}: ${err.message ?? err}`)
    }
  })
  root.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const f = ev.target
    const d = Object.fromEntries(new FormData(f).entries())
    const a = actor()
    try {
      if (f.dataset.st === 'reply') {
        const text = String(d.text ?? '').trim()
        if (!text) return
        state.draftText = ''
        await reply(a, state.candId, text)
        ctx.rerender()
      } else if (f.dataset.st === 'feedform') {
        await feed(a, state.candId, { slake: Number(d.slake) || 0, drained: !!d.drained, revealTo: !!d.reveal })
        go({ feedOpen: false })
      } else if (f.dataset.st === 'editform') {
        const { profile, secret } = readEditor(f, state)
        await saveProfile(profile, secret)
        go({ screen: 'roster' })
      } else if (f.dataset.st === 'forgeform') {
        go({ generating: true, forgeOpen: false })
        try {
          const made = await generateProfiles({ count: Number(d.count) || 3, brief: d.brief, resonance: d.resonance })
          for (const x of made) await saveProfile(x.profile, x.secret)
          ui.notifications.info(`${appName()}: the Forge wrote ${made.length} ${made.length === 1 ? 'profile' : 'profiles'}.`)
        } finally { go({ generating: false }) }
      }
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      ui.notifications.error(`${appName()}: ${err.message ?? err}`)
    }
  })
}

export { setProfileField, countPool }
