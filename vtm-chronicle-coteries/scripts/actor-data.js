/**
 * VtM Chronicle Suite — Coteries: live Actor readers
 *
 * Every field here is read directly off the member's own wod5e Actor,
 * never copied or cached on the coterie — see the plan's confirmed
 * field-path table. Clan isn't a system field: it's the first embedded
 * Item of type "clan" on the actor, matching the system's own lookup in
 * vampire-actor-sheet.js.
 */

export function getClanItem (actor) {
  return actor.items?.find(i => i.type === 'clan') ?? null
}

/**
 * A world-custom Discipline's id is an 8-character foundry.utils.randomID
 * (see wod5e's storyteller-menu.js), which is what falls through here if
 * its display name genuinely can't be resolved — e.g. it was added or
 * renamed via the Storyteller Settings menu after this Foundry session's
 * `ready` hook already fired, since that's the only time wod5e's
 * Disciplines class loads the current labels from game settings. A world
 * reload (F5) picks up the rename; this just avoids ever showing that raw
 * internal id to a player in the meantime.
 */
function fallbackDisciplineName (id) {
  if (/^[a-z]+$/.test(id)) return id.charAt(0).toUpperCase() + id.slice(1)
  return 'Custom Discipline'
}

export function readVampireData (actor) {
  const clan = getClanItem(actor)
  const health = actor.system?.health ?? {}
  const willpower = actor.system?.willpower ?? {}
  const disciplines = actor.system?.disciplines ?? {}

  // wod5e's own derived data already lists every registered Discipline on
  // every vampire actor (with value 0 for ones they don't have) — reused
  // here for the GM's "add a Discipline" picker instead of duplicating
  // that registry lookup.
  const disciplineEntries = Object.entries(disciplines)
    .map(([id, d]) => ({ id, name: d?.displayName || d?.label || d?.rename || fallbackDisciplineName(id), value: d?.value ?? 0 }))

  const disciplineList = disciplineEntries
    .filter(d => d.value > 0)
    .sort((a, b) => b.value - a.value)

  const availableDisciplines = disciplineEntries
    .filter(d => d.value === 0)
    .sort((a, b) => a.name.localeCompare(b.name))

  const conditions = (actor.items ?? [])
    .filter(i => i.type === 'condition')
    .map(i => ({ id: i.id, name: i.name, img: i.img }))

  return {
    img: actor.img,
    name: actor.name,
    clanName: clan?.name ?? null,
    clanImg: clan?.img ?? null,
    generation: actor.system?.headers?.generation ?? null,
    bloodPotency: actor.system?.blood?.potency ?? 0,
    age: actor.system?.bio?.age?.trueage || actor.system?.bio?.age?.apparent || null,
    disciplines: disciplineList,
    availableDisciplines,
    conditions,
    health: {
      max: health.max ?? 0,
      superficial: health.superficial ?? 0,
      aggravated: health.aggravated ?? 0,
      value: health.value ?? 0
    },
    willpower: {
      max: willpower.max ?? 0,
      superficial: willpower.superficial ?? 0,
      aggravated: willpower.aggravated ?? 0,
      value: willpower.value ?? 0
    },
    isWillpowerImpaired: (willpower.value ?? 0) <= 0
  }
}
