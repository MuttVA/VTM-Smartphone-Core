/**
 * VtM Chronicle Suite — Co-Storyteller: the Session Runner window (0.13.0)
 *
 * One focused screen for the night. Before the session: who is playing, an
 * optional focus, an optional prepped session to follow, and Start. During
 * it: the table strip (every player character's and met SPC's Hunger,
 * Health, Willpower, Humanity and Stains, live off the sheets), tonight's
 * outline down the left (scenes, places, SPCs, missions, events, the d10
 * encounter table), the quick bar (They go to…, They meet…, Encounter,
 * Event, Mission, Ask) and the feed of what has been written tonight,
 * newest first, with read-alouds that post to chat on a click and
 * dialogue that branches and answers what a player actually says.
 */

import { isConfigured } from './forge-bridge.js'
import { renderMarkdown, escapeHtml as esc } from './markdown.js'
import { MODULE_ID } from './store.js'
import { elapsed, readAloudOf, rollEncounter, parsePool, nightClock, DEPTHS } from './runner.js'
import {
  getRun, listRuns, startRun, writeOutline, describePlace, writeDialogue, continueDialogue, writeEncounter, writeEvent, writeMission, askRunner,
  writeRecap, endRun, resumeRun, closeRun, deleteRun, postToChat, bumpHunger, logNote, touchRun, tableNow, allPcs, placeChoices, peopleChoices,
  preppedSessions, onRunner, goQuiet, goLoud, warmState, requestRoll, onRolled, fitBeast, personOf, setRemembers, makeSheet, fillPocket, usePocket,
  skipPocket, pocketFilling, gameNow, runnerDepth, setRunnerDepth
} from './runner-world.js'
import { QUIET, picturePrompt } from './runner.js'
import { scoutPictures, makePicture, pictureHtml, bindPictures, onPicture } from './pictures.js'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api
const L = (k, data) => (data ? game.i18n.format(`${MODULE_ID}.Runner.${k}`, data) : game.i18n.localize(`${MODULE_ID}.Runner.${k}`))
const setting = (k, fallback) => { try { return game.settings.get(MODULE_ID, k) } catch { return fallback } }
// 1.6.1: Scene Scout can make and set pictures (Scout 0.17.1+)
const scoutGen = () => (game.user?.isGM ? scoutPictures() : null)
const fmt = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const para = s => esc(s).replace(/\n/g, '<br>')
const RESULTS = ['', 'success', 'failure', 'critical', 'messy critical', 'bestial failure']
const KIND_ICON = { intro: 'fa-scroll', place: 'fa-location-dot', dialogue: 'fa-comments', encounter: 'fa-dice-d20', event: 'fa-bolt', mission: 'fa-briefcase', ask: 'fa-circle-question', note: 'fa-pen', roll: 'fa-dice', beast: 'fa-skull' }

export class SessionRunnerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-session-runner',
    classes: ['vtmc-window', 'vtm-cost-window', 'vtm-run-window'],
    tag: 'div',
    window: { title: `${MODULE_ID}.Runner.Title`, icon: 'fa-solid fa-book-skull', resizable: true },
    position: { width: 1240, height: 860 }
  }

  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/app.hbs` } }

  busy = ''
  error = ''
  abort = null
  open = new Set() // entries shown in full (the newest is always open)
  folded = new Set() // outline sections folded
  // 1.3.3: not named `form`: ApplicationV2 has its own `form` (Foundry 14.360 binds listeners to it, and a plain object there stopped the window opening)
  startForm = { focus: '', minutes: 240, prepId: '', pcIds: null }
  said = {} // entryId -> { text, result }
  askText = ''
  streaming = ''
  lastJournal = ''
  unsub = null
  unrolled = null
  timer = null
  pick = null // { pool, from, approach, x, y }: the roll menu
  pocketWho = {} // pocket name -> who they are

  async _prepareContext () { return {} }

  async _onRender () {
    this.root = this.element.querySelector('.vtm-cost-root')
    this.root.classList.add('vtm-run')
    if (!this.unsub) this.unsub = onRunner(() => this.draw())
    if (!this.picUnsub) this.picUnsub = onPicture(() => { if (this.rendered) this.draw() })
    this.listenRolls()
    if (!this.timer) this.timer = setInterval(() => this.tick(), 30000)
    this.draw()
  }

  /** 1.1.0: a roll asked for from a dialogue lands in its Answer box. */
  listenRolls () {
    if (this.unrolled) return
    this.unrolled = onRolled(({ from, approach, result, text }) => {
      ui.notifications.info(text)
      if (from && getRun()?.log.some(e => e.id === from && e.kind === 'dialogue')) {
        this.said[from] = { text: this.said[from]?.text || approach, result }
        this.open.add(from)
      }
      if (this.tab === undefined || this.tab === 'run') this.draw()
    })
  }

  /** The night clock, every 30 seconds. */
  tick () {
    const c = this.root?.querySelector('[data-nightclock]')
    const r = getRun()
    if (c && r) { const k = this.clockParts(r); c.className = k.cls; c.title = k.title; c.innerHTML = k.html }
  }

  clockParts (run) {
    const k = nightClock({ now: gameNow(), elapsedMin: elapsed(run), minutes: run.minutes, scenes: run.outline?.scenes ?? [], done: run.done, current: run.scene })
    const dawnHot = k.toDawn != null && k.toDawn <= 60
    const html = [
      k.dawnText ? `<span class="${dawnHot ? 'is-hot' : ''}"><i class="fa-solid fa-sun"></i> ${esc(L('ToDawn', { t: k.dawnText }))}</span>` : '',
      k.scenes ? `<span><i class="fa-solid fa-film"></i> ${esc(L('SceneOf', { n: k.sceneNo, of: k.scenes }))}</span>` : '',
      `<span><i class="fa-regular fa-hourglass-half"></i> ${esc(L('PlayedOf', { t: k.elapsed, of: k.planned }))}</span>`,
      `<span class="vtm-run-pacebar"><i style="width:${Math.round(k.pct * 100)}%"></i></span>`
    ].join('')
    return { cls: `vtm-run-chip vtm-run-clock is-${k.pace}`, title: L(`Pace.${k.pace}`), html }
  }

  async close (options) {
    this.unsub?.(); this.unsub = null
    this.unrolled?.(); this.unrolled = null
    clearInterval(this.timer); this.timer = null
    return super.close(options)
  }

  // ------------------------------------------------------------------ draw

  draw () {
    const root = this.root
    if (!root) return
    const feed = root.querySelector('.vtm-run-feed')
    const side = root.querySelector('.vtm-run-outline')
    const keep = { feed: feed?.scrollTop ?? 0, side: side?.scrollTop ?? 0, start: root.querySelector('.vtm-run-start')?.scrollTop ?? 0 }
    const run = getRun()
    root.innerHTML = (run ? this.running(run) : this.start()) + (run && this.pick ? this.pickMenu(run) : '')
    const f = root.querySelector('.vtm-run-feed'); if (f) f.scrollTop = keep.feed
    const s = root.querySelector('.vtm-run-outline'); if (s) s.scrollTop = keep.side
    const st = root.querySelector('.vtm-run-start'); if (st) st.scrollTop = keep.start
    this.bind()
  }

  status () {
    if (!this.busy && !this.error) return ''
    return `<div class="vtm-run-status ${this.error ? 'is-error' : ''}">${this.busy ? `<i class="fa-solid fa-spinner fa-spin"></i> <span data-busytext>${esc(this.busy)}</span> <button type="button" class="vtm-cost-link" data-act="stop">${L('Stop')}</button>` : `<i class="fa-solid fa-triangle-exclamation"></i> ${esc(this.error)} <button type="button" class="vtm-cost-link" data-act="clear-error"><i class="fa-solid fa-xmark"></i></button>`}</div>`
  }

  // -------------------------------------------------------------- start

  start () {
    const pcs = allPcs()
    if (!this.startForm.pcIds) this.startForm.pcIds = pcs.map(p => p.id)
    const preps = preppedSessions()
    const runs = listRuns()
    const quiet = setting('quietTable', true)
    return `<div class="vtm-run-start vtm-cost-scroll">
      <header class="vtm-run-hero">
        <i class="fa-solid fa-book-skull"></i>
        <div><h2>${L('StartTitle')}</h2><p>${L('StartHint')}</p></div>
      </header>
      ${this.status()}
      ${isConfigured() ? '' : `<p class="vtm-run-warn"><i class="fa-solid fa-plug-circle-xmark"></i> ${L('NoAi')}</p>`}
      <section class="vtm-run-block">
        <h3>${L('WhoPlays')}</h3>
        <div class="vtm-run-pcpick">${pcs.map(p => `<label class="vtm-run-pc ${this.startForm.pcIds.includes(p.id) ? 'is-on' : ''}"><input type="checkbox" data-pc="${p.id}" ${this.startForm.pcIds.includes(p.id) ? 'checked' : ''}>${p.img ? `<img src="${esc(p.img)}" alt="">` : ''}<span><b>${esc(p.name)}</b><small>${esc([p.clan, p.player].filter(Boolean).join(' · '))}</small></span>${this.chips(p)}</label>`).join('') || `<p class="vtm-cost-quiet">${L('NoPcs')}</p>`}</div>
      </section>
      <section class="vtm-run-block">
        <h3>${L('Focus')}</h3>
        <textarea class="vtm-cost-input" name="focus" rows="3" placeholder="${esc(L('FocusPlaceholder'))}">${esc(this.startForm.focus)}</textarea>
        <div class="vtm-run-row">
          <label>${L('Length')} <select class="vtm-cost-input" name="minutes">${[120, 180, 240, 300].map(m => `<option value="${m}" ${Number(this.startForm.minutes) === m ? 'selected' : ''}>${L('Hours', { h: m / 60 })}</option>`).join('')}</select></label>
          ${preps.length ? `<label>${L('FollowPrep')} <select class="vtm-cost-input" name="prepId"><option value="">${L('NoPrep')}</option>${preps.map(p => `<option value="${p.id}" ${this.startForm.prepId === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>` : ''}
        </div>
      </section>
      <section class="vtm-run-block">
        <label class="vtm-run-quiet"><input type="checkbox" data-act="quiet" ${quiet ? 'checked' : ''}><span><b>${L('Quiet')}</b><small>${L('QuietHint')}</small></span></label>
        <details class="vtm-run-quietlist"><summary>${L('QuietWhat')}</summary><ul>${QUIET.map(q => `<li>${esc(q[3])}</li>`).join('')}</ul><p class="vtm-cost-quiet">${L('QuietMoney')}</p></details>
      </section>
      <div class="vtm-run-go"><button type="button" class="vtm-cost-btn vtm-cost-primary vtm-run-big" data-act="start" ${this.busy || !isConfigured() || !this.startForm.pcIds.length ? 'disabled' : ''}><i class="fa-solid fa-moon"></i> ${L('Start')}</button></div>
      ${this.lastJournal ? `<p class="vtm-run-saved"><i class="fa-solid fa-book"></i> ${L('Saved')} <button type="button" class="vtm-cost-link" data-openjournal="${this.lastJournal}">${L('OpenJournal')}</button></p>` : ''}
      ${runs.length ? `<section class="vtm-run-block"><h3>${L('Earlier')}</h3><ul class="vtm-run-runs">${runs.map(r => `<li><b>${esc(r.outline?.title ?? L('Untitled'))}</b> <span class="vtm-cost-quiet">${new Date(r.startedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${L('Entries', { n: r.log.length })}${r.endedAt ? ` · ${L('Ended')}` : ''}</span><span class="vtm-cost-grow"></span><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-resume="${r.id}"><i class="fa-solid fa-play"></i> ${L('Resume')}</button>${r.journalId ? `<button type="button" class="vtm-cost-link" data-openjournal="${r.journalId}">${L('OpenJournal')}</button>` : ''}<button type="button" class="vtm-cost-link" data-delrun="${r.id}" title="${L('Delete')}"><i class="fa-solid fa-trash"></i></button></li>`).join('')}</ul></section>` : ''}
    </div>`
  }

  // -------------------------------------------------------------- the table strip

  chips (s, { act = false } = {}) {
    const pips = (n, max, cls) => Array.from({ length: max }, (_, i) => `<i class="${cls} ${i < n ? 'is-on' : ''}"></i>`).join('')
    const boxes = t => {
      if (!t?.max) return ''
      const out = []
      for (let i = 0; i < t.max; i++) out.push(`<i class="vtm-run-box ${i < t.agg ? 'is-agg' : i < t.agg + t.sup ? 'is-sup' : ''}"></i>`)
      return out.join('')
    }
    const hungerCls = s.hunger >= 5 ? 'is-hot' : s.hunger >= 4 ? 'is-warm' : ''
    return `<span class="vtm-run-chips">
      ${s.vampire ? `<span class="vtm-run-stat ${hungerCls}" title="${esc(L('Hunger'))} ${s.hunger}">${act ? `<button type="button" data-hunger="${s.id}:-1" title="${L('HungerDown')}">−</button>` : ''}<span class="vtm-run-pips">${pips(s.hunger, 5, 'vtm-run-drop')}</span>${act ? `<button type="button" data-hunger="${s.id}:1" title="${L('HungerUp')}">+</button>` : ''}</span>` : ''}
      ${s.health.max ? `<span class="vtm-run-stat ${s.health.impaired ? 'is-hot' : s.health.agg ? 'is-warm' : ''}" title="${esc(L('Health'))} ${esc(s.health.text)}"><i class="fa-solid fa-heart-pulse"></i><span class="vtm-run-boxes">${boxes(s.health)}</span></span>` : ''}
      ${s.willpower.max ? `<span class="vtm-run-stat ${s.willpower.impaired ? 'is-hot' : ''}" title="${esc(L('Willpower'))} ${esc(s.willpower.text)}"><i class="fa-solid fa-brain"></i><span class="vtm-run-boxes">${boxes(s.willpower)}</span></span>` : ''}
      ${s.pc && s.vampire ? `<span class="vtm-run-stat ${s.stains ? 'is-warm' : ''}" title="${esc(L('Humanity'))}"><i class="fa-solid fa-scale-balanced"></i> ${s.humanity}${s.stains ? `<em>−${s.stains}</em>` : ''}</span>` : ''}
    </span>`
  }

  strip (t) {
    const pcs = t.states.filter(s => s.pc)
    const spcs = t.states.filter(s => !s.pc)
    const card = s => `<div class="vtm-run-who ${s.pc ? 'is-pc' : 'is-spc'}" title="${esc(s.name)}">${s.img ? `<img src="${esc(s.img)}" alt="">` : '<span class="vtm-run-noimg"><i class="fa-solid fa-user"></i></span>'}<div><b ${s.pc ? '' : `data-talk="${esc(s.name)}" class="is-link"`}>${esc(s.name)}</b>${this.chips(s, { act: true })}</div></div>`
    return `<div class="vtm-run-strip">${pcs.map(card).join('')}${spcs.length ? `<span class="vtm-run-sep">${L('Met')}</span>${spcs.map(card).join('')}` : ''}</div>`
  }

  // -------------------------------------------------------------- running

  running (run) {
    const t = tableNow(run)
    const o = run.outline
    return `<div class="vtm-run-live">
      <header class="vtm-run-head">
        <i class="fa-solid fa-book-skull"></i>
        <h2>${esc(o?.title ?? L('Title'))}</h2>
        ${(k => `<span class="${k.cls}" data-nightclock title="${esc(k.title)}">${k.html}</span>`)(this.clockParts(run))}
        ${t.time ? `<span class="vtm-run-chip" title="${esc(t.time)}"><i class="fa-regular fa-clock"></i> ${esc(t.time.split(', ').pop())}</span>` : ''}
        ${this.warmChip(run)}
        ${t.weather ? `<span class="vtm-run-chip" title="${esc(t.weather)}"><i class="fa-solid fa-cloud-moon"></i> ${esc(t.weather.split(',')[0])}</span>` : ''}
        ${run.where ? `<span class="vtm-run-chip is-where"><i class="fa-solid fa-location-dot"></i> ${esc(run.where)}</span>` : ''}
        <span class="vtm-cost-grow"></span>
        <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="quiet-toggle" title="${esc(L(setting('quietTable', true) ? 'QuietOn' : 'QuietOff'))}"><i class="fa-solid ${setting('quietTable', true) ? 'fa-bell-slash' : 'fa-bell'}"></i></button>
        <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="costoryteller" title="${L('OpenCoSt')}"><i class="fa-solid fa-masks-theater"></i></button>
        <button type="button" class="vtm-cost-btn" data-act="recap" ${this.busy ? 'disabled' : ''}><i class="fa-solid fa-feather"></i> ${run.recap ? L('RecapAgain') : L('Recap')}</button>
        <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="close-run" ${this.busy ? 'disabled' : ''} title="${esc(L('CloseRunHint'))}"><i class="fa-solid fa-door-open"></i> ${L('CloseRun')}</button>
        <button type="button" class="vtm-cost-btn" data-act="end" ${this.busy ? 'disabled' : ''}><i class="fa-solid fa-sun"></i> ${L('End')}</button>
      </header>
      ${this.strip(t)}
      ${this.status()}
      <div class="vtm-run-cols">
        <aside class="vtm-run-outline vtm-cost-scroll">${o ? this.outline(run, o) : `<p class="vtm-cost-quiet">${L('NoOutline')}</p><button type="button" class="vtm-cost-btn vtm-cost-primary" data-act="outline" ${this.busy ? 'disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i> ${L('WriteOutline')}</button>`}</aside>
        <main class="vtm-run-main">
          ${this.quickbar(run)}
          <div class="vtm-run-feed vtm-cost-scroll">${this.feed(run)}</div>
        </main>
      </div>
    </div>`
  }

  section (id, title, icon, body, count = 0) {
    const shut = this.folded.has(id)
    return `<section class="vtm-run-sec ${shut ? 'is-shut' : ''}"><h4 data-fold="${id}"><i class="fa-solid ${icon}"></i> ${title}${count ? ` <em>${count}</em>` : ''}<i class="fa-solid fa-chevron-${shut ? 'right' : 'down'} vtm-run-caret"></i></h4>${shut ? '' : body}</section>`
  }

  outline (run, o) {
    const dis = this.busy ? 'disabled' : ''
    const met = new Set(run.met.map(m => m.name.toLowerCase()))
    const visited = new Set(run.log.filter(e => e.kind === 'place').map(e => e.title.toLowerCase()))
    return [
      this.people(run),
      this.pocket(run),
      o.premise ? this.section('premise', L('Premise'), 'fa-eye', `<p class="vtm-run-gm">${para(o.premise)}</p>`) : '',
      this.section('scenes', L('Scenes'), 'fa-film', `<ol class="vtm-run-list">${o.scenes.map(s => `<li class="${run.scene === s.id ? 'is-now' : ''} ${run.done[`scene:${s.id}`] ? 'is-done' : ''}"><button type="button" class="vtm-run-item" data-scene="${esc(s.id)}"><b>${esc(s.title)}</b>${s.place ? `<small>${esc(s.place)}</small>` : ''}</button><button type="button" class="vtm-run-tick" data-scenedone="${esc(s.id)}" title="${L('MarkDone')}"><i class="fa-solid fa-check"></i></button>${run.scene === s.id ? `<div class="vtm-run-scene"><p>${para(s.whatHappens)}</p>${s.goal ? `<p><b>${L('Goal')}</b> ${esc(s.goal)}</p>` : ''}${s.stakes ? `<p><b>${L('Stakes')}</b> ${esc(s.stakes)}</p>` : ''}${s.rolls.length ? `<p><b>${L('Rolls')}</b></p><ul>${s.rolls.map(r => `<li>${this.pool(r, { approach: s.title, wide: true })}</li>`).join('')}</ul>` : ''}${s.ifTheyFail ? `<p><b>${L('IfFail')}</b> ${esc(s.ifTheyFail)}</p>` : ''}${s.leadsTo ? `<p><b>${L('LeadsTo')}</b> ${esc(s.leadsTo)}</p>` : ''}${s.place ? `<button type="button" class="vtm-cost-btn vtm-cost-ghost" data-goplace="${esc(s.place)}" ${dis}><i class="fa-solid fa-location-dot"></i> ${L('DescribePlace', { place: s.place })}</button>` : ''}</div>` : ''}</li>`).join('')}</ol>`, o.scenes.length),
      this.section('places', L('Places'), 'fa-location-dot', `<ul class="vtm-run-list">${o.places.map(p => `<li class="${visited.has(p.name.toLowerCase()) ? 'is-done' : ''} ${run.where === p.name ? 'is-now' : ''}"><button type="button" class="vtm-run-item" data-goplace="${esc(p.name)}" ${dis} title="${esc([p.oneLine, p.feeding && `Feeding: ${p.feeding}`].filter(Boolean).join('\n'))}"><b>${esc(p.name)}</b><small>${esc(p.oneLine || p.kind)}</small></button></li>`).join('')}</ul>`, o.places.length),
      this.section('spcs', L('Spcs'), 'fa-masks-theater', `<ul class="vtm-run-list">${o.spcs.map(p => `<li class="${met.has(p.name.toLowerCase()) ? 'is-done' : ''}"><button type="button" class="vtm-run-item" data-talk="${esc(p.name)}" ${dis} title="${esc([p.wants && `Wants: ${p.wants}`, p.voice && `Voice: ${p.voice}`, p.secret && `Secret: ${p.secret}`].filter(Boolean).join('\n'))}"><b>${esc(p.name)}</b><small>${esc([p.role, p.where].filter(Boolean).join(' · '))}</small></button></li>`).join('')}</ul>`, o.spcs.length),
      this.section('missions', L('Missions'), 'fa-briefcase', `<ul class="vtm-run-list">${o.missions.map(m => `<li class="${run.log.some(e => e.kind === 'mission' && e.data?.outlineId === m.id) ? 'is-done' : ''}"><button type="button" class="vtm-run-item" data-mission="${esc(m.id)}" ${dis} title="${esc(m.pitch)}"><b>${esc(m.title)}</b><small>${esc([m.giver, m.objective].filter(Boolean).join(': '))}</small></button></li>`).join('')}</ul>`, o.missions.length),
      this.section('events', L('Events'), 'fa-bolt', `<ul class="vtm-run-list">${o.events.map(e => `<li class="${run.done[`event:${e.id}`] ? 'is-done' : ''}"><button type="button" class="vtm-run-item" data-event="${esc(e.id)}" ${dis} title="${esc(e.whatHappens)}"><b>${esc(e.title)}</b><small>${esc(L('When', { t: e.trigger }))}</small></button></li>`).join('')}</ul>`, o.events.length),
      this.section('encounters', L('Encounters'), 'fa-dice-d20', `<button type="button" class="vtm-cost-btn vtm-cost-primary vtm-run-roll" data-act="roll-encounter" ${dis}><i class="fa-solid fa-dice-d10"></i> ${L('RollD10')}</button><ol class="vtm-run-list vtm-run-d10">${o.encounters.map(e => `<li class="${run.rolled.includes(e.roll) ? 'is-done' : ''}"><button type="button" class="vtm-run-item" data-encounter="${e.roll}" ${dis} title="${esc(e.whatHappens)}"><span class="vtm-run-d">${e.roll}</span><b>${esc(e.title)}</b><small>${esc(e.where)}</small></button></li>`).join('')}</ol>`, o.encounters.length),
      `<p class="vtm-run-rewrite"><button type="button" class="vtm-cost-link" data-act="outline" ${dis}><i class="fa-solid fa-rotate"></i> ${L('Rewrite')}</button></p>`
    ].join('')
  }

  quickbar (run) {
    const dis = this.busy ? 'disabled' : ''
    const depth = runnerDepth()
    return `<div class="vtm-run-quick">
      <div class="vtm-run-depth" title="${esc(L('DepthHint'))}"><span>${L('Depth')}</span>${DEPTHS.map(d => `<button type="button" class="vtm-run-depthbtn ${d === depth ? 'is-on' : ''}" data-depth="${d}" ${dis} title="${esc(L(`DepthTip.${d}`))}">${L(`DepthName.${d}`)}</button>`).join('')}<small>${esc(L(`DepthTip.${depth}`))}</small></div>
      <datalist id="vtm-run-places">${placeChoices(run).map(p => `<option value="${esc(p)}"></option>`).join('')}</datalist>
      <datalist id="vtm-run-people">${peopleChoices(run).map(p => `<option value="${esc(p)}"></option>`).join('')}</datalist>
      <div class="vtm-run-qrow">
        <label class="vtm-run-q"><i class="fa-solid fa-location-dot"></i><input type="text" class="vtm-cost-input" name="place" list="vtm-run-places" placeholder="${esc(L('GoPlaceholder'))}"><button type="button" class="vtm-cost-btn" data-act="go" ${dis}>${L('Describe')}</button></label>
        <label class="vtm-run-q"><i class="fa-solid fa-masks-theater"></i><input type="text" class="vtm-cost-input" name="spc" list="vtm-run-people" placeholder="${esc(L('MeetPlaceholder'))}"><button type="button" class="vtm-cost-btn" data-act="meet" ${dis}>${L('Talk')}</button></label>
      </div>
      <div class="vtm-run-qrow">
        <button type="button" class="vtm-cost-btn" data-act="encounter" ${dis}><i class="fa-solid fa-dice-d20"></i> ${L('NewEncounter')}</button>
        <button type="button" class="vtm-cost-btn" data-act="event" ${dis}><i class="fa-solid fa-bolt"></i> ${L('NewEvent')}</button>
        <button type="button" class="vtm-cost-btn" data-act="mission" ${dis}><i class="fa-solid fa-briefcase"></i> ${L('NewMission')}</button>
        <label class="vtm-run-q is-grow"><i class="fa-solid fa-circle-question"></i><input type="text" class="vtm-cost-input" name="ask" value="${esc(this.askText)}" placeholder="${esc(L('AskPlaceholder'))}"><button type="button" class="vtm-cost-btn" data-act="ask" ${dis}>${L('Ask')}</button></label>
      </div>
      <div class="vtm-run-qrow is-small">
        <label class="vtm-run-q is-grow"><i class="fa-solid fa-pen"></i><input type="text" class="vtm-cost-input" name="note" placeholder="${esc(L('NotePlaceholder'))}"></label>
      </div>
    </div>`
  }

  // -------------------------------------------------------------- the feed

  feed (run) {
    const list = run.log.slice().reverse()
    if (!list.length) return `<p class="vtm-cost-quiet vtm-run-empty">${L(run.outline ? 'FeedEmpty' : 'Writing')}</p>`
    const newest = list.find(e => !['note', 'roll'].includes(e.kind))?.id
    const pinned = list.filter(e => e.pinned)
    const rest = list.filter(e => !e.pinned)
    const streaming = this.streaming ? `<article class="vtm-run-entry is-open is-ask"><header><i class="fa-solid fa-circle-question"></i> <b>${esc(this.askText || L('Ask'))}</b></header><div class="vtm-cost-prose">${renderMarkdown(this.streaming).html}</div></article>` : ''
    return streaming + [...pinned, ...rest].map(e => this.entry(e, this.open.has(e.id) || e.id === newest || e.pinned)).join('')
  }

  ra (text, ref, speaker = '') {
    if (!text) return ''
    return `<blockquote class="vtm-run-ra">${para(text)}<button type="button" class="vtm-run-post" data-post="${ref}" ${speaker ? `data-speaker="${esc(speaker)}"` : ''} title="${L('PostHint')}"><i class="fa-solid fa-comment"></i> ${L('Post')}</button></blockquote>`
  }

  entry (e, isOpen) {
    const head = `<header data-toggle="${e.id}"><i class="fa-solid ${KIND_ICON[e.kind] ?? 'fa-circle'}"></i> <b>${esc(e.title)}</b><span class="vtm-cost-quiet">${fmt(e.at)}</span><span class="vtm-cost-grow"></span>
      <button type="button" class="vtm-cost-link" data-pin="${e.id}" title="${L(e.pinned ? 'Unpin' : 'Pin')}"><i class="fa-solid fa-thumbtack ${e.pinned ? 'is-on' : ''}"></i></button>
      <button type="button" class="vtm-cost-link" data-delentry="${e.id}" title="${L('Remove')}"><i class="fa-solid fa-xmark"></i></button></header>`
    if (!isOpen) return `<article class="vtm-run-entry is-${e.kind}">${head}${e.gist ? `<p class="vtm-run-gist">${esc(e.gist)}</p>` : ''}</article>`
    const body = this[`body_${e.kind}`]?.(e) ?? ''
    return `<article class="vtm-run-entry is-open is-${e.kind}">${head}${body}<div class="vtm-run-note"><input type="text" class="vtm-cost-input" data-entrynote="${e.id}" value="${esc(e.note)}" placeholder="${esc(L('EntryNote'))}"></div></article>`
  }

  gm (title, html) { return html ? `<div class="vtm-run-gmbox"><b>${title}</b>${html}</div>` : '' }
  li (list, fn = x => esc(x)) { return list?.length ? `<ul>${list.map(x => `<li>${fn(x)}</li>`).join('')}</ul>` : '' }

  body_intro (e) {
    const d = e.data
    return `${this.ra(d.readAloud, `${e.id}`)}${d.hook ? `<p class="vtm-run-hook"><i class="fa-solid fa-fish-fins"></i> ${esc(d.hook)}</p>` : ''}${this.gm(L('BehindIt'), d.gmNotes ? `<p>${para(d.gmNotes)}</p>` : '')}${this.gm(L('FirstChoices'), this.li(d.firstChoices))}`
  }

  body_place (e) {
    const d = e.data
    const senses = [['fa-eye', d.senses?.sight], ['fa-ear-listen', d.senses?.sound], ['fa-wind', d.senses?.smell], ['fa-droplet', d.senses?.blood]].filter(x => x[1])
    return `${this.ra(d.readAloud, e.id)}
      ${senses.length ? `<div class="vtm-run-senses">${senses.map(([i, t]) => `<span><i class="fa-solid ${i}"></i> ${esc(t)}</span>`).join('')}</div>` : ''}
      ${scoutGen() ? `${pictureHtml(`place:${e.id}`, { L, esc }) || `<p class="vtm-run-picture"><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-picture="${e.id}" title="${esc(L('PictureHint'))}"><i class="fa-solid fa-image"></i> ${L('PictureIt')}</button></p>`}` : ''}
      <div class="vtm-run-grid">
        ${this.gm(L('WhoIsHere'), this.li(d.whoIsHere, w => `<button type="button" class="vtm-cost-link" data-talk="${esc(w.name)}"><b>${esc(w.name)}</b></button> ${esc(w.what)}${w.hook ? ` <span class="vtm-cost-quiet">${esc(w.hook)}</span>` : ''}`))}
        ${this.gm(L('Details'), this.li(d.details, x => `${esc(x.what)}${x.notice ? ` ${this.pool(x.notice, { approach: x.what })}` : ''}`))}
        ${d.feeding?.prey ? this.gm(L('Feeding'), `<p>${esc(d.feeding.prey)}${d.feeding.pool ? ` ${this.pool(d.feeding.pool, { approach: `Hunt: ${d.feeding.prey}` })}` : ''}</p>${d.feeding.risk ? `<p class="vtm-cost-quiet">${esc(d.feeding.risk)}</p>` : ''}`) : ''}
        ${this.gm(L('Trouble'), [d.trouble && `<p>${esc(d.trouble)}</p>`, d.masquerade && `<p><i class="fa-solid fa-mask"></i> ${esc(d.masquerade)}</p>`].filter(Boolean).join(''))}
        ${this.gm(L('Hooks'), this.li(d.hooks))}
        ${this.gm(L('Exits'), this.li(d.exits))}
      </div>
      ${d.short ? `<p class="vtm-cost-quiet"><b>${L('Again')}</b> ${esc(d.short)}</p>` : ''}`
  }

  branchHtml (e, b, path) {
    return `<li class="vtm-run-branch"><details><summary><b>${esc(b.approach)}</b>${b.type ? ` <span class="vtm-run-tag">${esc(b.type)}</span>` : ''}${b.roll ? ` ${this.pool(b.roll, { from: e.id, approach: b.approach })}` : ''}</summary>
      <div class="vtm-run-outcomes">
        <div class="is-win"><b><i class="fa-solid fa-check"></i> ${L(b.roll ? 'OnWin' : 'Reply')}</b>${b.success.says ? `<p class="vtm-run-line">“${esc(b.success.says)}” <button type="button" class="vtm-run-post" data-postline="${esc(b.success.says)}" data-speaker="${esc(e.data.spc)}"><i class="fa-solid fa-comment"></i></button></p>` : ''}${b.success.reveals ? `<p class="vtm-run-reveal"><i class="fa-solid fa-key"></i> ${esc(b.success.reveals)}</p>` : ''}${b.success.shift ? `<p class="vtm-cost-quiet">${esc(b.success.shift)}</p>` : ''}<button type="button" class="vtm-cost-link" data-usebranch="${e.id}" data-approach="${esc(b.approach)}" data-result="${b.roll ? 'success' : ''}">${L('GoOnFromHere')}</button></div>
        ${b.roll || b.failure.says ? `<div class="is-loss"><b><i class="fa-solid fa-xmark"></i> ${L('OnLoss')}</b>${b.failure.says ? `<p class="vtm-run-line">“${esc(b.failure.says)}” <button type="button" class="vtm-run-post" data-postline="${esc(b.failure.says)}" data-speaker="${esc(e.data.spc)}"><i class="fa-solid fa-comment"></i></button></p>` : ''}${b.failure.consequence ? `<p class="vtm-run-reveal"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(b.failure.consequence)}</p>` : ''}<button type="button" class="vtm-cost-link" data-usebranch="${e.id}" data-approach="${esc(b.approach)}" data-result="failure">${L('GoOnFromHere')}</button></div>` : ''}
      </div>
      ${b.followUps?.length ? `<ul class="vtm-run-branches is-sub">${b.followUps.map((f, i) => this.branchHtml(e, f, `${path}.${i}`)).join('')}</ul>` : ''}
    </details></li>`
  }

  body_dialogue (e) {
    const d = e.data
    const said = this.said[e.id] ?? { text: '', result: '' }
    return `<div class="vtm-run-spchead">${d.attitude ? `<span class="vtm-run-tag is-mood">${esc(d.attitude)}</span>` : ''}<span class="vtm-cost-grow"></span>${d.actorId ? `<button type="button" class="vtm-cost-link" data-sheet="${d.actorId}"><i class="fa-solid fa-id-card"></i> ${L('Sheet')}</button>` : ''}</div>
      ${this.ra(d.appearance, `${e.id}:appearance`)}
      ${d.opening ? `<p class="vtm-run-line is-big">“${esc(d.opening)}” <button type="button" class="vtm-run-post" data-postline="${esc(d.opening)}" data-speaker="${esc(d.spc)}" title="${L('PostAs', { name: d.spc })}"><i class="fa-solid fa-comment"></i></button></p>` : ''}
      <details class="vtm-run-howto" open><summary>${L('HowToPlay')}</summary><div class="vtm-run-grid is-tight">
        ${d.voice ? `<p><b>${L('Voice')}</b> ${esc(d.voice)}</p>` : ''}${d.wants ? `<p><b>${L('Wants')}</b> ${esc(d.wants)}</p>` : ''}${d.hides ? `<p><b>${L('Hides')}</b> ${esc(d.hides)}</p>` : ''}${d.leverage ? `<p><b>${L('Leverage')}</b> ${esc(d.leverage)}</p>` : ''}
      </div></details>
      <ul class="vtm-run-branches">${d.branches.map((b, i) => this.branchHtml(e, b, `${i}`)).join('')}</ul>
      ${d.ifAttacked || d.exitLine ? `<p class="vtm-cost-quiet">${d.ifAttacked ? `<b>${L('IfAttacked')}</b> ${esc(d.ifAttacked)} ` : ''}${d.exitLine ? `<b>${L('ExitLine')}</b> “${esc(d.exitLine)}”` : ''}</p>` : ''}
      ${(d.turns ?? []).map(t => `<div class="vtm-run-turn"><p class="vtm-run-said"><i class="fa-solid fa-user"></i> ${esc(t.said)}${t.result ? ` <span class="vtm-run-tag">${esc(t.result)}</span>` : ''}</p>${t.action ? `<p class="vtm-run-act">${esc(t.action)}</p>` : ''}<p class="vtm-run-line">“${esc(t.says)}” <button type="button" class="vtm-run-post" data-postline="${esc(t.says)}" data-speaker="${esc(d.spc)}"><i class="fa-solid fa-comment"></i></button></p>${t.reveals ? `<p class="vtm-run-reveal"><i class="fa-solid fa-key"></i> ${esc(t.reveals)}</p>` : ''}${t.roll ? `<p>${this.pool(t.roll, { from: e.id, approach: t.said })}</p>` : ''}${t.branches.length ? `<ul class="vtm-run-branches is-sub">${t.branches.map((b, i) => this.branchHtml(e, b, `t${i}`)).join('')}</ul>` : ''}</div>`).join('')}
      <div class="vtm-run-reply">
        <input type="text" class="vtm-cost-input" data-said="${e.id}" value="${esc(said.text)}" placeholder="${esc(L('SaidPlaceholder', { name: d.spc }))}">
        <select class="vtm-cost-input" data-saidresult="${e.id}">${RESULTS.map(r => `<option value="${r}" ${said.result === r ? 'selected' : ''}>${r ? esc(r) : L('NoRoll')}</option>`).join('')}</select>
        <button type="button" class="vtm-cost-btn vtm-cost-primary" data-answer="${e.id}" ${this.busy ? 'disabled' : ''}><i class="fa-solid fa-reply"></i> ${L('Answer')}</button>
      </div>`
  }

  body_encounter (e) {
    const d = e.data
    return `${d.roll ? `<p class="vtm-run-tag">d10 · ${d.roll}</p>` : ''}${this.ra(d.readAloud, e.id)}
      ${this.gm(L('WhatsGoingOn'), d.setup ? `<p>${para(d.setup)}</p>` : '')}
      <div class="vtm-run-grid">
        ${this.gm(L('Who'), this.li(d.who, w => `<button type="button" class="vtm-cost-link" data-talk="${esc(w.name)}"><b>${esc(w.name)}</b></button> ${esc(w.what)}${w.wants ? `. ${L('WantsShort')} ${esc(w.wants)}` : ''}${w.pools ? ` <span class="vtm-run-pool">${esc(w.pools)}</span>` : ''}`))}
        ${this.gm(L('HowItPlays'), d.howItPlays?.length ? `<ol>${d.howItPlays.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : '')}
        ${this.gm(L('Rolls'), this.li(d.rolls, r => `${esc(r.what)} ${this.pool(r.pool, { approach: r.what })}${r.win ? `<br><small>✓ ${esc(r.win)}</small>` : ''}${r.fail ? `<br><small>✗ ${esc(r.fail)}</small>` : ''}`))}
        ${this.gm(L('Escalation'), d.escalation ? `<p>${esc(d.escalation)}</p>` : '')}
        ${this.gm(L('Outs'), this.li(d.outs))}
        ${this.gm(L('TieIn'), [d.tieIn && `<p>${esc(d.tieIn)}</p>`, d.aftermath && `<p class="vtm-cost-quiet">${L('Aftermath')} ${esc(d.aftermath)}</p>`].filter(Boolean).join(''))}
      </div>`
  }

  body_event (e) {
    const d = e.data
    return `${this.ra(d.readAloud, e.id)}${this.gm(L('WhatChanged'), d.whatChanged ? `<p>${para(d.whatChanged)}</p>` : '')}<div class="vtm-run-grid">${this.gm(L('WhoReacts'), this.li(d.whoReacts, w => `<b>${esc(w.name)}</b> ${esc(w.how)}`))}${this.gm(L('GmMoves'), this.li(d.gmMoves))}${this.gm(L('IfIgnored'), d.ifIgnored ? `<p>${esc(d.ifIgnored)}</p>` : '')}</div>`
  }

  body_mission (e) {
    const d = e.data
    return `${d.giver ? `<p class="vtm-run-spchead"><b>${esc(d.giver)}</b> <button type="button" class="vtm-cost-link" data-talk="${esc(d.giver)}"><i class="fa-solid fa-comments"></i> ${L('TalkTo', { name: d.giver })}</button></p>` : ''}${this.ra(d.pitch, e.id, d.giver)}
      <div class="vtm-run-grid">
        ${this.gm(L('Objective'), `<p>${esc(d.objective)}${d.where ? ` <span class="vtm-cost-quiet">(${esc(d.where)})</span>` : ''}</p>${d.deadline ? `<p class="vtm-cost-quiet">${L('Deadline')} ${esc(d.deadline)}</p>` : ''}`)}
        ${this.gm(L('Steps'), d.steps?.length ? `<ol>${d.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol>` : '')}
        ${this.gm(L('Complications'), this.li(d.complications))}
        ${this.gm(L('Twist'), d.twist ? `<p>${esc(d.twist)}</p>` : '')}
        ${this.gm(L('Stakes'), [d.reward && `<p>✓ ${esc(d.reward)}</p>`, d.failure && `<p>✗ ${esc(d.failure)}</p>`].filter(Boolean).join(''))}
      </div>`
  }

  body_ask (e) {
    return `<div class="vtm-cost-prose">${renderMarkdown(e.data.answer ?? '', { readAloudButton: '' }).html}</div>`
  }

  body_beast (e) {
    const d = e.data
    const f = d.fit
    return `<div class="vtm-run-beast">
      <p class="vtm-run-gmonly"><i class="fa-solid fa-eye-slash"></i> ${L('GmOnly')}</p>
      <p><b>${esc(d.compulsion)}</b>: ${esc(d.what)}</p>
      <p class="vtm-run-hook"><i class="fa-solid fa-droplet"></i> ${esc(d.temptation)}</p>
      ${f ? `${f.readAloud ? `<blockquote class="vtm-run-ra">${para(f.readAloud)}</blockquote>` : ''}<div class="vtm-run-grid">${this.gm(L('HowItShows'), f.howItShows ? `<p>${esc(f.howItShows)}</p>` : '')}${this.gm(L('Temptation'), f.temptation ? `<p>${esc(f.temptation)}</p>` : '')}${this.gm(L('Resist'), f.resist ? `<p>${esc(f.resist)}</p>` : '')}${this.gm(L('GiveIn'), f.giveIn ? `<p>${esc(f.giveIn)}</p>` : '')}</div>`
        : `<button type="button" class="vtm-cost-btn" data-fitbeast="${e.id}" ${this.busy ? 'disabled' : ''}><i class="fa-solid fa-wand-magic-sparkles"></i> ${L('FitBeast')}</button>`}
    </div>`
  }

  body_note (e) { return `<p>${para(e.data.text)}</p>` }
  body_roll (e) { return `<p>${para(e.data.text)}</p>` }

  // -------------------------------------------------------------- 1.1.0: rolls, people, names, warm start

  /** A dice pool: a button that asks for the roll when the Runner can read it. */
  pool (text, { from = '', approach = '', wide = false } = {}) {
    if (!text) return ''
    if (!parsePool(text)) return wide ? esc(text) : `<span class="vtm-run-pool">${esc(text)}</span>`
    return `<button type="button" class="vtm-run-pool is-roll" data-pool="${esc(text)}" data-from="${esc(from)}" data-approach="${esc(approach)}" title="${esc(L('AskRoll'))}"><i class="fa-solid fa-dice-d10"></i> ${esc(text)}</button>`
  }

  pickMenu (run) {
    const pcs = tableNow(run).states.filter(s => s.pc)
    const p = this.pick
    return `<div class="vtm-run-pick" style="left:${Math.round(p.x)}px;top:${Math.round(p.y)}px">
      <header><b>${esc(parsePool(p.pool)?.label ?? p.pool)}</b><button type="button" class="vtm-cost-link" data-pickclose><i class="fa-solid fa-xmark"></i></button></header>
      ${pcs.map(s => `<div class="vtm-run-pickrow"><span>${esc(s.name)}</span><button type="button" class="vtm-cost-btn vtm-cost-primary" data-rollask="${s.id}" title="${esc(L('AskRollHint'))}"><i class="fa-solid fa-paper-plane"></i> ${esc(s.player ? L('AskPlayer', { name: s.player }) : L('AskIt'))}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-rollhere="${s.id}" title="${esc(L('RollHereHint'))}"><i class="fa-solid fa-dice-d10"></i> ${L('RollHere')}</button></div>`).join('') || `<p class="vtm-cost-quiet">${L('NoPcs')}</p>`}
    </div>`
  }

  warmChip (run) {
    const w = warmState(run)
    if (!w.length) return ''
    const ready = w.filter(x => x.ready).map(x => x.label)
    const all = w.map(x => x.label).join(', ')
    return `<span class="vtm-run-chip vtm-run-warm ${ready.length === w.length ? 'is-ready' : ''}" title="${esc(L('WarmHint', { names: all }))}"><i class="fa-solid ${ready.length === w.length ? 'fa-fire-flame-curved' : 'fa-spinner fa-spin'}"></i> ${esc(ready.length === w.length ? L('WarmReady', { names: all }) : L('Warming', { names: all }))}</span>`
  }

  /** Pocket cards for everyone met tonight: voice, wants, secret, last line, and what they remember. */
  people (run) {
    if (!run.met.length) return ''
    const card = m => {
      const p = personOf(m.name, m.actorId) ?? { name: m.name }
      return `<details class="vtm-run-person" ${this.openPeople?.has(m.name) ? 'open' : ''} data-person="${esc(m.name)}">
        <summary><b>${esc(m.name)}</b>${p.attitude ? ` <span class="vtm-run-tag is-mood">${esc(p.attitude)}</span>` : ''}${p.sessions?.length > 1 ? ` <span class="vtm-cost-quiet" title="${esc(p.sessions.join(', '))}">${L('Sessions', { n: p.sessions.length })}</span>` : ''}</summary>
        ${p.voice ? `<p><b>${L('Voice')}</b> ${esc(p.voice)}</p>` : ''}${p.wants ? `<p><b>${L('Wants')}</b> ${esc(p.wants)}</p>` : ''}${p.hides ? `<p><b>${L('Hides')}</b> ${esc(p.hides)}</p>` : ''}
        ${p.lastSaid ? `<p class="vtm-run-line">“${esc(p.lastSaid)}”</p>` : ''}
        <label class="vtm-run-remember"><span>${L('Remembers')}</span><textarea class="vtm-cost-input" rows="3" data-remembers="${esc(m.name)}" data-actor="${esc(m.actorId)}" placeholder="${esc(L('RemembersHint'))}">${esc(p.remembers ?? '')}</textarea></label>
        <div class="vtm-run-row"><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-talk="${esc(m.name)}" ${this.busy ? 'disabled' : ''}><i class="fa-solid fa-comments"></i> ${L('Talk')}</button>${m.actorId ? `<button type="button" class="vtm-cost-link" data-sheet="${m.actorId}"><i class="fa-solid fa-id-card"></i> ${L('Sheet')}</button>` : `<button type="button" class="vtm-cost-btn vtm-cost-ghost" data-makesheet="${esc(m.name)}" ${this.busy ? 'disabled' : ''} title="${esc(L('MakeSheetHint'))}"><i class="fa-solid fa-user-plus"></i> ${L('MakeSheet')}</button>`}</div>
      </details>`
    }
    return this.section('people', L('PeopleMet'), 'fa-address-card', `<div class="vtm-run-people">${run.met.slice().reverse().map(card).join('')}</div>`, run.met.length)
  }

  /** Five names ready for whoever the players meet next. */
  pocket (run) {
    const names = run.pocket ?? []
    const filling = pocketFilling()
    const dis = this.busy ? 'disabled' : ''
    const rows = names.map(n => `<li class="vtm-run-pocketname">
      <div><b>${esc(n.name)}</b>${n.vibe ? ` <span class="vtm-cost-quiet">${esc(n.vibe)}</span>` : ''}<span class="vtm-cost-grow"></span><button type="button" class="vtm-cost-link" data-pocketskip="${esc(n.name)}" title="${L('SkipName')}"><i class="fa-solid fa-rotate"></i></button></div>
      <input type="text" class="vtm-cost-input" data-pocketwho="${esc(n.name)}" value="${esc(this.pocketWho[n.name] ?? '')}" placeholder="${esc(L('PocketWho'))}">
      <div class="vtm-run-row"><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-pockettalk="${esc(n.name)}" ${dis}><i class="fa-solid fa-comments"></i> ${L('Talk')}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-pocketsheet="${esc(n.name)}" ${dis} title="${esc(L('MakeSheetHint'))}"><i class="fa-solid fa-user-plus"></i> ${L('MakeSheet')}</button></div>
    </li>`).join('')
    const body = `<ul class="vtm-run-pocket">${rows}</ul>${filling ? `<p class="vtm-cost-quiet"><i class="fa-solid fa-spinner fa-spin"></i> ${L('PocketFilling')}</p>` : names.length < 5 ? `<button type="button" class="vtm-cost-link" data-act="pocket-fill"><i class="fa-solid fa-plus"></i> ${L('PocketFill')}</button>` : ''}`
    return this.section('pocket', L('NamePocket'), 'fa-id-badge', body, names.length)
  }

  // -------------------------------------------------------------- doing

  async work (label, fn) {
    if (this.busy) return
    this.busy = label
    this.error = ''
    this.abort = new AbortController()
    this.draw()
    try {
      const r = await fn(this.abort.signal, s => { this.busy = s; const n = this.root?.querySelector('[data-busytext]'); if (n) n.textContent = s })
      if (r?.id) this.open.add(r.id)
      return r
    } catch (err) {
      if (err?.name !== 'AbortError' && !this.abort?.signal.aborted) { console.error(`${MODULE_ID} |`, err); this.error = err.message ?? String(err) }
    } finally {
      this.busy = ''
      this.abort = null
      this.streaming = ''
      this.draw()
      const f = this.root?.querySelector('.vtm-run-feed'); if (f) f.scrollTop = 0
    }
  }

  bind () {
    const root = this.root
    const on = (sel, fn, ev = 'click') => root.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(e, n)))
    const val = name => root.querySelector(`[name="${name}"]`)?.value?.trim() ?? ''
    const run = getRun()
    const enter = (name, act) => on(`[name="${name}"]`, e => { if (e.key === 'Enter') { e.preventDefault(); root.querySelector(`[data-act="${act}"]`)?.click() } }, 'keydown')

    on('[data-act="stop"]', () => this.abort?.abort())
    on('[data-picture]', (e, n) => {
      const entry = getRun()?.log.find(x => x.id === n.dataset.picture)
      if (!entry?.data) return
      const t = tableNow(getRun())
      try { makePicture(`place:${entry.id}`, { prompt: picturePrompt(entry.data, { time: t.time, weather: t.weather }), title: entry.data.name || entry.title }) } catch (err) { ui.notifications.error(err.message) }
    })
    bindPictures(on)
    on('[data-act="clear-error"]', () => { this.error = ''; this.draw() })
    on('[data-openjournal]', (e, n) => game.journal?.get(n.dataset.openjournal)?.sheet?.render(true))
    on('[data-sheet]', (e, n) => game.actors?.get(n.dataset.sheet)?.sheet?.render(true))

    // start screen
    on('[data-pc]', (e, n) => { const id = n.dataset.pc; this.startForm.pcIds = n.checked ? [...new Set([...this.startForm.pcIds, id])] : this.startForm.pcIds.filter(x => x !== id); this.draw() }, 'change')
    on('[name="focus"]', (e, n) => { this.startForm.focus = n.value }, 'input')
    on('[name="minutes"]', (e, n) => { this.startForm.minutes = Number(n.value) || 240 }, 'change')
    on('[name="prepId"]', (e, n) => { this.startForm.prepId = n.value }, 'change')
    on('[data-act="quiet"]', async (e, n) => { await (n.checked ? goQuiet() : goLoud()); ui.notifications.info(L(n.checked ? 'QuietOn' : 'QuietOff')); this.draw() }, 'change')
    on('[data-act="start"]', () => this.work(L('Starting'), (signal, onStatus) => startRun({ focus: this.startForm.focus, pcIds: this.startForm.pcIds, minutes: this.startForm.minutes, prepId: this.startForm.prepId }, { signal, onStatus })))
    on('[data-resume]', async (e, n) => { await resumeRun(n.dataset.resume); this.draw() })
    on('[data-delrun]', async (e, n) => {
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('Delete') }, content: `<p>${L('DeleteConfirm')}</p>` })
      if (ok) { await deleteRun(n.dataset.delrun); this.draw() }
    })
    if (!run) return

    // header
    on('[data-act="quiet-toggle"]', async () => { const q = setting('quietTable', true); await (q ? goLoud() : goQuiet()); ui.notifications.info(L(q ? 'QuietOff' : 'QuietOn')); this.draw() })
    on('[data-act="costoryteller"]', () => game.modules.get(MODULE_ID)?.api?.open?.())
    on('[data-act="recap"]', () => this.work(L('WritingRecap'), (signal, onStatus) => writeRecap(run, { signal, onStatus }).then(() => { ui.notifications.info(L('RecapSaved')) })))
    on('[data-act="close-run"]', async () => { await closeRun(); this.open.clear(); this.draw() })
    on('[data-act="end"]', async () => {
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('End') }, content: `<p>${L('EndConfirm')}</p>${run.recap ? '' : `<p class="vtm-cost-quiet">${L('EndNoRecap')}</p>`}` })
      if (!ok) return
      const j = await endRun(run)
      this.lastJournal = j?.id ?? ''
      this.open.clear()
      this.draw()
    })
    on('[data-hunger]', async (e, n) => { const [id, by] = n.dataset.hunger.split(':'); await bumpHunger(id, Number(by)) })

    // outline
    on('[data-fold]', (e, n) => { const id = n.dataset.fold; this.folded.has(id) ? this.folded.delete(id) : this.folded.add(id); this.draw() })
    on('[data-act="outline"]', async () => {
      if (run.outline) {
        const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('Rewrite') }, content: `<p>${L('RewriteConfirm')}</p>` })
        if (!ok) return
      }
      this.work(L('WritingOutline'), (signal, onStatus) => writeOutline(run, { signal, onStatus }))
    })
    on('[data-scene]', (e, n) => { run.scene = run.scene === n.dataset.scene ? '' : n.dataset.scene; touchRun() })
    on('[data-scenedone]', (e, n) => { const k = `scene:${n.dataset.scenedone}`; run.done[k] = !run.done[k]; touchRun() })
    on('[data-goplace]', (e, n) => this.work(L('Describing', { place: n.dataset.goplace }), (signal, onStatus) => describePlace(run, n.dataset.goplace, { signal, onStatus })))
    on('[data-talk]', (e, n) => this.work(L('Talking', { name: n.dataset.talk }), (signal, onStatus) => writeDialogue(run, n.dataset.talk, { situation: run.where ? `at ${run.where}` : '', signal, onStatus })))
    on('[data-mission]', (e, n) => { const m = run.outline?.missions.find(x => x.id === n.dataset.mission); if (m) this.work(L('WritingMission'), (signal, onStatus) => writeMission(run, m, { signal, onStatus })) })
    on('[data-event]', (e, n) => { const ev = run.outline?.events.find(x => x.id === n.dataset.event); if (ev) this.work(L('WritingEvent'), (signal, onStatus) => writeEvent(run, ev, { signal, onStatus })) })
    on('[data-encounter]', (e, n) => {
      const row = run.outline?.encounters.find(x => x.roll === Number(n.dataset.encounter))
      if (!row) return
      run.rolled = [...new Set([...run.rolled, row.roll])]
      this.work(L('WritingEncounter'), (signal, onStatus) => writeEncounter(run, row, { signal, onStatus }))
    })
    on('[data-act="roll-encounter"]', () => {
      const r = rollEncounter(run)
      if (!r) return
      ChatMessage.create({ content: `<div class="vtm-cost-chat is-narration"><p><b>${esc(L('EncounterRoll'))}</b> d10 = ${r.d10} → ${esc(r.row.title)}</p></div>`, whisper: game.users.filter(u => u.isGM).map(u => u.id) })
      this.work(L('WritingEncounter'), (signal, onStatus) => writeEncounter(run, r.row, { signal, onStatus }))
    })

    // quick bar
    on('[data-depth]', (e, n) => { setRunnerDepth(n.dataset.depth).then(() => this.draw()) })
    on('[data-act="go"]', () => { const p = val('place'); if (p) this.work(L('Describing', { place: p }), (signal, onStatus) => describePlace(run, p, { signal, onStatus })) })
    on('[data-act="meet"]', () => { const p = val('spc'); if (p) this.work(L('Talking', { name: p }), (signal, onStatus) => writeDialogue(run, p, { situation: run.where ? `at ${run.where}` : '', signal, onStatus })) })
    enter('place', 'go')
    enter('spc', 'meet')
    enter('ask', 'ask')
    on('[data-act="encounter"]', () => this.work(L('WritingEncounter'), (signal, onStatus) => writeEncounter(run, null, { signal, onStatus })))
    on('[data-act="event"]', () => this.work(L('WritingEvent'), (signal, onStatus) => writeEvent(run, null, { signal, onStatus })))
    on('[data-act="mission"]', () => this.work(L('WritingMission'), (signal, onStatus) => writeMission(run, null, { signal, onStatus })))
    on('[name="ask"]', (e, n) => { this.askText = n.value }, 'input')
    on('[data-act="ask"]', () => {
      const q = val('ask')
      if (!q) return
      this.askText = q
      this.work(L('Thinking'), signal => askRunner(run, q, {
        signal,
        onText: t => { this.streaming = t; const f = this.root?.querySelector('.vtm-run-feed .is-ask .vtm-cost-prose'); if (f) f.innerHTML = renderMarkdown(t).html; else this.draw() }
      }).then(r => { this.askText = ''; return r }))
    })
    on('[name="note"]', e => {
      if (e.key !== 'Enter') return
      const t = e.target.value.trim()
      if (!t) return
      logNote(run, t, /\b(roll|rolled|successes?|messy|bestial|crit)/i.test(t) ? 'roll' : 'note')
    }, 'keydown')

    // 1.1.0: rolls
    on('[data-pool]', (e, n) => {
      e.preventDefault(); e.stopPropagation()
      const box = root.getBoundingClientRect()
      const b = n.getBoundingClientRect()
      this.pick = { pool: n.dataset.pool, from: n.dataset.from ?? '', approach: n.dataset.approach ?? '', x: Math.min(b.left - box.left, box.width - 330), y: b.bottom - box.top + 4 }
      this.draw()
    })
    on('[data-pickclose]', () => { this.pick = null; this.draw() })
    const ask = how => async (e, n) => {
      const p = this.pick
      this.pick = null
      await requestRoll(run, { actorId: n.dataset.rollask ?? n.dataset.rollhere, pool: p.pool, from: p.from, approach: p.approach, how })
      if (how === 'ask') ui.notifications.info(L('RollAsked'))
      this.draw()
    }
    on('[data-rollask]', ask('ask'))
    on('[data-rollhere]', ask('here'))
    if (this.away) { this.away.el.removeEventListener('mousedown', this.away.fn); this.away = null }
    if (this.pick) {
      const fn = ev => { if (!ev.target.closest?.('.vtm-run-pick') && !ev.target.closest?.('[data-pool]')) { this.pick = null; this.draw() } }
      root.addEventListener('mousedown', fn)
      this.away = { el: root, fn }
    }

    // 1.1.0: Beast watch, people, the name pocket
    on('[data-fitbeast]', (e, n) => this.work(L('FittingBeast'), (signal, onStatus) => fitBeast(run, n.dataset.fitbeast, { signal, onStatus })))
    this.openPeople ??= new Set()
    on('[data-person]', (e, n) => { n.open ? this.openPeople.add(n.dataset.person) : this.openPeople.delete(n.dataset.person) }, 'toggle')
    on('[data-remembers]', (e, n) => setRemembers(n.dataset.remembers, n.dataset.actor, n.value), 'change')
    on('[data-makesheet]', (e, n) => this.work(L('MakingSheet', { name: n.dataset.makesheet }), () => makeSheet(run, n.dataset.makesheet).then(a => { ui.notifications.info(L('SheetMade', { name: a.name })); a.sheet?.render(true) })))
    on('[data-pocketwho]', (e, n) => { this.pocketWho[n.dataset.pocketwho] = n.value }, 'input')
    on('[data-pockettalk]', (e, n) => {
      const name = n.dataset.pockettalk
      const who = this.pocketWho[name] ?? ''
      this.work(L('Talking', { name }), (signal, onStatus) => writeDialogue(run, name, { situation: [who && `${name} is ${who}`, run.where && `at ${run.where}`].filter(Boolean).join(', '), signal, onStatus }).then(async r => { await usePocket(run, name); return r }))
    })
    on('[data-pocketsheet]', (e, n) => {
      const name = n.dataset.pocketsheet
      this.work(L('MakingSheet', { name }), () => makeSheet(run, name, { who: this.pocketWho[name] ?? '' }).then(async a => { await usePocket(run, name); ui.notifications.info(L('SheetMade', { name: a.name })); a.sheet?.render(true) }))
    })
    on('[data-pocketskip]', (e, n) => skipPocket(run, n.dataset.pocketskip))
    on('[data-act="pocket-fill"]', () => fillPocket(run).catch(err => { this.error = err.message; this.draw() }))

    // feed
    on('[data-toggle]', (e, n) => { if (e.target.closest('button')) return; const id = n.dataset.toggle; this.open.has(id) ? this.open.delete(id) : this.open.add(id); this.draw() })
    on('[data-pin]', (e, n) => { const x = run.log.find(y => y.id === n.dataset.pin); if (x) { x.pinned = !x.pinned; touchRun() } })
    on('[data-delentry]', (e, n) => { run.log = run.log.filter(y => y.id !== n.dataset.delentry); touchRun() })
    on('[data-entrynote]', (e, n) => { const x = run.log.find(y => y.id === n.dataset.entrynote); if (x && x.note !== n.value) { x.note = n.value.slice(0, 1000); touchRun() } }, 'change')
    on('[data-post]', async (e, n) => {
      const [id, part] = n.dataset.post.split(':')
      const x = run.log.find(y => y.id === id)
      if (!x) return
      const text = part === 'appearance' ? x.data.appearance : x.kind === 'dialogue' ? readAloudOf(x) : (x.kind === 'mission' ? x.data.pitch : readAloudOf(x))
      await postToChat(text, { speaker: n.dataset.speaker ?? '' })
      ui.notifications.info(L('Posted'))
    })
    on('[data-postline]', async (e, n) => { await postToChat(n.dataset.postline, { speaker: n.dataset.speaker ?? '' }); ui.notifications.info(L('Posted')) })
    on('[data-said]', (e, n) => { this.said[n.dataset.said] = { ...(this.said[n.dataset.said] ?? { result: '' }), text: n.value } }, 'input')
    on('[data-said]', (e, n) => { if (e.key === 'Enter') { e.preventDefault(); root.querySelector(`[data-answer="${n.dataset.said}"]`)?.click() } }, 'keydown')
    on('[data-saidresult]', (e, n) => { this.said[n.dataset.saidresult] = { ...(this.said[n.dataset.saidresult] ?? { text: '' }), result: n.value } }, 'change')
    on('[data-usebranch]', (e, n) => {
      const id = n.dataset.usebranch
      this.said[id] = { text: n.dataset.approach, result: n.dataset.result }
      this.draw()
      const box = this.root.querySelector(`[data-said="${id}"]`)
      box?.focus(); box?.scrollIntoView({ block: 'center' })
    })
    on('[data-answer]', (e, n) => {
      const id = n.dataset.answer
      const s = this.said[id] ?? { text: '', result: '' }
      if (!s.text?.trim()) return
      this.work(L('Answering'), (signal, onStatus) => continueDialogue(run, id, s.text.trim(), { result: s.result, signal, onStatus }).then(() => { delete this.said[id]; this.open.add(id) }))
    })
  }
}
