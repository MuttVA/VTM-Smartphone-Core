// Library selection: tick pictures (the tick box, Shift-click for a range, Ctrl/Cmd/Shift-click on the picture itself), Select all, Clear, Move and Delete. Only pictures in view can be
// selected. This is the DOM side only: the panel gives the selected ids (a Set it keeps between draws) and what to do to move or delete them.

/** Wire the selection controls inside `root`. `sel` is the panel's Set of selected Library ids; `onMove(ids)` asks where to move them, `onDelete(ids)` asks to remove them. */
export function wireSelection(root, sel, onMove, onDelete) {
  const cards = [...root.querySelectorAll(".mt-lcard")];
  const order = cards.map((c) => c.dataset.id);
  for (const id of [...sel]) if (!order.includes(id)) sel.delete(id);
  const bar = root.querySelector("[data-selbar]");
  const paint = () => {
    for (const c of cards) {
      const on = sel.has(c.dataset.id);
      c.classList.toggle("mt-selected", on);
      c.querySelector(".mt-sel")?.setAttribute("aria-pressed", String(on));
    }
    if (bar) {
      bar.hidden = !sel.size;
      bar.querySelector(".mt-selcount").textContent = `${sel.size} selected`;
    }
  };
  let last = null;
  const pick = (id, ev) => {
    if (ev.shiftKey && last && last !== id && order.includes(last)) {
      const [a, b] = [order.indexOf(last), order.indexOf(id)].sort((x, y) => x - y);
      for (const x of order.slice(a, b + 1)) sel.add(x);
    } else if (sel.has(id)) sel.delete(id);
    else sel.add(id);
    last = id;
    paint();
  };
  root.querySelectorAll("[data-sel]").forEach((b) => b.addEventListener("click", (ev) => { ev.stopPropagation(); pick(b.dataset.sel, ev); }));
  // Ctrl/Cmd/Shift-click on the picture itself selects it instead of opening it
  root.querySelectorAll(".mt-lcard-media").forEach((m) => m.addEventListener("click", (ev) => {
    if (!(ev.ctrlKey || ev.metaKey || ev.shiftKey)) return;
    ev.stopPropagation();
    ev.preventDefault();
    pick(m.closest(".mt-lcard").dataset.id, ev);
  }, true));
  root.querySelector("[data-selall]")?.addEventListener("click", () => { order.forEach((id) => sel.add(id)); paint(); });
  root.querySelector("[data-selclear]")?.addEventListener("click", () => { sel.clear(); paint(); });
  root.querySelector("[data-selmove]")?.addEventListener("click", () => onMove([...sel]));
  root.querySelector("[data-seldelete]")?.addEventListener("click", () => onDelete([...sel]));
  paint();
}

/** The ids a drag of this card carries: the whole selection if the card is in it (and there is more than one), else just the card. */
export const dragIds = (id, sel) => (sel?.has(id) && sel.size > 1 ? [...sel] : [id]);
