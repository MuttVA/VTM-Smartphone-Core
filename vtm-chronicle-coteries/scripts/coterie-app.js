/**
 * VtM Chronicle Suite — Coteries: the directory/dossier window
 *
 * A real Foundry ApplicationV2 window (drag, resize, standard close —
 * "a dedicated application," not a phone-HUD panel like the rest of the
 * suite; this needs real screen space a ~270px phone frame can't give
 * it). Deliberately wired by hand in _onRender (plain querySelector +
 * addEventListener) rather than leaning on ApplicationV2's `actions`
 * dispatch shorthand, to reuse the exact event-wiring style already
 * proven across every other module in this suite this session.
 */

import {
  MODULE_ID,
  GROUP_TYPES,
  getGroupType,
  isCoterieActor,
  getAllCoterieActors,
  createCoterie,
  deleteCoterie,
  addMember,
  removeMember,
  getVisibilityForUser,
  setVisibility,
  getMemberRole,
  setMemberRole
} from './coterie-data.js'
import { readMemberData, getMemberTypeLabel } from './actor-data.js'
import { linkedHaven, havenCard, traitsOf, setDescription, addTrait, removeTrait, adoptOldHaven } from './holdings-link.js'
import { getHealthDollData } from './health-doll.js'
import { getWillpowerEyeData } from './willpower-eye.js'
import {
  REGIONS,
  INJURY_TYPE_PRESETS,
  APPLIES_TO_PRESETS,
  getActiveInjuries,
  getHealedInjuries,
  getInjuredRegionsMap,
  summarizeInjury,
  applyInjury,
  healInjury,
  removeInjury,
  setScar
} from './injury-engine.js'
import {
  getDomain,
  updateDomain,
  setHeat,
  addHavenTrait,
  removeHavenTrait,
  addThreat,
  removeThreat,
  addResource,
  removeResource
} from './domain-data.js'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

const ROLE_OPTIONS = [
  'Leader', 'Face', 'Enforcer', 'Fixer', 'Investigator',
  'Occultist', 'Scout', 'Cleaner', 'Driver', 'Keeper'
]

const THREAT_STATUS_OPTIONS = ['Monitoring', 'Active', 'Resolved']

export class CoterieDirectoryApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-coteries-directory',
    // vtmc-window: the suite's shared glass frame from Chronicle Suite Core (harmless without it).
    classes: ['vtmc-window'],
    tag: 'div',
    window: {
      title: 'vtm-chronicle-coteries.WindowTitle',
      icon: 'fa-solid fa-people-group',
      resizable: true
    },
    position: {
      width: 760,
      height: 580
    }
  }

  static PARTS = {
    body: {
      template: `modules/${MODULE_ID}/templates/coterie-app.hbs`
    }
  }

  /** The currently-selected coterie's Actor id, kept on the instance so it survives a re-render (e.g. after a live update). */
  selectedId = null

  /** Which member cards are expanded, keyed by member Actor UUID — also kept on the instance so it survives a re-render. */
  expandedIds = new Set()

  /**
   * Any Actor update in the world (e.g. a member's Health changing)
   * triggers a full re-render via the updateActor hook, which would
   * otherwise silently reset both scroll panes to the top — jarring for
   * anyone who was scrolled down reading another member's card. Captured
   * here (before the DOM is replaced) and restored in _onRender, the same
   * "preserve what the viewer was doing across a live update" approach
   * already used for the phone suite's own message-thread scroll fix.
   */
  async render (options) {
    if (this.element) {
      this._scrollPositions = {
        list: this.element.querySelector('.vtm-coteries-list-items')?.scrollTop ?? 0,
        detail: this.element.querySelector('.vtm-coteries-detail')?.scrollTop ?? 0
      }
    }
    return super.render(options)
  }

  async _prepareContext (options) {
    const isGM = game.user.isGM
    const allCoteries = getAllCoterieActors()
    const visibleCoteries = isGM
      ? allCoteries
      : allCoteries.filter(c => getVisibilityForUser(c, game.user) !== 'hidden')

    const coteries = visibleCoteries
      .map(c => {
        const visibility = isGM ? 'gm' : getVisibilityForUser(c, game.user)
        const icon = visibility === 'member'
          ? 'fa-solid fa-star'
          : (visibility === 'gm' ? 'fa-solid fa-user-shield' : 'fa-regular fa-circle')
        const typeInfo = GROUP_TYPES[getGroupType(c)]
        return { id: c.id, name: c.name, visibility, icon, isSelected: c.id === this.selectedId, typeIcon: typeInfo.icon, typeLabel: typeInfo.label }
      })
      .sort((a, b) => a.name.localeCompare(b.name))

    let selected = null
    const selectedActor = this.selectedId ? game.actors.get(this.selectedId) : null
    if (selectedActor && isCoterieActor(selectedActor)) {
      const visibility = isGM ? 'gm' : getVisibilityForUser(selectedActor, game.user)
      const memberActors = (selectedActor.system.members ?? [])
        .map(uuid => fromUuidSync(uuid))
        .filter(Boolean)
      const memberCount = memberActors.length
      const typeInfo = GROUP_TYPES[getGroupType(selectedActor)]

      selected = {
        id: selectedActor.id,
        name: selectedActor.name,
        visibility,
        isMember: visibility === 'member',
        isGMView: visibility === 'gm',
        typeLabel: typeInfo.label,
        domainLabels: typeInfo.domainLabels,
        memberNounPlural: typeInfo.memberNounPlural,
        memberCount,
        memberCountLabel: `${memberCount} ${memberCount === 1 ? typeInfo.memberNounPlural.replace(/s$/, '').toLowerCase() : typeInfo.memberNounPlural.toLowerCase()}`
      }

      if (visibility === 'gm' || visibility === 'member') {
        selected.memberCards = memberActors.map(actor => {
          const data = readMemberData(actor)
          const activeInjuries = getActiveInjuries(actor)
          return {
            ...data,
            uuid: actor.uuid,
            isVampire: data.kind === 'vampire',
            isHunter: data.kind === 'hunter',
            role: getMemberRole(selectedActor, actor.uuid),
            isExpanded: this.expandedIds.has(actor.uuid),
            healthDoll: { ...getHealthDollData(data.health), injuredRegions: getInjuredRegionsMap(activeInjuries) },
            willpowerEye: getWillpowerEyeData(data.willpower),
            injuries: activeInjuries.map(summarizeInjury),
            healedInjuries: getHealedInjuries(actor).map(summarizeInjury),
            injuryRegions: REGIONS,
            injuryTypePresets: INJURY_TYPE_PRESETS,
            appliesToPresets: APPLIES_TO_PRESETS
          }
        })
      }

      if (visibility === 'gm') {
        selected.players = game.users
          .filter(u => !u.isGM)
          .map(u => {
            const level = getVisibilityForUser(selectedActor, u)
            return { userId: u.id, name: u.name, isHidden: level === 'hidden', isKnown: level === 'known', isMember: level === 'member' }
          })
      }

      if (visibility === 'member') {
        selected.canRename = isGM || game.settings.get(MODULE_ID, 'allowMemberRename')
      }

      if (visibility === 'gm' || visibility === 'member') {
        selected.domain = getDomain(selectedActor)
        // The coterie's haven in Holdings (the phone's property app) is the Haven, when there is one.
        const linked = linkedHaven(selectedActor.id)
        if (linked) {
          selected.havenLink = havenCard(linked)
          if (linked.havenText || (linked.traits ?? []).length) {
            selected.domain.havenDescription = linked.havenText ?? ''
            selected.domain.havenTraits = traitsOf(linked)
          } else {
            adoptOldHaven(linked, selected.domain).catch(err => console.warn(`${MODULE_ID} | haven move`, err))
          }
        }
      } else {
        // Known (non-member) viewers only ever get the sect, the
        // territory's name (not its full description), and whatever
        // rumor blurb the GM chose to write for outsiders — never the
        // Haven, Heat, Threats, or Resources detail.
        const domain = getDomain(selectedActor)
        selected.knownDomain = {
          sect: domain.sect,
          territoryName: domain.territoryName,
          knownRumors: domain.knownRumors
        }
        selected.knownMembers = memberActors.map(actor => ({
          img: actor.img,
          name: actor.name,
          typeLabel: getMemberTypeLabel(actor)
        }))
      }
    }

    return {
      isGM,
      coteries,
      selected,
      hasCoteries: coteries.length > 0,
      roleOptions: ROLE_OPTIONS,
      threatStatusOptions: THREAT_STATUS_OPTIONS,
      groupTypeOptions: Object.values(GROUP_TYPES)
    }
  }

  async _onRender (context, options) {
    const root = this.element

    if (this._scrollPositions) {
      const listEl = root.querySelector('.vtm-coteries-list-items')
      const detailEl = root.querySelector('.vtm-coteries-detail')
      if (listEl) listEl.scrollTop = this._scrollPositions.list
      if (detailEl) detailEl.scrollTop = this._scrollPositions.detail
    }

    root.querySelectorAll('[data-action="select-coterie"]').forEach(el => {
      el.addEventListener('click', () => {
        this.selectedId = el.dataset.coterieId
        this.render()
      })
    })

    root.querySelector('[data-action="create-coterie"]')?.addEventListener('click', async () => {
      const groupType = root.querySelector('.vtm-coteries-create-type-select')?.value || 'coterie'
      const created = await createCoterie(undefined, groupType)
      if (created) {
        this.selectedId = created.id
        this.render()
      }
    })

    root.querySelector('[data-action="delete-coterie"]')?.addEventListener('click', async (event) => {
      const id = event.currentTarget.dataset.coterieId
      const actor = game.actors.get(id)
      if (!actor) return
      if (!confirm(game.i18n.format(`${MODULE_ID}.ConfirmDeleteCoterie`, { name: actor.name }))) return
      await deleteCoterie(id)
      if (this.selectedId === id) this.selectedId = null
      this.render()
    })

    root.querySelector('[data-action="rename-coterie"]')?.addEventListener('submit', async (event) => {
      event.preventDefault()
      const form = event.currentTarget
      const id = form.dataset.coterieId
      const name = new FormData(form).get('name')?.toString().trim()
      if (!id || !name) return
      await game.actors.get(id)?.update({ name })
      this.render()
    })

    root.querySelectorAll('[data-action="set-visibility"]').forEach(select => {
      select.addEventListener('change', async (event) => {
        const { coterieId, userId } = event.currentTarget.dataset
        await setVisibility(coterieId, userId, event.currentTarget.value)
        this.render()
      })
    })

    root.querySelectorAll('[data-action="open-sheet"]').forEach(el => {
      el.addEventListener('click', (event) => {
        event.stopPropagation()
        fromUuidSync(el.dataset.actorUuid)?.sheet?.render(true)
      })
    })

    root.querySelectorAll('[data-action="remove-member"]').forEach(el => {
      el.addEventListener('click', async (event) => {
        event.stopPropagation()
        await removeMember(this.selectedId, el.dataset.actorUuid)
        this.render()
      })
    })

    root.querySelectorAll('.vtm-coteries-role-input').forEach(el => {
      el.addEventListener('click', (event) => event.stopPropagation())
      el.addEventListener('change', async (event) => {
        event.stopPropagation()
        await setMemberRole(this.selectedId, el.dataset.actorUuid, el.value.trim())
        this.render()
      })
    })

    root.querySelectorAll('[data-action="discipline-inc"], [data-action="discipline-dec"]').forEach(btn => {
      btn.addEventListener('click', async (event) => {
        event.stopPropagation()
        const { actorUuid, disciplineId } = btn.dataset
        const actor = fromUuidSync(actorUuid)
        if (!actor) return
        const current = actor.system?.disciplines?.[disciplineId]?.value ?? 0
        const delta = btn.dataset.action === 'discipline-inc' ? 1 : -1
        const next = Math.max(0, Math.min(5, current + delta))
        await actor.update({ [`system.disciplines.${disciplineId}.value`]: next })
        this.render()
      })
    })

    root.querySelectorAll('.vtm-coteries-add-discipline').forEach(select => {
      select.addEventListener('click', (event) => event.stopPropagation())
      select.addEventListener('change', async (event) => {
        event.stopPropagation()
        const disciplineId = select.value
        if (!disciplineId) return
        const actor = fromUuidSync(select.dataset.actorUuid)
        if (!actor) return
        await actor.update({ [`system.disciplines.${disciplineId}.value`]: 1 })
        this.render()
      })
    })

    root.querySelectorAll('.vtm-coteries-injuries-section').forEach(section => {
      section.addEventListener('click', (event) => event.stopPropagation())
    })

    root.querySelectorAll('[data-action="toggle-add-injury"]').forEach(btn => {
      btn.addEventListener('click', () => {
        root.querySelector(`.vtm-coteries-add-injury-form[data-actor-uuid="${btn.dataset.actorUuid}"]`)?.classList.toggle('hidden')
      })
    })

    root.querySelectorAll('[data-action="cancel-add-injury"]').forEach(btn => {
      btn.addEventListener('click', () => {
        root.querySelector(`.vtm-coteries-add-injury-form[data-actor-uuid="${btn.dataset.actorUuid}"]`)?.classList.add('hidden')
      })
    })

    root.querySelectorAll('.vtm-coteries-injury-type').forEach(select => {
      select.addEventListener('change', () => {
        const form = select.closest('.vtm-coteries-add-injury-form')
        const option = select.selectedOptions[0]
        const regionLabel = form.querySelector('.vtm-coteries-injury-region').selectedOptions[0]?.textContent ?? ''
        const nameInput = form.querySelector('.vtm-coteries-injury-name-input')
        const penaltyInput = form.querySelector('.vtm-coteries-injury-penalty-input')
        if (!nameInput.value.trim() || nameInput.dataset.autofilled === 'true') {
          nameInput.value = option.dataset.label === 'Custom…' ? '' : `${option.dataset.label} ${regionLabel}`
          nameInput.dataset.autofilled = 'true'
        }
        penaltyInput.value = option.dataset.defaultPenalty
      })
    })

    root.querySelectorAll('.vtm-coteries-injury-name-input').forEach(input => {
      input.addEventListener('input', () => { input.dataset.autofilled = 'false' })
    })

    root.querySelectorAll('[data-action="apply-injury"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const actor = fromUuidSync(btn.dataset.actorUuid)
        if (!actor) return
        const form = btn.closest('.vtm-coteries-add-injury-form')
        const region = form.querySelector('.vtm-coteries-injury-region').value
        const name = form.querySelector('.vtm-coteries-injury-name-input').value.trim()
        const penalty = form.querySelector('.vtm-coteries-injury-penalty-input').value
        const appliesToRaw = form.querySelector('.vtm-coteries-injury-applies-input').value
        const alwaysApply = form.querySelector('.vtm-coteries-injury-always-checkbox').checked
        const description = form.querySelector('.vtm-coteries-injury-description-input').value.trim()

        if (!name) {
          ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.InjuryNameRequired`))
          return
        }
        const appliesTo = appliesToRaw.split(/\s+/).map(s => s.trim()).filter(Boolean)
        if (appliesTo.length === 0) appliesTo.push('physical')

        await applyInjury(actor, { region, name, penalty, appliesTo, alwaysApply, description })
        this.render()
      })
    })

    root.querySelectorAll('[data-action="heal-injury"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const actor = fromUuidSync(btn.dataset.actorUuid)
        if (!actor) return
        await healInjury(actor, btn.dataset.itemId)
        if (confirm(game.i18n.localize(`${MODULE_ID}.ConfirmCreateScar`))) {
          const description = prompt(game.i18n.localize(`${MODULE_ID}.ScarDescriptionPrompt`), '') ?? ''
          await setScar(actor, btn.dataset.itemId, description)
        }
        this.render()
      })
    })

    root.querySelectorAll('[data-action="remove-injury"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const actor = fromUuidSync(btn.dataset.actorUuid)
        if (!actor) return
        if (!confirm(game.i18n.localize(`${MODULE_ID}.ConfirmRemoveInjury`))) return
        await removeInjury(actor, btn.dataset.itemId)
        this.render()
      })
    })

    root.querySelectorAll('.vtm-coteries-domain-field').forEach(el => {
      el.addEventListener('change', async () => {
        const linked = el.dataset.field === 'havenDescription' ? linkedHaven(el.dataset.coterieId) : null
        if (linked) await setDescription(linked, el.value)
        else await updateDomain(el.dataset.coterieId, { [el.dataset.field]: el.value })
        this.render()
      })
    })

    root.querySelectorAll('[data-action="heat-inc"], [data-action="heat-dec"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const delta = btn.dataset.action === 'heat-inc' ? 1 : -1
        await setHeat(btn.dataset.coterieId, delta)
        this.render()
      })
    })

    root.querySelectorAll('[data-action="add-haven-trait"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const row = btn.closest('.vtm-coteries-domain-add-row')
        const type = row.querySelector('.vtm-coteries-haven-trait-type').value
        const name = row.querySelector('.vtm-coteries-haven-trait-name').value.trim()
        const dots = parseInt(row.querySelector('.vtm-coteries-haven-trait-dots').value) || 0
        const description = row.querySelector('.vtm-coteries-haven-trait-desc').value.trim()
        if (!name) return
        const linked = linkedHaven(btn.dataset.coterieId)
        if (linked) await addTrait(linked, { type, name, dots, description })
        else await addHavenTrait(btn.dataset.coterieId, { type, name, dots, description })
        this.render()
      })
    })

    root.querySelectorAll('[data-action="remove-haven-trait"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const linked = linkedHaven(btn.dataset.coterieId)
        if (linked) await removeTrait(linked, btn.dataset.entryId)
        else await removeHavenTrait(btn.dataset.coterieId, btn.dataset.entryId)
        this.render()
      })
    })

    root.querySelectorAll('[data-action="add-threat"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const row = btn.closest('.vtm-coteries-domain-add-row')
        const name = row.querySelector('.vtm-coteries-threat-name').value.trim()
        const status = row.querySelector('.vtm-coteries-threat-status-select').value
        const description = row.querySelector('.vtm-coteries-threat-desc').value.trim()
        if (!name) return
        await addThreat(btn.dataset.coterieId, { name, status, description })
        this.render()
      })
    })

    root.querySelectorAll('[data-action="remove-threat"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        await removeThreat(btn.dataset.coterieId, btn.dataset.entryId)
        this.render()
      })
    })

    root.querySelectorAll('[data-action="add-resource"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const row = btn.closest('.vtm-coteries-domain-add-row')
        const name = row.querySelector('.vtm-coteries-resource-name').value.trim()
        const description = row.querySelector('.vtm-coteries-resource-desc').value.trim()
        if (!name) return
        await addResource(btn.dataset.coterieId, { name, description })
        this.render()
      })
    })

    root.querySelectorAll('[data-action="remove-resource"]').forEach(btn => {
      btn.addEventListener('click', async () => {
        await removeResource(btn.dataset.coterieId, btn.dataset.entryId)
        this.render()
      })
    })

    root.querySelectorAll('[data-action="toggle-member"]').forEach(card => {
      card.addEventListener('click', (event) => {
        if (event.target.closest('[data-action="open-sheet"], [data-action="remove-member"], .vtm-coteries-role-input, [data-action="discipline-inc"], [data-action="discipline-dec"], .vtm-coteries-add-discipline, .vtm-coteries-injuries-section')) return
        const uuid = card.dataset.actorUuid
        if (this.expandedIds.has(uuid)) this.expandedIds.delete(uuid)
        else this.expandedIds.add(uuid)
        this.render()
      })
    })

    root.addEventListener('dragover', (event) => event.preventDefault())
    root.addEventListener('drop', (event) => this._onDrop(event))
  }

  /** Drag an Actor from the sidebar onto the window to add them to whichever coterie is currently selected (GM-only — the drop target doesn't otherwise appear for players, but this is a harmless no-op if a non-member somehow drags onto it since addMember only ever adds, never reveals anything). */
  async _onDrop (event) {
    event.preventDefault()
    if (!this.selectedId || !game.user.isGM) return
    let data
    try {
      data = JSON.parse(event.dataTransfer.getData('text/plain'))
    } catch (err) {
      return
    }
    if (data?.type !== 'Actor' || !data.uuid) return
    // No render here: the updateActor hook in coteries.js already refreshes
    // this window (debounced), so a second immediate render only added lag.
    await addMember(this.selectedId, data.uuid)
  }
}
