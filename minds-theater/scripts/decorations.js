// The decorations other modules put on people on the stage (a health bar above their head, a status row below their feet, hit numbers over them). This is the DOM side: it keeps one little
// container per slot inside the person's element and one item per decoration, and draws an item again only when its key changes. What is registered is extensions.js.

import { SLOTS } from "./extensions.js";

/**
 * Bring a person's decorations up to date. `el` is their `.mt-actor` element, `f` the person, `entries` what extensions.decorators.entries() gives, `ctx` what the decorations are given.
 * Cheap to call on every draw: nothing is touched if no key has changed.
 */
export function applyDecorations(el, f, entries, ctx) {
  const keys = (el._decoKeys ??= new Map());
  const wanted = new Map(entries.map((e) => [e.id, e.slot]));

  // take away what is no longer registered, or has moved to another slot
  for (const node of el.querySelectorAll(":scope > .mt-deco > .mt-deco-item")) {
    if (wanted.has(node.dataset.deco) && node.parentElement.classList.contains(`mt-deco-${wanted.get(node.dataset.deco)}`)) continue;
    keys.delete(node.dataset.deco);
    node.remove();
  }

  for (const e of entries) {
    const slotEl = slotOf(el, e.slot);
    let item = [...slotEl.children].find((n) => n.dataset.deco === e.id);
    const key = e.key(f, ctx);
    if (item && keys.get(e.id) === key) continue;
    const out = e.render(f, ctx);
    if (out === null || out === undefined || out === "") {
      item?.remove();
      keys.set(e.id, key);
      continue;
    }
    if (!item) {
      item = document.createElement("div");
      item.className = "mt-deco-item";
      item.dataset.deco = e.id;
      slotEl.append(item);
    }
    if (typeof out === "string") item.innerHTML = out;
    else item.replaceChildren(out);
    keys.set(e.id, key);
  }

  // keep the order, and drop containers that have nothing in them
  for (const slot of SLOTS) {
    const box = el.querySelector(`:scope > .mt-deco-${slot}`);
    if (!box) continue;
    if (!box.children.length) {
      box.remove();
      continue;
    }
    const want = entries.filter((e) => e.slot === slot).map((e) => e.id);
    const have = [...box.children].map((n) => n.dataset.deco);
    const ordered = want.filter((id) => have.includes(id));
    if (ordered.join("|") !== have.join("|")) for (const id of ordered) box.append([...box.children].find((n) => n.dataset.deco === id));
  }
}

/** Forget what was drawn, so the next call draws everything again (when a decoration's code has been replaced). */
export function resetDecorations(el) {
  el._decoKeys = new Map();
}

function slotOf(el, slot) {
  let box = el.querySelector(`:scope > .mt-deco-${slot}`);
  if (!box) {
    box = document.createElement("div");
    box.className = `mt-deco mt-deco-${slot}`;
    el.append(box);
  }
  return box;
}
