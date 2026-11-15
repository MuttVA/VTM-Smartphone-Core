// The Library's rules, with no Foundry in them:
//   clean names to show (the files and the saved names are not touched), names that are only a file's code, background or person (by the picture's shape, or the GM's choice), and
//   places: a folder whose pictures are versions of one place (day, night, with characters...), shown as one card with a chip per version.

/** Words and marks that say nothing about the picture: shown names leave them out. */
const NOISE = [
  /\b(?:exterior|interior)\s+scene\b/gi, /\bcourtyard\s+scene\b/gi, /\bscene\b/gi,
  /[-–]?\s*\b(?:webp|jpe?g|png|webm|mp4)\b/gi, /\btier\s*\d\+?/gi, /\bfree\s+version\b/gi, /\bHD\b/g, /\(\s*\)/g
];

/** A name to show: "TC_Gothic Cathdral Interior Scene" -> "Gothic Cathdral", "Water Temple Exterior Scene - WEBP" -> "Water Temple". */
export function cleanName(name) {
  let s = String(name ?? "").replace(/_/g, " ");
  s = s.replace(/^\s*TC\b[\s-]*/i, "");
  for (const re of NOISE) s = s.replace(re, " ");
  s = s.replace(/\s+-\s*$/g, "").replace(/^\s*-\s+/, "").replace(/\s{2,}/g, " ").replace(/\s+-\s+-\s+/g, " - ").trim();
  s = s.replace(/[\s,-]+$/g, "").trim();
  return s || String(name ?? "").trim();
}

/** Is a name only a file's code ("1eq0ehukzsnf1", "2789f55745b6c136ff7d7e2db8e7c995", "Bcfc4524 76a9 4659 92e2 804ec69a6fd4")? */
export function isCodeName(name) {
  const s = String(name ?? "").trim();
  if (!s) return true;
  const joined = s.replace(/[\s-]+/g, "");
  if (/^[0-9a-f]{16,}$/i.test(joined)) return true; // a hash or a uuid
  return !/\s/.test(s) && s.length >= 10 && /\d/.test(s) && /[a-z]/i.test(s) && !/[aeiou]{2}/i.test(s.replace(/\d/g, "")) && (s.match(/\d/g) ?? []).length >= 2;
}

/** Background or person: the GM's choice (`role`), else the picture's shape (wider than tall: a background), else null (not known yet). */
export function roleOf(entry) {
  if (entry?.role === "bg" || entry?.role === "person") return entry.role;
  const a = Number(entry?.aspect);
  if (!Number.isFinite(a) || a <= 0) return null;
  return a >= 1.15 ? "bg" : "person";
}

const words = (s) => cleanName(s).split(/\s+/).filter(Boolean);
const key = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The place a folder's pictures are versions of: { name, versions: [{ entry, label, night }] }, or null when it is not one. A place: two or more pictures that are (or may be) backgrounds
 * and whose names begin with the same words (the place's name). A version's label is the rest of its name ("Night", "Character", "No Waterfall Night"), tidied: Day for the plain one.
 */
export function placeOf(entries) {
  const pics = (entries ?? []).filter((e) => roleOf(e) !== "person");
  if (pics.length < 2 || pics.length !== (entries ?? []).length) return null;
  const lists = pics.map((e) => words(e.name));
  let n = 0;
  while (lists.every((l) => l.length > n && key(l[n]) === key(lists[0][n]))) n++;
  if (!n) return null;
  const name = lists[0].slice(0, n).join(" ");
  const anyNight = lists.some((l) => l.slice(n).some((w) => key(w) === "night"));
  const versions = pics.map((entry, i) => {
    const rest = lists[i].slice(n);
    const night = rest.some((w) => key(w) === "night");
    return { entry, night, label: versionLabel(rest, anyNight) };
  });
  return { name, versions };
}

/** "Night Character" -> "Night, with characters"; "" -> "Day" (or "Main" when no version is a night one). */
function versionLabel(rest, anyNight) {
  let ws = rest.filter((w) => !/^(?:-|original|version|v\d+)$/i.test(w));
  // "No Characters" is one thing: the place with nobody in it
  const noChars = ws.some((w, i) => key(w) === "no" && /^characters?$/i.test(ws[i + 1] ?? ""));
  if (noChars) ws = ws.filter((w, i) => !(key(w) === "no" && /^characters?$/i.test(ws[i + 1] ?? "")) && !(/^characters?$/i.test(w) && key(ws[i - 1] ?? "") === "no"));
  const night = ws.some((w) => key(w) === "night");
  const chars = !noChars && ws.some((w) => /^characters?$/i.test(w));
  const others = [...ws.filter((w) => key(w) !== "night" && !/^characters?$/i.test(w) && key(w) !== "day"), ...(noChars ? ["no characters"] : [])];
  const parts = [];
  if (others.length) parts.push(others.join(" "));
  if (night) parts.push("Night");
  else if (!others.length) parts.push(anyNight ? "Day" : "Main");
  if (chars) parts.push("with characters");
  return parts.join(", ").replace(/^(\w)/, (c) => c.toUpperCase());
}

/** The other time of day of a version (its Night twin, or its Day twin): the version whose name is the same but for the word Night. Or null. */
export function twinOf(place, entryId) {
  const me = place?.versions.find((v) => v.entry.id === entryId);
  if (!me) return null;
  const sig = (v) => words(v.entry.name).filter((w) => key(w) !== "night" && key(w) !== "day").map(key).join(" ");
  return place.versions.find((v) => v.entry.id !== entryId && v.night !== me.night && sig(v) === sig(me)) ?? null;
}

/**
 * What a picture is called on its card: its own name tidied, or (when that is only a file's code) the name of an Actor whose picture it is, or "".
 * `actorNames`: Map of picture path -> Actor name.
 */
export function shownName(entry, actorNames = new Map()) {
  if (!isCodeName(entry?.name)) return cleanName(entry.name);
  const a = actorNames.get(normPath(entry?.src));
  return a || "";
}

/** A picture path compared as a path ("minds-theater/Arthur%20New.png" and "minds-theater/Arthur New.png" are the same). */
export function normPath(src) {
  let s = String(src ?? "");
  try {
    s = decodeURIComponent(s);
  } catch { /* not encoded */ }
  return s.replace(/^\/+/, "").replace(/\?.*$/, "").toLowerCase();
}

/** The newest first, each once, at most `max`: the recently used pictures (paths). */
export function pushRecent(list, src, max = 14) {
  const s = String(src ?? "");
  if (!s) return list ?? [];
  return [s, ...(list ?? []).filter((x) => x !== s)].slice(0, max);
}

/** Is it a favourite (the star)? Kept in the entry's tags. */
export const isFav = (entry) => Array.isArray(entry?.tags) && entry.tags.includes("fav");
export const withFav = (entry, on) => ({ ...entry, tags: on ? [...new Set([...(entry.tags ?? []), "fav"])] : (entry.tags ?? []).filter((t) => t !== "fav") });
