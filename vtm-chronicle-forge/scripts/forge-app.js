/**
 * VtM Chronicle Suite — Forge: the window
 *
 * One ApplicationV2 window whose body is drawn with string templates and
 * re-bound after every redraw — the same approach the DnD Bestiary/Essence
 * modules use, just hosted in a standalone window instead of the Slate shell.
 * State lives on the app instance so it survives re-renders.
 */

import { MODULE_ID, REASONING_EFFORTS, chat, getConnection, isConfigured, listModels, lastUsage, usageLine, modelMap } from './ai.js'
import { AREA_GROUPS, groupKey } from './preset-areas.js'
import { lastContext } from './context.js'
import { loreJournals } from './libraries.js'
import { DEFAULT_CITY, chronicleCity } from './chronicle.js'
import { DEFAULT_MIX, SITE, namesConfig, parseMix, realNamesStatus, testRealNames } from './names.js'
import { getContext, getSections, getSettings, measure, mountMemoryEditor, coteriesAvailable, coteriesCount } from './memory.js'
import { newCreateState, drawCreate, bindCreate } from './create-tab.js'
import { newRosterState, drawRoster, bindRoster } from './roster-tab.js'
import { newLoreState, drawLore, bindLore } from './lore-tab.js'
import { newEncounterState, drawEncounter, bindEncounter } from './encounter-tab.js'
import { newProfileState, drawProfile, bindProfile } from './profile-tab.js'
import { newSessionState, drawSession, bindSession } from './session-tab.js'
import { newCharSumState, drawCharSum, bindCharSum } from './charsum-tab.js'
import { newCoGmState, drawCoGm, bindCoGm } from './cogm-tab.js'
import { newRegisterState, drawRegister, bindRegister } from './register-tab.js'
import { presetsCard, bindPresets } from './presets-ui.js'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

/** The Co-Storyteller's API when that module is on (it replaces the Co-GM tab), else null. */
const coStoryteller = () => (game.modules.get('vtm-chronicle-costoryteller')?.active ? game.modules.get('vtm-chronicle-costoryteller').api ?? null : null)

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

const TABS = [
  ['create', 'Create', 'fa-wand-magic-sparkles'],
  ['profile', 'Profile', 'fa-book-open'],
  ['session', 'Session', 'fa-clapperboard'],
  ['cogm', 'Co-GM', 'fa-comments'],
  ['lore', 'Lore', 'fa-scroll'],
  ['register', 'Register', 'fa-landmark'],
  ['encounter', 'Hooks', 'fa-dice-d20'],
  ['charsum', 'Summarize', 'fa-file-import'],
  ['roster', 'Roster', 'fa-users'],
  ['memory', 'Memory', 'fa-brain'],
  ['connection', 'Connection', 'fa-plug']
]

function newState () {
  return { tab: 'create', models: [], testResult: '', testOk: false, create: newCreateState(), profile: newProfileState(), session: newSessionState(), lore: newLoreState(), encounter: newEncounterState(), charsum: newCharSumState(), roster: newRosterState(), cogm: newCoGmState(), register: newRegisterState() }
}

export class ForgeApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-forge-app',
    // vtmc-window: the suite's shared glass frame from Chronicle Suite Core (harmless without it).
    classes: ['vtmc-window'],
    tag: 'div',
    window: {
      title: `${MODULE_ID}.WindowTitle`,
      icon: 'fa-solid fa-wand-magic-sparkles',
      resizable: true
    },
    position: {
      width: 820,
      height: 700
    }
  }

  static PARTS = {
    body: {
      template: `modules/${MODULE_ID}/templates/forge-app.hbs`
    }
  }

  st = newState()

  async _prepareContext (options) {
    return {}
  }

  async _onRender (context, options) {
    this.root = this.element.querySelector('.vtm-forge-root')
    await this.draw()
  }

  /** Redraw the roster if it's showing (world documents changed). */
  refreshRoster () {
    if (this.rendered && this.st.tab === 'roster') this.draw()
  }

  /** Redraw the whole body, keeping the scroll position unless `resetScroll` (e.g. after a tab change). */
  async draw ({ resetScroll = false } = {}) {
    const root = this.root
    if (!root) return
    const st = this.st
    const scroll = resetScroll ? 0 : (root.querySelector('.vtm-forge-body')?.scrollTop ?? 0)

    let body
    if (st.tab === 'create') body = drawCreate(this, gatherInfo())
    else if (st.tab === 'profile') body = drawProfile(this)
    else if (st.tab === 'session') body = drawSession(this)
    else if (st.tab === 'cogm' && coStoryteller()) body = '<section class="vtm-forge-card"><p class="vtm-forge-hint">The Co-GM is now the Co-Storyteller, in its own window.</p><div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-tab="cogm"><i class="fa-solid fa-masks-theater"></i> Open the Co-Storyteller</button></div></section>'
    else if (st.tab === 'cogm') body = drawCoGm(this)
    else if (st.tab === 'lore') body = drawLore(this)
    else if (st.tab === 'register') body = drawRegister(this)
    else if (st.tab === 'encounter') body = drawEncounter(this)
    else if (st.tab === 'charsum') body = drawCharSum(this)
    else if (st.tab === 'roster') body = drawRoster(this)
    else if (st.tab === 'memory') body = '<div class="vtm-forge-memory-host"></div>'
    else body = connectionTab(st)

    // 0.36.0: with the Co-Storyteller on, the Co-GM tab opens it instead (its own window replaces the old chat)
    const costOn = !!coStoryteller()
    const tabs = TABS.map(t => (t[0] === 'cogm' && costOn ? ['cogm', 'Co-Storyteller', 'fa-masks-theater'] : t))
    root.innerHTML = `<div class="vtm-forge-tabs">${tabs.map(([id, label, icon]) => `<button type="button" class="vtm-forge-tab ${st.tab === id ? 'active' : ''}" data-tab="${id}" ${id === 'cogm' && costOn ? 'title="Opens the Co-Storyteller in its own window"' : ''}><i class="fa-solid ${icon}"></i> ${label}${id === 'cogm' && costOn ? ' <i class="fa-solid fa-arrow-up-right-from-square vtm-forge-quiet"></i>' : ''}</button>`).join('')}</div>
      <div class="vtm-forge-body">${body}</div>${usageFooter()}`

    const bodyEl = root.querySelector('.vtm-forge-body')
    if (bodyEl) bodyEl.scrollTop = scroll
    this.bind()
  }

  bind () {
    const root = this.root
    const st = this.st
    const on = (sel, handler, ev = 'click') => root.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => handler(e, n)))
    const val = name => root.querySelector(`[name="${name}"]`)?.value

    on('[data-tab]', (e, n) => {
      keepForm(this, val)
      if (n.dataset.tab === 'cogm' && coStoryteller()) return coStoryteller().open()
      st.tab = n.dataset.tab
      this.draw({ resetScroll: true })
    })

    if (st.tab === 'create') bindCreate(this, root, on, val)
    if (st.tab === 'profile') bindProfile(this, root, on, val)
    if (st.tab === 'session') bindSession(this, root, on, val)
    if (st.tab === 'cogm' && !coStoryteller()) bindCoGm(this, root, on, val)
    if (st.tab === 'lore') bindLore(this, root, on, val)
    if (st.tab === 'register') bindRegister(this, root, on, val)
    if (st.tab === 'encounter') bindEncounter(this, root, on, val)
    if (st.tab === 'charsum') bindCharSum(this, root, on, val)
    if (st.tab === 'roster') bindRoster(this, root, on, val)

    // ---- memory
    const memoryHost = root.querySelector('.vtm-forge-memory-host')
    if (memoryHost) {
      mountMemoryEditor(memoryHost).catch(err => {
        console.error(`${MODULE_ID} |`, err)
        memoryHost.innerHTML = `<p class="vtm-forge-error">Couldn't open the memory: ${esc(err.message)}</p>`
      })
    }

    // ---- connection
    const saveConnection = async () => {
      const s = game.settings
      await s.set(MODULE_ID, 'baseUrl', val('baseUrl') ?? '')
      await s.set(MODULE_ID, 'apiKey', val('apiKey') ?? '')
      await s.set(MODULE_ID, 'model', val('model') ?? '')
      await s.set(MODULE_ID, 'notes', val('notes') ?? '')
      if (game.user.isGM && val('city') !== undefined) await s.set(MODULE_ID, 'city', String(val('city')).trim() || DEFAULT_CITY)
      await s.set(MODULE_ID, 'maxTokens', Math.max(0, Math.floor(Number(val('maxTokens'))) || 0))
      await s.set(MODULE_ID, 'reasoningEffort', val('reasoningEffort') ?? '')
      await s.set(MODULE_ID, 'reasoningMaxTokens', Math.max(0, Math.floor(Number(val('reasoningMaxTokens'))) || 0))
      // 0.59.0: Models for different things (only when the card is on screen)
      const boxes = [...root.querySelectorAll('[data-area-model]')]
      if (boxes.length) {
        const map = {}
        for (const b of boxes) { const v = String(b.value ?? '').trim(); if (v) map[b.dataset.areaModel] = v }
        await s.set(MODULE_ID, 'areaModels', JSON.stringify(map))
      }
      // 0.38.0: real names (the token and port stay in this browser; the mix and the on switch are the world's)
      if (val('realNamesToken') !== undefined) await s.set(MODULE_ID, 'realNamesToken', String(val('realNamesToken')).trim())
      if (val('realNamesPort') !== undefined) await s.set(MODULE_ID, 'realNamesPort', Math.floor(Number(val('realNamesPort'))) || 30778)
      if (game.user.isGM && val('realNamesMix') !== undefined) await s.set(MODULE_ID, 'realNamesMix', parseMix(val('realNamesMix')).length ? String(val('realNamesMix')).trim() : DEFAULT_MIX)
      if (game.user.isGM && root.querySelector('[name="realNamesOn"]')) await s.set(MODULE_ID, 'realNamesOn', !!root.querySelector('[name="realNamesOn"]').checked)
    }
    // 0.46.0: instruction presets (presets-ui.js)
    bindPresets(this, { on, val, saveConnection })
    on('[data-act="test-names"]', async () => {
      await saveConnection()
      st.namesResult = 'Asking Fantasy Name Generators through the Name Bridge… (the first visit to a page can take a few seconds)'
      st.namesOk = true
      await this.draw()
      try {
        const r = await testRealNames()
        st.namesResult = `Working. Real names are on. The site gave: ${r.names.slice(0, 5).join(', ')}…`
        st.namesOk = true
      } catch (err) {
        st.namesResult = `Not working yet: ${err.message}.`
        st.namesOk = false
      }
      this.draw()
    })
    on('[data-act="save-connection"]', async () => {
      await saveConnection()
      st.testResult = 'Saved.'
      st.testOk = true
      this.draw()
    })
    on('[data-act="load-models"]', async () => {
      await saveConnection()
      try {
        st.models = await listModels()
        st.testResult = `Found ${st.models.length} model${st.models.length === 1 ? '' : 's'}. Pick one in the Model box.`
        st.testOk = true
      } catch (err) {
        st.testResult = err.message
        st.testOk = false
      }
      this.draw()
    })
    on('[data-act="test"]', async () => {
      await saveConnection()
      st.testResult = 'Testing…'
      st.testOk = true
      await this.draw()
      try {
        const reply = await chat([{ role: 'user', content: 'Reply with the single word: ready' }], { json: false, temperature: 0, timeout: 60000, area: 'background.test' })
        st.testResult = `Connected. The model said: ${reply.trim().slice(0, 60)}`
        st.testOk = true
      } catch (err) {
        st.testResult = err.message
        st.testOk = false
      }
      this.draw()
    })
  }
}

// -------------------------------------------------------------------- views

/** Save what's typed in the Create or Lore form before a tab switch redraws it away. */
function keepForm (app, val) {
  const state = { create: app.st.create, profile: app.st.profile, session: app.st.session, lore: app.st.lore, encounter: app.st.encounter, charsum: app.st.charsum, cogm: app.st.cogm }[app.st.tab]
  if (!state) return
  for (const f of ['request', 'spcType', 'tier', 'kind', 'discipline', 'level', 'subtype', 'coterieId', 'detail', 'charType', 'ageClass', 'message', 'focus']) {
    const v = val(f)
    if (v !== undefined) state[f] = v
  }
}

/** One quiet line under every tab: what the last request was sent from, and what it cost. */
function usageFooter () {
  const u = lastUsage()
  const c = lastContext
  if (!u && !c) return ''
  const ctx = c ? `${c.mode === 'lean' ? `Memory: ${c.sections} of ${c.of} sections` : 'Memory: everything'}${c.storyChars ? ', the story so far' : ''}${c.past?.length ? `, ${c.past.length} past-session passage${c.past.length === 1 ? '' : 's'}` : ''}${c.cast?.length ? `, ${c.cast.length} of the cast` : ''}${c.orgs?.length ? `, ${c.orgs.length} organization${c.orgs.length === 1 ? '' : 's'}` : ''}${c.boons ? `, ${c.boons} boon${c.boons === 1 ? '' : 's'}` : ''}${c.threads ? `, ${c.threads} thread${c.threads === 1 ? '' : 's'}` : ''}${c.pressures ? ', the pressures' : ''}${c.lore?.length ? `, ${c.lore.length} journal passage${c.lore.length === 1 ? '' : 's'}` : ''}${c.rules?.length ? `, ${c.rules.length} rules entr${c.rules.length === 1 ? 'y' : 'ies'}` : ''}` : ''
  const cost = u ? (u.none ? 'the service reported no token count' : usageLine(u)) : ''
  return `<div class="vtm-forge-usage"><i class="fa-solid fa-gauge-simple"></i> Last request: ${esc([ctx, cost].filter(Boolean).join(' · '))}</div>`
}

/** What the Create tab's ready check reports: is everything the generators need in place? */
function gatherInfo () {
  const context = getContext()
  return {
    configured: isConfigured(),
    model: getConnection().model,
    context,
    size: measure(context),
    sectionsInUse: getSections().filter(s => s.enabled && s.text.trim()).length,
    lean: getSettings().mode === 'lean',
    loreCount: loreJournals(getSettings().lore).filter(j => j.on).length,
    coteries: { available: coteriesAvailable(), feeding: getSettings().coteries, count: coteriesCount() }
  }
}

/** 0.45.1: always offered in the Model box (ids as Anthropic's API names them), beside whatever Load models found. */
const SUGGESTED_MODELS = [['claude-opus-5-5', 'Claude Opus 5.5'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['claude-haiku-5-5', 'Claude Haiku 5.5']]

function connectionTab (st) {
  const c = getConnection()
  return `<section class="vtm-forge-card">
    <p class="vtm-forge-hint">Any OpenAI-compatible service works. These settings are saved only in this browser, never in the world.</p>
    <label class="vtm-forge-label">Service address</label>
    <input type="text" name="baseUrl" value="${esc(c.baseUrl)}" placeholder="https://your-service.example/v1">
    <label class="vtm-forge-label">API key</label>
    <input type="password" name="apiKey" value="${esc(c.apiKey)}" placeholder="Paste your key" autocomplete="off">
    <label class="vtm-forge-label">Model</label>
    <div class="vtm-forge-row"><input type="text" name="model" value="${esc(c.model)}" placeholder="model name" list="vtm-forge-models"><button type="button" data-act="load-models"><i class="fa-solid fa-list"></i> Load models</button></div>
    <datalist id="vtm-forge-models">${[...st.models, ...SUGGESTED_MODELS.filter(([id]) => !st.models.includes(id)).map(([id]) => id)].map(m => `<option value="${esc(m)}">${esc(SUGGESTED_MODELS.find(([id]) => id === m)?.[1] ?? '')}</option>`).join('')}</datalist>
    <p class="vtm-forge-hint">Click the Model box to pick from the list, or type any name. The suggestions are Claude's names on Anthropic's own API (<code>https://api.anthropic.com/v1/</code>): Opus 5.5 is <code>claude-opus-5-5</code>, Sonnet 5.5 is <code>claude-sonnet-5-5</code>. A router names them its own way; <strong>Load models</strong> lists the exact names your service uses.</p>
    <label class="vtm-forge-label">Longest reply (tokens)</label>
    <input type="number" name="maxTokens" min="0" step="500" value="${c.maxTokens || ''}" placeholder="0 = the service's own limit">
    <p class="vtm-forge-hint">Book profiles are long. If a reply is cut off, raise this (for example 8000 to 16000, within what your model allows).</p>
    <label class="vtm-forge-label">Reasoning effort</label>
    <select name="reasoningEffort"><option value="" ${!c.reasoningEffort ? 'selected' : ''}>Don't send one (default)</option>${REASONING_EFFORTS.map(e => `<option value="${e}" ${c.reasoningEffort === e ? 'selected' : ''}>${e[0].toUpperCase()}${e.slice(1)}</option>`).join('')}</select>
    <label class="vtm-forge-label">Thinking token budget</label>
    <input type="number" name="reasoningMaxTokens" min="0" step="500" value="${c.reasoningMaxTokens || ''}" placeholder="0 = don't set one">
    <p class="vtm-forge-hint">Both of these only matter for a thinking/reasoning model behind a router that reads them (e.g. OpenRouter with Claude, GPT's o-series) — leave both blank for anything else and nothing is sent. A thinking model shares ONE budget between its reasoning and its visible answer, so if replies run far longer than asked, ignore length instructions, or stop mid-answer with reasoning turned on, that's usually this: either its reasoning is leaking into the visible text (try turning reasoning ON at "Low" or "Medium" if it's currently unset), or reasoning is eating too much of "Longest reply" and starving the actual answer (set a hard, known Thinking token budget here — well under "Longest reply" — instead of leaving it to an opaque effort level). "Longest reply" must always be higher than this number.</p>
    <label class="vtm-forge-label">The chronicle's city</label>
    <input type="text" name="city" value="${esc(chronicleCity())}" placeholder="${DEFAULT_CITY}">
    <p class="vtm-forge-hint">Every prompt that names a city uses this one (its places, geography, climate and rumor mill). Saved for the whole world.</p>
    <label class="vtm-forge-label">Extra notes for this tool only</label>
    <textarea name="notes" rows="5" placeholder="Anything that should go with every request but isn't chronicle lore.">${esc(c.notes)}</textarea>
    <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="save-connection"><i class="fa-solid fa-check"></i> Save</button><button type="button" data-act="test"><i class="fa-solid fa-plug-circle-check"></i> Test connection</button></div>
    ${st.testResult ? `<p class="${st.testOk ? 'vtm-forge-status' : 'vtm-forge-error'}">${esc(st.testResult)}</p>` : ''}
  </section>
  ${modelsCard(st)}
  ${presetsCard(st)}
  ${realNamesCard(st)}`
}

/**
 * 0.59.0: a model per part of the suite. A group's box covers every area in it; an area's own box
 * (in the fold-out) wins over its group's. Empty = the main Model above. Saved with Save.
 */
function modelsCard (st) {
  const map = modelMap()
  const main = getConnection().mainModel || 'the main model'
  const box = (key, label, hint, inherit) => `<label class="vtm-forge-label" title="${esc(hint ?? '')}">${esc(label)}</label>
    <input type="text" data-area-model="${esc(key)}" value="${esc(map[key] ?? '')}" placeholder="${esc(inherit)}" list="vtm-forge-models">`
  const set = Object.keys(map).length
  return `<section class="vtm-forge-card">
    <h3 class="vtm-forge-label"><i class="fa-solid fa-microchip"></i> Models for different things</h3>
    <p class="vtm-forge-hint">Leave a box empty to use the main Model above (${esc(main)}). A group's box covers everything in it; open a group to give one part its own model. Use the names exactly as your service lists them (<strong>Load models</strong>). Saved in this browser with <strong>Save</strong>.${set ? ` ${set} set now.` : ''}</p>
    ${AREA_GROUPS.map(g => {
      const gk = groupKey(g.group)
      const groupModel = map[gk] || main
      const own = g.areas.filter(a => map[a.id]).length
      return `${box(gk, g.group, g.areas.map(a => a.label).join(', '), main)}
      <details class="vtm-forge-fold"${own ? ' open' : ''}><summary>Parts of ${esc(g.group)}${own ? ` (${own} with their own model)` : ''}</summary>
        ${g.areas.map(a => box(a.id, a.label, a.hint, groupModel)).join('')}
      </details>`
    }).join('')}
  </section>`
}

/** 0.38.0: real names from Fantasy Name Generators, through the same Name Bridge the Ashenfell Athenaeum uses. */
function realNamesCard (st) {
  const n = namesConfig()
  const s = realNamesStatus()
  return `<section class="vtm-forge-card">
    <h3>Real names</h3>
    <p class="vtm-forge-hint">Characters made in Book Profile and Create get real names from the <a href="${SITE}#realNames" target="_blank" rel="noopener">Real Names</a> pages of Fantasy Name Generators: for each character the AI first picks, from the whole section, the page that matches their ethnicity and heritage (and their era, for someone Embraced long ago) and the pages for the people around them; the character's name is then chosen from a few unused names of that page. A name is never given twice. It needs the Name Bridge running on this computer (Ashenfell's <code>tools/namebridge</code>, "Start Name Bridge.cmd") and Chrome open with the Ashenfell Names extension.</p>
    <label class="vtm-forge-check"><input type="checkbox" name="realNamesOn" ${n.on ? 'checked' : ''}> Use real names (switched on by the first test that works)</label>
    <label class="vtm-forge-label">Name Bridge token</label>
    <input type="password" name="realNamesToken" value="${esc(n.token)}" placeholder="Paste the token from the Name Bridge's window" autocomplete="off">
    <label class="vtm-forge-label">Name Bridge port</label>
    <input type="number" name="realNamesPort" min="1" max="65535" value="${n.port}">
    <label class="vtm-forge-label">Fallback mix (used only when the AI cannot pick: one Real Names page and its share per line)</label>
    <textarea name="realNamesMix" rows="4" placeholder="${esc(DEFAULT_MIX)}">${esc(n.mix)}</textarea>
    <p class="vtm-forge-hint">The page's address on the site and a number, e.g. <code>italian-names.php 10</code>. Only used if the page-picking call fails. Saved for the whole world.</p>
    <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="save-connection"><i class="fa-solid fa-check"></i> Save</button><button type="button" data-act="test-names"><i class="fa-solid fa-signature"></i> Test real names</button><span class="vtm-forge-quiet">${s.stocked} in stock, ${s.used} given out</span></div>
    ${st.namesResult ? `<p class="${st.namesOk ? 'vtm-forge-status' : 'vtm-forge-error'}">${esc(st.namesResult)}</p>` : ''}
  </section>`
}
