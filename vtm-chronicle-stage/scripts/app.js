// VtM Chronicle Suite — Stage: the GM's panel. Saved routines (a video plus the cuts that hold the choreography), an editor
// with a "just me" preview to find the timestamps (Mark in / Mark out), and the controls for whatever is on stage now.
// Plain ApplicationV2 with hand-built HTML, in the suite's Chronicle UI glass.

import { MODULE_ID, show, library, upsertRoutine, deleteRoutine, startRoutine, closeShow, updateShow, showFromRoutine, onStoreChange, randomId, serverNow, clockToggle, clockSet, clockJumpCut } from './store.js'
import { parseCuts, cutsToText, formatTime, segments, totalLength, readSource, parseTime, showTimeNow } from './cuts.js'
import { stage } from './view.js'

const { ApplicationV2 } = foundry.applications.api
const FilePicker = () => foundry.applications.apps?.FilePicker?.implementation ?? globalThis.FilePicker
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

const blankDraft = () => ({ id: null, title: '', performerId: '', performerName: '', src: '', cutsText: '', loop: false, duck: true, volume: 100 })
const toDraft = (r) => ({ ...blankDraft(), ...r, cutsText: cutsToText(r.cuts) })

let app = null

export class StageApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: 'vtm-chronicle-stage',
    classes: ['vtmc-window', 'vtm-stage-app'],
    window: { title: 'Stage', icon: 'fa-solid fa-masks-theater', resizable: true },
    position: { width: 820, height: 640 }
  }

  draft = null
  #off = null
  #tickHook = null

  async _prepareContext () { return {} }
  async _renderHTML () { return this.#html() }

  _replaceHTML (result, content) {
    const scroll = content.querySelector('.st-lib')?.scrollTop ?? 0
    content.innerHTML = result
    const lib = content.querySelector('.st-lib')
    if (lib) lib.scrollTop = scroll
    this.#wire(content.querySelector('.st-root'))
  }

  _onRender () {
    this.#off ??= onStoreChange(() => this.render())
    this.#tickHook ??= Hooks.on(`${MODULE_ID}.tick`, (info) => this.#onTick(info))
  }

  _onClose (opts) {
    this.#off?.(); this.#off = null
    if (this.#tickHook != null) Hooks.off(`${MODULE_ID}.tick`, this.#tickHook)
    this.#tickHook = null
    super._onClose?.(opts)
  }

  /* ---------------------------------------- html */

  #html () {
    return `<div class="st-root">
      <section class="st-lib">
        <header class="st-head"><h3>Routines</h3><button type="button" data-act="new"><i class="fa-solid fa-plus"></i> New routine</button></header>
        ${this.#libHTML()}
      </section>
      <section class="st-side">${this.draft ? this.#editorHTML() : this.#nowHTML()}</section>
    </div>`
  }

  #performer (r) {
    const a = r.performerId ? game.actors?.get(r.performerId) : null
    return a ? { name: a.name, img: a.img } : { name: r.performerName || '', img: null }
  }

  #libHTML () {
    const items = library()
    if (!items.length) return '<p class="st-empty">No routines yet. Press <b>New routine</b>, paste a YouTube link or pick a video file, and type the timestamps of the parts you want.</p>'
    const live = show()
    return `<ul class="st-cards">${items.map(r => {
      const who = this.#performer(r)
      const segs = r.cuts?.length ?? 0
      const src = readSource(r.src)
      const onNow = live?.active && live.routineId === r.id
      return `<li class="st-card ${onNow ? 'on' : ''}" data-id="${esc(r.id)}">
        <div class="st-face">${who.img ? `<img src="${esc(who.img)}" alt="">` : '<i class="fa-solid fa-masks-theater"></i>'}</div>
        <div class="st-meta">
          <div class="st-title">${esc(r.title || 'Untitled')}</div>
          <div class="st-sub">${esc(who.name || 'No performer')} · ${src?.kind === 'youtube' ? '<i class="fa-brands fa-youtube"></i> YouTube' : '<i class="fa-solid fa-film"></i> File'} · ${segs ? `${segs} cut${segs > 1 ? 's' : ''}` : 'whole video'}</div>
        </div>
        <div class="st-card-btns">
          <button type="button" class="st-go" data-act="play" title="Put it on stage for everyone"><i class="fa-solid fa-play"></i></button>
          <button type="button" data-act="edit" title="Edit"><i class="fa-solid fa-pen"></i></button>
        </div>
      </li>`
    }).join('')}</ul>`
  }

  #nowHTML () {
    const s = show()
    if (!s?.active) {
      return `<div class="st-now st-now-off"><i class="fa-solid fa-masks-theater"></i><p>Nothing on stage.</p>
        <p class="st-hint">Press <i class="fa-solid fa-play"></i> on a routine. It opens as a small window behind the portraits, in front of the scene, and plays in step on every screen. Drag it to move it, drag its corner to resize it, and double-click it (or press <i class="fa-solid fa-expand"></i>) to bloom it up.</p></div>`
    }
    const dur = stage.player?.duration?.() ?? null
    const segs = segments(s.cuts, dur)
    const cur = stage.lastLoc?.index ?? 0
    return `<div class="st-now">
      <h3>${esc(s.title)}</h3>
      <div class="st-sub">${esc(s.performer?.name ?? '')}</div>
      <div class="st-controls">
        <button type="button" data-act="toggle"><i class="fa-solid ${s.play?.playing ? 'fa-pause' : 'fa-play'}"></i> ${s.play?.playing ? 'Pause' : 'Play'}</button>
        <button type="button" data-act="restart"><i class="fa-solid fa-rotate-left"></i> From the top</button>
        <button type="button" data-act="bloom" class="${s.bloom ? 'on' : ''}"><i class="fa-solid ${s.bloom ? 'fa-compress' : 'fa-expand'}"></i> ${s.bloom ? 'Back to background' : 'Bloom'}</button>
        <button type="button" data-act="stop" class="st-danger"><i class="fa-solid fa-xmark"></i> Off stage</button>
      </div>
      <div class="st-clock"><span class="st-time">--:--</span></div>
      ${segs.length > 1 || segs[0]?.label ? `<ol class="st-cutlist">${segs.map((g, i) => `<li class="${i === cur ? 'cur' : ''}" data-cut="${i}"><button type="button" data-act="jump" data-cut="${i}"><span>${formatTime(g.start)}–${g.end == null ? 'end' : formatTime(g.end)}</span> ${esc(g.label || `Cut ${i + 1}`)}</button></li>`).join('')}</ol>` : ''}
      <label class="st-check"><input type="checkbox" data-now="loop" ${s.loop ? 'checked' : ''}> Loop the cuts</label>
      <label class="st-check"><input type="checkbox" data-now="duck" ${s.duck !== false ? 'checked' : ''}> Lower the Jukebox while it plays</label>
    </div>`
  }

  #editorHTML () {
    const d = this.draft
    const actors = chronicleActors().slice().sort((a, b) => (a.hasPlayerOwner === b.hasPlayerOwner ? a.name.localeCompare(b.name) : a.hasPlayerOwner ? -1 : 1))
    const parsed = parseCuts(d.cutsText)
    const dur = stage.isPreview ? stage.player?.duration?.() ?? null : null
    const total = totalLength(parsed.cuts, dur)
    const summary = parsed.bad.length
      ? `<span class="st-bad">Could not read: ${parsed.bad.map(esc).join(', ')}</span>`
      : parsed.cuts.length ? `${parsed.cuts.length} cut${parsed.cuts.length > 1 ? 's' : ''}${Number.isFinite(total) ? `, ${formatTime(total)} in all` : ''}` : 'No cuts: the whole video plays.'
    const previewing = stage.isPreview
    return `<form class="st-edit" autocomplete="off">
      <h3>${d.id ? 'Edit routine' : 'New routine'}</h3>
      <label>Name<input type="text" name="title" value="${esc(d.title)}" placeholder="Velvet, main stage set"></label>
      <label>Performer<select name="performerId">
        <option value="">Someone not on the sheet list</option>
        ${actors.map(a => `<option value="${a.id}" ${a.id === d.performerId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
      </select></label>
      ${d.performerId ? '' : `<label>Name on the tag<input type="text" name="performerName" value="${esc(d.performerName)}" placeholder="Optional"></label>`}
      <label>Video<div class="st-row"><input type="text" name="src" value="${esc(d.src)}" placeholder="YouTube link, or a video file in Foundry"><button type="button" data-act="browse" title="Pick a video file"><i class="fa-solid fa-folder-open"></i></button></div></label>
      <label>Cuts <span class="st-hint">one per line: <code>1:12-2:40 Floor work</code>. Leave empty for the whole video.</span>
        <textarea name="cutsText" rows="5" placeholder="1:12-2:40 Pole intro&#10;3:05-3:50 Floor work&#10;4:30-5:10 Finale">${esc(d.cutsText)}</textarea></label>
      <div class="st-summary">${summary}</div>
      <div class="st-preview-box ${previewing ? 'on' : ''}">
        <div class="st-row">
          <button type="button" data-act="preview-whole"><i class="fa-solid fa-eye"></i> Preview the whole video</button>
          <button type="button" data-act="preview-cuts"><i class="fa-solid fa-scissors"></i> Preview the cuts</button>
          ${previewing ? '<button type="button" data-act="preview-end"><i class="fa-solid fa-xmark"></i> End preview</button>' : ''}
        </div>
        ${previewing ? `<div class="st-scrub">
          <button type="button" data-act="ptoggle" title="Play or pause the preview"><i class="fa-solid ${stage.preview?.play?.playing ? 'fa-pause' : 'fa-play'}"></i></button>
          <button type="button" data-act="back10" title="Back 10 seconds">−10s</button>
          <input type="range" class="st-pos" min="0" max="${Math.ceil(dur ?? 600)}" step="0.5" value="0">
          <button type="button" data-act="fwd10" title="Forward 10 seconds">+10s</button>
          <span class="st-time">--:--</span>
        </div>
        <div class="st-row">
          <button type="button" data-act="mark-in"><i class="fa-solid fa-right-to-bracket"></i> Mark in</button>
          <button type="button" data-act="mark-out"><i class="fa-solid fa-right-from-bracket"></i> Mark out</button>
          <span class="st-hint">Adds the current spot to the cuts.</span>
        </div>` : '<p class="st-hint">The preview plays in the Stage window on your screen only, so you can find the timestamps.</p>'}
      </div>
      <div class="st-opts">
        <label class="st-check"><input type="checkbox" name="loop" ${d.loop ? 'checked' : ''}> Loop the cuts</label>
        <label class="st-check"><input type="checkbox" name="duck" ${d.duck !== false ? 'checked' : ''}> Lower the Jukebox while it plays</label>
        <label class="st-vol">Volume <input type="range" name="volume" min="0" max="100" step="5" value="${Number(d.volume ?? 100)}"></label>
      </div>
      <footer class="st-foot">
        ${d.id ? '<button type="button" data-act="delete" class="st-danger"><i class="fa-solid fa-trash"></i></button>' : ''}
        <span class="st-grow"></span>
        <button type="button" data-act="cancel">Cancel</button>
        <button type="button" data-act="save"><i class="fa-solid fa-floppy-disk"></i> Save</button>
        <button type="button" data-act="save-play" class="st-go"><i class="fa-solid fa-play"></i> Save and put on stage</button>
      </footer>
    </form>`
  }

  /* ---------------------------------------- wiring */

  #wire (root) {
    if (!root) return
    root.addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-act]')
      if (!btn) return
      ev.preventDefault()
      this.#act(btn.dataset.act, btn)
    })
    const form = root.querySelector('.st-edit')
    if (form) {
      form.addEventListener('input', (ev) => this.#readForm(form, ev))
      form.addEventListener('change', (ev) => { this.#readForm(form, ev); if (ev.target.name === 'performerId') this.render() })
      form.addEventListener('submit', (ev) => ev.preventDefault())
      const pos = form.querySelector('.st-pos')
      pos?.addEventListener('input', () => { this.scrubbing = true })
      pos?.addEventListener('change', () => { this.scrubbing = false; this.#previewSeekReal(Number(pos.value)) })
    }
    for (const box of root.querySelectorAll('input[data-now]')) {
      box.addEventListener('change', () => updateShow(x => { x[box.dataset.now] = box.checked }))
    }
  }

  #readForm (form, ev) {
    const d = this.draft
    if (!d) return
    const f = new FormData(form)
    d.title = String(f.get('title') ?? '')
    d.performerId = String(f.get('performerId') ?? '')
    if (form.querySelector('[name="performerName"]')) d.performerName = String(f.get('performerName') ?? '')
    d.src = String(f.get('src') ?? '').trim()
    d.cutsText = String(f.get('cutsText') ?? '')
    d.loop = !!f.get('loop')
    d.duck = !!f.get('duck')
    d.volume = Number(f.get('volume') ?? 100)
    if (ev?.target?.name === 'cutsText') {
      const el = form.querySelector('.st-summary')
      const parsed = parseCuts(d.cutsText)
      if (el) el.innerHTML = parsed.bad.length ? `<span class="st-bad">Could not read: ${parsed.bad.map(esc).join(', ')}</span>` : parsed.cuts.length ? `${parsed.cuts.length} cut${parsed.cuts.length > 1 ? 's' : ''}` : 'No cuts: the whole video plays.'
    }
    if (stage.isPreview && ev?.target?.name === 'volume') { stage.preview.volume = d.volume; stage.applyVolume() }
  }

  /** The draft as a routine to save. */
  #routine () {
    const d = this.draft
    const parsed = parseCuts(d.cutsText)
    return {
      id: d.id ?? randomId(),
      title: d.title.trim() || 'Performance',
      performerId: d.performerId || null,
      performerName: d.performerId ? '' : d.performerName.trim(),
      src: d.src,
      cuts: parsed.cuts,
      loop: d.loop,
      duck: d.duck,
      volume: d.volume
    }
  }

  async #save () {
    const d = this.draft
    if (!d.src) { ui.notifications.warn('Stage: add a YouTube link or a video file first.'); return null }
    if (!readSource(d.src)) { ui.notifications.warn('Stage: that link could not be read as a YouTube video or a file.'); return null }
    const bad = parseCuts(d.cutsText).bad
    if (bad.length) { ui.notifications.warn(`Stage: could not read these cuts: ${bad.join(', ')}. Write them like 1:12-2:40.`); return null }
    const r = this.#routine()
    await upsertRoutine(r)
    return r
  }

  async #act (act, btn) {
    const card = btn.closest('.st-card')
    const r = card ? library().find(x => x.id === card.dataset.id) : null
    switch (act) {
      case 'new': this.draft = blankDraft(); return this.render()
      case 'edit': this.draft = toDraft(r); return this.render()
      case 'play': return startRoutine(r)
      case 'cancel': this.#endPreview(); this.draft = null; return this.render()
      case 'save': if (await this.#save()) { this.#endPreview(); this.draft = null; this.render() } return
      case 'save-play': { const saved = await this.#save(); if (saved) { this.#endPreview(); this.draft = null; await startRoutine(saved); this.render() } return }
      case 'delete': {
        const yes = await foundry.applications.api.DialogV2.confirm({ window: { title: 'Delete routine' }, content: `<p>Delete <b>${esc(this.draft.title || 'this routine')}</b>? The video itself is not touched.</p>` })
        if (!yes) return
        await deleteRoutine(this.draft.id)
        this.#endPreview(); this.draft = null; return this.render()
      }
      case 'browse': {
        const fp = new (FilePicker())({ type: 'video', current: this.draft.src || '', callback: (path) => { this.draft.src = path; this.render() } })
        return fp.render(true)
      }
      case 'preview-whole': return this.#startPreview(false)
      case 'preview-cuts': return this.#startPreview(true)
      case 'preview-end': this.#endPreview(); return this.render()
      case 'ptoggle': await stage.steer(x => clockToggle(x)); return this.render()
      case 'back10': return this.#previewNudge(-10)
      case 'fwd10': return this.#previewNudge(10)
      case 'mark-in': return this.#mark('in')
      case 'mark-out': return this.#mark('out')
      // the live show
      case 'toggle': return updateShow(x => clockToggle(x))
      case 'restart': return updateShow(x => clockSet(x, 0))
      case 'bloom': return updateShow(x => { x.bloom = !x.bloom })
      case 'stop': return closeShow()
      case 'jump': return updateShow(x => clockJumpCut(x, Number(btn.dataset.cut), stage.player?.duration?.() ?? null))
    }
  }

  /* ---------------------------------------- preview (GM's screen only) */

  #startPreview (withCuts) {
    const d = this.draft
    if (!readSource(d.src)) return ui.notifications.warn('Stage: add a YouTube link or a video file first.')
    const r = this.#routine()
    if (!withCuts) r.cuts = []
    const p = showFromRoutine(r, { rect: show()?.active ? { x: 4, y: 8, w: 34 } : undefined })
    p.play = { playing: false, at: serverNow(), pos: 0 }
    p.wholeVideo = !withCuts
    stage.preview = p
    stage.refresh()
    this.render()
  }

  #endPreview () {
    if (!stage.preview) return
    stage.preview = null
    stage.refresh()
  }

  /** In the whole-video preview, show time is video time, so seeking is direct. With cuts, it seeks within the cuts. */
  #previewSeekReal (sec) {
    if (!stage.preview) return
    stage.steer(x => clockSet(x, sec))
  }

  #previewNudge (by) {
    if (!stage.preview) return
    const t = showTimeNow(stage.preview.play, serverNow())
    stage.steer(x => clockSet(x, Math.max(0, t + by)))
  }

  #mark (which) {
    if (!stage.preview || !stage.player) return
    if (!stage.preview.wholeVideo) return ui.notifications.info('Stage: use "Preview the whole video" to mark new cuts.')
    const t = formatTime(stage.player.time())
    const lines = this.draft.cutsText.replace(/\s+$/, '').split('\n').filter(l => l.trim())
    const last = lines[lines.length - 1] ?? ''
    if (which === 'in') lines.push(`${t}-`)
    else if (/[-–]\s*$/.test(last)) {
      const start = parseTime(last.replace(/[-–]\s*$/, '').trim())
      if (start != null && parseTime(t) <= start) return ui.notifications.warn('Stage: the end has to come after the start.')
      lines[lines.length - 1] = `${last.replace(/\s+$/, '')}${t}`
    } else lines.push(`0:00-${t}`)
    this.draft.cutsText = lines.join('\n')
    this.render()
  }

  #onTick (info) {
    const root = this.element
    if (!root) return
    const timeEl = root.querySelector('.st-time')
    if (timeEl) timeEl.textContent = info.preview && stage.preview?.wholeVideo ? formatTime(info.real) : formatTime(info.time)
    const pos = root.querySelector('.st-pos')
    if (pos && !this.scrubbing && info.preview) {
      const d = stage.player?.duration?.()
      if (d && Number(pos.max) !== Math.ceil(d)) pos.max = String(Math.ceil(d))
      pos.value = String(info.time)
    }
    const list = root.querySelector('.st-cutlist')
    if (list && !info.preview) for (const li of list.children) li.classList.toggle('cur', Number(li.dataset.cut) === info.loc.index)
  }
}

export function openStage () {
  if (!game.user.isGM) return
  app ??= new StageApp()
  app.render(true)
  return app
}

export const stageApp = () => app
