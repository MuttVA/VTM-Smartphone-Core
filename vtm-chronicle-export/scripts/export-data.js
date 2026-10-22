/**
 * VtM Chronicle Suite — Export: the export loop
 *
 * Pure logic, no window. The first version of this called Foundry's own
 * Actor#exportToJSON for each actor, which triggers a browser-style file
 * download per actor. That's fine for one actor from the sidebar, but
 * batching it crashed Foundry — the desktop app opens a native Save-As
 * window per download, and firing a whole batch of those in a row with no
 * chance for the GM to respond to each one piled them up. This version
 * writes the files straight into this world's Data folder instead, via
 * Foundry's own FilePicker upload API — no download, no dialog, no pile-up,
 * and the files land in a real folder on disk, which was the actual point.
 */

export const MODULE_ID = 'vtm-chronicle-export'

/** Folder under this world's Data directory that exported Actor JSON lands in. */
export const EXPORT_FOLDER = 'vtm-chronicle-exports'

let folderReady = null

/** Creates the export folder once; a no-op (via the catch) if it already exists. */
function ensureFolder () {
  return folderReady ??= FilePicker.createDirectory('data', EXPORT_FOLDER).catch(() => {})
}

function slugify (name) {
  return (name ?? 'actor').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'actor'
}

/**
 * The same shape Foundry's own "Export Data" writes: the actor's full
 * source data (via the stable, documented Document#toObject), with the
 * world-specific folder/sort/ownership stripped and an exportSource stamp
 * added so it's traceable later.
 */
function actorExportData (actor) {
  const data = actor.toObject()
  delete data.folder
  delete data.sort
  delete data.ownership
  data.flags = {
    ...data.flags,
    exportSource: {
      world: game.world.id,
      system: game.system.id,
      coreVersion: game.release.version,
      systemVersion: game.system.version
    }
  }
  return data
}

/**
 * Writes each actor's JSON into EXPORT_FOLDER on this world's Data drive.
 * `onProgress(count, total)` fires after each one, success or failure.
 * Returns { done, failed, folder }.
 */
export async function exportActors (actors, onProgress) {
  await ensureFolder()

  let done = 0
  let failed = 0
  for (const actor of actors) {
    try {
      const filename = `fvtt-Actor-${slugify(actor.name)}-${actor.id}.json`
      const json = JSON.stringify(actorExportData(actor), null, 2)
      const file = new File([json], filename, { type: 'application/json' })
      await FilePicker.upload('data', EXPORT_FOLDER, file, {}, { notify: false })
      done++
    } catch (err) {
      console.error(`${MODULE_ID} | Failed to export "${actor.name}"`, err)
      failed++
    }
    onProgress?.(done + failed, actors.length)
  }
  return { done, failed, folder: EXPORT_FOLDER }
}
