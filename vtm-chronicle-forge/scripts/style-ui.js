/**
 * VtM Chronicle Suite — Forge: the Focus and "Keep out of the writing" controls (0.45.0)
 *
 * Shared by the Create tab (SPC) and the Profile tab. Focus is per draft
 * (state.focus); the banned motifs are one world setting, so a word banned
 * once stays banned for every character. The rules are in style.js.
 */

import { MODULE_ID, activePreset } from './ai.js'
import { FOCUS, DEFAULT_FOCUS, DEFAULT_MOTIFS, ADDED_MOTIFS_055, DROPPED_MOTIFS_0552, parseMotifs, setPlainCheck, plainCheckOn } from './style.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

/**
 * The banned motifs: the world list (or the default if it can't be read), plus the banned phrases of
 * the instruction preset in use (0.47.0), so both are checked and rewritten the same way.
 * 0.50.0: the preset and house rules of the tab's area (SPCs, or profile prose).
 */
export function getMotifs (area = 'forge.spc') {
  let list
  try { list = parseMotifs(game.settings.get(MODULE_ID, 'avoidMotifs')) } catch { list = [...DEFAULT_MOTIFS] }
  return parseMotifs([...list, ...(activePreset(area)?.banned ?? [])])
}

export function registerStyleSettings () {
  game.settings.register(MODULE_ID, 'avoidMotifs', { scope: 'world', config: false, type: String, default: DEFAULT_MOTIFS.join(', ') })
  game.settings.register(MODULE_ID, 'motifsAdded', { scope: 'world', config: false, type: Number, default: 0 })
  // 0.57.0: the purple-writing check (style.js purpleHits), on by default
  game.settings.register(MODULE_ID, 'plainCheck', { scope: 'world', config: false, type: Boolean, default: true, onChange: v => setPlainCheck(v) })
  try { setPlainCheck(game.settings.get(MODULE_ID, 'plainCheck')) } catch { setPlainCheck(true) }
  // 0.55.0: a list saved before this version gets the new words once (taking one out later sticks)
  Hooks.once('ready', async () => {
    if (!game.user.isGM) return
    try {
      const done = game.settings.get(MODULE_ID, 'motifsAdded')
      if (done >= 56) return
      let list = parseMotifs(game.settings.get(MODULE_ID, 'avoidMotifs'))
      if (done < 55) list = parseMotifs([...list, ...ADDED_MOTIFS_055])
      // 0.55.2: plain nouns off the list (records, files, archive...): they are fine in a sentence
      const drop = new Set(DROPPED_MOTIFS_0552)
      list = list.filter(w => !drop.has(w) && !drop.has(w.replace(/s$/, '')))
      await game.settings.set(MODULE_ID, 'avoidMotifs', list.join(', '))
      await game.settings.set(MODULE_ID, 'motifsAdded', 56)
    } catch (err) { console.warn(`${MODULE_ID} | adding the new banned motifs`, err) }
  })
}

/** The Focus dropdown (a label for the tab's options row). */
export function focusSelect (state, { busy = false } = {}) {
  const v = FOCUS[state.focus] ? state.focus : DEFAULT_FOCUS
  return `<label class="vtm-forge-inline" title="Their whole life: the profile covers who they are across their life, and whatever they're caught up in right now (a trial, a captivity, tonight's mission) only closes Kindred Nights and drives at most one scheme. The current situation: centred on it. Balanced: the Forge's older behaviour."><i class="fa-solid fa-bullseye"></i> Focus <select name="focus" ${busy ? 'disabled' : ''}>${Object.entries(FOCUS).map(([id, l]) => `<option value="${id}" ${v === id ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`
}

/** The "Keep out of the writing" fold-out. */
export function motifsPanel ({ busy = false, area = 'forge.spc' } = {}) {
  let list
  try { list = parseMotifs(game.settings.get(MODULE_ID, 'avoidMotifs')) } catch { list = [...DEFAULT_MOTIFS] }
  const fromPreset = activePreset(area)?.banned ?? []
  return `<details class="vtm-forge-brief vtm-forge-motifs">
    <summary><i class="fa-solid fa-ban"></i> Keep out of the writing <span class="vtm-forge-quiet">${list.length ? esc(list.slice(0, 6).join(', ') + (list.length > 6 ? ` and ${list.length - 6} more` : '')) : 'nothing banned'}</span></summary>
    <p class="vtm-forge-hint">Words and images the AI must not build anything on: no scheme titles, metaphors or plots about them. Separate them with commas. This list is for every character in this world. The Profile tab also checks the finished text and has the AI rewrite any passage that still uses them; the SPC preview flags them.</p>
    ${fromPreset.length ? `<p class="vtm-forge-quiet">Also banned by the instruction preset and house rules for this tab: ${esc(fromPreset.join(', '))} (edit those on the Connection tab).</p>` : ''}
    <div class="vtm-forge-row"><input type="text" data-style-motifs value="${esc(list.join(', '))}" ${busy ? 'disabled' : ''}><button type="button" data-act="style-motifs-reset" ${busy ? 'disabled' : ''} title="Back to: ${esc(DEFAULT_MOTIFS.join(', '))}">Default list</button></div>
    <label class="vtm-forge-inline" title="After writing, any biography or profile passage with two or more purple tics (&quot;not X, just Y&quot;, feeling-similes, strings of abstract words, &quot;an almost unnatural quality of&quot;...) is rewritten in plain words, like a banned word is."><input type="checkbox" data-style-plain ${plainCheckOn() ? 'checked' : ''} ${busy ? 'disabled' : ''}> Also catch purple writing and rewrite it plainly</label>
  </details>`
}

/** Wire the motif list (saved as it is changed). */
export function bindStyle (on, redraw) {
  on('[data-style-motifs]', async (e, n) => {
    try { await game.settings.set(MODULE_ID, 'avoidMotifs', parseMotifs(n.value).join(', ')) } catch (err) { console.warn(`${MODULE_ID} | saving the banned motifs`, err) }
  }, 'change')
  on('[data-style-plain]', async (e, n) => {
    try { await game.settings.set(MODULE_ID, 'plainCheck', !!n.checked) } catch (err) { console.warn(`${MODULE_ID} | saving the purple check`, err) }
  }, 'change')
  on('[data-act="style-motifs-reset"]', async () => {
    try { await game.settings.set(MODULE_ID, 'avoidMotifs', DEFAULT_MOTIFS.join(', ')) } catch (err) { console.warn(`${MODULE_ID} | resetting the banned motifs`, err) }
    redraw()
  })
}
