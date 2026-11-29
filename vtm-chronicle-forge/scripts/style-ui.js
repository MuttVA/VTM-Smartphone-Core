/**
 * VtM Chronicle Suite — Forge: the Focus and "Keep out of the writing" controls (0.45.0)
 *
 * Shared by the Create tab (SPC) and the Profile tab. Focus is per draft
 * (state.focus); the banned motifs are one world setting, so a word banned
 * once stays banned for every character. The rules are in style.js.
 */

import { MODULE_ID } from './ai.js'
import { FOCUS, DEFAULT_FOCUS, DEFAULT_MOTIFS, parseMotifs } from './style.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

/** The banned motifs (the world setting, or the default list if it can't be read). */
export function getMotifs () {
  try { return parseMotifs(game.settings.get(MODULE_ID, 'avoidMotifs')) } catch { return [...DEFAULT_MOTIFS] }
}

export function registerStyleSettings () {
  game.settings.register(MODULE_ID, 'avoidMotifs', { scope: 'world', config: false, type: String, default: DEFAULT_MOTIFS.join(', ') })
}

/** The Focus dropdown (a label for the tab's options row). */
export function focusSelect (state, { busy = false } = {}) {
  const v = FOCUS[state.focus] ? state.focus : DEFAULT_FOCUS
  return `<label class="vtm-forge-inline" title="Their whole life: the profile covers who they are across their life, and whatever they're caught up in right now (a trial, a captivity, tonight's mission) only closes Kindred Nights and drives at most one scheme. The current situation: centred on it. Balanced: the Forge's older behaviour."><i class="fa-solid fa-bullseye"></i> Focus <select name="focus" ${busy ? 'disabled' : ''}>${Object.entries(FOCUS).map(([id, l]) => `<option value="${id}" ${v === id ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`
}

/** The "Keep out of the writing" fold-out. */
export function motifsPanel ({ busy = false } = {}) {
  const list = getMotifs()
  return `<details class="vtm-forge-brief vtm-forge-motifs">
    <summary><i class="fa-solid fa-ban"></i> Keep out of the writing <span class="vtm-forge-quiet">${list.length ? esc(list.slice(0, 6).join(', ') + (list.length > 6 ? ` and ${list.length - 6} more` : '')) : 'nothing banned'}</span></summary>
    <p class="vtm-forge-hint">Words and images the AI must not build anything on: no scheme titles, metaphors or plots about them. Separate them with commas. This list is for every character in this world. The Profile tab also checks the finished text and has the AI rewrite any passage that still uses them; the SPC preview flags them.</p>
    <div class="vtm-forge-row"><input type="text" data-style-motifs value="${esc(list.join(', '))}" ${busy ? 'disabled' : ''}><button type="button" data-act="style-motifs-reset" ${busy ? 'disabled' : ''} title="Back to: ${esc(DEFAULT_MOTIFS.join(', '))}">Default list</button></div>
  </details>`
}

/** Wire the motif list (saved as it is changed). */
export function bindStyle (on, redraw) {
  on('[data-style-motifs]', async (e, n) => {
    try { await game.settings.set(MODULE_ID, 'avoidMotifs', parseMotifs(n.value).join(', ')) } catch (err) { console.warn(`${MODULE_ID} | saving the banned motifs`, err) }
  }, 'change')
  on('[data-act="style-motifs-reset"]', async () => {
    try { await game.settings.set(MODULE_ID, 'avoidMotifs', DEFAULT_MOTIFS.join(', ')) } catch (err) { console.warn(`${MODULE_ID} | resetting the banned motifs`, err) }
    redraw()
  })
}
