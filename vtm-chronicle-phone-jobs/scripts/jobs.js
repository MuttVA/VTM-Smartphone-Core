/**
 * VtM Chronicle Suite — Phone: Dead Drop (mission jobs; called Hustle before 0.2)
 *
 * Storyteller characters send players jobs in an encrypted chat: a pickup at Fremont, a debt to collect, a honey trap,
 * wet work. Players take or pass on the phone; the spot drops on their map; the Storyteller settles
 * it and the money lands in their bank and the boon in their Contacts. A blown job can bring Heat.
 *
 *   rules.js        pure rules (job types, places, accept rule, payout, rep)
 *   store.js        jobs in a world setting, ops on the lead GM, side effects
 *   player-view.js  the player's app
 *   st-view.js      the Storyteller's dispatch on the GM's own phone
 *   forge-link.js   optional AI writing through the Forge
 *   quick.js        0.2: the three-step quick job; picker.js the short From list; places.js map and places
 *   settle.js       0.2: Clean / Messy / Bonus / Blown and who showed up; desk.js the Night Desk panel
 *   finish.js       0.2: the full-screen finish card; suggest.js suggested jobs (Co-Storyteller, Forge)
 *   chat.js         0.3: each job's encrypted chat, which deletes itself when the job ends
 */

import { MODULE_ID, listenSocket, setPhone, getJobs, request, appName, watchDawn, charactersOf, APP_GLYPH, DEFAULT_NAME, isLeadGM, chatMembers, chatOpen } from './store.js'
import { unreadIn } from './chat.js'
import { jobsFor } from './rules.js'
import { renderPlayer } from './player-view.js'
import { renderStoryteller } from './st-view.js'
import { quickState } from './quick.js'
import { mountDesk } from './desk.js'
import { showFinish } from './finish.js'
import { suggestJob } from './suggest.js'

/**
 * 0.2.4: the home-screen icon is Poorly's own picture (icons/dead-drop.png), a plain inbox-and-arrow
 * "downloads" style app, so Dead Drop looks like an everyday app. The fang-seal art stays inside the app.
 * The URL must be ABSOLUTE: the phone puts this into the --vtm-app-color custom property, and a relative
 * url() there resolves against the phone's own stylesheet (device.css), which is why the 0.2.x drawn
 * tile came up blank. The inbox glyph under it hides (jobs.css) and shows in the Tinted/Dark/Clear styles.
 */
function iconArt () {
  const path = `modules/${MODULE_ID}/icons/dead-drop.png`
  let url = null
  try { url = foundry.utils.getRoute(path) } catch { url = null }
  if (!url || !url.startsWith('/')) url = `${globalThis.ROUTE_PREFIX ? `/${globalThis.ROUTE_PREFIX}` : ''}/${path}`
  return `url("${url}") center / cover no-repeat, linear-gradient(160deg, #7390b5, #31446a)`
}

const mounts = new Set()

function redrawAll () {
  for (const m of [...mounts]) {
    if (!m.el.isConnected || m.el.dataset.hjMount !== m.token) { mounts.delete(m); continue }
    if (m.state.busy || m.state.aiBusy || m.state.q?.busy || m.state.settle?.busy) continue
    // Don't wipe a form the Storyteller is typing in.
    if (['edit', 'quick', 'settle'].includes(m.state.screen)) continue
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
    scope: 'world', config: true, type: String, default: DEFAULT_NAME,
    onChange: () => { redrawAll(); game.modules.get('vtm-chronicle-phone')?.api?.refreshHomeScreens?.() }
  })
  // 0.3: offers and crew talk live in Dead Drop's own encrypted chat; these two are kept only so old worlds load.
  game.settings.register(MODULE_ID, 'textOffers', { scope: 'world', config: false, type: Boolean, default: false })
  game.settings.register(MODULE_ID, 'crewChat', { scope: 'world', config: false, type: Boolean, default: false })
  game.settings.register(MODULE_ID, 'chats', { scope: 'world', config: false, type: Object, default: {}, onChange: () => { redrawAll(); game.modules.get('vtm-chronicle-phone')?.api?.refreshHomeScreens?.() } })
  game.settings.register(MODULE_ID, 'finishCard', {
    name: `${MODULE_ID}.settings.finishCard.name`,
    hint: `${MODULE_ID}.settings.finishCard.hint`,
    scope: 'world', config: true, type: Boolean, default: true
  })
  game.settings.register(MODULE_ID, 'finishSound', {
    name: `${MODULE_ID}.settings.finishSound.name`,
    hint: `${MODULE_ID}.settings.finishSound.hint`,
    scope: 'world', config: true, type: Boolean, default: true
  })
  game.settings.register(MODULE_ID, 'templates', { scope: 'world', config: false, type: Array, default: [], onChange: () => redrawAll() })
  game.settings.register(MODULE_ID, 'cold', { scope: 'world', config: false, type: Array, default: [], onChange: () => redrawAll() })
  game.settings.register(MODULE_ID, 'jobs', {
    scope: 'world', config: false, type: Array, default: [],
    onChange: () => { redrawAll(); game.modules.get('vtm-chronicle-phone')?.api?.refreshHomeScreens?.() }
  })
})

Hooks.once('ready', () => {
  injectStylesheet()
  listenSocket()
  watchDawn()
  // 0.3: chats of jobs that already ended (or from before this version) are wiped on start.
  if (isLeadGM()) request('burn').catch(() => {})
  Hooks.on(`${MODULE_ID}.finish`, (card) => { try { showFinish(card) } catch (err) { console.warn(`${MODULE_ID} | finish card failed`, err) } })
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
    /**
     * GM: settle a job. outcome = 'done' | 'failed' | 'cancelled'.
     * opts: { grade: 'clean' | 'messy' | 'bonus', present: [actorId], cash, heat }
     */
    resolve: (jobId, outcome, note = '', opts = {}) => (game.user.isGM ? request('resolve', { ...opts, jobId, outcome, note }) : Promise.resolve({ status: 'error' })),
    /**
     * GM: a suggested job (the Co-Storyteller's job card uses this). Saved as a draft marked suggested.
     *   { giver, type, title, pitch, place, cash, boon, offerTo: [names], brief, secret, why }
     */
    suggest: (spec) => suggestJob(spec),
    /** 0.2.5, GM: send a saved job out (the giver's pitch lands in the job's encrypted chat). */
    offer: (jobId) => (game.user.isGM ? request('offer', { jobId }) : Promise.resolve(null)),
    /** 0.2.5, GM: delete a job that was never sent (a draft or a waiting follow-up). Returns true when removed. */
    async remove (jobId) {
      if (!game.user.isGM) return false
      const all = game.settings.get(MODULE_ID, 'jobs') ?? []
      const next = all.filter(j => !(j?.id === jobId && ['draft', 'waiting'].includes(j.status ?? 'draft')))
      if (next.length === all.length) return false
      await game.settings.set(MODULE_ID, 'jobs', next)
      return true
    },
    /** GM: draw the jobs panel into an element (the Night Desk's Tonight tab). */
    mountDesk: (el) => (game.user.isGM ? mountDesk(el, mounts) : null),
    /** Shows the finish card here (for testing the look). */
    showFinish,
    /** Opens the app (for the GM, the Dispatch) on a job, or on a new quick job with { quick: true }. */
    async open (jobId = null, { quick = false } = {}) {
      const phone = game.modules.get('vtm-chronicle-phone')?.api
      if (!phone) return
      if (!phone.isOpen) await phone.open?.()
      await phone.mainView?.openApp(MODULE_ID, jobId ? { jobId } : quick ? { quick: true } : null)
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
    icon: APP_GLYPH,
    order: 38,
    color: iconArt(),
    adminAccess: true,
    // Phone 0.32+: its own sideways layout (styles, all scoped to data-orient="wide").
    wide: true,
    badge: (user, pinnedActor) => {
      const jobs = getJobs()
      const ids = new Set()
      const mine = charactersOf(user, pinnedActor).map(a => a.id)
      for (const id of mine) for (const j of jobsFor(jobs, id).offers) ids.add(j.id)
      // 0.3: plus any running job with new lines in its encrypted chat.
      for (const j of jobs) if (chatOpen(j) && chatMembers(j).some(id => mine.includes(id)) && unreadIn(j.id, mine)) ids.add(j.id)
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
      const state = params.jobId ? { screen: params.chat ? 'chat' : 'job', jobId: params.jobId, asActor: params.actorId ?? null }
        : params.quick && storyteller ? { screen: 'quick', q: quickState() }
          : { screen: storyteller ? 'list' : 'home' }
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
  // The look of the finish card and the Night Desk panel lives in jobs.css; make sure it's loaded for everyone.
  injectStylesheet()
})
