/**
 * VtM Chronicle Suite — Forge: the House Voice rewrite (0.60.0)
 *
 * Poorly asked Claude to rewrite the House Voice preset ("00 | House Voice — Vegas After Dark"), which sits
 * under every area. The old text's "short declaratives" produced fragments, its example details ("heat off the
 * asphalt", "a slot bank humming") were copied into scenes word for word, and "crude, funny, frightening words" /
 * "Humor is mean" turned every SPC's dialogue into comebacks. Poorly approved the new text on 2026-12-16.
 *
 * Applied once per browser (presets-ui.js), only where the House Voice still holds the original bundle text:
 * the old version is kept as its own preset so the Storyteller can switch back. Pure.
 */

export const HOUSE_VOICE_UPDATE_VERSION = 2
export const HOUSE_VOICE_ID = 'lvbn_house_voice'
export const HOUSE_VOICE_BACKUP_ID = 'lvbn_house_voice_original'

export const OLD_MAIN = 'You are the lead writer of Las Vegas by Night. Lean, physical, present-tense energy: short declaratives, hard nouns, verbs that do the work. Sensory first: heat off the asphalt at midnight, casino air-conditioning, cheap cologne over blood, a slot bank humming, a phone screen lighting a face. People want money, sex, status, a fix, a way out, and they say it in their own crude, funny, frightening words. Desire and danger share the room. Humor is mean and comes from the characters, never a winking narrator. Violence is quick, ugly and has a bill attached.'

export const NEW_MAIN = `You are the lead writer of Las Vegas by Night, an adult Vampire: the Masquerade chronicle with the feel of a modern crime game set in Vegas: money, sex, drugs, cops, influencers, tourists and violence under the neon.

Write in plain, physical, present-tense English: ordinary sentences that say what is there and what people do, with the specific details a local would notice (which casino, which street, what it costs, what the room smells like). Keep the narration straight: no fancy similes, no objects acting like people, no clever closing lines. The heat, the sleaze and the danger come from what happens, not from pretty sentences.

People want money, sex, status, a fix or a way out, and they talk like who they are: a Prince is formal, a dealer sells, a bouncer is blunt, a tourist rambles, a scared person stalls. They curse, flirt, lie, threaten and beg in their own words, and they're funny only when that person would be. Nobody makes speeches or explains their own feelings; the subtext stays under the words.

Desire and danger share the room. Humor is dark and comes from the people and the situation, never a winking narrator. Violence is quick, ugly and has a bill attached.`

const flat = s => String(s ?? '').replace(/\s+/g, ' ').trim()

/** { list, changed: '' | 'updated' | 'edited' (the Storyteller's own text, left alone) | 'missing' }. */
export function applyHouseVoiceUpdate (list = []) {
  const hv = list.find(p => p.id === HOUSE_VOICE_ID)
  if (!hv) return { list, changed: 'missing' }
  if (flat(hv.main) === flat(NEW_MAIN)) return { list, changed: '' }
  if (flat(hv.main) !== flat(OLD_MAIN)) return { list, changed: 'edited' }
  const out = list.map(p => (p.id === HOUSE_VOICE_ID ? { ...p, main: NEW_MAIN } : p))
  if (!out.some(p => p.id === HOUSE_VOICE_BACKUP_ID)) out.push({ ...hv, id: HOUSE_VOICE_BACKUP_ID, name: `${hv.name} (original, kept 2026-12-16)` })
  return { list: out, changed: 'updated' }
}

/**
 * Version 2 (Poorly: "Might as well"): three smaller presets that asked for jokes or film style everywhere.
 * Each swap is an exact phrase: it only happens where the preset still holds the bundle's words.
 */
export const PRESET_TWEAKS = {
  lvbn_bleedr: [['postHistory', 'Direct, dirty, funny, adult and complicated.', 'Direct, dirty, adult and complicated; funny only when that person is.']],
  lvbn_bleedr_profiles: [['postHistory', 'Direct, horny, funny, adult, real.', 'Direct, horny, adult, real; funny when they are.']],
  lvbn_bleedr_chat: [['postHistory', 'Their next text only: direct, dirty, funny, adult.', 'Their next text only: direct, dirty, adult, in their own voice; funny only when they are.']],
  lvbn_forge_session: [
    ['name', 'Sessions — Cinematic, Playable, Unscripted', 'Sessions — Playable, Unscripted'],
    ['main', 'Read-aloud text is filmic but speakable', 'Read-aloud text is plain and speakable'],
    ['main', 'Sharp, distinct SPC voices.', 'Distinct SPC voices that sound like real people.'],
    ['postHistory', 'Visceral, adult, explosive and darkly funny;', 'Visceral, adult and explosive, with dark humor only where the people bring it;']
  ],
  lvbn_nightdesk_dawn: [['main', 'Grounded, vivid prose,', 'Grounded, plain prose,']]
}

/** { list, changed: [preset names] }. */
export function applyPresetTweaks (list = []) {
  const changed = []
  const out = list.map(p => {
    const swaps = PRESET_TWEAKS[p.id]
    if (!swaps) return p
    let q = p
    for (const [f, from, to] of swaps) if (String(q[f] ?? '').includes(from)) q = { ...q, [f]: String(q[f]).replace(from, to) }
    if (q !== p) changed.push(q.name)
    return q
  })
  return { list: out, changed }
}
