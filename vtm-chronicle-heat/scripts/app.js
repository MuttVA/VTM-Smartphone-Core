/**
 * VtM Chronicle Suite — Heat: the phone app.
 *
 * Players: their fangs, who is after them, laying low, and tonight's log.
 * The Storyteller's own phone: every character's Heat, with raise / lower / clear and the log.
 */

import { MODULE_ID, L, setting, getState, myActor, trackedActors, change, layLow } from './store.js'
import { entryOf, nextDropAt, shortWait, tierKey, HEAT_MAX } from './rules.js'
import { fangsHTML, esc } from './fangs.js'

const mounts = new Set()

// Keep the lay-low countdown in an open app honest.
setInterval(() => { for (const m of mounts) if (m.el.querySelector?.('.vh-lowcard.is-on')) m.draw() }, 30000)

export function redrawApps () {
  for (const m of [...mounts]) {
    if (!m.el.isConnected || m.el.dataset.vhMount !== m.token) { mounts.delete(m); continue }
    m.draw()
  }
}

const timeOf = (at) => {
  try { return new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) } catch { return '' }
}

function logHTML (entry) {
  if (!entry.log?.length) return `<p class="vh-empty">${esc(L('App.NoLog'))}</p>`
  return `<ol class="vh-log">${entry.log.map(e => `
    <li class="vh-log-row ${e.delta > 0 ? 'is-up' : 'is-down'}">
      <span class="vh-log-delta">${e.delta > 0 ? `+${e.delta}` : e.delta}</span>
      <span class="vh-log-why">${esc(e.why || L(e.delta > 0 ? 'App.Rose' : 'App.Fell'))}</span>
      <span class="vh-log-time">${esc(timeOf(e.at))}</span>
    </li>`).join('')}</ol>`
}

function meterHTML (entry) {
  const tier = tierKey(entry.level)
  return `
    <div class="vh-meter vh-level-${entry.level}${entry.layLow ? ' is-low' : ''}">
      ${fangsHTML(entry.level, { size: 'app', label: L('Hud.Aria', { level: entry.level, tier: L(`Tier.${tier}`) }) })}
      <div class="vh-tier">${esc(L(`Tier.${tier}`))}</div>
      <div class="vh-who">${esc(L(`Who.${tier}`))}</div>
    </div>`
}

function layLowHTML (entry) {
  if (entry.level <= 0) return ''
  const minutes = Number(setting('layLowMinutes', 20))
  if (entry.layLow) {
    const due = nextDropAt(entry, minutes)
    return `
      <div class="vh-card vh-lowcard is-on">
        <div class="vh-card-title"><i class="fa-solid fa-door-closed"></i> ${esc(L('App.LayingLow'))}</div>
        <p>${esc(L('App.LayingLowText', { since: timeOf(entry.layLow.since), wait: shortWait((due ?? Date.now()) - Date.now()) }))}</p>
        <button type="button" class="vh-btn" data-action="surface"><i class="fa-solid fa-door-open"></i> ${esc(L('App.Surface'))}</button>
      </div>`
  }
  return `
    <div class="vh-card vh-lowcard">
      <div class="vh-card-title"><i class="fa-solid fa-door-closed"></i> ${esc(L('App.LayLow'))}</div>
      <p>${esc(minutes > 0 ? L('App.LayLowText', { minutes }) : L('App.LayLowOff'))}</p>
      <button type="button" class="vh-btn is-primary" data-action="lay-low" ${minutes > 0 ? '' : 'disabled'}><i class="fa-solid fa-door-closed"></i> ${esc(L('App.LayLow'))}</button>
    </div>`
}

function renderPlayer (el, actor) {
  if (!actor) {
    el.innerHTML = `<div class="vh-app"><p class="vh-empty">${esc(L('App.NoCharacter'))}</p></div>`
    return
  }
  const entry = entryOf(getState(), actor.id)
  el.innerHTML = `
    <div class="vh-app vh-player">
      <header class="vh-head"><span class="vh-title">${esc(L('App.Title'))}</span><span class="vh-sub">${esc(actor.name)}</span></header>
      ${meterHTML(entry)}
      ${layLowHTML(entry)}
      <div class="vh-card">
        <div class="vh-card-title"><i class="fa-solid fa-list"></i> ${esc(L('App.Log'))}</div>
        ${logHTML(entry)}
      </div>
    </div>`
  el.querySelector('[data-action="lay-low"]')?.addEventListener('click', () => layLow(actor.id, true))
  el.querySelector('[data-action="surface"]')?.addEventListener('click', () => layLow(actor.id, false))
}

function renderBoard (el, state) {
  const all = getState()
  const actors = trackedActors().sort((a, b) => entryOf(all, b.id).level - entryOf(all, a.id).level || a.name.localeCompare(b.name))
  const open = state.actorId ? game.actors.get(state.actorId) : null
  if (open) {
    const entry = entryOf(all, open.id)
    el.innerHTML = `
      <div class="vh-app vh-board">
        <header class="vh-head">
          <button type="button" class="vh-back" data-action="back" title="${esc(L('App.Back'))}"><i class="fa-solid fa-chevron-left"></i></button>
          <span class="vh-title">${esc(open.name)}</span>
        </header>
        ${meterHTML(entry)}
        <input type="text" class="vh-why" maxlength="140" placeholder="${esc(L('App.WhyPlaceholder'))}" value="${esc(state.why ?? '')}">
        <div class="vh-gm-actions">
          <button type="button" class="vh-btn" data-action="down" ${entry.level > 0 ? '' : 'disabled'}><i class="fa-solid fa-minus"></i> ${esc(L('App.Lower'))}</button>
          <button type="button" class="vh-btn is-primary" data-action="up" ${entry.level < HEAT_MAX ? '' : 'disabled'}><i class="fa-solid fa-plus"></i> ${esc(L('App.Raise'))}</button>
          <button type="button" class="vh-btn" data-action="clear" ${entry.level > 0 ? '' : 'disabled'}><i class="fa-solid fa-snowflake"></i> ${esc(L('App.Clear'))}</button>
          <button type="button" class="vh-btn" data-action="${entry.layLow ? 'surface' : 'lay-low'}" ${entry.level > 0 ? '' : 'disabled'}><i class="fa-solid fa-door-${entry.layLow ? 'open' : 'closed'}"></i> ${esc(L(entry.layLow ? 'App.Surface' : 'App.LayLow'))}</button>
        </div>
        <div class="vh-card">
          <div class="vh-card-title"><i class="fa-solid fa-list"></i> ${esc(L('App.Log'))}</div>
          ${logHTML(entry)}
        </div>
      </div>`
    const why = () => el.querySelector('.vh-why')?.value.trim() || L('App.StorytellerWhy')
    el.querySelector('.vh-why')?.addEventListener('input', (e) => { state.why = e.currentTarget.value })
    el.querySelector('[data-action="back"]')?.addEventListener('click', () => { state.actorId = null; renderBoard(el, state) })
    el.querySelector('[data-action="up"]')?.addEventListener('click', () => change(open.id, 1, { why: why(), source: 'storyteller' }))
    el.querySelector('[data-action="down"]')?.addEventListener('click', () => change(open.id, -1, { why: why(), source: 'storyteller' }))
    el.querySelector('[data-action="clear"]')?.addEventListener('click', () => change(open.id, 0, { why: why(), source: 'storyteller', set: 0 }))
    el.querySelector('[data-action="lay-low"]')?.addEventListener('click', () => layLow(open.id, true))
    el.querySelector('[data-action="surface"]')?.addEventListener('click', () => layLow(open.id, false))
    return
  }
  el.innerHTML = `
    <div class="vh-app vh-board">
      <header class="vh-head"><span class="vh-title">${esc(L('App.BoardTitle'))}</span><span class="vh-sub">${esc(L('App.BoardSub'))}</span></header>
      ${actors.length ? `<ul class="vh-rows">${actors.map(a => {
        const e = entryOf(all, a.id)
        return `
        <li class="vh-row vh-level-${e.level}" data-actor-id="${esc(a.id)}">
          <img class="vh-row-img" src="${esc(a.img)}" alt="">
          <span class="vh-row-text"><b>${esc(a.name)}</b><small>${esc(L(`Tier.${tierKey(e.level)}`))}${e.layLow ? ` · ${esc(L('App.LowShort'))}` : ''}</small></span>
          ${fangsHTML(e.level, { size: 'mini' })}
          <span class="vh-row-btns">
            <button type="button" data-action="down" title="${esc(L('App.Lower'))}" ${e.level > 0 ? '' : 'disabled'}><i class="fa-solid fa-minus"></i></button>
            <button type="button" data-action="up" title="${esc(L('App.Raise'))}" ${e.level < HEAT_MAX ? '' : 'disabled'}><i class="fa-solid fa-plus"></i></button>
          </span>
        </li>`
      }).join('')}</ul>` : `<p class="vh-empty">${esc(L('App.NoActors'))}</p>`}
    </div>`
  el.querySelectorAll('.vh-row').forEach(row => {
    const id = row.dataset.actorId
    row.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]')
      if (btn) {
        e.stopPropagation()
        change(id, btn.dataset.action === 'up' ? 1 : -1, { why: L('App.StorytellerWhy'), source: 'storyteller' })
        return
      }
      state.actorId = id
      renderBoard(el, state)
    })
  })
}

export function registerPhoneApp (phone) {
  const appActor = (user, pinnedActor) => pinnedActor ?? myActor(user)
  phone.registerApp({
    id: MODULE_ID,
    label: () => L('App.Label'),
    icon: 'fa-solid fa-fire-flame-curved',
    order: 36,
    color: '#8a1c2c',
    adminAccess: true,
    badge: (user, pinnedActor) => {
      if (user?.isGM && !pinnedActor) return 0
      const actor = appActor(user, pinnedActor)
      return actor ? entryOf(getState(), actor.id).level : 0
    },
    render: (contentEl, context) => {
      const storyteller = game.user.isGM && !context.isNpcPhone && context.user?.id === game.user.id
      const actor = storyteller ? null : (context.actor ?? myActor(context.user))
      const token = foundry.utils.randomID()
      contentEl.dataset.vhMount = token
      const state = { actorId: context.params?.actorId ?? null, why: '' }
      const mount = {
        el: contentEl,
        token,
        draw: () => {
          // Keep a half-typed reason when the board redraws under the Storyteller.
          const typed = contentEl.querySelector('.vh-why')
          if (typed) state.why = typed.value
          try {
            if (storyteller) renderBoard(contentEl, state)
            else renderPlayer(contentEl, actor)
          } catch (err) { console.error(`${MODULE_ID} | render failed`, err) }
        }
      }
      mounts.add(mount)
      mount.draw()
    }
  })
}
