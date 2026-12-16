// The Beast: what happens on its own. The lead GM's client reads every wod5e vampire roll for Messy Criticals and Bestial Failures, watches Hunger climb to 5, and notices a Rouse
// that fails at Hunger 5. Every client draws its own player's Hunger vignette and Compulsion banner. Nothing here rolls dice for anyone except an opt-in automatic Compulsion.

import { MODULE_ID, isKindred, readBeast, isLeadGM, followedActor, esc } from './actor.js'
import { faces, readVampireRoll, hungerState } from './rules.js'
import { postCard, appendLog, line } from './cards.js'
import { rollCompulsion, routePrompt, resolveCompulsion } from './mechanics.js'
import { hungerSounds } from './sounds.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


/* ---------------- reading rolls (lead GM only) ---------------- */

/** messageId -> the outcome already announced, so a Willpower reroll that edits the message only ever announces something new. */
const announced = new Map()

/** actorId -> { from, to, at } for the last Hunger change seen, so a Rouse card can tell "just reached 5" from "was already at 5". */
const lastHunger = new Map()

const isOurs = (message) => !!message.getFlag(MODULE_ID, 'event')
// 0.2.2: wod5e titles its Rouse checks "Rousing Blood - ..." (WOD5E.VTM.RousingBlood), which /rouse/ never matched, so a failed Rouse check with a 1 on a
// Hunger die was carded as a Bestial Failure and the Rouse-at-Hunger-5 card never fired.
const ROUSE_RE = /\brous(e|ing)\b/i
const isRouse = (roll) => {
  const title = String(roll?.options?.title ?? '')
  const label = game.i18n?.localize?.('WOD5E.VTM.RousingBlood')
  return ROUSE_RE.test(title) || (!!label && label !== 'WOD5E.VTM.RousingBlood' && title.startsWith(label))
}

function readMessage (message) {
  const roll = message.rolls?.[0]
  if (!roll || roll.options?.system === undefined) return null
  if (roll.options.system !== 'vampire') return null
  const actor = ChatMessage.getSpeakerActor(message.speaker)
  if (!isKindred(actor)) return null
  return { roll, actor }
}

async function checkRoll (message) {
  if (!isLeadGM() || isOurs(message)) return
  const read = readMessage(message)
  if (!read) return
  const { roll, actor } = read

  if (isRouse(roll)) return checkRouse(roll, actor)

  const hunger = faces(roll.terms?.[2])
  if (!hunger.length) return
  const r = readVampireRoll({ regular: faces(roll.terms?.[0]), hunger, difficulty: Number(roll.options?.difficulty) || 0 })
  const kind = r.messy ? 'messy' : r.bestial ? 'bestial' : null
  if (!kind || announced.get(message.id) === kind) return
  announced.set(message.id, kind)

  const title = String(roll.options?.title ?? '').trim()
  if (kind === 'messy') {
    await postCard({
      actor,
      kind: 'messy',
      title: game.i18n.localize(`${MODULE_ID}.roll.Messy`),
      quote: 'You got what you wanted. The Beast picked how.',
      lines: [title ? line('Roll', title) : '', game.i18n.localize(`${MODULE_ID}.roll.MessyHint`)].filter(Boolean),
      buttons: [{ action: 'compulsion', label: game.i18n.localize(`${MODULE_ID}.compulsion.Roll`), icon: 'fa-solid fa-brain', gmOnly: true }],
      extra: { roll: title }
    })
    return
  }

  const auto = game.settings.get(MODULE_ID, 'autoCompulsion')
  await postCard({
    actor,
    kind: 'bestial',
    title: game.i18n.localize(`${MODULE_ID}.roll.Bestial`),
    quote: 'It slipped. Just for a second, something else was driving.',
    lines: [title ? line('Roll', title) : '', game.i18n.localize(`${MODULE_ID}.roll.BestialHint`)].filter(Boolean),
    buttons: auto ? [] : [{ action: 'compulsion', label: game.i18n.localize(`${MODULE_ID}.compulsion.Roll`), icon: 'fa-solid fa-brain', gmOnly: true }],
    extra: { roll: title }
  })
  if (auto) await rollCompulsion(actor, { cause: title ? `Bestial Failure on ${title}` : 'Bestial Failure' })
}

/** A failed Rouse while already at Hunger 5 is a Hunger Frenzy test. Checked a beat later so the Hunger update the Rouse itself makes has landed. */
function checkRouse (roll, actor) {
  const dice = [...faces(roll.terms?.[0]), ...faces(roll.terms?.[2])]
  if (!dice.length || dice.some(v => v >= 6)) return
  setTimeout(async () => {
    const b = readBeast(actor)
    if (b.hunger < 5) return
    const change = lastHunger.get(actor.id)
    if (change && change.to === 5 && change.from < 5 && Date.now() - change.at < 6000) return
    if (game.settings.get(MODULE_ID, 'autoHungerFrenzy')) return routePrompt(actor, 'frenzy', { trigger: 'hunger', reason: 'The Rouse failed with nothing left to give.' })
    await postCard({
      actor,
      kind: 'hunger',
      title: game.i18n.localize(`${MODULE_ID}.hunger.RouseAtFive`),
      quote: hungerState(5).line,
      lines: [game.i18n.localize(`${MODULE_ID}.hunger.RouseAtFiveHint`)],
      buttons: [{ action: 'hunger-frenzy', label: game.i18n.localize(`${MODULE_ID}.frenzy.CallHunger`), icon: 'fa-solid fa-fire', gmOnly: true }],
      gmOnly: true
    })
  }, 1500)
}

/* ---------------- watching Hunger (lead GM) ---------------- */

function onHungerChange (actor, from, to) {
  lastHunger.set(actor.id, { from, to, at: Date.now() })
  if (!isLeadGM()) return
  if (to === 5 && from < 5) {
    postCard({
      actor,
      kind: 'hunger',
      title: game.i18n.localize(`${MODULE_ID}.hunger.AtFive`),
      quote: hungerState(5).line,
      lines: [game.i18n.localize(`${MODULE_ID}.hunger.AtFiveHint`)],
      buttons: [{ action: 'hunger-frenzy', label: game.i18n.localize(`${MODULE_ID}.frenzy.CallHunger`), icon: 'fa-solid fa-fire', gmOnly: true }]
    })
  } else if (game.settings.get(MODULE_ID, 'announceHunger')) {
    appendLog({ kind: 'hunger', actorId: actor.id, actorName: actor.name, title: `Hunger ${from} → ${to}` })
  }
}

/* ---------------- the player's own screen ---------------- */

function ensureVignette () {
  let el = document.getElementById('vtm-beast-vignette')
  if (!el) {
    el = document.createElement('div')
    el.id = 'vtm-beast-vignette'
    el.className = 'vtmc-anim'
    el.setAttribute('aria-hidden', 'true')
    document.body.appendChild(el)
  }
  return el
}

function ensureBanner () {
  let el = document.getElementById('vtm-beast-banner')
  if (!el) {
    el = document.createElement('div')
    el.id = 'vtm-beast-banner'
    document.body.appendChild(el)
  }
  return el
}

let shownHunger = null
/** Whose Hunger shownHunger is: switching to another token is not a Hunger change, so it makes no sound. */
let shownActorId = null

/** Redraws the vignette and banner for whichever Kindred this client is following. `pulse`: a Hunger change just happened, flash it once. */
export function refreshScreen ({ pulse = false } = {}) {
  const on = game.settings.get(MODULE_ID, 'vignette')
  const actor = followedActor()
  const vig = ensureVignette()
  const banner = ensureBanner()
  // Sounds follow the character even with the vignette switched off: they have their own setting.
  const beast = actor ? readBeast(actor) : null
  const sameActor = !!actor && actor.id === shownActorId
  shownActorId = actor?.id ?? null
  hungerSounds(beast, sameActor ? shownHunger : null)
  if (!actor || !on) {
    vig.dataset.hunger = '0'
    vig.classList.remove('on')
    banner.classList.remove('on')
    shownHunger = beast ? beast.hunger : null
    return
  }
  const b = beast
  vig.dataset.hunger = String(b.hunger)
  vig.classList.toggle('on', b.hunger > 0 || b.frenzy)
  vig.classList.toggle('frenzy', b.frenzy)
  if (pulse || (shownHunger !== null && shownHunger !== b.hunger && sameActor)) {
    vig.classList.remove('pulse')
    void vig.offsetWidth
    vig.classList.add('pulse')
  }
  shownHunger = b.hunger

  const c = b.compulsion
  if ((c || b.frenzy) && !banner.classList.contains('on')) game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('alert')
  if (c || b.frenzy) {
    banner.innerHTML = b.frenzy
      ? `<i class="fa-solid fa-fire"></i><div><strong>${game.i18n.localize(`${MODULE_ID}.banner.Frenzy`)}</strong><span>${game.i18n.localize(`${MODULE_ID}.banner.FrenzyLine`)}</span></div>`
      : `<i class="fa-solid fa-brain"></i><div><strong>${esc(c.label)}</strong><span>${esc(c.text)}</span></div><button type="button" title="${game.i18n.localize(`${MODULE_ID}.compulsion.Resolve`)}"><i class="fa-solid fa-check"></i></button>`
    banner.classList.add('on')
    banner.querySelector('button')?.addEventListener('click', () => resolveCompulsion(actor))
  } else {
    banner.classList.remove('on')
  }
}

/* ---------------- wiring ---------------- */

export function startWatching () {
  // Seed the last-known Hunger of every Kindred, so a change made on another client (whose update options never reach here) still has a "from".
  for (const a of chronicleActors().filter(isKindred)) { const h = readBeast(a).hunger; lastHunger.set(a.id, { from: h, to: h, at: 0 }) }

  Hooks.on('createChatMessage', (m) => { checkRoll(m) })
  Hooks.on('updateChatMessage', (m, change) => { if (change.rolls) checkRoll(m) })

  // Only the lead GM writes the log, so each card is logged once however many clients see it.
  Hooks.on('createChatMessage', (m) => {
    const ev = m.getFlag(MODULE_ID, 'event')
    if (ev && isLeadGM()) appendLog({ kind: ev.kind, actorId: ev.actorId, actorName: ev.actorName, title: ev.title })
  })

  Hooks.on('preUpdateActor', (actor, change, options) => {
    if (!isKindred(actor)) return
    const next = foundry.utils.getProperty(change, 'system.hunger.value')
    if (next !== undefined) options.vtmBeastHungerFrom = readBeast(actor).hunger
  })
  Hooks.on('updateActor', (actor, change, options) => {
    if (!isKindred(actor)) return
    const next = foundry.utils.getProperty(change, 'system.hunger.value')
    let pulse = false
    if (next !== undefined) {
      const from = options.vtmBeastHungerFrom ?? lastHunger.get(actor.id)?.to ?? next
      if (from !== next) { onHungerChange(actor, from, next); pulse = true }
    }
    if (followedActor()?.id === actor.id) refreshScreen({ pulse })
  })
  Hooks.on('controlToken', () => refreshScreen())
  Hooks.on('updateUser', (user) => { if (user.isSelf) refreshScreen() })
  refreshScreen()
}
