// Maps Foundry's absolute "/modules/<id>/..." imports onto this repo, and stubs Mind's Theater internals Battle Mode reaches into.
import { pathToFileURL, fileURLToPath } from "node:url";
import path from "node:path";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const STUB = "data:text/javascript,export const overlay={apply(){}};export function faceTheMiddle(){};export const suiteOf=()=>[],addPortrait=()=>{},saveSuite=()=>{},saveDefault=()=>{};";
export async function resolve(spec, ctx, next) {
  if (spec.startsWith("/modules/minds-theater/")) return { url: STUB, shortCircuit: true };
  if (spec.startsWith("/modules/")) return next(pathToFileURL(path.join(ROOT, spec.slice("/modules/".length))).href, ctx);
  return next(spec, ctx);
}
