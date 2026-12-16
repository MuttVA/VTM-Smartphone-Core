// Core 0.9.0: actors kept out of the Chronicle (another chronicle's characters) are invisible to the suite.
const chronicleActors = () => (game.actors?.contents ?? [...(game.actors ?? [])]).filter(a => !a.flags?.['vtm-chronicle-core']?.keptOut)

/**
 * VtM Chronicle Suite — Coteries: data layer
 *
 * A coterie is a real wod5e "group" Actor (system.groupType: "coterie"),
 * tagged with a module flag so this module can tell "a coterie this
 * module manages" apart from any hunter cell or werewolf pack someone
 * creates elsewhere — same document type, same sheet-free storage, no
 * separate JournalEntry store to keep in sync.
 *
 * Membership mirrors wod5e's own group-members.js exactly (an array of
 * member Actor UUIDs on the coterie, a reciprocal system.group id on each
 * member) without its automatic default-ownership bump, since visibility
 * here is managed explicitly per player — see getVisibilityForUser/
 * setVisibility below.
 */

export const MODULE_ID = 'vtm-chronicle-coteries'
const COTERIE_FLAG = 'isCoterieDossier'

/**
 * wod5e's own group Actor natively recognizes groupType "coterie"/"cell"/
 * "pack" (its sheet swaps CSS/behavior per value, falling back to "mortal"
 * styling for anything else) — "organization" rides that fallback on
 * purpose, since this module never uses wod5e's native group sheet anyway.
 * Kept as one table so the directory list, the create picker, and the
 * Domain & Politics relabeling all draw from the same source instead of
 * three separate switch statements drifting apart.
 */
export const GROUP_TYPES = {
  coterie: {
    id: 'coterie',
    label: 'Coterie',
    icon: 'fa-solid fa-people-group',
    memberNounPlural: 'Members',
    domainLabels: {
      section: 'Domain & Politics',
      sect: 'Sect',
      rack: 'Rack',
      haven: 'Haven',
      havenTraits: 'Haven Merits & Flaws',
      heat: 'Masquerade Heat'
    }
  },
  cell: {
    id: 'cell',
    label: 'Cell',
    icon: 'fa-solid fa-crosshairs',
    memberNounPlural: 'Operatives',
    domainLabels: {
      section: 'Cell Operations',
      sect: 'Network',
      rack: 'Hunting Ground',
      haven: 'Safehouse',
      havenTraits: 'Safehouse Merits & Flaws',
      heat: 'Scrutiny'
    }
  },
  pack: {
    id: 'pack',
    label: 'Pack',
    icon: 'fa-solid fa-paw',
    memberNounPlural: 'Packmates',
    domainLabels: {
      section: 'Pack & Territory',
      sect: 'Tribe & Auspices',
      rack: 'Hunting Ground',
      haven: 'Den',
      havenTraits: 'Den Merits & Flaws',
      heat: 'Notice'
    }
  },
  organization: {
    id: 'organization',
    label: 'Organization',
    icon: 'fa-solid fa-building-columns',
    memberNounPlural: 'Members',
    domainLabels: {
      section: 'Organization & Standing',
      sect: 'Affiliation',
      rack: 'Turf',
      haven: 'Headquarters',
      havenTraits: 'HQ Merits & Flaws',
      heat: 'Scrutiny'
    }
  }
}

export function isCoterieActor (actor) {
  return actor?.type === 'group' && actor.getFlag(MODULE_ID, COTERIE_FLAG) === true
}

export function getAllCoterieActors () {
  return chronicleActors().filter(isCoterieActor)
}

/** Falls back to "coterie" for anything not in GROUP_TYPES — including groups created before this module tracked a type at all. */
export function getGroupType (actor) {
  const type = actor?.system?.groupType
  return GROUP_TYPES[type] ? type : 'coterie'
}

/**
 * `groupType` is an optional second argument (default "coterie") so this
 * stays call-compatible with vtm-chronicle-forge's Lore tab, which creates
 * a coterie via `game.coteries.createCoterie(spec.name)` — one positional
 * argument, no awareness of group types.
 */
export async function createCoterie (name, groupType = 'coterie') {
  const type = GROUP_TYPES[groupType] ? groupType : 'coterie'
  return Actor.create({
    name: (name || '').trim() || game.i18n.format(`${MODULE_ID}.NewGroupDefaultName`, { type: GROUP_TYPES[type].label }),
    type: 'group',
    system: { groupType: type },
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    flags: { [MODULE_ID]: { [COTERIE_FLAG]: true } }
  })
}

/** Clears (or reassigns, if the member belongs to another coterie too) every member's reciprocal system.group back-reference before deleting the coterie itself, so nobody's actor is left pointing at a group that no longer exists. */
export async function deleteCoterie (coterieId) {
  const coterie = game.actors.get(coterieId)
  if (!coterie || !isCoterieActor(coterie)) return
  for (const uuid of coterie.system.members ?? []) {
    const member = fromUuidSync(uuid)
    if (member && member.system?.group === coterie.id) {
      const stillIn = getAllCoterieActors().find(c => c.id !== coterie.id && (c.system.members ?? []).includes(uuid))
      await member.update({ 'system.group': stillIn?.id ?? '' })
    }
  }
  const coterieName = coterie.name
  await coterie.delete()
  Hooks.callAll(`${MODULE_ID}.deleted`, coterieId, coterieName)
}

/**
 * An actor can belong to any number of coteries at once — coterie.system.
 * members (an array, one per coterie) is the real source of truth for
 * membership everywhere this module looks. wod5e's own system.group
 * back-reference on the member is single-valued, so it's only ever set
 * as a convenience for wod5e's native sidebar grouping/sheet, and only
 * when it isn't already pointing at some other group — it's never used
 * here to decide whether an actor is "already in a coterie."
 */
export async function addMember (coterieId, actorUuid) {
  const coterie = game.actors.get(coterieId)
  if (!coterie || !isCoterieActor(coterie)) return false
  const member = fromUuidSync(actorUuid)
  if (!member || member.type === 'group') return false

  const members = coterie.system.members ?? []
  if (members.includes(actorUuid)) {
    ui.notifications.warn(game.i18n.format(`${MODULE_ID}.warnings.AlreadyMember`, { name: member.name }))
    return false
  }

  await coterie.update({ 'system.members': [...members, actorUuid] })
  if (!member.system?.group || !game.actors.get(member.system.group)) {
    await member.update({ 'system.group': coterie.id })
  }
  Hooks.callAll(`${MODULE_ID}.memberAdded`, coterie, member)
  return true
}

export async function removeMember (coterieId, actorUuid) {
  const coterie = game.actors.get(coterieId)
  if (!coterie || !isCoterieActor(coterie)) return false
  const members = coterie.system.members ?? []
  if (!members.includes(actorUuid)) return false

  await coterie.update({ 'system.members': members.filter(uuid => uuid !== actorUuid) })
  const member = fromUuidSync(actorUuid)
  if (member && member.system?.group === coterie.id) {
    const stillIn = getAllCoterieActors().find(c => c.id !== coterie.id && (c.system.members ?? []).includes(actorUuid))
    await member.update({ 'system.group': stillIn?.id ?? '' })
  }
  Hooks.callAll(`${MODULE_ID}.memberRemoved`, coterie, member)
  return true
}

// -------------------------------------------------------------- visibility

/**
 * Three states, built directly on Foundry's own per-user Actor ownership
 * rather than a parallel permission system: Hidden = no ownership grant,
 * Known = LIMITED, Member = OWNER. getUserLevel/permission are Foundry's
 * own resolution (handling the default-vs-explicit-grant logic, GM
 * bypass, etc.) rather than this module re-deriving it from the raw
 * ownership object by hand.
 *
 * A "hidden" coterie isn't guaranteed to be literally absent from a
 * player's own game.actors collection at the network layer — this module
 * simply never lists or renders one for a viewer whose resolved level
 * here is "hidden," the same UI-level trust model every other module in
 * this suite already uses for private data (e.g. Contacts' relationship
 * notes) rather than a new, weaker guarantee unique to Coteries.
 */
export function getVisibilityForUser (coterie, user) {
  const level = coterie.getUserLevel(user)
  if (level >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER) return 'member'
  if (level >= CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED) return 'known'
  return 'hidden'
}

const VISIBILITY_LEVELS = {
  hidden: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE,
  known: CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED,
  member: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER
}

export async function setVisibility (coterieId, userId, level) {
  const coterie = game.actors.get(coterieId)
  if (!coterie || !isCoterieActor(coterie)) return
  const value = VISIBILITY_LEVELS[level] ?? VISIBILITY_LEVELS.hidden
  await coterie.update({ [`ownership.${userId}`]: value })
}

// ------------------------------------------------------------ member roles

/**
 * Stored as an array of {uuid, role} pairs rather than an object keyed by
 * actor UUID — a UUID like "Actor.abc123" contains a dot, and Foundry's
 * flag/update paths treat dots as nested-object separators, so using one
 * as an object key under a dotted setFlag path would silently write to
 * the wrong place.
 */
export function getMemberRole (coterie, actorUuid) {
  const roles = coterie.getFlag(MODULE_ID, 'roles') ?? []
  return roles.find(r => r.uuid === actorUuid)?.role ?? ''
}

export async function setMemberRole (coterieId, actorUuid, role) {
  const coterie = game.actors.get(coterieId)
  if (!coterie || !isCoterieActor(coterie)) return
  const roles = (coterie.getFlag(MODULE_ID, 'roles') ?? []).filter(r => r.uuid !== actorUuid)
  if (role) roles.push({ uuid: actorUuid, role })
  await coterie.setFlag(MODULE_ID, 'roles', roles)
}
