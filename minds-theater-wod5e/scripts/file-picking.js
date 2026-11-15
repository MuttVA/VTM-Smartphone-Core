// Shared Foundry file-picking helpers, used by both pool-editor.js (the legacy "Import" media path, preserved as a secondary/compatibility assignment) and
// effect-library.js (the picker's own Import button). Pulled out to its own file so the two don't depend on each other for this — pool-editor.js opens the
// picker modal (effect-library.js) and effect-library.js needs the same file-picking helpers pool-editor.js already had, which would otherwise be a cycle.
//
// Duplicates (not imports) Mind's Theater's own library.js pattern — a real, verified-working FilePicker wrapper for this exact Foundry version, but a trivial
// 6-line wrapper plus a regex; importing library.js directly would pull in its own unrelated top-level imports (its picture-library UI) for no reason. Same
// reasoning already applied elsewhere in this module (effects.js's wasSuccessful, duplicated from vtm-chronicle-combat-fx rather than depended on).

export const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|svg)(\?|$)/i;
export const VIDEO_EXT = /\.(webm|mp4|m4v|ogv)(\?|$)/i;
export const kindOf = (src) => (VIDEO_EXT.test(src) ? "video" : IMAGE_EXT.test(src) ? "image" : null);
export const FP = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;

/** Opens Foundry's own file picker for an image or video, resolving `{src, kind} | null`. Foundry's FilePicker renders as its own floating window elsewhere in
 * the DOM — callers that have a "click outside closes this flyout" listener of their own must suppress it for the duration (see pool-editor.js's pickEffect for
 * the established pattern) or a click into the FilePicker reads as an outside click and yanks the flyout away before a choice can be made. */
export async function pickMediaFile() {
  const path = await new Promise((resolve) => {
    const picker = new (FP())({ type: "imagevideo", callback: (p) => resolve(p) });
    picker.render(true);
  });
  if (!path) return null;
  const kind = kindOf(path);
  if (!kind) {
    ui.notifications.warn("Mind's Theater — Battle Mode: that file doesn't look like an image or video — pick a .webm/.mp4/.png/.webp/etc.");
    return null;
  }
  return { src: path, kind };
}
