/**
 * VtM Chronicle Suite — Phone: Hustle (mission jobs)
 *
 * Storyteller characters text players with jobs: a pickup at Fremont, a debt to collect, a honey trap,
 * wet work. Players take or pass on the phone; the spot drops on their map; the Storyteller settles
 * it and the money lands in their bank and the boon in their Contacts. A blown job can bring Heat.
 *
 *   rules.js        pure rules (job types, places, accept rule, payout, rep)
 *   store.js        jobs in a world setting, ops on the lead GM, side effects
 *   player-view.js  the player's app
 *   st-view.js      the Storyteller's dispatch on the GM's own phone
 *   forge-link.js   optional AI writing through the Forge
 */

import { MODULE_ID, listenSocket, setPhone, getJobs, request, appName, watchDawn, charactersOf } from './store.js'
import { jobsFor } from './rules.js'
import { renderPlayer } from './player-view.js'
import { renderStoryteller } from './st-view.js'

const mounts = new Set()

function redrawAll () {
  for (const m of [...mounts]) {
    if (!m.el.isConnected || m.el.dataset.hjMount !== m.token) { mounts.delete(m); continue }
    if (m.state.busy || m.state.aiBusy) continue
    // Don't wipe a form the Storyteller is typing in.
    if (m.state.screen === 'edit') continue
    m.draw()
  }
}

function injectStylesheet () {
  const href = `modules/${MODULE_ID}/styles/jobs.css`
  if (document.querySelector(`link[href$="${href}"]`)) return
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  document.head.appendChild(link)
}

Hooks.once('init', () => {
  game.settings.register(MODULE_ID, 'appName', {
    name: `${MODULE_ID}.settings.appName.name`,
    hint: `${MODULE_ID}.settings.appName.hint`,
    scope: 'world', config: true, type: String, default: 'Hustle',
    onChange: () => { redrawAll(); game.modules.get('vtm-chronicle-phone')?.api?.refreshHomeScreens?.() }
  })
  game.settings.register(MODULE_ID, 'textOffers', {
    name: `${MODULE_ID}.settings.textOffers.name`,
    hint: `${MODULE_ID}.settings.textOffers.hint`,
    scope: 'world', config: true, type: Boolean, default: true
  })
  game.settings.register(MODULE_ID, 'jobs', {
    scope: 'world', config: false, type: Array, default: [],
    onChange: () => { redrawAll(); game.modules.get('vtm-chronicle-phone')?.api?.refreshHomeScreens?.() }
  })
})

Hooks.once('ready', () => {
  injectStylesheet()
  listenSocket()
  watchDawn()
  game.modules.get(MODULE_ID).api = {
    /** Every job, normalized. */
    jobs: () => getJobs(),
    /** A character's offers, running jobs and history. */
    jobsFor: (actorId) => jobsFor(getJobs(), actorId),
    /**
     * GM: write a job and (with send: true) offer it. For macros, Night Desk or the Co-Storyteller.
     *   await api.create({ type: 'pickup', giverActorId, title, pitch, place: { label, lat, lng }, pay: { cash: 2000 }, offeredTo: [actorId] }, { send: true })
     */
    async create (job, { send = false } = {}) {
      if (!game.user.isGM) return null
      const res = await request('save', { job: { status: 'draft', ...job } })
      if (res?.status !== 'ok') return null
      if (send) await request('offer', { jobId: res.job.id })
      return res.job
    },
    /** GM: settle a job. outcome = 'done' | 'failed' | 'cancelled'. */
    resolve: (jobId, outcome, note = '') => (game.user.isGM ? request('resolve', { jobId, outcome, note }) : Promise.resolve({ status: 'error' })),
    /** Opens the app (for the GM, the Dispatch) on a job. */
    async open (jobId = null) {
      const phone = game.modules.get('vtm-chronicle-phone')?.api
      if (!phone) return
      if (!phone.isOpen) await phone.open?.()
      await phone.mainView?.openApp(MODULE_ID, jobId ? { jobId } : null)
    }
  }
  if (!game.modules.get('vtm-chronicle-phone')?.active) {
    ui.notifications.error(game.i18n.localize(`${MODULE_ID}.errors.PhoneMissing`))
  }
})

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  setPhone(phone)
  phone.registerApp({
    id: MODULE_ID,
    label: () => appName(),
    icon: 'fa-solid fa-briefcase',
    order: 38,
    color: '#d1105a',
    adminAccess: true,
    badge: (user, pinnedActor) => {
      const jobs = getJobs()
      const ids = new Set()
      for (const a of charactersOf(user, pinnedActor)) for (const j of jobsFor(jobs, a.id).offers) ids.add(j.id)
      return ids.size
    },
    render: (contentEl, context) => {
      injectStylesheet()
      const storyteller = game.user.isGM && !context.isNpcPhone && context.user?.id === game.user.id
      // A player's phone stands for every character they own; a GM's NPC phone for that NPC.
      const actors = storyteller ? [] : charactersOf(context.user, context.isNpcPhone ? context.actor : null)
      if (!storyteller && !actors.length && context.actor) actors.push(context.actor)
      const token = foundry.utils.randomID()
      contentEl.dataset.hjMount = token
      const params = context.params ?? {}
      const state = params.jobId ? { screen: 'job', jobId: params.jobId, asActor: params.actorId ?? null } : { screen: storyteller ? 'list' : 'home' }
      const mount = { el: contentEl, token, state, draw: null }
      const ctx = { phone, user: context.user, openApp: context.openApp, rerender: () => mount.draw() }
      mount.draw = () => {
        if (!contentEl.isConnected || contentEl.dataset.hjMount !== token) { mounts.delete(mount); return }
        try {
          if (storyteller) renderStoryteller(contentEl, state, ctx)
          else renderPlayer(contentEl, actors, state, ctx)
        } catch (err) {
          console.error(`${MODULE_ID} | render failed`, err)
        }
      }
      mounts.add(mount)
      mount.draw()
    }
  })
  game.modules.get('vtm-chronicle-core')?.api?.registerModule?.(MODULE_ID, { title: `Phone: ${appName()} (jobs)` })
})
