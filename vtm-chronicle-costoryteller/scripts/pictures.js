/**
 * VtM Chronicle Suite — Co-Storyteller 1.6.1: pictures of places made by Scene Scout, shown in this window.
 *
 * One small in-memory list for this browser (Scout forgets its pictures on reload too): key -> state.
 * Keys: `card:<cardId>` for Vesper's picture cards, `place:<entryId>` for the Runner's places.
 * state: { status: 'making' | 'ready' | 'failed' | 'setting' | 'set', id, thumb, title, prompt, error, msg }
 */

const SCOUT_ID = 'vtm-chronicle-scout'
const pics = new Map()
const listeners = new Set()

const changed = key => { for (const fn of listeners) { try { fn(key) } catch (err) { console.warn('vtm-chronicle-costoryteller', err) } } }

/** Scene Scout's api when it can make and set pictures (0.17.1+), else null. */
export function scoutPictures () {
  const m = game.modules.get(SCOUT_ID)
  const api = m?.active ? m.api : null
  return api && typeof api.generate === 'function' && typeof api.setScene === 'function' ? api : null
}

export const pictureOf = key => pics.get(key) ?? null
export const onPicture = fn => { listeners.add(fn); return () => listeners.delete(fn) }

/** Start a picture (doesn't wait for it: about a minute). */
export function makePicture (key, { prompt = '', title = '' } = {}) {
  const api = scoutPictures()
  if (!api) throw new Error('Scene Scout 0.17.1 or later must be on to make pictures.')
  const was = pics.get(key)
  if (was?.status === 'making' || was?.status === 'setting') return was
  const state = { status: 'making', prompt, title, id: '', thumb: '', error: '', msg: '' }
  pics.set(key, state)
  changed(key)
  Promise.resolve(api.generate({ prompt, title }))
    .then(c => {
      if (!c?.id) throw new Error('Scout made nothing.')
      Object.assign(state, { status: 'ready', id: c.id, thumb: api.thumbOf?.(c) ?? '' })
    })
    .catch(err => Object.assign(state, { status: 'failed', error: err.message }))
    .finally(() => changed(key))
  return state
}

/** Save the finished picture as the scene through Scout. */
export async function setPictureAsScene (key) {
  const api = scoutPictures()
  const state = pics.get(key)
  if (!api || !state?.id) return
  state.status = 'setting'; state.error = ''
  changed(key)
  try {
    state.msg = await api.setScene(state.id, state.title)
    state.status = 'set'
  } catch (err) {
    state.status = 'ready'; state.error = err.message
  }
  changed(key)
}

/** The picture block for a card or a place: thumbnail, Set as scene, Make another. '' when nothing was asked. */
export function pictureHtml (key, { L, esc }) {
  const p = pics.get(key)
  if (!p) return ''
  const k = esc(key)
  if (p.status === 'making') return `<div class="vtm-cost-pic is-making"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(L('PicMaking'))}</div>`
  if (p.status === 'failed') return `<div class="vtm-cost-pic is-failed"><p class="vtm-cost-error">${esc(p.error)}</p><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-picagain="${k}"><i class="fa-solid fa-rotate"></i> ${esc(L('PicAgain'))}</button></div>`
  const busy = p.status === 'setting'
  return `<div class="vtm-cost-pic is-${p.status}">
    ${p.thumb ? `<img src="${esc(p.thumb)}" alt="${esc(p.title)}" loading="lazy">` : ''}
    ${p.error ? `<p class="vtm-cost-error">${esc(p.error)}</p>` : ''}
    ${p.status === 'set' ? `<p class="vtm-cost-card-result"><i class="fa-solid fa-check"></i> ${esc(p.msg || L('PicSet'))}</p>` : ''}
    <div class="vtm-cost-pic-btns">
      <button type="button" class="vtm-cost-btn vtm-cost-primary" data-picset="${k}" ${busy ? 'disabled' : ''}><i class="fa-solid ${busy ? 'fa-spinner fa-spin' : 'fa-panorama'}"></i> ${esc(L(p.status === 'set' ? 'PicSetAgain' : 'PicSetScene'))}</button>
      <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-picagain="${k}" ${busy ? 'disabled' : ''}><i class="fa-solid fa-rotate"></i> ${esc(L('PicAgain'))}</button>
    </div>
  </div>`
}

/** Wire the picture buttons in a rendered window. on(selector, fn) is the window's own binder. */
export function bindPictures (on) {
  on('[data-picset]', (e, n) => { e.preventDefault(); setPictureAsScene(n.dataset.picset) })
  on('[data-picagain]', (e, n) => {
    e.preventDefault()
    const p = pics.get(n.dataset.picagain)
    if (!p) return
    try { makePicture(n.dataset.picagain, { prompt: p.prompt, title: p.title }) } catch (err) { ui.notifications.error(err.message) }
  })
}
