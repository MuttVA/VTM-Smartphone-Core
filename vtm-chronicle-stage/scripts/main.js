// VtM Chronicle Suite — Stage. A background video window for performances: a dancer's routine or a singer's song plays in a
// small movable window on every screen at once, in front of the scene and behind the portraits, and only the parts you
// marked (the cuts) play. Bloom brings it forward. See README.md.

import { MODULE_ID, registerSettings, show, library, startRoutine, closeShow, updateShow, onStoreChange, clockToggle } from './store.js'
import { stage } from './view.js'
import { openStage } from './app.js'

Hooks.once('init', () => {
  registerSettings()
  game.keybindings.register(MODULE_ID, 'open', {
    name: 'Open the Stage panel',
    editable: [{ key: 'KeyV', modifiers: ['Alt'] }],
    restricted: true,
    onDown: () => { openStage(); return true }
  })
  game.keybindings.register(MODULE_ID, 'bloom', {
    name: 'Stage: bloom it up or send it back',
    editable: [{ key: 'KeyB', modifiers: ['Alt'] }],
    restricted: true,
    onDown: () => { updateShow(x => { x.bloom = !x.bloom }); return true }
  })
})

Hooks.once('ready', () => {
  onStoreChange((what) => { if (what === 'show') stage.refresh(); if (what === 'volume') stage.applyVolume() })
  stage.start()
  const find = (idOrName) => library().find(x => x.id === idOrName) ?? library().find(x => x.title.toLowerCase() === String(idOrName).toLowerCase())
  game.modules.get(MODULE_ID).api = {
    open: openStage,
    /** Put a saved routine on stage by id or name (for macros). */
    play: (idOrName) => { const r = find(idOrName); return r ? startRoutine(r) : ui.notifications.warn(`Stage: no routine called "${idOrName}".`) },
    /** Put any video on stage without saving it: { src, title, cuts: [{ start, end, label }], performerId } */
    playVideo: (r) => startRoutine({ id: null, ...r }),
    toggle: () => updateShow(x => clockToggle(x)),
    bloom: (on) => updateShow(x => { x.bloom = on == null ? !x.bloom : !!on }),
    stop: closeShow,
    show,
    routines: library,
    view: stage
  }
  game.modules.get('vtm-chronicle-core')?.api?.registerModule?.(MODULE_ID, { title: 'Stage' })
  console.log(`${MODULE_ID} | Ready`)
})

// The panel's button sits in its own row under the Playlists tab header, beside the music (like the Soundboard's).
Hooks.on('renderPlaylistDirectory', (dir, html) => {
  if (!game.user.isGM) return
  const root = html instanceof HTMLElement ? html : html?.[0]
  if (!root || root.querySelector('.vtm-stage-row')) return
  const header = root.querySelector('.directory-header')
  if (!header) return
  const row = document.createElement('div')
  row.className = 'vtm-stage-row'
  row.innerHTML = '<button type="button" class="vtm-stage-open"><i class="fa-solid fa-masks-theater"></i> Stage</button>'
  row.querySelector('button').addEventListener('click', ev => { ev.preventDefault(); ev.stopPropagation(); openStage() })
  const after = root.querySelector('.vtm-soundboard-row') ?? header
  after.after(row)
})

// "/stage" opens the panel, "/stage off" takes the show down, "/stage bloom" toggles bloom.
Hooks.on('chatMessage', (log, message) => {
  const m = String(message ?? '').trim().match(/^\/stage\b\s*(.*)$/i)
  if (!m || !game.user.isGM) return
  const arg = m[1].toLowerCase()
  if (arg === 'off' || arg === 'stop') closeShow()
  else if (arg === 'bloom') updateShow(x => { x.bloom = !x.bloom })
  else openStage()
  return false
})
