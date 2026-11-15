// Whatever was dropped, as stage/library entries: a picture from the Library, an actor, token, item or journal picture, a file from Foundry's file browser, or files from the computer
// (those are added to the Library first). Used by the panel and by the portrait suite editor.

import { getLibrary } from "./state.js";
import { entriesFromDropData } from "./cast.js";
import { handleDrop } from "./library.js";

export async function dropEntries(ev, { onProgress, folder = null } = {}) {
  const internal = ev.dataTransfer.getData("application/x-minds-theater");
  if (internal) {
    const ids = JSON.parse(internal).items ?? [];
    return getLibrary().filter((x) => ids.includes(x.id));
  }
  if (!ev.dataTransfer.files?.length) {
    let data = null;
    try {
      data = JSON.parse(ev.dataTransfer.getData("text/plain"));
    } catch {}
    const entries = await entriesFromDropData(data);
    if (entries.length) return entries;
  }
  return (await handleDrop(ev, { onProgress, folder })) ?? [];
}
