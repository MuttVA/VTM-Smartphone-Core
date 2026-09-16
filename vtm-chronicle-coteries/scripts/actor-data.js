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

export function readVampireData (actor) {
  const clan = getClanItem(actor)
  const health = actor.system?.health ?? {}
  const willpower = actor.system?.willpower ?? {}
  const disciplines = actor.system?.disciplines ?? {}

  const disciplineList = Object.entries(disciplines)
    .map(([id, d]) => ({ id, name: d?.displayName || d?.label || id, value: d?.value ?? 0 }))
    .filter(d => d.value > 0)
    .sort((a, b) => b.value - a.value)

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
    isHealthImpaired: (health.value ?? 0) <= 0,
    isWillpowerImpaired: (willpower.value ?? 0) <= 0
  }
}
