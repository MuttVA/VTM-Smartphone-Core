/**
 * VtM Chronicle Suite — Forge: automatic grants
 *
 * Some merits, backgrounds and boons are authored to hand the owner a
 * Discipline dot, a specific named power, or a Unique Power OUTRIGHT (a
 * Thin-Blood merit, a Loresheet-style grant, a homebrew Unique-Ability
 * background...). Such an item carries a `grants` flag; the moment it's
 * embedded on ANY actor's sheet — by Forge's own "give to actor", or by an
 * ordinary drag from a compendium or the items sidebar — this applies it:
 *
 *  - a granted Discipline's dots are raised to AT LEAST the granted amount
 *    (never lowered: something else may justify more) and the Discipline is
 *    made visible;
 *  - a granted power (or Unique Power) is copied onto the actor if it isn't
 *    there already, found the same way the rest of the Forge finds things
 *    (so it prefers the Storyteller's own power compendium); its own
 *    Discipline is then also raised to at least the power's level.
 *
 * Removing the granting item later does NOT take any of this back — by the
 * Storyteller's own choice, since another source might still justify it.
 */

import { MODULE_ID } from './ai.js'
import { findItem, itemData } from './packs.js'

const norm = s => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
const ownedPower = (actor, name) => actor.items.find(i => i.type === 'power' && norm(i.name) === norm(name))

/** Raise a Discipline's dots to at least `dots` (never lowers it), and make sure it shows. */
async function grantDiscipline (actor, { discipline, dots }) {
  const current = actor.system.disciplines?.[discipline]?.value ?? 0
  const updates = { [`system.disciplines.${discipline}.visible`]: true }
  if (dots > current) updates[`system.disciplines.${discipline}.value`] = dots
  if (!actor.system.settings?.enableDisciplines) updates['system.settings.enableDisciplines'] = true
  await actor.update(updates)
}

/** Embed a copy of a named power/Unique Power if the actor doesn't already have it, then align its Discipline's dots. */
async function grantPower (actor, { discipline, name }, sourceItem) {
  if (!ownedPower(actor, name)) {
    const hit = await findItem(name, 'power', discipline ? { discipline } : {})
    if (!hit) {
      ui.notifications?.warn(`${actor.name}: "${sourceItem.name}" is meant to grant the power "${name}", but nothing by that name was found to copy in. Add it by hand.`)
      return
    }
    const data = await itemData(hit)
    if (!data) return
    data.flags = { ...data.flags, [MODULE_ID]: { ...data.flags?.[MODULE_ID], grantedBy: sourceItem.id } }
    await actor.createEmbeddedDocuments('Item', [data])
  }
  const owned = ownedPower(actor, name)
  if (owned?.system?.discipline && owned.system.level) await grantDiscipline(actor, { discipline: owned.system.discipline, dots: owned.system.level })
}

/** Apply everything a `grants` flag promises, onto the actor `sourceItem` was just embedded on. */
export async function applyGrants (actor, grants, sourceItem) {
  for (const d of grants.disciplines ?? []) await grantDiscipline(actor, d)
  for (const p of grants.powers ?? []) await grantPower(actor, p, sourceItem)
  for (const name of grants.uniquePowers ?? []) await grantPower(actor, { name }, sourceItem)
}

/** Registers the world-wide hook: any newly embedded item that carries a `grants` flag applies it to its actor. */
export function registerGrantHook () {
  Hooks.on('createItem', (item, options, userId) => {
    if (game.user.id !== userId) return // only the client that performed the embed applies it, once
    const actor = item.parent
    if (!(actor instanceof Actor)) return
    const grants = item.getFlag(MODULE_ID, 'grants')
    if (!grants) return
    applyGrants(actor, grants, item).catch(err => console.error(`${MODULE_ID} | couldn't apply "${item.name}"'s grants`, err))
  })
}
