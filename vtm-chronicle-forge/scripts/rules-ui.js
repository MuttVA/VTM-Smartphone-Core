/**
 * VtM Chronicle Suite — Forge: "Rules used" (0.56.0)
 *
 * The Storyteller couldn't tell whether their instruction presets (house
 * style, house rules, banned phrases) actually reached an SPC or a profile.
 * This shows it under the finished draft: which presets wrapped each request
 * of that piece of work (ai.js sentLog), which parts of them were sent, what
 * the after-write check found in the text and rewrote, and the exact request
 * as it went to the model. A short copy is kept on the actor (flag
 * `rulesUsed`) so the Revise window can say what wrote it last.
 *
 * rulesSummary is pure (checked in Node); the HTML needs Foundry's escapeHTML.
 */

import { MODULE_ID, sentLog } from './ai.js'

const esc = s => (globalThis.foundry?.utils?.escapeHTML ? foundry.utils.escapeHTML(String(s ?? '')) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]))

/**
 * What wrote a piece of work: the requests sent since `since` (background jobs such as picking
 * real names left out), grouped by area. `log` defaults to this session's sentLog.
 * { requests, groups: [{ area, label, count, layers, preset, parts, motifs }], noPreset, check }
 */
export function rulesSummary ({ since = 0, check = null, log = sentLog } = {}) {
  const requests = log.filter(e => e.at >= since && !String(e.area).startsWith('background'))
  const groups = []
  for (const e of requests) {
    const key = `${e.area}|${e.preset}`
    let g = groups.find(x => x.key === key)
    if (!g) groups.push(g = { key, area: e.area, label: e.areaLabel, count: 0, layers: e.layers ?? [], preset: e.preset, parts: e.parts, motifs: e.motifs })
    g.count++
  }
  return { requests, groups, noPreset: requests.length > 0 && requests.every(e => !e.preset), check }
}

/** One line for the folded summary, and for the actor flag. */
export function rulesLine (sum) {
  if (!sum?.requests?.length) return ''
  const names = [...new Set(sum.groups.flatMap(g => g.layers.length ? g.layers : []))]
  const head = sum.noPreset ? 'no preset reached these requests' : names.join(' + ')
  const c = sum.check
  const tail = !c?.ran ? '' : c.left.length ? ` · still uses: ${c.left.join(', ')}` : c.found.length ? ` · rewrote: ${c.found.join(', ')}` : ' · check: clean'
  return `${head}${tail}`
}

/** The short copy kept on the actor. */
export function rulesFlag (sum) {
  return { at: Date.now(), line: rulesLine(sum), layers: [...new Set(sum.groups.flatMap(g => g.layers))], check: sum.check ?? null }
}

/** Save it on the actor(s) a piece of work made; never fails the save itself. */
export async function keepRules (actors, sum) {
  if (!sum?.requests?.length) return
  const flag = rulesFlag(sum)
  for (const a of [actors].flat().filter(Boolean)) {
    try { await a.setFlag(MODULE_ID, 'rulesUsed', flag) } catch (err) { console.warn(`${MODULE_ID} | keeping the rules used`, err) }
  }
}

const tick = (on, label) => `<li class="${on ? 'vtm-forge-rule-on' : 'vtm-forge-rule-off'}"><i class="fa-solid fa-${on ? 'check' : 'minus'}"></i> ${label}</li>`

const messagesText = msgs => msgs.map(m => `── ${String(m.role).toUpperCase()} ──\n${typeof m.content === 'string' ? m.content : (m.content ?? []).map(p => (p?.type === 'text' ? p.text : `[${p?.type ?? 'part'}]`)).join('\n')}`).join('\n\n')

/** How many presets this browser holds (presets are saved per browser). */
function presetCount () {
  try { return JSON.parse(game.settings.get(MODULE_ID, 'presets') || '[]').length } catch { return 0 }
}

/** The fold-out under a finished draft. '' when nothing was sent. */
export function rulesUsedHtml (sum) {
  if (!sum?.requests?.length) return ''
  const c = sum.check
  const checkHtml = !c?.ran
    ? ''
    : c.left.length
      ? `<p class="vtm-forge-error"><i class="fa-solid fa-triangle-exclamation"></i> Still in the text after one rewrite: ${esc(c.left.join(', '))}. Revise it, or take the phrase off the list.</p>`
      : c.found.length
        ? `<p class="vtm-forge-hint"><i class="fa-solid fa-broom"></i> The first draft used ${esc(c.found.join(', '))}; those passages were rewritten and the text is clean now.</p>`
        : '<p class="vtm-forge-hint"><i class="fa-solid fa-check"></i> Checked: none of your banned words or phrases is in the text.</p>'
  const groups = sum.groups.map(g => `<div class="vtm-forge-rules-group">
      <p><strong>${esc(g.label)}</strong> <span class="vtm-forge-quiet">(${g.count} request${g.count === 1 ? '' : 's'})</span>: ${g.preset ? esc(g.layers.join(' → ')) : '<em>no preset</em>'}</p>
      ${g.preset
        ? `<ul class="vtm-forge-rules-parts">${tick(g.parts.main, 'house style (main prompt), first in the system message')}${tick(g.parts.thinking, 'how to think')}${tick(g.parts.after, 'rules after the task (preset After text + house rules)')}${tick(g.parts.main || g.parts.after || g.parts.post || g.parts.banned, 'closing reminder at the end of the request')}${tick(g.parts.banned > 0, `${g.parts.banned} banned phrase${g.parts.banned === 1 ? '' : 's'}`)}${tick(g.motifs > 0, `Keep out of the writing: ${g.motifs} word${g.motifs === 1 ? '' : 's'}`)}</ul>`
        : ''}
    </div>`).join('')
  const warn = sum.noPreset
    ? `<p class="vtm-forge-error"><i class="fa-solid fa-triangle-exclamation"></i> No preset reached these requests. Presets are saved in the browser they were made in, and this browser has ${presetCount()}. Open the Connection tab here and Import all, or check that this area isn't set to None.</p>`
    : ''
  const first = sum.requests[0]
  const sent = first
    ? `<details class="vtm-forge-rules-sent"><summary>Exactly what was sent (${esc(first.areaLabel)}, ${esc(new Date(first.at).toLocaleTimeString())})${sum.requests.length > 1 ? `, first of ${sum.requests.length}` : ''}</summary><pre class="vtm-forge-preset-preview">${esc(messagesText(first.messages))}</pre></details>`
    : ''
  return `<details class="vtm-forge-rules">
    <summary><i class="fa-solid fa-scroll"></i> Rules used: <span class="vtm-forge-quiet">${esc(rulesLine(sum))}</span></summary>
    ${warn}${checkHtml}${groups}${sent}
  </details>`
}
