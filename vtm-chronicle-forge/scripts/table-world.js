/**
 * VtM Chronicle Suite — Forge: reading the table from Foundry
 *
 * One snapshot of what is happening now, for table.js to put into words. Every
 * source is optional: a module that isn't there (or fails) just leaves its
 * part out. Read on the GM's client only; nothing is written.
 */

import { MODULE_ID } from './ai.js'
import { presentNames } from './cast-world.js'
import { damageLine, chatLine, TABLE_DEFAULTS } from './table.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const PC_TYPES = ['vampire', 'ghoul', 'mortal', 'hunter', 'werewolf']
const mod = id => (game.modules.get(id)?.active ? game.modules.get(id) : null)
const safe = (fn, fallback = null) => { try { return fn() } catch (err) { console.warn(`${MODULE_ID} | table`, err); return fallback } }
const plain = html => String(html ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

const hourLabel = date => {
  const h = date.getHours() + date.getMinutes() / 60
  if (h >= 5 && h < 7) return 'dawn'
  if (h >= 7 && h < 17) return 'daytime (Kindred sleep)'
  if (h >= 17 && h < 19) return 'dusk'
  if (h >= 19 && h < 23) return 'night'
  return 'deep night'
}

/** The players' characters as they stand. */
export function partyNow () {
  return chronicleActors().filter(a => a.hasPlayerOwner && PC_TYPES.includes(a.type)).map(a => {
    const s = a.system ?? {}
    const owner = game.users.find(u => !u.isGM && a.testUserPermission?.(u, 'OWNER'))?.name ?? ''
    return {
      name: a.name,
      owner,
      clan: a.items.find(i => i.type === 'clan')?.name ?? '',
      kind: a.type,
      hunger: ['vampire', 'ghoul'].includes(a.type) && s.hunger ? Number(s.hunger.value) || 0 : null,
      health: s.health,
      willpower: s.willpower,
      humanity: s.humanity ? Number(s.humanity.value) : null,
      stains: s.humanity ? Number(s.humanity.stains) || 0 : 0,
      potency: Number(s.blood?.potency) || 0
    }
  })
}

/**
 * The table now. `coterieId`: the coterie chosen in the Co-GM tab (for its Masquerade heat). `sessionJournalId`: the session
 * the Session tab is running (for tonight's live log).
 */
export function tableSnapshot ({ coterieId = '', sessionJournalId = '', parts = TABLE_DEFAULTS } = {}) {
  const s = {}
  const cal = mod('vtm-chronicle-phone-calendar')?.api
  const now = safe(() => cal?.getCurrentDate?.())
  if (now) {
    s.date = safe(() => cal.formatDateFull(now), now.toDateString())
    s.hour = `${safe(() => cal.formatTime(now), '')} (${hourLabel(now)})`.trim()
  }
  const weather = safe(() => mod('vtm-chronicle-phone-weather')?.api?.getWeatherDisplay?.())
  if (weather) s.weather = `${weather.condition}, ${weather.temp}°`
  const moodId = safe(() => (mod('vtm-chronicle-ambiance') ? game.settings.get('vtm-chronicle-ambiance', 'currentMood') : ''), '')
  if (moodId) s.mood = safe(() => mod('vtm-chronicle-ambiance').api.getPresets().find(p => p.id === moodId)?.name, '') || ''
  const scene = globalThis.canvas?.scene
  if (scene) {
    s.scene = scene.navName || scene.name
    s.sceneNote = safe(() => plain(scene.journal?.pages?.contents?.[0]?.text?.content), '')
  }
  s.present = safe(() => presentNames(), [])
  const theater = safe(() => (mod('minds-theater') ? game.settings.get('minds-theater', 'state') : null))
  if (theater?.active) {
    const shown = (theater.fg ?? []).filter(f => f.state === 'shown' && f.name)
    s.stage = {
      active: true,
      backdrop: theater.bg?.name ?? '',
      shown: shown.map(f => f.name),
      spotlight: shown.find(f => f.id === theater.focusId)?.name ?? '',
      caption: theater.caption?.show ? theater.caption.text : '',
      title: theater.transition?.title ?? ''
    }
  }
  if (coterieId) {
    const c = safe(() => game.coteries?.getCoterie?.(coterieId))
    const d = c ? safe(() => game.coteries.getDomain(coterieId)) : null
    if (d) s.heat = { coterie: c.name, value: Number(d.heat) || 0, notes: d.heatNotes ?? '', threats: (d.threats ?? []).filter(t => t.status !== 'Resolved') }
  }
  if (parts.coterie !== false) s.party = safe(() => partyNow(), [])
  const combat = game.combat
  if (parts.combat !== false && combat?.started) {
    s.combat = {
      round: combat.round,
      turn: combat.combatant?.name ?? '',
      order: combat.turns.map(t => ({ name: t.name, defeated: !!t.isDefeated, health: t.actor ? damageLine('Health', t.actor.system?.health) : '' }))
    }
  }
  if (parts.chat !== false) {
    s.chat = safe(() => game.messages.contents.slice(-(parts.chatLines || 8)).map(m => chatLine({
      alias: m.speaker?.alias ?? m.author?.name ?? '',
      content: m.content,
      flavor: m.flavor,
      rolls: (m.rolls ?? []).map(r => ({ formula: r.formula, total: r.total }))
    })).filter(m => m.text || m.roll), [])
  }
  if (parts.session !== false && sessionJournalId) {
    const log = safe(() => game.journal.get(sessionJournalId)?.getFlag(MODULE_ID, 'liveLog'), null) ?? []
    s.tonight = log.map(e => e.text).filter(Boolean)
  }
  return s
}
