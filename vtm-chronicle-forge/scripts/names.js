// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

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
    if (!k || s.used[k] || have.has(k) || taken(k)) continue // 0.38.1: some pages give first names only (the AI adds a surname)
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

/**
 * 0.38.1: every page of the site's Real Names section (checked on the live site, 2026-11-20), "key=Label", the page being "<key>-names.php".
 * Only the pages' names and addresses: nothing of their lists. A page the site adds later can still be named in the fallback mix.
 */
const REAL_PAGES_LIST = '20th-century-english=20th Century English|aboriginal=Aboriginal|african-american=African-American|afrikaans=Afrikaans|akan=Akan|akkadian=Akkadian|albanian=Albanian|algerian=Algerian|amazigh=Amazigh|amish=Amish|ancient-greek=Ancient Greek|anglo-saxon=Anglo-Saxon|muslim=Arabic/Muslim|aragonese=Aragonese|argentinian=Argentinian|armenian=Armenian|assamese=Assamese|assyrian=Assyrian|asturian=Asturian|australian=Australian|austrian=Austrian|azerbaijani=Azerbaijani|aztec=Aztec (Nahuatl)|babylonian=Babylonian|balochi=Balochi|bashkir=Bashkir|basotho=Basotho|basque=Basque|belarusian=Belarusian|belgian=Belgian|bengali=Bengali|biblical=Biblical|bosniak=Bosniak|brazilian=Brazilian|bulgarian=Bulgarian|burmese-myanmar=Burmese/Myanmar|byzantine=Byzantine|cajun=Cajun|cameroonian=Cameroonian|canadian=Canadian|catalan=Catalan|celtic-breton=Celtic (Breton)|celtic-gaul=Celtic (Gaul)|irish=Celtic (Irish)|manx=Celtic (Manx)|celtic=Celtic (Scottish)|celtic-welsh=Celtic (Welsh)|chechen=Chechen|chinese=Chinese|circassian=Circassian|colonial-american=Colonial American|cornish=Cornish|cosmic=Cosmic|croatian=Croatian|cypriot=Cypriot|czech=Czech|danish=Danish|dari=Dari|dutch=Dutch|edwardian=Edwardian|egyptian=Egyptian (Ancient)|modern-egyptian=Egyptian (Modern)|elizabethan=Elizabethan|english=English (American)|british-english=English (British)|enochian=Enochian|eritrean=Eritrean|estonian=Estonian|ethiopian=Ethiopian|etruscan=Etruscan|faroese=Faroese|fijian=Fijian|filipino=Filipino|finnish=Finnish|french=French|frankish=Frankish|frisian=Frisian|galician=Galician|georgian=Georgian|german=German|gothic=Gothic|gujarati=Gujarati|greek=Greek|haitian=Haitian|hausa=Hausa|hawaiian=Hawaiian|hebrew=Hebrew (Old)|jewish=Hebrew/Jewish|hellenic=Hellenic|hillbilly=Hillbilly|hindi=Hindi|hippie=Hippie|hispanic=Hispanic|hittite=Hittite|hmong=Hmong|hungarian=Hungarian|icelandic=Icelandic|igbo=Igbo|indonesian=Indonesian|inuit=Inuit|modern-irish=Irish|italian=Italian|jamaican=Jamaican|japanese=Japanese|edo-japanese=Japanese (Edo)|kannada=Kannada|kazakh=Kazakh|keralite=Keralite|khmer=Khmer|kikuyu=Kikuyu|korean=Korean|kurdish=Kurdish|kyrgyz=Kyrgyz|latin=Latin|laotian=Laotian|latvian=Latvian|lithuanian=Lithuanian|luo=Luo|luxembourgish=Luxembourgish|macedonian=Macedonian|malagasy=Malagasy|malaysian=Malaysian|malian=Malian|maltese=Maltese|mandinka=Mandinka|maori=Maori|marathi=Marathi|marwari=Marwari|mayan=Mayan|moldovan=Moldovan|medieval-mongolian=Mongolian (Medieval)|mongolian=Mongolian|montenegrin=Montenegrin|moorish=Moorish|moroccan=Moroccan|mormon-latter-day-saints=Mormon/Latter-Day Saints|native-american=Native American|nature=Nature|ndebele=Ndebele|nepalese=Nepalese|norman=Norman|norwegian=Norwegian|old-high-german=Old High German|old-west=Old West|oriya=Oriya|oromo=Oromo|ossetian=Ossetian|ottoman=Ottoman|pakistani=Pakistani|palestinian=Palestinian|papal=Papal|papuan=Papuan|pashtun=Pashtun|persian=Persian/Iranian|phoenician=Phoenician|pictish=Pictish|polish=Polish|portuguese=Portuguese|puerto-rican=Puerto Rican|punjabi=Punjabi|puritan=Puritan|quebecois=Quebecois|quechua=Quechua|dutch-renaissance=Renaissance (Dutch)|english-renaissance=Renaissance (English)|french-renaissance=Renaissance (French)|german-renaissance=Renaissance (German)|italian-renaissance=Renaissance (Italian)|portuguese-renaissance=Renaissance (Portuguese)|spanish-renaissance=Renaissance (Spanish)|roma=Roma|roman=Roman|romanian=Romanian|posh=Royal/Posh (English)|royalty=Royalty|russian=Russian|sami=Sami|samoan=Samoan|sanskrit=Sanskrit|sarmatian=Sarmatian|serbian=Serbian|modern-scottish=Scottish|shakespearean=Shakespearean|shona=Shona|sikh=Sikh|sindhi=Sindhi|sinhalese=Sinhalese|slavic=Slavic|slovak=Slovak|slovenian=Slovenian|somali=Somali|spanish=Spanish|stage=Stage|suebi=Suebi|sumerian=Sumerian|sundanese=Sundanese|swabian=Swabian|swahili=Swahili|swedish=Swedish|swiss=Swiss|tahitian=Tahitian|tajik=Tajik|tamil=Tamil|tatar=Tatar|telugu=Telugu|thai=Thai|tibetan=Tibetan|trinidad-tobago=Trinidad & Tobago|tshiluba=Tshiluba|tswana=Tswana|tuareg=Tuareg|turkish=Turkish|tuvaluan=Tuvaluan|twin=Twin|ukrainian=Ukrainian|urdu=Urdu|uyghur=Uyghur|uzbek=Uzbek|victorian=Victorian|vietnamese=Vietnamese|viking=Viking|modern-welsh=Welsh|xhosa=Xhosa|xitsonga=Xitsonga|yakut=Yakut|yoruba=Yoruba|zambian=Zambian|zazaki=Zazaki|zoroastrian=Zoroastrian|zulu=Zulu'
export const REAL_PAGES = REAL_PAGES_LIST.split('|').map(e => { const [key, label] = e.split('='); return { key, page: `${key}-names.php`, label } })
const pageByKey = k => { const s = String(k ?? '').trim().toLowerCase().replace(/^https?:\/\/[^/]+\//, '').replace(/-names\.php$|\.php$/, ''); return REAL_PAGES.find(p => p.key === s) ?? REAL_PAGES.find(p => p.label.toLowerCase() === s) ?? null }

/**
 * 0.38.1: the messages for one small AI call that picks, from the whole Real Names section, the page that matches
 * the character's ethnicity and heritage (and era, for one born long ago), and the pages for the people around them.
 */
export function pagesPrompt ({ request, charType = '', ageClass = '', city = 'Las Vegas', named = false, cast = 6 }) {
  const system = `You choose where a character's REAL name comes from. You are given a request for a World of Darkness character in a ${city} chronicle and the list of name generators in the Real Names section of Fantasy Name Generators. Reply with ONE JSON object and nothing else:
{ "given": "the character's own name if the request already gives one, else empty", "main": { "page": "key", "gender": "female | male | either", "also": "a second key, only for mixed heritage" }, "people": [ { "page": "key", "count": 2 } ], "why": "a few words" }
- "given": 0.48.0: if the request already names the character being made (anywhere: "Marco Bellini, a Giovanni fixer", "Name: Dolly", "she goes by Lenore"), copy that name here exactly. Leave it empty when the request names only other people (a sire, a boss, a place) or no one.
- "main.page": the generator that matches the character's actual ethnicity, nationality or heritage as the request states or clearly implies (a Korean-American dealer: korean; a Cuban exile: hispanic; a Lagos-born doctor: yoruba or igbo). Use the heritage their family name would carry; for an American whose heritage the request does not say, choose what is most plausible for that person in ${city} (english, hispanic, african-american, filipino, chinese, italian, jewish...), and vary it across characters rather than always choosing english.
- Era: a vampire Embraced long ago keeps the name of their mortal time and place (an 1880s Nevada miner: old-west or victorian; a Renaissance Florentine: italian-renaissance). Otherwise prefer the modern pages. Never pick a joke or invented-style page (cosmic, enochian, hippie, stage, twin, nature) unless the request asks for it.
- "gender": from the request, or "either" when it does not say.
- "people": generators for about ${cast} names of the people around them (family, sire, Touchstones, retainers, rivals), matching who those people are likely to be (family shares the character's heritage; a ${city} retainer or contact need not), counts adding up to about ${cast}.${named ? '\n- The character is already named; "main" only tells their family\'s heritage.' : ''}
Use ONLY keys from the list, exactly.`
  const user = [`REQUEST\n${String(request ?? '').trim()}`, charType ? `Type: ${charType}.` : '', ageClass ? `Age class: ${ageClass}.` : '', `GENERATORS (key = name)\n${REAL_PAGES.map(p => `${p.key} = ${p.label}`).join('\n')}`, 'Return the JSON object only.'].filter(Boolean).join('\n')
  return [{ role: 'system', content: system }, { role: 'user', content: user }]
}

/** The AI's choice, checked: unknown pages are dropped; the people fall back to the character's page. Returns { main: [page], gender, people: [{ page, count }], why } or null. */
export function parseChoice (raw, { cast = 6 } = {}) {
  let o = raw
  if (typeof o === 'string') {
    const m = o.match(/\{[\s\S]*\}/)
    try { o = m ? JSON.parse(m[0]) : null } catch { o = null }
  }
  if (!o || typeof o !== 'object') return null
  const main = [pageByKey(o.main?.page ?? o.main), pageByKey(o.main?.also)].filter(Boolean).filter((p, i, a) => a.indexOf(p) === i).map(p => p.page)
  if (!main.length) return null
  const gender = ['female', 'male'].includes(String(o.main?.gender ?? '').toLowerCase()) ? String(o.main.gender).toLowerCase() : 'either'
  const people = []
  let left = cast
  for (const e of Array.isArray(o.people) ? o.people : []) {
    const p = pageByKey(e?.page)
    const n = Math.max(0, Math.min(left, Math.round(Number(e?.count) || 1)))
    if (!p || !n) continue
    const have = people.find(x => x.page === p.page)
    if (have) have.count += n
    else people.push({ page: p.page, count: n })
    left -= n
  }
  if (left > 0) {
    const have = people.find(x => x.page === main[0])
    if (have) have.count += left
    else people.push({ page: main[0], count: left })
  }
  const given = String(o.given ?? '').replace(/["“”]/g, '').trim().slice(0, 80)
  return { main, gender, people, why: String(o.why ?? '').slice(0, 200), given }
}

/** What to fetch for a choice: three options of the character's gender from their page (two of each when it is not said, one more of each from a second heritage), and the people in turn. */
export function planFromChoice (choice, { main = true } = {}) {
  const out = []
  if (main) {
    const genders = choice.gender === 'either' ? GENDERS : [choice.gender]
    const per = genders.length === 1 ? 3 : 2
    choice.main.forEach((page, i) => { for (const g of genders) for (let k = 0; k < (i ? 1 : per); k++) out.push({ page, button: g, role: 'main' }) })
  }
  let i = 0
  for (const p of choice.people) for (let k = 0; k < p.count; k++) out.push({ page: p.page, button: GENDERS[i++ % 2], role: 'cast' })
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
export const requestNamesCharacter = request => {
  const r = String(request ?? '')
  return /use exactly the name|already mentioned in:/i.test(r) ||
    /\b(named|called|goes by|known as)\s+["“']?[A-Z][a-z]/.test(r) ||
    /(^|\n)\s*name\s*[:=-]\s*["“']?[A-Z][a-z]/i.test(r) ||
    /\b(his|her|their) name is\s+["“']?[A-Z][a-z]/i.test(r)
}

/** 0.48.0: does a generated name keep the name the request gave (the given name may be shorter, e.g. "Dolly" in "Dolly Varden")? */
export const keepsGivenName = (name, given) => !given || ` ${normName(name)} `.includes(` ${normName(given)} `)

/** The lines for the prompt: the character's options, and the names for everyone else. */
export function namesBlock (pool) {
  const main = pool.filter(p => p.role === 'main').map(p => p.name)
  const cast = pool.filter(p => p.role === 'cast').map(p => p.name)
  const lines = []
  if (main.length) lines.push(`REAL NAMES FOR THIS CHARACTER: if the request or the brief already gives this character a name, keep that name exactly and ignore this list. Otherwise "name" must be one of these real names, exactly as written. Choose the one that best fits their background, gender and era: ${main.join('; ')}. (An alias, a title or a nickname may be added in "alias"; never change the first or last name. If the name has no surname, add one of the same heritage.)`)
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
  if (!res.ok) throw Object.assign(new Error(data.error || `the Name Bridge said ${res.status}`), { page: res.status === 502 || res.status === 400 }) // a page problem, not the bridge's
  return data
}

const worldTaken = () => {
  const names = new Set(chronicleActors().map(a => normName(a.name)))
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
 * Take a pool of names for one character. Returns { pool: [{ name, page, button, role }], note, from }.
 * 0.38.1: `choose(messages)` (the tab's AI call) first picks the Real Names pages that match the character's ethnicity
 * and their people's (pagesPrompt); without it, or when it fails, the world's fallback mix is used.
 * Never throws: when real names are off it returns an empty pool, and when the bridge fails, an empty pool and a note saying why.
 */
export function takeRealNames ({ request = '', cast = 6, choose = null, charType = '', ageClass = '', city = 'Las Vegas' } = {}) {
  if (!realNamesOn()) return Promise.resolve({ pool: [], note: '', from: '' })
  return run(async () => {
    const named = requestNamesCharacter(request)
    let choice = null
    if (choose) {
      try {
        choice = parseChoice(await choose(pagesPrompt({ request, charType, ageClass, city, named, cast })), { cast })
      } catch (err) {
        console.warn(`${NAMES_MODULE} | choosing name pages`, err)
      }
    }
    // 0.48.0: the page-choosing call also reports a name the request already gives (any wording), so none is offered over it
    const keepsName = named || !!choice?.given
    const plan = choice ? planFromChoice(choice, { main: !keepsName }) : planNames(parseMix(namesConfig().mix), { main: !keepsName, cast })
    const label = page => REAL_PAGES.find(p => p.page === page)?.label ?? page.replace(/-names\.php$/, '')
    const from = choice ? `${choice.main.map(label).join(' and ')}${choice.people.some(p => !choice.main.includes(p.page)) ? `; their people: ${[...new Set(choice.people.map(p => label(p.page)))].join(', ')}` : ''}` : 'the fallback mix'
    let store = loadStore()
    const taken = worldTaken()
    const pool = []
    const plain = new Set() // pages with no button for that gender: their one list is used
    const dead = new Set() // pages that gave nothing: their names come from the character's page instead
    try {
      for (const want0 of plan) {
        let want = dead.has(want0.page) ? { ...want0, page: plan[0].page } : want0
        if (plain.has(want.page)) want = { ...want, button: 'any' }
        let key = keyOf(want.page, want.button)
        if (!(store.stock[key]?.length)) {
          let r
          try {
            r = await bridge('/names', { page: want.page, button: want.button, presses: 2 })
          } catch (err) {
            if (!err.page) throw err
            try {
              // a page without a Male / Female button (one list for everyone)
              r = await bridge('/names', { page: want.page, button: 'any', presses: 2 })
              plain.add(want.page)
              want = { ...want, button: 'any' }
              key = keyOf(want.page, 'any')
            } catch (err2) {
              if (!err2.page || want.page === plan[0].page) throw err2
              dead.add(want.page)
              continue
            }
          }
          store = addToStock(store, key, r.names, taken).store
          await saveStore(store)
        }
        const t = takeOne(store, key, taken)
        store = t.store
        if (t.name) pool.push({ name: t.name, page: want.page, button: want.button, role: want.role })
      }
      await saveStore(store)
      const kept = choice?.given ? ` Kept the name "${choice.given}" from your request.` : ''
      return { pool, note: pool.length ? `Real names from ${from}.${kept}` : kept.trim(), from, given: choice?.given ?? '' }
    } catch (err) {
      // what was already taken goes back, so nothing is lost
      for (const p of pool) putBack(store, p)
      await saveStore(store)
      return { pool: [], note: `Real names: ${err.message}. The AI named this character itself.`, from }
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
