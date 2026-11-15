// A small, reusable "drag this panel by this handle, remember where it ended up, and let it be locked in place" helper — used by the GM bubble, the player bubble, the
// portrait shelf, and (via a cross-module import, since it has no Mind's Theater-specific logic) Battle Mode's own panels. One client setting holds every panel's saved
// position/lock state, keyed by a short string each caller picks; nothing here is shared with other users or saved with the world.

import { MODULE_ID } from "./state.js";

export function registerDraggableSetting() {
  game.settings.register(MODULE_ID, "uiPositions", { scope: "client", config: false, type: Object, default: {} });
}

function allPositions() {
  return game.settings.get(MODULE_ID, "uiPositions") ?? {};
}

function savePosition(key, patch) {
  const all = { ...allPositions() };
  all[key] = { ...(all[key] ?? {}), ...patch };
  game.settings.set(MODULE_ID, "uiPositions", all);
}

/**
 * Make `panelEl` (expected to be `position: fixed`) draggable by `handleEl`, remembering its position and locked state under `key` (per user, per computer — never shared).
 * `{ defaultX, defaultY, onClick }` — where it starts the very first time, before anything is saved, and an optional callback fired on a plain click (pointerdown+up with no
 * real movement) instead of a drag — the same distinction the GM/player bubbles already needed by hand. Returns `{ isLocked, setLocked }` so the caller can wire its own lock
 * button and reflect the starting state (e.g. a pressed/active class).
 */
export function makeDraggable(panelEl, handleEl, key, { defaultX = null, defaultY = null, onClick = null } = {}) {
  const saved = allPositions()[key] ?? {};
  let locked = !!saved.locked;

  const clampedPlace = (x, y) => {
    const nx = Math.max(0, Math.min(window.innerWidth - panelEl.offsetWidth, x));
    const ny = Math.max(0, Math.min(window.innerHeight - panelEl.offsetHeight, y));
    panelEl.style.left = `${nx}px`;
    panelEl.style.top = `${ny}px`;
    panelEl.style.right = "auto";
    panelEl.style.bottom = "auto";
    panelEl.style.transform = "none"; // overrides a stylesheet's own left:50%/transform:translateX(-50%) centering trick, if it had one
    return { x: nx, y: ny };
  };

  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) clampedPlace(saved.x, saved.y);
  else if (defaultX !== null && defaultY !== null) clampedPlace(defaultX, defaultY);

  // Pointer tracking always runs, locked or not — otherwise a locked panel couldn't tell a click from a drag either, and onClick would never fire. Locked only skips the
  // part that actually moves/saves the panel.
  let drag = null;
  handleEl.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    handleEl.setPointerCapture(ev.pointerId);
    const r = panelEl.getBoundingClientRect();
    drag = { sx: ev.clientX, sy: ev.clientY, x: r.left, y: r.top, moved: false };
    if (!locked) panelEl.classList.add("mt-drag-live");
  });
  handleEl.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    const dx = ev.clientX - drag.sx, dy = ev.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true;
    if (!locked) clampedPlace(drag.x + dx, drag.y + dy);
  });
  const end = () => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    panelEl.classList.remove("mt-drag-live");
    if (moved) {
      if (!locked) {
        const r = panelEl.getBoundingClientRect();
        savePosition(key, { x: r.left, y: r.top });
      }
    } else onClick?.();
  };
  handleEl.addEventListener("pointerup", end);
  handleEl.addEventListener("pointercancel", end);
  window.addEventListener("resize", () => {
    const r = panelEl.getBoundingClientRect();
    clampedPlace(r.left, r.top);
  });

  return {
    isLocked: () => locked,
    setLocked(v) {
      locked = !!v;
      panelEl.classList.toggle("mt-drag-locked", locked);
      savePosition(key, { locked });
    }
  };
}
