// Foundry + phone stand-ins for the Notes smoke test (notes-smoke.mjs). Only what Phone: Notes touches.
window.LOG = []
const hooks = {}
window.Hooks = {
  on: (n, f) => ((hooks[n] ??= []).push(f)),
  once: (n, f) => ((hooks[n] ??= []).push(f)),
  call: (n, ...a) => (hooks[n] ?? []).forEach(f => f(...a)),
  callAll: (n, ...a) => (hooks[n] ?? []).forEach(f => f(...a))
}
class Doc {
  constructor (documentName, data) { Object.assign(this, data); this.documentName = documentName; this.flags = {}; this.uuid = `${documentName}.${data.id}` }
  getFlag (mod, key) { return this.flags[mod]?.[key] }
  async setFlag (mod, key, value) {
    (this.flags[mod] ??= {})[key] = structuredClone(value)
    LOG.push(['setFlag', this.id, key])
    Hooks.call(this.documentName === 'User' ? 'updateUser' : 'updateActor', this, { flags: { [mod]: { [key]: value } } })
  }
  async unsetFlag (mod, key) { delete this.flags[mod]?.[key] }
}
const coll = (arr) => Object.assign(arr, { contents: arr, get: id => arr.find(x => x.id === id) })
const roles = [['gm', 'Mutt', true, null], ['u1', 'Sushi', false, 'Mara Vance'], ['u2', 'Gumi', false, 'Dex'], ['u3', 'Bri', false, 'Celeste']]
window.USERS = coll(roles.map(([id, name, isGM, ch]) => new Doc('User', { id, name, isGM, active: true, color: { css: ['#c33', '#3c9', '#39f', '#c9f'][roles.findIndex(r => r[0] === id)] }, character: ch ? { name: ch } : null })))
window.ACTORS = coll([new Doc('Actor', { id: 'npc1', name: 'Lou Fontaine', img: 'pics/a.svg' })])
const journal = { id: 'J1', name: 'Torn matchbook', pages: coll([
  { name: 'Front', type: 'image', src: 'pics/b.svg', sort: 1, image: { caption: 'The Golden Nugget, Fremont St.' } },
  { name: 'Back', type: 'text', sort: 2, text: { content: '<p>Room 1408. Ask for @UUID[Actor.npc1]{Lou}. Midnight.</p>' } }
]) }
window.game = {
  user: null,
  users: USERS,
  actors: ACTORS,
  journal: coll([journal]),
  modules: new Map(),
  i18n: { localize: k => k, format: k => k }
}
game.modules.set('vtm-chronicle-phone-notes', { active: true })
window.foundry = {
  utils: { deepClone: x => structuredClone(x), randomID: () => Math.random().toString(36).slice(2, 12) },
  applications: {
    api: {
      DialogV2: {
        confirm: async (o) => { LOG.push(['confirm', o.window.title]); return true },
        prompt: async (o) => {
          LOG.push(['prompt', o.window.title])
          const form = document.createElement('form'); form.innerHTML = o.content
          return o.ok.callback(null, { form })
        }
      }
    }
  }
}
window.ui = { notifications: { info: m => LOG.push(['info', m]), warn: m => LOG.push(['warn', m]), error: m => LOG.push(['error', m]) } }
window.PHONE = {
  apps: new Map(),
  registerApp (a) { this.apps.set(a.id, a) },
  async pushNotification (n, user) { LOG.push(['push', user.id, n.title, n.body, n.params]) },
  refreshHomeScreens () { LOG.push(['badges']) },
  pickImage: async () => 'pics/c.svg',
  portraitOf: a => a.img
}
game.modules.set('vtm-chronicle-phone', { active: true, api: PHONE })

/** Draw the app as `userId` sees it (or a GM inside the NPC phone). */
window.openNotes = (userId, { npc = false, params = {} } = {}) => {
  game.user = USERS.get(userId)
  document.body.innerHTML = '<div class="frame"><div class="vtm-phone-screen"></div></div>'
  const screen = document.querySelector('.vtm-phone-screen')
  PHONE.apps.get('vtm-chronicle-phone-notes').render(screen, { user: game.user, actor: npc ? ACTORS.get('npc1') : null, isNpcPhone: npc, params })
}
