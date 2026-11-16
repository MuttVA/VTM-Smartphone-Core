// The Beast: chat cards and the night log. Every card this module posts carries flags[MODULE_ID].event, which is how the lead GM's client logs it (one place, no double entries) and how
// the button hook below knows the card is ours.

import { MODULE_ID, audienceIds, esc } from './actor.js'

const LOG_MAX = 80

/** Card kinds and their icons. The kind also becomes a CSS class, so each one gets its own accent. */
const ICONS = {
  hunger: 'fa-solid fa-droplet',
  messy: 'fa-solid fa-burst',
  bestial: 'fa-solid fa-paw',
  compulsion: 'fa-solid fa-brain',
  frenzy: 'fa-solid fa-fire',
  calm: 'fa-solid fa-wind',
  stain: 'fa-solid fa-hand-holding-droplet',
  remorse: 'fa-solid fa-scale-balanced',
  degeneration: 'fa-solid fa-heart-crack',
  night: 'fa-solid fa-moon'
}

/**
 * Posts one Beast card. `buttons`: [{ action, label, icon?, gmOnly? }] — `action` is looked up in the handler table main.js registers. `rolls` are attached so Dice So Nice and the
 * dice tooltip still work. Visibility follows the world setting: everyone, or just the GM and the Actor's owners.
 */
export async function postCard ({ actor, kind, title, lines = [], quote = '', buttons = [], rolls = [], gmOnly = false, extra = {} }) {
  const vis = game.settings.get(MODULE_ID, 'cardVisibility')
  const whisper = gmOnly ? game.users.filter(u => u.isGM).map(u => u.id) : (vis === 'public' || !actor ? [] : audienceIds(actor))
  const btns = buttons.map(b => `<button type="button" data-beast-action="${esc(b.action)}"${b.gmOnly ? ' data-gm-only="1"' : ''}><i class="${esc(b.icon ?? 'fa-solid fa-dice-d10')}"></i> ${esc(b.label)}</button>`).join('')
  const content = `
    <div class="vtm-beast-card vtm-beast-${esc(kind)}">
      <header>
        ${actor?.img ? `<img src="${esc(actor.img)}" alt="">` : ''}
        <div><h3><i class="${ICONS[kind] ?? 'fa-solid fa-skull'}"></i> ${esc(title)}</h3>${actor ? `<span class="who">${esc(actor.name)}</span>` : ''}</div>
      </header>
      ${quote ? `<p class="quote">${esc(quote)}</p>` : ''}
      ${lines.map(l => `<p>${l}</p>`).join('')}
      ${btns ? `<footer>${btns}</footer>` : ''}
    </div>`
  return ChatMessage.create({
    content,
    speaker: actor ? ChatMessage.getSpeaker({ actor }) : ChatMessage.getSpeaker(),
    whisper,
    rolls,
    flags: { [MODULE_ID]: { event: { kind, title, actorId: actor?.id ?? null, actorName: actor?.name ?? '', ...extra } } }
  })
}

/** Text-safe line helpers for card bodies (cards take HTML lines so numbers can be bolded). */
export const line = (label, value) => `<strong>${esc(label)}</strong> ${esc(value)}`

/* ---------------- the night log (a world setting the lead GM writes; the Night Desk reads it) ---------------- */

export function getLog () {
  return game.settings.get(MODULE_ID, 'nightLog') ?? []
}

export async function appendLog (entry) {
  const log = [{ at: Date.now(), ...entry }, ...getLog()].slice(0, LOG_MAX)
  await game.settings.set(MODULE_ID, 'nightLog', log)
}

export const clearLog = () => game.settings.set(MODULE_ID, 'nightLog', [])

/**
 * Wires every Beast card's buttons. `handlers[action](message, event)`. Owner-or-GM gating happens here once: a button is only live for the GM, or for an owner of the card's Actor
 * when the button isn't GM-only; everyone else sees it disabled.
 */
export function bindCardButtons (handlers) {
  Hooks.on('renderChatMessageHTML', (message, html) => {
    const ev = message.getFlag(MODULE_ID, 'event')
    if (!ev) return
    const actor = ev.actorId ? game.actors.get(ev.actorId) : null
    for (const btn of html.querySelectorAll('[data-beast-action]')) {
      const gmOnly = btn.dataset.gmOnly === '1'
      const allowed = game.user.isGM || (!gmOnly && actor?.isOwner)
      if (!allowed) { btn.disabled = true; continue }
      btn.addEventListener('click', async (event) => {
        event.preventDefault()
        const fn = handlers[btn.dataset.beastAction]
        if (!fn) return
        btn.disabled = true
        try { await fn(message, actor, event) } finally { btn.disabled = false }
      })
    }
  })
}
