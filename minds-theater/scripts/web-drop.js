// Pictures dragged from a web browser: a link (text/uri-list), an <img> dragged out of a page (text/html), or a plain address (text/plain). This only READS what was dropped: the
// HTML is parsed into a detached document and only an image address is taken from it; nothing dropped is ever put into the page.
//
// A web picture is copied into the world's files when the site allows it to be read (most block that, by CORS); otherwise its address is used as it is, after checking it really is
// a picture that loads. If neither works, the GM is told to download the file and drop it (or pick it from Foundry's files). No local path (C:\…, file://) or browser-only blob/data
// address is ever kept, since other players' computers couldn't load it.

import { uploadFiles } from "./library.js";

const OK_SCHEME = /^https?:\/\//i;

/** An image address from a drop, or null. Prefers the link list, then a dragged <img>, then plain text. */
export function imageUrlFromDrop(dt) {
  if (!dt) return null;
  const pick = (u) => {
    const s = String(u ?? "").trim();
    return OK_SCHEME.test(s) ? s : null;
  };
  const list = dt.getData?.("text/uri-list");
  if (list) {
    const first = list.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
    const u = pick(first);
    if (u) return u;
  }
  const html = dt.getData?.("text/html");
  if (html) {
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const img = doc.querySelector("img[src]");
      const u = pick(img?.getAttribute("src"));
      if (u) return u;
    } catch {}
  }
  const text = dt.getData?.("text/plain");
  if (text && !text.trim().startsWith("{")) return pick(text.split(/\s+/)[0]);
  return null;
}

/** Does this address load as a picture (with a sensible size)? Resolves { ok, w, h }. */
function probe(url, timeout = 8000) {
  return new Promise((resolve) => {
    const img = new Image();
    const t = setTimeout(() => resolve({ ok: false }), timeout);
    img.onload = () => {
      clearTimeout(t);
      const ok = img.naturalWidth >= 16 && img.naturalHeight >= 16 && img.naturalWidth <= 16384 && img.naturalHeight <= 16384;
      resolve({ ok, w: img.naturalWidth, h: img.naturalHeight });
    };
    img.onerror = () => {
      clearTimeout(t);
      resolve({ ok: false });
    };
    img.referrerPolicy = "no-referrer";
    img.src = url;
  });
}

const EXT_OF = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

/**
 * A stage/library entry for a web picture: copied into the world's files if the site lets it be read, else used by its address if it loads, else null (and the GM is told why).
 */
export async function entryFromWebImage(url, { folder = null } = {}) {
  if (!url || !OK_SCHEME.test(url)) return null;
  const name = decodeURIComponent(url.split("?")[0].split("/").pop() || "web picture").replace(/\.[a-z0-9]+$/i, "") || "web picture";
  // 1) copy it into the world (needs the site to allow reading it)
  try {
    const res = await fetch(url, { mode: "cors", credentials: "omit", referrerPolicy: "no-referrer" });
    if (res.ok) {
      const blob = await res.blob();
      const ext = EXT_OF[blob.type];
      if (ext && blob.size > 0 && blob.size <= 25 * 1024 * 1024) {
        const safe = name.replace(/[^a-z0-9 _-]+/gi, "").trim().slice(0, 60) || "web-picture";
        const file = new File([blob], `${safe}-${Date.now().toString(36)}.${ext}`, { type: blob.type });
        const [entry] = await uploadFiles([file], { folder });
        if (entry?.src) return { ...entry, name };
      }
    }
  } catch {
    // most sites block reading their pictures from another page (CORS): fall through
  }
  // 2) use its address, if it really loads as a picture (svg is not accepted: it can carry scripts)
  if (/\.svg(\?|$)/i.test(url)) {
    ui.notifications.warn("Mind's Theater: SVG pictures from the web aren't accepted. Download it and drop the file, or pick a Foundry file.");
    return null;
  }
  const p = await probe(url);
  if (p.ok) return { src: url, name, kind: "image" };
  ui.notifications.warn("Mind's Theater: that site doesn't let its picture be used here. Download the picture and drop the file, or choose a Foundry file.");
  return null;
}
