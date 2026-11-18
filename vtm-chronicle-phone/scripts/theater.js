/**
 * Phone 0.28: the phone and Mind's Theater, together.
 *
 *  - Faces: a character's default Theater portrait stands in for their sheet
 *    image everywhere the phone shows a face (portraitOf), and the one they
 *    are wearing on stage right now is used for calls (currentPortraitOf).
 *  - The picture sheet gets a Portraits row (portraitChoices).
 *  - The stage shows what each character's phone is doing (ringing, buzzing,
 *    typing, on a call) as a Theater decoration above their head. Apps say
 *    what an actor's phone is doing with registerActorStatus().
 *  - Camera takes a picture of the stage while the Theater is up
 *    (captureTheater), and a photo can be put on the stage (showOnStage).
 *
 * Everything here is optional: without Mind's Theater it all quietly falls
 * back to the sheet image and the map.
 */

const MODULE_ID = 'vtm-chronicle-phone'
const MT_ID = 'minds-theater'
const MYSTERY = /mystery-man|mystery_man|icons\/svg\//i
const DECO_ID = `${MODULE_ID}.status`
const STATUS_ORDER = ['ringing', 'call', 'typing', 'buzz']

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** The Theater's api when it is installed and on, else null. */
export function theaterApi () {
  const mod = game.modules.get(MT_ID)
  return mod?.active ? (mod.api ?? null) : null
}

function actorFrom (actorOrId) {
  if (!actorOrId) return null
  if (typeof actorOrId === 'string') return game.actors.get(actorOrId) ?? null
  return actorOrId
}

function suiteOf (actor) {
  const raw = actor?.flags?.[MT_ID]?.portraits
  return Array.isArray(raw) ? raw.filter(p => p && typeof p.src === 'string' && p.src) : []
}

function realImg (src) {
  return src && !MYSTERY.test(src) ? src : ''
}

/** "MM:SS" or "H:MM:SS" since `since`. */
function clock (since) {
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

export function installTheater (ChroniclePhone, PhoneView) {
  const P = ChroniclePhone.prototype

  // ================================================================ faces

  /** The face the phone shows for an actor: their default Theater portrait, else their sheet image. */
  P.portraitOf = function (actorOrId) {
    const actor = actorFrom(actorOrId)
    if (!actor) return ''
    if (theaterApi() || game.modules.get(MT_ID)?.active) {
      const wanted = actor.flags?.[MT_ID]?.defaultPortrait
      if (typeof wanted === 'string' && wanted && wanted !== 'portrait') {
        const p = suiteOf(actor).find(x => x.id === wanted)
        if (p?.src) return p.src
      }
    }
    return actor.img || ''
  }

  /** The portrait an actor is wearing on the stage right now (if they are on it, shown), else their default. */
  P.currentPortraitOf = function (actorOrId) {
    const actor = actorFrom(actorOrId)
    if (!actor) return ''
    const api = theaterApi()
    try {
      const live = api?.stage?.get?.({ live: true })
      if (live?.active) {
        const fig = (live.fg ?? []).find(f => f.actorUuid === actor.uuid && f.state !== 'hidden')
        if (fig?.src) return fig.src
      }
    } catch (err) { /* an older Theater: fall back */ }
    return this.portraitOf(actor)
  }

  /** Every portrait an actor has: [{ src, name }]: their own picture first, then the Theater suite. */
  P.portraitChoices = function (actorOrId) {
    const actor = actorFrom(actorOrId)
    if (!actor) return []
    const out = []
    const seen = new Set()
    const add = (src, name) => {
      if (!src || seen.has(src)) return
      seen.add(src)
      out.push({ src, name: name || actor.name })
    }
    add(realImg(actor.img), actor.name)
    if (game.modules.get(MT_ID)?.active) for (const p of suiteOf(actor)) add(p.src, p.name)
    return out
  }

  // ========================================================= stage status

  /**
   * Apps say what an actor's phone is doing: fn(actorId) returns null or
   * { kind: 'ringing' | 'call' | 'typing' | 'buzz', since?, label? }.
   * Call phone.refreshStageStatus() when it changes.
   */
  P.registerActorStatus = function (id, fn) {
    this._actorStatus ??= new Map()
    if (typeof fn === 'function') this._actorStatus.set(id, fn)
    else this._actorStatus.delete(id)
    this.refreshStageStatus()
  }

  /** The most urgent thing an actor's phone is doing, or null. */
  P.actorPhoneStatus = function (actorId) {
    if (!actorId) return null
    const found = []
    for (const fn of this._actorStatus?.values() ?? []) {
      try {
        const s = fn(actorId)
        if (s?.kind) found.push(s)
      } catch (err) { /* one app's bug never hides the rest */ }
    }
    // The phone's own: a buzz in the last few seconds.
    const user = game.users.find(u => !u.isGM && u.character?.id === actorId) ??
      game.users.get(this.heldBy?.(actorId) ?? '')
    const buzz = user?.getFlag?.(MODULE_ID, 'buzz')
    if (buzz?.at && Date.now() - buzz.at < 6000) found.push({ kind: 'buzz', since: buzz.at })
    found.sort((a, b) => STATUS_ORDER.indexOf(a.kind) - STATUS_ORDER.indexOf(b.kind))
    return found[0] ?? null
  }

  /** Redraw the phone badges on the stage (cheap: only touches the badges). */
  P.refreshStageStatus = function () {
    for (const el of document.querySelectorAll('.vtm-mt-phone[data-actor-id]')) paintStatus(this, el)
    const live = [...document.querySelectorAll('.vtm-mt-phone.is-on')].length > 0
    if (live && !this._stageStatusTimer) {
      this._stageStatusTimer = setInterval(() => this.refreshStageStatus(), 1000)
    } else if (!live && this._stageStatusTimer) {
      clearInterval(this._stageStatusTimer)
      this._stageStatusTimer = null
    }
  }

  P._registerStageDecoration = function () {
    const api = theaterApi()
    if (!api?.decorators?.register || this._stageDecoRegistered) return
    if (!game.settings.get(MODULE_ID, 'showPhoneOnStage')) return
    try {
      api.connect?.({ id: MODULE_ID, title: 'Chronicle Phone', apiVersion: 1 })
      api.decorators.register(DECO_ID, {
        slot: 'above',
        order: 20,
        // One badge element per person, kept up to date by refreshStageStatus().
        key: (f) => f.actorUuid ?? '',
        render: (f) => {
          const actorId = f.actorUuid ? (fromUuidSync(f.actorUuid)?.id ?? '') : ''
          if (!actorId) return null
          const el = document.createElement('div')
          el.className = 'vtm-mt-phone'
          el.dataset.actorId = actorId
          paintStatus(this, el)
          return el
        }
      })
      this._stageDecoRegistered = true
    } catch (err) {
      console.warn(`${MODULE_ID} | could not add phone badges to Mind's Theater`, err)
    }
  }

  // ===================================================== camera and stage

  /** True while the Theater is up on this screen. */
  P.theaterVisible = function () {
    return !!document.querySelector('#minds-theater.mt-active')
  }

  /** Put a picture on the Theater stage. GMs do it directly; players ask the GM's screen. */
  P.showOnStage = async function (src, name = '') {
    const api = theaterApi()
    if (!api || !src) return false
    if (game.user.isGM) {
      api.addToStage?.(src, name || 'Photo')
      return true
    }
    if (!game.settings.get(MODULE_ID, 'playersShowOnStage')) {
      ui.notifications.warn("Only the GM can put pictures on the stage in this chronicle.")
      return false
    }
    if (!game.users.activeGM) {
      ui.notifications.warn('No GM is here to put it on the stage.')
      return false
    }
    await game.user.setFlag(MODULE_ID, 'stageRequest', { src, name: name || '', at: Date.now() })
    ui.notifications.info('Sent to the stage.')
    return true
  }

  /** The active GM's screen puts a player's photo on the stage. */
  P._onStageRequest = function (user) {
    if (!game.user.isGM || game.user.id !== game.users.activeGM?.id) return
    const req = user.getFlag(MODULE_ID, 'stageRequest')
    if (!req?.src || Date.now() - (req.at ?? 0) > 60000) return
    if (this._lastStageRequest === `${user.id}:${req.at}`) return
    this._lastStageRequest = `${user.id}:${req.at}`
    const api = theaterApi()
    if (!api?.addToStage) return
    api.addToStage(req.src, req.name || `${user.character?.name ?? user.name}'s photo`)
    ui.notifications.info(`${user.character?.name ?? user.name} put a photo on the stage.`)
  }
}

function paintStatus (phone, el) {
  const s = phone.actorPhoneStatus(el.dataset.actorId)
  const kind = s?.kind ?? ''
  const timer = s?.kind === 'call' && s.since ? clock(s.since) : ''
  const sig = `${kind}|${timer}|${s?.label ?? ''}`
  if (el.dataset.sig === sig) return
  el.dataset.sig = sig
  el.classList.toggle('is-on', !!kind)
  el.dataset.kind = kind
  if (!kind) { el.innerHTML = ''; return }
  const icon = { ringing: 'fa-phone-volume', call: 'fa-phone', typing: 'fa-ellipsis', buzz: 'fa-mobile-screen' }[kind]
  const text = kind === 'call' ? timer : kind === 'typing' ? '' : (s.label ?? '')
  el.innerHTML = `<span class="vtm-mt-phone-pill"><i class="fa-solid ${icon}"></i>${kind === 'typing' ? '<span class="vtm-mt-dots"><i></i><i></i><i></i></span>' : ''}${text ? `<b>${esc(text)}</b>` : ''}</span>`
}

/**
 * A picture of the Theater stage as it is on this screen: the background,
 * then everyone shown on it, with the scene's look and a vignette. Returns
 * a canvas, or null when the Theater isn't up (or a picture can't be read).
 */
export function captureTheater (maxWidth = 1600) {
  const root = document.querySelector('#minds-theater.mt-active')
  if (!root) return null
  const box = root.getBoundingClientRect()
  if (!box.width || !box.height) return null
  const scale = Math.min(1, maxWidth / box.width)
  const out = document.createElement('canvas')
  out.width = Math.round(box.width * scale)
  out.height = Math.round(box.height * scale)
  const ctx = out.getContext('2d')
  ctx.fillStyle = '#050407'
  ctx.fillRect(0, 0, out.width, out.height)
  const toLocal = (r) => ({ x: (r.left - box.left) * scale, y: (r.top - box.top) * scale, w: r.width * scale, h: r.height * scale })

  const drawMedia = (media, { clipEl = null, flip = false, filter = 'none' } = {}) => {
    const ready = media.tagName === 'VIDEO' ? media.readyState >= 2 : (media.complete && media.naturalWidth)
    if (!ready) return
    const nw = media.videoWidth || media.naturalWidth
    const nh = media.videoHeight || media.naturalHeight
    if (!nw || !nh) return
    const r = toLocal(media.getBoundingClientRect())
    if (!r.w || !r.h) return
    const fit = getComputedStyle(media).objectFit
    let dx = r.x; let dy = r.y; let dw = r.w; let dh = r.h
    let sx = 0; let sy = 0; let sw = nw; let sh = nh
    if (fit === 'cover') {
      const k = Math.max(r.w / nw, r.h / nh)
      sw = r.w / k; sh = r.h / k; sx = (nw - sw) / 2; sy = (nh - sh) / 2
    } else if (fit === 'contain') {
      const k = Math.min(r.w / nw, r.h / nh)
      dw = nw * k; dh = nh * k; dx = r.x + (r.w - dw) / 2; dy = r.y + (r.h - dh) / 2
    }
    ctx.save()
    if (clipEl) {
      const c = toLocal(clipEl.getBoundingClientRect())
      ctx.beginPath()
      ctx.rect(c.x, c.y, c.w, c.h)
      ctx.clip()
    }
    ctx.filter = filter && filter !== 'none' ? filter : 'none'
    if (flip) {
      ctx.translate(dx + dw / 2, 0)
      ctx.scale(-1, 1)
      ctx.translate(-(dx + dw / 2), 0)
    }
    ctx.drawImage(media, sx, sy, sw, sh, dx, dy, dw, dh)
    ctx.restore()
  }

  // Background (the newest layer), with the scene's brightness/contrast.
  const bgHost = root.querySelector('.mt-bg')
  const bgFilter = bgHost ? getComputedStyle(bgHost).filter : 'none'
  const layers = [...root.querySelectorAll('.mt-bg-layer')]
  const bg = layers[layers.length - 1]?.querySelector('img, video')
  if (bg) drawMedia(bg, { filter: bgFilter })

  // People, back to front as the page stacks them.
  const people = [...root.querySelectorAll('.mt-actor.mt-shown, .mt-actor.mt-receded')]
  for (const el of people) {
    const media = el.querySelector('.mt-actor-media')
    if (!media) continue
    const cs = getComputedStyle(el)
    const flip = (cs.getPropertyValue('--mt-flip') || '').trim() === '-1'
    const boxed = el.classList.contains('mt-boxed')
    if (boxed) {
      const pic = el.querySelector('.mt-sbox-pic') ?? el
      const p = toLocal(pic.getBoundingClientRect())
      ctx.fillStyle = 'rgba(8,6,10,0.92)'
      ctx.fillRect(p.x, p.y, p.w, p.h)
      drawMedia(media, { clipEl: pic, flip, filter: getComputedStyle(media).filter })
      ctx.strokeStyle = 'rgba(214,180,110,0.65)'
      ctx.lineWidth = Math.max(1, 2 * scale)
      ctx.strokeRect(p.x, p.y, p.w, p.h)
    } else {
      ctx.save()
      ctx.globalAlpha = el.classList.contains('mt-receded') ? 0.55 : 1
      drawMedia(media, { flip, filter: getComputedStyle(media).filter })
      ctx.restore()
    }
  }

  // The room's tint and a soft vignette, so it reads as the scene, not a collage.
  const tint = root.querySelector('.mt-tint')
  if (tint) {
    const tcs = getComputedStyle(tint)
    const opacity = Number(tcs.opacity) || 0
    if (opacity > 0 && tcs.backgroundColor && tcs.backgroundColor !== 'rgba(0, 0, 0, 0)') {
      ctx.save()
      ctx.globalAlpha = opacity
      ctx.globalCompositeOperation = (tcs.mixBlendMode && tcs.mixBlendMode !== 'normal') ? tcs.mixBlendMode : 'source-over'
      ctx.fillStyle = tcs.backgroundColor
      ctx.fillRect(0, 0, out.width, out.height)
      ctx.restore()
    }
  }
  const g = ctx.createRadialGradient(out.width / 2, out.height / 2, Math.min(out.width, out.height) * 0.35, out.width / 2, out.height / 2, Math.max(out.width, out.height) * 0.72)
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(1, 'rgba(0,0,0,0.45)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, out.width, out.height)

  // A picture from another site can't be read back; let the caller fall back to the map.
  try { out.getContext('2d').getImageData(0, 0, 1, 1) } catch (err) { return null }
  return out
}
