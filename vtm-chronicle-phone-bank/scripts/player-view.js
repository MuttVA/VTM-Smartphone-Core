/**
 * Mojave Mutual: what a player sees. It looks and talks like an ordinary banking app; the game
 * underneath (dots, strain, Difficulty) never shows here.
 *
 *   Resources       -> the account name (Everyday Checking ... Private Client)
 *   needs a roll    -> "For your security, verify this payment"
 *   strain          -> a "Spending insight" card
 *   buying past the -> a "Transfer from Savings" line before the charge
 *   balance
 */

import { needsRoll, money, signedMoney, parseAmount } from './money.js'
import {
  MODULE_ID, getAccount, resourcesDots, financeDots, request, bankName, rollTrigger, table, styleOf
} from './store.js'
import { words, TIER_NAMES, RESERVE_LINES } from './words.js'
import { resourcesRoll } from './roll.js'

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

const LOGO = `<svg class="mmb-logo" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#fff"/><circle cx="16" cy="14" r="6" fill="#e9893f"/><path d="M3 21c5-4 9-4 13-1s8 3 13-1v4a13 13 0 0 1-26 0z" fill="#0b5c63"/></svg>`

function when (at) {
  const d = new Date(at)
  const mins = (Date.now() - at) / 60000
  if (mins < 2) return 'just now'
  if (mins < 60) return `${Math.round(mins)} min ago`
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ' · ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function txRowHtml (t, W) {
  const cls = t.kind === 'in' ? 'in' : t.kind === 'declined' ? 'declined' : 'out'
  const amount = t.kind === 'declined' ? W.txDeclined : signedMoney(t.amount)
  return `<li class="mmb-tx">
    <span class="mmb-tx-icon ${cls}" aria-hidden="true">${esc((t.name || '?').charAt(0).toUpperCase())}</span>
    <span class="mmb-tx-main"><span class="mmb-tx-name">${esc(t.name)}</span><span class="mmb-tx-meta">${esc(t.meta)} · ${esc(when(t.at))}</span></span>
    <span class="mmb-tx-amt ${cls}">${esc(amount)}</span>
  </li>`
}

const greetingWord = () => {
  const h = new Date().getHours()
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
}

/**
 * Who this phone can send money to: every player character, plus anyone (an SPC included) saved in
 * this phone's Contacts, shown under the contact's name. Burner numbers can't receive money.
 */
function recipients (actor, ctx) {
  const identity = ctx.isNpcPhone ? actor : ctx.user
  const contacts = identity?.getFlag?.('vtm-chronicle-phone-contacts', 'contacts') ?? []
  const byId = new Map()
  for (const a of game.actors.contents) {
    if (a.id !== actor.id && a.hasPlayerOwner) byId.set(a.id, { id: a.id, name: a.name })
  }
  for (const c of contacts) {
    const a = game.actors.get(c.actorId)
    if (!a || a.id === actor.id || String(c.actorId).startsWith('burner-') || a.isBurner) continue
    byId.set(a.id, { id: a.id, name: c.name || a.name, sub: c.name && c.name !== a.name && a.hasPlayerOwner ? a.name : '' })
  }
  return [...byId.values()].sort((x, y) => x.name.localeCompare(y.name))
}

/** The name this phone knows a character by (their Contacts name, else the sheet name). */
function knownName (actor, toId, ctx) {
  const identity = ctx.isNpcPhone ? actor : ctx.user
  const c = (identity?.getFlag?.('vtm-chronicle-phone-contacts', 'contacts') ?? []).find(x => x.actorId === toId)
  return c?.name || game.actors.get(toId)?.name || ''
}

/**
 * Render the player app into contentEl for `actor`. `state` survives re-renders while the app is open
 * (screen, the payment being made, the last result).
 */
export function renderPlayer (contentEl, actor, state, ctx) {
  const root = document.createElement('div')
  root.className = 'mmb mmb-player'

  if (!actor) {
    root.innerHTML = `${header(bankName(), '', 'bank')}<div class="mmb-body"><div class="mmb-empty"><strong>No account on this phone.</strong><span>Assign a character to this player to open their account.</span></div></div>`
    contentEl.replaceChildren(root)
    return
  }

  const acct = getAccount(actor)
  const style = styleOf(actor)
  const W = words(style)
  if (style === 'ledger') root.classList.add('mmb-ledger')
  const name = W.title ?? bankName()
  const phone = ctx.phone
  // A notebook doesn't need a signal.
  const serviceOk = style === 'ledger' || !phone?.hasService || phone.hasService(ctx.user, ctx.isNpcPhone ? actor : null) !== false
  const dots = resourcesDots(actor)
  const tier = TIER_NAMES[style][dots]
  const first = (actor.name || '').split(/\s+/)[0]
  const go = (screen, extra = {}) => { Object.assign(state, { screen, ...extra }); ctx.rerender() }
  const txRow = (t) => txRowHtml(t, W)

  let body = ''
  const screen = serviceOk ? (state.screen || 'home') : 'noservice'

  if (screen === 'noservice') {
    body = `<div class="mmb-center"><div class="mmb-badge-icon warn" aria-hidden="true">!</div>${W.noService(esc(name))}</div>`
  } else if (screen === 'offline') {
    body = `<div class="mmb-center"><div class="mmb-badge-icon warn" aria-hidden="true">!</div>${W.offline}<button class="mmb-btn ghost" data-act="home">${esc(W.back)}</button></div>`
  } else if (screen === 'activity') {
    body = `<button class="mmb-back" data-act="home">‹ ${esc(W.home)}</button><h2 class="mmb-h">${esc(W.activityTitle)}</h2>
      <ul class="mmb-card mmb-list">${acct.tx.length ? acct.tx.map(txRow).join('') : `<li class="mmb-none">${esc(W.none)}</li>`}</ul>`
  } else if (screen === 'pay') {
    body = `<button class="mmb-back" data-act="home">‹ ${esc(W.home)}</button><h2 class="mmb-h">${esc(W.payTitle)}</h2>
      <p class="mmb-sub">${esc(W.payFrom(tier, acct.last4))}</p>
      <form class="mmb-card mmb-form" data-form="pay">
        <label>${esc(W.payTo)}<input name="merchant" required maxlength="80" placeholder="${esc(W.payPlaceholder)}" value="${esc(state.draft?.merchant ?? '')}"></label>
        <label>Amount<input name="amount" required inputmode="decimal" placeholder="$0.00" value="${esc(state.draft?.amount ?? '')}"></label>
        <button class="mmb-btn" type="submit">${esc(W.continue)}</button>
      </form>`
  } else if (screen === 'confirm' || screen === 'verify') {
    const sel = state.sel
    const verify = screen === 'verify' || (needsRoll(sel.amount, dots, table()) && rollTrigger() === 'auto')
    body = `<button class="mmb-back" data-act="${screen === 'verify' ? 'home' : 'pay'}">‹ ${esc(screen === 'verify' ? W.home : W.pay)}</button>
      <div class="mmb-card mmb-summary"><span class="mmb-sub">${esc(W.payingLine)}</span><strong>${esc(sel.merchant)}</strong><span class="mmb-big">${esc(money(sel.amount))}</span><span class="mmb-sub">${esc(W.fromLine(tier, acct.last4))}</span></div>
      ${verify
        ? `<div class="mmb-note info"><span class="mmb-shield" aria-hidden="true">${style === 'ledger' ? '?' : '✓'}</span><span>${esc(W.verifyNote)}</span></div>
           <button class="mmb-btn" data-act="verify"${state.busy ? ' disabled' : ''}>${esc(state.busy ? W.verifying : W.verifyBtn)}</button>`
        : `<button class="mmb-btn" data-act="pay-now"${state.busy ? ' disabled' : ''}>${esc(state.busy ? W.sending : W.payNow(money(sel.amount)))}</button>`}`
  } else if (screen === 'processing') {
    body = `<div class="mmb-center"><div class="mmb-badge-icon" aria-hidden="true">◷</div><h3>${esc(W.processingTitle)}</h3><p>${esc(W.processingBody(money(state.sel?.amount), state.sel?.merchant ?? ''))}</p><button class="mmb-btn ghost" data-act="home">${esc(W.back)}</button></div>`
  } else if (screen === 'done') {
    const r = state.result ?? {}
    const declined = r.status === 'declined'
    body = `<div class="mmb-center">
      <div class="mmb-badge-icon ${declined ? 'bad' : 'good'}" aria-hidden="true">${declined ? '×' : '✓'}</div>
      <h3>${esc(declined ? W.declinedTitle : state.sentTo ? W.sentTitle : W.paidTitle)}</h3>
      <p>${esc(money(state.sel?.amount))} · ${esc(state.sentTo ?? state.sel?.merchant)}</p>
      ${declined ? `<p class="mmb-sub">${esc(acct.frozen ? W.declinedFrozen : W.declinedBroke)}</p>` : ''}
      ${r.status === 'covered' ? `<div class="mmb-note">${esc(W.covered)}</div>` : ''}
      <button class="mmb-btn ghost" data-act="home">${esc(W.done)}</button></div>`
  } else if (screen === 'send') {
    const list = recipients(actor, ctx)
    body = `<button class="mmb-back" data-act="home">‹ ${esc(W.home)}</button><h2 class="mmb-h">${esc(W.sendTitle)}</h2><p class="mmb-sub">${esc(W.sendSub)}</p>
      <ul class="mmb-card mmb-list">${list.length ? list.map(a => `<li><button class="mmb-person" data-act="send-to" data-id="${a.id}"><span class="mmb-avatar" aria-hidden="true">${esc(a.name.charAt(0))}</span><span class="mmb-tx-main"><span class="mmb-tx-name">${esc(a.name)}</span>${a.sub ? `<span class="mmb-tx-meta">${esc(a.sub)}</span>` : ''}</span><span class="mmb-link">${esc(W.send)}</span></button></li>`).join('') : '<li class="mmb-none">Nobody to send to yet. Add people in Contacts.</li>'}</ul>`
  } else if (screen === 'send-amount') {
    body = `<button class="mmb-back" data-act="send">‹ ${esc(W.send)}</button><h2 class="mmb-h">${esc(W.sendTo(knownName(actor, state.toId, ctx)))}</h2>
      <form class="mmb-card mmb-form" data-form="send">
        <label>Amount<input name="amount" required inputmode="decimal" placeholder="$0.00"></label>
        <label>${esc(W.memo)}<input name="memo" maxlength="60" placeholder="Memo"></label>
        <button class="mmb-btn" type="submit"${state.busy ? ' disabled' : ''}>${esc(state.busy ? W.sending : W.sendBtn)}</button>
      </form>`
  } else {
    const prompted = acct.pending.filter(p => p.status === 'prompted')
    const review = acct.pending.filter(p => p.status !== 'prompted')
    const insight = W.insight[Math.min(acct.strain, 3)]
    const pill = style === 'ledger' ? '' : `<span class="mmb-pill">${dots >= 4 ? 'PRIVATE' : dots === 3 ? 'PREMIER' : 'MEMBER'}</span>`
    const reserve = style === 'ledger' ? `${tier}. ${RESERVE_LINES.ledger[dots]}.` : RESERVE_LINES.bank[dots]
    // Two wrappers that vanish upright (display: contents) and become the two columns sideways.
    body = `<div class="mmb-col mmb-col-a">
      ${acct.frozen ? `<div class="mmb-note bad">${W.frozen}</div>` : ''}
      ${prompted.map(p => `<div class="mmb-note info"><span>${W.actionNeeded(esc(money(p.amount)), esc(p.merchant))}</span><button class="mmb-btn small" data-act="open-verify" data-id="${p.id}">${esc(W.actionBtn)}</button></div>`).join('')}
      <div class="mmb-card mmb-account">
        <div class="mmb-row-between"><span class="mmb-acct-name">${esc(style === 'ledger' ? W.balanceLabel : `${tier} ••${acct.last4}`)}</span>${pill}</div>
        <span class="mmb-balance">${esc(money(acct.balance))}</span>
        ${style === 'ledger' ? '' : `<span class="mmb-sub">${esc(W.balanceLabel)}</span>`}
      </div>
      <div class="mmb-actions">
        <button class="mmb-btn" data-act="pay"${acct.frozen ? ' disabled' : ''}>${esc(W.pay)}</button>
        <button class="mmb-btn ghost" data-act="send"${acct.frozen ? ' disabled' : ''}>${esc(W.send)}</button>
        <button class="mmb-btn ghost" data-act="activity">${esc(W.activity)}</button>
      </div></div><div class="mmb-col mmb-col-b">
      ${review.length ? `<ul class="mmb-card mmb-list"><li class="mmb-list-title">${esc(W.processing)}</li>${review.map(p => `<li class="mmb-tx"><span class="mmb-tx-icon pending" aria-hidden="true">◷</span><span class="mmb-tx-main"><span class="mmb-tx-name">${esc(p.merchant)}</span><span class="mmb-tx-meta">${esc(W.pendingMeta)}</span></span><span class="mmb-tx-amt">${esc(signedMoney(-p.amount))}</span></li>`).join('')}</ul>` : ''}
      <div class="mmb-card mmb-list"><div class="mmb-tx"><span class="mmb-tx-main"><span class="mmb-tx-name">${esc(W.reserveTitle)}</span><span class="mmb-tx-meta mmb-wrap">${esc(reserve)}</span></span></div></div>
      ${insight ? `<div class="mmb-note warn"><span><strong>${esc(W.insightTitle)}</strong><br>${esc(insight)}</span></div>` : ''}
      <ul class="mmb-card mmb-list"><li class="mmb-list-title">${esc(W.recent)}</li>
        ${acct.tx.length ? acct.tx.slice(0, 4).map(txRow).join('') : `<li class="mmb-none">${esc(W.none)}</li>`}
        ${acct.tx.length > 4 ? `<li><button class="mmb-link-btn" data-act="activity">${esc(W.seeAll)}</button></li>` : ''}
      </ul></div>`
  }

  const sub = W.greeting ? `${greetingWord()}, ${first}` : actor.name
  root.innerHTML = `${header(name, sub, style)}<div class="mmb-body">${body}</div>`
  contentEl.replaceChildren(root)

  /* ---------------- wiring ---------------- */
  const run = async (op, payload, after) => {
    state.busy = true; ctx.rerender()
    const result = await request(op, payload)
    state.busy = false
    if (result?.status === 'offline') return go('offline')
    after(result ?? {})
  }

  root.addEventListener('submit', (ev) => {
    ev.preventDefault()
    const form = ev.target
    const data = Object.fromEntries(new FormData(form).entries())
    if (form.dataset.form === 'pay') {
      const amount = parseAmount(data.amount)
      const merchant = String(data.merchant || '').trim()
      state.draft = { merchant, amount: data.amount }
      if (!merchant || !Number.isFinite(amount)) { ui.notifications.warn('Enter who to pay and an amount.'); return }
      go('confirm', { sel: { merchant, amount, pendingId: null } })
    } else if (form.dataset.form === 'send') {
      const amount = parseAmount(data.amount)
      if (!Number.isFinite(amount)) { ui.notifications.warn('Enter an amount.'); return }
      state.sel = { amount }
      const toName = knownName(actor, state.toId, ctx)
      run('transfer', { fromId: actor.id, toId: state.toId, amount, memo: data.memo }, (r) => go('done', { result: r, sentTo: toName }))
    }
  })

  root.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-act]')
    if (!btn || btn.disabled) return
    const act = btn.dataset.act
    if (act === 'home') return go('home', { sel: null, result: null, sentTo: null, draft: null })
    if (act === 'pay') return go('pay', { draft: null })
    if (act === 'send') return go('send')
    if (act === 'activity') return go('activity')
    if (act === 'send-to') return go('send-amount', { toId: btn.dataset.id })
    if (act === 'open-verify') {
      const p = getAccount(actor).pending.find(x => x.id === btn.dataset.id)
      if (p) go('verify', { sel: { merchant: p.merchant, amount: p.amount, pendingId: p.id } })
      return
    }
    if (act === 'pay-now') {
      const sel = state.sel
      return run('purchase', { actorId: actor.id, merchant: sel.merchant, amount: sel.amount, pendingId: sel.pendingId }, (r) => {
        if (r.status === 'pending') go('processing')
        else go('done', { result: r, sentTo: null })
      })
    }
    if (act === 'verify') {
      const sel = state.sel
      if (!game.user.isGM && !game.users.activeGM) return go('offline')
      state.busy = true; ctx.rerender()
      const a = getAccount(actor)
      const roll = await resourcesRoll(actor, { price: sel.amount, dots: resourcesDots(actor), finance: financeDots(actor), strain: a.strain, merchant: sel.merchant })
      const r = await request('purchase', { actorId: actor.id, merchant: sel.merchant, amount: sel.amount, roll, pendingId: sel.pendingId })
      state.busy = false
      if (r?.status === 'offline') return go('offline')
      go('done', { result: r ?? {}, sentTo: null })
    }
  })
}

const BOOK = `<svg class="mmb-logo" viewBox="0 0 32 32" aria-hidden="true"><rect x="6" y="3" width="21" height="26" rx="2" fill="#3b2a1a"/><rect x="9" y="3" width="2" height="26" fill="#2a1d11"/><rect x="14" y="9" width="10" height="2" rx="1" fill="#c9a66b"/><rect x="14" y="13" width="7" height="2" rx="1" fill="#c9a66b"/></svg>`

export function header (name, greeting, style = 'bank') {
  return `<header class="mmb-header">${style === 'ledger' ? BOOK : LOGO}<span class="mmb-brand"><strong>${esc(name)}</strong>${greeting ? `<span>${esc(greeting)}</span>` : ''}</span></header>`
}
