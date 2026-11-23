/**
 * VtM Chronicle Suite — Co-Storyteller: the Overview tab (the chronicle loop)
 *
 * The first tab ties the others into one cycle: City → Prep → Tonight → Dawn
 * and round again. A strip shows where each stage stands, one card names the
 * next step with a button that goes straight there (finish a prep, run the
 * session that is ready, save a Dawn recap left unsaved, apply Dawn's cards,
 * prep from the seeds Dawn left, fill the city's gaps), and below it the
 * other things waiting, the city's gaps and the sessions played and planned.
 */

import { chronicleCity, isConfigured, forgeApi } from './forge-bridge.js'
import { areaName } from './board.js'
import { chronicleLoop, sessionHistory } from './loop.js'
import { loopSnapshot, getSeeds } from './loop-world.js'
import { loadDraft } from './prep-world.js'
import { getNight, startNight } from './live-world.js'
import { renderMarkdown, escapeHtml as esc } from './markdown.js'
import { MODULE_ID } from './store.js'

const L = (k, data) => (data ? game.i18n.format(`${MODULE_ID}.${k}`, data) : game.i18n.localize(`${MODULE_ID}.${k}`))
const STAGES = [['city', 'fa-city'], ['prep', 'fa-clapperboard'], ['live', 'fa-moon'], ['dawn', 'fa-sun']]
const STATUS_ICON = { running: 'fa-moon', wrapped: 'fa-circle-check', 'dawn-unsaved': 'fa-sun', 'no-dawn': 'fa-sun', unplayed: 'fa-clapperboard' }
const ACT_ICON = { tab: 'fa-arrow-right', resume: 'fa-sun', convo: 'fa-layer-group', run: 'fa-moon', draft: 'fa-clapperboard', seeds: 'fa-seedling', 'prep-new': 'fa-plus' }
const day = t => (t ? new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '')

export function drawOverview (app) {
  let snap
  try { snap = loopSnapshot() } catch (err) {
    console.error(`${MODULE_ID} |`, err)
    return `<div class="vtm-cost-scroll vtm-cost-form"><p class="vtm-cost-error">${esc(err.message)}</p></div>`
  }
  const loop = chronicleLoop(snap)
  app.loopSteps = [loop.next, ...loop.also]
  const strip = STAGES.map(([id, icon], i) => {
    const s = loop.stages.find(x => x.id === id)
    return `${i ? '<i class="fa-solid fa-chevron-right vtm-cost-loop-arrow"></i>' : ''}<button type="button" class="vtm-cost-stage is-${s.state}" data-tab="${id === 'dawn' ? 'live' : id}"><i class="fa-solid ${icon}"></i><span><b>${L(`Loop.Stage.${id}`)}</b><small>${esc(s.line)}</small></span></button>`
  }).join('')
  const step = (s, i, big = false) => big
    ? `<section class="vtm-cost-next"><span class="vtm-cost-key">${L('Loop.Next')}</span><h3>${esc(s.label)}</h3>${s.hint ? `<p>${esc(s.hint)}</p>` : ''}<button type="button" class="vtm-cost-btn vtm-cost-primary" data-loop="${i}" ${app.loopBusy ? 'disabled' : ''}><i class="fa-solid ${ACT_ICON[s.act] ?? 'fa-arrow-right'}"></i> ${L('Loop.Go')}</button></section>`
    : `<li><button type="button" class="vtm-cost-link" data-loop="${i}" ${app.loopBusy ? 'disabled' : ''}><i class="fa-solid ${ACT_ICON[s.act] ?? 'fa-arrow-right'}"></i> ${esc(s.label)}</button>${s.hint ? ` <span class="vtm-cost-quiet">${esc(s.hint)}</span>` : ''}</li>`
  const b = snap.board
  const gaps = b.list.filter(g => g.level === 'gap').slice(0, 5)
  const history = sessionHistory(snap.sessions, snap.running?.journalId ?? '')
  const seeds = snap.seeds
  return `<div class="vtm-cost-scroll vtm-cost-overview">
    ${isConfigured() ? '' : `<p class="vtm-cost-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${L('NotConfigured')} <button type="button" class="vtm-cost-btn" data-act="open-forge">${L('OpenForge')}</button></p>`}
    <p class="vtm-cost-hint">${L('Loop.Hint', { city: esc(chronicleCity()) })}</p>
    <nav class="vtm-cost-loop">${strip}</nav>
    ${app.loopError ? `<p class="vtm-cost-error">${esc(app.loopError)}</p>` : ''}
    ${step(loop.next, 0, true)}
    ${loop.also.length ? `<h4>${L('Loop.Also')}</h4><ul class="vtm-cost-also">${loop.also.map((s, i) => step(s, i + 1)).join('')}</ul>` : ''}
    <div class="vtm-cost-ovgrid">
      <article class="vtm-cost-ovcard">
        <header><i class="fa-solid fa-city"></i> <b>${L('Loop.City', { city: esc(chronicleCity()) })}</b></header>
        <div class="vtm-cost-progress"><span>${esc(L('City.Progress', { done: b.settled, total: b.total }))}</span><div class="vtm-cost-meter"><span style="width:${b.total ? Math.round(100 * b.settled / b.total) : 0}%"></span></div></div>
        ${gaps.length ? `<ul class="vtm-cost-areagaps">${gaps.map(g => `<li class="is-gap"><i class="fa-solid fa-circle-exclamation"></i> ${g.area ? `<b>${esc(areaName(g.area))}:</b> ` : ''}${esc(g.text)}</li>`).join('')}</ul>` : `<p class="vtm-cost-quiet">${L(b.total ? 'City.NoGaps' : 'Loop.CityEmpty')}</p>`}
        <footer><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-tab="city"><i class="fa-solid fa-city"></i> ${L('Loop.OpenCity')}</button></footer>
      </article>
      <article class="vtm-cost-ovcard">
        <header><i class="fa-solid fa-book"></i> <b>${L('Loop.Sessions')}</b></header>
        ${history.length ? `<ul class="vtm-cost-history">${history.map(s => `<li class="is-${s.status}"><i class="fa-solid ${STATUS_ICON[s.status]}"></i><span><b>${esc(s.name)}</b><small>${day(s.at)} · ${L(`Loop.Status.${s.status}`)}${s.runSheet ? ` · ${L('Live.HasRunSheet')}` : ''}</small></span><button type="button" class="vtm-cost-link" data-loopforge="${s.id}" title="${L('Loop.OpenInForge')}"><i class="fa-solid fa-up-right-from-square"></i></button></li>`).join('')}</ul>` : `<p class="vtm-cost-quiet">${L('Loop.NoSessions')}</p>`}
        <footer><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-tab="prep"><i class="fa-solid fa-clapperboard"></i> ${L('Loop.OpenPrep')}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-tab="live"><i class="fa-solid fa-moon"></i> ${L('Loop.OpenTonight')}</button></footer>
      </article>
      ${seeds ? `<article class="vtm-cost-ovcard is-wide">
        <header><i class="fa-solid fa-seedling"></i> <b>${L('Loop.Seeds', { title: esc(seeds.title) })}</b> <span class="vtm-cost-quiet">${day(seeds.at)}${seeds.usedBy ? ` · ${L('Loop.SeedsUsed')}` : ''}</span></header>
        <div class="vtm-cost-prose">${renderMarkdown(seeds.text).html}</div>
        <footer><button type="button" class="vtm-cost-btn ${seeds.usedBy ? 'vtm-cost-ghost' : 'vtm-cost-primary'}" data-act="loop-seeds"><i class="fa-solid fa-seedling"></i> ${L('Loop.PrepFromSeeds')}</button></footer>
      </article>` : ''}
    </div>
  </div>`
}

/** Prep with the Dawn seeds in the request box. */
export function prepFromSeeds (app, seeds) {
  app.prep.draft = null
  app.prep.cards = []
  app.prep.request = `${L('Live.SeedLead', { title: seeds.title })}\n${seeds.text}`
  app.prep.seeded = true
  app.tab = 'prep'
}

/** Start (or carry on) a night on this journal and go to Tonight, with a Dawn reply already written put back up. */
export async function runOn (app, journalId) {
  await startNight(journalId)
  const n = getNight()
  app.tonight.cards = []
  app.tonight.convo = null
  app.tonight.help = n?.dawn?.text ? { label: L('Live.Dawn'), kind: 'dawn', text: n.dawn.text, speaker: '' } : null
  app.tab = 'live'
}

async function doStep (app, s) {
  const d = s.data ?? {}
  switch (s.act) {
    case 'tab': app.tab = d.tab; break
    case 'run':
    case 'resume': {
      const n = getNight()
      if (n && n.journalId !== d.journalId) {
        const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('Loop.SwitchTitle') }, content: `<p>${esc(L('Loop.SwitchConfirm', { title: n.title }))}</p>` })
        if (!ok) return
      }
      await runOn(app, d.journalId)
      break
    }
    case 'convo': app.tab = 'talk'; app.openConversation(d.id, { draw: false }); break
    case 'draft': {
      const draft = loadDraft(d.id)
      if (!draft) throw new Error(L('Loop.DraftGone'))
      app.prep.draft = draft
      app.prep.cards = draft.cards ?? []
      app.prep.error = ''
      app.prep.note = ''
      app.tab = 'prep'
      break
    }
    case 'seeds': { const seeds = getSeeds(); if (seeds) prepFromSeeds(app, seeds); break }
    default: app.prep.draft = null; app.prep.cards = []; app.tab = 'prep'
  }
}

export function bindOverview (app, on) {
  on('[data-loop]', async (e, n) => {
    const s = app.loopSteps?.[Number(n.dataset.loop)]
    if (!s || app.loopBusy) return
    app.loopBusy = true
    app.loopError = ''
    try { await doStep(app, s) } catch (err) { console.error(`${MODULE_ID} |`, err); app.loopError = err.message }
    app.loopBusy = false
    app.draw({ toBottom: true })
  })
  on('[data-act="loop-seeds"]', () => {
    const seeds = getSeeds()
    if (seeds) prepFromSeeds(app, seeds)
    app.draw()
  })
  on('[data-loopforge]', (e, n) => { const api = forgeApi(); if (api?.openSession) api.openSession(n.dataset.loopforge); else game.journal.get(n.dataset.loopforge)?.sheet?.render(true) })
}
