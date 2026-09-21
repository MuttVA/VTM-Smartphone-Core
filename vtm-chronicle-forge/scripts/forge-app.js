/**
 * VtM Chronicle Suite — Forge: the window
 *
 * One ApplicationV2 window whose body is drawn with string templates and
 * re-bound after every redraw — the same approach the DnD Bestiary/Essence
 * modules use, just hosted in a standalone window instead of the Slate shell.
 * State lives on the app instance so it survives re-renders.
 */

import { MODULE_ID, chat, getConnection, isConfigured, listModels } from './ai.js'
import { getContext, getSections, getSettings, measure, mountMemoryEditor, coteriesAvailable, coteriesCount } from './memory.js'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

const TABS = [
  ['create', 'Create', 'fa-wand-magic-sparkles'],
  ['memory', 'Memory', 'fa-brain'],
  ['connection', 'Connection', 'fa-plug']
]

function newState () {
  return { tab: 'create', models: [], testResult: '', testOk: false, showContext: false }
}

export class ForgeApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-forge-app',
    tag: 'div',
    window: {
      title: `${MODULE_ID}.WindowTitle`,
      icon: 'fa-solid fa-wand-magic-sparkles',
      resizable: true
    },
    position: {
      width: 780,
      height: 660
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

  /** Redraw the whole body, keeping the scroll position unless `resetScroll` (e.g. after a tab change). */
  async draw ({ resetScroll = false } = {}) {
    const root = this.root
    if (!root) return
    const st = this.st
    const scroll = resetScroll ? 0 : (root.querySelector('.vtm-forge-body')?.scrollTop ?? 0)

    let body
    if (st.tab === 'create') body = createTab(st, gatherInfo())
    else if (st.tab === 'memory') body = '<div class="vtm-forge-memory-host"></div>'
    else body = connectionTab(st)

    root.innerHTML = `<div class="vtm-forge-tabs">${TABS.map(([id, label, icon]) => `<button type="button" class="vtm-forge-tab ${st.tab === id ? 'active' : ''}" data-tab="${id}"><i class="fa-solid ${icon}"></i> ${label}</button>`).join('')}</div>
      <div class="vtm-forge-body">${body}</div>`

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
      st.tab = n.dataset.tab
      this.draw({ resetScroll: true })
    })

    // ---- create (readiness)
    on('[data-act="toggle-context"]', () => {
      st.showContext = !st.showContext
      this.draw()
    })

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
    }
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
        const reply = await chat([{ role: 'user', content: 'Reply with the single word: ready' }], { json: false, temperature: 0, timeout: 60000 })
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

/** What the Create tab reports: is everything the generators need in place? */
function gatherInfo () {
  const context = getContext()
  return {
    configured: isConfigured(),
    model: getConnection().model,
    context,
    size: measure(context),
    sectionsInUse: getSections().filter(s => s.enabled && s.text.trim()).length,
    coteries: { available: coteriesAvailable(), feeding: getSettings().coteries, count: coteriesCount() }
  }
}

function createTab (st, info) {
  const check = (ok, text) => `<li class="${ok ? 'ok' : 'bad'}"><i class="fa-solid ${ok ? 'fa-circle-check' : 'fa-circle-xmark'}"></i> ${text}</li>`
  const c = info.coteries
  const coteriesLine = !c.available
    ? '<li class="quiet"><i class="fa-solid fa-circle-minus"></i> Coteries module not active (optional).</li>'
    : c.feeding
      ? check(true, `Coteries: ${c.count} coterie${c.count === 1 ? '' : 's'} with domain info feeding the memory.`)
      : '<li class="quiet"><i class="fa-solid fa-circle-minus"></i> Coteries feed is switched off (Memory tab).</li>'
  return `
    ${info.configured ? '' : '<p class="vtm-forge-warn"><i class="fa-solid fa-triangle-exclamation"></i> Set up the AI connection first. <button type="button" data-tab="connection">Open Connection</button></p>'}
    <section class="vtm-forge-card">
      <h3>Ready check</h3>
      <ul class="vtm-forge-checks">
        ${check(info.configured, info.configured ? `AI connection set up (model: ${esc(info.model)}).` : 'AI connection not set up yet.')}
        ${check(info.sectionsInUse > 0, info.sectionsInUse > 0 ? `Chronicle Memory: ${info.sectionsInUse} section${info.sectionsInUse === 1 ? '' : 's'} in use, about ${info.size.tokens.toLocaleString()} tokens sent with each request.` : 'Chronicle Memory is empty — the AI will have nothing about your chronicle to go on. Add some in the Memory tab.')}
        ${coteriesLine}
      </ul>
      <div class="vtm-forge-row"><button type="button" data-act="toggle-context"><i class="fa-solid fa-eye"></i> ${st.showContext ? 'Hide' : 'Show'} what the AI will receive</button></div>
      ${st.showContext ? `<pre class="vtm-forge-context">${esc(info.context || '(nothing yet — add text in the Memory tab)')}</pre>` : ''}
    </section>
    <section class="vtm-forge-card">
      <h3>Generators</h3>
      <p class="vtm-forge-hint">The SPC, Discipline power, merit/flaw and gear generators are coming in the next updates. This first version sets up the two things they all depend on: your AI connection and your Chronicle Memory.</p>
    </section>`
}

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
    <datalist id="vtm-forge-models">${st.models.map(m => `<option value="${esc(m)}"></option>`).join('')}</datalist>
    <label class="vtm-forge-label">Extra notes for this tool only</label>
    <textarea name="notes" rows="5" placeholder="Anything that should go with every request but isn't chronicle lore.">${esc(c.notes)}</textarea>
    <div class="vtm-forge-row"><button type="button" class="vtm-forge-primary" data-act="save-connection"><i class="fa-solid fa-check"></i> Save</button><button type="button" data-act="test"><i class="fa-solid fa-plug-circle-check"></i> Test connection</button></div>
    ${st.testResult ? `<p class="${st.testOk ? 'vtm-forge-status' : 'vtm-forge-error'}">${esc(st.testResult)}</p>` : ''}
  </section>`
}
