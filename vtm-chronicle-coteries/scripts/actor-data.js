/**
 * VtM Chronicle Suite — Coteries: live Actor readers
 *
 * Every field here is read directly off the member's own wod5e Actor,
 * never copied or cached on the coterie. Branches on the member's own
 * actor.type (not the group's groupType) — a Coterie can still hold a
 * ghoul, and a Cell's members are the system's own separate "hunter"
 * type — so the group's flavor and a member's mechanical shape are
 * independent axes. Clan isn't a system field: it's the first embedded
 * Item of type "clan" on the actor, matching the system's own lookup in
 * vampire-actor-sheet.js.
 */

export function getClanItem (actor) {
  return actor.items?.find(i => i.type === 'clan') ?? null
}

/** A short type label for a member a viewer only "Knows" about (never their full card) — vampire resolves to their Clan, same as before this module tracked other group types. */
export function getMemberTypeLabel (actor) {
  if (actor.type === 'vampire') return getClanItem(actor)?.name ?? 'Unknown Clan'
  if (actor.type === 'hunter') return 'Hunter'
  if (actor.type === 'ghoul') return 'Ghoul'
  if (actor.type === 'werewolf') return 'Werewolf'
  if (!actor.type) return ''
  return actor.type.charAt(0).toUpperCase() + actor.type.slice(1)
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

function readCommonData (actor) {
  const health = actor.system?.health ?? {}
  const willpower = actor.system?.willpower ?? {}
  const conditions = (actor.items ?? [])
    .filter(i => i.type === 'condition')
    .map(i => ({ id: i.id, name: i.name, img: i.img }))

  return {
    img: actor.img,
    name: actor.name,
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
    }
  }
}

function readVampireExtras (actor) {
  const clan = getClanItem(actor)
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

  return {
    kind: 'vampire',
    clanName: clan?.name ?? null,
    clanImg: clan?.img ?? null,
    generation: actor.system?.headers?.generation ?? null,
    bloodPotency: actor.system?.blood?.potency ?? 0,
    age: actor.system?.bio?.age?.trueage || actor.system?.bio?.age?.apparent || null,
    disciplines: disciplineList,
    availableDisciplines
  }
}

function readHunterExtras (actor) {
  return {
    kind: 'hunter',
    desperation: actor.system?.desperation?.value ?? 0,
    danger: actor.system?.danger?.value ?? 0,
    dangerMax: actor.system?.danger?.max ?? 0,
    edge: actor.system?.selectedEdge || null
  }
}

/** Every member card is built from this — vampires get the existing Clan/Generation/Blood Potency/Discipline treatment, hunters get their Desperation/Danger/Edge, everyone else (mortal, spc, ghoul, werewolf) just gets the generic identity + Health/Willpower/Injuries/Conditions sections, which already work for any actor type. */
export function readMemberData (actor) {
  const common = readCommonData(actor)
  if (actor.type === 'vampire') return { ...common, ...readVampireExtras(actor) }
  if (actor.type === 'hunter') return { ...common, ...readHunterExtras(actor) }
  return { ...common, kind: 'generic', typeLabel: getMemberTypeLabel(actor) }
}
