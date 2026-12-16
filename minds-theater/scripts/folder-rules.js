// The Scenes tab's folders, with no Foundry in them (tests/minds-theater-folders-test.mjs).
//
// One folder tree for everything: a folder is its path ("Downtown & Fremont Street / Casinos"). A Foundry scene lives in the Foundry Scene folder with that path, a Library backdrop in
// the Library folder with that path, and the Scenes tab shows both in the same section. Either half is made when something is first put there.
//
// The chronicle's master folders (the "master structure") come first, in their own order, then any other top-level folder by name. For Las Vegas by Night they are the fifteen
// below; each has words Scene Scout uses to guess where a new picture belongs ("Fremont at 3 AM" goes to Downtown & Fremont Street).

/** Las Vegas by Night's master folders, in order. A word starting with "~" is a weak hint (it counts half), for words that fit more than one part of town. */
export const VEGAS_MASTER = [
  {
    name: "The Strip & Resort Corridor",
    words: ["strip", "las vegas boulevard", "las vegas blvd", "the boulevard", "resort", "bellagio", "caesars", "caesars palace", "venetian", "palazzo", "wynn", "encore", "aria", "cosmopolitan", "mgm", "mgm grand", "luxor",
      "excalibur", "mandalay", "mandalay bay", "paris", "eiffel", "flamingo hotel", "linq", "high roller", "sphere", "stratosphere", "strat", "sahara", "fountains", "mirage", "treasure island", "resorts world",
      "fontainebleau", "tropicana", "planet hollywood", "new york new york", "park mgm", "allegiant stadium", "t-mobile arena", "convention center", "showgirl", "~casino", "~casino floor", "~high roller suite", "~penthouse", "~neon"]
  },
  {
    name: "Downtown & Fremont Street",
    words: ["downtown", "fremont", "fremont street", "fremont east", "golden nugget", "binion", "binions", "el cortez", "four queens", "the plaza", "plaza hotel", "golden gate", "circa", "downtown grand", "container park",
      "neonopolis", "slotzilla", "vegas vic", "vegas vickie", "fremont street experience", "neon museum", "neon boneyard", "boneyard", "mob museum", "city hall", "courthouse", "~old vegas", "~vintage casino", "~glitter gulch"]
  },
  {
    name: "Arts District & Gateway District",
    words: ["arts district", "18b", "main street", "charleston boulevard", "antique", "antique row", "gateway", "gateway district", "brewery", "mural", "gallery", "first friday", "~art", "~artist", "~studio", "~vintage shop", "~tattoo"]
  },
  {
    name: "Historic Westside",
    words: ["westside", "west side", "historic westside", "moulin rouge", "jackson avenue", "f street", "~church", "~barbershop", "~jazz"]
  },
  {
    name: "Chinatown & Spring Mountain Corridor",
    words: ["chinatown", "spring mountain", "spring mountain road", "asian", "karaoke", "dim sum", "noodle", "pho", "ramen", "korean", "koreatown", "boba", "~night market", "~massage parlor", "~mahjong"]
  },
  {
    name: "Paradise, Winchester & Central Valley",
    words: ["paradise", "winchester", "central valley", "unlv", "university", "campus", "maryland parkway", "airport", "harry reid", "mccarran", "hard rock", "virgin hotel", "palms", "rio", "orleans", "gold coast",
      "flamingo road", "tropicana avenue", "~college", "~dorm", "~frat"]
  },
  {
    name: "East Valley — Sunrise Manor, Whitney & Boulder Highway",
    words: ["east valley", "east las vegas", "east side", "sunrise manor", "whitney", "boulder highway", "sam's town", "sams town", "boulder station", "frenchman mountain", "~trailer park", "~trailer", "~pawn shop",
      "~motel", "~dive bar", "~weekly motel", "~meth"]
  },
  {
    name: "West Valley — Summerlin & Spring Valley",
    words: ["west valley", "summerlin", "spring valley", "downtown summerlin", "red rock casino", "red rock resort", "rampart", "~suburb", "~suburban", "~gated community", "~cul-de-sac", "~golf", "~golf course",
      "~country club", "~mansion"]
  },
  {
    name: "Southwest — Enterprise & Southern Highlands",
    words: ["southwest", "enterprise", "southern highlands", "m resort", "silverton", "south point", "mountains edge", "mountain's edge", "blue diamond", "~new build", "~housing development", "~stucco"]
  },
  {
    name: "Northwest — Centennial Hills & Lone Mountain",
    words: ["northwest", "centennial hills", "lone mountain", "santa fe station", "kyle canyon", "skye canyon", "tule springs", "floyd lamb", "~ranch house", "~horse property"]
  },
  {
    name: "North Las Vegas",
    words: ["north las vegas", "nlv", "nellis", "nellis air force base", "air force base", "aliante", "cannery", "speedway", "motor speedway", "craig road", "~military", "~barracks"]
  },
  {
    name: "Henderson, Green Valley & Southeast Valley",
    words: ["henderson", "green valley", "southeast valley", "lake las vegas", "green valley ranch", "sunset station", "anthem", "water street", "the district", "~master planned", "~lakeside"]
  },
  {
    name: "Surrounding Desert & Satellite Towns",
    words: ["desert", "mojave", "red rock canyon", "lake mead", "hoover dam", "boulder city", "valley of fire", "pahrump", "mesquite", "primm", "jean", "mount charleston", "mt charleston", "area 51", "ghost town",
      "nelson", "searchlight", "laughlin", "goodsprings", "dry lake", "joshua tree", "sand dunes", "dunes", "canyon", "~highway", "~roadside", "~gas station in the desert", "~rest stop", "~cactus", "~mine", "~mineshaft"]
  },
  {
    name: "Industrial & Infrastructure — Reusable",
    words: ["industrial", "warehouse", "rail yard", "railyard", "train yard", "power plant", "substation", "water treatment", "sewer", "tunnel", "tunnels", "storm drain", "flood channel", "wash", "junkyard",
      "scrapyard", "salvage yard", "construction site", "construction", "freeway", "overpass", "underpass", "interchange", "spaghetti bowl", "parking garage", "depot", "factory", "hangar", "landfill", "loading dock",
      "shipping container", "~boiler room", "~utility"]
  },
  {
    name: "General & Reusable Environments",
    words: ["~alley", "~alleyway", "~apartment", "~bar", "~nightclub", "~club", "~diner", "~motel room", "~hotel room", "~hospital", "~morgue", "~church", "~cemetery", "~police station", "~office", "~parking lot",
      "~convenience store", "~rooftop", "~haven", "~elysium", "~penthouse", "~basement", "~street", "~interior", "~bedroom", "~kitchen", "~living room", "~lobby", "~elevator", "~stairwell", "~laundromat",
      "~bowling alley", "~arcade", "~strip club", "~gym", "~library", "~museum"]
  }
];

export const SEP = " / ";
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const natural = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });

/** A path's key: its names, trimmed, in lower case ("downtown & fremont street / casinos"). */
export const pathKey = (path) => splitPath(path).join(SEP).toLowerCase();

/** A path as its names (["Downtown & Fremont Street", "Casinos"]). Accepts a string or a list. */
export function splitPath(path) {
  const parts = Array.isArray(path) ? path : String(path ?? "").split(/\s+\/\s+|\s*›\s*/);
  return parts.map(clean).filter(Boolean);
}

/** The master folders as { name, words }: names from the world's list, words from the Vegas list when a name matches, else from the name itself. */
export function masterOf(names) {
  const list = Array.isArray(names) && names.length ? names : VEGAS_MASTER.map((m) => m.name);
  const out = [];
  for (const raw of list) {
    const name = clean(typeof raw === "string" ? raw : raw?.name);
    if (!name || out.some((m) => m.name.toLowerCase() === name.toLowerCase())) continue;
    const known = VEGAS_MASTER.find((m) => m.name.toLowerCase() === name.toLowerCase());
    const words = known ? known.words : name.toLowerCase().split(/[^a-z0-9']+/).filter((w) => w.length > 3);
    out.push({ name, words });
  }
  return out;
}

/** Folder records ({ id, name, parent }) to path names, by id. */
function pathsById(folders) {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const memo = new Map();
  const of = (id) => {
    if (memo.has(id)) return memo.get(id);
    const names = [];
    for (let f = byId.get(id), i = 0; f && i < 12; f = byId.get(f.parent), i++) names.unshift(clean(f.name) || "Folder");
    memo.set(id, names);
    return names;
  };
  return of;
}

/**
 * The sections the Scenes tab draws: one per folder path, in tree order (master folders first in their order, then the other top-level ones by name; inside a folder, by name),
 * with the cards in it (scenes, then backdrops, each by name), and "No folder" last.
 *
 *   sceneFolders  [{ id, name, parent, color? }]   Foundry Scene folders (parent: the parent folder's id, or null)
 *   libFolders    [{ id, name, parent }]            the Theater Library's folders
 *   cards         from cardOf / backdropCardOf      (kind "scene" | "backdrop", folderId)
 *   master        [{ name }]                         the master folders
 *   searching     only the folders with a card in them (and the folders above those)
 *
 * Each section: { key, name, path, depth, parentKey, master (its place in the master list, or -1), sceneFolderId, libFolderId, color, cards, total (cards here and below) }.
 * A folder that only the Library has, holding no backdrop anywhere under it, is left out (the Library's folders also hold portraits). Master folders always show, even empty.
 */
export function folderTree({ sceneFolders = [], libFolders = [], cards = [], master = [], searching = false } = {}) {
  const nodes = new Map();
  const node = (names) => {
    const key = names.join(SEP).toLowerCase();
    let n = nodes.get(key);
    if (!n) {
      n = { key, name: names[names.length - 1], path: names.join(SEP), names, depth: names.length - 1, parentKey: names.slice(0, -1).join(SEP).toLowerCase(), master: -1, sceneFolderId: "", libFolderId: "", color: "", cards: [], total: 0, keepEmpty: false };
      nodes.set(key, n);
      if (names.length > 1) node(names.slice(0, -1));
    }
    return n;
  };
  const scenePath = pathsById(sceneFolders);
  const libPath = pathsById(libFolders);
  for (const f of sceneFolders) {
    const n = node(scenePath(f.id));
    n.sceneFolderId ||= f.id;
    n.color ||= f.color ?? "";
    n.keepEmpty = true;
  }
  for (const f of libFolders) node(libPath(f.id)).libFolderId ||= f.id;
  master.forEach((m, i) => {
    const n = node([clean(m.name)]);
    n.master = i;
    n.keepEmpty = true;
  });
  const loose = [];
  for (const c of cards) {
    const names = c.kind === "backdrop"
      ? (c.folderId && libFolders.some((f) => f.id === c.folderId) ? libPath(c.folderId) : [])
      : (c.folderId && sceneFolders.some((f) => f.id === c.folderId) ? scenePath(c.folderId) : []);
    if (names.length) node(names).cards.push(c);
    else loose.push(c);
  }
  // how many cards each folder holds, itself and below
  const byDepth = [...nodes.values()].sort((a, b) => b.depth - a.depth);
  for (const n of byDepth) n.total += n.cards.length;
  for (const n of byDepth) if (n.depth > 0) nodes.get(n.parentKey).total += n.total;
  // which folders show: while searching, the ones with a match here or below; otherwise every scene folder and master folder (somewhere to drop), and Library folders with backdrops
  const shows = (n) => (searching ? n.total > 0 : n.keepEmpty || n.total > 0 || [...nodes.values()].some((k) => k.key.startsWith(`${n.key}${SEP}`) && k.keepEmpty));
  const byCard = (a, b) => (a.kind === b.kind ? natural(a.name, b.name) : a.kind === "scene" ? -1 : 1);
  const kids = (parentKey, depth) => [...nodes.values()]
    .filter((n) => n.depth === depth && n.parentKey === parentKey && shows(n))
    .sort((a, b) => (depth === 0 ? (a.master < 0 ? 1e6 : a.master) - (b.master < 0 ? 1e6 : b.master) : 0) || natural(a.name, b.name));
  const out = [];
  const walk = (parentKey, depth) => {
    for (const n of kids(parentKey, depth)) {
      n.cards.sort(byCard);
      const { keepEmpty, names, ...section } = n;
      out.push(section);
      walk(n.key, depth + 1);
    }
  };
  walk("", 0);
  if (loose.length || !searching) out.push({ key: "", name: "No folder", path: "", depth: 0, parentKey: "", master: -1, sceneFolderId: "", libFolderId: "", color: "", cards: loose.sort(byCard), total: loose.length });
  return out;
}

/** The folders as a list of choices ({ path, name, depth, master }) for a dropdown: the same folders and order as the tree, without the cards. */
export function folderChoices(args) {
  return folderTree({ ...args, searching: false }).filter((s) => s.key).map((s) => ({ path: s.path, name: s.name, depth: s.depth, master: s.master }));
}

/** Is this path a master folder, or inside one? Returns the master folder's index, or -1. */
export function masterIndexOf(path, master = []) {
  const top = splitPath(path)[0]?.toLowerCase();
  return top ? master.findIndex((m) => m.name.toLowerCase() === top) : -1;
}

const norm = (s) => ` ${String(s ?? "").toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9'&-]+/g, " ").replace(/\s+/g, " ").trim()} `;

/**
 * Which master folder a search or a picture's name belongs in: the one whose words match best ("Fremont Street at 3 AM" -> Downtown & Fremont Street). A strong word counts 1 (2 when it
 * is two words or more), a weak one ("~bar") counts a half, and a weak word alone is enough only when nothing else matched. Ties go to the earlier folder. Returns its name, or "".
 */
export function guessFolder(text, master = []) {
  const hay = norm(text);
  if (!hay.trim()) return "";
  let best = "";
  let bestScore = 0;
  for (const m of master) {
    let score = 0;
    for (const raw of m.words ?? []) {
      const weak = raw.startsWith("~");
      const w = norm(weak ? raw.slice(1) : raw);
      if (!w.trim() || !hay.includes(w)) continue;
      score += weak ? 0.5 : w.trim().includes(" ") ? 2 : 1;
    }
    if (score > bestScore) { best = m.name; bestScore = score; }
  }
  return best;
}

/** The folder a save goes to: a chosen path, or (for "__guess__") the guess from the search, or "" (no folder). */
export function resolveSaveFolder(choice, { query = "", name = "", master = [] } = {}) {
  if (choice === "__guess__") return guessFolder(`${query} ${name}`, master);
  return splitPath(choice).join(SEP);
}

/**
 * 0.29.0: how one folder's cards are sorted. "name" (the default): scenes then backdrops, each by name. "new": newest first, scenes and backdrops mixed, by `when` (the time the card
 * was put in that folder: generated, dropped in, saved by Scout or moved there), name breaking ties. Returns a new array.
 */
export function sortCards(cards = [], how = "name") {
  const list = [...cards];
  if (how === "new") return list.sort((a, b) => (Number(b.when) || 0) - (Number(a.when) || 0) || natural(a.name, b.name));
  return list.sort((a, b) => (a.kind === b.kind ? natural(a.name, b.name) : a.kind === "scene" ? -1 : 1));
}

/** Which sort a folder uses: its own choice (`perFolder[key]`), else the tab-wide one. */
export const sortOf = (key, { all = "name", perFolder = {} } = {}) => (perFolder?.[key] === "new" || perFolder?.[key] === "name" ? perFolder[key] : all === "new" ? "new" : "name");
