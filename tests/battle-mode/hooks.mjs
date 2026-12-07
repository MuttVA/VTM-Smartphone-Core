// Maps Foundry's absolute "/modules/<id>/..." imports onto this repo, and stubs Mind's Theater internals Battle Mode reaches into.
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const STUB = "data:text/javascript,export const overlay={apply(){}};export function faceTheMiddle(){};export const suiteOf=()=>[],addPortrait=()=>{},saveSuite=()=>{},saveDefault=()=>{};";
// wod5e's own files: record what Battle Mode hands them (globalThis.__wod5e is set by the test).
const WOD5E_STUB = "data:text/javascript,export const _rollItem=(a,i)=>globalThis.__wod5e?.rollItem?.(a,i);export const WOD5eDice=globalThis.__wod5e?.dice;";
export async function resolve(spec, ctx, next) {
  if (spec.startsWith("/systems/wod5e/")) return { url: WOD5E_STUB + "%2F%2F" + encodeURIComponent(spec), shortCircuit: true };
  if (spec.startsWith("/modules/minds-theater/")) return { url: STUB, shortCircuit: true };
  if (spec.startsWith("/modules/")) return next(pathToFileURL(path.join(ROOT, spec.slice("/modules/".length))).href, ctx);
  return next(spec, ctx);
}
