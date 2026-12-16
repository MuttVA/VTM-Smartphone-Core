// VtM Chronicle Suite — Stage: the window on everyone's screen.
// Where it sits: with Mind's Theater up, inside the Theater's stage, in front of the backdrop and behind the portraits
// (it zooms with the Theater's camera, like a screen in the room). Without the Theater, in its own layer just above the
// map and below Foundry's sidebar and menus. Either way it is a small movable 16:9 window; Bloom grows it to the centre
// and dims what is behind it, and the portraits stay in front.
// Every screen runs the same clock (store.js) and corrects itself a few times a second, so the cuts jump together.

import { MODULE_ID, show, serverNow, updateShow, closeShow, clockToggle, clockJumpCut, clockSet, rememberRect } from './store.js'
import { locate, segments, showTimeNow, readSource, clampRect, formatTime, DEFAULT_RECT, totalLength } from './cuts.js'
import { YouTubeStagePlayer, FileStagePlayer } from './players.js'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const TICK_MS = 250
const DRIFT_PLAYING = 0.8 // seconds off before a playing screen is put back in step
const DRIFT_PAUSED = 0.25
const DUCK_HOOK = `${MODULE_ID}.duck`

export class StageView {
  el = null
  layer = null
  player = null
  playerKey = ''
  loading = null
  error = ''
  preview = null // the GM's "just me" show; while set it replaces the shared show on the GM's screen
  localRect = null // a player who dragged their own copy
  hidden = false
  muted = localStorage.getItem(`${MODULE_ID}.muted`) === '1'
  needsClick = false
  ducked = false
  lastLoc = null
  #timer = null
  #drag = null

  get state () { return this.preview ?? show() }
  get isPreview () { return !!this.preview }
  get canSteer () { return game.user.isGM }
  get bloomed () { return !!this.state?.bloom || (!this.canSteer && !!this.localBloom) }

  start () {
    if (this.#timer) return
    this.#timer = setInterval(() => this.tick(), TICK_MS)
    Hooks.on('mindsTheater.activeChanged', () => this.refresh())
    this.refresh()
  }

  /* ---------------------------------------- where it lives */

  #theaterSlot () {
    const t = document.getElementById('minds-theater')
    if (!t?.classList.contains('mt-active')) return null
    const drift = t.querySelector('.mt-cam-drift')
    return drift && drift.querySelector(':scope > .mt-fg') ? drift : null
  }

  #ownLayer () {
    let layer = document.getElementById('vtm-stage-layer')
    if (!layer) {
      layer = document.createElement('div')
      layer.id = 'vtm-stage-layer'
      const board = document.getElementById('board')
      const z = parseInt(board ? getComputedStyle(board).zIndex : '', 10)
      layer.style.zIndex = String(Number.isFinite(z) ? z : 0)
      const theater = document.getElementById('minds-theater')
      const iface = document.getElementById('interface')
      if (theater) theater.after(layer)
      else if (board?.parentElement) board.after(layer)
      else if (iface?.parentElement) iface.parentElement.insertBefore(layer, iface)
      else document.body.appendChild(layer)
    }
    return layer
  }

  /** Puts the window in the right place. Moving a video in the page restarts it, so the player is rebuilt and re-synced. */
  #place () {
    const slot = this.#theaterSlot()
    const parent = slot ?? this.#ownLayer()
    if (this.el.parentElement === parent) return false
    if (slot) slot.insertBefore(this.el, slot.querySelector(':scope > .mt-fg'))
    else parent.appendChild(this.el)
    this.el.classList.toggle('vs-in-theater', !!slot)
    return true
  }

  /* ---------------------------------------- build */

  #build () {
    const el = document.createElement('div')
    el.className = 'vs-window'
    el.innerHTML = `
      <div class="vs-frame">
        <div class="vs-screen"><div class="vs-media"></div></div>
        <div class="vs-shield"></div>
        <div class="vs-tag"><span class="vs-tag-who"></span><span class="vs-tag-cut"></span></div>
        <div class="vs-progress"><i></i></div>
        <div class="vs-msg"></div>
        <button type="button" class="vs-sound" data-act="sound"><i class="fa-solid fa-volume-high"></i> Click for sound</button>
        <div class="vs-preview-badge"><i class="fa-solid fa-eye"></i> Preview, only you</div>
        <div class="vs-bar"></div>
        <div class="vs-resize" title="Drag to resize"></div>
      </div>`
    el.addEventListener('click', (ev) => this.#onClick(ev))
    el.addEventListener('dblclick', (ev) => { if (!ev.target.closest('button')) this.#act('bloom') })
    el.querySelector('.vs-shield').addEventListener('pointerdown', (ev) => this.#dragStart(ev, 'move'))
    el.querySelector('.vs-resize').addEventListener('pointerdown', (ev) => this.#dragStart(ev, 'size'))
    this.el = el
  }

  #barHTML () {
    const s = this.state
    const b = (act, icon, title, on = false) => `<button type="button" data-act="${act}" class="${on ? 'on' : ''}" title="${esc(title)}"><i class="fa-solid ${icon}"></i></button>`
    const segs = segments(s.cuts, this.player?.duration?.() ?? null)
    const multi = segs.length > 1
    const mine = [
      b('mute', this.muted ? 'fa-volume-xmark' : 'fa-volume-high', this.muted ? 'Sound on (just you)' : 'Mute (just you)', this.muted),
      b('hide', 'fa-eye-slash', 'Hide the Stage on my screen')
    ]
    if (!this.canSteer) return [b('bloom', this.localBloom ? 'fa-compress' : 'fa-expand', this.localBloom ? 'Shrink it back (just you)' : 'Bloom it (just you)', !!this.localBloom), ...mine].join('')
    return [
      multi ? b('prev', 'fa-backward-step', 'Previous cut') : '',
      b('toggle', s.play?.playing ? 'fa-pause' : 'fa-play', s.play?.playing ? 'Pause for everyone' : 'Play for everyone'),
      multi ? b('next', 'fa-forward-step', 'Next cut') : '',
      b('restart', 'fa-rotate-left', 'From the top'),
      '<span class="vs-sep"></span>',
      b('bloom', s.bloom ? 'fa-compress' : 'fa-expand', s.bloom ? 'Back to the background' : 'Bloom: bring it forward', !!s.bloom),
      b('tag', 'fa-tag', s.showTag === false ? 'Show the name tag' : 'Hide the name tag', s.showTag !== false),
      b('panel', 'fa-sliders', 'Open the Stage panel'),
      '<span class="vs-sep"></span>',
      ...mine,
      b('close', 'fa-xmark', this.isPreview ? 'End the preview' : 'Take it off the stage for everyone')
    ].join('')
  }

  /* ---------------------------------------- redraw from state */

  refresh () {
    const s = this.state
    if (!s?.active) return this.#teardown()
    if (!this.el) this.#build()
    const moved = this.#place()
    const key = `${s.id}|${s.src}`
    if (key !== this.playerKey || moved) this.#load(s, key)

    const el = this.el
    const rect = this.#rect(s)
    el.style.left = `${rect.x}%`
    el.style.top = `${rect.y}%`
    el.style.width = `${rect.w}%`
    el.classList.toggle('vs-bloom', this.bloomed)
    el.classList.toggle('vs-gm', this.canSteer)
    el.classList.toggle('vs-hidden', this.hidden)
    el.classList.toggle('vs-preview', this.isPreview)
    el.classList.toggle('vs-no-tag', s.showTag === false)
    el.classList.toggle('vs-needs-click', this.needsClick && !this.muted)
    el.classList.toggle('vs-has-msg', !!this.error)
    el.querySelector('.vs-msg').textContent = this.error
    el.querySelector('.vs-bar').innerHTML = this.#barHTML()
    const who = [s.performer?.name, s.title].filter(Boolean).join(' · ')
    el.querySelector('.vs-tag-who').textContent = who
    this.#hiddenChip()
    this.applyVolume()
    this.tick()
  }

  #rect (s) {
    const host = this.el?.parentElement?.getBoundingClientRect?.()
    const hostAspect = host?.width && host?.height ? host.width / host.height : 16 / 9
    return clampRect(this.localRect ?? s.rect ?? DEFAULT_RECT, 16 / 9, hostAspect)
  }

  async #load (s, key) {
    this.playerKey = key
    this.error = ''
    this.needsClick = false
    this.player?.destroy()
    this.player = null
    const src = readSource(s.src)
    const mount = this.el.querySelector('.vs-media')
    mount.innerHTML = ''
    if (!src) { this.error = 'This routine has no video, or the link could not be read.'; return }
    const onError = (msg) => { this.error = msg; this.refresh() }
    const p = src.kind === 'youtube' ? new YouTubeStagePlayer(mount, src.id, { onError }) : new FileStagePlayer(mount, src.src, { onError })
    const job = p.load().then(() => {
      if (this.playerKey !== key) { p.destroy(); return }
      this.player = p
      this.applyVolume()
      this.refresh()
    }).catch(err => { console.error(`${MODULE_ID} | could not load the video`, err); onError('The video could not be loaded.') })
    this.loading = job
  }

  #teardown () {
    this.player?.destroy()
    this.player = null
    this.playerKey = ''
    this.el?.remove()
    this.el = null
    this.error = ''
    this.needsClick = false
    this.localRect = null
    this.hidden = false
    this.localBloom = false
    this.lastLoc = null
    document.getElementById('vtm-stage-chip')?.remove()
    this.#duck(false)
  }

  /* ---------------------------------------- keep in step */

  tick () {
    const s = this.state
    if (this.el && s?.active && (this.#theaterSlot() ?? document.getElementById('vtm-stage-layer')) !== this.el.parentElement) return this.refresh()
    const p = this.player
    if (!s?.active || !p || !this.el) return this.#duck(false)
    const now = serverNow()
    const duration = p.duration()
    const t = showTimeNow(s.play, now)
    const loc = locate(t, s.cuts, { duration, loop: s.loop })
    const waiting = s.play?.playing && now < Number(s.play.at) // the lead-in
    const shouldPlay = !!s.play?.playing && !loc.ended && !waiting && !this.hidden
    const cur = p.time()
    const cutChanged = this.lastLoc && this.lastLoc.index !== loc.index
    if (shouldPlay) {
      if (cutChanged || Math.abs(cur - loc.real) > DRIFT_PLAYING) p.seek(loc.real)
      if (p.paused() && !this._starting) this.#startPlaying()
    } else {
      if (!p.paused()) p.pause()
      if (Math.abs(cur - loc.real) > DRIFT_PAUSED) p.seek(loc.real)
    }
    this.lastLoc = loc

    const segs = segments(s.cuts, duration)
    const seg = segs[loc.index]
    const label = segs.length > 1 ? `Cut ${loc.index + 1}/${segs.length}${seg?.label ? ` · ${seg.label}` : ''}` : (seg?.label ?? '')
    const total = totalLength(s.cuts, duration)
    const cutEl = this.el.querySelector('.vs-tag-cut')
    const text = [label, Number.isFinite(total) ? `${formatTime(Math.min(t, total))} / ${formatTime(total)}` : ''].filter(Boolean).join('  ')
    if (cutEl.textContent !== text) cutEl.textContent = text
    const bar = this.el.querySelector('.vs-progress > i')
    bar.style.width = Number.isFinite(total) && total > 0 ? `${Math.min(100, (Math.min(t, total) / total) * 100)}%` : '0%'
    this.el.classList.toggle('vs-ended', loc.ended)
    this.#duck(shouldPlay && s.duck !== false && !this.muted && !this.isPreview)
    Hooks.callAll(`${MODULE_ID}.tick`, { show: s, time: t, loc, real: cur, preview: this.isPreview })
  }

  /** Start with sound if the browser lets us; if not, start muted and offer "Click for sound". */
  async #startPlaying () {
    const p = this.player
    this._starting = true
    try {
      this.applyVolume()
      const ok = await p.play()
      if (!ok && !this.muted) {
        p.setMuted(true)
        await p.play()
        this.needsClick = true
        this.el?.classList.add('vs-needs-click')
      }
    } finally { this._starting = false }
  }

  applyVolume () {
    const p = this.player
    if (!p) return
    const mine = Number(game.settings.get(MODULE_ID, 'volume') ?? 80)
    const level = Number(this.state?.volume ?? 100)
    p.setVolume(mine * level / 100)
    if (!this.needsClick) p.setMuted(this.muted || mine === 0)
  }

  /** Lowers the Jukebox on this screen while the routine plays (Ambiance listens for this hook). */
  #duck (on) {
    if (on === this.ducked) return
    this.ducked = on
    const depth = on ? Math.max(0, Math.min(1, Number(game.settings.get(MODULE_ID, 'duckDepth') ?? 20) / 100)) : 1
    Hooks.callAll(DUCK_HOOK, depth)
  }

  /* ---------------------------------------- buttons */

  #onClick (ev) {
    const btn = ev.target.closest('button[data-act]')
    if (!btn) return
    ev.preventDefault()
    ev.stopPropagation()
    this.#act(btn.dataset.act)
  }

  /** The GM's buttons change the shared show (or the preview); the "just me" buttons change only this screen. */
  async steer (fn) {
    if (this.preview) { fn(this.preview); this.refresh(); return }
    if (!this.canSteer) return
    await updateShow(fn)
  }

  async #act (act) {
    const s = this.state
    const dur = this.player?.duration() ?? null
    switch (act) {
      case 'sound':
        this.needsClick = false
        this.player?.setMuted(false)
        this.applyVolume()
        return this.refresh()
      case 'mute':
        this.muted = !this.muted
        localStorage.setItem(`${MODULE_ID}.muted`, this.muted ? '1' : '0')
        if (!this.muted) this.needsClick = false
        return this.refresh()
      case 'hide':
        this.hidden = true
        return this.refresh()
      case 'show':
        this.hidden = false
        return this.refresh()
      case 'panel':
        return game.modules.get(MODULE_ID)?.api?.open?.()
    }
    if (!this.canSteer) {
      if (act === 'bloom') { this.localBloom = !this.localBloom; this.refresh() }
      return
    }
    switch (act) {
      case 'toggle': return this.steer(x => clockToggle(x))
      case 'restart': return this.steer(x => clockSet(x, 0))
      case 'prev': return this.steer(x => clockJumpCut(x, Math.max(0, (this.lastLoc?.index ?? 0) - 1), dur))
      case 'next': return this.steer(x => clockJumpCut(x, Math.min(segments(s.cuts, dur).length - 1, (this.lastLoc?.index ?? 0) + 1), dur))
      case 'bloom': return this.steer(x => { x.bloom = !x.bloom })
      case 'tag': return this.steer(x => { x.showTag = x.showTag === false })
      case 'close':
        if (this.preview) { this.preview = null; return this.refresh() }
        return closeShow()
    }
  }

  /** A small chip so a player who hid the Stage can bring it back. */
  #hiddenChip () {
    let chip = document.getElementById('vtm-stage-chip')
    if (!this.hidden) { chip?.remove(); return }
    if (chip) return
    chip = document.createElement('button')
    chip.id = 'vtm-stage-chip'
    chip.type = 'button'
    chip.innerHTML = '<i class="fa-solid fa-masks-theater"></i> Show the Stage'
    chip.addEventListener('click', () => this.#act('show'))
    document.body.appendChild(chip)
  }

  /* ---------------------------------------- move and resize */

  #dragStart (ev, mode) {
    if (ev.button !== 0 || this.bloomed) return
    ev.preventDefault()
    ev.stopPropagation()
    const host = this.el.parentElement.getBoundingClientRect()
    const start = this.#rect(this.state)
    this.#drag = { mode, x: ev.clientX, y: ev.clientY, host, start, moved: false }
    const move = (e) => {
      const d = this.#drag
      if (!d) return
      const dx = ((e.clientX - d.x) / d.host.width) * 100
      const dy = ((e.clientY - d.y) / d.host.height) * 100
      if (Math.abs(dx) + Math.abs(dy) > 0.3) d.moved = true
      const r = d.mode === 'move' ? { x: d.start.x + dx, y: d.start.y + dy, w: d.start.w } : { x: d.start.x, y: d.start.y, w: d.start.w + dx }
      const out = clampRect(r, 16 / 9, d.host.width / d.host.height)
      this.el.style.left = `${out.x}%`
      this.el.style.top = `${out.y}%`
      this.el.style.width = `${out.w}%`
      d.last = out
    }
    const up = async () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      const d = this.#drag
      this.#drag = null
      if (!d?.moved || !d.last) return
      const r = { x: +d.last.x.toFixed(2), y: +d.last.y.toFixed(2), w: +d.last.w.toFixed(2) }
      if (this.preview) { this.preview.rect = r; rememberRect(r); return }
      if (this.canSteer) { this.localRect = null; rememberRect(r); await updateShow(x => { x.rect = r }) } else this.localRect = r
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
}

export const stage = new StageView()
