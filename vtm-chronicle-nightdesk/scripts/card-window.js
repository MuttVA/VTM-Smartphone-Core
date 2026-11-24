// Night Desk: one character card's controls, bound the same way wherever the card is drawn (the desk's roster, a popped-out card window inside Foundry,
// or a card sent to its own browser window for a second monitor), and the two pop-out kinds themselves.

import { MODULE_ID, beast, bank, readOne, unpin, changeTrack, openRoll, showImage, openMap, phone } from './desk-data.js'

const { ApplicationV2, HandlebarsApplicationMixin, DialogV2 } = foundry.applications.api

export const CARD_TEMPLATE = `modules/${MODULE_ID}/templates/card.hbs`
const POPOUT_TEMPLATE = `modules/${MODULE_ID}/templates/popout.hbs`
/** A card being dragged out of the desk carries this type, so the canvas and sheets leave the drop alone. */
export const CARD_DRAG = 'NightDeskCard'

const L = (k, data) => (data ? game.i18n.format(`${MODULE_ID}.${k}`, data) : game.i18n.localize(`${MODULE_ID}.${k}`))

export async function slakeDialog (actor) {
  const n = await DialogV2.prompt({
    window: { title: L('slake.Title', { name: actor.name }), icon: 'fa-solid fa-droplet' },
    classes: ['vtm-beast-dialog'],
    content: `<div class="vtm-beast-form"><label>${L('slake.Amount')} <input type="number" name="n" value="1" min="1" max="5"></label>
      <label>${L('slake.Source')} <input type="text" name="src" placeholder="A tourist behind the club"></label></div>`,
    ok: { label: L('slake.Ok'), callback: (e, btn) => ({ n: Number(btn.form.elements.n.value) || 1, src: btn.form.elements.src.value.trim() }) },
    rejectClose: false
  })
  if (n) beast()?.slake(actor, n.n, { source: n.src })
}

/* ---------------- the card's ⋯ menu (works in the desk, a card window and a browser-window card) ---------------- */

const menuDocs = new WeakSet()

/** Close every open card menu in this document (except `keep`). */
function closeCardMenus (doc, keep = null) {
  for (const w of doc.querySelectorAll('.nd-menu-wrap.open:not([data-pop-key])')) if (w !== keep) w.classList.remove('open', 'up', 'fixed')
}

/** One click-away listener per document, however many times the cards are redrawn. */
function watchMenus (doc) {
  if (!doc || menuDocs.has(doc)) return
  menuDocs.add(doc)
  doc.addEventListener('pointerdown', (e) => {
    const wrap = e.target?.closest?.('.nd-menu-wrap:not([data-pop-key])')
    closeCardMenus(doc, wrap)
  }, true)
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && doc.querySelector('.nd-menu-wrap.open:not([data-pop-key])')) closeCardMenus(doc) })
  // a fixed menu would float away from its card when the roster scrolls or the window moves
  doc.addEventListener('scroll', (e) => { if (!e.target?.closest?.('.nd-pop')) closeCardMenus(doc) }, true)
  doc.defaultView?.addEventListener('resize', () => closeCardMenus(doc))
}

/** Open a card's menu below its button, or above when there isn't room below inside whatever scrolls it. */
function toggleCardMenu (btn) {
  const wrap = btn.closest('.nd-menu-wrap')
  const doc = btn.ownerDocument
  const opening = !wrap.classList.contains('open')
  closeCardMenus(doc)
  if (!opening) return
  // fixed to the viewport so the roster's scroll box can't clip it; below the button, or above when there's more room there
  wrap.classList.add('open', 'fixed')
  const pop = wrap.querySelector('.nd-pop')
  if (!pop) return
  const view = doc.defaultView
  // the window it sits in: its edges bound the menu, and a window with a backdrop blur or transform becomes what "fixed" is measured from
  const host = btn.closest('.application')
  const hr = host?.getBoundingClientRect() ?? { left: 0, top: 0, right: view.innerWidth, bottom: view.innerHeight }
  const cs = host ? view.getComputedStyle(host) : null
  const anchored = !!cs && [cs.backdropFilter, cs.webkitBackdropFilter, cs.transform, cs.filter].some(v => v && v !== 'none')
  const ox = anchored ? hr.left + (host.clientLeft || 0) : 0
  const oy = anchored ? hr.top + (host.clientTop || 0) : 0
  const b = btn.getBoundingClientRect()
  pop.style.maxHeight = ''
  const h = pop.offsetHeight
  const w = pop.offsetWidth
  const below = hr.bottom - b.bottom - 12
  const above = b.top - hr.top - 12
  const down = below >= h || below >= above
  pop.style.maxHeight = `${Math.max(120, down ? below : above)}px`
  const top = down ? b.bottom + 6 : Math.max(hr.top + 8, b.top - 6 - Math.min(h, above))
  const left = Math.max(hr.left + 8, Math.min(b.right - w, hr.right - w - 8))
  pop.style.top = `${top - oy}px`
  pop.style.left = `${left - ox}px`
  if (!down) wrap.classList.add('up')
}

/**
 * Every control on the cards inside `el`. `host` handles what depends on where the card is:
 * onSelect(actor) for the tick box (the desk only) and onUnpin(actor).
 */
export function bindCards (el, host = {}) {
  const on = (sel, type, fn) => el.querySelectorAll(sel).forEach(n => n.addEventListener(type, fn))
  const actorOf = (node) => fromUuidSync(node.closest('[data-uuid]')?.dataset.uuid)
  const trackOf = (node) => node.closest('[data-track]')?.dataset.track
  watchMenus(el.ownerDocument)
  on('[data-card-menu]', 'click', (e) => { e.stopPropagation(); toggleCardMenu(e.currentTarget) })

  on('[data-dmg]', 'click', (e) => {
    const actor = actorOf(e.currentTarget)
    const track = trackOf(e.currentTarget)
    if (!actor || !track) return
    const d = e.currentTarget.dataset.dmg
    // heal: Superficial first; Shift heals Aggravated instead
    if (d === 'heal') return changeTrack(actor, track, e.shiftKey ? 'agg' : 'sup', -1)
    return changeTrack(actor, track, d, 1)
  })
  // left-click a track: one Superficial (Shift: Aggravated); right-click: heal one Superficial (Shift: Aggravated)
  on('.nd-track', 'click', (e) => {
    const actor = actorOf(e.currentTarget)
    const track = trackOf(e.currentTarget)
    if (actor && track) changeTrack(actor, track, e.shiftKey ? 'agg' : 'sup', 1)
  })
  on('.nd-track', 'contextmenu', (e) => {
    e.preventDefault()
    const actor = actorOf(e.currentTarget)
    const track = trackOf(e.currentTarget)
    if (actor && track) changeTrack(actor, track, e.shiftKey ? 'agg' : 'sup', -1)
  })
  on('.nd-pip', 'click', (e) => {
    const actor = actorOf(e.currentTarget)
    if (!actor) return
    const n = Number(e.currentTarget.dataset.n)
    const cur = actor.system?.hunger?.value ?? 0
    actor.update({ 'system.hunger.value': cur === n ? n - 1 : n })
  })
  on('[data-act]', 'click', (e) => {
    const actor = actorOf(e.currentTarget)
    if (!actor) return
    const act = e.currentTarget.dataset.act
    // a menu item closes its menu
    if (e.currentTarget.closest('.nd-pop')) closeCardMenus(e.currentTarget.ownerDocument)
    const b = beast()
    if (act === 'sheet') return actor.sheet.render(true)
    if (act === 'unpin') return host.onUnpin ? host.onUnpin(actor) : unpin(actor.uuid)
    if (act === 'select') return host.onSelect?.(actor)
    if (act === 'popout') return popOutCard(actor.uuid)
    if (act === 'detach') return detachCard(actor.uuid)
    if (act === 'roll') return openRoll(actor)
    if (act === 'show') return showImage(actor.img, actor.name)
    if (act === 'bank') return bank()?.openAccount?.(actor)
    if (act === 'map') {
      const user = game.users.find(u => !u.isGM && u.character?.id === actor.id)
      const p = phone()
      const loc = (user && p?.activeSOS?.(user)?.location) || (user && p?.getLocation?.(user)) || null
      return loc ? openMap(loc) : ui.notifications.info(L('roster.NoWhere', { name: actor.name }))
    }
    if (!b) return
    if (act === 'rouse') return b.rouse(actor)
    if (act === 'slake') return slakeDialog(actor)
    if (act === 'frenzy') return b.openFrenzyCaller([actor])
    if (act === 'end-frenzy') return b.endFrenzy(actor)
    if (act === 'stain') return b.openStainDialog(actor)
    if (act === 'unstain') return b.removeStains(actor, 1)
    if (act === 'remorse') return b.rollRemorse(actor)
    if (act === 'compulsion') return b.rollCompulsion(actor, { cause: 'Called by the Storyteller' })
    if (act === 'clear-compulsion') return b.resolveCompulsion(actor)
  })
}

const cardContext = (uuid) => ({ card: readOne(uuid), hasBeast: !!beast() })

/* ---------------- a card in its own small Foundry window ---------------- */

const windows = new Map()

class CardWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ['vtm-nightdesk', 'vtm-nd-popout', 'vtmc-window'],
    tag: 'div',
    window: {
      icon: 'fa-solid fa-moon',
      resizable: true,
      controls: [{ action: 'detach', icon: 'fa-solid fa-display', label: 'vtm-chronicle-nightdesk.popout.Detach' }]
    },
    position: { width: 320, height: 'auto' },
    actions: { detach: function () { detachCard(this.uuid); this.close() } }
  }

  static PARTS = { card: { template: POPOUT_TEMPLATE } }

  constructor (uuid, options = {}) {
    super(foundry.utils.mergeObject({ id: `vtm-nd-card-${uuid.replace(/\./g, '-')}` }, options))
    this.uuid = uuid
  }

  get title () { return fromUuidSync(this.uuid)?.name ?? L('WindowTitle') }

  async _prepareContext () { return cardContext(this.uuid) }

  _attachPartListeners (partId, el, options) {
    super._attachPartListeners(partId, el, options)
    bindCards(el, { onUnpin: (actor) => { unpin(actor.uuid); this.close() } })
  }

  _onClose (options) {
    super._onClose?.(options)
    windows.delete(this.uuid)
  }
}

/** Open a card in a small floating window (or bring the open one forward). `at` places it where the card was dropped. */
export function popOutCard (uuid, at = null) {
  if (!fromUuidSync(uuid)) return null
  let w = windows.get(uuid)
  if (!w) {
    const position = at ? { left: Math.max(0, at.x - 150), top: Math.max(0, at.y - 20) } : {}
    w = new CardWindow(uuid, { position })
    windows.set(uuid, w)
  }
  w.render({ force: true })
  return w
}

/* ---------------- a card in its own browser window (drag it to a second monitor) ---------------- */

const detached = new Map()

function copyStyles (doc) {
  const head = doc.head
  const base = doc.createElement('base')
  base.href = `${window.location.origin}/`
  head.appendChild(base)
  for (const node of document.querySelectorAll('link[rel="stylesheet"], style')) {
    if (node.tagName === 'LINK') {
      const link = doc.createElement('link')
      link.rel = 'stylesheet'
      link.href = node.href
      head.appendChild(link)
    } else {
      head.appendChild(node.cloneNode(true))
    }
  }
}

async function drawDetached (uuid) {
  const entry = detached.get(uuid)
  if (!entry || entry.win.closed) { detached.delete(uuid); return }
  const ctx = cardContext(uuid)
  const render = foundry.applications.handlebars?.renderTemplate ?? globalThis.renderTemplate
  const html = await render(POPOUT_TEMPLATE, ctx)
  const doc = entry.win.document
  const root = doc.getElementById('nd-detached')
  root.innerHTML = html
  bindCards(root, { onUnpin: (actor) => { unpin(actor.uuid); entry.win.close() } })
  doc.title = `${ctx.card?.name ?? 'Night Desk'} · Night Desk`
}

/** Open a card in a separate browser window that can sit on another screen. It stays live while this Foundry tab is open. */
export function detachCard (uuid) {
  const actor = fromUuidSync(uuid)
  if (!actor) return null
  const open = detached.get(uuid)
  if (open && !open.win.closed) { open.win.focus(); return open.win }
  const win = window.open('', `nd-card-${actor.id}`, 'width=340,height=300,menubar=no,toolbar=no,location=no,status=no')
  if (!win) { ui.notifications.warn(L('popout.Blocked')); return null }
  const doc = win.document
  doc.open()
  doc.write('<!doctype html><html><head><meta charset="utf-8"><title>Night Desk</title></head><body class="vtmc-ui nd-detached-body"><div id="nd-detached" class="vtm-nightdesk vtm-nd-popout"></div></body></html>')
  doc.close()
  copyStyles(doc)
  // the suite's token classes live on the main <body>; carry them over so the accent and theme match
  for (const c of document.body.classList) if (c.startsWith('vtmc')) doc.body.classList.add(c)
  detached.set(uuid, { win })
  win.addEventListener('beforeunload', () => detached.delete(uuid))
  drawDetached(uuid)
  return win
}

/** Redraw every popped-out copy of these cards (all of them when `uuids` is empty). */
export function refreshCards (uuids = null) {
  for (const [uuid, w] of windows) if (!uuids || uuids.has(uuid)) w.render()
  for (const uuid of [...detached.keys()]) if (!uuids || uuids.has(uuid)) drawDetached(uuid)
}

/** Every popped-out card's uuid, so the hooks know which Actor changes matter. */
export const poppedUuids = () => new Set([...windows.keys(), ...detached.keys()])

/** Close the browser-window cards when Foundry itself unloads. */
window.addEventListener('beforeunload', () => { for (const { win } of detached.values()) try { win.close() } catch { /* already gone */ } })
