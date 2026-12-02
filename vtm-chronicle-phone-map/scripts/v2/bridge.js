/**
 * Nocturne Maps 2.0: what the new screen needs from Foundry and the map stores, in one host object.
 * map.js passes its store functions in (deps); this adds the edit dialog, the Storyteller panel and
 * the trip approval (a player's Go asks the GM first).
 */

import * as App from './app.js'
import * as G from './geo2.js'
import { KINDS, VISIBILITY, KINDRED_KINDS, kindOf, visOf, safeColor, clampHeat } from '../map-rules.js'
import { formatDuration, MODES } from '../travel-rules.js'

const PHONE_ID = 'vtm-chronicle-phone'

export function makeHost (deps) {
  const { MODULE_ID, esc } = deps
  const DialogV2 = () => foundry.applications?.api?.DialogV2

  const host = {
    ...deps,
    isKindredItem: (item) => item.type === 'marker' && KINDRED_KINDS.includes(kindOf(item)),
    visIcon: (item) => VISIBILITY[visOf(item)].icon,
    deleteMapItem: (item) => deps.deleteMapItemStore(item),

    /** Edit a saved place or chronicle pin: name, address, note, kind, who sees it. */
    async editItem (inst, item) {
      const D = DialogV2()
      if (!D) return
      const coteries = deps.myCoteries(inst.context)
      const kinds = Object.entries(KINDS).map(([k, v]) => `<option value="${k}"${kindOf(item) === k ? ' selected' : ''}>${esc(v.label)}</option>`).join('')
      const vis = visOf(item)
      const visOpts = Object.entries(VISIBILITY)
        .filter(([k]) => k !== 'coterie' || coteries.length)
        .filter(([k]) => k !== 'gm' || game.user.isGM || vis === 'gm')
        .map(([k, v]) => `<option value="${k}"${vis === k ? ' selected' : ''}>${esc(v.label)}</option>`).join('')
      const cotOpts = coteries.map(c => `<option value="${c.id}"${item.coterieId === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')
      const content = `
        <div class="n2-form">
          <label>Name <input name="label" type="text" maxlength="60" value="${esc(item.label ?? '')}"></label>
          <label>Address <input name="address" type="text" maxlength="120" value="${esc(item.address ?? '')}"></label>
          <label>What is it <select name="kind">${kinds}</select></label>
          <label>Who can see it <select name="vis">${visOpts}</select></label>
          ${cotOpts ? `<label>Coterie <select name="coterieId">${cotOpts}</select></label>` : ''}
          <label>Heat (Heat hotspots) <input name="heat" type="number" min="1" max="5" value="${esc(item.heat ?? 2)}"></label>
          <label>Note <textarea name="description" rows="3" maxlength="400">${esc(item.description ?? '')}</textarea></label>
        </div>`
      const result = await D().wait({
        window: { title: 'Edit place', icon: 'fa-solid fa-location-dot' },
        content,
        rejectClose: false,
        buttons: [
          { action: 'delete', label: 'Delete', icon: 'fa-solid fa-trash' },
          { action: 'save', label: 'Save', icon: 'fa-solid fa-check', default: true, callback: (ev, b) => Object.fromEntries(new FormData(b.form).entries()) }
        ]
      })
      if (result === 'delete') {
        const ok = await D().confirm({ window: { title: 'Delete place' }, content: `<p>Delete ${esc(item.label || 'this place')}? This can't be undone.</p>`, rejectClose: false })
        if (ok) { await deps.deleteMapItemStore(item); App.closeSheet(inst) }
        return
      }
      if (!result || typeof result !== 'object') return
      const kind = KINDS[result.kind] ? result.kind : 'pin'
      const label = String(result.label ?? '').trim()
      if (!label) { ui.notifications.warn('Give it a name first.'); return }
      await deps.writeMapItem({
        ...item,
        label,
        address: String(result.address ?? '').trim() || null,
        description: String(result.description ?? '').trim(),
        kind,
        icon: KINDS[kind].icon,
        color: kindOf(item) === kind ? safeColor(item.color, kind) : KINDS[kind].color,
        vis: VISIBILITY[result.vis] ? result.vis : 'public',
        coterieId: result.vis === 'coterie' ? (result.coterieId || null) : null,
        heat: kind === 'heat' ? clampHeat(Number(result.heat) || 2) : null,
        seenAt: kind === 'seen' ? (item.seenAt ?? Date.now()) : null,
        updatedAt: Date.now()
      })
    },

    // ---------------------------------------------------------------- trips

    /** A player's Go: ask the GM. Resolves false when no GM is online. */
    async requestTrip (trip) {
      if (!game.users.activeGM) return false
      await game.user.setFlag(MODULE_ID, 'trip', { ...trip, id: foundry.utils.randomID(), at: Date.now(), answer: null })
      return true
    },

    /** Move someone to the end of a trip (GM, or the GM's yes). */
    async completeTrip (userId, trip, { advance = false } = {}) {
      await deps.setLocationFor(userId, trip.to.lat, trip.to.lng, trip.to.label, { via: trip.mode })
      if (advance) {
        const cal = game.modules.get('vtm-chronicle-phone-calendar')
        try { await cal?.api?.advanceSeconds?.(Math.round(trip.duration)) } catch (err) { console.warn(`${MODULE_ID} | clock`, err) }
      }
    },

    // ---------------------------------------------------------------- the Storyteller panel

    openGmPanel (inst) {
      if (!game.user.isGM) return
      const { el, button, row } = App.api
      const wrap = el('div', 'n2-list')
      const head = el('div', 'n2-head')
      head.append(el('div', 'n2-head-text', '<h3>Storyteller</h3><div class="n2-sub">Only you see this</div>'))
      head.append(button('n2-icon n2-close', '<i class="fa-solid fa-xmark"></i>', () => App.closeSheet(inst), 'Close'))
      wrap.append(head)
      const st = G.status()
      wrap.append(el('div', `n2-hint${st.on ? ' is-ok' : ''}`, st.on
        ? `<i class="fa-solid fa-circle-check"></i><span>Geoapify is on: exact addresses and places. ${st.calls} lookups this session.</span>`
        : `<i class="fa-solid fa-key"></i><span>${esc(st.why)}. Add the key in Game Settings &gt; Phone: Maps.</span>`))
      wrap.append(el('div', 'n2-section', 'Map'))
      wrap.append(row('fa-solid fa-house-flag', 'Make this everyone\'s starting view', 'What players see when they open Maps', async () => {
        const c = inst.map.getCenter()
        await deps.saveDefaultViewAt({ lat: c.lat, lng: c.lng, zoom: Math.round(inst.map.getZoom()) })
        App.toast(inst, 'Saved as the starting view')
      }))
      wrap.append(row('fa-solid fa-map-pin', 'Add a chronicle place', 'Tap the map where it goes', () => {
        inst.gmPick = 'add'
        App.closeSheet(inst)
        App.toast(inst, 'Tap the map where the place goes')
      }))
      wrap.append(el('div', 'n2-section', 'People'))
      wrap.append(el('div', 'n2-empty is-left', 'Drag a character\'s dot to move them, or open any place and pick faces under "Move here".'))
      for (const p of deps.peopleList()) {
        wrap.append(row('fa-solid fa-user', p.name, [p.label, deps.timeAgo(p.at)].filter(Boolean).join(' · '), () => App.showPerson(inst, p.userId, { fly: true }), { img: p.img }))
      }
      App.openSheet(inst, 'gm', wrap, 'half')
    },

    /** GM: a tap after "Add a chronicle place". */
    onGmMapClick (inst, e) {
      if (inst.gmPick !== 'add') return false
      inst.gmPick = null
      const now = Date.now()
      const item = {
        id: foundry.utils.randomID(),
        type: 'marker',
        kind: 'pin',
        icon: KINDS.pin.icon,
        color: KINDS.pin.color,
        label: '',
        address: null,
        description: '',
        vis: 'public',
        coterieId: null,
        creatorUserId: game.user.id,
        creatorActorId: null,
        lat: e.lngLat.lat,
        lng: e.lngLat.lng,
        points: null,
        createdAt: now,
        updatedAt: now
      }
      G.reverse(item.lat, item.lng).then(r => {
        if (r) item.address = [r.street || (r.precision === 'exact' ? r.name : ''), r.address].filter(Boolean).join(', ') || null
        host.editItem(inst, item)
      })
      return true
    },

    /** GM: "Move here" faces and "Add as chronicle place" under a place's card. */
    gmPlaceTools (inst, place) {
      const { el, button } = App.api
      const box = el('div', 'n2-gm-tools')
      box.append(el('div', 'n2-section', 'Storyteller'))
      const faces = el('div', 'n2-move')
      const labelText = place.name === 'Dropped pin' ? (place.address || '').split(',')[0] : place.name
      for (const user of game.users.filter(u => !u.isGM && u.character)) {
        const actor = user.character
        const img = deps.phone()?.portraitOf?.(actor) || actor.img
        faces.append(button('n2-move-face', img ? `<img src="${esc(img)}" alt="">` : `<span>${esc(actor.name.charAt(0))}</span>`, async () => {
          await deps.setLocationFor(user.id, place.lat, place.lng, labelText, { via: 'gm' })
          App.toast(inst, `${actor.name} is now at ${labelText || 'the pin'}`)
        }, `Move ${actor.name} here`))
      }
      if (faces.childElementCount) {
        box.append(el('div', 'n2-move-label', 'Move here'))
        box.append(faces)
      }
      box.append(button('n2-btn', '<i class="fa-solid fa-map-pin"></i><span>Add as chronicle place</span>', () => {
        const now = Date.now()
        host.editItem(inst, {
          id: foundry.utils.randomID(), type: 'marker', kind: 'pin', icon: KINDS.pin.icon, color: KINDS.pin.color,
          label: labelText || '', address: place.address || null, description: '', vis: 'public', coterieId: null,
          creatorUserId: game.user.id, creatorActorId: null, lat: place.lat, lng: place.lng, points: null, createdAt: now, updatedAt: now
        })
      }))
      return box
    }
  }
  App.setHost(host)
  return host
}

// ------------------------------------------------------------------ trip approval (hooks)

const asked = new Set()

/** Lead GM: a player asked to travel. Players: the GM answered. */
export function onUserUpdate (user, changes, MODULE_ID, host) {
  const trip = changes?.flags?.[MODULE_ID]?.trip
  if (!trip) return
  const isLead = game.users.activeGM?.id === game.user.id
  if (game.user.isGM && isLead && trip.answer == null && !asked.has(trip.id)) {
    asked.add(trip.id)
    askGm(user, trip, MODULE_ID, host)
  }
  if (user.id === game.user.id && trip.answer) {
    if (trip.answer === 'no') ui.notifications.info(`The Storyteller said no to the trip to ${trip.to?.label ?? 'there'}.`)
  }
}

async function askGm (user, trip, MODULE_ID, host) {
  const D = foundry.applications?.api?.DialogV2
  const who = user.character?.name ?? user.name
  const how = MODES[trip.mode]?.verb?.toLowerCase() ?? 'go'
  const time = formatDuration(trip.duration)
  const esc = host.esc
  let answer = 'no'
  if (D) {
    const r = await D.wait({
      window: { title: 'Trip request', icon: 'fa-solid fa-route' },
      content: `<p><b>${esc(who)}</b> wants to ${esc(how)} to <b>${esc(trip.to.label)}</b>. About ${esc(time)}.</p>`,
      rejectClose: false,
      buttons: [
        { action: 'clock', label: `Yes, move the clock ${time}`, icon: 'fa-solid fa-forward', default: true },
        { action: 'yes', label: 'Yes, keep the clock', icon: 'fa-solid fa-check' },
        { action: 'no', label: 'No', icon: 'fa-solid fa-xmark' }
      ]
    })
    if (r === 'clock' || r === 'yes') {
      await host.completeTrip(user.id, trip, { advance: r === 'clock' })
      answer = 'yes'
    }
  }
  try { await user.setFlag(MODULE_ID, 'trip', { ...trip, answer }) } catch (err) { console.warn(`${MODULE_ID} | trip answer`, err) }
}

export { PHONE_ID }
