/**
 * VtM Chronicle Suite — Forge: which instruction preset writes for which part of the chronicle (0.50.0)
 *
 * Pure logic, no Foundry calls, so it is checked in Node.
 *
 * Every AI request in the suite names its AREA (a short id such as
 * 'twitter.dm' or 'forge.profile.prose'). The Storyteller's area table maps
 * an area, or one of its sub-areas, to a preset; anything left alone uses the
 * default preset. Background jobs (reading a screenshot, sorting a brief,
 * search terms...) need exact plain answers, so they use no preset unless the
 * Storyteller picks one. The house rules (shared After-text and banned
 * phrases) go on top of whatever preset an area uses, except background jobs
 * and areas set to None.
 *
 * tests/forge-preset-areas-test.mjs also reads every AI call in the suite and
 * fails if one has no area, or names an area that isn't listed here.
 */

import { normalizePreset, parseBanned, presetIsEmpty } from './presets.js'

/**
 * The areas, in the order the card lists them. `group` heads a block of rows; `subs` are the
 * optional fold-out sub-areas (id -> label). `background: true` = no preset unless chosen.
 */
export const AREA_GROUPS = [
  {
    group: 'Forge',
    areas: [
      { id: 'forge.spc', label: 'SPCs', hint: 'Create tab SPCs and revisions, Quick SPC, the banned-phrase rewrite' },
      { id: 'forge.item', label: 'Powers, merits and items', hint: 'Create tab, item modes' },
      { id: 'forge.profile', label: 'Profiles (sourcebook entries)', hint: 'Profile tab', subs: { 'forge.profile.sheet': 'Sheet (the mechanics step)', 'forge.profile.prose': 'Prose (the written entry)' } },
      { id: 'forge.lore', label: 'Lore', hint: 'Lore tab' },
      { id: 'forge.register', label: 'Organizations', hint: 'Register tab' },
      { id: 'forge.encounter', label: 'Hooks and encounters', hint: 'Hooks tab' },
      { id: 'forge.charsum', label: 'Character summaries', hint: 'Summarize tab' },
      { id: 'forge.session', label: 'Sessions', hint: 'Session tab: outlines, the live log, recaps' },
      { id: 'forge.cogm', label: 'Co-GM chat', hint: 'the old Forge chat, used when the Co-Storyteller is off' },
      { id: 'forge.history', label: 'Chronicle History', hint: 'condensing recaps into the History' }
    ]
  },
  {
    group: 'Co-Storyteller',
    areas: [
      { id: 'costoryteller.chat', label: 'Co-Storyteller chat', hint: 'the conversation, its lookups and its cards' },
      { id: 'costoryteller.prep', label: 'Prep run sheets', hint: 'Prep tab' },
      { id: 'costoryteller.runner', label: 'Session Runner', hint: 'the live outline, place descriptions, SPC dialogue, encounters, events, missions' }
    ]
  },
  {
    group: 'Phone',
    areas: [
      {
        id: 'twitter',
        label: 'Twitter',
        hint: 'was Nightfeed',
        subs: {
          'twitter.city': 'City posts and the city feed',
          'twitter.replies': 'Replies and fans (the crowd)',
          'twitter.spc': 'SPC posts and post history',
          'twitter.live': 'Live posts',
          'twitter.dm': 'DMs',
          'twitter.deal': 'Deals',
          'twitter.exposure': 'Exposure and hunter posts',
          'twitter.react': 'Reactions',
          'twitter.rewrite': 'Rewrite a tweet',
          'twitter.accounts': 'Accounts from pictures'
        }
      },
      { id: 'bleedr', label: 'Bleedr', hint: 'dating profiles and chat replies', subs: { 'bleedr.profiles': 'Profiles', 'bleedr.chat': 'Chat replies' } },
      { id: 'airbnb', label: 'Airbnb', hint: 'property listings' },
      { id: 'deaddrop', label: 'Dead Drop', hint: 'jobs and job suggestions', subs: { 'deaddrop.jobs': 'Jobs', 'deaddrop.suggest': 'Job suggestions' } },
      { id: 'messages', label: 'Messages', hint: 'NPC text drafts' }
    ]
  },
  {
    group: 'Night Desk and Scout',
    areas: [
      { id: 'nightdesk.dawn', label: 'Night Desk Dawn recap', hint: 'the recap at the end of a night' },
      { id: 'scout.scene', label: 'Scout scene descriptions', hint: 'the paragraph sent to the image generator' }
    ]
  },
  {
    group: 'Background jobs',
    areas: [
      {
        id: 'background',
        label: 'Background jobs',
        hint: 'exact, plain answers: no preset unless you choose one',
        background: true,
        subs: {
          'background.test': 'Connection test',
          'background.brief': 'Character brief sorting',
          'background.names': 'Real Names page picking',
          'background.library': 'Co-Storyteller library reading',
          'background.digest': 'Twitter memory digest',
          'background.screenshot': 'Reading a tweet screenshot',
          'background.search': 'Scout photo search terms'
        }
      }
    ]
  }
]

/** Flat list: every area and sub-area id -> { id, label, parent, background }. */
export const AREAS = (() => {
  const out = {}
  for (const g of AREA_GROUPS) {
    for (const a of g.areas) {
      out[a.id] = { id: a.id, label: a.label, group: g.group, parent: '', background: !!a.background }
      for (const [sid, label] of Object.entries(a.subs ?? {})) out[sid] = { id: sid, label, group: g.group, parent: a.id, background: !!a.background }
    }
  }
  return out
})()

export const isArea = id => Object.hasOwn(AREAS, String(id ?? ''))

/** "Twitter · DMs" for the usage line ('' for no area). */
export function areaLabel (id) {
  const a = AREAS[id]
  if (!a) return ''
  return a.parent ? `${AREAS[a.parent].label} · ${a.label}` : a.label
}

/**
 * A choice in the area table: '' = follow (a sub-area follows its area; an area follows the
 * default preset, or none for background jobs), 'default' = the default preset, 'none' = no preset
 * and no house rules, anything else = a preset id.
 */
export function readAreaMap (json) {
  try {
    const m = typeof json === 'string' ? JSON.parse(json || '{}') : json
    if (!m || typeof m !== 'object' || Array.isArray(m)) return {}
    const out = {}
    for (const [k, v] of Object.entries(m)) if (isArea(k) && typeof v === 'string' && v) out[k] = v.slice(0, 40)
    return out
  } catch { return {} }
}

/**
 * 0.59.0: a model per part of the suite. Keys are area ids (an area or a sub-area) or
 * 'group:<group name>' (a whole block, e.g. 'group:Co-Storyteller'); values are model names.
 */
export const groupKey = name => `group:${name}`
const GROUP_NAMES = new Set(AREA_GROUPS.map(g => g.group))
export function readModelMap (json) {
  try {
    const m = typeof json === 'string' ? JSON.parse(json || '{}') : json
    if (!m || typeof m !== 'object' || Array.isArray(m)) return {}
    const out = {}
    for (const [k, v] of Object.entries(m)) {
      const ok = isArea(k) || (k.startsWith('group:') && GROUP_NAMES.has(k.slice(6)))
      const name = typeof v === 'string' ? v.trim().slice(0, 120) : ''
      if (ok && name) out[k] = name
    }
    return out
  } catch { return {} }
}

/**
 * The model for an area: its own box, else its area's (for a sub-area), else its group's,
 * else '' (= the Connection tab's main model). An unknown area uses the main model.
 */
export function modelForArea (area, map = {}) {
  const a = AREAS[area]
  if (!a) return ''
  if (map[area]) return map[area]
  if (a.parent && map[a.parent]) return map[a.parent]
  return map[groupKey(a.group)] || ''
}

/** The house rules (shared After-text and banned phrases), cleaned. */
export function normalizeHouse (h = {}) {
  return { after: String(h?.after ?? '').replace(/\r\n?/g, '\n').slice(0, 20000), banned: parseBanned(h?.banned) }
}
export function readHouse (json) {
  try { return normalizeHouse(typeof json === 'string' ? JSON.parse(json || '{}') : json) } catch { return normalizeHouse() }
}
export const houseIsEmpty = h => !h || (!String(h.after ?? '').trim() && !(h.banned ?? []).length)

/**
 * Which choice applies to an area, and where it came from:
 * { choice: 'none' | presetId, from: 'sub' | 'area' | 'default' | 'background' | 'unknown', off }.
 * `off` = the Storyteller set this area to None (no preset AND no house rules). An unknown or
 * missing area (a module that hasn't been updated) follows the default preset.
 */
export function areaChoice (area, map, defaultId) {
  const a = AREAS[area]
  const pick = (v, from) => ({ choice: v === 'default' ? (defaultId || 'none') : v, from, off: v === 'none' })
  if (!a) return { choice: defaultId || 'none', from: 'unknown', off: false }
  if (a.parent && map[area]) return pick(map[area], 'sub')
  const top = a.parent || area
  if (map[top]) return pick(map[top], 'area')
  if (a.background) return { choice: 'none', from: 'background', off: true }
  return { choice: defaultId || 'none', from: 'default', off: false }
}

/**
 * The preset that wraps a request for this area: the chosen preset with the house rules added
 * (their After-text after the preset's, their banned phrases joined to its list), or null for none.
 * `name` says what was used, for the usage line.
 *
 * 0.56.0 `layer`: the default preset goes underneath every writing area's own preset, and an area's
 * preset underneath a sub-area's that has its own (House Voice -> Profiles -> Profile Prose), so a
 * general voice set once reaches everything. Background jobs and areas set to None are never layered.
 * `layers` lists the names, most general first; `reminderMain` is the most specific main prompt
 * (the one repeated in the closing reminder when the whole stack is long).
 */
export function resolvePreset (area, { list = [], map = {}, defaultId = '', house = null, layer = false } = {}) {
  const { choice, off, from } = areaChoice(area, map, defaultId)
  if (off) return null
  const find = id => (id && id !== 'none' ? list.find(p => p.id === id) ?? null : null)
  const chosen = find(choice)
  const a = AREAS[area]
  const stack = []
  if (layer && !a?.background) {
    const under = find(defaultId)
    if (under) stack.push(under)
    if (from === 'sub' && map[a.parent] && !['none', 'default'].includes(map[a.parent])) {
      const mid = find(map[a.parent])
      if (mid) stack.push(mid)
    }
  }
  if (chosen) stack.push(chosen)
  const layers = stack.filter((p, i) => stack.findIndex(q => q.id === p.id) === i)
  const withHouse = !houseIsEmpty(house) && !a?.background
  if (!layers.length && !withHouse) return null
  const base = layers.length ? mergeLayers(layers) : normalizePreset({ id: 'house', name: 'House rules' })
  if (withHouse) {
    base.after = [base.after.trim(), house.after.trim()].filter(Boolean).join('\n\n')
    base.banned = parseBanned([...base.banned, ...house.banned])
  }
  if (presetIsEmpty(base)) return null
  const named = layers.map(p => p.name).join(' + ')
  base.name = named ? (withHouse ? `${named} + house rules` : named) : 'House rules'
  base.layers = [...layers.map(p => p.name), ...(withHouse ? ['house rules'] : [])]
  return base
}

/** Several presets as one: texts joined most general first; thinking and sampling settings from the most specific that sets them. */
export function mergeLayers (layers) {
  const ps = layers.map(normalizePreset)
  if (ps.length === 1) return ps[0]
  const join = k => ps.map(p => p[k].trim()).filter(Boolean).join('\n\n')
  const last = ps.at(-1)
  const out = normalizePreset({ id: last.id, name: last.name, main: join('main'), thinking: join('thinking'), after: join('after'), postHistory: join('postHistory'), banned: ps.flatMap(p => p.banned) })
  for (const p of ps) {
    Object.assign(out.sampling, p.sampling)
    if (p.reasoningEffort) out.reasoningEffort = p.reasoningEffort
    if (p.thinkingBudget) out.thinkingBudget = p.thinkingBudget
  }
  out.reminderMain = [...ps].reverse().find(p => p.main.trim())?.main.trim() ?? ''
  return out
}

/** Everything as one file (presets, default, area table, house rules), for another browser or another GM. */
export const BUNDLE_FORMAT = 'vtm-forge-preset-bundle'
export function exportBundle ({ list, defaultId, map, house }) {
  return { format: BUNDLE_FORMAT, version: 1, presets: list.map(normalizePreset), defaultId: defaultId || '', areas: readAreaMap(map), house: normalizeHouse(house) }
}
/** Read a bundle: { list, defaultId, map, house }. Throws with a plain message when it isn't one. */
export function importBundle (json) {
  if (!json || json.format !== BUNDLE_FORMAT || !Array.isArray(json.presets)) throw new Error('That file is not a Forge preset bundle (use Import on the Presets row for a single preset).')
  const list = json.presets.filter(p => p && typeof p === 'object').map(normalizePreset)
  const ids = new Set(list.map(p => p.id))
  const map = readAreaMap(json.areas)
  for (const [k, v] of Object.entries(map)) if (!['default', 'none'].includes(v) && !ids.has(v)) delete map[k]
  return { list, defaultId: ids.has(json.defaultId) ? json.defaultId : '', map, house: normalizeHouse(json.house) }
}
