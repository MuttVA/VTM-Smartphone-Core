/**
 * Dead Drop: a suggested job (from the Co-Storyteller's job card or the Forge) becomes a draft marked
 * "suggested", waiting in Dispatch for the Storyteller to approve and send.
 *   spec: { giver, type, title, pitch, place, cash, boon, offerTo: [names], brief, secret, why }
 */

import { JOB_TYPES, BOON_LEVELS, draftFromType, normalizeJob } from './rules.js'
import { request, possibleGivers, playerCharacters, faceOf } from './store.js'
import { placeFromText } from './places.js'
import { baseName } from './rules.js'

const lc = (s) => String(s ?? '').trim().toLowerCase()

function findGiver (name) {
  const n = lc(name)
  if (!n) return null
  const all = possibleGivers()
  return all.find(a => lc(a.name) === n) ?? all.find(a => lc(baseName(a.name)) === n) ?? all.find(a => lc(a.name).includes(n) || n.includes(lc(a.name))) ?? null
}

function findPcs (names) {
  const pcs = playerCharacters()
  const out = []
  for (const raw of Array.isArray(names) ? names : []) {
    const n = lc(raw)
    if (!n) continue
    const a = pcs.find(x => lc(x.name) === n) ?? pcs.find(x => lc(x.name).split(' ')[0] === n.split(' ')[0]) ?? pcs.find(x => lc(x.name).includes(n))
    if (a && !out.includes(a.id)) out.push(a.id)
  }
  return out
}

export async function suggestJob (spec = {}) {
  if (!game.user.isGM) return null
  const type = JOB_TYPES[spec.type] ? spec.type : 'custom'
  const { place, holding } = await placeFromText(spec.place)
  const base = draftFromType(type, { place, now: Date.now() })
  const giver = findGiver(spec.giver)
  const offeredTo = findPcs(spec.offerTo)
  const cash = Math.max(0, Math.round(Number(String(spec.cash ?? '').replace(/[$,]/g, '')) || 0))
  const job = normalizeJob({
    ...base,
    id: '',
    title: spec.title || base.title,
    pitch: spec.pitch || base.pitch,
    brief: spec.brief || '',
    secret: spec.secret || '',
    giverActorId: giver?.id ?? null,
    giverName: giver?.name ?? (String(spec.giver ?? '').trim() || 'Unknown number'),
    giverImg: giver ? faceOf(giver.id) : null,
    place,
    holding,
    pay: { ...base.pay, cash: cash || base.pay.cash, boon: BOON_LEVELS.includes(spec.boon) ? spec.boon : base.pay.boon },
    // 0.2.5: a whole mission from the Co-Storyteller: its own steps, risk, deadline and crew size
    ...(Array.isArray(spec.steps) && spec.steps.filter(Boolean).length ? { steps: spec.steps.filter(Boolean) } : {}),
    ...(spec.risk ? { risk: spec.risk } : {}),
    ...(spec.deadline ? { deadline: spec.deadline } : {}),
    ...(spec.crewMax ? { crewMax: spec.crewMax } : {}),
    offeredTo,
    open: !offeredTo.length,
    suggested: true,
    why: String(spec.why ?? '').slice(0, 400),
    createdAt: Date.now()
  })
  const res = await request('save', { job })
  return res?.status === 'ok' ? res.job : null
}
