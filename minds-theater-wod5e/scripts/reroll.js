// Willpower reroll. wod5e's own `_onWillpowerReroll` (system/scripts/willpower-reroll.js) is hard-bolted to a chat-log right-click menu and an interactive DialogV2 — not
// callable headlessly — but its nested reroll logic is fully DOM-independent: die metadata (.index, .discarded) lives on the real stored message.rolls[...].terms[...]
// .results objects, not just in rendered HTML, so eligibility and the actual reroll can both be computed and driven without any chat-log DOM. This file replicates that
// logic directly rather than calling the DOM-bound wrapper.

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const SYSTEM_ROLLS_PATH = "/systems/wod5e/system/scripts/system-rolls.js";
let cachedWOD5eDice = null;
async function getWOD5eDice() {
  if (cachedWOD5eDice) return cachedWOD5eDice;
  try {
    const mod = await import(SYSTEM_ROLLS_PATH);
    if (mod.WOD5eDice) cachedWOD5eDice = mod.WOD5eDice;
  } catch (err) {
    console.error("Mind's Theater — Battle Mode | couldn't load wod5e's system-rolls.js:", err);
  }
  return cachedWOD5eDice;
}

const toEntries = (results) => (results ?? []).map((r, i) => ({ index: Number.isInteger(r.index) ? r.index : i, value: r.result, discarded: !!r.discarded }));

/** { basic: [{index,value}], advanced: [{index,value}] } — computed structurally off the stored roll data, never the chat-log DOM. Basic dice (terms[0]) are always
 * reroll-eligible while not already discarded. Advanced/"rage" dice (terms[2]) only exist/qualify for werewolf — Vampire Hunger dice and Hunter dice are never
 * reroll-eligible this way — and are eligible while `value > 2` (the system's own "brutal" cutoff, confirmed by reading its dice-registry) and not already discarded. */
export function eligibleDice(message, actor) {
  const roll = message?.rolls?.[0];
  const basic = toEntries(roll?.terms?.[0]?.results).filter((d) => !d.discarded);
  const gameLine = actor?.system?.gamesystem ?? game.actors.get(message?.speaker?.actor)?.system?.gamesystem;
  const advanced = gameLine === "werewolf" ? toEntries(roll?.terms?.[2]?.results).filter((d) => !d.discarded && d.value > 2) : [];
  return { basic, advanced };
}

/** The actor's own most recent chat message that still has a rerollable die, or null. Scans a bounded recent window (not the whole log) purely for performance — there's
 * no native cap to mirror here, this is just a sane bound. */
export function findRerollableMessage(actor) {
  if (!actor) return null;
  const pool = game.messages.contents.slice(-50).reverse();
  for (const message of pool) {
    if (message.speaker?.actor !== actor.id || !message.rolls?.length) continue;
    const { basic, advanced } = eligibleDice(message, actor);
    if (basic.length || advanced.length) return message;
  }
  return null;
}

let flyout = null;
let flyoutAway = null;

function closeRerollPicker() {
  // Must always run together — see the matching note in overlay.js's closePicker(), same bug, same fix.
  if (flyoutAway) {
    document.removeEventListener("pointerdown", flyoutAway, true);
    flyoutAway = null;
  }
  flyout?.remove();
  flyout = null;
}
export { closeRerollPicker };

function dieChip(entry, kind) {
  return `<button type="button" class="mt-bm-die mt-bm-die-${kind}" data-idx="${entry.index}" data-kind="${kind}">${esc(entry.value)}</button>`;
}

/** A small flyout of the message's eligible dice as toggleable chips (up to 3, matching wod5e's own native cap), confirming into confirmReroll(). */
export function openRerollPicker(anchor, actor, message) {
  closeRerollPicker();
  const { basic, advanced } = eligibleDice(message, actor);
  flyout = document.createElement("div");
  flyout.id = "mt-bm-reroll";
  flyout.innerHTML = `
    <div class="mt-bm-reroll-head">Reroll — pick up to 3</div>
    <div class="mt-bm-reroll-dice">${basic.map((e) => dieChip(e, "basic")).join("")}${advanced.map((e) => dieChip(e, "advanced")).join("")}</div>
    <button type="button" class="mt-bm-reroll-confirm" disabled>Reroll Selected</button>
  `;
  document.body.appendChild(flyout);
  const r = anchor.getBoundingClientRect();
  flyout.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - 220))}px`;
  flyout.style.top = `${Math.min(r.bottom + 6, window.innerHeight - 140)}px`;

  const confirmBtn = flyout.querySelector(".mt-bm-reroll-confirm");
  const selected = () => flyout.querySelectorAll(".mt-bm-die.selected");
  flyout.querySelectorAll(".mt-bm-die").forEach((chip) => {
    chip.addEventListener("click", () => {
      if (!chip.classList.contains("selected") && selected().length >= 3) return;
      chip.classList.toggle("selected");
      confirmBtn.disabled = selected().length === 0;
    });
  });
  confirmBtn.addEventListener("click", async () => {
    const basicIdx = [...flyout.querySelectorAll(".mt-bm-die-basic.selected")].map((c) => Number(c.dataset.idx));
    const advancedIdx = [...flyout.querySelectorAll(".mt-bm-die-advanced.selected")].map((c) => Number(c.dataset.idx));
    closeRerollPicker();
    await confirmReroll(actor, message, basicIdx, advancedIdx);
  });

  setTimeout(() => {
    flyoutAway = (ev) => {
      if (!flyout?.contains(ev.target) && !anchor.contains(ev.target)) closeRerollPicker();
    };
    document.addEventListener("pointerdown", flyoutAway, true);
  });
}

/** Replicates wod5e's own native `rerollDie` core exactly (system/scripts/willpower-reroll.js): mark the chosen originals discarded, roll fresh replacements through the
 * real native dice engine (same Willpower cost, same quick-roll/rollMode handling), concat the new results onto the message's own arrays, update the message in place —
 * no DOM, no dialog, no second chat message. */
export async function confirmReroll(actor, message, selectedBasicIdx, selectedAdvancedIdx) {
  if (!selectedBasicIdx.length && !selectedAdvancedIdx.length) return;
  const WOD5eDice = await getWOD5eDice();
  if (!WOD5eDice) {
    ui.notifications.warn("Mind's Theater — Battle Mode: couldn't reach wod5e's native roll engine — use the chat log's own right-click Willpower Reroll instead.");
    return;
  }
  const messageRolls = message.rolls;
  const roll = messageRolls[0];
  const basicResults = roll.terms?.[0]?.results ?? [];
  const advancedResults = roll.terms?.[2]?.results ?? [];
  const markDiscarded = (results, indices) => {
    for (const idx of indices) {
      const die = results.find((r, i) => (Number.isInteger(r.index) ? r.index : i) === idx);
      if (die) {
        die.discarded = true;
        die.active = false;
      }
    }
  };
  markDiscarded(basicResults, selectedBasicIdx);
  markDiscarded(advancedResults, selectedAdvancedIdx);

  WOD5eDice.Roll({
    basicDice: selectedBasicIdx.length,
    advancedDice: selectedAdvancedIdx.length,
    title: "Willpower Reroll",
    actor,
    willpowerDamage: actor ? 1 : 0,
    quickRoll: true,
    rollMode: game.settings.get("core", "rollMode"),
    selectors: ["willpower-reroll"],
    disableMessageOutput: true,
    system: actor?.system?.gamesystem,
    callback: async (err, reroll) => {
      if (err) {
        console.error("Mind's Theater — Battle Mode | Willpower reroll failed:", err);
        return;
      }
      if (reroll.terms[0]) roll.terms[0].results = basicResults.concat(reroll.terms[0].results);
      if (reroll.terms[2] && roll.terms[2]) roll.terms[2].results = advancedResults.concat(reroll.terms[2].results);
      await message.update({ rolls: messageRolls });
    }
  });
}
