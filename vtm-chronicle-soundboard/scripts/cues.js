// Auto cues: a pad that fires by itself when something happens in the chronicle. The suite already reports the night's big moments on the
// Chronicle Wire (Core): Messy Criticals and Bestial Failures from the Beast, an SOS from a phone, a Masquerade breach on Nightfeed, a fight
// starting in Battle Mode, dusk and dawn from the Night Desk. Only the lead GM's screen acts on them, so each cue plays once for the table.

import { cues, playPad, stopAll, ownersOf, padById } from './board.js'
import { MODULE_ID } from './audio.js'

const CORE_ID = 'vtm-chronicle-core'

/** The events a cue can follow, in the order the Cues tab lists them. `actor` marks events that name a character. */
export const CUE_EVENTS = [
  { type: 'beast.messy', label: 'Messy Critical', group: 'The Beast', actor: true },
  { type: 'beast.bestial', label: 'Bestial Failure', group: 'The Beast', actor: true },
  { type: 'beast.frenzy', label: 'Frenzy', group: 'The Beast', actor: true },
  { type: 'beast.compulsion', label: 'Compulsion', group: 'The Beast', actor: true },
  { type: 'beast.degeneration', label: 'Degeneration', group: 'The Beast', actor: true },
  { type: 'battle.start', label: 'Fight begins', group: 'Battle Mode' },
  { type: 'battle.down', label: 'Someone goes down', group: 'Battle Mode', actor: true },
  { type: 'battle.end', label: 'Fight ends', group: 'Battle Mode' },
  { type: 'phone.sos', label: 'SOS from a phone', group: 'Phone & feed', actor: true },
  { type: 'feed.breach', label: 'Masquerade breach posted', group: 'Phone & feed', actor: true },
  { type: 'feed.exposure', label: 'Exposure post', group: 'Phone & feed', actor: true },
  { type: 'feed.heat', label: 'Masquerade Heat changes', group: 'Phone & feed' },
  { type: 'coterie.heat', label: 'Coterie Heat rises', group: 'Phone & feed' },
  { type: 'night.dusk', label: 'Night begins (dusk)', group: 'The night' },
  { type: 'night.dawn', label: 'Night ends (dawn)', group: 'The night' }
]

/** Special "pad" value: the cue silences everything instead of playing. */
export const STOP_ALL = '__stop'

const COOLDOWN_MS = 3000
const lastFired = new Map()

const cuesOn = () => { try { return game.settings.get(MODULE_ID, 'cuesOn') !== false } catch { return true } }

function isLead () {
  const wire = game.modules.get(CORE_ID)?.api?.wire
  if (wire?.isLeadGM) return wire.isLeadGM()
  return game.user.isGM && (!game.users.activeGM || game.users.activeGM.id === game.user.id)
}

export function onWireEvent (event) {
  if (!event?.type || !cuesOn() || !isLead()) return
  const cue = cues()[event.type]
  if (!cue?.pad) return
  const now = Date.now()
  if (now - (lastFired.get(event.type) ?? 0) < COOLDOWN_MS) return
  lastFired.set(event.type, now)
  if (cue.pad === STOP_ALL) return stopAll()
  if (!padById(cue.pad)) return
  let users = null
  if (cue.to === 'gm') users = []
  else if (cue.to === 'actor') users = ownersOf(event.actorId) ?? null
  playPad(cue.pad, { users, start: true })
}

/** Listen on the wire, if Core is there. */
export function installCues () {
  const wire = game.modules.get(CORE_ID)?.api?.wire
  if (!wire?.on) { console.log(`${MODULE_ID} | Core's Chronicle Wire is not running, so auto cues are off`); return }
  wire.on('*', onWireEvent)
}

/** Play a cue by hand from the Cues tab, to hear what it would do. */
export function testCue (type) {
  const cue = cues()[type]
  if (!cue?.pad) return
  if (cue.pad === STOP_ALL) return stopAll()
  playPad(cue.pad, { users: cue.to === 'gm' ? [] : null, start: true })
}
