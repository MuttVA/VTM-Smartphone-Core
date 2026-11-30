/**
 * VtM Chronicle Suite — Co-Storyteller: the night, for the Night Desk (0.6)
 *
 * The Night Desk is the one live board. Its Tonight tab reads the running
 * night from here (the beat, the pace, the alerts, who is short on the
 * spotlight) and its buttons call back for one-tap help, which is answered
 * in the Co-Storyteller window's own Tonight tab.
 */

import { getNight, nightSession, nightSheet, dismissAlert, giveSpotlight, onNight } from './live-world.js'
import { spotlight, paceNow, paceLine, HELP_KINDS } from './live.js'
import { tablePcs } from './prep-world.js'
import { isConfigured } from './forge-bridge.js'
import { runHelp } from './live-tab.js'

/** `open` is openCoStoryteller, passed in to keep this file free of the window module. */
export function tonightApi (open) {
  return {
    /** null when no night is running, else what the Night Desk shows. */
    state () {
      const n = getNight()
      if (!n) return null
      const session = nightSession()
      const sheet = nightSheet()
      const beats = session?.beats ?? []
      const p = paceNow(n, sheet ?? {}, beats)
      return {
        title: n.title,
        beat: p.beat ? { id: p.beat.id, title: p.beat.title, stakes: p.beat.question ?? '', location: p.beat.location?.name ?? '' } : null,
        pace: { elapsed: p.elapsed, total: sheet?.minutes || p.total || 0, drift: p.drift, line: paceLine(p, sheet?.minutes) },
        alerts: n.alerts.slice().reverse().slice(0, 14).map(a => ({ id: a.id, title: a.title, detail: a.detail, severity: a.severity, at: a.at, actorId: a.actorId })),
        spotlight: spotlight(n, tablePcs()).map(s => ({ id: s.id, name: s.name, quietFor: s.quietFor, short: s.short })),
        spcs: (session?.npcNotes ?? []).map(s => s.name).filter(Boolean),
        canHelp: isConfigured()
      }
    },
    kinds: () => ['describe', 'ruling', 'complication', 'improv', 'offscript', 'pace'].filter(k => HELP_KINDS.includes(k)),
    /** Opens the Co-Storyteller on Tonight and asks. `kind`: describe | ruling | complication | improv | offscript | pace | alert | spc. */
    help (kind, opts = {}) {
      const app = open({ tab: 'live' })
      if (!app) return false
      return runHelp(app, kind, opts)
    },
    dismiss: dismissAlert,
    spotlight: giveSpotlight,
    openWindow: () => open({ tab: 'live' }),
    /** Called whenever the night changes (an alert, a beat, a note). Returns a function that stops listening. */
    onChange: onNight
  }
}
