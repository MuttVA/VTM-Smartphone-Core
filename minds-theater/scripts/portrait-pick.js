// A small list of an Actor's pictures to choose from, each with a little picture beside its name and a big one that opens to the side when you point at the name. Used from the stage list
// (the right-click menu has the same thing built into it).

import { showPreview, hidePreview } from "./preview.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let open = null;

/**
 * 0.26.0: the quick switch as a grid of pictures (the GM: "make it more efficient"), shared by the right-click menu's Portrait and this list. With more than six there is a search box;
 * the first nine shown carry a number, and pressing that number picks it while the menu is open. Each button is a .mt-ctx-item with data-op/data-value (for the right-click menu's own
 * click handler) and data-i (the choice's place).
 */
export function portraitGridHtml(choices, { op = "portrait" } = {}) {
  const search = choices.length > 6 ? `<input type="search" class="mt-pgrid-search" placeholder="Search ${choices.length} portraits…" data-pgrid-search>` : "";
  return `<div class="mt-pgrid-wrap">${search}<div class="mt-pgrid">${choices
    .map((c, i) => `<button type="button" class="mt-ctx-item ${c.current ? "mt-ctx-on" : ""}" data-op="${op}" data-value="${esc(c.src)}" data-i="${i}" data-name="${esc(String(c.name ?? "").toLowerCase())}" data-preview="${esc(c.src)}" title="${esc(c.name)}${c.current ? " (wearing now)" : ""}"><i class="fa-regular fa-circle"></i><img class="mt-pgrid-img" src="${esc(c.src)}" alt="" loading="lazy"><span>${esc(c.name)}</span></button>`)
    .join("")}</div></div>`;
}

/** The grid's search and number keys (1 to 9, while `container` is on the page). Returns a function that stops the keys. */
export function wirePortraitGrid(container) {
  const all = () => [...container.querySelectorAll(".mt-pgrid [data-i]")];
  const shown = () => all().filter((b) => !b.classList.contains("mt-pgrid-hide"));
  const renumber = () => {
    container.querySelectorAll(".mt-pgrid-n").forEach((n) => n.remove());
    shown().slice(0, 9).forEach((b, k) => b.insertAdjacentHTML("afterbegin", `<b class="mt-pgrid-n">${k + 1}</b>`));
  };
  const search = container.querySelector("[data-pgrid-search]");
  search?.addEventListener("input", () => {
    const q = search.value.trim().toLowerCase();
    for (const b of all()) b.classList.toggle("mt-pgrid-hide", !!q && !b.dataset.name.includes(q));
    renumber();
  });
  search?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); shown()[0]?.click(); }
    if (e.key !== "Escape") e.stopPropagation(); // typing a name is not a shortcut
  });
  const key = (e) => {
    if (!container.isConnected) return stop();
    if (e.target === search || e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
    const b = shown()[Number(e.key) - 1];
    if (!b) return;
    e.preventDefault();
    e.stopPropagation(); // not the macro hotbar's number
    b.click();
  };
  const stop = () => document.removeEventListener("keydown", key, true);
  document.addEventListener("keydown", key, true);
  renumber();
  return stop;
}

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
  el.innerHTML = `<div class="mt-ctx-head">${esc(title)}</div>${choices.length ? portraitGridHtml(choices, { op: "pick" }) : `<div class="mt-ctx-empty">No pictures to choose from.</div>`}`;
  document.body.appendChild(el);
  const stopKeys = wirePortraitGrid(el);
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
      stopKeys();
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
    }
  };
}
