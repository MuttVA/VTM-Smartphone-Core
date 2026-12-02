/**
 * VtM Chronicle Suite — Heat: the on-screen fangs.
 *
 * A player sees their own character's fangs at the top of the screen whenever they have Heat. They
 * flash when it rises (with a slab title naming who is after them) and pulse dim while laying low.
 * A GM sees a small board of everyone with Heat. Drag it anywhere; click it to open the phone app.
 */

import { MODULE_ID, L, setting, getState, myActor, trackedActors } from './store.js'
import { entryOf, nextDropAt, shortWait, tierKey } from './rules.js'
import { fangsHTML, esc } from './fangs.js'

let el = null
let lastMine = null
let flashTimer = null
let slabTimer = null

const reduced = () => document.body.classList.contains('vtmc-reduce-motion') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function enabled () {
  if (game.user.isGM) return setting('gmHud', true)
  return setting('hud', true)
}

function ensureEl () {
  if (el?.isConnected) return el
  el = document.createElement('div')
  el.id = 'vtm-heat-hud'
  el.className = 'vtm-heat-hud'
  el.setAttribute('aria-live', 'polite')
  el.innerHTML = '<div class="vh-hud-body"></div><div class="vh-hud-slab" aria-hidden="true"></div>'
  document.body.appendChild(el)
  placeFromSetting()
  wireDrag()
  return el
}

// The slab sits beside the body, so redraws while it is showing don't wipe it.
const body = () => el.querySelector('.vh-hud-body')

function placeFromSetting () {
  const pos = setting('hudPos', null)
  if (pos && Number.isFinite(pos.right) && Number.isFinite(pos.top)) {
    el.style.right = `${Math.max(0, Math.min(window.innerWidth - 60, pos.right))}px`
    el.style.top = `${Math.max(0, Math.min(window.innerHeight - 40, pos.top))}px`
  }
}

function wireDrag () {
  let start = null
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    const r = el.getBoundingClientRect()
    // Remember what was pressed now: pointer capture sends later events to the HUD itself.
    start = { x: e.clientX, y: e.clientY, right: window.innerWidth - r.right, top: r.top, moved: false, actorId: e.target.closest?.('[data-actor-id]')?.dataset.actorId ?? null }
    el.setPointerCapture(e.pointerId)
  })
  el.addEventListener('pointermove', (e) => {
    if (!start) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (!start.moved && Math.hypot(dx, dy) < 5) return
    start.moved = true
    el.classList.add('is-dragging')
    el.style.right = `${Math.max(0, start.right - dx)}px`
    el.style.top = `${Math.max(0, start.top + dy)}px`
  })
  el.addEventListener('pointerup', async (e) => {
    if (!start) return
    const { moved, actorId } = start
    start = null
    el.classList.remove('is-dragging')
    try { el.releasePointerCapture(e.pointerId) } catch { /* already released */ }
    if (moved) {
      await game.settings.set(MODULE_ID, 'hudPos', { right: parseFloat(el.style.right) || 0, top: parseFloat(el.style.top) || 0 })
      return
    }
    openApp(actorId)
  })
}

async function openApp (actorId) {
  const phone = game.modules.get('vtm-chronicle-phone')?.api
  if (!phone?.apps?.has?.(MODULE_ID)) return
  if (!phone.isOpen) await phone.open?.()
  await phone.mainView?.openApp(MODULE_ID, actorId ? { actorId } : {})
}

function layLowLine (entry) {
  const due = nextDropAt(entry, Number(setting('layLowMinutes', 20)))
  if (due === null) return ''
  return `<div class="vh-hud-low"><i class="fa-solid fa-door-closed"></i> ${esc(L('Hud.LayingLow', { wait: shortWait(due - Date.now()) }))}</div>`
}

function drawPlayer () {
  const actor = myActor()
  const entry = actor ? entryOf(getState(), actor.id) : null
  const level = entry?.level ?? 0
  el.classList.toggle('is-shown', level > 0)
  el.classList.toggle('is-low', !!entry?.layLow && level > 0)
  el.classList.remove('is-board')
  if (level <= 0) return
  const tier = tierKey(level)
  const tierText = L(`Tier.${tier}`)
  el.title = L('Hud.Title')
  body().innerHTML = `
    ${fangsHTML(level, { size: 'hud', label: L('Hud.Aria', { level, tier: tierText }) })}
    <div class="vh-hud-tier">${esc(tierText)}</div>
    ${layLowLine(entry)}`
}

function drawBoard () {
  const state = getState()
  const rows = trackedActors()
    .map(a => ({ actor: a, entry: entryOf(state, a.id) }))
    .filter(r => r.entry.level > 0)
    .sort((a, b) => b.entry.level - a.entry.level || a.actor.name.localeCompare(b.actor.name))
  el.classList.toggle('is-shown', rows.length > 0)
  el.classList.add('is-board')
  el.classList.remove('is-low')
  if (!rows.length) return
  el.title = L('Hud.BoardTitle')
  body().innerHTML = `
    <div class="vh-board-head"><i class="fa-solid fa-fire-flame-curved"></i> ${esc(L('Hud.Board'))}</div>
    ${rows.map(r => `
      <div class="vh-board-row${r.entry.layLow ? ' is-low' : ''}" data-actor-id="${esc(r.actor.id)}" title="${esc(L(`Tier.${tierKey(r.entry.level)}`))}">
        <span class="vh-board-name">${esc(r.actor.name)}</span>
        ${r.entry.layLow ? '<i class="fa-solid fa-door-closed vh-board-lowicon"></i>' : ''}
        ${fangsHTML(r.entry.level, { size: 'mini' })}
      </div>`).join('')}`
}

/** Redraw. Flashes the player's fangs when their Heat went up since the last draw. */
export function drawHud () {
  if (!enabled()) { el?.remove(); el = null; return }
  ensureEl()
  if (game.user.isGM) { drawBoard(); return }
  const actor = myActor()
  const level = actor ? entryOf(getState(), actor.id).level : 0
  const rose = lastMine !== null && level > lastMine
  lastMine = level
  drawPlayer()
  if (rose) flash(level)
}

function flash (level) {
  if (!el) return
  el.classList.remove('is-rising')
  void el.offsetWidth
  el.classList.add('is-rising')
  clearTimeout(flashTimer)
  flashTimer = setTimeout(() => el?.classList.remove('is-rising'), reduced() ? 600 : 3400)
  const slab = el.querySelector('.vh-hud-slab')
  if (slab) {
    slab.innerHTML = `<b>${esc(L('Hud.Rising'))}</b><span>${esc(L(`Who.${tierKey(level)}`))}</span>`
    slab.classList.add('is-on')
    clearTimeout(slabTimer)
    slabTimer = setTimeout(() => slab.classList.remove('is-on'), 4200)
  }
  if (setting('sounds', true)) {
    const ui = game.modules.get('vtm-chronicle-core')?.api?.ui
    try { ui?.sound?.(level >= 4 ? 'alert' : 'notify', { volume: 0.8 }) } catch { /* no sound kit */ }
  }
}

/** Keep the lay-low countdown fresh. */
export function startHudClock () {
  setInterval(() => {
    if (!el?.classList.contains('is-low')) return
    const actor = myActor()
    if (!actor) return
    const line = el.querySelector('.vh-hud-low')
    const entry = entryOf(getState(), actor.id)
    const due = nextDropAt(entry, Number(setting('layLowMinutes', 20)))
    if (line && due !== null) line.innerHTML = `<i class="fa-solid fa-door-closed"></i> ${esc(L('Hud.LayingLow', { wait: shortWait(due - Date.now()) }))}`
  }, 15000)
}

export function primeHud () {
  const actor = myActor()
  lastMine = actor ? entryOf(getState(), actor.id).level : 0
}
