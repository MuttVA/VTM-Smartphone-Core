// The Beast: the actions themselves — Frenzy tests, Stains and Remorse, Compulsions, Rouse and slaking. Each one updates the real wod5e Actor fields and posts a Beast card.
// Prompts that belong to a player (resisting Frenzy, rolling Remorse) are routed to that player's client over the module socket; when they're offline the GM gets the prompt instead.

import {
  MODULE_ID, readBeast, primaryOwner, setHunger, setFrenzy, setCompulsion, clearCompulsion, clanName, playerKindred, isKindred, esc
} from './actor.js'
import {
  countSuccesses, frenzyPool, remorsePool, addStains, remorseOutcome, compulsionFor, triggerFor, FRENZY_TRIGGERS, hungerState, clampHunger
} from './rules.js'
import { postCard, line } from './cards.js'

const SOCKET = `module.${MODULE_ID}`
const { DialogV2 } = foundry.applications.api

async function rollPool (n) {
  const roll = await new Roll(`${Math.max(1, n)}d10`).evaluate()
  const values = roll.dice[0]?.results?.map(r => r.result) ?? []
  return { roll, values, successes: countSuccesses(values) }
}

const diceLine = (values) => values.map(v => `<span class="die${v >= 10 ? ' crit' : v >= 6 ? ' hit' : ''}">${v}</span>`).join('')

/* ---------------- routing a prompt to the right person ---------------- */

/** Sends a prompt to the Actor's player if one is online, else runs it here (on the GM). `kind`: 'frenzy' | 'remorse'. */
export function routePrompt (actor, kind, opts = {}) {
  const owner = primaryOwner(actor)
  if (owner && owner.id !== game.userId) {
    game.socket.emit(SOCKET, { type: 'prompt', kind, userId: owner.id, actorUuid: actor.uuid, opts })
    ui.notifications.info(game.i18n.format(`${MODULE_ID}.notify.PromptSent`, { name: actor.name, user: owner.name }))
    return
  }
  return kind === 'frenzy' ? promptFrenzy(actor, opts) : promptRemorse(actor, opts)
}

export function listenSocket () {
  game.socket.on(SOCKET, async (msg) => {
    if (msg?.type !== 'prompt' || msg.userId !== game.userId) return
    const actor = await fromUuid(msg.actorUuid)
    if (!actor) return
    if (msg.kind === 'frenzy') promptFrenzy(actor, msg.opts)
    else if (msg.kind === 'remorse') promptRemorse(actor, msg.opts)
  })
}

/* ---------------- Frenzy ---------------- */

/** The player's side of a Frenzy call: the Beast pushes, they choose to fight it or let it out. */
export async function promptFrenzy (actor, { trigger = 'fury', difficulty, reason = '' } = {}) {
  const t = triggerFor(trigger)
  const diff = Number(difficulty) || t.difficulty
  const pool = frenzyPool(readBeast(actor))
  const choice = await DialogV2.wait({
    window: { title: game.i18n.format(`${MODULE_ID}.frenzy.PromptTitle`, { name: actor.name }), icon: 'fa-solid fa-fire' },
    classes: ['vtm-beast-dialog'],
    content: `
      <div class="vtm-beast-prompt vtm-beast-frenzy">
        <p class="quote">${esc(t.line)}</p>
        ${reason ? `<p>${esc(reason)}</p>` : ''}
        <p><strong>${esc(t.label)}</strong> · ${game.i18n.format(`${MODULE_ID}.frenzy.PoolLine`, { pool, diff })}</p>
      </div>`,
    buttons: [
      { action: 'resist', label: game.i18n.localize(`${MODULE_ID}.frenzy.Resist`), icon: 'fa-solid fa-hand-fist', default: true },
      { action: 'surrender', label: game.i18n.localize(`${MODULE_ID}.frenzy.Surrender`), icon: 'fa-solid fa-fire' }
    ],
    rejectClose: false
  })
  if (choice === 'resist') return rollFrenzy(actor, { trigger, difficulty: diff, reason })
  if (choice === 'surrender') return beginFrenzy(actor, { trigger, reason, chosen: true })
  return null
}

export async function rollFrenzy (actor, { trigger = 'fury', difficulty, reason = '' } = {}) {
  const t = triggerFor(trigger)
  const diff = Number(difficulty) || t.difficulty
  const pool = frenzyPool(readBeast(actor))
  const { roll, values, successes } = await rollPool(pool)
  const held = successes >= diff
  if (!held) await setFrenzy(actor, true)
  await postCard({
    actor,
    kind: held ? 'calm' : 'frenzy',
    title: held ? game.i18n.localize(`${MODULE_ID}.frenzy.Held`) : game.i18n.format(`${MODULE_ID}.frenzy.Lost`, { trigger: t.label }),
    quote: held ? 'Teeth grind. The moment passes.' : t.line,
    lines: [
      reason ? esc(reason) : '',
      `${line('Pool', `${pool} dice vs ${diff}`)} · ${line('Successes', successes)}`,
      `<span class="dice">${diceLine(values)}</span>`,
      held ? '' : game.i18n.localize(`${MODULE_ID}.frenzy.LostHint`)
    ].filter(Boolean),
    rolls: [roll],
    buttons: held ? [] : [{ action: 'end-frenzy', label: game.i18n.localize(`${MODULE_ID}.frenzy.End`), icon: 'fa-solid fa-wind' }],
    extra: { trigger: t.key, held }
  })
  return { held, successes, pool, difficulty: diff }
}

export async function beginFrenzy (actor, { trigger = 'fury', reason = '', chosen = false } = {}) {
  const t = triggerFor(trigger)
  await setFrenzy(actor, true)
  return postCard({
    actor,
    kind: 'frenzy',
    title: game.i18n.format(`${MODULE_ID}.frenzy.Lost`, { trigger: t.label }),
    quote: chosen ? 'No fight. The Beast is simply let out.' : t.line,
    lines: [reason ? esc(reason) : '', game.i18n.localize(`${MODULE_ID}.frenzy.LostHint`)].filter(Boolean),
    buttons: [{ action: 'end-frenzy', label: game.i18n.localize(`${MODULE_ID}.frenzy.End`), icon: 'fa-solid fa-wind' }],
    extra: { trigger: t.key, chosen }
  })
}

export async function endFrenzy (actor) {
  if (!readBeast(actor).frenzy) return
  await setFrenzy(actor, false)
  return postCard({ actor, kind: 'calm', title: game.i18n.localize(`${MODULE_ID}.frenzy.Ended`), quote: 'The red recedes. Look at what\'s left.' })
}

/** The GM's "call for a Frenzy test" window: pick who, the trigger, the difficulty, and an optional line the player will read. */
export async function openFrenzyCaller (preselect = []) {
  const ids = new Set(preselect.map(a => a.id))
  const pool = [...new Set([...playerKindred(), ...preselect])]
  const sceneKindred = canvas?.tokens?.placeables?.map(t => t.actor).filter(a => isKindred(a)) ?? []
  for (const a of sceneKindred) if (!pool.includes(a)) pool.push(a)
  if (!pool.length) return ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.notify.NoKindred`))
  const rows = pool.map(a => `<label class="pick"><input type="checkbox" name="who" value="${a.id}" ${ids.has(a.id) ? 'checked' : ''}><img src="${esc(a.img)}" alt=""><span>${esc(a.name)}</span></label>`).join('')
  const opts = FRENZY_TRIGGERS.map(t => `<option value="${t.key}" data-diff="${t.difficulty}">${esc(t.label)}</option>`).join('')
  const result = await DialogV2.prompt({
    window: { title: game.i18n.localize(`${MODULE_ID}.frenzy.CallTitle`), icon: 'fa-solid fa-fire' },
    classes: ['vtm-beast-dialog'],
    content: `
      <div class="vtm-beast-form">
        <div class="picks">${rows}</div>
        <div class="row"><label>${game.i18n.localize(`${MODULE_ID}.frenzy.Trigger`)} <select name="trigger">${opts}</select></label>
        <label>${game.i18n.localize(`${MODULE_ID}.frenzy.Difficulty`)} <input type="number" name="difficulty" value="3" min="1" max="10"></label></div>
        <label class="wide">${game.i18n.localize(`${MODULE_ID}.frenzy.Reason`)} <input type="text" name="reason" placeholder="The Sheriff just called her a dog in front of the court."></label>
      </div>`,
    render: (event, dialog) => {
      const el = dialog?.element ?? event?.target?.element
      if (!el) return
      const sel = el.querySelector('select[name=trigger]')
      sel?.addEventListener('change', () => { el.querySelector('input[name=difficulty]').value = sel.selectedOptions[0].dataset.diff })
    },
    ok: {
      label: game.i18n.localize(`${MODULE_ID}.frenzy.Call`),
      icon: 'fa-solid fa-fire',
      callback: (event, button) => {
        const f = button.form
        return {
          who: [...f.querySelectorAll('input[name=who]:checked')].map(i => i.value),
          trigger: f.elements.trigger.value,
          difficulty: Number(f.elements.difficulty.value) || 3,
          reason: f.elements.reason.value.trim()
        }
      }
    },
    rejectClose: false
  })
  if (!result?.who?.length) return
  for (const id of result.who) {
    const a = game.actors.get(id)
    if (a) await routePrompt(a, 'frenzy', { trigger: result.trigger, difficulty: result.difficulty, reason: result.reason })
  }
}

/* ---------------- Stains, Remorse, Degeneration ---------------- */

export function getTenets () {
  return String(game.settings.get(MODULE_ID, 'tenets') ?? '').split('\n').map(s => s.trim()).filter(Boolean)
}

export async function applyStains (actor, add = 1, { tenet = '', note = '' } = {}) {
  const b = readBeast(actor)
  const r = addStains({ humanity: b.humanity, stains: b.stains, add })
  const update = { 'system.humanity.stains': r.stains }
  const damage = r.overflow > 0 && game.settings.get(MODULE_ID, 'degenerationDamage')
  if (damage) update['system.willpower.aggravated'] = Math.min(b.willpower.max, b.willpower.aggravated + r.overflow)
  await actor.update(update)
  const lines = [
    tenet ? line('Against', tenet) : '',
    note ? esc(note) : '',
    `${line('Stains', `${r.stains}`)} · ${line('Humanity', b.humanity)}`
  ].filter(Boolean)
  await postCard({
    actor,
    kind: 'stain',
    title: game.i18n.format(`${MODULE_ID}.stain.Title`, { n: add }),
    quote: 'Something in the reflection looks a little less like you.',
    lines,
    extra: { stains: add, tenet }
  })
  if (r.overflow > 0) {
    await postCard({
      actor,
      kind: 'degeneration',
      title: game.i18n.localize(`${MODULE_ID}.stain.Degeneration`),
      quote: 'There\'s no room left on the soul for this.',
      lines: [
        game.i18n.format(`${MODULE_ID}.stain.DegenerationLine`, { n: r.overflow }),
        damage ? game.i18n.format(`${MODULE_ID}.stain.DegenerationDamage`, { n: r.overflow }) : ''
      ].filter(Boolean),
      extra: { overflow: r.overflow }
    })
  }
  return r
}

export async function removeStains (actor, n = 1) {
  const b = readBeast(actor)
  return actor.update({ 'system.humanity.stains': Math.max(0, b.stains - n) })
}

/** The GM's "this crossed a line" window: how many Stains, which Tenet or Conviction, and a note for the log. */
export async function openStainDialog (actor) {
  if (!actor) return
  const tenets = getTenets()
  const opts = [...tenets.map(t => `<option>${esc(t)}</option>`), `<option value="">${game.i18n.localize(`${MODULE_ID}.stain.Conviction`)}</option>`].join('')
  const result = await DialogV2.prompt({
    window: { title: game.i18n.format(`${MODULE_ID}.stain.DialogTitle`, { name: actor.name }), icon: 'fa-solid fa-hand-holding-droplet' },
    classes: ['vtm-beast-dialog'],
    content: `
      <div class="vtm-beast-form">
        <div class="row">
          <label>${game.i18n.localize(`${MODULE_ID}.stain.Count`)} <input type="number" name="n" value="1" min="1" max="10"></label>
          <label>${game.i18n.localize(`${MODULE_ID}.stain.Against`)} <select name="tenet">${opts}</select></label>
        </div>
        <label class="wide">${game.i18n.localize(`${MODULE_ID}.stain.Note`)} <input type="text" name="note" placeholder="Left the ghoul to burn."></label>
      </div>`,
    ok: {
      label: game.i18n.localize(`${MODULE_ID}.stain.Apply`),
      icon: 'fa-solid fa-hand-holding-droplet',
      callback: (event, button) => ({ n: Number(button.form.elements.n.value) || 1, tenet: button.form.elements.tenet.value, note: button.form.elements.note.value.trim() })
    },
    rejectClose: false
  })
  if (result) return applyStains(actor, result.n, { tenet: result.tenet, note: result.note })
}

export async function promptRemorse (actor) {
  const b = readBeast(actor)
  if (b.stains <= 0) return null
  const pool = remorsePool(b)
  const ok = await DialogV2.confirm({
    window: { title: game.i18n.format(`${MODULE_ID}.remorse.PromptTitle`, { name: actor.name }), icon: 'fa-solid fa-scale-balanced' },
    classes: ['vtm-beast-dialog'],
    content: `<div class="vtm-beast-prompt"><p class="quote">Dawn is coming. Before you sleep, look at what you did tonight.</p>
      <p>${game.i18n.format(`${MODULE_ID}.remorse.PoolLine`, { pool, stains: b.stains })}</p></div>`,
    yes: { label: game.i18n.localize(`${MODULE_ID}.remorse.Roll`), icon: 'fa-solid fa-dice-d10' },
    no: { label: game.i18n.localize(`${MODULE_ID}.remorse.Later`) },
    rejectClose: false
  })
  if (ok) return rollRemorse(actor)
  return null
}

export async function rollRemorse (actor) {
  const b = readBeast(actor)
  if (b.stains <= 0) {
    ui.notifications.info(game.i18n.format(`${MODULE_ID}.remorse.NoStains`, { name: actor.name }))
    return null
  }
  const pool = remorsePool(b)
  const { roll, values, successes } = await rollPool(pool)
  const out = remorseOutcome({ humanity: b.humanity, successes })
  await actor.update({ 'system.humanity.value': out.humanity, 'system.humanity.stains': 0 })
  await postCard({
    actor,
    kind: 'remorse',
    title: out.kept ? game.i18n.localize(`${MODULE_ID}.remorse.Kept`) : game.i18n.localize(`${MODULE_ID}.remorse.Lost`),
    quote: out.kept ? 'It still hurts. Good. That means something\'s left.' : 'It doesn\'t hurt as much as it should. That\'s the worst part.',
    lines: [
      `${line('Pool', `${pool} dice`)} · ${line('Successes', successes)}`,
      `<span class="dice">${diceLine(values)}</span>`,
      `${line('Humanity', out.kept ? b.humanity : `${b.humanity} → ${out.humanity}`)} · ${game.i18n.localize(`${MODULE_ID}.remorse.Cleared`)}`
    ],
    rolls: [roll],
    extra: { kept: out.kept, from: b.humanity, to: out.humanity }
  })
  return out
}

/** End of the night: everyone with Stains is asked to roll Remorse (their player gets the prompt; offline characters fall to the GM). */
export async function callRemorse (actors = playerKindred()) {
  const stained = actors.filter(a => readBeast(a).stains > 0)
  if (!stained.length) return ui.notifications.info(game.i18n.localize(`${MODULE_ID}.remorse.NobodyStained`))
  for (const a of stained) await routePrompt(a, 'remorse')
}

/* ---------------- Compulsions ---------------- */

export async function rollCompulsion (actor, { cause = '' } = {}) {
  const roll = await new Roll('1d10').evaluate()
  const c = compulsionFor(roll.total)
  const clan = c.key === 'clan' ? clanName(actor) : null
  const label = clan ? `${c.label} (${clan})` : c.label
  await setCompulsion(actor, { key: c.key, label, text: c.text, cause, at: Date.now() })
  await postCard({
    actor,
    kind: 'compulsion',
    title: game.i18n.format(`${MODULE_ID}.compulsion.Title`, { label }),
    quote: cause || 'The Beast wants something.',
    lines: [esc(c.text), `${line('d10', roll.total)}`],
    rolls: [roll],
    buttons: [{ action: 'clear-compulsion', label: game.i18n.localize(`${MODULE_ID}.compulsion.Resolve`), icon: 'fa-solid fa-check' }],
    extra: { compulsion: c.key }
  })
  return c
}

export async function resolveCompulsion (actor) {
  const b = readBeast(actor)
  if (!b.compulsion) return
  await clearCompulsion(actor)
  return postCard({ actor, kind: 'calm', title: game.i18n.format(`${MODULE_ID}.compulsion.Resolved`, { label: b.compulsion.label }) })
}

/* ---------------- Hunger: Rouse and slaking ---------------- */

const ROUSE_ITEM = { name: 'Rouse the Blood', system: { level: 0, cost: 1, discipline: null } }

/** Rouse through wod5e's own native Rouse flow (same card, same Blood Potency rerolls) when it can be reached; the suite core's plain d10 Rouse otherwise. */
export async function rouse (actor) {
  try {
    const mod = await import('/systems/wod5e/system/actor/vtm/scripts/rouse.js')
    if (typeof mod._onRouseCheck === 'function') return mod._onRouseCheck(actor, ROUSE_ITEM, game.settings.get('core', 'rollMode'))
  } catch (err) {
    console.warn(`${MODULE_ID} | native Rouse not reachable, using the suite core's`, err)
  }
  return game.modules.get('vtm-chronicle-core')?.api?.rouseCheck(actor)
}

export async function slake (actor, n = 1, { source = '' } = {}) {
  const b = readBeast(actor)
  const to = clampHunger(b.hunger - n)
  if (to === b.hunger) return
  await setHunger(actor, to)
  return postCard({
    actor,
    kind: 'hunger',
    title: game.i18n.format(`${MODULE_ID}.hunger.Slaked`, { n: b.hunger - to }),
    quote: hungerState(to).line,
    lines: [source ? esc(source) : '', line('Hunger', `${b.hunger} → ${to}`)].filter(Boolean),
    extra: { from: b.hunger, to }
  })
}
