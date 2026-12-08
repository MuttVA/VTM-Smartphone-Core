/**
 * Dead Drop: the "From" list. The SPCs used most come first; numbered copies ("Painted-Face Soldier 1"
 * to "10") fold into one entry; a search box finds the rest without scrolling a hundred names.
 */

import { foldGivers, giverUses, baseName, OPEN } from './rules.js'
import { getJobs, getTemplates, possibleGivers, faceOf, actorName } from './store.js'
import { esc, mugshot } from './player-view.js'

const TOP = 6

export function giverChoices () {
  const actors = possibleGivers().map(a => ({ id: a.id, name: a.name }))
  return foldGivers(actors, giverUses(getJobs(), getTemplates()))
}

/** For a folded group: the copy not already on a running job, else the first. */
export function pickFromGroup (ids) {
  const busy = new Set(getJobs().filter(j => OPEN.includes(j.status)).map(j => j.giverActorId))
  return ids.find(id => !busy.has(id)) ?? ids[0]
}

export function pickerHtml (state) {
  const all = giverChoices()
  const q = String(state.giverQ ?? '').trim().toLowerCase()
  const rows = all.map((g, i) => {
    const hidden = q ? !g.name.toLowerCase().includes(q) : (!state.giverAll && i >= TOP)
    return `<button type="button" class="hj-who${hidden ? ' hidden' : ''}" data-giver="${esc(g.key)}" data-name="${esc(g.name.toLowerCase())}" data-rank="${i}">
      ${mugshot({ giverName: g.name, giverActorId: g.ids[0], giverImg: faceOf(g.ids[0]) }, 'is-s')}
      <span class="hj-who-name">${esc(g.name)}</span>
      ${g.many ? `<span class="hj-chip">×${g.ids.length}</span>` : ''}
      ${g.uses ? '<i class="fa-solid fa-star hj-who-star" title="Used before"></i>' : ''}
    </button>`
  }).join('')
  const more = !q && !state.giverAll && all.length > TOP ? `<button type="button" class="hj-link" data-giver-all>Show all ${all.length}</button>` : ''
  return `<div class="hj-picker">
    <input class="hj-giver-q" placeholder="Search ${all.length} characters" value="${esc(state.giverQ ?? '')}" autocomplete="off">
    <div class="hj-who-list">${rows}<button type="button" class="hj-who is-nobody" data-giver=""><span class="hj-mug is-s is-blank">?</span><span class="hj-who-name">Someone not in Actors…</span></button></div>
    ${more}
  </div>`
}

/** Wires the picker. onPick({ actorId, name }) with actorId null for "someone not in Actors". */
export function bindPicker (root, state, { onPick, rerender }) {
  const box = root.querySelector('.hj-picker')
  if (!box) return
  const all = giverChoices()
  const input = box.querySelector('.hj-giver-q')
  // Filter in place, so typing never loses focus.
  input?.addEventListener('input', () => {
    state.giverQ = input.value
    const q = input.value.trim().toLowerCase()
    box.querySelectorAll('.hj-who[data-name]').forEach(b => b.classList.toggle('hidden', q ? !b.dataset.name.includes(q) : (!state.giverAll && Number(b.dataset.rank) >= TOP)))
    box.querySelector('[data-giver-all]')?.classList.toggle('hidden', !!q)
  })
  input?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    box.querySelector('.hj-who[data-name]:not(.hidden)')?.click()
  })
  box.querySelector('[data-giver-all]')?.addEventListener('click', () => { state.giverAll = true; rerender() })
  box.querySelectorAll('[data-giver]').forEach(b => b.addEventListener('click', () => {
    const key = b.dataset.giver
    if (!key) return onPick({ actorId: null, name: '' })
    const g = all.find(x => x.key === key)
    if (!g) return
    const id = g.many ? pickFromGroup(g.ids) : g.ids[0]
    onPick({ actorId: id, name: g.many ? baseName(actorName(id)) : actorName(id) })
  }))
}
