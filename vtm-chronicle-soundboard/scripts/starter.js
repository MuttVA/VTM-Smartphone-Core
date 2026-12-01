// The starter kit laid out on a new world: four categories of Vegas-night pads, each pointing at a trimmed CC0 clip shipped in sounds/
// (credits in sounds/CREDITS.md), and a handful of auto cues. Ids are fixed so "Put back any missing starter pads" can tell them apart.

const MODULE_ID = 'vtm-chronicle-soundboard'
const snd = (name, n = 1) => Array.from({ length: n }, (_, i) => `modules/${MODULE_ID}/sounds/${name}-${i + 1}.ogg`)

export const STARTER_CATS = [
  { id: 'streets', name: 'Strip & Streets', icon: 'fa-dice' },
  { id: 'kindred', name: 'Kindred', icon: 'fa-moon' },
  { id: 'violence', name: 'Violence', icon: 'fa-burst' },
  { id: 'stings', name: 'Stings', icon: 'fa-bolt' }
]

// [id, name, icon, category, takes, { loop, duck, volume, hue }]
const PADS = [
  ['sirens', 'Sirens passing', 'fa-truck-medical', 'streets', 2, {}],
  ['casino', 'Casino floor', 'fa-dice', 'streets', 1, { loop: true, volume: 0.5 }],
  ['jackpot', 'Jackpot', 'fa-coins', 'streets', 1, { hue: 45 }],
  ['bar', 'Bar crowd', 'fa-martini-glass', 'streets', 1, { loop: true, volume: 0.5 }],
  ['city', 'City at night', 'fa-car', 'streets', 1, { loop: true, volume: 0.55 }],
  ['rain', 'Rain', 'fa-cloud-rain', 'streets', 1, { loop: true, volume: 0.5, hue: 200 }],
  ['desert', 'Desert wind', 'fa-wind', 'streets', 1, { loop: true, volume: 0.6, hue: 30 }],
  ['neon', 'Neon hum', 'fa-bolt', 'streets', 1, { loop: true, volume: 0.35, hue: 290 }],
  ['heli', 'Helicopter', 'fa-helicopter', 'streets', 1, {}],
  ['horn', 'Car horn', 'fa-car', 'streets', 1, {}],
  ['screech', 'Tires screech', 'fa-car-burst', 'streets', 1, {}],
  ['dog', 'Dog barking', 'fa-dog', 'streets', 1, {}],
  ['whispers', 'Whispers', 'fa-ear-listen', 'kindred', 2, { hue: 270 }],
  ['drip', 'Dripping', 'fa-droplet', 'kindred', 1, { loop: true, volume: 0.6 }],
  ['creak', 'Door creaks', 'fa-door-open', 'kindred', 2, {}],
  ['crows', 'Crows', 'fa-crow', 'kindred', 2, {}],
  ['bell', 'Bell tolls', 'fa-church', 'kindred', 1, { hue: 45 }],
  ['steps', 'Footsteps', 'fa-shoe-prints', 'kindred', 2, {}],
  ['drone', 'Dread drone', 'fa-ghost', 'kindred', 1, { loop: true, volume: 0.55, hue: 270 }],
  ['fire', 'Fire', 'fa-fire', 'kindred', 1, { loop: true, volume: 0.6, hue: 25 }],
  ['glass', 'Glass breaks', 'fa-wine-glass', 'violence', 2, { duck: true }],
  ['bodyfall', 'Body falls', 'fa-person-falling', 'violence', 2, {}],
  ['slam', 'Door slammed', 'fa-door-closed', 'violence', 2, { duck: true }],
  ['gun', 'Gunshot', 'fa-gun', 'violence', 2, { duck: true }],
  ['scream', 'Scream', 'fa-skull', 'violence', 2, { duck: true }],
  ['crash', 'Car crash', 'fa-car-burst', 'violence', 2, { duck: true }],
  ['punch', 'Punch', 'fa-hand', 'violence', 2, {}],
  ['hit', 'Dramatic hit', 'fa-burst', 'stings', 1, { duck: true }],
  ['riser', 'Riser', 'fa-hourglass', 'stings', 1, { duck: true }],
  ['realise', 'Realisation', 'fa-eye', 'stings', 1, { duck: true }],
  ['horror', 'Horror sting', 'fa-mask', 'stings', 1, { duck: true }],
  ['buzz', 'Phone buzz', 'fa-mobile-screen', 'stings', 1, { hue: 190 }],
  ['whoosh', 'Whoosh', 'fa-wind', 'stings', 1, {}],
  ['thunder', 'Thunder', 'fa-cloud-bolt', 'stings', 1, { duck: true, hue: 210 }]
]

export function starterBoard () {
  return {
    cats: STARTER_CATS.map(c => ({ ...c })),
    pads: PADS.map(([id, name, icon, cat, takes, o]) => ({
      id: `st-${id}`, name, icon, cat, files: snd(id, takes),
      loop: !!o.loop, duck: !!o.duck, volume: o.volume ?? 0.8, hue: o.hue ?? 0
    }))
  }
}

export function starterCues () {
  return {
    'beast.messy': { pad: 'st-hit', to: 'all' },
    'beast.bestial': { pad: 'st-horror', to: 'all' },
    'beast.frenzy': { pad: 'st-riser', to: 'actor' },
    'phone.sos': { pad: 'st-buzz', to: 'all' },
    'battle.down': { pad: 'st-bodyfall', to: 'all' },
    'night.dusk': { pad: 'st-crows', to: 'all' },
    'night.dawn': { pad: 'st-bell', to: 'all' }
  }
}
