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
import { COLOR_SLOTS, cleanColors, colorFor } from './photo-rules.js'
import { startedTrip, arrivedEarly, isOnRoad, positionOn, isDue, minutesAhead, onTheRoad, untilText } from './trip-rules.js'
import { spcKey, isSpcKey, actorIdOf, spcOf, cleanGroups, groupOf, partyOf, withGroup, withoutGroup, withoutMember, namesText, quickOf, quickMatch } from './people-rules.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const PHONE_ID = 'vtm-chronicle-phone'

export function makeHost (deps) {
  const { MODULE_ID, esc } = deps
  const DialogV2 = () => foundry.applications?.api?.DialogV2

  const host = {
    ...deps,
    /** A pin's own icon (picked in the editor) wins over its kind's. */
    itemIcon: (item) => item?.type === 'marker' && isGlyph(item.glyph) ? item.glyph : deps.itemIcon(item),
    itemColor: (item) => item?.type === 'marker' && isColor(item.color) && item.colorPicked ? item.color : host.pinColor(kindOf(item), deps.itemColor(item)),

    // ---------------------------------------------------------------- pin colours (1.6.0)

    /** Every slot a colour can be set for: [slot, label, icon, built-in colour]. */
    colorSlots () {
      return [...COLOR_SLOTS, ...Object.entries(KINDS).map(([k, v]) => [k, v.label, v.icon, v.color])]
    },
    /** { mine, everyone }: a player's own colours and the Storyteller's for everyone. */
    pinColors () {
      const slots = new Set(host.colorSlots().map(s => s[0]))
      let mine = {}
      let everyone = {}
      try { mine = game.settings.get(MODULE_ID, 'prefs2')?.colors ?? {} } catch { /* tests */ }
      try { everyone = game.settings.get(MODULE_ID, 'pinColors') ?? {} } catch { /* tests */ }
      return { mine: cleanColors(mine, slots), everyone: cleanColors(everyone, slots) }
    },
    pinColor (slot, fallback) {
      const { mine, everyone } = host.pinColors()
      return colorFor(slot, mine, everyone, fallback)
    },
    /** Set (or with null, clear) a slot's colour: for everyone (Storyteller) or just for me. */
    async setPinColor (slot, color, { everyone = game.user.isGM } = {}) {
      if (everyone && game.user.isGM) {
        const cur = { ...host.pinColors().everyone }
        if (isColor(color)) cur[slot] = color; else delete cur[slot]
        await game.settings.set(MODULE_ID, 'pinColors', cur)
      } else {
        const prefs = { ...(game.settings.get(MODULE_ID, 'prefs2') ?? {}) }
        const cur = { ...host.pinColors().mine }
        if (isColor(color)) cur[slot] = color; else delete cur[slot]
        await game.settings.set(MODULE_ID, 'prefs2', { ...prefs, colors: cur })
      }
    },
    async resetPinColors ({ everyone = game.user.isGM } = {}) {
      if (everyone && game.user.isGM) await game.settings.set(MODULE_ID, 'pinColors', {})
      else await game.settings.set(MODULE_ID, 'prefs2', { ...(game.settings.get(MODULE_ID, 'prefs2') ?? {}), colors: {} })
    },

    /** How someone's blip looks: { style, color, img, set } (set = they chose it themselves). */
    tokenFor (key) {
      const raw = isSpcKey(key) ? host.spcRecord(key)?.token : game.users.get(key)?.getFlag(MODULE_ID, 'token')
      return { ...tokenOf(raw), set: !!raw }
    },

    // ---------------------------------------------------------------- who: players and SPCs

    /** SPCs the Storyteller put on the map: { actorId: record } (cleaned). */
    spcs () {
      let raw = {}
      try { raw = game.settings.get(MODULE_ID, 'spcs') ?? {} } catch { /* not registered */ }
      const out = {}
      for (const [id, r] of Object.entries(raw)) {
        const rec = spcOf(r)
        if (rec && game.actors?.get(id)) out[id] = rec
      }
      return out
    },
    spcRecord (key) { return host.spcs()[actorIdOf(key)] ?? null },
    /** GM: change SPC records in one write. fn(records) returns the new records. */
    async updateSpcs (fn) {
      if (!game.user.isGM) return
      spcWrite = spcWrite.then(async () => {
        const next = fn({ ...host.spcs() })
        await game.settings.set(MODULE_ID, 'spcs', next)
      }).catch(err => console.warn(`${MODULE_ID} | SPCs`, err))
      return spcWrite
    },

    /** A person by key: { key, spc, user, actor, name, img }. */
    who (key) {
      if (isSpcKey(key)) {
        const actor = game.actors?.get(actorIdOf(key))
        if (!actor) return null
        return { key, spc: true, user: null, actor, name: actor.name, img: deps.phone()?.portraitOf?.(actor) || actor.img || '' }
      }
      const user = game.users.get(key)
      if (!user) return null
      const actor = user.character
      return { key, spc: false, user, actor, name: actor?.name ?? user.name, img: (actor && (deps.phone()?.portraitOf?.(actor) || actor.img)) || '' }
    },
    /** Every key that can be on the map: players with a character, then placed SPCs. */
    allKeys () {
      return [...game.users.filter(u => !u.isGM).map(u => u.id), ...Object.keys(host.spcs()).map(spcKey)]
    },

    isHidden (key) {
      return isSpcKey(key) ? !!host.spcRecord(key)?.hidden : !!game.users.get(key)?.getFlag(MODULE_ID, 'hidden')
    },
    /** GM: hide someone from everyone but you (and themselves), or show them again. */
    async setHidden (key, hidden) {
      if (!game.user.isGM) return
      if (isSpcKey(key)) {
        const id = actorIdOf(key)
        await host.updateSpcs(r => r[id] ? { ...r, [id]: { ...r[id], hidden: !!hidden } } : r)
      } else await game.users.get(key)?.setFlag(MODULE_ID, 'hidden', !!hidden)
    },

    /** GM: put an SPC on the map (hidden until you show them). */
    async addSpc (actorId, lat, lng, label) {
      await host.updateSpcs(r => ({ ...r, [actorId]: { ...(r[actorId] ?? { hidden: true }), lat, lng, label: label ?? '', at: Date.now(), via: 'gm' } }))
    },
    async removeSpc (key) {
      const id = actorIdOf(key)
      await host.saveGroups(withoutMember(host.groups(), key))
      await host.updateSpcs(r => { const n = { ...r }; delete n[id]; return n })
    },

    // ---------------------------------------------------------------- riding together

    groups () {
      let raw = []
      try { raw = game.settings.get(MODULE_ID, 'groups') ?? [] } catch { /* not registered */ }
      return cleanGroups(raw, new Set(host.allKeys()))
    },
    groupOf (key) { return groupOf(host.groups(), key) },
    partyOf (key) { return partyOf(host.groups(), key) },
    async saveGroups (list) {
      if (!game.user.isGM) return
      await game.settings.set(MODULE_ID, 'groups', cleanGroups(list))
    },
    /** GM: these people ride together. They gather at the first one's spot and leave any trip. */
    async rideTogether (keys, name = '') {
      if (!game.user.isGM || keys.length < 2) return null
      const id = foundry.utils.randomID()
      await host.saveGroups(withGroup(host.groups(), id, keys, name))
      const lead = host.peopleList().find(p => p.userId === keys[0] && !p.onRoad)
      if (lead) await host.setLocationFor(keys[0], lead.lat, lead.lng, lead.label, { via: 'gm' })
      return id
    },
    async splitGroup (id) { await host.saveGroups(withoutGroup(host.groups(), id)) },
    async leaveGroup (key) { await host.saveGroups(withoutMember(host.groups(), key)) },
    groupName (g) {
      return g?.name || namesText(g?.members?.map(k => host.who(k)?.name?.split(' ')[0]) ?? [])
    },

    // ---------------------------------------------------------------- quick places (the Storyteller's stars)

    quickPlaces () { return quickOf(game.user.getFlag(MODULE_ID, 'quick')) },
    isQuick (place) { return !!quickMatch(host.quickPlaces(), place) },
    async toggleQuick (place) {
      const list = host.quickPlaces()
      const hit = quickMatch(list, place)
      const next = hit ? list.filter(q => q.id !== hit.id) : [{ id: foundry.utils.randomID(), name: place.name || place.label || '', address: place.address || '', lat: place.lat, lng: place.lng }, ...list]
      await game.user.setFlag(MODULE_ID, 'quick', quickOf(next))
      return !hit
    },

    // ---------------------------------------------------------------- send a place to someone (Messages)

    /** People this player can text a place to: other players' characters. */
    sendTargets () {
      const mine = game.user.character?.id
      return game.users.filter(u => !u.isGM && u.character && u.character.id !== mine).map(u => ({ actorId: u.character.id, name: u.character.name, img: deps.phone()?.portraitOf?.(u.character) || u.character.img }))
    },
    canSendPlaces () {
      return !!game.user.character && typeof game.modules.get('vtm-chronicle-phone-messages')?.api?.sendPlace === 'function'
    },
    async sendPlace (toActorId, place) {
      const api = game.modules.get('vtm-chronicle-phone-messages')?.api
      const from = game.user.character?.id
      if (!api?.sendPlace || !from) return null
      return api.sendPlace(from, toActorId, { lat: place.lat, lng: place.lng, label: place.name || place.label || 'A place', address: place.address || '' })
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
      // 1.6.0: any colour, not only the swatches.
      const customOn = item.colorPicked && isColor(item.color) && !COLORS.includes(item.color)
      const customStart = item.colorPicked && isColor(item.color) ? item.color : (isColor(host.itemColor(item)) ? host.itemColor(item) : '#b3123b')
      const content = `
        <div class="n2-form">
          <label>Name <input name="label" type="text" maxlength="60" value="${esc(item.label ?? '')}"></label>
          <label>Address <input name="address" type="text" maxlength="120" value="${esc(item.address ?? '')}"></label>
          <label>What is it <select name="kind">${kinds}</select></label>
          <div class="n2-form-pick"><span>Icon</span><div class="n2-form-glyphs">${PIN_GLYPHS.map(([g, t], i) => `<label title="${esc(t)}"><input type="radio" name="glyph" value="${g}"${(item.glyph ? item.glyph === g : i === 0 && !item.kind) ? ' checked' : ''}><i class="${g}"></i></label>`).join('')}<label title="Use the kind's icon"><input type="radio" name="glyph" value=""${!item.glyph && item.kind ? ' checked' : ''}><span>Auto</span></label></div></div>
          <div class="n2-form-pick"><span>Colour</span><div class="n2-form-colors">${COLORS.map(c => `<label style="--c:${c}"><input type="radio" name="color" value="${c}"${item.colorPicked && item.color === c ? ' checked' : ''}><i></i></label>`).join('')}<label class="n2-form-custom" title="Any colour you like"><input type="radio" name="color" value="custom"${customOn ? ' checked' : ''}><input type="color" name="customColor" value="${esc(customStart)}" aria-label="Pick any colour"><span>Any</span></label><label title="Use the kind's colour"><input type="radio" name="color" value=""${!item.colorPicked ? ' checked' : ''}><span>Auto</span></label></div></div>
          <label>Who can see it <select name="vis">${visOpts}</select></label>
          ${cotOpts ? `<label>Coterie <select name="coterieId">${cotOpts}</select></label>` : ''}
          <label>Heat (Heat hotspots) <input name="heat" type="number" min="1" max="5" value="${esc(item.heat ?? 2)}"></label>
          <label>Note <textarea name="description" rows="3" maxlength="400">${esc(item.description ?? '')}</textarea></label>
        </div>`
      const result = await D.wait({
        window: { title: 'Edit place', icon: 'fa-solid fa-location-dot' },
        content,
        rejectClose: false,
        // Touching the colour well picks "Any".
        render: (ev, dialog) => {
          const root = dialog?.element ?? ev?.target?.element
          const well = root?.querySelector?.('input[name="customColor"]')
          well?.addEventListener('input', () => { const r = root.querySelector('input[name="color"][value="custom"]'); if (r) r.checked = true })
        },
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
      if (result.color === 'custom' || (isColor(result.customColor) && result.customColor.toLowerCase() !== customStart.toLowerCase() && result.color !== '')) result.color = result.customColor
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
    tripOf (key) { return isSpcKey(key) ? host.spcRecord(key)?.trip ?? null : game.users.get(key)?.getFlag(MODULE_ID, 'trip') ?? null },
    async setTrip (key, trip) {
      if (isSpcKey(key)) {
        const id = actorIdOf(key)
        await host.updateSpcs(r => r[id] ? { ...r, [id]: { ...r[id], trip } } : r)
      } else await game.users.get(key)?.setFlag(MODULE_ID, 'trip', trip)
    },

    /** Just the spot, no trip handling: a player's phone flag, or an SPC record. */
    async placeOne (key, lat, lng, label, opts = {}) {
      if (isSpcKey(key)) {
        if (!game.user.isGM) return
        const id = actorIdOf(key)
        let name = String(label ?? '').trim()
        if (!name) {
          const r = await Promise.race([G.reverse(lat, lng).catch(() => null), new Promise(resolve => setTimeout(() => resolve(null), 3500))])
          name = r ? (r.precision === 'exact' ? r.name : r.street || r.name || '') : ''
        }
        await host.updateSpcs(rs => rs[id] ? { ...rs, [id]: { ...rs[id], lat, lng, label: name.slice(0, 80), at: Date.now(), via: opts.via ?? 'gm' } } : rs)
        return
      }
      await deps.setLocationFor(key, lat, lng, label, opts)
    },

    /**
     * A hand move (drag, Move here, Place, I'm here) ends any trip. The Storyteller moves a whole
     * group at once; a player moving themselves just moves themselves.
     */
    async setLocationFor (key, lat, lng, label, opts = {}) {
      const keys = game.user.isGM && opts.group !== false ? host.partyOf(key) : [key]
      let name = label
      for (const k of keys) {
        await host.placeOne(k, lat, lng, name, opts)
        // The first lookup names the spot for the rest.
        if (!name) name = (isSpcKey(k) ? host.spcRecord(k)?.label : game.users.get(k)?.getFlag(PHONE_ID, 'here')?.label) || ''
        const trip = host.tripOf(k)
        if (isOnRoad(trip) && (game.user.isGM || k === game.user.id)) await host.setTrip(k, { ...trip, status: 'done', early: false })
      }
    },

    /** People, with travellers placed along their route by the clock. SPCs included; hidden ones only for the GM. */
    peopleList () {
      const now = host.chronicleNow()
      const gm = game.user.isGM
      const groups = host.groups()
      const players = deps.peopleList().map(p0 => ({ ...p0, hidden: host.isHidden(p0.userId) }))
        .filter(p => gm || p.mine || !p.hidden)
      const spcs = Object.entries(host.spcs())
        .filter(([, r]) => gm || !r.hidden)
        .map(([id, r]) => {
          const actor = game.actors.get(id)
          return { userId: spcKey(id), actorId: id, spc: true, name: actor.name, img: deps.phone()?.portraitOf?.(actor) || actor.img || '', mine: false, hidden: r.hidden, lat: r.lat, lng: r.lng, label: r.label, at: r.at, via: r.via }
        })
      return [...players, ...spcs].map(p0 => {
        const token = host.tokenFor(p0.userId)
        const g = groupOf(groups, p0.userId)
        const p = { ...p0, token, img: token.img || p0.img, group: g ? { id: g.id, name: host.groupName(g), members: g.members } : null }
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
      return onTheRoad(host.allKeys().map(k => ({ userId: k, name: host.who(k)?.name ?? 'Someone', trip: host.tripOf(k) })))
    },
    /** Travellers as trips, one row per group: [{ userId, name, trip, keys }] */
    tripsOnRoad () {
      const out = []
      const seen = new Set()
      for (const t of host.travellers()) {
        if (seen.has(t.trip.id)) continue
        seen.add(t.trip.id)
        const keys = host.travellers().filter(x => x.trip.id === t.trip.id).map(x => x.userId)
        out.push({ ...t, keys, name: namesText(keys.map(k => host.who(k)?.name)) })
      }
      return out
    },

    /** A player's Go: ask the Storyteller. Resolves false when no GM is online. */
    async requestTrip (trip) {
      if (!game.users.activeGM) return false
      await game.user.setFlag(MODULE_ID, 'trip', { ...trip, id: foundry.utils.randomID(), status: 'asked', at: Date.now(), answer: null })
      return true
    },

    /** GM: put someone on the road, with everyone riding with them. The clock does not move. */
    async startTripFor (key, trip) {
      const t = startedTrip({ id: trip.id ?? foundry.utils.randomID(), ...trip }, host.chronicleNow())
      for (const k of host.partyOf(key)) await host.setTrip(k, { ...t, answer: 'yes' })
      return t
    },

    /** GM: land a traveller (or a request) and their group at the destination now. They're ahead of the clock until it catches up. */
    async arriveNow (key) {
      const trip = host.tripOf(key)
      if (!trip?.to) return
      const now = host.chronicleNow()
      for (const k of host.partyOf(key)) {
        await host.placeOne(k, trip.to.lat, trip.to.lng, trip.to.label, { via: trip.mode })
        await host.setTrip(k, { ...arrivedEarly(trip, now), answer: 'yes' })
      }
      host.announceArrival(host.partyOf(key), trip, { early: true })
    },

    /** GM: stop a trip (and the group's) where they are right now. */
    async stopTrip (key) {
      const trip = host.tripOf(key)
      if (!isOnRoad(trip)) return
      const pos = positionOn(trip, host.chronicleNow())
      for (const k of host.partyOf(key)) {
        const kt = host.tripOf(k)
        if (!isOnRoad(kt) || kt.id !== trip.id) continue
        if (pos) await host.placeOne(k, pos.lat, pos.lng, '', { via: 'gm' })
        await host.setTrip(k, { ...kt, status: 'done', early: false })
      }
    },

    /** Lead GM: "Dez arrived at Bellagio, 11:45" on your phone and the Chronicle Wire. */
    announceArrival (keys, trip, { early = false } = {}) {
      if (!game.user.isGM) return
      const names = namesText(keys.map(k => host.who(k)?.name))
      const where = trip.to?.label || 'their stop'
      const time = host.clockText(early ? host.chronicleNow() : trip.arriveAt)
      const title = `${names} arrived at ${where}, ${time}`
      try {
        game.modules.get('vtm-chronicle-core')?.api?.wire?.emit?.('map.arrived', {
          title,
          detail: early ? 'Arrived early: ahead of the clock' : `${MODES[trip.mode]?.label ?? 'Trip'}${trip.via?.length ? ` via ${trip.via.join(', ')}` : ''}`,
          icon: MODES[trip.mode]?.icon ?? 'fa-solid fa-flag-checkered',
          severity: 'info',
          source: MODULE_ID,
          actorId: host.who(keys[0])?.actor?.id ?? null,
          location: trip.to ? { lat: trip.to.lat, lng: trip.to.lng, label: where } : null
        })
      } catch { /* the wire is optional */ }
      deps.phone()?.pushNotification?.({ title: 'Arrived', body: title, icon: 'fa-solid fa-flag-checkered', appId: 'vtm-chronicle-phone-map', params: trip.to ? { focus: { lat: trip.to.lat, lng: trip.to.lng, label: where } } : null })?.catch?.(() => {})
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
      const landed = new Map()
      for (const key of host.allKeys()) {
        const trip = host.tripOf(key)
        const tag = `${key}|${trip?.id}`
        if (!isDue(trip, now) || landing.has(tag)) continue
        landing.add(tag)
        try {
          await host.placeOne(key, trip.to.lat, trip.to.lng, trip.to.label, { via: trip.mode })
          await host.setTrip(key, { ...trip, status: 'done', early: false })
          if (!landed.has(trip.id)) landed.set(trip.id, { trip, keys: [] })
          landed.get(trip.id).keys.push(key)
        } catch (err) { console.warn(`${MODULE_ID} | arrival`, err) } finally { landing.delete(tag) }
      }
      for (const { trip, keys } of landed.values()) host.announceArrival(keys, trip)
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
      const redo = () => { App.api.refreshPeople(inst); host.openGmPanel(inst) }
      const line = (r, ...btns) => {
        const l = el('div', 'n2-trip-line')
        l.append(r)
        const acts = el('div', 'n2-row-acts')
        acts.append(...btns)
        l.append(acts)
        return l
      }
      const chip = (html, fn, title) => button('n2-chipbtn', html, (ev) => { ev.stopPropagation(); fn() }, title)

      const road = host.tripsOnRoad()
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
          wrap.append(line(r,
            chip('Arrive now', async () => { await host.arriveNow(t.userId); App.toast(inst, `${t.name} ${t.keys.length > 1 ? 'are' : 'is'} there, ahead of the clock`); host.openGmPanel(inst) }, 'Land them now; the clock stays put'),
            chip('Stop', async () => { await host.stopTrip(t.userId); host.openGmPanel(inst) }, 'Stop the trip where they are')))
        }
      }
      const st = G.status()
      wrap.append(el('div', `n2-hint${st.on ? ' is-ok' : ''}`, st.on
        ? `<i class="fa-solid fa-circle-check"></i><span>Geoapify is on: exact addresses and places. ${st.calls} lookups this session.</span>`
        : `<i class="fa-solid fa-key"></i><span>${esc(st.why)}. Add the key in Game Settings &gt; Phone: Maps.</span>`))

      // People: players and SPCs, each with Place and Hide/Show.
      wrap.append(el('div', 'n2-section', 'People'))
      wrap.append(el('div', 'n2-empty is-left', 'Place drops someone where you tap (or at a quick place). The eye hides them from the players. You can also drag a blip, or open a place and pick faces under "Move here".'))
      const placed = new Map(host.peopleList().map(p => [p.userId, p]))
      const keys = [...game.users.filter(u => !u.isGM && (u.character || placed.has(u.id))).map(u => u.id), ...Object.keys(host.spcs()).map(spcKey)]
      for (const key of keys) {
        const w = host.who(key)
        if (!w) continue
        const p = placed.get(key)
        const hidden = host.isHidden(key)
        const g = host.groupOf(key)
        const sub = !p ? 'Not on the map yet'
          : [p.onRoad ? p.label : p.label, g ? `with ${host.groupName({ ...g, members: g.members.filter(k => k !== key) })}` : '', p.ahead ? `${p.ahead} min ahead of the clock` : '', hidden ? 'hidden from players' : '', !p.onRoad && !p.ahead ? deps.timeAgo(p.at) : ''].filter(Boolean).join(' · ')
        const r = row(w.spc ? 'fa-solid fa-user-secret' : 'fa-solid fa-user', `${w.name}${w.spc ? ' (SPC)' : ''}`, sub, () => { if (p) App.showPerson(inst, key, { fly: true }); else host.pickPlaceFor(inst, key, w.name) }, { img: w.img })
        const btns = [
          chip('<i class="fa-solid fa-location-crosshairs"></i> Place', () => host.pickPlaceFor(inst, key, w.name), `Place ${w.name} on the map`),
          chip(hidden ? '<i class="fa-solid fa-eye-slash"></i>' : '<i class="fa-solid fa-eye"></i>', async () => { await host.setHidden(key, !hidden); App.toast(inst, hidden ? `Players can see ${w.name} again` : `${w.name} is hidden from the players`); redo() }, hidden ? `Show ${w.name} to the players` : `Hide ${w.name} from the players`)
        ]
        if (w.spc) btns.push(chip('<i class="fa-solid fa-xmark"></i>', async () => { await host.removeSpc(key); App.toast(inst, `${w.name} is off the map`); redo() }, `Take ${w.name} off the map`))
        const l = line(r, ...btns)
        if (hidden) l.classList.add('is-hidden')
        wrap.append(l)
      }
      wrap.append(row('fa-solid fa-user-plus', 'Add an SPC', 'Hidden from players until you show them', () => host.addSpcDialog(inst)))

      // Riding together.
      wrap.append(el('div', 'n2-section', 'Riding together'))
      for (const g of host.groups()) {
        const r = row('fa-solid fa-car-side', host.groupName(g), `${g.members.length} people move and travel as one`, () => App.showPerson(inst, g.members[0], { fly: true }))
        wrap.append(line(r, chip('Split up', async () => { await host.splitGroup(g.id); App.toast(inst, 'They go their own ways'); redo() }, 'End the group')))
      }
      if (placed.size >= 2) wrap.append(row('fa-solid fa-people-group', 'Ride together', 'Pick people who move and travel as one', () => host.rideDialog(inst)))
      else if (!host.groups().length) wrap.append(el('div', 'n2-empty is-left', 'Put two or more people on the map to group them.'))

      // Quick places.
      wrap.append(el('div', 'n2-section', 'Quick places'))
      const quick = host.quickPlaces()
      if (!quick.length) wrap.append(el('div', 'n2-empty is-left', 'Star a place from its card (havens, Elysium, the usual spots) and it shows here and in Place.'))
      for (const q of quick) {
        const r = row('fa-solid fa-star', q.name, q.address, () => App.showPlace(inst, { id: `quick-${q.id}`, name: q.name, address: q.address, lat: q.lat, lng: q.lng, precision: 'exact', source: 'quick', icon: 'fa-solid fa-star' }, { fly: true }))
        wrap.append(line(r, chip('<i class="fa-solid fa-star-half-stroke"></i>', async () => { await host.toggleQuick(q); redo() }, 'Unstar')))
      }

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
      App.openSheet(inst, 'gm', wrap, 'half')
    },

    /** GM: choose an SPC (any actor that isn't a player's character), then where they are. */
    async addSpcDialog (inst) {
      const D = DialogV2()
      if (!D) return
      const taken = new Set([...game.users.map(u => u.character?.id).filter(Boolean), ...Object.keys(host.spcs())])
      const actors = chronicleActors().filter(a => !taken.has(a.id) && a.type !== 'group').sort((a, b) => a.name.localeCompare(b.name))
      if (!actors.length) { ui.notifications.info('Every character is already on the map.'); return }
      const content = `<div class="n2-form"><label>Find <input name="q" type="search" placeholder="Name" autocomplete="off"></label>
        <div class="n2-form-actors">${actors.map((a, i) => `<label class="n2-form-actor" data-name="${esc(a.name.toLowerCase())}"><input type="radio" name="actor" value="${a.id}"${i === 0 ? ' checked' : ''}><img src="${esc(deps.phone()?.portraitOf?.(a) || a.img || '')}" alt=""><span>${esc(a.name)}</span></label>`).join('')}</div></div>`
      const id = await D.wait({
        window: { title: 'Add an SPC to the map', icon: 'fa-solid fa-user-plus' },
        content,
        rejectClose: false,
        render: (ev, dialog) => {
          const root = dialog?.element ?? ev?.target?.element
          const q = root?.querySelector?.('input[name="q"]')
          q?.addEventListener('input', () => {
            const t = q.value.trim().toLowerCase()
            root.querySelectorAll('.n2-form-actor').forEach(l => { l.hidden = !!t && !l.dataset.name.includes(t) })
          })
        },
        buttons: [{ action: 'ok', label: 'Next: where are they?', icon: 'fa-solid fa-location-crosshairs', default: true, callback: (ev, b) => new FormData(b.form).get('actor') }]
      })
      const actor = typeof id === 'string' ? game.actors.get(id) : null
      if (actor) host.pickPlaceFor(inst, spcKey(actor.id), actor.name, { add: true })
    },

    /** GM: pick who rides together. */
    async rideDialog (inst, preset = []) {
      const D = DialogV2()
      if (!D) return
      const people = host.peopleList()
      if (people.length < 2) return
      const content = `<div class="n2-form"><label>Name (optional) <input name="name" type="text" maxlength="40" placeholder="Dez's car"></label>
        <div class="n2-form-actors">${people.map(p => `<label class="n2-form-actor"><input type="checkbox" name="who" value="${esc(p.userId)}"${preset.includes(p.userId) ? ' checked' : ''}><img src="${esc(p.img || '')}" alt=""><span>${esc(p.name)}</span></label>`).join('')}</div>
        <p class="n2-form-note">They gather at the first one's spot. Moving or sending any of them moves them all.</p></div>`
      const res = await D.wait({
        window: { title: 'Ride together', icon: 'fa-solid fa-car-side' },
        content,
        rejectClose: false,
        buttons: [{ action: 'ok', label: 'Ride together', icon: 'fa-solid fa-people-group', default: true, callback: (ev, b) => { const f = new FormData(b.form); return { name: String(f.get('name') ?? '').trim(), who: f.getAll('who') } } }]
      })
      if (!res || typeof res !== 'object') return
      if (res.who.length < 2) { ui.notifications.warn('Pick at least two people.'); return }
      await host.rideTogether(res.who, res.name)
      App.toast(inst, `${namesText(res.who.map(k => host.who(k)?.name))} ride together`)
      App.api.refreshPeople(inst)
      if (inst.sheet.kind === 'gm') host.openGmPanel(inst)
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

    /** GM: where is this person? A quick place, or the next tap on the map. add = a new SPC. */
    pickPlaceFor (inst, key, name, { add = false } = {}) {
      const { el, row, button } = App.api
      const tapMap = () => {
        inst.gmPick = 'put'
        inst.gmPickUser = { userId: key, name, add }
        inst.root.classList.add('is-picking')
        App.closeSheet(inst)
        App.toast(inst, `Tap the map where ${name} is`)
      }
      const quick = host.quickPlaces()
      if (!quick.length) return tapMap()
      const wrap = el('div', 'n2-list')
      const head = el('div', 'n2-head')
      head.append(el('div', 'n2-head-text', `<h3>Where is ${esc(name)}?</h3><div class="n2-sub">${host.partyOf(key).length > 1 ? 'Their group comes along' : 'Pick a spot'}</div>`))
      head.append(button('n2-icon n2-close', '<i class="fa-solid fa-xmark"></i>', () => App.closeSheet(inst), 'Close'))
      wrap.append(head)
      wrap.append(row('fa-solid fa-hand-pointer', 'Tap the map', 'Anywhere', tapMap))
      wrap.append(el('div', 'n2-section', 'Quick places'))
      for (const q of quick) {
        wrap.append(row('fa-solid fa-star', q.name, q.address, async () => {
          await host.putAt(key, q.lat, q.lng, q.name, { add })
          App.closeSheet(inst)
          App.toast(inst, `${name} is at ${q.name}`)
          App.api.refreshPeople(inst)
        }))
      }
      App.openSheet(inst, 'pick', wrap, 'half')
    },
    /** GM: put someone (or a new SPC) at a spot. */
    async putAt (key, lat, lng, label, { add = false } = {}) {
      if (add && isSpcKey(key)) return host.addSpc(actorIdOf(key), lat, lng, label)
      return host.setLocationFor(key, lat, lng, label, { via: 'gm' })
    },

    /** GM: a tap after "Add a chronicle place". */
    onGmMapClick (inst, e) {
      if (inst.gmPick === 'put' && inst.gmPickUser) {
        const { userId, name, add } = inst.gmPickUser
        inst.gmPick = null
        inst.gmPickUser = null
        inst.root.classList.remove('is-picking')
        const { lat, lng } = e.lngLat
        G.reverse(lat, lng).catch(() => null)
          .then(r => host.putAt(userId, lat, lng, r ? (r.precision === 'exact' ? r.name : r.street || r.name || '') : '', { add }))
          .then(() => { App.toast(inst, add ? `${name} is on the map. Only you see them until you tap the eye.` : `${name} is on the map`); App.api.refreshPeople?.(inst) })
        return true
      }
      if (inst.gmPick === 'moveAll' && inst.gmPickKeys?.length) {
        const keys = inst.gmPickKeys
        inst.gmPick = null
        inst.gmPickKeys = null
        inst.root.classList.remove('is-picking')
        const { lat, lng } = e.lngLat
        G.reverse(lat, lng).catch(() => null).then(async r => {
          const label = r ? (r.precision === 'exact' ? r.name : r.street || r.name || '') : ''
          for (const k of keys) await host.setLocationFor(k, lat, lng, label, { via: 'gm' })
          App.toast(inst, 'They all moved')
          App.api.refreshPeople?.(inst)
        })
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
      const keys = [...game.users.filter(u => !u.isGM && u.character).map(u => u.id), ...Object.keys(host.spcs()).map(spcKey)]
      for (const key of keys) {
        const w = host.who(key)
        if (!w) continue
        const party = host.partyOf(key)
        faces.append(button(`n2-move-face${w.spc ? ' is-spc' : ''}`, w.img ? `<img src="${esc(w.img)}" alt="">` : `<span>${esc(w.name.charAt(0))}</span>`, async () => {
          await host.setLocationFor(key, place.lat, place.lng, labelText, { via: 'gm' })
          App.toast(inst, `${namesText(party.map(k => host.who(k)?.name))} ${party.length > 1 ? 'are' : 'is'} now at ${labelText || 'the pin'}`)
        }, `Move ${w.name}${party.length > 1 ? ' and their group' : ''} here`))
      }
      if (faces.childElementCount) {
        box.append(el('div', 'n2-move-label', 'Move here'))
        box.append(faces)
      }
      const starred = host.isQuick(place)
      box.append(button(`n2-btn${starred ? ' is-on' : ''}`, `<i class="fa-${starred ? 'solid' : 'regular'} fa-star"></i><span>${starred ? 'Quick place' : 'Star as quick place'}</span>`, async (ev) => {
        const on = await host.toggleQuick({ ...place, name: labelText })
        App.toast(inst, on ? 'Starred: it shows in Place and your panel' : 'Unstarred')
        const b = ev.currentTarget ?? ev.target?.closest?.('button')
        if (b) { b.classList.toggle('is-on', on); b.innerHTML = `<i class="fa-${on ? 'solid' : 'regular'} fa-star"></i><span>${on ? 'Quick place' : 'Star as quick place'}</span>` }
      }))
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
let spcWrite = Promise.resolve()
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
  const party = host.partyOf(user.id)
  const who = party.length > 1 ? namesText(party.map(k => host.who(k)?.name)) : (user.character?.name ?? user.name)
  const how = MODES[trip.mode]?.verb?.toLowerCase() ?? 'go'
  const time = formatDuration(trip.duration)
  const eta = host.clockText(host.chronicleNow() + (trip.duration ?? 0) * 1000)
  const esc = host.esc
  let r = null
  if (D) {
    r = await D.wait({
      window: { title: 'Trip request', icon: 'fa-solid fa-route' },
      content: `<p><b>${esc(who)}</b> ${party.length > 1 ? 'want' : 'wants'} to ${esc(how)} to <b>${esc(trip.to.label)}</b>. About ${esc(time)}.</p>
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
