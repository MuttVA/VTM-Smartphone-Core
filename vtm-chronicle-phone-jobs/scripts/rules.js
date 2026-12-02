/**
 * Hustle (vtm-chronicle-phone-jobs): the rules, with no Foundry in them, so Node tests can run them.
 *
 *   JOB_TYPES     what kind of job it is (pickup, wet work, honey trap ...), its icon, map pin kind and defaults
 *   VEGAS_SPOTS   places the Storyteller can pick without searching
 *   normalizeJob  every job read from the world setting goes through this
 *   canAccept     the accept/join rule
 *   payoutFor     what each crew member is paid
 *   statsFor      a character's record: jobs done, money earned, who trusts them
 */

export const STATUSES = ['draft', 'offered', 'active', 'done', 'failed', 'cancelled', 'expired']
export const OPEN = ['offered', 'active']
export const CLOSED = ['done', 'failed', 'cancelled', 'expired']
export const BOON_LEVELS = ['', 'Trivial', 'Minor', 'Major']

export const JOB_TYPES = {
  pickup: {
    label: 'Pickup', icon: 'fa-solid fa-box', mapKind: 'transit', risk: 1,
    title: 'Something to carry',
    pitch: 'Got a package at {place}. Bring it to me before sunrise. Don\'t open it.',
    steps: ['Get to {place}', 'Collect the package', 'Hand it over unopened']
  },
  collect: {
    label: 'Collection', icon: 'fa-solid fa-sack-dollar', mapKind: 'business', risk: 2,
    title: 'Somebody owes',
    pitch: 'A friend of mine forgot what he owes. Remind him at {place}. Bring back what\'s mine.',
    steps: ['Find the debtor at {place}', 'Collect what is owed', 'Bring it back']
  },
  tail: {
    label: 'Tail', icon: 'fa-solid fa-user-secret', mapKind: 'watched', risk: 2,
    title: 'Eyes on someone',
    pitch: 'I need to know where someone goes tonight. Starts at {place}. Stay out of sight.',
    steps: ['Pick up the mark at {place}', 'Follow without being seen', 'Report where they went']
  },
  retrieve: {
    label: 'Retrieval', icon: 'fa-solid fa-key', mapKind: 'danger', risk: 3,
    title: 'Take it back',
    pitch: 'There\'s something at {place} that belongs to me. Get it. Quietly.',
    steps: ['Case {place}', 'Get inside', 'Take the item and get out clean']
  },
  honey: {
    label: 'Honey trap', icon: 'fa-solid fa-champagne-glasses', mapKind: 'nightlife', risk: 2,
    title: 'Sweet talk',
    pitch: 'There\'s someone at {place} who needs to fall for you tonight. Make them talk. Make them want more.',
    steps: ['Find the target at {place}', 'Get them alone', 'Get what they know']
  },
  message: {
    label: 'Send a message', icon: 'fa-solid fa-hand-fist', mapKind: 'danger', risk: 3,
    title: 'Make it clear',
    pitch: 'Someone at {place} forgot whose city this is. Remind them. Nobody dies.',
    steps: ['Find them at {place}', 'Deliver the message', 'Leave them breathing']
  },
  wet: {
    label: 'Wet work', icon: 'fa-solid fa-skull', mapKind: 'kill', risk: 4,
    title: 'A permanent problem',
    pitch: 'There\'s a problem at {place} that has to stop breathing tonight. Clean. No witnesses.',
    steps: ['Find the target at {place}', 'Get them alone', 'Finish it', 'Leave nothing behind']
  },
  cleanup: {
    label: 'Cleanup', icon: 'fa-solid fa-broom', mapKind: 'kill', risk: 3,
    title: 'Somebody made a mess',
    pitch: 'Somebody got sloppy at {place}. Make it disappear before the cops or the cameras do.',
    steps: ['Get to {place} fast', 'Deal with what is there', 'Make sure nobody saw']
  },
  escort: {
    label: 'Escort', icon: 'fa-solid fa-car-side', mapKind: 'transit', risk: 2,
    title: 'Precious cargo',
    pitch: 'Someone important needs to get from {place} to me in one piece. You drive, you watch.',
    steps: ['Meet them at {place}', 'Get them across town', 'Deliver them safe']
  },
  custom: {
    label: 'Other', icon: 'fa-solid fa-briefcase', mapKind: 'pin', risk: 1,
    title: 'A job',
    pitch: 'I have work for you. Meet me at {place}.',
    steps: ['Go to {place}']
  }
}

/** Places around Las Vegas. Close enough for a city map at street zoom. */
export const VEGAS_SPOTS = [
  { id: 'fremont', label: 'Fremont Street', area: 'Downtown', lat: 36.1707, lng: -115.1440 },
  { id: 'container', label: 'Downtown Container Park', area: 'Downtown', lat: 36.1675, lng: -115.1395 },
  { id: 'boneyard', label: 'The neon boneyard', area: 'Downtown', lat: 36.1771, lng: -115.1353 },
  { id: 'arts', label: 'Arts District, 18b', area: 'Downtown', lat: 36.1580, lng: -115.1530 },
  { id: 'medical', label: 'Medical District', area: 'Downtown', lat: 36.1600, lng: -115.1650 },
  { id: 'tower', label: 'Foot of the Strat tower', area: 'North Strip', lat: 36.1475, lng: -115.1566 },
  { id: 'industrial', label: 'Industrial Road clubs', area: 'Off-Strip', lat: 36.1350, lng: -115.1700 },
  { id: 'fountains', label: 'The fountains, mid-Strip', area: 'The Strip', lat: 36.1126, lng: -115.1740 },
  { id: 'sign', label: 'The welcome sign', area: 'South Strip', lat: 36.0820, lng: -115.1728 },
  { id: 'airport', label: 'Airport cargo lots', area: 'Paradise', lat: 36.0840, lng: -115.1537 },
  { id: 'unlv', label: 'UNLV campus', area: 'Paradise', lat: 36.1070, lng: -115.1430 },
  { id: 'chinatown', label: 'Spring Mountain Road', area: 'Chinatown', lat: 36.1260, lng: -115.1980 },
  { id: 'boulder', label: 'Boulder Highway motels', area: 'East Side', lat: 36.1250, lng: -115.0850 },
  { id: 'sunrise', label: 'Sunrise Manor', area: 'East Side', lat: 36.1900, lng: -115.0500 },
  { id: 'nlv', label: 'North Las Vegas warehouses', area: 'North Las Vegas', lat: 36.2200, lng: -115.1200 },
  { id: 'summerlin', label: 'Downtown Summerlin', area: 'Summerlin', lat: 36.1510, lng: -115.3320 },
  { id: 'henderson', label: 'Water Street', area: 'Henderson', lat: 36.0330, lng: -114.9820 },
  { id: 'redrock', label: 'Red Rock overlook', area: 'Out of town', lat: 36.1352, lng: -115.4270 },
  { id: 'lake', label: 'Lake Mead shoreline', area: 'Out of town', lat: 36.0350, lng: -114.7980 },
  { id: 'drylake', label: 'Dry lake bed off I-15', area: 'Out of town', lat: 35.7780, lng: -115.3240 }
]

export const REP_TIERS = [
  { min: 0, label: 'Unknown' },
  { min: 1, label: 'Runner' },
  { min: 3, label: 'Reliable' },
  { min: 6, label: 'Fixer' },
  { min: 10, label: 'Made' },
  { min: 16, label: 'Strip legend' }
]

const str = (v, max = 400) => String(v ?? '').trim().slice(0, max)
const num = (v, lo, hi, dflt) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt
}
const ids = (v) => (Array.isArray(v) ? [...new Set(v.filter(x => typeof x === 'string' && x))] : [])

export function typeOf (job) {
  return JOB_TYPES[job?.type] ? job.type : 'custom'
}

/** Fills {place} in a template line. */
export function fillPlace (text, place) {
  return String(text ?? '').replaceAll('{place}', place?.label || 'the usual spot')
}

/** Heat a failed job is worth by default: quiet work 0, risky 1, wet work 2. */
export function defaultHeat (risk) {
  return risk >= 4 ? 2 : risk >= 2 ? 1 : 0
}

export function normalizePlace (p) {
  if (!p || typeof p !== 'object') return null
  const lat = Number(p.lat)
  const lng = Number(p.lng)
  const label = str(p.label, 120)
  if (!label && !(Number.isFinite(lat) && Number.isFinite(lng))) return null
  return {
    label: label || 'Somewhere in town',
    area: str(p.area, 60),
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null
  }
}

export function normalizeSteps (steps) {
  if (!Array.isArray(steps)) return []
  return steps
    .map((s, i) => (typeof s === 'string' ? { id: `s${i}`, text: s, done: false } : s))
    .filter(s => s && str(s.text))
    .slice(0, 8)
    .map((s, i) => ({ id: str(s.id, 20) || `s${i}`, text: str(s.text, 160), done: !!s.done }))
}

/** A job as it is stored. Anything broken falls back to something safe. */
export function normalizeJob (raw = {}) {
  const type = JOB_TYPES[raw.type] ? raw.type : 'custom'
  const risk = num(raw.risk, 1, 5, JOB_TYPES[type].risk)
  const boonLevel = BOON_LEVELS.includes(raw.pay?.boon) ? raw.pay.boon : ''
  return {
    id: str(raw.id, 40),
    type,
    status: STATUSES.includes(raw.status) ? raw.status : 'draft',
    title: str(raw.title, 80) || JOB_TYPES[type].title,
    giverActorId: str(raw.giverActorId, 40) || null,
    giverName: str(raw.giverName, 60) || 'Unknown number',
    giverImg: str(raw.giverImg, 400) || null,
    pitch: str(raw.pitch, 600),
    brief: str(raw.brief, 1200),
    secret: str(raw.secret, 1200),
    place: normalizePlace(raw.place),
    deadline: str(raw.deadline, 60),
    risk,
    heat: num(raw.heat, 0, 3, defaultHeat(risk)),
    pay: {
      cash: Math.max(0, Math.round(Number(raw.pay?.cash) || 0)),
      split: raw.pay?.split === 'split' ? 'split' : 'each',
      boon: boonLevel
    },
    crewMax: num(raw.crewMax, 1, 6, 1),
    offeredTo: ids(raw.offeredTo),
    declined: ids(raw.declined),
    sentTo: ids(raw.sentTo),
    crew: ids(raw.crew),
    steps: normalizeSteps(raw.steps),
    expireAtDawn: raw.expireAtDawn !== false,
    pins: raw.pins && typeof raw.pins === 'object' ? { ...raw.pins } : {},
    outcome: str(raw.outcome, 600),
    paid: raw.paid && typeof raw.paid === 'object' ? { cash: Math.max(0, Number(raw.paid.cash) || 0), boon: BOON_LEVELS.includes(raw.paid.boon) ? raw.paid.boon : '' } : null,
    createdAt: Number(raw.createdAt) || 0,
    offeredAt: Number(raw.offeredAt) || 0,
    acceptedAt: Number(raw.acceptedAt) || 0,
    resolvedAt: Number(raw.resolvedAt) || 0
  }
}

export function normalizeJobs (list) {
  return (Array.isArray(list) ? list : []).map(normalizeJob).filter(j => j.id)
}

/** A fresh draft from a job type, filled with its pitch and steps. */
export function draftFromType (type, { place = null, id = '', now = 0 } = {}) {
  const t = JOB_TYPES[type] ?? JOB_TYPES.custom
  const p = normalizePlace(place)
  return normalizeJob({
    id,
    type: JOB_TYPES[type] ? type : 'custom',
    status: 'draft',
    title: t.title,
    pitch: fillPlace(t.pitch, p),
    steps: t.steps.map(s => fillPlace(s, p)),
    place: p,
    risk: t.risk,
    heat: defaultHeat(t.risk),
    pay: { cash: [0, 500, 2000, 5000, 15000, 40000][t.risk] ?? 1000, split: 'each', boon: t.risk >= 4 ? 'Minor' : '' },
    createdAt: now
  })
}

/** Who an offer still goes to: offered, not in the crew, not passed, and (unless nudging) not told yet. */
export function offerTargets (job, { nudge = false } = {}) {
  return job.offeredTo.filter(id => !job.crew.includes(id) && !job.declined.includes(id) && (nudge || !job.sentTo.includes(id)))
}

/** Same place? (an edit that moves a running job moves its pins) */
export function samePlace (a, b) {
  if (!a || !b) return !a && !b
  return a.label === b.label && a.lat === b.lat && a.lng === b.lng
}

/** Is this job open to this character? Returns 'accept', 'join' or a reason it isn't. */
export function canAccept (job, actorId) {
  if (!job || !actorId) return 'no'
  if (job.crew.includes(actorId)) return 'already'
  if (!job.offeredTo.includes(actorId)) return 'notOffered'
  if (job.status === 'offered') return 'accept'
  if (job.status === 'active') return job.crew.length < job.crewMax ? 'join' : 'full'
  return 'closed'
}

/** The jobs a character sees: offers made to them (not passed on), their active work, and their history. */
export function jobsFor (jobs, actorId) {
  const offers = []
  const active = []
  const history = []
  for (const j of jobs) {
    const inCrew = j.crew.includes(actorId)
    if (inCrew && j.status === 'active') active.push(j)
    else if (inCrew && CLOSED.includes(j.status)) history.push(j)
    else if (!inCrew && j.offeredTo.includes(actorId) && !j.declined.includes(actorId)) {
      const verdict = canAccept(j, actorId)
      if (verdict === 'accept' || verdict === 'join') offers.push(j)
    }
  }
  const by = (k) => (a, b) => (b[k] || b.createdAt) - (a[k] || a.createdAt)
  return { offers: offers.sort(by('offeredAt')), active: active.sort(by('acceptedAt')), history: history.sort(by('resolvedAt')) }
}

/** What each crew member is paid on completion. */
export function payoutFor (job) {
  const n = Math.max(1, job.crew.length)
  const cash = job.pay.split === 'split' ? Math.floor(job.pay.cash / n) : job.pay.cash
  return { cash, boon: job.pay.boon }
}

export function repTier (done) {
  let tier = REP_TIERS[0]
  for (const t of REP_TIERS) if (done >= t.min) tier = t
  const next = REP_TIERS.find(t => t.min > done) ?? null
  return { label: tier.label, next: next?.label ?? null, toNext: next ? next.min - done : 0, floor: tier.min, ceil: next?.min ?? tier.min }
}

/** A character's record: jobs done/failed, cash earned, boons earned, and who they've worked for. */
export function statsFor (jobs, actorId) {
  const out = { done: 0, failed: 0, cash: 0, boons: 0, givers: [] }
  const givers = new Map()
  for (const j of jobs) {
    if (!j.crew.includes(actorId)) continue
    if (j.status === 'failed') out.failed++
    if (j.status !== 'done') continue
    out.done++
    out.cash += j.paid?.cash ?? payoutFor(j).cash
    if (j.paid?.boon ?? j.pay.boon) out.boons++
    const key = j.giverActorId || j.giverName
    const g = givers.get(key) ?? { key, name: j.giverName, img: j.giverImg, actorId: j.giverActorId, count: 0 }
    g.count++
    givers.set(key, g)
  }
  out.givers = [...givers.values()].sort((a, b) => b.count - a.count)
  out.rep = repTier(out.done)
  return out
}

/** Offers still unanswered at dawn go cold. Returns the ids to expire. */
export function expiringAtDawn (jobs) {
  return jobs.filter(j => j.status === 'offered' && j.expireAtDawn).map(j => j.id)
}

export function money (n) {
  return `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`
}

/** One short line about the pay, for cards and notifications. */
export function payLine (job) {
  const parts = []
  if (job.pay.cash) parts.push(`${money(job.pay.cash)}${job.pay.split === 'split' && job.crewMax > 1 ? ' split' : ''}`)
  if (job.pay.boon) parts.push(`a ${job.pay.boon} boon`)
  return parts.join(' + ') || 'A favor remembered'
}

/** The map pin a crew member gets: Maps 0.5 item shape, private to that player. */
export function pinItem (job, { id, userId, now }) {
  const kind = JOB_TYPES[typeOf(job)].mapKind
  const p = job.place
  if (!p || !Number.isFinite(p.lat) || !Number.isFinite(p.lng)) return null
  return {
    id,
    type: 'marker',
    creatorActorId: null,
    creatorUserId: userId,
    label: `Job: ${job.title}`.slice(0, 80),
    description: [job.giverName && `For ${job.giverName}.`, job.deadline && `Due ${job.deadline}.`, p.label].filter(Boolean).join(' '),
    kind,
    icon: null,
    color: '#ff2e88',
    vis: 'private',
    coterieId: null,
    heat: null,
    resonance: null,
    spcName: null,
    spcActorId: null,
    seenAt: null,
    lat: p.lat,
    lng: p.lng,
    points: null,
    jobId: job.id,
    createdAt: now,
    updatedAt: now
  }
}

/** Parses "$12,500", "12.5k", "2m". NaN when it isn't a number. */
export function parseCash (text) {
  const s = String(text ?? '').trim().toLowerCase().replace(/[$,\s]/g, '')
  if (!s) return 0
  const m = s.match(/^(\d+(?:\.\d+)?)([km]?)$/)
  if (!m) return NaN
  const mult = m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1
  return Math.round(Number(m[1]) * mult)
}
