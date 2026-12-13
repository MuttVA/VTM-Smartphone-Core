/**
 * VtM Chronicle Suite — Co-Storyteller: the Tonight tab (running the night)
 *
 * Pick a session journal (a run sheet sent from Prep, or any Forge session)
 * and start the night. The pane follows the run sheet: the beat you're in
 * with its stakes, read-alouds, rolls and fail-forward, and one-tap help (an
 * SPC's reaction in their own voice, describe the scene, a ruling, a
 * complication, an improvised SPC, off script, a pace check). The side keeps
 * the alerts (messy criticals, bestial failures, Hunger 4+, Stains, frenzy,
 * breaches), who is short on the spotlight, Hunger and Heat with one-click
 * pushes, the run sheet's clocks for the Night Desk, the reserves and your
 * notes. At Dawn it writes the recap, proposes the cards that bring the
 * chronicle up to date, and seeds the next prep.
 */

import { isConfigured } from './forge-bridge.js'
import { runTurn } from './agent.js'
import { newConversation, loadConversation, saveConversation, MODULE_ID } from './store.js'
import { renderMarkdown, escapeHtml as esc } from './markdown.js'
import { tablePcs } from './prep-world.js'
import { runSheetSummary } from './prep.js'
import { sessionJournals, getNight, nightJournal, nightSession, nightSheet, startNight, endNight, markBeat, addNote, useReserve, dismissAlert, giveSpotlight, setDawn, saveDawnRecap, postNow, pushHunger, heatAvailable, heatNow, pushHeat, deskAvailable, pushClock, openNightDesk, onNight, saveNight } from './live-world.js'
import { spotlight, paceNow, paceLine, helpPrompt, dawnPrompt, nextSeed, recapPart } from './live.js'
import { panelHtml, bindPanel } from './card-panel.js'
import { sendPhone, sendPost, scoutPlace, scoutAvailable, phoneAvailable, feedAvailable } from './suite.js'
import { saveSeeds } from './loop-world.js'

const L = (k, data) => (data ? game.i18n.format(`${MODULE_ID}.${k}`, data) : game.i18n.localize(`${MODULE_ID}.${k}`))
const setting = (k, fallback) => { try { return game.settings.get(MODULE_ID, k) } catch { return fallback } }
const HELP = [['describe', 'fa-eye'], ['ruling', 'fa-dice-d10'], ['complication', 'fa-bolt'], ['improv', 'fa-user-plus'], ['offscript', 'fa-route'], ['pace', 'fa-stopwatch']]

export function newLiveState () {
  return { what: '', note: '', spc: '', help: null, cards: [], busy: '', error: '', abort: null, sideScroll: 0, unsub: null, timer: null, kind: '' }
}

const fmtTime = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const sevIcon = { danger: 'fa-circle-exclamation', warn: 'fa-triangle-exclamation', info: 'fa-circle-info', good: 'fa-circle-check' }

function picker () {
  const list = sessionJournals()
  return `<div class="vtm-cost-scroll vtm-cost-form">
    <p class="vtm-cost-hint">${L('Live.Hint')}</p>
    ${list.length ? `<ul class="vtm-cost-drafts">${list.map(s => `<li><button type="button" class="vtm-cost-btn ${s.runSheet ? 'vtm-cost-primary' : ''}" data-livestart="${s.id}"><i class="fa-solid fa-moon"></i> ${L('Live.Run')}</button> <b>${esc(s.name)}</b> <span class="vtm-cost-quiet">${s.at ? new Date(s.at).toLocaleDateString([], { month: 'short', day: 'numeric' }) : ''}${s.runSheet ? ` · ${L('Live.HasRunSheet')}` : ''}${s.wrapped ? ` · ${L('Live.Wrapped')}` : ''}</span></li>`).join('')}</ul>` : `<p class="vtm-cost-quiet">${L('Live.NoSessions')}</p>`}
    <div class="vtm-cost-row"><button type="button" class="vtm-cost-btn" data-tab="prep"><i class="fa-solid fa-clapperboard"></i> ${L('Live.GoPrep')}</button></div>
  </div>`
}

/** 0.8: this beat's texts and news from the run sheet, each with a one-click Send now (the click is the approval). */
function phoneHandouts (b, sheet) {
  const list = (sheet?.handouts ?? []).map((h, i) => ({ h, i })).filter(({ h }) => h.beat === b.id && ((h.kind === 'phone' && phoneAvailable()) || (h.kind === 'news' && feedAvailable())))
  if (!list.length) return ''
  return `<div class="vtm-cost-livephones">${list.map(({ h, i }) => `<div class="vtm-cost-handout is-${h.kind}"><span class="vtm-cost-quiet">${esc(h.kind === 'phone' ? `Text · ${h.from} → ${h.to}` : `Nightfeed · ${h.from || 'news'}`)}</span><p>${esc(h.text).replace(/\n/g, '<br>')}</p><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-livesend="${i}"><i class="fa-solid fa-paper-plane"></i> ${L('Live.SendNow')}</button></div>`).join('')}</div>`
}

function beatCard (b, sheet, n) {
  if (!b) return `<p class="vtm-cost-quiet">${L('Live.NoBeat')}</p>`
  // The SPCs in the scene (the player characters are in it too, but they speak for themselves)
  const pcNames = new Set(tablePcs().map(p => p.name.toLowerCase()))
  const spcs = b.participants.filter(p => p.name && !pcNames.has(p.name.toLowerCase()))
  const passages = []
  const ra = (text, speaker = '') => {
    if (!text) return ''
    passages.push({ text, speaker })
    return `<blockquote class="vtm-cost-readaloud">${esc(text).replace(/\n/g, '<br>')}<button type="button" class="vtm-cost-link" data-livepost="b:${passages.length - 1}"><i class="fa-solid fa-comment"></i> ${L('Live.Post')}</button></blockquote>`
  }
  const html = `<article class="vtm-cost-livebeat">
    <header><span class="vtm-cost-beat-id">${esc(b.id)}</span> <strong>${esc(b.title)}</strong>${b.location ? ` <span class="vtm-cost-quiet">· ${esc(b.location.name)}</span>` : ''}${b.mood ? ` <span class="vtm-cost-key">${esc(b.mood)}</span>` : ''}</header>
    ${b.question ? `<p class="vtm-cost-stakes"><b>${L('Live.Stakes')}</b> ${esc(b.question)}</p>` : ''}
    ${ra(b.readAloud)}
    ${b.setup ? `<details><summary>${L('Live.Setup')}</summary><div class="vtm-cost-gm">${esc(b.setup).replace(/\n/g, '<br>')}</div></details>` : ''}
    ${spcs.length ? `<div class="vtm-cost-row vtm-cost-who">${spcs.map(p => `<button type="button" class="vtm-cost-btn vtm-cost-ghost" data-livespc="${esc(p.name)}" title="${esc(p.agenda)}"><i class="fa-solid fa-masks-theater"></i> ${esc(L('Live.React', { name: p.name }))}</button>`).join('')}</div>` : ''}
    ${b.branches.length ? `<table class="vtm-cost-branches"><tbody>${b.branches.map(x => `<tr><td>${esc(x.label)}</td><td>${esc(x.roll || '—')}</td><td>${esc(x.outcome)}</td></tr>`).join('')}</tbody></table>` : ''}
    ${b.exit ? `<p><b>${L('Live.Win')}</b> ${esc(b.exit.onSuccess || '—')}<br><b>${L('Live.FailForward')}</b> ${esc(b.exit.onFailure || '—')}</p>` : ''}
    ${b.secrets ? `<p class="vtm-cost-quiet"><b>${L('Live.Secret')}</b> ${esc(b.secrets)}</p>` : ''}
    ${b.ifIgnored ? `<p class="vtm-cost-quiet"><b>${L('Live.IfSkipped')}</b> ${esc(b.ifIgnored)}</p>` : ''}
    ${sheet?.feeding?.beat === b.id ? `<p class="vtm-cost-feeding"><i class="fa-solid fa-droplet"></i> <b>${L('Live.Feeding')}</b> ${esc([sheet.feeding.who, sheet.feeding.where, sheet.feeding.pool, sheet.feeding.complication].filter(Boolean).join(' · '))}</p>` : ''}
    ${(sheet?.masquerade ?? []).filter(m => m.beat === b.id).map(m => `<p class="vtm-cost-feeding"><i class="fa-solid fa-mask"></i> <b>${L('Live.Masquerade')}</b> ${esc([m.risk, m.breach && `Breach: ${m.breach}`].filter(Boolean).join(' · '))}</p>`).join('')}
    ${phoneHandouts(b, sheet)}
    ${b.location?.name && scoutAvailable() ? `<p class="vtm-cost-row"><button type="button" class="vtm-cost-link" data-livescout="${esc(b.id)}"><i class="fa-solid fa-image"></i> ${L('Live.Picture', { place: b.location.name })}</button></p>` : ''}
  </article>`
  return { html, passages }
}

function side (app, n, session, sheet) {
  const ls = app.tonight
  const pcs = tablePcs()
  const spot = spotlight(n, pcs)
  const heat = heatAvailable()
  const clocks = session?.clocks ?? []
  return `<aside class="vtm-cost-liveside">
    <h4>${L('Live.Alerts')}</h4>
    ${n.alerts.length ? `<ul class="vtm-cost-alerts">${n.alerts.slice().reverse().slice(0, 14).map(a => `<li class="is-${a.severity}"><i class="fa-solid ${sevIcon[a.severity] ?? 'fa-circle-info'}"></i><div><b>${esc(a.title)}</b><span class="vtm-cost-quiet">${fmtTime(a.at)}${a.detail ? ` · ${esc(a.detail)}` : ''}</span></div><span class="vtm-cost-alert-acts"><button type="button" class="vtm-cost-link" data-livealert="${esc(a.id)}" ${ls.busy ? 'disabled' : ''}>${L('Live.HelpMe')}</button><button type="button" class="vtm-cost-link" data-livedismiss="${esc(a.id)}" title="${L('Dismiss')}"><i class="fa-solid fa-xmark"></i></button></span></li>`).join('')}</ul>` : `<p class="vtm-cost-quiet">${L('Live.NoAlerts')}</p>`}
    <h4>${L('Live.Spotlight')}</h4>
    ${spot.map(s => `<div class="vtm-cost-spot ${s.short ? 'is-short' : ''}"><span>${esc(s.name)}</span><span class="vtm-cost-quiet">${esc(L('Live.SpotLine', { n: Math.round(s.n), m: s.quietFor }))}</span><button type="button" class="vtm-cost-link" data-livespot="${s.id}" title="${L('Live.GiveSpot')}"><i class="fa-solid fa-plus"></i></button></div>`).join('') || `<p class="vtm-cost-quiet">${L('Prep.NoPcs')}</p>`}
    ${deskAvailable() ? `<h4>${L('Live.Table')}</h4><p class="vtm-cost-quiet">${L('Live.OnDesk')} <button type="button" class="vtm-cost-link" data-act="live-desk">${L('Live.OpenDesk')}</button></p>` : `<h4>${L('Live.Table')}</h4>
    ${pcs.map(p => `<div class="vtm-cost-hungerrow"><span>${esc(p.name)}</span><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-livehunger="${p.id}:-1">−</button><span class="vtm-cost-chip-s ${p.hunger >= 4 ? 'is-hot' : p.hunger >= 3 ? 'is-warm' : ''}"><i class="fa-solid fa-droplet"></i> ${p.hunger}</span><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-livehunger="${p.id}:1">+</button></div>`).join('')}
    ${heat ? `<div class="vtm-cost-hungerrow"><span>${L('Live.Heat')}</span><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-liveheat="-1">−</button><span class="vtm-cost-chip-s ${heatNow() >= 4 ? 'is-hot' : heatNow() >= 2 ? 'is-warm' : ''}"><i class="fa-solid fa-fire"></i> ${heatNow()}</span><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-liveheat="1">+</button></div>` : ''}`}
    ${clocks.length ? `<h4>${L('Live.Clocks')}</h4>${clocks.map((c, i) => `<div class="vtm-cost-hungerrow"><span>${esc(c.name)}</span>${deskAvailable() ? `<button type="button" class="vtm-cost-btn vtm-cost-ghost" data-liveclock="${i}" title="${L('Live.ClockHint')}"><i class="fa-solid fa-clock"></i> ${L('Live.Tick')}</button>` : `<span class="vtm-cost-quiet">${c.progress}/${c.segments}</span>`}</div>`).join('')}${deskAvailable() ? `<button type="button" class="vtm-cost-link" data-act="live-desk">${L('Live.OpenDesk')}</button>` : ''}` : ''}
    ${sheet?.reserves?.length ? `<h4>${L('Live.Reserves')}</h4>${sheet.reserves.map((r, i) => `<label class="vtm-cost-ripe ${n.used.includes(r.complication) ? 'is-off' : ''}"><input type="checkbox" data-livereserve="${i}" ${n.used.includes(r.complication) ? 'checked' : ''}><span>${esc(r.complication)}${r.use ? ` <span class="vtm-cost-quiet">${esc(r.use)}</span>` : ''}</span></label>`).join('')}` : ''}
    <h4>${L('Live.Notes')}</h4>
    <input type="text" class="vtm-cost-input" name="liveNote" value="${esc(ls.note)}" placeholder="${esc(L('Live.NotePlaceholder'))}">
    <ul class="vtm-cost-notes">${n.notes.slice().reverse().slice(0, 8).map(x => `<li><span class="vtm-cost-quiet">${fmtTime(x.at)}</span> ${esc(x.text)}</li>`).join('')}</ul>
  </aside>`
}

function helpPanel (app) {
  const ls = app.tonight
  const h = ls.help
  if (!h) return ''
  const body = h.text ? renderMarkdown(h.text, { readAloudButton: '<button type="button" class="vtm-cost-tochat" data-livepost="h:{i}"><i class="fa-solid fa-comment"></i> ' + L('Live.Post') + '</button>' }).html : '<span class="vtm-cost-dots"><i></i><i></i><i></i></span>'
  return `<section class="vtm-cost-help ${h.kind === 'dawn' ? 'is-dawn' : ''}">
    <header class="vtm-cost-row"><b>${esc(h.label)}</b><span class="vtm-cost-grow"></span>${ls.busy ? `<span class="vtm-cost-quiet"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(ls.busy)}</span> <button type="button" class="vtm-cost-link" data-act="live-stop">${L('Stop')}</button>` : `<button type="button" class="vtm-cost-link" data-act="live-closehelp">${L('Live.Close')}</button>`}</header>
    <div class="vtm-cost-prose vtm-cost-helpbody">${body}</div>
    ${h.kind === 'dawn' && !ls.busy && h.text ? `<div class="vtm-cost-row"><button type="button" class="vtm-cost-btn vtm-cost-primary" data-act="live-saverecap" ${getNight()?.dawn?.saved ? 'disabled' : ''}><i class="fa-solid fa-book"></i> ${L(getNight()?.dawn?.saved ? 'Live.RecapSaved' : 'Live.SaveRecap')}</button><button type="button" class="vtm-cost-btn" data-act="live-seed"><i class="fa-solid fa-seedling"></i> ${L('Live.Seed')}</button><button type="button" class="vtm-cost-btn" data-act="live-end"><i class="fa-solid fa-sun"></i> ${L('Live.End')}</button></div>` : ''}
  </section>`
}

export function drawLive (app) {
  const ls = app.tonight
  const n = getNight()
  if (!n) return picker()
  const session = nightSession()
  const sheet = nightSheet()
  const beats = session?.beats ?? []
  const pace = paceNow(n, sheet ?? {}, beats)
  const b = pace.beat
  const card = beatCard(b, sheet, n)
  ls.passages = card.passages ?? []
  const spcs = session?.npcNotes ?? []
  const behind = pace.drift > 10 ? 'is-behind' : pace.drift < -10 ? 'is-ahead' : 'is-on'
  return `<div class="vtm-cost-live">
    <section class="vtm-cost-scroll vtm-cost-livemain">
      <div class="vtm-cost-row vtm-cost-livehead">
        <span class="vtm-cost-pacechip ${behind}" title="${esc(paceLine(pace, sheet?.minutes))}"><i class="fa-solid fa-stopwatch"></i> ${esc(L('Live.Elapsed', { m: pace.elapsed, total: sheet?.minutes || pace.total || '?' }))}${pace.drift > 10 ? ` · ${esc(L('Live.Behind', { m: pace.drift }))}` : pace.drift < -10 ? ` · ${esc(L('Live.Ahead', { m: -pace.drift }))}` : ''}</span>
        <span class="vtm-cost-grow"></span>
        <button type="button" class="vtm-cost-btn" data-act="live-dawn" ${ls.busy || !isConfigured() ? 'disabled' : ''}><i class="fa-solid fa-sun"></i> ${L('Live.Dawn')}</button>
        <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="live-end" title="${esc(L('Live.EndHint'))}"><i class="fa-solid fa-power-off"></i></button>
      </div>
      ${beats.length ? `<nav class="vtm-cost-beatnav">${beats.map((x, i) => `<button type="button" class="${b?.id === x.id ? 'is-active' : n.beats.some(y => y.id === x.id) ? 'is-done' : ''}" data-livebeat="${esc(x.id)}" title="${esc(x.title)}">${esc(x.id)}<span>${esc(x.title)}</span>${(sheet?.pacing ?? []).find(p => p.beat === x.id) ? `<em>${sheet.pacing.find(p => p.beat === x.id).minutes}′</em>` : ''}</button>`).join('')}</nav>` : ''}
      ${b && pace.planned ? `<div class="vtm-cost-beatbar"><span style="width:${Math.min(100, Math.round(100 * pace.inBeat / pace.planned))}%" class="${pace.inBeat > pace.planned ? 'is-over' : ''}"></span></div>` : ''}
      ${!b && session?.opening ? `<article class="vtm-cost-livebeat"><header><strong>${L('Live.Opening')}</strong></header><blockquote class="vtm-cost-readaloud">${esc(session.opening).replace(/\n/g, '<br>')}<button type="button" class="vtm-cost-link" data-livepost="o:0"><i class="fa-solid fa-comment"></i> ${L('Live.Post')}</button></blockquote></article>` : ''}
      ${typeof card === 'string' ? card : card.html}
      <div class="vtm-cost-helpbar">
        <input type="text" class="vtm-cost-input" name="liveWhat" value="${esc(ls.what)}" placeholder="${esc(L('Live.WhatPlaceholder'))}">
        <div class="vtm-cost-row">
          ${spcs.length ? `<select class="vtm-cost-input vtm-cost-spcpick" name="liveSpc"><option value="">${L('Live.PickSpc')}</option>${spcs.map(s => `<option value="${esc(s.name)}" ${ls.spc === s.name ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select><button type="button" class="vtm-cost-btn" data-livehelp="spc" ${ls.busy || !isConfigured() ? 'disabled' : ''}><i class="fa-solid fa-masks-theater"></i> ${L('Live.Help.spc')}</button>` : ''}
          ${HELP.map(([k, icon]) => `<button type="button" class="vtm-cost-btn" data-livehelp="${k}" ${ls.busy || !isConfigured() ? 'disabled' : ''}><i class="fa-solid ${icon}"></i> ${L(`Live.Help.${k}`)}</button>`).join('')}
        </div>
      </div>
      ${ls.error ? `<p class="vtm-cost-error">${esc(ls.error)}</p>` : ''}
      ${helpPanel(app)}
      ${panelHtml(app, ls.cards, 'live', { busy: !!ls.busy })}
    </section>
    ${side(app, n, session, sheet)}
  </div>`
}

/** Ask the Co-Storyteller during the night: one turn on the night's own conversation, shown in the help panel. */
async function ask (app, prompt, { label, kind = 'help', depth = 'quick', speaker = '' } = {}) {
  const ls = app.tonight
  const n = getNight()
  if (!n || ls.busy) return
  if (!isConfigured()) { ls.error = L('NotConfigured'); return app.draw() }
  let convo = ls.convo?.id && ls.convo.id === n.convoId ? ls.convo : (n.convoId && loadConversation(n.convoId)) || null
  if (!convo) { convo = newConversation({ depth }); convo.title = L('Live.ConvoTitle', { title: n.title }) }
  ls.convo = convo
  ls.help = { label, kind, text: '', speaker }
  ls.error = ''
  ls.busy = L('Live.Thinking')
  ls.abort = new AbortController()
  app.draw()
  app.root?.querySelector('.vtm-cost-help')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  let raf = 0
  const paint = () => {
    raf = 0
    const el = app.root?.querySelector('.vtm-cost-helpbody')
    if (el) el.innerHTML = renderMarkdown(ls.help?.text ?? '').html
    const st = app.root?.querySelector('.vtm-cost-help header .vtm-cost-quiet')
    if (st) st.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${esc(ls.busy)}`
  }
  const before = convo.messages.length
  try {
    const out = await runTurn(convo, { table: true,
      message: prompt,
      depth,
      signal: ls.abort.signal,
      onEvent: ev => {
        if (ev.type === 'status') ls.busy = ev.text
        if (ev.type === 'text' && ls.help) ls.help.text = ev.text
        if (!raf) raf = requestAnimationFrame(paint)
      }
    })
    ls.help.text = out.content
    ls.cards = [...ls.cards.filter(c => c.status === 'pending'), ...out.cards]
    convo.id = await saveConversation(convo, { name: setting('personaName', '') || L('DefaultName') })
    if (n.convoId !== convo.id) { n.convoId = convo.id; saveNight() }
    if (kind === 'dawn') {
      setDawn(out.content)
      await saveSeeds({ journalId: n.journalId, title: n.title, text: nextSeed(out.content) })
    }
    game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('message')
  } catch (err) {
    console.error(`${MODULE_ID} |`, err)
    convo.messages.splice(before)
    ls.error = ls.abort?.signal.aborted ? L('Prep.Stopped') : err.message
    if (!ls.help?.text) ls.help = null
  }
  if (raf) cancelAnimationFrame(raf)
  ls.busy = ''
  ls.abort = null
  app.draw()
}

/**
 * One-tap help from outside the window (the Night Desk's Tonight tab, 0.6): the same prompts as the buttons here, answered in this
 * window's help panel. `kind`: one of HELP_KINDS or 'alert' (with `alertId`) or 'spc' (with `spc`, an SPC name from the run sheet).
 */
export function runHelp (app, kind, { alertId = '', spc = '', what = '' } = {}) {
  const n = getNight()
  if (!n) return false
  const session = nightSession()
  const sheet = nightSheet()
  const beats = session?.beats ?? []
  const p = paceNow(n, sheet ?? {}, beats)
  const ctx = { beat: p.beat, what: String(what || app.tonight.what || '').trim(), pace: paceLine(p, sheet?.minutes) }
  if (kind === 'alert') {
    const a = n.alerts.find(x => x.id === alertId)
    if (!a) return false
    ask(app, helpPrompt('alert', { ...ctx, alert: a }), { label: a.title })
    return true
  }
  if (kind === 'spc') {
    if (!spc) return false
    app.tonight.spc = spc
    const dossier = (session?.npcNotes ?? []).find(s => s.name === spc) ?? spc
    ask(app, helpPrompt('spc', { ...ctx, spc: dossier }), { label: L('Live.React', { name: spc }), speaker: spc })
    return true
  }
  if (!HELP.some(([k]) => k === kind)) return false
  ask(app, helpPrompt(kind, ctx), { label: L(`Live.Help.${kind}`) })
  return true
}

export function bindLive (app, on) {
  const ls = app.tonight
  const root = app.root
  const redraw = () => app.draw()
  // Redraw on what the table does, and once a minute for the clock (not while typing)
  if (!ls.unsub) {
    let pending = 0
    ls.unsub = onNight(() => {
      if (app.tab !== 'live' || !app.rendered) return
      clearTimeout(pending)
      pending = setTimeout(() => { if (!app.root?.contains(document.activeElement) || !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) app.draw() }, 500)
    })
    ls.timer = setInterval(() => { if (app.tab === 'live' && app.rendered && !ls.busy && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName ?? '')) app.draw() }, 60000)
  }
  const sideEl = root.querySelector('.vtm-cost-liveside')
  if (sideEl) { sideEl.scrollTop = ls.sideScroll; sideEl.addEventListener('scroll', () => { ls.sideScroll = sideEl.scrollTop }) }

  on('[data-livestart]', async (e, n) => { try { await startNight(n.dataset.livestart); ls.help = null; ls.cards = []; ls.convo = null } catch (err) { ls.error = err.message } redraw() })
  const n = getNight()
  if (!n) return
  const session = nightSession()
  const sheet = nightSheet()
  const beats = session?.beats ?? []
  const pcs = () => tablePcs()

  on('[data-livebeat]', (e, b) => markBeat(b.dataset.livebeat))
  on('[name="liveWhat"]', (e, el) => { ls.what = el.value }, 'input')
  on('[name="liveSpc"]', (e, el) => { ls.spc = el.value }, 'change')
  on('[name="liveNote"]', (e, el) => { ls.note = el.value }, 'input')
  root.querySelector('[name="liveNote"]')?.addEventListener('keydown', async e => {
    if (e.key !== 'Enter' || !ls.note.trim()) return
    const t = ls.note
    ls.note = ''
    await addNote(t)
    root.querySelector('[name="liveNote"]')?.focus()
  })
  const ctx = () => ({ beat: paceNow(n, sheet ?? {}, beats).beat, what: ls.what.trim(), pace: paceLine(paceNow(n, sheet ?? {}, beats), sheet?.minutes) })
  const dossier = name => (session?.npcNotes ?? []).find(s => s.name === name) ?? name
  on('[data-livehelp]', (e, b) => {
    const kind = b.dataset.livehelp
    if (kind === 'spc' && !ls.spc) return ui.notifications.warn(L('Live.PickSpcFirst'))
    const c = { ...ctx(), spc: kind === 'spc' ? dossier(ls.spc) : null }
    ask(app, helpPrompt(kind, c), { label: kind === 'spc' ? L('Live.React', { name: ls.spc }) : L(`Live.Help.${kind}`), speaker: kind === 'spc' ? ls.spc : '' })
  })
  on('[data-livespc]', (e, b) => {
    ls.spc = b.dataset.livespc
    ask(app, helpPrompt('spc', { ...ctx(), spc: dossier(ls.spc) }), { label: L('Live.React', { name: ls.spc }), speaker: ls.spc })
  })
  on('[data-livealert]', (e, b) => {
    const a = n.alerts.find(x => x.id === b.dataset.livealert)
    if (a) ask(app, helpPrompt('alert', { ...ctx(), alert: a }), { label: a.title })
  })
  on('[data-livedismiss]', (e, b) => dismissAlert(b.dataset.livedismiss))
  on('[data-livespot]', (e, b) => giveSpotlight(b.dataset.livespot))
  on('[data-livehunger]', async (e, b) => { const [id, by] = b.dataset.livehunger.split(':'); await pushHunger(id, Number(by)); redraw() })
  on('[data-liveheat]', async (e, b) => { await pushHeat(Number(b.dataset.liveheat)); redraw() })
  on('[data-liveclock]', async (e, b) => {
    const c = session?.clocks?.[Number(b.dataset.liveclock)]
    if (!c) return
    const got = await pushClock(c, { tick: 1 })
    if (got) ui.notifications.info(L('Live.ClockTicked', { name: got.name, filled: got.filled, size: got.size }))
  })
  on('[data-act="live-desk"]', () => openNightDesk())
  on('[data-livereserve]', (e, b) => { const r = sheet?.reserves?.[Number(b.dataset.livereserve)]; if (r) useReserve(r.complication) }, 'change')
  on('[data-livepost]', async (e, b) => {
    const [where, i] = b.dataset.livepost.split(':')
    let text = ''
    let speaker = ''
    if (where === 'o') text = session?.opening ?? ''
    if (where === 'b') ({ text, speaker } = ls.passages?.[Number(i)] ?? {})
    if (where === 'h') { text = renderMarkdown(ls.help?.text ?? '').passages[Number(i)] ?? ''; speaker = ls.help?.speaker ?? '' }
    if (!text) return
    await postNow(text, { speaker })
    ui.notifications.info(L('Live.Posted'))
  })
  on('[data-livesend]', async (e, b) => {
    const h = sheet?.handouts?.[Number(b.dataset.livesend)]
    if (!h) return
    b.disabled = true
    try {
      const line = h.kind === 'phone'
        ? await sendPhone({ from: h.from, to: h.to, how: 'text', text: h.text, when: 'now' })
        : await sendPost({ by: h.from || 'Las Vegas Local News', text: h.title && !h.text.startsWith(h.title) ? `${h.title}\n\n${h.text}` : h.text, news: 'yes', when: 'now' })
      ui.notifications.info(line.charAt(0).toUpperCase() + line.slice(1))
      addNote?.(`Sent: ${line}`)
    } catch (err) { ui.notifications.error(err.message); b.disabled = false }
  })
  on('[data-livescout]', (e, x) => { const b = session?.beats?.find(y => y.id === x.dataset.livescout); if (b?.location?.name) scoutPlace(b.location.name, b.location.description) })
  on('[data-act="live-stop"]', () => ls.abort?.abort())
  on('[data-act="live-closehelp"]', () => { ls.help = null; redraw() })
  on('[data-act="live-dawn"]', () => {
    const spot = spotlight(n, pcs())
    const summary = session ? runSheetSummary({ session, sheet: sheet ?? { pcs: [], pacing: [], reserves: [], feeding: null } }) : ''
    ask(app, dawnPrompt({ title: n.title, summary, notes: n.notes, alerts: n.alerts, beats: n.beats, spot, used: n.used }), { label: L('Live.Dawn'), kind: 'dawn', depth: 'normal' })
  })
  on('[data-act="live-saverecap"]', async () => {
    const text = recapPart(ls.help?.text ?? getNight()?.dawn?.text ?? '')
    if (!text) return
    await saveDawnRecap(text)
    ui.notifications.info(L('Live.RecapSavedNote'))
    redraw()
  })
  on('[data-act="live-seed"]', () => {
    const seed = nextSeed(ls.help?.text ?? getNight()?.dawn?.text ?? '')
    app.prep.draft = null
    app.prep.cards = []
    app.prep.request = seed ? `${L('Live.SeedLead', { title: n.title })}\n${seed}` : ''
    app.prep.seeded = !!seed
    app.tab = 'prep'
    redraw()
  })
  on('[data-act="live-end"]', async () => {
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('Live.End') }, content: `<p>${L('Live.EndConfirm')}</p>` })
    if (!ok) return
    await endNight()
    ls.help = null
    ls.cards = []
    ls.convo = null
    app.tab = 'overview'
    redraw()
  })
  bindPanel(app, 'live', ls, { redraw, after: async () => { if (ls.convo?.id) await saveConversation(ls.convo, { name: setting('personaName', '') || L('DefaultName') }) } })
}
