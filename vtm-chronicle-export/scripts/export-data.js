/**
 * VtM Chronicle Suite — Export: the export loop
 *
 * Pure logic, no window. Calls Foundry's own Actor#exportToJSON for each
 * actor in turn — the same thing the sidebar's right-click "Export Data"
 * calls for a single Actor — staggered so a batch of downloads doesn't trip
 * a browser's "this site is downloading multiple files" block.
 */

export const MODULE_ID = 'vtm-chronicle-export'

const EXPORT_DELAY_MS = 350

/**
 * Exports each actor as Foundry's native Actor JSON (one browser download
 * per actor). `onProgress(count, total)` fires after each one, success or
 * failure. Returns { done, failed }.
 */
export async function exportActors (actors, onProgress) {
  let done = 0
  let failed = 0
  for (const actor of actors) {
    try {
      actor.exportToJSON()
      done++
    } catch (err) {
      console.error(`${MODULE_ID} | Failed to export "${actor.name}"`, err)
      failed++
    }
    onProgress?.(done + failed, actors.length)
    if (done + failed < actors.length) await new Promise(resolve => setTimeout(resolve, EXPORT_DELAY_MS))
  }
  return { done, failed }
}
