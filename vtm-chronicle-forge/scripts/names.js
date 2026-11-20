/**
 * VtM Chronicle Suite — Forge: real names (0.38.0)
 *
 *   the Forge  --HTTP, this computer only, token-->  the Name Bridge (Ashenfell's tools/namebridge)  <--  the "Ashenfell Names" extension in Chrome / Edge  -->  Fantasy Name Generators
 *
 * The same bridge the Slate Athenaeum uses, pointed at the site's REAL NAMES pages (English (American),
 * Hispanic, African-American...) instead of its fantasy ones. Before the AI writes a character, the
 * Forge takes a few unused real names, and the AI must choose the character's name from them; the
 * leftovers are offered for the other people the entry names (a sire, Touchstones, retainers).
 * Every name that ends up in the draft is recorded and never offered again; the rest go back into
 * stock. When the bridge cannot be reached, the AI names the character itself, as before, and the
 * Forge says why in one line.
 *
 * The pure parts (the mix, the stock, what to ask for, which names were used) take no Foundry and
 * are tested in Node: tests/forge-names-test.mjs.
 */

export const NAMES_MODULE = 'vtm-chronicle-forge'

/** The site's Real Names pages for a Las Vegas chronicle, with their share of the names. The GM can list any Real Names page. */
export const DEFAULT_MIX = 'english-names.php 60\nhispanic-names.php 25\nafrican-american-names.php 15'
export const SITE = 'https://www.fantasynamegenerators.com/'
const PAGE = /^[a-z0-9][a-z0-9-]{1,80}\.php$/
const GENDERS = ['female', 'male']

/* ---------------------------------------------------------------- pure */

/** "english-names.php 60" lines (a full site address is fine too) -> [{ page, weight }]. Bad lines are skipped. */
export function parseMix (text) {
  const out = []
  for (const line of String(text ?? '').split(/[\n;,]+/)) {
    const m = line.trim().match(/([a-z0-9-]+\.php)\s*(?:[:=x×]?\s*(\d+(?:\.\d+)?)\s*%?)?\s*$/i)
    if (!m) continue
    const page = m[1].toLowerCase()
    const weight = m[2] === undefined ? 1 : Number(m[2])
    if (!PAGE.test(page) || !(weight > 0) || out.some(p => p.page === page)) continue
    out.push({ page, weight })
  }
  return out
}

export const normName = s => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z' -]/g, '').replace(/\s+/g, ' ').trim()
export const keyOf = (page, button) => `${page}|${button}`

/** A world store: { stock: { "page|button": [name] }, used: { normName: { name, at, ref } } }. */
export function normalizeStore (s) {
  const stock = {}
  for (const [k, v] of Object.entries(s?.stock ?? {})) if (Array.isArray(v)) stock[k] = v.map(String).filter(Boolean)
  return { stock, used: { ...(s?.used ?? {}) } }
}

/** Add names from the site to a stock, leaving out any already used, already stocked, or someone's in the world. */
export function addToStock (store, key, names, taken = () => false) {
  const s = normalizeStore(store)
  const have = new Set(Object.values(s.stock).flat().map(normName))
  const list = s.stock[key] ?? []
  let added = 0
  for (const n of names ?? []) {
    const k = normName(n)
    if (!k || k.split(' ').length < 2 || s.used[k] || have.has(k) || taken(k)) continue // a real name here is a full name
    have.add(k)
    list.push(String(n).trim())
    added++
  }
  s.stock[key] = list
  return { store: s, added }
}

/** Put a taken name back at the front of its stock (once). */
export function putBack (store, p) {
  const list = (store.stock[keyOf(p.page, p.button)] ??= [])
  if (!list.some(x => normName(x) === normName(p.name))) list.unshift(p.name)
  return store
}

/** Take one name from a stock (the oldest first), skipping any that became used or someone's since. */
export function takeOne (store, key, taken = () => false) {
  const s = normalizeStore(store)
  const list = s.stock[key] ?? []
  while (list.length) {
    const n = list.shift()
    if (!s.used[normName(n)] && !taken(normName(n))) {
      s.stock[key] = list
      return { store: s, name: n }
    }
  }
  s.stock[key] = list
  return { store: s, name: '' }
}

/**
 * What to ask for. `main`: options for the character's own name, one per page and gender (so the AI
 * can choose the one that fits their background and gender). `cast`: names for the other people the
 * entry names, drawn by the pages' shares, women and men in turn. Returns [{ page, button, role }].
 * `rand` is injectable for the tests.
 */
export function planNames (mix, { main = true, cast = 6, rand = Math.random } = {}) {
  const pages = mix.length ? mix : parseMix(DEFAULT_MIX)
  const out = []
  if (main) for (const g of GENDERS) for (const p of pages) out.push({ page: p.page, button: g, role: 'main' })
  const total = pages.reduce((a, p) => a + p.weight, 0)
  for (let i = 0; i < cast; i++) {
    let r = rand() * total
    const p = pages.find(x => (r -= x.weight) < 0) ?? pages[pages.length - 1]
    out.push({ page: p.page, button: GENDERS[i % 2], role: 'cast' })
  }
  return out
}

/** Which offered names the AI actually used anywhere in what it wrote (the whole name, any case or accent). */
export function namesUsedIn (text, offered) {
  const hay = ` ${normName(String(text ?? '').replace(/[\\"{}[\]:,.;()!?]/g, ' '))} `
  return (offered ?? []).filter(o => hay.includes(` ${normName(o.name)} `))
}

/** Did the character end up with one of the names offered for them? */
export const usedOffered = (name, offered) => (offered ?? []).some(o => o.role === 'main' && normName(o.name) === normName(name))

/** Does the request already name the character (a cast member or a Register entry is built under its own name)? Then no name is offered for them. */
export const requestNamesCharacter = request => /use exactly the name|already mentioned in:/i.test(String(request ?? '')) || /\b(named|called)\s+["“']?[A-Z][a-z]/.test(String(request ?? ''))

/** The lines for the prompt: the character's options, and the names for everyone else. */
export function namesBlock (pool) {
  const main = pool.filter(p => p.role === 'main').map(p => p.name)
  const cast = pool.filter(p => p.role === 'cast').map(p => p.name)
  const lines = []
  if (main.length) lines.push(`REAL NAMES FOR THIS CHARACTER: "name" must be one of these real names, exactly as written. Choose the one that best fits their background, gender and era: ${main.join('; ')}. (An alias, a title or a nickname may be added in "alias"; never change the first or last name.)`)
  if (cast.length) lines.push(`REAL NAMES FOR EVERYONE ELSE: when the entry names a new person who is not an established character (a sire, a domitor, a Touchstone, a retainer, a rival, anyone in "cast"), take their name from this list, exactly as written, the best fit for each: ${cast.join('; ')}. Only if the list runs out, invent a plain, realistic name.`)
  return lines.join('\n')
}

/* ---------------------------------------------------------------- Foundry */

export function registerNameSettings () {
  game.settings.register(NAMES_MODULE, 'realNamesOn', { scope: 'world', config: false, type: Boolean, default: false })
  game.settings.register(NAMES_MODULE, 'realNamesMix', { scope: 'world', config: false, type: String, default: DEFAULT_MIX })
  game.settings.register(NAMES_MODULE, 'realNamesStore', { scope: 'world', config: false, type: Object, default: {} })
  game.settings.register(NAMES_MODULE, 'realNamesPort', { scope: 'client', config: false, type: Number, default: 30778 })
  game.settings.register(NAMES_MODULE, 'realNamesToken', { scope: 'client', config: false, type: String, default: '' })
}

const get = (k, d) => {
  try {
    return game.settings.get(NAMES_MODULE, k) ?? d
  } catch {
    return d
  }
}
export const namesConfig = () => ({ on: !!get('realNamesOn', false), mix: String(get('realNamesMix', DEFAULT_MIX)), port: Number(get('realNamesPort', 30778)) || 30778, token: String(get('realNamesToken', '')).trim() })
export const realNamesOn = () => namesConfig().on && !!namesConfig().token
const loadStore = () => normalizeStore(get('realNamesStore', {}))
const saveStore = s => game.settings.set(NAMES_MODULE, 'realNamesStore', s)

async function bridge (path, body = null) {
  const { port, token } = namesConfig()
  if (!token) throw new Error('Real names are not set up: paste the Name Bridge\'s token in the Forge\'s Connection tab.')
  let res
  try {
    res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(body ? 90000 : 8000)
    })
  } catch {
    throw new Error('the Name Bridge is not running (start "Start Name Bridge.cmd" in Ashenfell\'s tools/namebridge and keep its window open)')
  }
  const data = await res.json().catch(() => ({}))
  if (res.status === 401) throw new Error('the Name Bridge refused the token (paste the one from its window in the Connection tab)')
  if (res.status === 403) throw new Error('the Name Bridge does not accept this Foundry\'s address (add it to the bridge\'s config.json, origins)')
  if (res.status === 423) throw new Error('Fantasy Name Generators wants your browser to show it is a person: in Chrome, open the minimized "Ashenfell Names" window (or the site) and pass its check once')
  if (!res.ok) throw new Error(data.error || `the Name Bridge said ${res.status}`)
  return data
}

const worldTaken = () => {
  const names = new Set((game.actors ?? []).map(a => normName(a.name)))
  return n => names.has(n)
}

let chain = Promise.resolve()
const run = fn => (chain = chain.then(fn, fn))

/** Test the whole way (one list of American women's names into stock); the first test that works switches real names on. */
export function testRealNames () {
  return run(async () => {
    const page = parseMix(namesConfig().mix)[0]?.page ?? 'english-names.php'
    const r = await bridge('/names', { page, button: 'female', presses: 1 })
    await saveStore(addToStock(loadStore(), keyOf(page, 'female'), r.names, worldTaken()).store)
    if (!namesConfig().on && r.names?.length) await game.settings.set(NAMES_MODULE, 'realNamesOn', true)
    return r
  })
}

/** For the Connection tab: { stocked, used }. */
export function realNamesStatus () {
  const s = loadStore()
  return { stocked: Object.values(s.stock).reduce((a, l) => a + l.length, 0), used: Object.keys(s.used).length }
}

/**
 * Take a pool of names for one character (see planNames). Returns { pool: [{ name, page, button, role }], note }.
 * Never throws: when real names are off it returns an empty pool, and when the bridge fails, an empty pool and a note saying why.
 */
export function takeRealNames ({ request = '', cast = 6 } = {}) {
  if (!realNamesOn()) return Promise.resolve({ pool: [], note: '' })
  return run(async () => {
    const plan = planNames(parseMix(namesConfig().mix), { main: !requestNamesCharacter(request), cast })
    let store = loadStore()
    const taken = worldTaken()
    const pool = []
    try {
      for (const want of plan) {
        const key = keyOf(want.page, want.button)
        if (!(store.stock[key]?.length)) {
          const r = await bridge('/names', { page: want.page, button: want.button, presses: 2 })
          store = addToStock(store, key, r.names, taken).store
          await saveStore(store)
        }
        const t = takeOne(store, key, taken)
        store = t.store
        if (t.name) pool.push({ name: t.name, page: want.page, button: want.button, role: want.role })
      }
      await saveStore(store)
      return { pool, note: '' }
    } catch (err) {
      // what was already taken goes back, so nothing is lost
      for (const p of pool) putBack(store, p)
      await saveStore(store)
      return { pool: [], note: `Real names: ${err.message}. The AI named this character itself.` }
    }
  })
}

/** After a draft is written: the names it used are recorded (never offered again), the rest go back into stock. Returns the used ones. */
export function settleRealNames (pool, text, ref = '') {
  if (!pool?.length) return Promise.resolve([])
  return run(async () => {
    const used = namesUsedIn(text, pool)
    const s = loadStore()
    for (const u of used) s.used[normName(u.name)] = { name: u.name, at: Date.now(), ref }
    for (const p of pool) if (!used.includes(p)) putBack(s, p)
    await saveStore(s)
    return used
  })
}
