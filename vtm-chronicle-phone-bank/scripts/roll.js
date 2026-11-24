/**
 * Mojave Mutual: the Resources roll, made on the paying player's own client so the dice are theirs.
 * Plain d10s (no Hunger dice), posted to chat as a small card. The phone itself only ever says
 * "verify this payment"; the numbers live here, in chat.
 */

import { countSuccesses, rollSpec, money } from './money.js'
import { MODULE_ID, table } from './store.js'

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export async function resourcesRoll (actor, { price, dots, finance, strain, merchant }) {
  const { pool, difficulty, rating } = rollSpec({ price, dots, finance, strain }, table())
  const roll = await new Roll(`${pool}d10`).evaluate()
  const values = roll.dice[0]?.results?.map(r => r.result) ?? []
  const successes = countSuccesses(values)
  const ok = successes >= difficulty
  const dice = values.map(v => `<span class="mmb-die${v === 10 ? ' crit' : v >= 6 ? ' hit' : ''}">${v}</span>`).join('')
  const content = `
    <div class="mmb-chat">
      <div class="mmb-chat-head"><i class="fa-solid fa-building-columns"></i> Resources roll</div>
      <div class="mmb-chat-what">${esc(merchant)}, ${esc(money(price))} (cost ${rating})</div>
      <div class="mmb-chat-pool">Finance + Resources: ${pool} ${pool === 1 ? 'die' : 'dice'} · Difficulty ${difficulty}${strain ? ` (cost ${rating} + strain ${strain})` : ''}</div>
      <div class="mmb-chat-dice">${dice}</div>
      <div class="mmb-chat-result ${ok ? 'ok' : 'fail'}">${successes} ${successes === 1 ? 'success' : 'successes'}: ${ok ? 'Resources hold. Strain goes up by one.' : 'Failure. The purchase goes through, and Resources drop by one once the Storyteller confirms.'}</div>
    </div>`
  try {
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor }),
      content,
      rolls: [roll],
      flags: { [MODULE_ID]: { resourcesRoll: true } }
    })
  } catch (err) {
    console.warn(`${MODULE_ID} | couldn't post the roll to chat`, err)
  }
  return { pool, difficulty, values, successes }
}
