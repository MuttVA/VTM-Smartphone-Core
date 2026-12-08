/**
 * Nightfeed 0.14 — hand-picked posts from X (GM).
 *
 * The GM pastes links to posts on X, or drops screenshots of posts from any
 * app, into the "From X" tab of the City accounts window. Each one waits in
 * a queue until the GM posts it as it is (under the real author's name),
 * rewrites it with the AI into one of the city's accounts, schedules it, or
 * skips it.
 *
 * Reading a link: through Scene Scout's helper on the GM's PC when it runs
 * (text, author, profile picture, photos, likes), else X's public embed
 * answer straight from the browser (text and author only). No X account or
 * API key either way. Reading a screenshot: the Forge's AI (a model that can
 * see pictures) reads the author and words and where the photo sits, and the
 * photo is cut out of the screenshot.
 *
 * The queue lives in the hidden world setting `xQueue`. Pure helpers are
 * exported for the tests.
 */

const MODULE_ID = 'vtm-chronicle-phone-feed'
const SCOUT_ID = 'vtm-chronicle-scout'
const SETTING = 'xQueue'
const HELPER_DEFAULT = 'http://127.0.0.1:30777'
const HELPER_FALLBACKS = ['http://127.0.0.1:30787', 'http://127.0.0.1:30797', 'http://127.0.0.1:30807']

// ------------------------------------------------------------------ pure helpers

const LINK = /https?:\/\/(?:www\.|mobile\.)?(?:x|twitter|fxtwitter|vxtwitter|fixupx)\.com\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{5,25})/gi

/** Every distinct X post link in some pasted text: [{ id, handle, url }]. */
export function parseXLinks (text) {
  const seen = new Set()
  const out = []
  for (const m of String(text ?? '').matchAll(LINK)) {
    if (seen.has(m[2])) continue
    seen.add(m[2])
    out.push({ id: m[2], handle: m[1], url: `https://x.com/${m[1]}/status/${m[2]}` })
  }
  return out
}

/** The small token X's embed service asks for with a post id (the same sum its own embed code does). */
export function syndicationToken (id) {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '')
}

/** The words, author and date out of X's embed HTML (the oEmbed answer). */
export function parseOembed (html, { authorName = '', authorUrl = '', url = '' } = {}) {
  const doc = new DOMParser().parseFromString(String(html ?? ''), 'text/html')
  const p = doc.querySelector('blockquote p')
  let pics = 0
  if (p) {
    for (const a of [...p.querySelectorAll('a')]) {
      const t = a.textContent.trim()
      if (/^pic\.(twitter|x)\.com\//i.test(t)) { pics++; a.remove() }
    }
    for (const br of [...p.querySelectorAll('br')]) br.replaceWith('\n')
  }
  const links = [...(doc.querySelector('blockquote')?.querySelectorAll(':scope > a') ?? [])]
  const handle = String(authorUrl).replace(/\/+$/, '').split('/').pop() || ''
  return {
    name: authorName || handle,
    handle,
    avatar: '',
    verified: false,
    text: (p?.textContent ?? '').trim(),
    created: links.at(-1)?.textContent?.trim() ?? '',
    likes: null,
    photos: [],
    photoCount: pics,
    video: false,
    quoted: null,
    url,
    via: 'oembed'
  }
}

/** A follower count that fits a post's likes, for an author we know nothing else about. */
export function followersFromLikes (likes) {
  const n = Number(likes)
  if (!Number.isFinite(n) || n <= 0) return 2400
  return Math.round(Math.min(5e6, Math.max(400, n * 35)))
}

/** A box from the AI (fractions or percents of the picture) made safe, or null. */
export function cleanBox (box) {
  if (!box || typeof box !== 'object') return null
  let [x, y, w, h] = ['x', 'y', 'w', 'h'].map(k => Number(box[k]))
  if (![x, y, w, h].every(Number.isFinite)) return null
  if (Math.max(x, y, w, h) > 1.5) [x, y, w, h] = [x, y, w, h].map(v => v / 100)
  x = Math.min(Math.max(x, 0), 1)
  y = Math.min(Math.max(y, 0), 1)
  w = Math.min(w, 1 - x)
  h = Math.min(h, 1 - y)
  return w > 0.05 && h > 0.03 ? { x, y, w, h } : null
}

// ------------------------------------------------------------------ fetching

let helperBase = null

/** Scene Scout's helper on this PC, if it's running (its own address setting first, then its usual ports). */
export async function findHelper () {
  if (helperBase) return helperBase
  let custom = ''
  try { custom = String(game.settings.get(SCOUT_ID, 'helperUrl') ?? '').trim().replace(/\/+$/, '') } catch { /* Scout not installed */ }
  for (const base of [...new Set([custom, HELPER_DEFAULT, ...HELPER_FALLBACKS].filter(Boolean))]) {
    try {
      const res = await fetch(`${base}/health`, { signal: AbortSignal.timeout(1500) })
      const h = await res.json()
      if (h?.ok) { helperBase = base; return base }
    } catch { /* not there */ }
  }
  return null
}

/** X's embed answer straight from the browser (JSONP, so no helper is needed). */
function oembedJsonp (url, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const cb = `nfX${Date.now()}${Math.floor(Math.random() * 1e6)}`
    const script = document.createElement('script')
    let timer = null
    const done = (err, value) => {
      clearTimeout(timer)
      delete window[cb]
      script.remove()
      if (err) reject(err)
      else resolve(value)
    }
    window[cb] = value => done(null, value)
    script.onerror = () => done(new Error('X would not show that post (deleted, private or age-restricted?).'))
    timer = setTimeout(() => done(new Error('X took too long to answer.')), timeout)
    script.src = `https://publish.twitter.com/oembed?omit_script=1&dnt=1&url=${encodeURIComponent(url)}&callback=${cb}`
    document.head.appendChild(script)
  })
}

/** One X post from its link. With the helper: photos (as data: URLs) and the author's picture too. */
export async function fetchXPost (link) {
  let helperError = null
  let base = await findHelper()
  if (base) {
    try {
      const res = await fetch(`${base}/xpost`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: link.url, token: syndicationToken(link.id) }),
        signal: AbortSignal.timeout(45000)
      })
      const body = await res.json().catch(() => ({}))
      if (res.ok && typeof body?.text === 'string') return { ...body, base }
      // An older helper doesn't know /xpost yet: carry on without it.
      if (!/unknown endpoint/i.test(body?.error ?? '')) helperError = new Error(body?.error || `The helper answered ${res.status}.`)
    } catch (err) {
      // It stopped answering: treat it as not running.
      helperBase = null
      base = null
    }
  }
  try {
    const o = await oembedJsonp(link.url)
    return { ...parseOembed(o?.html, { authorName: o?.author_name, authorUrl: o?.author_url, url: link.url }), helper: !!base }
  } catch (err) {
    throw helperError ?? err
  }
}

/** 0.14.2: an X profile (counts, bio, pictures, latest posts) through the helper, or { ok: false, reason }. */
export async function fetchXProfile (handle, count = 12) {
  const base = await findHelper()
  if (!base) return { ok: false, reason: 'needs-helper' }
  try {
    const res = await fetch(`${base}/xprofile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle, count }),
      signal: AbortSignal.timeout(120000)
    })
    const body = await res.json().catch(() => ({}))
    if (/unknown endpoint/i.test(body?.error ?? '')) return { ok: false, reason: 'old-helper' }
    if (!res.ok) return { ok: false, reason: body?.error || `The helper answered ${res.status}.` }
    return body
  } catch (err) {
    return { ok: false, reason: err.message }
  }
}

/** A data: URL as a File, for Foundry's upload. */
export async function dataUrlFile (dataUrl, name) {
  const blob = await (await fetch(dataUrl)).blob()
  const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '')
  return new File([blob], `${name}.${ext}`, { type: blob.type || 'image/jpeg' })
}

/** Cuts a box (fractions) out of a picture; returns a data: URL, or null. */
export async function cropToDataUrl (src, box, { max = 1400, type = 'image/jpeg' } = {}) {
  box = cleanBox(box)
  if (!box) return null
  const res = await fetch(src)
  if (!res.ok) return null
  const bitmap = await createImageBitmap(await res.blob())
  const sx = Math.round(box.x * bitmap.width)
  const sy = Math.round(box.y * bitmap.height)
  const sw = Math.max(1, Math.round(box.w * bitmap.width))
  const sh = Math.max(1, Math.round(box.h * bitmap.height))
  const scale = Math.min(1, max / Math.max(sw, sh))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(sw * scale))
  canvas.height = Math.max(1, Math.round(sh * scale))
  canvas.getContext('2d').drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL(type, 0.9)
}

// ------------------------------------------------------------------ the queue

export function registerXQueueSetting () {
  game.settings.register(MODULE_ID, SETTING, { scope: 'world', config: false, type: Object, default: { items: {}, posted: {} } })
}

function readQueue () {
  const q = game.settings.get(MODULE_ID, SETTING) ?? {}
  return { items: { ...(q.items ?? {}) }, posted: { ...(q.posted ?? {}) } }
}
const writeQueue = q => game.settings.set(MODULE_ID, SETTING, q)

/**
 * The queue's actions for the City accounts window. `deps` are Nightfeed's own:
 * upload(File) → path, roster(), aiReady(), readShot(dataUrl), rewrite({ original, accounts, note }),
 * imageDataUrl(src, max), post({ acc, draft, opts }), pickAccount(roster), planTimes.
 */
export function makeXQueue (deps) {
  const keep = async (dataUrl, name) => {
    if (!dataUrl) return ''
    try { return (await deps.upload(await dataUrlFile(dataUrl, name))) || '' } catch (err) {
      console.warn(`${MODULE_ID} | could not keep a copy of a picture`, err)
      return ''
    }
  }

  const api = {
    /** Whether Scene Scout's helper answers (photos and profile pictures come with links then). */
    async helper () { return !!(await findHelper()) },

    list () {
      const q = readQueue()
      return Object.values(q.items).sort((a, b) => (a.added ?? 0) - (b.added ?? 0))
    },

    /** Adds every X link in `text`. Returns { added, failed: [{ url, error }], dupes }. */
    async addLinks (text, onProgress = null) {
      const links = parseXLinks(text)
      const failed = []
      let added = 0
      let dupes = 0
      for (const [i, link] of links.entries()) {
        onProgress?.(i, links.length)
        const q = readQueue()
        if (Object.values(q.items).some(it => it.tweetId === link.id)) { dupes++; continue }
        try {
          const got = await fetchXPost(link)
          const slugName = `x-${link.id}`
          const photos = []
          for (const [k, ph] of (got.photos ?? []).entries()) {
            const path = (await keep(ph.data, `${slugName}-${k + 1}`)) || ph.src || ''
            if (path) photos.push(path)
          }
          const avatar = (await keep(got.avatarData, `${slugName}-avatar`)) || got.avatar || ''
          // 0.14.1: the video itself, copied from the helper's cache into the world's folder
          let video = null
          if (got.clip?.cache && got.base && deps.uploadVideo) {
            try {
              const res = await fetch(`${got.base}${got.clip.cache}`)
              if (!res.ok) throw new Error(`The helper answered ${res.status}.`)
              const path = await deps.uploadVideo(new File([await res.blob()], `${slugName}.mp4`, { type: 'video/mp4' }))
              if (path) video = { path, secs: Number(got.clip.secs) || 0, aspect: Number(got.clip.aspect) || 0, gif: !!got.clip.gif }
            } catch (err) {
              console.warn(`${MODULE_ID} | could not keep the video of ${link.url}`, err)
            }
          }
          let note = ''
          if (got.via === 'oembed' && got.photoCount) note = got.helper ? 'photos-failed' : 'photos-need-helper'
          if (got.video && !video) note = note || (got.via === 'oembed' ? 'photos-need-helper' : 'video')
          if (q.posted[link.id]) note = note || 'posted-before'
          const item = {
            id: foundry.utils.randomID(),
            kind: 'link',
            tweetId: link.id,
            url: got.url || link.url,
            name: String(got.name ?? '').slice(0, 50),
            handle: String(got.handle ?? link.handle).replace(/^@/, '').slice(0, 30),
            avatar,
            verified: !!got.verified,
            text: String(got.text ?? '').slice(0, 1000),
            draft: String(got.text ?? '').slice(0, 1000),
            photos,
            video,
            likes: Number.isFinite(Number(got.likes)) && got.likes !== null ? Number(got.likes) : null,
            quoted: got.quoted?.text ? got.quoted : null,
            when: String(got.created ?? ''),
            account: 'asis',
            location: '',
            note,
            added: Date.now()
          }
          const latest = readQueue()
          latest.items[item.id] = item
          await writeQueue(latest)
          added++
        } catch (err) {
          console.warn(`${MODULE_ID} | X link ${link.url}`, err)
          failed.push({ url: link.url, error: err.message })
        }
      }
      return { added, failed, dupes, found: links.length }
    },

    /** Adds screenshots (paths already in Foundry's storage). The AI reads each one if it can. */
    async addShots (paths, onProgress = null) {
      let added = 0
      const failed = []
      for (const [i, path] of paths.entries()) {
        onProgress?.(i, paths.length)
        const item = {
          id: foundry.utils.randomID(),
          kind: 'shot',
          shot: path,
          url: '',
          name: '',
          handle: '',
          avatar: '',
          verified: false,
          text: '',
          draft: '',
          photos: [],
          likes: null,
          account: 'auto',
          location: '',
          note: '',
          added: Date.now()
        }
        if (deps.aiReady()) {
          try {
            const read = await deps.readShot(await deps.imageDataUrl(path, 1400))
            Object.assign(item, {
              name: read.name,
              handle: read.handle,
              verified: read.verified,
              text: read.text,
              draft: read.text,
              likes: read.likes,
              when: read.when,
              account: read.handle ? 'asis' : 'auto'
            })
            const stamp = `shot-${item.id}`
            if (read.photo) {
              const cut = await cropToDataUrl(path, read.photo)
              const kept = cut ? await keep(cut, `${stamp}-photo`) : ''
              if (kept) item.photos.push(kept)
            }
            if (read.avatar) {
              const cut = await cropToDataUrl(path, read.avatar, { max: 400 })
              item.avatar = cut ? await keep(cut, `${stamp}-avatar`) : ''
            }
          } catch (err) {
            console.warn(`${MODULE_ID} | reading a screenshot`, err)
            item.note = 'read-failed'
            failed.push({ path, error: err.message })
          }
        } else {
          item.note = 'no-ai'
        }
        const q = readQueue()
        q.items[item.id] = item
        await writeQueue(q)
        added++
      }
      return { added, failed }
    },

    async update (id, patch) {
      const q = readQueue()
      if (!q.items[id]) return null
      q.items[id] = { ...q.items[id], ...patch }
      await writeQueue(q)
      return q.items[id]
    },

    async skip (id) {
      const q = readQueue()
      delete q.items[id]
      await writeQueue(q)
    },

    async clear () {
      const q = readQueue()
      const n = Object.keys(q.items).length
      q.items = {}
      await writeQueue(q)
      return n
    },

    /** The AI rewrites the post in a city account's voice (the item's account, or one it picks). */
    async rewrite (id, { note = '' } = {}) {
      const item = readQueue().items[id]
      if (!item) return null
      const roster = deps.roster().filter(a => a.active !== false)
      const fixed = roster.find(a => a.id === item.account)
      const accounts = fixed ? [fixed] : deps.sample(roster)
      if (!accounts.length) throw new Error('There are no city accounts to post as.')
      const original = [
        `${item.name || 'Someone'}${item.handle ? ` (@${item.handle})` : ''}: ${item.text || '(no words, just the photo)'}`,
        item.quoted?.text ? `Quoting ${item.quoted.name || item.quoted.handle}: ${item.quoted.text}` : '',
        item.video?.path ? '(It is a short video, which will be kept.)' : '',
        item.photos.length ? `(It has ${item.photos.length === 1 ? 'a photo' : `${item.photos.length} photos`}, which will be kept.)` : ''
      ].filter(Boolean).join('\n')
      const got = await deps.rewrite({ original, accounts, note })
      const acc = accounts.find(a => a.handle === got.handle) ?? accounts[0]
      return api.update(id, { account: acc.id, draft: got.text, location: got.location || item.location || '' })
    },

    /**
     * 0.14.2: the real author's X profile onto their Nightfeed profile: follower and following
     * counts, bio, pictures, and their latest posts (on their page only, not the home feed).
     * Once a day per author unless `force`. Returns { ok, count } or { ok: false, reason }.
     */
    async syncProfile (acc, xHandle, { skipId = null, force = false } = {}) {
      if (!xHandle) return { ok: false, reason: 'no-handle' }
      if (!force && Date.now() - (deps.profileSynced(acc.handle) ?? 0) < 24 * 3600 * 1000) return { ok: true, count: 0, fresh: true }
      const got = await fetchXProfile(xHandle, 13)
      if (!got?.ok) return { ok: false, reason: got?.reason || 'unknown' }
      const stamp = `x-${deps.slug(xHandle)}`
      const avatar = (await keep(got.user?.avatarData, `${stamp}-avatar`)) || got.user?.avatar || ''
      const banner = (await keep(got.user?.bannerData, `${stamp}-banner`)) || ''
      const posts = []
      const posted = readQueue().posted
      for (const p of (got.posts ?? []).filter(p => p.id !== skipId && !posted[p.id]).slice(0, 12)) {
        const images = []
        for (const [k, ph] of (p.photos ?? []).entries()) {
          const path = (await keep(ph.data, `${stamp}-${p.id}-${k + 1}`)) || ph.src || ''
          if (path) images.push(path)
        }
        const created = Date.parse(p.created)
        posts.push({ id: p.id, text: String(p.text ?? '').slice(0, 1000), created: Number.isFinite(created) ? created : null, likes: Number(p.likes) || 0, reposts: Number(p.reposts) || 0, images })
      }
      const u = got.user ?? {}
      await deps.applyProfile(acc, {
        name: u.name, handle: u.handle || xHandle, bio: String(u.bio ?? '').slice(0, 200), verified: !!u.verified,
        followers: Number.isFinite(Number(u.followers)) && u.followers !== null ? Number(u.followers) : null,
        following: Number.isFinite(Number(u.following)) && u.following !== null ? Number(u.following) : null,
        avatar, banner
      }, posts)
      return { ok: true, count: posts.length }
    },

    /** Posts it now, or at a random time over the next `hours`. Returns the post's id. */
    async post (id, { later = false, hours = 3 } = {}) {
      let item = readQueue().items[id]
      if (!item) return null
      const roster = deps.roster()
      if (item.account === 'auto') {
        if (deps.aiReady()) item = await api.rewrite(id)
        else item = await api.update(id, { account: deps.pickAccount(roster.filter(a => a.active !== false))?.id ?? 'asis' })
      }
      let acc = item.account !== 'asis' ? roster.find(a => a.id === item.account) : null
      if (!acc) {
        const handle = deps.slug(item.handle) || deps.slug(item.name) || 'someone'
        acc = { id: `x_${handle}`, name: item.name || item.handle || 'Someone', handle, avatar: item.avatar || '', bio: '', verified: !!item.verified, followers: followersFromLikes(item.likes) }
      }
      const text = String(item.draft ?? '').trim()
      const video = item.video?.path ? item.video : null
      if (!text && !item.photos.length && !video) throw new Error('Nothing to post: no words, photo or video.')
      const now = Date.now()
      const at = later ? (deps.planTimes(1, now + 3 * 60 * 1000, now + Math.max(0.25, hours) * 3600 * 1000)[0] ?? now + 3600 * 1000) : now
      const postId = await deps.post({ acc, draft: video
        ? { text, location: item.location, reel: { desc: text.slice(0, 120) || 'a video', video: video.path, secs: video.secs, aspect: video.aspect, loop: video.gif } }
        : { text, images: item.photos, location: item.location }, opts: later ? { created: at, scheduled: true } : {} })
      const q = readQueue()
      delete q.items[id]
      if (item.tweetId) q.posted[item.tweetId] = postId || true
      await writeQueue(q)
      // As the real author: their real profile comes along (counts, bio, latest posts).
      let profile = null
      if (item.account === 'asis' && item.kind === 'link' && item.handle) {
        try { profile = await api.syncProfile(acc, item.handle, { skipId: item.tweetId }) } catch (err) {
          console.warn(`${MODULE_ID} | X profile of @${item.handle}`, err)
          profile = { ok: false, reason: err.message }
        }
      }
      return { postId, profile }
    }
  }
  return api
}
