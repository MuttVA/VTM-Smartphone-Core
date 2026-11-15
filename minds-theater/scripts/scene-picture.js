// The picture of a Scene, as a path for the library: no Foundry in here (see tools/scene-picture-test.mjs).
//
// Foundry 14 keeps a Scene's background on its levels (`scene.levels`); `scene.background` is only a deprecated shortcut that logs a warning and can be empty. Foundry 13 has
// `background.src` on the scene itself. Both are read, from the scene's source data, so no deprecated getter is touched.

/** A path as Foundry writes it: some packs begin theirs with a slash, which is the same file. */
const clean = (src) => (typeof src === "string" ? src.trim().replace(/^\/+/, "") : "");

const asList = (levels) => (Array.isArray(levels) ? levels : levels?.contents ?? (levels?.values ? Array.from(levels.values()) : []));

/**
 * The background of a Scene document, or "" if it has none. In 14: the scene's first (initial) level, else the first level that has a picture. In 13: the scene's own.
 * A video background (webm, mp4) is returned as it is: the library knows videos.
 */
export function scenePicture(scene) {
  const levels = scene?.levels;
  if (levels) {
    const list = asList(levels);
    const first = (scene.initialLevel && levels.get?.(scene.initialLevel)) || list[0];
    const src = clean(first?.background?.src) || clean(list.map((l) => l?.background?.src).find((s) => clean(s)));
    if (src) return src;
  }
  return clean(scene?._source?.background?.src) || clean(scene?._source?.levels?.[0]?.background?.src);
}
