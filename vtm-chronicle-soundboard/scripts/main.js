// VtM Chronicle Suite — Soundboard. The GM's pads of sound effects and short loops for the table: sirens on the Strip, a whisper only one
// player hears, glass breaking, a dread sting. Music stays in the Jukebox; this is everything between the songs. Auto cues let pads fire
// by themselves from the Chronicle Wire (a Messy Critical, an SOS, dawn). See README.md.

import { MODULE_ID, applyClientVolume, stopAllLocal } from './audio.js'
import { SOCKET, onSocket, reconcileLoops, seed, playPad, stopPad, stopAll, board } from './board.js'
import { installCues } from './cues.js'
import { openBoard, toggleBoard, boardApp } from './board-app.js'

const CORE_ID = 'vtm-chronicle-core'

Hooks.once('init', () => {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, { config: false, ...data })
  game.settings.register(MODULE_ID, 'volume', {
    name: 'Soundboard volume',
    hint: 'How loud the GM\'s Soundboard pads play on your screen. Each player sets their own. 0 turns them off for you.',
    scope: 'client', config: true, type: Number, range: { min: 0, max: 100, step: 5 }, default: 80,
    onChange: () => applyClientVolume()
  })
  game.settings.register(MODULE_ID, 'cuesOn', {
    name: 'Soundboard auto cues',
    hint: 'Pads fire by themselves when something happens in the suite (a Messy Critical, an SOS, dawn). Pick which in the Soundboard\'s Auto cues tab.',
    scope: 'world', config: true, type: Boolean, default: true,
    onChange: () => boardApp()?.render()
  })
  reg('board', { scope: 'world', type: Object, default: { cats: [], pads: [] }, onChange: () => boardApp()?.render() })
  reg('loops', { scope: 'world', type: Object, default: {}, onChange: () => { reconcileLoops(); boardApp()?.render() } })
  reg('cues', { scope: 'world', type: Object, default: {}, onChange: () => boardApp()?.render() })
  reg('seeded', { scope: 'world', type: Boolean, default: false })
  reg('tab', { scope: 'client', type: String, default: '' })
  reg('target', { scope: 'client', type: Object, default: { mode: 'all', users: [] } })

  // Alt+1…9 fire the first nine pads of the tab the board last showed, Alt+0 stops everything, Alt+S opens the board.
  // All rebindable under Configure Controls. Alt keeps them clear of Foundry's own 1-0 macro hotbar.
  const kb = (key, name, code, onDown) => game.keybindings.register(MODULE_ID, key, {
    name, editable: [{ key: code, modifiers: ['Alt'] }], restricted: true, precedence: CONST.KEYBINDING_PRECEDENCE.PRIORITY,
    onDown: () => { onDown(); return true }
  })
  kb('open', 'Open or close the Soundboard', 'KeyS', () => toggleBoard())
  kb('stopAll', 'Soundboard: stop every sound', 'Digit0', () => stopAll())
  for (let i = 1; i <= 9; i++) {
    kb(`pad${i}`, `Soundboard: pad ${i} of the current tab`, `Digit${i}`, () => {
      const app = boardApp()
      const b = board()
      const tab = app?.tab ?? game.settings.get(MODULE_ID, 'tab') ?? b.cats[0]?.id
      const pad = b.pads.filter(p => p.cat === tab)[i - 1]
      if (pad) playPad(pad.id, { users: app?.audience() ?? null })
    })
  }
})

Hooks.once('ready', async () => {
  game.socket.on(SOCKET, onSocket)
  game.modules.get(MODULE_ID).api = {
    open: openBoard,
    toggle: toggleBoard,
    /** Fire a pad by id or by name, for macros. `users`: null = everyone, [] = GM only, or user ids. */
    play: (idOrName, opts) => {
      const p = board().pads.find(x => x.id === idOrName) ?? board().pads.find(x => x.name.toLowerCase() === String(idOrName).toLowerCase())
      return p ? playPad(p.id, opts) : ui.notifications.warn(`Soundboard: no pad called "${idOrName}".`)
    },
    stop: stopPad,
    stopAll,
    pads: () => board().pads
  }
  game.modules.get(CORE_ID)?.api?.registerModule?.(MODULE_ID, { title: 'Soundboard' })
  installCues()
  if (game.user.isGM) await seed().catch(err => console.error(`${MODULE_ID} | could not lay out the starter kit`, err))
  reconcileLoops()
  console.log(`${MODULE_ID} | Ready`)
})

// The board's button sits in its own row under the Playlists tab header, next to where the music lives.
Hooks.on('renderPlaylistDirectory', (dir, html) => {
  if (!game.user.isGM) return
  const root = html instanceof HTMLElement ? html : html?.[0]
  if (!root || root.querySelector('.vtm-soundboard-row')) return
  const header = root.querySelector('.directory-header')
  if (!header) return
  const row = document.createElement('div')
  row.className = 'vtm-soundboard-row'
  row.innerHTML = '<button type="button" class="vtm-soundboard-open"><i class="fa-solid fa-sliders"></i> Soundboard</button>'
  row.querySelector('button').addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); openBoard() })
  header.after(row)
})

// Leaving the world (or reloading) shouldn't leave a loop ringing in a dead tab.
window.addEventListener('beforeunload', () => stopAllLocal(0))
