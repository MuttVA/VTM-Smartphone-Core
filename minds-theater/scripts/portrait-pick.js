// A small list of an Actor's pictures to choose from, each with a little picture beside its name and a big one that opens to the side when you point at the name. Used from the stage list
// (the right-click menu has the same thing built into it).

import { showPreview, hidePreview } from "./preview.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let open = null;

export function closePortraitPicker() {
  if (!open) return;
  hidePreview();
  open.off();
  open.el.remove();
  open = null;
}

/**
 * Open the list under `anchor`. `choices`: [{ key, name, src, current }]. `onPick(choice)` is called with the one chosen. `title`: the heading.
 */
export function openPortraitPicker({ anchor, choices, onPick, title = "Portrait" }) {
  closePortraitPicker();
  const el = document.createElement("div");
  el.id = "mt-ctx";
  el.className = "mt-portrait-pick";
  el.innerHTML = `<div class="mt-ctx-head">${esc(title)}</div>${choices
    .map((c, i) => `<button type="button" class="mt-ctx-item ${c.current ? "mt-ctx-on" : ""}" data-i="${i}" data-preview="${esc(c.src)}"><i class="${c.current ? "fa-solid fa-check" : "fa-regular fa-circle"}"></i><img class="mt-ctx-thumb" src="${esc(c.src)}" alt=""><span>${esc(c.name)}</span></button>`)
    .join("") || `<div class="mt-ctx-empty">No pictures to choose from.</div>`}`;
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  const m = el.getBoundingClientRect();
  el.style.left = `${Math.max(6, Math.min(r.left, window.innerWidth - m.width - 6))}px`;
  el.style.top = `${r.bottom + 4 + m.height > window.innerHeight - 6 ? Math.max(6, r.top - m.height - 4) : r.bottom + 4}px`;

  el.addEventListener("mouseover", (ev) => {
    const b = ev.target.closest?.("[data-preview]");
    if (b) showPreview(b.dataset.preview, el);
    else hidePreview();
  });
  el.addEventListener("mouseleave", hidePreview);
  el.addEventListener("click", (ev) => {
    const b = ev.target.closest?.("[data-i]");
    if (!b) return;
    const choice = choices[Number(b.dataset.i)];
    closePortraitPicker();
    onPick?.(choice);
  });
  el.addEventListener("contextmenu", (ev) => ev.preventDefault());
  const away = (ev) => {
    if (!el.contains(ev.target)) closePortraitPicker();
  };
  const key = (ev) => {
    if (ev.key === "Escape") closePortraitPicker();
  };
  setTimeout(() => {
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
  });
  open = {
    el,
    off: () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
    }
  };
}
