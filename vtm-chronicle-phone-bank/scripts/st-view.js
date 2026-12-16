/**
 * Mojave Mutual: the Storyteller's side, shown on the GM's own phone (and in the GM Panel's
 * Chronicle Settings). Everything the players never see lives here: dots, strain, the roll inbox.
 */

import { TIERS, money, parseAmount, freeBelow, DEFAULT_TABLE } from './money.js'
import { TIER_NAMES } from './words.js'
import {
  MODULE_ID, getAccount, hasAccount, resourcesDots, financeDots, request, rollTrigger, table, bankName, styleOf, payOf
} from './store.js'
import { esc, header } from './player-view.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


/** 0.4.1: the chronicle month 'YYYY-MM' (the Calendar's date, else the real one); a manual payday marks it paid. */
function chronicleMonth () {
  let d = null
  try { d = game.modules.get('vtm-chronicle-phone-calendar')?.api?.getCurrentDate?.() } catch { /* none */ }
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

const dotsText = (n) => '●'.repeat(n) + '○'.repeat(5 - n)

/** Player characters first, then any NPC that already has an account. */
function bankActors () {
  return chronicleActors()
    .filter(a => a.hasPlayerOwner || hasAccount(a))
    .sort((x, y) => (Number(y.hasPlayerOwner) - Number(x.hasPlayerOwner)) || x.name.localeCompare(y.name))
}

export function renderStoryteller (contentEl, state, ctx) {
  const root = document.createElement('div')
  root.className = 'mmb mmb-st'
  const go = (screen, extra = {}) => { Object.assign(state, { screen, ...extra }); ctx.rerender() }
  const screen = state.screen || 'list'
  let body = ''

  if (screen === 'account') {
    const actor = game.actors.get(state.actorId)
    if (!actor) { state.screen = 'list'; return renderStoryteller(contentEl, state, ctx) }
    const acct = getAccount(actor)
    const dots = resourcesDots(actor)
    body = `<button class="mmb-back" data-act="list">‹ All accounts</button>
      <h2 class="mmb-h">${esc(actor.name)}</h2>
      <div class="mmb-card mmb-st-facts">
        <div><span>Resources</span><strong class="gold">${dotsText(dots)}</strong></div>
        <div><span>Finance</span><strong>${financeDots(actor)}</strong></div>
        <div><span>Strain</span><strong>+${acct.strain}</strong></div>
        <div><span>${styleOf(actor) === 'ledger' ? 'Ledger' : 'Account'}</span><strong>${esc(TIER_NAMES[styleOf(actor)][dots])}</strong></div>
        <div><span>Checking</span><strong>${esc(money(acct.balance))}</strong></div>
        <div><span>Savings</span><strong>${esc(money(acct.savings))}</strong></div>
        ${styleOf(actor) === 'ledger' ? '' : `<div><span>Cash in wallet</span><strong>${esc(money(acct.cash))}</strong></div>`}
        <div><span>No roll below</span><strong>${esc(money(freeBelow(dots, table())))}</strong></div>
        <div class="wide"><span>Net worth (Resources ${dots})</span><strong>${esc(table().levels[dots].netWorth)}</strong></div>
      </div>
      <div class="mmb-card mmb-form">
        <span class="mmb-label">How ${esc(actor.name)} keeps money</span>
        <div class="mmb-actions two">
          <button class="mmb-btn ${styleOf(actor) === 'bank' ? '' : 'ghost'}" data-act="style" data-val="bank" aria-pressed="${styleOf(actor) === 'bank'}">${esc(bankName())}</button>
          <button class="mmb-btn ${styleOf(actor) === 'ledger' ? '' : 'ghost'}" data-act="style" data-val="ledger" aria-pressed="${styleOf(actor) === 'ledger'}">Ledger</button>
        </div>
        <span class="mmb-sub">${styleOf(actor) === 'ledger' ? 'A notebook of cash, chips and gold. Nothing traceable: big moves never reach the Chronicle Wire as a paper trail.' : 'An ordinary bank app. Big moves leave a paper trail on the Chronicle Wire.'}${acct.style ? '' : ' (world default)'}</span>
      </div>
      ${acct.frozen ? '<div class="mmb-note bad">This account is restricted. Payments and transfers are declined.</div>' : ''}
      <form class="mmb-card mmb-form" data-form="post">
        <div class="mmb-seg" role="group" aria-label="Charge or deposit">
          <label><input type="radio" name="kind" value="charge" checked> Charge</label>
          <label><input type="radio" name="kind" value="deposit"> Deposit</label>
        </div>
        <div class="mmb-seg" role="group" aria-label="Which account">
          <label><input type="radio" name="account" value="checking" checked> Checking</label>
          <label><input type="radio" name="account" value="savings"> Savings</label>
          ${styleOf(actor) === 'ledger' ? '' : '<label><input type="radio" name="account" value="cash"> Cash</label>'}
        </div>
        <label>From or to<input name="name" required maxlength="80" placeholder="Room 1412, a Strip hotel"></label>
        <label>Amount<input name="amount" required inputmode="decimal" placeholder="$0.00"></label>
        <label>Note shown to the player (optional)<input name="meta" maxlength="80" placeholder="Debit card · last night, 4:02 AM"></label>
        <button class="mmb-btn" type="submit">Post it</button>
      </form>
      <form class="mmb-card mmb-form" data-form="move">
        <span class="mmb-label">Move money</span>
        <div class="mmb-seg" role="group" aria-label="Direction">
          <label><input type="radio" name="dir" value="out" checked> From ${esc(actor.name)}</label>
          <label><input type="radio" name="dir" value="in"> To ${esc(actor.name)}</label>
        </div>
        <label>Other character<select name="other" required>${chronicleActors().filter(o => o.id !== actor.id && !o.isBurner).sort((x, y) => (Number(y.hasPlayerOwner) - Number(x.hasPlayerOwner)) || x.name.localeCompare(y.name)).map(o => `<option value="${o.id}">${esc(o.name)}${o.hasPlayerOwner ? '' : ' (SPC)'}</option>`).join('')}</select></label>
        <label>Amount<input name="amount" required inputmode="decimal" placeholder="$0.00"></label>
        <label>Memo both sides see (optional)<input name="memo" maxlength="60" placeholder="For the job at the Strip"></label>
        <button class="mmb-btn" type="submit">Send transfer</button>
      </form>
      <form class="mmb-card mmb-form" data-form="balance">
        <label>Checking balance<input name="balance" inputmode="decimal" value="${esc(acct.balance.toFixed(2))}"></label>
        <label>Savings balance<input name="savings" inputmode="decimal" value="${esc(acct.savings.toFixed(2))}"></label>
        ${styleOf(actor) === 'ledger' ? '' : `<label>Cash in wallet<input name="cash" inputmode="decimal" value="${esc(acct.cash.toFixed(2))}"></label>`}
        <button class="mmb-btn ghost" type="submit">Save balances</button>
      </form>
      <form class="mmb-card mmb-form" data-form="pay">
        <label>Monthly pay<input name="pay" inputmode="decimal" value="${acct.pay == null ? '' : esc(acct.pay.toFixed(2))}" placeholder="${esc(money(table().levels[dots].income))} (Resources ${dots})"></label>
        <p class="mmb-sub">What Payday puts in checking. Leave it empty to use the money table for their Resources dots; 0 means no pay.</p>
        <button class="mmb-btn ghost" type="submit">Save pay</button>
      </form>
      <div class="mmb-actions two">
        <button class="mmb-btn ghost" data-act="reseed">Reset to Resources</button>
        <button class="mmb-btn ghost" data-act="strain0">Reset strain</button>
        <button class="mmb-btn ghost" data-act="payday-one">Payday (${esc(money(payOf(actor, acct)))})</button>
        <button class="mmb-btn ${acct.frozen ? '' : 'danger'}" data-act="freeze">${acct.frozen ? 'Lift restriction' : 'Restrict account'}</button>
      </div>
      <ul class="mmb-card mmb-list"><li class="mmb-list-title">Recent activity</li>
        ${acct.tx.slice(0, 12).map(t => `<li class="mmb-tx"><span class="mmb-tx-main"><span class="mmb-tx-name">${esc(t.name)}</span><span class="mmb-tx-meta">${esc(t.meta)}</span></span><span class="mmb-tx-amt">${t.kind === 'declined' ? 'Declined' : esc(money(t.amount))}${t.acct ? ` <span class="mmb-sub">${t.acct === 'savings' ? 'sav' : 'cash'}</span>` : ''}</span></li>`).join('') || '<li class="mmb-none">Nothing yet.</li>'}
      </ul>`
  } else if (screen === 'table') {
    const t = table()
    body = `<button class="mmb-back" data-act="list">‹ All accounts</button>
      <h2 class="mmb-h">Money table</h2>
      <p class="mmb-sub">What each Resources dot is worth, in 2024 dollars. Players never see this.</p>
      <form class="mmb-form mmb-table-form" data-form="table">
        ${t.levels.map((row, i) => `<fieldset class="mmb-card mmb-level">
          <legend><span class="gold">${dotsText(i)}</span> ${i} ${i === 1 ? 'dot' : 'dots'} · ${esc(TIERS[i])}</legend>
          <label class="wide">Net worth it stands for<input name="netWorth${i}" maxlength="60" value="${esc(row.netWorth)}"></label>
          <label>Income / month<input name="income${i}" inputmode="numeric" value="${row.income}"></label>
          <label>No roll below<input name="noRollBelow${i}" inputmode="numeric" value="${row.noRollBelow}"></label>
          <label>Starting checking<input name="checking${i}" inputmode="numeric" value="${row.checking}"></label>
          <label>Starting savings<input name="savings${i}" inputmode="numeric" value="${row.savings}"></label>
        </fieldset>`).join('')}
        <p class="mmb-sub">A purchase at or above a character's "no roll below" needs a roll. Its cost rating (the Difficulty before strain) is the highest dot level whose "no roll below" the price reaches.</p>
        <div class="mmb-actions two"><button class="mmb-btn" type="submit">Save table</button><button class="mmb-btn ghost" type="button" data-act="table-default">Back to defaults</button></div>
      </form>`
  } else {
    const actors = bankActors()
    const inbox = []
    for (const a of actors) {
      const acct = getAccount(a)
      for (const p of acct.pending) inbox.push({ kind: 'pending', a, p })
      if (acct.lowerAsk) inbox.push({ kind: 'lower', a, l: acct.lowerAsk })
    }
    const trig = rollTrigger()
    body = `<div class="mmb-row-between"><h2 class="mmb-h">Storyteller</h2><button class="mmb-btn small" data-act="payday-all">Payday for all</button></div>
      <div class="mmb-card mmb-form">
        <span class="mmb-label">When does the Resources roll happen?</span>
        <div class="mmb-actions two">
          <button class="mmb-btn ${trig === 'auto' ? '' : 'ghost'}" data-act="trigger" data-val="auto" aria-pressed="${trig === 'auto'}">Automatic</button>
          <button class="mmb-btn ${trig === 'gm' ? '' : 'ghost'}" data-act="trigger" data-val="gm" aria-pressed="${trig === 'gm'}">I prompt rolls</button>
        </div>
        <span class="mmb-sub">${trig === 'auto' ? 'A payment at or above their Resources asks the player to verify it, and the roll happens then.' : 'Payments at or above their Resources wait here as "processing" until you prompt a roll, let them through, or decline.'}</span>
      </div>
      ${inbox.length ? `<span class="mmb-label">Waiting on you</span>${inbox.map(item => item.kind === 'pending'
        ? `<div class="mmb-card mmb-inbox warn">
            <div class="mmb-row-between"><strong>${esc(item.a.name)}: ${esc(item.p.merchant)}</strong><strong>${esc(money(item.p.amount))}</strong></div>
            <span class="mmb-sub">Cost ${item.p.rating}, Resources ${resourcesDots(item.a)}. ${item.p.status === 'prompted' ? 'Roll prompted; waiting for the player to verify.' : `A roll would be ${financeDots(item.a) + resourcesDots(item.a)} dice against Difficulty ${item.p.rating + getAccount(item.a).strain}.`}</span>
            <div class="mmb-actions three">
              <button class="mmb-btn small" data-act="st-prompt" data-actor="${item.a.id}" data-id="${item.p.id}"${item.p.status === 'prompted' ? ' disabled' : ''}>Prompt roll</button>
              <button class="mmb-btn small ghost" data-act="st-allow" data-actor="${item.a.id}" data-id="${item.p.id}">Let through</button>
              <button class="mmb-btn small ghost" data-act="st-decline" data-actor="${item.a.id}" data-id="${item.p.id}">Decline</button>
            </div></div>`
        : `<div class="mmb-card mmb-inbox bad">
            <div class="mmb-row-between"><strong>${esc(item.a.name)}: roll failed</strong><span class="mmb-sub">${item.l.successes} vs ${item.l.difficulty}</span></div>
            <span class="mmb-sub">${esc(item.l.merchant)}, ${esc(money(item.l.amount))}. Lower Resources from ${item.l.from} to ${item.l.to} on the sheet?</span>
            <div class="mmb-actions two">
              <button class="mmb-btn small danger" data-act="st-lower" data-actor="${item.a.id}">Lower Resources</button>
              <button class="mmb-btn small ghost" data-act="st-keep" data-actor="${item.a.id}">Keep it</button>
            </div></div>`).join('')}` : ''}
      <span class="mmb-label">Accounts</span>
      <ul class="mmb-card mmb-list">
        ${actors.length ? actors.map(a => {
          const acct = getAccount(a); const d = resourcesDots(a)
          const flags = [`savings ${money(acct.savings)}`, acct.cash ? `cash ${money(acct.cash)}` : '', styleOf(a) === 'ledger' ? 'Ledger' : '', acct.frozen ? 'Restricted' : '', acct.pending.length ? `${acct.pending.length} pending` : '', acct.strain ? `strain +${acct.strain}` : ''].filter(Boolean).join(' · ')
          return `<li><button class="mmb-person" data-act="open" data-id="${a.id}"><span class="mmb-avatar" aria-hidden="true">${esc(a.name.charAt(0))}</span><span class="mmb-tx-main"><span class="mmb-tx-name">${esc(a.name)}</span><span class="mmb-tx-meta"><span class="gold">${dotsText(d)}</span>${flags ? ` · ${esc(flags)}` : ''}</span></span><span class="mmb-tx-amt">${esc(money(acct.balance))}</span></button></li>`
        }).join('') : '<li class="mmb-none">No player characters yet.</li>'}
      </ul>
      <button class="mmb-link-btn" data-act="table">Edit the money table</button>`
  }

  root.innerHTML = `${header(bankName(), 'Storyteller')}<div class="mmb-body">${body}</div>`
  contentEl.replaceChildren(root)

  const act = async (op, payload) => {
    const r = await request(op, payload)
    if (r?.status === 'error') ui.notifications.warn(`${bankName()}: that didn't go through.`)
    ctx.rerender()
    return r
  }

  root.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const form = ev.target
    const data = Object.fromEntries(new FormData(form).entries())
    if (form.dataset.form === 'post') {
      const amount = parseAmount(data.amount)
      if (!Number.isFinite(amount) || !String(data.name).trim()) return ui.notifications.warn('Enter a name and an amount.')
      await act('stPost', { actorId: state.actorId, kind: data.kind, name: String(data.name).trim(), amount, meta: String(data.meta || '').trim(), account: ['savings', 'cash'].includes(data.account) ? data.account : 'checking' })
    } else if (form.dataset.form === 'move') {
      const amount = parseAmount(data.amount)
      if (!Number.isFinite(amount) || !data.other) return ui.notifications.warn('Pick a character and an amount.')
      const [fromId, toId] = data.dir === 'in' ? [data.other, state.actorId] : [state.actorId, data.other]
      const r = await act('transfer', { fromId, toId, amount, memo: String(data.memo || '').trim() })
      if (r?.status === 'declined') ui.notifications.warn('Declined: the sender has no savings to cover it, or the account is restricted.')
    } else if (form.dataset.form === 'balance') {
      const n = Number(String(data.balance).replace(/[$,\s]/g, ''))
      const sv = Number(String(data.savings).replace(/[$,\s]/g, ''))
      if (!Number.isFinite(n) || !Number.isFinite(sv)) return ui.notifications.warn('Enter a number.')
      const cash = data.cash == null ? null : Number(String(data.cash).replace(/[$,\s]/g, ''))
      await act('stSetBalance', { actorId: state.actorId, balance: n, savings: sv, cash: Number.isFinite(cash) ? cash : null })
    } else if (form.dataset.form === 'pay') {
      const raw = String(data.pay ?? '').replace(/[$,\s]/g, '')
      const n = raw === '' ? null : Number(raw)
      if (n !== null && !Number.isFinite(n)) return ui.notifications.warn('Enter an amount, or leave it empty.')
      await act('stPay', { actorId: state.actorId, pay: n })
      ui.notifications.info(n === null ? 'Pay follows the money table again.' : `Monthly pay set to ${money(Math.max(0, n))}.`)
    } else if (form.dataset.form === 'table') {
      const num = (k) => Math.max(0, Math.round(Number(String(data[k]).replace(/[$,\s]/g, '')) || 0))
      const next = {
        levels: [0, 1, 2, 3, 4, 5].map(i => ({ netWorth: String(data[`netWorth${i}`] || '').trim(), income: num(`income${i}`), checking: num(`checking${i}`), savings: num(`savings${i}`), noRollBelow: Math.max(1, num(`noRollBelow${i}`)) }))
      }
      const nrb = next.levels.map(l => l.noRollBelow)
      if (nrb.some((v, i) => i > 1 && v < nrb[i - 1])) ui.notifications.warn('Heads up: "no roll below" goes down somewhere between dots. Saved anyway.')
      await game.settings.set(MODULE_ID, 'moneyTable', next)
      ui.notifications.info('Money table saved.')
      go('list')
    }
  })

  root.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-act]')
    if (!btn || btn.disabled) return
    const a = btn.dataset.act
    const actorId = btn.dataset.actor
    if (a === 'list') return go('list')
    if (a === 'table') return go('table')
    if (a === 'open') return go('account', { actorId: btn.dataset.id })
    if (a === 'trigger') { await game.settings.set(MODULE_ID, 'rollTrigger', btn.dataset.val); return ctx.rerender() }
    if (a === 'table-default') { await game.settings.set(MODULE_ID, 'moneyTable', foundry.utils.deepClone(DEFAULT_TABLE)); return ctx.rerender() }
    if (a === 'payday-all') {
      const ids = chronicleActors().filter(x => x.hasPlayerOwner).map(x => x.id)
      const r = await act('payday', { actorIds: ids, month: chronicleMonth() })
      if (r?.count != null) ui.notifications.info(`Payday: ${r.count} account${r.count === 1 ? '' : 's'} paid.`)
      return
    }
    if (a === 'payday-one') return act('payday', { actorIds: [state.actorId], month: chronicleMonth() })
    if (a === 'style') return act('stStyle', { actorId: state.actorId, style: btn.dataset.val })
    if (a === 'reseed') return act('stReseed', { actorId: state.actorId })
    if (a === 'strain0') return act('stResetStrain', { actorId: state.actorId })
    if (a === 'freeze') return act('stFreeze', { actorId: state.actorId, frozen: !getAccount(game.actors.get(state.actorId)).frozen })
    if (a === 'st-prompt') return act('stPrompt', { actorId, pendingId: btn.dataset.id })
    if (a === 'st-allow') return act('stAllow', { actorId, pendingId: btn.dataset.id })
    if (a === 'st-decline') return act('stDecline', { actorId, pendingId: btn.dataset.id })
    if (a === 'st-lower') return act('stLower', { actorId, confirm: true })
    if (a === 'st-keep') return act('stLower', { actorId, confirm: false })
  })
}
