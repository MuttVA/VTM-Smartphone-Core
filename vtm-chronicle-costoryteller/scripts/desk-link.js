/**
 * VtM Chronicle Suite — Co-Storyteller: the night, for the Night Desk (0.6)
 *
 * The Night Desk is the one live board. Its Tonight tab reads the running
 * night from here (the beat, the pace, the alerts, who is short on the
 * spotlight) and its buttons call back for one-tap help, which is answered
 * on the Run tab (1.0).
 */

import { getNight, nightSession, nightSheet, dismissAlert, giveSpotlight, onNight } from './live-world.js'
import { spotlight, paceNow, paceLine, HELP_KINDS } from './live.js'
import { tablePcs } from './prep-world.js'
import { isConfigured } from './forge-bridge.js'
import { getRun, askRunner, onRunner } from './runner-world.js'
import { elapsed } from './runner.js'

// 1.0: the Tonight tab is gone. A night started the old way still reports here; otherwise the
// Session Runner's run does, and one-tap help is answered on the Run tab through Ask.
const HELP_ASK = {
  describe: 'Describe where the coterie is right now, to read aloud, then one detail they could notice and the pool.',
  ruling: 'Give me a ruling for what is happening right now: the dice pool, the Difficulty, and what a win, a critical, a messy critical and a failure each mean.',
  complication: 'Give me one complication right now that grows out of what is established and hits a character\'s Hunger, Humanity, Convictions or Touchstones.',
  improv: 'Improvise an SPC I need right now: name, what they are, one line of appearance, a voice, what they want from the coterie, a secret, and one line of dialogue.',
  offscript: 'The players have gone off script. How do the established people react, and how do I bring the night back to its stakes without forcing it?',
  pace: 'Pace check: what should I cut, compress or stretch to land the session on time, and one line to move the scene on now?',
  alert: 'This just happened at the table: {what}. What should I do with it right now?',
  spc: 'How does {spc} react right now? Two or three lines of their dialogue, then what they want out of this moment.'
}

function runnerState () {
  const r = getRun()
  if (!r) return null
  const scene = r.outline?.scenes?.find(s => s.id === r.scene)
  return {
    title: r.outline?.title ?? 'Tonight',
    beat: scene ? { id: scene.id, title: scene.title, stakes: scene.stakes, location: scene.place } : null,
    pace: { elapsed: elapsed(r), total: r.minutes, drift: 0, line: `${elapsed(r)} minutes in.` },
    alerts: [],
    spotlight: [],
    spcs: r.met.map(m => m.name),
    canHelp: isConfigured()
  }
}

function runnerHelp (open, kind, { spc = '', what = '' } = {}) {
  const r = getRun()
  const q = HELP_ASK[kind]
  if (!r || !q) return false
  const app = open({ tab: 'run' })
  if (!app) return false
  const question = q.replace('{spc}', spc || 'the SPC in front of them').replace('{what}', what || 'something') + (what && kind !== 'alert' ? ` (What just happened: ${what})` : '')
  app.askText = question
  app.work?.(game.i18n.localize('vtm-chronicle-costoryteller.Runner.Thinking'), signal => askRunner(r, question, { signal }))
  return true
}

/** `open` is openCoStoryteller, passed in to keep this file free of the window module. */
export function tonightApi (open) {
  return {
    /** null when no night is running, else what the Night Desk shows. */
    state () {
      const n = getNight()
      if (!n) return runnerState()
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
      return runnerHelp(open, kind, opts)
    },
    dismiss: dismissAlert,
    spotlight: giveSpotlight,
    openWindow: () => open({ tab: 'run' }),
    /** Called whenever the night changes (an alert, a beat, a note). Returns a function that stops listening. */
    onChange: fn => { const a = onNight(fn); const b = onRunner(fn); return () => { a(); b() } }
  }
}
