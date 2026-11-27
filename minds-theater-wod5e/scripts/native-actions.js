// Native Rouse/Frenzy/Form-change actions. Every Frenzy/Form function here is a real wod5e sheet action, confirmed by reading its full body to touch nothing but
// `this.actor` (plus the `event`/`target` it's handed) — safe to invoke standalone as `fn.call({ actor }, fakeEvent, fakeTarget)`, without a real ApplicationV2 sheet
// behind it. Rouse the Blood has no such native entry point in this wod5e version (the only Rouse call site is automatic, inside _rollItem's own roll callback) — it's
// Battle Mode's own small, local implementation of the real VTM 5e core rule, not a parallel invented mechanic.

const fakeEvent = () => ({ preventDefault() {} });
const fakeTarget = (form) => ({ getAttribute: (k) => (k === "data-form" ? form : null) });

const moduleCache = new Map();
async function loadModule(path) {
  if (moduleCache.has(path)) return moduleCache.get(path);
  try {
    const mod = await import(path);
    moduleCache.set(path, mod);
    return mod;
  } catch (err) {
    console.error(`Mind's Theater — Battle Mode | couldn't load wod5e's ${path}:`, err);
    return null;
  }
}

function openSheetFallback(actor, what) {
  ui.notifications.warn(`Mind's Theater — Battle Mode: couldn't reach wod5e's native ${what} action — opening the sheet instead.`);
  actor?.sheet?.render(true);
}

// There's no native standalone "Rouse the Blood" button in this wod5e version — the only call site for _onRouseCheck is automatic, inside _rollItem's own roll
// callback when a Discipline with a Hunger cost is activated. But _onRouseCheck itself is a real, plain (no bound `this`) function that only reads item.system.
// {level,cost,discipline} and item.name off whatever `item` it's handed — confirmed by reading its full body (rouse.js) — so a voluntary Rouse can go through the
// exact same native dice/chat flow as the sheet's automatic one by handing it a minimal synthetic "item": level 0 (so Blood Potency reroll rules apply exactly as
// they would to a level-1-or-lower power, per potencyToRouse), cost 1 (one Hunger die, the standard voluntary Rouse), no discipline. Same chat card, same Hunger
// gain/reroll handling as the real thing — nothing reimplemented.
const ROUSE_ITEM = { name: "Rouse the Blood", system: { level: 0, cost: 1, discipline: null } };

export async function rouseCheck(actor) {
  if (!actor) return null;
  const mod = await loadModule("/systems/wod5e/system/actor/vtm/scripts/rouse.js");
  if (!mod?._onRouseCheck) return openSheetFallback(actor, "Rouse the Blood");
  return mod._onRouseCheck(actor, ROUSE_ITEM, game.settings.get("core", "rollMode"));
}

export async function resistFrenzy(actor) {
  const mod = await loadModule("/systems/wod5e/system/actor/vtm/scripts/frenzy-roll.js");
  if (!mod?._onFrenzyRoll) return openSheetFallback(actor, "Resist Frenzy");
  return mod._onFrenzyRoll.call({ actor }, fakeEvent());
}

export async function endFrenzyVampire(actor) {
  const mod = await loadModule("/systems/wod5e/system/actor/vtm/scripts/end-frenzy.js");
  if (!mod?._onEndFrenzy) return openSheetFallback(actor, "End Frenzy");
  return mod._onEndFrenzy.call({ actor }, fakeEvent());
}

export async function beginFrenzyWerewolf(actor) {
  const mod = await loadModule("/systems/wod5e/system/actor/wta/scripts/frenzy.js");
  if (!mod?._onBeginFrenzy) return openSheetFallback(actor, "Begin Frenzy");
  return mod._onBeginFrenzy.call({ actor }, fakeEvent(), fakeTarget("crinos"));
}

export async function endFrenzyWerewolf(actor) {
  const mod = await loadModule("/systems/wod5e/system/actor/wta/scripts/frenzy.js");
  if (!mod?._onEndFrenzy) return openSheetFallback(actor, "End Frenzy");
  return mod._onEndFrenzy.call({ actor }, fakeEvent());
}

export async function shiftForm(actor, formName) {
  const mod = await loadModule("/systems/wod5e/system/actor/wta/scripts/forms.js");
  if (!mod?._onShiftForm) return openSheetFallback(actor, "Shift Form");
  return mod._onShiftForm.call({ actor }, fakeEvent(), fakeTarget(formName));
}

const WEREWOLF_FORMS = [
  ["homid", "Homid"],
  ["glabro", "Glabro"],
  ["crinos", "Crinos"],
  ["hispo", "Hispo"],
  ["lupus", "Lupus"]
];

/** The gameline-appropriate list of native actions for the dock's "Actions" picker: [{id, label, active?, onClick}]. Empty for anyone but the owner/GM (same privacy
 * gate as the rest of the dock) and for any game line without a Frenzy/Rouse/Form concept (hunter, mortal). */
export function nativeActionEntries(actor, snap) {
  if (!actor || !snap?.visible) return [];
  if (snap.gameLine === "vampire") {
    const entries = [
      { id: "rouse", label: "Rouse the Blood", onClick: () => rouseCheck(actor) },
      { id: "resist-frenzy", label: "Resist Frenzy", onClick: () => resistFrenzy(actor) }
    ];
    if (snap.frenzy) entries.push({ id: "end-frenzy", label: "End Frenzy", onClick: () => endFrenzyVampire(actor) });
    return entries;
  }
  if (snap.gameLine === "werewolf") {
    const entries = snap.frenzy
      ? [{ id: "end-frenzy", label: "End Frenzy", onClick: () => endFrenzyWerewolf(actor) }]
      : [{ id: "begin-frenzy", label: "Begin Frenzy", onClick: () => beginFrenzyWerewolf(actor) }];
    for (const [form, label] of WEREWOLF_FORMS) {
      entries.push({ id: `form-${form}`, label: `Shift to ${label}`, active: snap.form === form, onClick: () => shiftForm(actor, form) });
    }
    return entries;
  }
  return [];
}
