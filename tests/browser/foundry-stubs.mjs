// Foundry stand-ins for the Maps browser tests (window.SCENARIO describes users, actors, journals).
export const STUBS = String.raw`
window.LOG = []
const hooks = {}
window.Hooks = {
  on: (n, f) => ((hooks[n] ??= []).push(f)),
  once: (n, f) => ((hooks[n] ??= []).push(f)),
  callAll: (n, ...a) => (hooks[n] ?? []).forEach(f => f(...a)),
  call: (n, ...a) => (hooks[n] ?? []).forEach(f => f(...a))
}
const collection = (arr) => {
  arr.get = (id) => arr.find(d => d.id === id)
  return arr
}
const setPath = (obj, key, value) => {
  const parts = key.split('.')
  let o = obj
  for (const p of parts.slice(0, -1)) o = (o[p] ??= {})
  const last = parts.at(-1)
  if (last.startsWith('-=')) delete o[last.slice(2)]
  else o[last] = value
}
class Doc {
  constructor (data) { Object.assign(this, structuredClone(data)); this.id ??= Math.random().toString(36).slice(2, 10); this.flags ??= {} }
  getFlag (scope, key) { return key.split('.').reduce((o, k) => o?.[k], this.flags?.[scope]) }
  async update (patch) {
    for (const [k, v] of Object.entries(patch)) {
      if (k.startsWith('flags.')) setPath(this, k, structuredClone(v))
      else if (k === 'ownership') this.ownership = { ...this.ownership, ...v }
      else this[k] = v
    }
    LOG.push(['update', this.name, Object.keys(patch)])
    Hooks.callAll('updateJournalEntry', this, patch)
    return this
  }
}
window.Doc = Doc
const SC = window.SCENARIO
window.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 } }
const users = collection(SC.users.map(u => ({ ...u, flags: u.flags ?? {}, character: null })))
for (const u of users) {
  u.getFlag = (scope, key) => u.flags?.[scope]?.[key]
  u.setFlag = async (scope, key, value) => { ((u.flags[scope] ??= {}))[key] = structuredClone(value); LOG.push(['userFlag', u.id, key, value]); Hooks.callAll('updateUser', u, { flags: { [scope]: { [key]: value } } }); Hooks.callAll('vtm-chronicle-phone.locationsChanged'); return u }
  u.unsetFlag = async (scope, key) => { delete u.flags?.[scope]?.[key] }
}
const actors = collection(SC.actors.map(a => ({ ...a, testUserPermission: () => !!a.visible })))
for (const u of users) u.character = actors.get(u.characterId) ?? null
users.activeGM = users.find(u => u.isGM && u.active) ?? null
const journals = collection(SC.journals.map(j => new Doc(j)))
const folders = collection([])
const settings = new Map()
const regs = new Map()
window.JournalEntry = { create: async (data) => { const d = new Doc(data); journals.push(d); LOG.push(['create', d.name, d.ownership]); Hooks.callAll('createJournalEntry', d); return d } }
window.Folder = { create: async (data) => { const f = new Doc(data); folders.push(f); return f } }
window.ui = { notifications: { info: (m) => LOG.push(['info', m]), warn: (m) => LOG.push(['warn', m]), error: (m) => LOG.push(['error', m]) }, journal: { render: () => {} } }
window.canvas = null
window.foundry = {
  utils: {
    randomID: () => Math.random().toString(36).slice(2, 12),
    escapeHTML: (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    debounce: (f) => f
  },
  applications: {
    api: { DialogV2: { confirm: async (o) => { LOG.push(['confirm', o.window.title]); return true } } },
    handlebars: {
      renderTemplate: async (url, ctx) => {
        let t = await (await fetch('/' + url)).text()
        for (let i = 0; i < 5; i++) t = t.replace(/\{\{#if (\w+)\}\}([\s\S]*?)\{\{\/if\}\}/g, (_, k, body) => ctx[k] ? body : '')
        return t
      }
    }
  }
}
const lang = SC.lang
const tr = (k) => k.split('.').reduce((o, p) => o?.[p], lang) ?? k
const me = users.get(SC.me)
const coterieApi = {
  getAllCoteries: () => actors.filter(a => a.type === 'group'),
  getActorCoteries: (actor) => actors.filter(a => a.type === 'group' && (a.members ?? []).includes(actor.id))
}
window.WIRE = []
const mods = {
  'vtm-chronicle-phone-map': { active: true },
  'vtm-chronicle-phone': { active: true },
  'vtm-chronicle-coteries': { active: true, api: coterieApi },
  'vtm-chronicle-phone-calendar': { active: true, api: { getCurrentDate: () => new Date(window.CLOCK ?? new Date(2024, 5, 14, 23, 5).getTime()), formatTime: (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }), advanceSeconds: async (s) => { LOG.push(['advance', s]); window.CLOCK = (window.CLOCK ?? new Date(2024, 5, 14, 23, 5).getTime()) + s * 1000; Hooks.callAll('updateSetting', { key: 'vtm-chronicle-phone-calendar.chronicleTime' }) } } },
  'vtm-chronicle-core': { active: true, api: { registerModule: () => {}, wire: { emit: (type, data) => WIRE.push({ type, ...data }) } } }
}
window.game = {
  user: me,
  users,
  actors,
  journal: journals,
  folders,
  modules: { get: (id) => mods[id] },
  i18n: { localize: tr, format: (k, d) => tr(k).replace(/\{(\w+)\}/g, (_, x) => d[x]) },
  settings: {
    register: (m, k, o) => regs.set(m + '.' + k, o),
    get: (m, k) => settings.has(m + '.' + k) ? settings.get(m + '.' + k) : structuredClone(regs.get(m + '.' + k)?.default),
    set: async (m, k, v) => { settings.set(m + '.' + k, v); regs.get(m + '.' + k)?.onChange?.(v); return v }
  }
}
`
