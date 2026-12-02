/**
 * Nocturne Maps 2.0: what the new screen needs from Foundry and the map stores, in one host object.
 * map.js passes its store functions in (deps); this adds the edit dialog, the Storyteller panel and
 * the trip approval (a player's Go asks the GM first).
 */

import * as App from './app.js'
import * as G from './geo2.js'
import { KINDS, VISIBILITY, KINDRED_KINDS, kindOf, visOf, safeColor, clampHeat } from '../map-rules.js'
import { formatDuration, MODES } from '../travel-rules.js'
import { tokenOf, TOKEN_STYLES, COLORS, PIN_GLYPHS, isGlyph, isColor } from './me-rules.js'
import { startedTrip, arrivedEarly, isOnRoad, positionOn, isDue, minutesAhead, onTheRoad, untilText } from './trip-rules.js'

const PHONE_ID = 'vtm-chronicle-phone'

export function makeHost (deps) {
  const { MODULE_ID, esc } = deps
  const DialogV2 = () => foundry.applications?.api?.DialogV2

  const host = {
    ...deps,
    /** A pin's own icon (picked in the editor) wins over its kind's. */
    itemIcon: (item) => item?.type === 'marker' && isGlyph(item.glyph) ? item.glyph : deps.itemIcon(item),
    itemColor: (item) => item?.type === 'marker' && isColor(item.color) && item.colorPicked ? item.color : deps.itemColor(item),

    /** How someone's blip looks: { style, color, img, set } (set = they chose it themselves). */
    tokenFor (userId) {
      const raw = game.users.get(userId)?.getFlag(MODULE_ID, 'token')
      return { ...tokenOf(raw), set: !!raw }
    },
    async setMyToken (patch) {
      const cur = host.tokenFor(game.user.id)
      await game.user.setFlag(MODULE_ID, 'token', tokenOf({ style: cur.style, color: cur.color, img: cur.img, ...patch }))
    },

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
          <div class="n2-form-pick"><span>Icon</span><div class="n2-form-glyphs">${PIN_GLYPHS.map(([g, t], i) => `<label title="${esc(t)}"><input type="radio" name="glyph" value="${g}"${(item.glyph ? item.glyph === g : i === 0 && !item.kind) ? ' checked' : ''}><i class="${g}"></i></label>`).join('')}<label title="Use the kind's icon"><input type="radio" name="glyph" value=""${!item.glyph && item.kind ? ' checked' : ''}><span>Auto</span></label></div></div>
          <div class="n2-form-pick"><span>Colour</span><div class="n2-form-colors">${COLORS.map(c => `<label style="--c:${c}"><input type="radio" name="color" value="${c}"${item.colorPicked && item.color === c ? ' checked' : ''}><i></i></label>`).join('')}<label title="Use the kind's colour"><input type="radio" name="color" value=""${!item.colorPicked ? ' checked' : ''}><span>Auto</span></label></div></div>
          <label>Who can see it <select name="vis">${visOpts}</select></label>
          ${cotOpts ? `<label>Coterie <select name="coterieId">${cotOpts}</select></label>` : ''}
          <label>Heat (Heat hotspots) <input name="heat" type="number" min="1" max="5" value="${esc(item.heat ?? 2)}"></label>
          <label>Note <textarea name="description" rows="3" maxlength="400">${esc(item.description ?? '')}</textarea></label>
        </div>`
      const result = await D.wait({
        window: { title: 'Edit place', icon: 'fa-solid fa-location-dot' },
        content,
        rejectClose: false,
        buttons: [
          { action: 'delete', label: 'Delete', icon: 'fa-solid fa-trash' },
          { action: 'save', label: 'Save', icon: 'fa-solid fa-check', default: true, callback: (ev, b) => Object.fromEntries(new FormData(b.form).entries()) }
        ]
      })
      if (result === 'delete') {
        const ok = await D.confirm({ window: { title: 'Delete place' }, content: `<p>Delete ${esc(item.label || 'this place')}? This can't be undone.</p>`, rejectClose: false })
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
        glyph: isGlyph(result.glyph) ? result.glyph : null,
        colorPicked: isColor(result.color),
        color: isColor(result.color) ? result.color : (kindOf(item) === kind && !item.colorPicked ? safeColor(item.color, kind) : KINDS[kind].color),
        vis: VISIBILITY[result.vis] ? result.vis : 'public',
        coterieId: result.vis === 'coterie' ? (result.coterieId || null) : null,
        heat: kind === 'heat' ? clampHeat(Number(result.heat) || 2) : null,
        seenAt: kind === 'seen' ? (item.seenAt ?? Date.now()) : null,
        updatedAt: Date.now()
      })
    },

    // ---------------------------------------------------------------- trips (timers on the shared clock)

    /** The chronicle clock now, in ms (the real clock if Calendar is off). */
    chronicleNow () {
      try { return game.modules.get('vtm-chronicle-phone-calendar')?.api?.getCurrentDate?.()?.getTime?.() ?? Date.now() } catch { return Date.now() }
    },
    clockText (ms) {
      const d = new Date(ms)
      try { return game.modules.get('vtm-chronicle-phone-calendar')?.api?.formatTime?.(d) ?? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) } catch { return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
    },
    tripOf (userId) { return game.users.get(userId)?.getFlag(MODULE_ID, 'trip') ?? null },

    /** A hand move (drag, Move here, I'm here) ends any trip that person was on. */
    async setLocationFor (userId, lat, lng, label, opts) {
      await deps.setLocationFor(userId, lat, lng, label, opts)
      const trip = host.tripOf(userId)
      if (isOnRoad(trip) && (game.user.isGM || userId === game.user.id)) {
        await game.users.get(userId)?.setFlag(MODULE_ID, 'trip', { ...trip, status: 'done', early: false })
      }
    },

    /** People, with travellers placed along their route by the clock. */
    peopleList () {
      const now = host.chronicleNow()
      return deps.peopleList().map(p0 => {
        const token = host.tokenFor(p0.userId)
        const p = { ...p0, token, img: token.img || p0.img }
        const trip = host.tripOf(p.userId)
        if (isOnRoad(trip)) {
          const pos = positionOn(trip, now)
          return { ...p, ...(pos ?? {}), label: `On the road to ${trip.to?.label || 'somewhere'}`, trip, onRoad: true }
        }
        const ahead = minutesAhead(trip, now)
        return ahead ? { ...p, ahead, trip } : p
      })
    },

    /** Everyone on the road, soonest arrival first: [{ userId, name, trip }] */
    travellers () {
      return onTheRoad(game.users.filter(u => !u.isGM).map(u => ({ userId: u.id, name: u.character?.name ?? u.name, trip: u.getFlag(MODULE_ID, 'trip') })))
    },

    /** A player's Go: ask the Storyteller. Resolves false when no GM is online. */
    async requestTrip (trip) {
      if (!game.users.activeGM) return false
      await game.user.setFlag(MODULE_ID, 'trip', { ...trip, id: foundry.utils.randomID(), status: 'asked', at: Date.now(), answer: null })
      return true
    },

    /** GM: put someone on the road. The clock does not move. */
    async startTripFor (userId, trip) {
      const t = startedTrip({ id: trip.id ?? foundry.utils.randomID(), ...trip }, host.chronicleNow())
      await game.users.get(userId)?.setFlag(MODULE_ID, 'trip', { ...t, answer: 'yes' })
      return t
    },

    /** GM: land a traveller (or a request) at the destination now. They're ahead of the clock until it catches up. */
    async arriveNow (userId) {
      const user = game.users.get(userId)
      const trip = host.tripOf(userId)
      if (!user || !trip?.to) return
      await deps.setLocationFor(userId, trip.to.lat, trip.to.lng, trip.to.label, { via: trip.mode })
      await user.setFlag(MODULE_ID, 'trip', { ...arrivedEarly(trip, host.chronicleNow()), answer: 'yes' })
    },

    /** GM: stop a trip where the traveller is right now. */
    async stopTrip (userId) {
      const user = game.users.get(userId)
      const trip = host.tripOf(userId)
      if (!user || !isOnRoad(trip)) return
      const pos = positionOn(trip, host.chronicleNow())
      if (pos) await deps.setLocationFor(userId, pos.lat, pos.lng, '', { via: 'gm' })
      await user.setFlag(MODULE_ID, 'trip', { ...trip, status: 'done', early: false })
    },

    /** GM: move the clock to the next arrival (the hook then lands them). */
    async skipToNextArrival () {
      const next = host.travellers()[0]
      const cal = game.modules.get('vtm-chronicle-phone-calendar')?.api
      if (!next || !cal?.advanceSeconds) return null
      const secs = Math.ceil((next.trip.arriveAt - host.chronicleNow()) / 1000)
      if (secs > 0) await cal.advanceSeconds(secs)
      await host.checkArrivals()
      return next
    },

    /** Lead GM: land everyone whose arrival time the clock has reached. */
    async checkArrivals () {
      if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return
      const now = host.chronicleNow()
      for (const user of game.users) {
        const trip = user.getFlag(MODULE_ID, 'trip')
        if (!isDue(trip, now) || landing.has(trip.id)) continue
        landing.add(trip.id)
        try {
          await deps.setLocationFor(user.id, trip.to.lat, trip.to.lng, trip.to.label, { via: trip.mode })
          await user.setFlag(MODULE_ID, 'trip', { ...trip, status: 'done', early: false })
        } catch (err) { console.warn(`${MODULE_ID} | arrival`, err) } finally { landing.delete(trip.id) }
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
      const road = host.travellers()
      const now = host.chronicleNow()
      if (road.length) {
        wrap.append(el('div', 'n2-section', 'On the road'))
        const cal = game.modules.get('vtm-chronicle-phone-calendar')?.api
        if (cal?.advanceSeconds) {
          const n = road[0]
          wrap.append(row('fa-solid fa-forward', `Skip to next arrival: ${n.name}`, `Moves the clock to ${host.clockText(n.trip.arriveAt)}`, async () => {
            await host.skipToNextArrival()
            App.toast(inst, `${n.name} arrived at ${n.trip.to?.label || 'their stop'}`)
            host.openGmPanel(inst)
          }))
        }
        for (const t of road) {
          const r = row(MODES[t.trip.mode]?.icon ?? 'fa-solid fa-route', `${t.name} to ${t.trip.to?.label || 'a pin'}`, `Arrives ${host.clockText(t.trip.arriveAt)} (${untilText(t.trip.arriveAt - now)})`, () => App.showPerson(inst, t.userId, { fly: true }))
          const line = el('div', 'n2-trip-line')
          line.append(r)
          const acts = el('div', 'n2-row-acts')
          acts.append(button('n2-chipbtn', 'Arrive now', async (ev) => { ev.stopPropagation(); await host.arriveNow(t.userId); App.toast(inst, `${t.name} is there, ahead of the clock`); host.openGmPanel(inst) }, 'Land them now; the clock stays put'))
          acts.append(button('n2-chipbtn', 'Stop', async (ev) => { ev.stopPropagation(); await host.stopTrip(t.userId); host.openGmPanel(inst) }, 'Stop the trip where they are'))
          line.append(acts)
          wrap.append(line)
        }
      }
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
      wrap.append(el('div', 'n2-empty is-left', 'Place on map drops someone where you tap. You can also drag a dot, or open a place and pick faces under "Move here". Trips from Directions run on the clock instead.'))
      const placed = new Map(host.peopleList().map(p => [p.userId, p]))
      for (const user of game.users.filter(u => !u.isGM && (u.character || placed.has(u.id)))) {
        const p = placed.get(user.id)
        const actor = user.character
        const name = p?.name ?? actor?.name ?? user.name
        const img = p?.img ?? (actor ? (deps.phone()?.portraitOf?.(actor) || actor.img) : null)
        const sub = !p ? 'Not on the map yet' : p.onRoad ? p.label : [p.label, p.ahead ? `${p.ahead} min ahead of the clock` : deps.timeAgo(p.at)].filter(Boolean).join(' · ')
        const r = row('fa-solid fa-user', name, sub, () => { if (p) App.showPerson(inst, user.id, { fly: true }); else host.pickPlaceFor(inst, user.id, name) }, { img })
        const line = el('div', 'n2-trip-line')
        line.append(r)
        const acts = el('div', 'n2-row-acts')
        acts.append(button('n2-chipbtn', '<i class="fa-solid fa-location-crosshairs"></i> Place', (ev) => { ev.stopPropagation(); host.pickPlaceFor(inst, user.id, name) }, `Place ${name} on the map: tap where they are`))
        line.append(acts)
        wrap.append(line)
      }
      App.openSheet(inst, 'gm', wrap, 'half')
    },

    // ---------------------------------------------------------------- Your map (a player's own card)

    openMyMap (inst) {
      const { el, button, row } = App.api
      const me = game.user
      const actor = me.character
      const tok = host.tokenFor(me.id)
      const portrait = actor ? (deps.phone()?.portraitOf?.(actor) || actor.img) : ''
      const face = tok.img || portrait
      const wrap = el('div', 'n2-list n2-mine')
      const head = el('div', 'n2-head')
      head.append(el('div', 'n2-head-text', `<h3>Your map</h3><div class="n2-sub">${esc(actor?.name ?? me.name)}</div>`))
      head.append(button('n2-icon n2-close', '<i class="fa-solid fa-xmark"></i>', () => App.closeSheet(inst), 'Close'))
      wrap.append(head)
      const redo = () => { App.api.refreshPeople(inst); host.openMyMap(inst) }

      // Your blip: how everyone sees you on the map.
      wrap.append(el('div', 'n2-section', 'Your blip'))
      const blip = el('div', 'n2-blip-edit')
      const prev = el('div', `n2-blip-prev is-${tok.style}`, tok.style === 'dot' ? '<span class="n2-dot"></span>' : (face ? `<img src="${esc(face)}" alt="">` : `<span>${esc((actor?.name || me.name).charAt(0))}</span>`))
      prev.style.setProperty('--ring', tok.color)
      blip.append(prev)
      const opts = el('div', 'n2-blip-opts')
      const styles = el('div', 'n2-seg')
      for (const [k, v] of Object.entries(TOKEN_STYLES)) {
        styles.append(button(`n2-seg-btn${tok.style === k && tok.set ? ' is-on' : ''}`, `<i class="${v.icon}"></i><span>${esc(v.label)}</span>`, async () => { await host.setMyToken({ style: k }); redo() }, v.label))
      }
      opts.append(styles)
      const sw = el('div', 'n2-swatches')
      for (const c of COLORS) {
        const b = button(`n2-swatch${tok.set && tok.color === c ? ' is-on' : ''}`, '', async () => { await host.setMyToken({ color: c }); redo() }, c)
        b.style.setProperty('--c', c)
        sw.append(b)
      }
      opts.append(sw)
      blip.append(opts)
      wrap.append(blip)
      const pics = el('div', 'n2-actions')
      pics.append(button('n2-btn', '<i class="fa-solid fa-image"></i><span>Change picture</span>', async () => {
        const path = await deps.phone()?.pickImage?.({ title: 'Map blip', crop: { aspectRatio: 1, shape: 'circle' }, current: face })
        if (path) { await host.setMyToken({ img: path, style: 'portrait' }); redo() }
      }))
      if (tok.img) pics.append(button('n2-btn', '<i class="fa-solid fa-rotate-left"></i><span>Use my portrait</span>', async () => { await host.setMyToken({ img: '' }); redo() }))
      wrap.append(pics)

      // Where you are.
      wrap.append(el('div', 'n2-section', 'Where you are'))
      const loc = App.api.myLocation()
      if (loc) wrap.append(row('fa-solid fa-location-crosshairs', 'Show me', loc.label || 'On the map', () => App.api.showPerson(inst, me.id, { fly: true })))
      wrap.append(row('fa-solid fa-hand-pointer', loc ? 'Move my blip' : 'Set where I am', 'Tap the map where you are', () => {
        inst.gmPick = 'here'
        inst.root.classList.add('is-picking')
        App.closeSheet(inst)
        App.toast(inst, 'Tap the map where you are')
      }))

      // Your pins.
      wrap.append(el('div', 'n2-section', 'Your pins'))
      wrap.append(row('fa-solid fa-map-pin', 'Drop a pin', 'Tap the map, then name it and pick an icon', () => {
        inst.gmPick = 'pin'
        inst.root.classList.add('is-picking')
        App.closeSheet(inst)
        App.toast(inst, 'Tap the map where the pin goes')
      }))
      const mine = App.api.savedItems(inst).filter(i => i.creatorUserId === me.id).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      if (!mine.length) wrap.append(el('div', 'n2-empty is-left', 'Your pins and saved places show here. Only you see them unless you share one.'))
      for (const item of mine) {
        wrap.append(row(host.itemIcon(item), item.label || deps.itemLabel(item), [item.address, deps.visText?.(item)].filter(Boolean).join(' · '), () => App.api.showItem(inst, item, { fly: true }), { color: host.itemColor(item) }))
      }

      // Look.
      wrap.append(el('div', 'n2-section', 'Look'))
      wrap.append(row('fa-solid fa-layer-group', 'Map style and details', 'Night, Satellite, 3D buildings, who shows', () => { App.closeSheet(inst); App.api.toggleLayers(inst) }))
      App.openSheet(inst, 'mine', wrap, 'half')
    },

    /** GM: the next tap on the map puts this person there. */
    pickPlaceFor (inst, userId, name) {
      inst.gmPick = 'put'
      inst.gmPickUser = { userId, name }
      inst.root.classList.add('is-picking')
      App.closeSheet(inst)
      App.toast(inst, `Tap the map where ${name} is`)
    },

    /** GM: a tap after "Add a chronicle place". */
    onGmMapClick (inst, e) {
      if (inst.gmPick === 'put' && inst.gmPickUser) {
        const { userId, name } = inst.gmPickUser
        inst.gmPick = null
        inst.gmPickUser = null
        inst.root.classList.remove('is-picking')
        const { lat, lng } = e.lngLat
        G.reverse(lat, lng).catch(() => null)
          .then(r => host.setLocationFor(userId, lat, lng, r ? (r.precision === 'exact' ? r.name : r.street || r.name || '') : '', { via: 'gm' }))
          .then(() => { App.toast(inst, `${name} is on the map`); App.api.refreshPeople?.(inst) })
        return true
      }
      if (inst.gmPick === 'here') {
        inst.gmPick = null
        inst.root.classList.remove('is-picking')
        const { lat, lng } = e.lngLat
        G.reverse(lat, lng).then(r => host.setLocationFor(game.user.id, lat, lng, r ? (r.precision === 'exact' ? r.name : r.street || r.name || '') : '', { via: 'here' }))
          .then(() => App.toast(inst, 'Your blip moved'))
        return true
      }
      if (inst.gmPick !== 'add' && inst.gmPick !== 'pin') return false
      const mine = inst.gmPick === 'pin'
      inst.gmPick = null
      inst.root.classList.remove('is-picking')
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
        vis: mine && !game.user.isGM ? 'private' : 'public',
        coterieId: null,
        creatorUserId: game.user.id,
        creatorActorId: game.user.character?.id ?? null,
        glyph: 'fa-solid fa-location-dot',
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
          await host.setLocationFor(user.id, place.lat, place.lng, labelText, { via: 'gm' })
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
const landing = new Set()

/** Lead GM: a player asked to travel. Players: hear the answer. */
export function onUserUpdate (user, changes, MODULE_ID, host) {
  const trip = changes?.flags?.[MODULE_ID]?.trip
  if (!trip) return
  const isLead = game.users.activeGM?.id === game.user.id
  const asking = trip.status === 'asked' || (!trip.status && trip.answer == null)
  if (game.user.isGM && isLead && asking && !asked.has(trip.id)) {
    asked.add(trip.id)
    askGm(user, user.getFlag(MODULE_ID, 'trip') ?? trip, MODULE_ID, host)
  }
  if (user.id === game.user.id && !game.user.isGM) {
    const full = user.getFlag(MODULE_ID, 'trip') ?? trip
    if (full.status === 'no' && !told.has(`${full.id}no`)) { told.add(`${full.id}no`); ui.notifications.info(`The Storyteller said no to the trip to ${full.to?.label ?? 'there'}.`) }
    if (full.status === 'road' && !told.has(`${full.id}road`)) { told.add(`${full.id}road`); ui.notifications.info(`On your way to ${full.to?.label ?? 'there'}. You arrive at ${host.clockText(full.arriveAt)}.`) }
    if (full.status === 'done' && !told.has(`${full.id}done`)) { told.add(`${full.id}done`); ui.notifications.info(`You arrived at ${full.to?.label ?? 'your stop'}.`) }
  }
}

const told = new Set()

async function askGm (user, trip, MODULE_ID, host) {
  const D = foundry.applications?.api?.DialogV2
  const who = user.character?.name ?? user.name
  const how = MODES[trip.mode]?.verb?.toLowerCase() ?? 'go'
  const time = formatDuration(trip.duration)
  const eta = host.clockText(host.chronicleNow() + (trip.duration ?? 0) * 1000)
  const esc = host.esc
  let r = null
  if (D) {
    r = await D.wait({
      window: { title: 'Trip request', icon: 'fa-solid fa-route' },
      content: `<p><b>${esc(who)}</b> wants to ${esc(how)} to <b>${esc(trip.to.label)}</b>. About ${esc(time)}.</p>
        <p>Start the trip and they arrive when the clock reaches ${esc(eta)}; everyone else plays on. Arrive now puts them there at once, ahead of the clock.</p>`,
      rejectClose: false,
      buttons: [
        { action: 'go', label: `Start the trip (arrives ${eta})`, icon: 'fa-solid fa-route', default: true },
        { action: 'now', label: 'Arrive now', icon: 'fa-solid fa-forward-fast' },
        { action: 'no', label: 'No', icon: 'fa-solid fa-xmark' }
      ]
    })
  }
  try {
    if (r === 'go') await host.startTripFor(user.id, trip)
    else if (r === 'now') await host.arriveNow(user.id)
    else await user.setFlag(MODULE_ID, 'trip', { ...trip, status: 'no', answer: 'no' })
  } catch (err) { console.warn(`${MODULE_ID} | trip answer`, err) }
}

/** Every client: move travellers' dots as the clock runs. Lead GM: land arrivals. */
export function startTripClock (host, onPeople) {
  const tick = () => {
    if (host.travellers().length) { onPeople(); host.checkArrivals() }
  }
  setInterval(tick, 15000)
  Hooks.on('updateSetting', (setting) => {
    if (setting?.key === 'vtm-chronicle-phone-calendar.chronicleTime') { host.checkArrivals(); onPeople() }
  })
}

export { PHONE_ID }
