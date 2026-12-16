// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

// Night Desk 0.6: timed drops. The Storyteller queues something to happen on the players' phones by itself, later:
//   text     an NPC texts a character (Messages)
//   call     an NPC rings a character; if nobody answers, the words are left as a voicemail (Calls)
//   post     a Nightfeed post, by an NPC or a persona (an outlet, a stranger)
//   charge   a charge on a character's bank account; deposit: money in (Bank)
// ...when the chronicle clock (Phone: Calendar) reaches a time, or when a scene is activated.
// Drops live in one world setting. Only the lead GM's client fires them (once each), checking every few seconds, whenever the
// chronicle clock is moved, and whenever the active scene changes. Each one fired goes on the Chronicle Wire.

export const MODULE_ID = 'vtm-chronicle-nightdesk'
const CORE_ID = 'vtm-chronicle-core'
export const KINDS = {
  text: { icon: 'fa-comment', label: 'Text', needs: ['from', 'to', 'text'], module: 'vtm-chronicle-phone-messages' },
  call: { icon: 'fa-phone', label: 'Call', needs: ['from', 'to'], module: 'vtm-chronicle-phone-calls' },
  post: { icon: 'fa-hashtag', label: 'Nightfeed post', needs: ['text'], module: 'vtm-chronicle-phone-feed' },
  charge: { icon: 'fa-credit-card', label: 'Bank charge', needs: ['to', 'amount'], module: 'vtm-chronicle-phone-bank' },
  deposit: { icon: 'fa-money-bill-wave', label: 'Bank deposit', needs: ['to', 'amount'], module: 'vtm-chronicle-phone-bank' }
}

const isLeadGM = () => !!game.user.isGM && (game.users.activeGM?.isSelf ?? true)
const calendar = () => (game.modules.get('vtm-chronicle-phone-calendar')?.active ? game.modules.get('vtm-chronicle-phone-calendar').api ?? null : null)
const mod = (id) => (game.modules.get(id)?.active ? game.modules.get(id).api ?? null : null)
const wire = () => game.modules.get(CORE_ID)?.api?.wire ?? null

export const kindAvailable = (kind) => !!KINDS[kind] && !!game.modules.get(KINDS[kind].module)?.active
export const getDrops = () => { try { return game.settings.get(MODULE_ID, 'drops') ?? [] } catch { return [] } }
const saveDrops = (list) => game.settings.set(MODULE_ID, 'drops', list.slice(-200))

/** The chronicle's own "now" as epoch ms, or null without the Calendar. */
export function chronicleNow () {
  const d = calendar()?.getCurrentDate?.()
  return d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : null
}

/** Pure: is this waiting drop due, given the chronicle time (ms or null) and the active scene id? */
export function isDue (drop, { now = null, sceneId = null } = {}) {
  if (!drop || drop.status !== 'waiting') return false
  const t = drop.trigger ?? {}
  if (t.type === 'time') return now != null && Number(t.at) > 0 && now >= Number(t.at)
  if (t.type === 'scene') return !!sceneId && t.sceneId === sceneId
  return false
}

/** Pure: a drop with its fields cleaned up, or null when it can't work. */
export function normalizeDrop (d = {}) {
  const kind = KINDS[d.kind] ? d.kind : null
  if (!kind) return null
  const t = d.trigger ?? {}
  const trigger = t.type === 'scene' ? { type: 'scene', sceneId: String(t.sceneId ?? '') } : { type: 'time', at: Number(t.at) || 0 }
  const drop = {
    id: d.id || foundry.utils.randomID(),
    kind,
    from: String(d.from ?? ''),
    persona: String(d.persona ?? '').trim().slice(0, 60),
    to: String(d.to ?? ''),
    text: String(d.text ?? '').trim().slice(0, 2000),
    amount: Math.round((Number(d.amount) || 0) * 100) / 100,
    merchant: String(d.merchant ?? '').trim().slice(0, 80),
    trigger,
    status: ['waiting', 'sent', 'failed'].includes(d.status) ? d.status : 'waiting',
    createdAt: Number(d.createdAt) || Date.now(),
    sentAt: Number(d.sentAt) || 0,
    error: String(d.error ?? '')
  }
  if (trigger.type === 'time' && !trigger.at) return null
  if (trigger.type === 'scene' && !trigger.sceneId) return null
  for (const need of KINDS[kind].needs) {
    if (need === 'amount' ? !(drop.amount > 0) : !drop[need]) return null
  }
  if (kind === 'post' && !drop.from && !drop.persona) drop.persona = 'Anonymous'
  return drop
}

export async function addDrop (d) {
  const drop = normalizeDrop(d)
  if (!drop) return null
  await saveDrops([...getDrops(), drop])
  return drop
}

export async function removeDrop (id) { await saveDrops(getDrops().filter(d => d.id !== id)) }
export async function clearSent () { await saveDrops(getDrops().filter(d => d.status === 'waiting')) }

const nameOf = (id) => game.actors?.get(id)?.name ?? '?'

/** One line for the list and the wire. */
export function describe (d) {
  const who = d.from ? nameOf(d.from) : d.persona || 'Someone'
  if (d.kind === 'text') return `${who} texts ${nameOf(d.to)}`
  if (d.kind === 'call') return `${who} calls ${nameOf(d.to)}`
  if (d.kind === 'post') return `${who} posts on Nightfeed`
  if (d.kind === 'charge') return `${d.merchant || 'A merchant'} charges ${nameOf(d.to)} $${d.amount}`
  if (d.kind === 'deposit') return `${d.merchant || 'Someone'} pays ${nameOf(d.to)} $${d.amount}`
  return d.kind
}

/** Do it now. Resolves to true when the app took it. */
export async function fireDrop (d) {
  if (!kindAvailable(d.kind)) throw new Error(`${KINDS[d.kind]?.label ?? d.kind} needs its phone app active.`)
  const api = mod(KINDS[d.kind].module)
  if (d.kind === 'text') return !!(await api?.send?.(d.from, d.to, d.text))
  if (d.kind === 'call') { await api?.ring?.(d.from, d.to, { voicemail: d.text }); return true }
  if (d.kind === 'post') return !!(await api?.post?.({ text: d.text, actorId: d.from || null, persona: d.from ? null : { name: d.persona } }))
  if (d.kind === 'charge') return (await api?.charge?.({ actorId: d.to, amount: d.amount, from: d.merchant || 'Card purchase', meta: d.text }))?.status === 'ok'
  if (d.kind === 'deposit') return (await api?.deposit?.({ actorId: d.to, amount: d.amount, from: d.merchant || 'Deposit', meta: d.text }))?.status === 'ok'
  return false
}

async function markDone (id, patch) {
  await saveDrops(getDrops().map(x => (x.id === id ? { ...x, ...patch } : x)))
}

let checking = false

/** Fire every drop that is due (lead GM only). `force` fires one drop now, whatever its trigger. */
export async function checkDrops ({ force = null } = {}) {
  if (!isLeadGM() || checking) return
  checking = true
  try {
    const now = chronicleNow()
    const sceneId = game.scenes?.active?.id ?? null
    const due = getDrops().filter(d => (force ? d.id === force && d.status === 'waiting' : isDue(d, { now, sceneId })))
    for (const d of due) {
      // marked first, so a slow app call can never send the same drop twice
      await markDone(d.id, { status: 'sent', sentAt: Date.now(), error: '' })
      try {
        const ok = await fireDrop(d)
        if (!ok) throw new Error('The app did not take it.')
        wire()?.emit('drop.sent', { title: describe(d), detail: d.text ? d.text.slice(0, 140) : '', icon: `fa-solid ${KINDS[d.kind].icon}`, severity: 'info', source: MODULE_ID, actorId: d.to || null })
      } catch (err) {
        console.warn(`${MODULE_ID} | a timed drop failed`, err)
        await markDone(d.id, { status: 'failed', error: err?.message ?? String(err) })
      }
    }
  } finally {
    checking = false
  }
}

export function installDrops () {
  setInterval(() => { checkDrops() }, 10000)
  Hooks.on('updateSetting', (s) => { if (s.key === 'vtm-chronicle-phone-calendar.chronicleTime') checkDrops() })
  Hooks.on('updateScene', (scene, change) => { if (change?.active) setTimeout(() => checkDrops(), 500) })
  checkDrops()
}

/* ---------------- for the window ---------------- */

const pad = (n) => String(n).padStart(2, '0')
/** A chronicle Date as the value of a datetime-local input (the Calendar builds its dates in local time). */
export const toLocalInput = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const fromLocalInput = (s) => { const t = new Date(String(s ?? '')).getTime(); return Number.isFinite(t) ? t : 0 }

export function readDrops () {
  const cal = calendar()
  const scenes = new Map((game.scenes?.contents ?? []).map(s => [s.id, s.name]))
  const list = getDrops().map(d => ({
    ...d,
    icon: KINDS[d.kind]?.icon ?? 'fa-paper-plane',
    title: describe(d),
    when: d.trigger.type === 'scene'
      ? `When "${scenes.get(d.trigger.sceneId) ?? 'a deleted scene'}" opens`
      : (cal?.formatDateShort && cal?.formatTime ? `${cal.formatDateShort(new Date(d.trigger.at))}, ${cal.formatTime(new Date(d.trigger.at))}` : new Date(d.trigger.at).toLocaleString()),
    waiting: d.status === 'waiting',
    failed: d.status === 'failed',
    unavailable: !kindAvailable(d.kind)
  }))
  const order = { waiting: 0, failed: 1, sent: 2 }
  list.sort((a, b) => order[a.status] - order[b.status] || (a.trigger.at || 0) - (b.trigger.at || 0) || b.sentAt - a.sentAt)
  return { list, hasCalendar: !!cal, anySent: list.some(d => !d.waiting) }
}

const esc = (v) => foundry.utils.escapeHTML?.(String(v ?? '')) ?? String(v ?? '')

/** The "New drop" dialog. Resolves to the saved drop or null. */
export async function dropDialog () {
  const { DialogV2 } = foundry.applications.api
  const kinds = Object.entries(KINDS).filter(([k]) => kindAvailable(k))
  if (!kinds.length) { ui.notifications.warn('Timed drops need at least one of the phone apps: Messages, Calls, Nightfeed or Bank.'); return null }
  const actors = chronicleActors().filter(a => a.type !== 'group').sort((a, b) => a.name.localeCompare(b.name))
  const pcs = actors.filter(a => a.hasPlayerOwner)
  const npcs = actors.filter(a => !a.hasPlayerOwner)
  const now = chronicleNow()
  const opt = (list) => list.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('')
  const scenes = (game.scenes?.contents ?? []).map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')
  const res = await DialogV2.prompt({
    window: { title: 'New timed drop', icon: 'fa-solid fa-paper-plane' },
    classes: ['vtm-beast-dialog', 'nd-drop-dialog'],
    position: { width: 480 },
    content: `<div class="vtm-beast-form nd-drop-form">
      <label>What <select name="kind">${kinds.map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')}</select></label>
      <label data-for="from">From <select name="from"><option value="">(a persona, for a post)</option><optgroup label="NPCs">${opt(npcs)}</optgroup><optgroup label="Player characters">${opt(pcs)}</optgroup></select></label>
      <label data-for="persona">Persona name <input type="text" name="persona" placeholder="Las Vegas Review-Journal"></label>
      <label data-for="to">To <select name="to">${opt(pcs)}<optgroup label="NPCs">${opt(npcs)}</optgroup></select></label>
      <label data-for="merchant">Merchant <input type="text" name="merchant" placeholder="Bellagio Valet"></label>
      <label data-for="amount">Amount ($) <input type="number" name="amount" min="0" step="0.01" value="50"></label>
      <label class="wide" data-for="text"><span class="nd-drop-textlabel">Text</span> <textarea name="text" rows="3" placeholder="you up? we need to talk about what you saw"></textarea></label>
      <fieldset class="nd-drop-when"><legend>When</legend>
        <label class="check"><input type="radio" name="trigger" value="time" ${now != null ? 'checked' : 'disabled'}> At chronicle time <input type="datetime-local" name="at" value="${now != null ? toLocalInput(now + 3600000) : ''}" ${now != null ? '' : 'disabled'}></label>
        ${now == null ? '<p class="nd-hint">Chronicle time needs Phone: Calendar.</p>' : ''}
        <label class="check"><input type="radio" name="trigger" value="scene" ${now == null ? 'checked' : ''}> When this scene is activated <select name="sceneId">${scenes}</select></label>
      </fieldset>
    </div>`,
    render: (event, dialog) => {
      const form = dialog.element.querySelector('form') ?? dialog.element
      const f = form.querySelector('.nd-drop-form')
      const show = () => {
        const k = form.querySelector('[name=kind]').value
        const vis = { from: ['text', 'call', 'post'], persona: ['post'], to: ['text', 'call', 'charge', 'deposit'], merchant: ['charge', 'deposit'], amount: ['charge', 'deposit'], text: ['text', 'call', 'post', 'charge', 'deposit'] }
        for (const [key, kindsFor] of Object.entries(vis)) { const el = f.querySelector(`[data-for="${key}"]`); if (el) el.hidden = !kindsFor.includes(k) }
        const tl = f.querySelector('.nd-drop-textlabel')
        if (tl) tl.textContent = k === 'call' ? 'Voicemail if they miss it (optional)' : k === 'charge' || k === 'deposit' ? 'Note on the statement (optional)' : 'Text'
      }
      form.querySelector('[name=kind]').addEventListener('change', show)
      show()
    },
    ok: {
      label: 'Queue it',
      icon: 'fa-solid fa-clock',
      callback: (e, btn) => {
        const el = btn.form.elements
        const type = el.trigger.value || (now != null ? 'time' : 'scene')
        return {
          kind: el.kind.value,
          from: el.from.value,
          persona: el.persona.value,
          to: el.to.value,
          merchant: el.merchant.value,
          amount: el.amount.value,
          text: el.text.value,
          trigger: type === 'scene' ? { type, sceneId: el.sceneId.value } : { type, at: fromLocalInput(el.at.value) }
        }
      }
    },
    rejectClose: false
  })
  if (!res) return null
  if (['text', 'call'].includes(res.kind) && res.from === res.to) { ui.notifications.warn('From and To are the same character.'); return null }
  const saved = await addDrop(res)
  if (!saved) ui.notifications.warn('That drop is missing something: who it is from or to, the text, or the amount.')
  return saved
}
