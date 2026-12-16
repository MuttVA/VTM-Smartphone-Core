// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

// Night Desk 0.6: the Storyteller's inbox. Everything in the phone apps that is waiting on the Storyteller, in one list:
//   Messages   a player character texted an NPC and the NPC hasn't read it yet
//   Nightfeed  a DM to a persona (an outlet, a brand, a stranger) or an NPC, unread on that side
//   Bleedr     likes, date invites, messages and hunt rolls waiting in its Storyteller inbox
//   Bank       payments waiting for the Storyteller to prompt, allow or decline
// Each row opens the right phone on the right screen: the NPC's own phone for Messages, the GM's phone for the rest.
// Read-only: nothing here writes to any app's data. Every app is optional; a missing one simply adds nothing.

const PHONE_ID = 'vtm-chronicle-phone'
const MSG_ID = 'vtm-chronicle-phone-messages'
const FEED_ID = 'vtm-chronicle-phone-feed'
const DATING_ID = 'vtm-chronicle-phone-dating'
const BANK_ID = 'vtm-chronicle-phone-bank'

const active = (id) => !!game.modules.get(id)?.active
const phone = () => (active(PHONE_ID) ? game.modules.get(PHONE_ID)?.api ?? null : null)
const snip = (t, n = 110) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s }

/** A player's character (not an NPC, and not an NPC phone a player happens to hold). */
function pcTest () {
  const roster = new Set(phone()?.getNpcRoster?.() ?? [])
  return (id) => {
    if (!id || roster.has(id)) return false
    const a = game.actors?.get(id)
    return !!a && a.hasPlayerOwner && a.type !== 'group'
  }
}
const heldByPlayer = (id) => !!phone()?.isHeldByPlayer?.(id)

function actorLook (id) {
  const a = game.actors?.get(id)
  return { name: a?.name ?? '?', img: phone()?.portraitOf?.(a) || a?.img || 'icons/svg/mystery-man.svg' }
}

const msgPreview = (m) => (m.kind === 'image' ? '📷 Photo' : m.kind === 'video' ? '🎬 Video' : snip(m.text))

/* ---------------- Messages ---------------- */

export function messagesWaiting (conversations, isPc, held = () => false) {
  const out = []
  for (const conv of Object.values(conversations ?? {})) {
    const [a, b] = conv?.participants ?? []
    if (!a || !b) continue
    const pcA = isPc(a)
    const pcB = isPc(b)
    if (pcA === pcB) continue // PC to PC (or NPC to NPC) is nobody's homework
    const npc = pcA ? b : a
    const pc = pcA ? a : b
    if (held(npc)) continue // a player is holding that phone: it's theirs to answer
    const msgs = (conv.messages ?? []).filter(m => m && !m.system)
    const last = msgs.at(-1)
    if (!last || last.senderActorId === npc) continue
    const read = Number(conv.readUpTo?.[npc]) || 0
    const unread = msgs.filter(m => m.senderActorId !== npc && m.timestamp > read)
    if (!unread.length) continue
    out.push({ source: 'messages', npcId: npc, pcId: pc, count: unread.length, at: last.timestamp, text: msgPreview(last) })
  }
  return out
}

/* ---------------- Nightfeed DMs ---------------- */

export function feedWaiting (threads, isPc) {
  const out = []
  for (const t of threads ?? []) {
    if (!t || t.deleted || (t.members ?? []).length !== 2) continue
    const [a, b] = t.members
    const pcA = isPc(a)
    const pcB = isPc(b)
    if (pcA === pcB) continue
    const side = pcA ? b : a
    const pc = pcA ? a : b
    const msgs = Object.values(t.messages ?? {}).filter(m => m && !m.deleted).sort((x, y) => x.created - y.created)
    const last = msgs.at(-1)
    if (!last || last.from === side) continue
    const read = Number(t.read?.[side]) || 0
    const unread = msgs.filter(m => m.from !== side && m.created > read)
    if (!unread.length) continue
    out.push({ source: 'feed', threadId: t.id, side, pcId: pc, count: unread.length, at: last.created, text: snip(last.text) || '📷' })
  }
  return out
}

/** A Nightfeed account's name and picture: an Actor, or a persona (p_<handle>). */
function feedLook (key) {
  if (!String(key).startsWith('p_')) return actorLook(key)
  const prof = (() => { try { return game.modules.get(FEED_ID)?.api?.getProfile?.(key) } catch { return null } })()
  return { name: prof?.name || `@${String(key).slice(2)}`, img: prof?.avatar || 'icons/svg/mystery-man.svg' }
}

/* ---------------- Bank ---------------- */

export function bankWaiting (actors) {
  const out = []
  for (const a of actors ?? []) {
    const acct = a?.getFlag?.(BANK_ID, 'account')
    for (const p of Array.isArray(acct?.pending) ? acct.pending : []) {
      if (p?.status && p.status !== 'review') continue
      out.push({ source: 'bank', pcId: a.id, pendingId: p.id, at: Number(p.at) || 0, text: `${p.merchant ?? '?'} · ${Number(p.amount || 0).toLocaleString(undefined, { style: 'currency', currency: 'USD' })}` })
    }
  }
  return out
}

/* ---------------- everything ---------------- */

const SOURCES = {
  messages: { icon: 'fa-comment', label: 'Messages' },
  feed: { icon: 'fa-hashtag', label: 'Nightfeed' },
  dating: { icon: 'fa-heart', label: 'Bleedr' },
  bank: { icon: 'fa-building-columns', label: 'Bank' }
}

export function readInbox () {
  const isPc = pcTest()
  const rows = []
  if (active(MSG_ID)) {
    const store = game.journal?.find(j => j.getFlag(MSG_ID, 'isMessageStore'))
    for (const r of messagesWaiting(store?.getFlag(MSG_ID, 'conversations'), isPc, heldByPlayer)) {
      const npc = actorLook(r.npcId)
      rows.push({ ...r, who: npc.name, img: npc.img, from: actorLook(r.pcId).name })
    }
  }
  if (active(FEED_ID)) {
    let threads = []
    try { threads = game.modules.get(FEED_ID)?.api?.getThreads?.() ?? [] } catch { threads = [] }
    for (const r of feedWaiting(threads, isPc)) {
      const side = feedLook(r.side)
      rows.push({ ...r, who: side.name, img: side.img, from: actorLook(r.pcId).name })
    }
  }
  if (active(DATING_ID)) {
    let items = []
    try { items = game.modules.get(DATING_ID)?.api?.inbox?.() ?? [] } catch { items = [] }
    for (const i of items) {
      rows.push({ source: 'dating', pcId: i.actor?.id, candId: i.m?.id ?? i.p?.id, kind: i.kind, at: Number(i.at) || 0, text: snip(i.text), who: i.p?.name ?? '?', img: i.p?.photo || 'icons/svg/mystery-man.svg', from: i.actor?.name ?? '?' })
    }
  }
  if (active(BANK_ID)) {
    for (const r of bankWaiting(chronicleActors())) rows.push({ ...r, who: game.settings.get(BANK_ID, 'bankName') || 'Bank', img: actorLook(r.pcId).img, from: actorLook(r.pcId).name })
  }
  return rows
    .map((r, i) => ({ ...r, key: `${r.source}:${i}`, countLabel: r.count > 1 ? String(r.count) : '', icon: SOURCES[r.source].icon, label: SOURCES[r.source].label, when: r.at ? new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '' }))
    .sort((a, b) => b.at - a.at)
}

export const inboxCount = () => { try { return readInbox().length } catch { return 0 } }
export const hasInboxApps = () => [MSG_ID, FEED_ID, DATING_ID, BANK_ID].some(active)

/** Open the phone screen that answers this row. */
export async function openInboxItem (row) {
  const p = phone()
  if (!p || !row) return false
  if (row.source === 'messages') {
    // the NPC's own phone, on the thread with that character (it pops up in place, no alert bubble)
    await p.notifyNpcActivity?.(row.npcId, { appId: MSG_ID, params: { actorId: row.pcId } })
    p.restoreNpcPhone?.(row.npcId)
    return true
  }
  if (row.source === 'feed' && !String(row.side).startsWith('p_')) {
    await p.notifyNpcActivity?.(row.side, { appId: FEED_ID, params: { thread: row.threadId } })
    p.restoreNpcPhone?.(row.side)
    return true
  }
  await p.open?.()
  const view = p.mainView
  if (!view?.openApp) return false
  if (row.source === 'feed') await view.openApp(FEED_ID, { thread: row.threadId })
  if (row.source === 'dating') await view.openApp(DATING_ID, row.candId ? { actorId: row.pcId, candId: row.candId } : null)
  if (row.source === 'bank') await view.openApp(BANK_ID, { actorId: row.pcId })
  return true
}
