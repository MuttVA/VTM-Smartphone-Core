// Backstage: the GM can leave Mind's Theater to prep other battlemaps while players stay looking at the theater.
//
// The stage is hidden on the GM's screen only (overlay.suspend, owner "backstage"): the players keep the theater exactly as it is, and the GM has the map, the sidebar and the tools
// back, to view and build other scenes. The panel still works (what it changes the players see). A pill in a corner says so: "Players see the theater", with Back to the stage, and Peek
// (hold it to see the stage, let go to come back).
//   by itself   viewing a scene other than the one the players are on puts the GM backstage; viewing theirs again brings the stage back
//   on purpose  Step backstage (the panel's header, the pill, a keybinding to set in Configure Controls) stays until it is undone, whatever scene is viewed. Back to the stage while on
//               another scene shows the stage there until the next scene is viewed
// When the theater ends while the GM is backstage, nothing changes for them (the pill goes). GM only.

import { MODULE_ID, getLiveState, isPreview, onStateChange } from "./state.js";
import { overlay } from "./overlay-instance.js";

/**
 * Is the GM backstage now? (pure) `manual`: true (stepped out on purpose), false (chose the stage), null (the scene decides). `viewedId`/`activeId`: the scene on the GM's screen and
 * the players' scene. Only while the theater is live for players, and never in a private preview (that is the GM's own look at the stage).
 */
export function backstageOn({ isGM, manual, viewedId, activeId, live, preview }) {
  if (!isGM || !live || preview) return false;
  if (manual === true || manual === false) return manual;
  return !!(viewedId && activeId && viewedId !== activeId);
}

/** What a newly viewed scene does to the choice: "back to the stage" lasts until the next scene; stepping out on purpose stays. */
export const afterSceneChange = (manual) => (manual === false ? null : manual);

let manual = null;
let on = false;
let peeking = false;
const viewedId = () => globalThis.canvas?.scene?.id ?? game.scenes?.viewed?.id ?? null;
const activeId = () => game.scenes?.active?.id ?? null;

export const isBackstage = () => on;

function decide() {
  return backstageOn({ isGM: !!game.user?.isGM, manual, viewedId: viewedId(), activeId: activeId(), live: !!getLiveState()?.active, preview: isPreview() });
}

/** Put the screen as it should be now. */
export function applyBackstage() {
  const now = decide();
  const changed = now !== on;
  on = now;
  overlay.suspend("backstage", on && !peeking);
  document.body.classList.toggle("mt-backstage", on && !peeking);
  drawPill();
  if (changed) Hooks.callAll("mindsTheaterBackstage", on);
}

/** Step backstage (true) or back to the stage (false); with no value, the other one. */
export function setBackstage(value = !on) {
  manual = !!value;
  peeking = false;
  applyBackstage();
  Hooks.callAll("mindsTheaterBackstage", on); // the panel's button follows
}

function drawPill() {
  let pill = document.getElementById("mt-backstage-pill");
  if (!on) return void pill?.remove();
  if (!pill) {
    pill = document.createElement("div");
    pill.id = "mt-backstage-pill";
    pill.setAttribute("role", "status");
    pill.innerHTML = `<i class="fa-solid fa-masks-theater"></i><span class="mt-bs-text"><b>Backstage</b> · players see the theater</span>
      <button type="button" class="mt-bs-peek" data-peek title="Hold to see the stage as they do; let go to come back"><i class="fa-solid fa-eye"></i> Peek</button>
      <button type="button" class="mt-bs-back" data-back title="Show the stage on your screen again"><i class="fa-solid fa-arrow-right-to-bracket"></i> Back to the stage</button>`;
    document.body.append(pill);
    pill.querySelector("[data-back]").addEventListener("click", () => setBackstage(false));
    const peek = pill.querySelector("[data-peek]");
    const start = (e) => { e.preventDefault(); peeking = true; overlay.suspend("backstage", false); document.body.classList.remove("mt-backstage"); pill.classList.add("peeking"); };
    const stop = () => { if (!peeking) return; peeking = false; pill.classList.remove("peeking"); applyBackstage(); };
    peek.addEventListener("pointerdown", start);
    for (const ev of ["pointerup", "pointerleave", "pointercancel", "blur"]) peek.addEventListener(ev, stop);
  }
}

export function registerBackstage() {
  game.keybindings.register(MODULE_ID, "backstage", {
    name: "Step backstage / back to the stage",
    hint: "Hide the theater on your screen only (the players keep it), to prep scenes; again to bring it back.",
    editable: [],
    restricted: true,
    onDown: () => { if (getLiveState()?.active) setBackstage(); return true; }
  });
  Hooks.on("canvasReady", () => { manual = afterSceneChange(manual); applyBackstage(); });
  Hooks.on("updateScene", (scene, changes) => { if ("active" in (changes ?? {})) applyBackstage(); });
  onStateChange(() => applyBackstage());
  Hooks.once("ready", () => applyBackstage());
}
