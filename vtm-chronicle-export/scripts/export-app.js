/**
 * VtM Chronicle Suite — Export: the checklist window
 *
 * One small GM-only window: every world Actor in a filterable, checkable
 * list, grouped by folder. Checking boxes and typing in the filter are
 * handled with direct DOM updates rather than a full re-render, so neither
 * loses the search box's cursor nor the other checkboxes' state mid-type.
 */

import { MODULE_ID, exportActors } from './export-data.js'
// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)


const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

/** A human label for an actor's type, read from the system's own declared Actor type labels (never hardcoded), falling back to the raw type string. */
function typeLabel (actor) {
  const key = CONFIG.Actor?.typeLabels?.[actor.type]
  if (key) {
    const label = game.i18n.localize(key)
    if (label && label !== key) return label
  }
  return actor.type.charAt(0).toUpperCase() + actor.type.slice(1)
}

export class ExportApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-export-app',
    // vtmc-window: the suite's shared glass frame from Chronicle Suite Core (harmless without it).
    classes: ['vtmc-window'],
    tag: 'div',
    window: {
      title: `${MODULE_ID}.WindowTitle`,
      icon: 'fa-solid fa-file-export',
      resizable: true
    },
    position: {
      width: 480,
      height: 640
    }
  }

  static PARTS = {
    body: {
      template: `modules/${MODULE_ID}/templates/export-app.hbs`
    }
  }

  checked = new Set()

  async _prepareContext () {
    const actors = chronicleActors()
    const byFolder = new Map()
    for (const actor of actors) {
      const name = actor.folder?.name ?? 'No Folder'
      if (!byFolder.has(name)) byFolder.set(name, [])
      byFolder.get(name).push(actor)
    }

    const folders = [...byFolder.entries()]
      .sort(([a], [b]) => {
        if (a === 'No Folder') return 1
        if (b === 'No Folder') return -1
        return a.localeCompare(b)
      })
      .map(([name, list]) => ({
        name,
        actors: list
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name))
          .map(actor => ({
            id: actor.id,
            name: actor.name,
            img: actor.img || 'icons/svg/mystery-man.svg',
            typeLabel: typeLabel(actor),
            checked: this.checked.has(actor.id)
          }))
      }))

    return {
      folders,
      hasActors: actors.length > 0,
      selectedCount: this.checked.size
    }
  }

  async _onRender () {
    const root = this.element

    const search = root.querySelector('.vtm-export-search')
    const folderBlocks = () => [...root.querySelectorAll('.vtm-export-folder')]
    const rows = () => [...root.querySelectorAll('.vtm-export-row')]

    const applyFilter = () => {
      const q = search.value.trim().toLowerCase()
      for (const block of folderBlocks()) {
        let anyVisible = false
        for (const row of block.querySelectorAll('.vtm-export-row')) {
          const haystack = `${row.dataset.name} ${row.dataset.type} ${row.dataset.folder}`.toLowerCase()
          const match = !q || haystack.includes(q)
          row.style.display = match ? '' : 'none'
          if (match) anyVisible = true
        }
        block.style.display = anyVisible ? '' : 'none'
      }
    }

    const refreshFooter = () => {
      const count = this.checked.size
      root.querySelector('.vtm-export-count').textContent = game.i18n.format(`${MODULE_ID}.SelectedCount`, { count })
      root.querySelector('.vtm-export-go-btn').disabled = count === 0
    }

    search?.addEventListener('input', applyFilter)

    root.querySelectorAll('.vtm-export-check').forEach(cb => {
      cb.addEventListener('change', () => {
        if (cb.checked) this.checked.add(cb.dataset.actorId)
        else this.checked.delete(cb.dataset.actorId)
        refreshFooter()
      })
    })

    root.querySelector('[data-action="select-all"]')?.addEventListener('click', () => {
      for (const row of rows()) {
        if (row.style.display === 'none') continue
        const cb = row.querySelector('.vtm-export-check')
        cb.checked = true
        this.checked.add(cb.dataset.actorId)
      }
      refreshFooter()
    })

    root.querySelector('[data-action="select-none"]')?.addEventListener('click', () => {
      for (const cb of root.querySelectorAll('.vtm-export-check')) cb.checked = false
      this.checked.clear()
      refreshFooter()
    })

    root.querySelector('[data-action="export"]')?.addEventListener('click', async (event) => {
      const btn = event.currentTarget
      const actors = [...this.checked].map(id => game.actors.get(id)).filter(Boolean)
      if (!actors.length) return

      btn.disabled = true
      const originalLabel = btn.innerHTML
      ui.notifications.info(game.i18n.format(`${MODULE_ID}.ExportStarted`, { count: actors.length }))

      const { done, failed, folder } = await exportActors(actors, (n, total) => {
        btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${n} / ${total}`
      })

      btn.innerHTML = originalLabel
      btn.disabled = this.checked.size === 0
      if (failed) ui.notifications.warn(game.i18n.format(`${MODULE_ID}.ExportPartial`, { done, failed, folder }))
      else ui.notifications.info(game.i18n.format(`${MODULE_ID}.ExportDone`, { count: done, folder }))
    })
  }
}
