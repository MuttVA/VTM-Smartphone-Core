/**
 * Dead Drop: the finish card. When the Storyteller settles a job, each crew member's player gets the
 * whole screen for a moment: JOB DONE in gold or BLOWN in blood red, the money counting up, the boon,
 * the Heat, and the SPC's last word. Tap to close; it goes on its own after a few seconds.
 */

import { money } from './rules.js'
import { esc } from './player-view.js'

const WORDS = {
  clean: { big: 'Job done', small: 'Clean work' },
  bonus: { big: 'Job done', small: 'Above and beyond' },
  messy: { big: 'Messy', small: 'Done, but loud' },
  failed: { big: 'Blown', small: 'It went wrong' }
}

let current = null

export function showFinish (card) {
  if (!card || !WORDS[card.kind]) return
  current?.remove()
  const w = WORDS[card.kind]
  const el = document.createElement('div')
  el.className = `hj-finish is-${card.kind}`
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', `${w.big}: ${card.title}`)
  const face = card.giverImg ? `<img src="${esc(card.giverImg)}" alt="">` : `<span>${esc(String(card.giverName ?? '?').charAt(0))}</span>`
  const lines = [
    card.cash ? `<div class="hj-finish-cash"><b data-count="${Number(card.cash) || 0}">$0</b>${card.bonus ? `<small>+${Math.round(card.bonus * 100)}% for trust</small>` : ''}</div>` : '',
    card.boon ? `<div class="hj-finish-line"><i class="fa-solid fa-handshake"></i> ${esc(card.giverName)} owes you a ${esc(card.boon)} boon</div>` : '',
    card.heat ? `<div class="hj-finish-line is-heat"><i class="fa-solid fa-fire"></i> +${card.heat} Heat</div>` : '',
    card.kind === 'failed' ? `<div class="hj-finish-line"><i class="fa-solid fa-snowflake"></i> ${esc(String(card.giverName ?? '').split(' ')[0])} won't call for a few nights</div>` : ''
  ].join('')
  el.innerHTML = `<div class="hj-finish-glow"></div>
    <div class="hj-finish-card">
      <div class="hj-finish-face">${face}</div>
      <div class="hj-finish-small">${esc(w.small)}${card.who ? ` · ${esc(card.who)}` : ''}</div>
      <div class="hj-finish-big">${esc(w.big)}</div>
      <div class="hj-finish-title">${esc(card.title)}</div>
      ${lines}
      ${card.note ? `<blockquote class="hj-finish-note">“${esc(card.note)}”<cite>${esc(card.giverName)}</cite></blockquote>` : ''}
      <div class="hj-finish-tap">Tap to close</div>
    </div>`
  const close = () => {
    if (!el.isConnected) return
    el.classList.add('is-out')
    setTimeout(() => el.remove(), 350)
    if (current === el) current = null
  }
  el.addEventListener('click', close)
  document.body.appendChild(el)
  current = el
  // Count the money up.
  const b = el.querySelector('[data-count]')
  if (b) {
    const target = Number(b.dataset.count) || 0
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches || document.body.classList.contains('vtmc-reduce-motion')
    if (reduce) b.textContent = money(target)
    else {
      const t0 = performance.now()
      const tick = (t) => {
        const k = Math.min(1, (t - t0) / 1400)
        b.textContent = money(target * (1 - Math.pow(1 - k, 3)))
        if (k < 1 && el.isConnected) requestAnimationFrame(tick)
      }
      setTimeout(() => requestAnimationFrame(tick), 350)
    }
  }
  setTimeout(close, card.note ? 9000 : 7000)
}
