// A big look at a picture, to the side of whatever you are pointing at (a name in a menu, say): hover over a portrait's name and it opens beside the menu so you can tell which one it is.

let box = null;
let current = null;

/** The side of the anchor with room for a picture `width` wide: its right if it fits there, otherwise its left. Pure (see tools/preview-test.mjs). */
export function placeBeside(rect, { width, height }, view, gap = 14) {
  const right = rect.right + gap;
  const fitsRight = right + width <= view.width - 8;
  let left = fitsRight ? right : rect.left - gap - width;
  left = Math.max(8, Math.min(left, view.width - width - 8));
  const mid = (rect.top + rect.bottom) / 2;
  let top = mid - height / 2;
  top = Math.max(8, Math.min(top, view.height - height - 8));
  return { left, top, side: fitsRight ? "right" : "left" };
}

/** Show `src` large beside `anchor` (an element, or a rectangle). */
export function showPreview(src, anchor) {
  if (!src) return hidePreview();
  if (current === src && box) {
    place(anchor);
    return;
  }
  hidePreview();
  current = src;
  box = document.createElement("div");
  box.className = "mt-hover-preview";
  const img = document.createElement("img");
  img.alt = "";
  img.addEventListener("load", () => place(anchor));
  img.src = src;
  box.appendChild(img);
  document.body.appendChild(box);
  place(anchor);
}

function place(anchor) {
  if (!box) return;
  const rect = anchor?.getBoundingClientRect?.() ?? anchor;
  const img = box.firstElementChild;
  // the size it will be drawn at (the style caps it); a picture still loading is given room for the cap
  const maxW = Math.min(520, window.innerWidth * 0.42);
  const maxH = Math.min(window.innerHeight * 0.82, 760);
  const w = img?.naturalWidth ? Math.min(maxW, img.naturalWidth, (img.naturalWidth / img.naturalHeight) * maxH) : maxW;
  const h = img?.naturalWidth ? Math.min(maxH, w * (img.naturalHeight / img.naturalWidth)) : maxH;
  const spot = placeBeside(rect, { width: w, height: h }, { width: window.innerWidth, height: window.innerHeight });
  box.style.left = `${spot.left}px`;
  box.style.top = `${spot.top}px`;
}

export function hidePreview() {
  box?.remove();
  box = null;
  current = null;
}
