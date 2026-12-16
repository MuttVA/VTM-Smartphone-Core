/**
 * 0.18.0: camera-first vibes. The long (350-590 word) vibes before this asked for "clean, sharp" pictures and
 * banned grain, noise and soft focus, which is what made the pictures look glossy and AI-made; their stray words
 * (like "circa 2024") also got painted into the pictures. These are short, say how a real night photo is taken,
 * and keep the Never lists to the few things that matter. The old vibes are kept as "Old · <name>".
 */

export const PROMPT_SET = 2

const LIGHT = 'Lit only by what is really there; true blacks where nothing is lit, and bright sources may clip a little.'
const GRAIN = 'Fine sensor grain in the shadows, slight softness toward the edges, natural mixed white balance (sodium orange, cool LED, warm tungsten).'
const WEAR = 'Real materials with wear, dust and scuffs. Screens are off, and signs appear only where the place really has them.'

const base = (camera, place = '') => [camera, place, LIGHT, GRAIN, WEAR].filter(Boolean).join(' ')
const never = (...extra) => ['people', 'text overlays', 'watermarks', 'illustration', 'CGI or 3D render', ...extra].join('\n')

export const DEFAULT_ALWAYS = base('A real night photograph, handheld on a full-frame camera, 35mm lens at f/1.8, ISO 3200, eye level, natural off-centre framing.')
export const DEFAULT_NEVER = never('HDR look', 'glossy plastic surfaces', 'impossible architecture')

/** The new vibes, by the names of the ones they replace. */
export const VIBES_V2 = [
  { name: 'Default', always: DEFAULT_ALWAYS, never: DEFAULT_NEVER },
  {
    name: 'Las Vegas by Night - Photorealism',
    always: base('An unstaged documentary night photograph, handheld on a full-frame camera, 35mm lens at f/1.8, ISO 3200, eye level, natural off-centre framing.'),
    never: DEFAULT_NEVER
  },
  {
    name: 'Las Vegas by Night - Glitz',
    always: base('A real night photograph on the Strip or Fremont Street, handheld on a full-frame camera, 28mm lens at f/2, ISO 1600, eye level.',
      'Casino fronts, neon and LED signs are the main light, with coloured reflections on pavement, glass and cars. The sky is black, not blue.'),
    never: never('HDR look', 'lens flares', 'gibberish signs')
  },
  {
    name: 'Las Vegas by Night - Gritty Urban Noir',
    always: base('A real night photograph off the Strip, handheld on a full-frame camera, 35mm lens at f/1.4, ISO 6400, eye level.',
      'Working-class Las Vegas: motels, strip malls, liquor stores, stucco walls, chain-link, patched asphalt, overhead wires. One or two sodium streetlights or a tired sign light it; most of the frame falls into shadow.'),
    never: never('HDR look', 'fog', 'graffiti everywhere')
  },
  {
    name: 'Las Vegas by Night - Luxury',
    always: base('A real evening photograph of a high-end Las Vegas interior, handheld on a full-frame camera, 28mm lens at f/2, ISO 1600, eye level.',
      'Marble, brass, velvet, dark wood and glass, lit by low warm lamps and the city through the windows. Lived in, not a showroom.'),
    never: never('real-estate HDR look', 'showroom staging', 'gaudy decoration')
  },
  {
    name: 'Las Vegas by Night - Deserts & Outskirts',
    always: base('A real night photograph in the Mojave outside Las Vegas, full-frame camera on a tripod, 24mm lens at f/1.8, 8-second exposure, ISO 3200.',
      'Gravel, creosote and rock under a faint moon, dark mountains on the horizon, the city a low orange glow far off. A road or a lone building only if the scene has one.'),
    never: never('HDR look', 'glowing terrain', 'blue moonlit sky')
  },
  {
    name: 'Las Vegas by Night - Underground & Hidden',
    always: base('A real photograph under Las Vegas at night, handheld on a full-frame camera, 24mm lens at f/1.8, ISO 6400.',
      'Storm drains, service tunnels, basements and back rooms: poured concrete, water stains, silt, pipes and cables. One flashlight, work lamp or caged bulb lights it, and everything past it falls to black.'),
    never: never('HDR look', 'fog or steam', 'glowing symbols')
  }
]

/**
 * The vibes list after the switch: the new ones, the GM's own other vibes untouched, and each replaced one kept as
 * "Old · <name>". Also which Always / Never text the boxes should now hold (the new version of whatever vibe they held).
 */
export function upgradeVibes (vibes, houseStyle, avoid) {
  const list = Array.isArray(vibes) ? vibes.filter(v => v?.name) : []
  const byName = new Map(VIBES_V2.map(v => [v.name.toLowerCase(), v]))
  const out = []
  for (const v of list) {
    if (byName.has(v.name.toLowerCase())) {
      const old = `Old · ${v.name}`
      if (!list.some(x => x.name.toLowerCase() === old.toLowerCase())) out.push({ name: old, always: v.always ?? '', never: v.never ?? '' })
    } else out.push(v)
  }
  out.push(...VIBES_V2.map(v => ({ ...v })))
  const was = list.find(v => (v.always ?? '') === (houseStyle ?? '') && byName.has(v.name.toLowerCase()))
  const kept = list.some(v => (v.always ?? '') === (houseStyle ?? ''))
  if (!kept && String(houseStyle ?? '').trim()) out.push({ name: 'Old · last used boxes', always: houseStyle, never: avoid ?? '' })
  out.sort((a, b) => a.name.localeCompare(b.name))
  const now = was ? byName.get(was.name.toLowerCase()) : VIBES_V2[0]
  return { vibes: out, houseStyle: now.always, avoid: now.never, vibe: now.name, oldBoxes: { houseStyle: houseStyle ?? '', avoid: avoid ?? '' } }
}
