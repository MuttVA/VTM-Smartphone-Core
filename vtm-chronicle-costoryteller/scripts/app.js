/**
 * VtM Chronicle Suite — Co-Storyteller: the workspace window
 *
 * One ApplicationV2 window: saved conversations down the side, and seven
 * tabs. Overview is the chronicle loop that ties the others together
 * (overview-tab.js). City is the city build board (city-tab.js), Prep the session prep
 * (prep-tab.js), Tonight the run-the-night view (live-tab.js). Talk is the conversation itself (streamed replies, what it looked up,
 * the cards it proposes, read-aloud passages that can go to chat on a card).
 * Library is the reference material it has read and remembered. Persona is
 * who it is, how deep it digs by default, and how it uses tools. Drawn with
 * template strings and re-bound after each draw, like the Forge.
 */

import { PARTS, DEFAULT_PARTS, whatIsThere, startFresh, lastArchive, restoreLast } from './reset.js'
import { chronicleCity, isConfigured, getConnection, lastUsage, usageLine, coteriesList, readAttachment, forgeApi } from './forge-bridge.js'
import { runTurn, toolMode } from './agent.js'
import { applyCard, undoCard } from './apply.js'
import { chronicleLoop } from './loop.js'
import { loopSnapshot } from './loop-world.js'
import { CARD_TYPES, cardFromForm, blankCard } from './cards.js'
import { DEFAULT_PERSONA, DEPTHS, STARTERS } from './persona.js'
import { renderMarkdown, escapeHtml as esc } from './markdown.js'
import { addFile, rememberItem } from './library.js'
import { newCityState, drawCity, bindCity } from './city-tab.js'
import { newPrepState, drawPrep, bindPrep } from './prep-tab.js'
import { newLiveState, drawLive, bindLive } from './live-tab.js'
import { drawOverview, bindOverview } from './overview-tab.js'
import { openRunner } from './runner-app.js'
import { MODULE_ID, newConversation, listConversations, loadConversation, saveConversation, renameConversation, pinConversation, deleteConversation, listLibrary, updateLibraryItem, deleteLibraryItem } from './store.js'

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api

const L = (k, data) => (data ? game.i18n.format(`${MODULE_ID}.${k}`, data) : game.i18n.localize(`${MODULE_ID}.${k}`))
const setting = (k, fallback) => { try { return game.settings.get(MODULE_ID, k) } catch { return fallback } }
const when = t => {
  if (!t) return ''
  const d = new Date(t)
  const today = new Date()
  return d.toDateString() === today.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' })
}

const SAVE_DECIDED = 'Look back over this whole conversation. Propose a card for every decision we made and every fact we settled that is not already in the chronicle: city board entries (marked agreed), Memory sections, threads, Register entries, boons, GM notes on characters, new SPCs, Forge Lore places and journal pages. Update what exists instead of duplicating it (look it up first). Then list in a few lines what you put on cards and anything we left undecided.'

// 0.11: three places up front; the rest under the gear
const TABS = [['run', 'fa-book-skull'], ['talk', 'fa-comments'], ['prep', 'fa-clapperboard'], ['live', 'fa-moon']]
const MORE = [['overview', 'fa-compass'], ['city', 'fa-city'], ['library', 'fa-book-bookmark'], ['persona', 'fa-sliders']]

export class CoStorytellerApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'vtm-costoryteller',
    classes: ['vtmc-window', 'vtm-cost-window'],
    tag: 'div',
    window: { title: `${MODULE_ID}.WindowTitle`, icon: 'fa-solid fa-masks-theater', resizable: true },
    position: { width: 1080, height: 780 }
  }

  static PARTS = { body: { template: `modules/${MODULE_ID}/templates/app.hbs` } }

  tab = 'talk'
  moreOpen = false
  loopSteps = []
  loopBusy = false
  loopError = ''
  convo = null
  draft = ''
  attachments = []
  depth = setting('depth', 'normal')
  busy = ''
  error = ''
  live = null // { text, trace: [], cards: [] } while a turn runs
  filter = ''
  libBusy = ''
  libNote = ''
  rememberOnAdd = true
  abort = null
  renaming = false
  city = newCityState()
  prep = newPrepState()
  tonight = newLiveState()

  async _prepareContext () { return {} }

  async _onRender () {
    this.root = this.element.querySelector('.vtm-cost-root')
    if (!this.convo) this.openConversation(setting('lastConversation', ''), { draw: false })
    this.draw()
  }

  // ----------------------------------------------------------- conversations

  openConversation (id, { draw = true } = {}) {
    if (this.busy) return
    this.convo = (id && loadConversation(id)) || newConversation({ depth: this.depth })
    this.error = ''
    this.renaming = false
    if (this.convo.depth) this.depth = this.convo.depth
    if (this.convo.id) game.settings.set(MODULE_ID, 'lastConversation', this.convo.id)
    if (draw) this.draw({ toBottom: true })
  }

  async save () {
    if (!this.convo?.messages.length) return
    this.convo.depth = this.depth
    this.convo.id = await saveConversation(this.convo, { name: setting('personaName', '') || L('DefaultName') })
    if (!this.convo.title) this.convo.title = loadConversation(this.convo.id)?.title ?? ''
    game.settings.set(MODULE_ID, 'lastConversation', this.convo.id)
  }

  // ------------------------------------------------------------------ draw

  draw ({ toBottom = false } = {}) {
    const root = this.root
    if (!root) return
    const thread = root.querySelector('.vtm-cost-thread')
    const nearBottom = thread ? thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80 : true
    const scroll = root.querySelector('.vtm-cost-scroll')?.scrollTop ?? 0
    root.innerHTML = `${this.sidebar()}<main class="vtm-cost-main">${this.topbar()}<div class="vtm-cost-body">${this.tab === 'overview' ? drawOverview(this) : this.tab === 'talk' ? this.talk() : this.tab === 'city' ? drawCity(this) : this.tab === 'prep' ? drawPrep(this) : this.tab === 'live' ? drawLive(this) : this.tab === 'library' ? this.library() : this.persona()}</div>${this.footer()}</main>`
    const t = root.querySelector('.vtm-cost-thread')
    if (t) t.scrollTop = toBottom || nearBottom ? t.scrollHeight : t.scrollTop
    const s = root.querySelector('.vtm-cost-scroll')
    if (s) s.scrollTop = scroll
    this.bind()
  }

  sidebar () {
    const q = this.filter.toLowerCase()
    const items = listConversations().filter(c => !q || c.title.toLowerCase().includes(q))
    const row = c => `<li class="vtm-cost-convo ${this.convo?.id === c.id ? 'is-active' : ''}" data-open="${c.id}" title="${esc(c.title)}">
      <span class="vtm-cost-convo-title">${c.pinned ? '<i class="fa-solid fa-thumbtack"></i> ' : ''}${esc(c.title)}</span>
      <span class="vtm-cost-convo-meta">${when(c.updated)} · ${c.count}</span>
      <span class="vtm-cost-convo-acts"><button type="button" data-pin="${c.id}" data-pinned="${c.pinned}" title="${L(c.pinned ? 'Unpin' : 'Pin')}"><i class="fa-solid fa-thumbtack"></i></button><button type="button" data-del="${c.id}" title="${L('Delete')}"><i class="fa-solid fa-trash"></i></button></span>
    </li>`
    return `<aside class="vtm-cost-side">
      <button type="button" class="vtm-cost-btn vtm-cost-new" data-act="new" ${this.busy ? 'disabled' : ''}><i class="fa-solid fa-plus"></i> ${L('NewConversation')}</button>
      <input type="search" class="vtm-cost-input" name="filter" value="${esc(this.filter)}" placeholder="${L('SearchConversations')}">
      <ul class="vtm-cost-convos">${items.map(row).join('') || `<li class="vtm-cost-quiet">${L('NoConversations')}</li>`}</ul>
    </aside>`
  }

  topbar () {
    const title = this.convo?.title || (this.convo?.messages.length ? '…' : L('NewConversation'))
    const name = setting('personaName', '') || L('DefaultName')
    const where = coteriesList()
    const head = this.tab !== 'talk'
      ? `<h2 class="vtm-cost-title">${this.tab === 'overview' ? L('Loop.Title') : this.tab === 'library' ? L('LibraryTitle') : this.tab === 'city' ? L('CityTitle', { city: esc(chronicleCity()) }) : this.tab === 'prep' ? L('PrepTitle') : this.tab === 'live' ? L('LiveTitle') : L('PersonaTitle', { name: esc(name) })}</h2>`
      : this.renaming
        ? `<input type="text" class="vtm-cost-input vtm-cost-title-input" name="title" value="${esc(this.convo?.title ?? '')}" autofocus>`
        : `<h2 class="vtm-cost-title" ${this.convo?.id ? `data-act="rename" title="${L('Rename')}"` : ''}>${esc(title)}</h2>`
    return `<header class="vtm-cost-top">
      <nav class="vtm-cost-tabs">${TABS.map(([id, icon]) => `<button type="button" class="vtm-cost-tab ${this.tab === id ? 'is-active' : ''}" data-tab="${id}"><i class="fa-solid ${icon}"></i> ${L(`Tab.${id}`)}</button>`).join('')}<button type="button" class="vtm-cost-tab vtm-cost-gear ${MORE.some(([id]) => id === this.tab) || this.moreOpen ? 'is-active' : ''}" data-act="more" title="${L('More')}"><i class="fa-solid fa-gear"></i></button>${this.moreOpen || MORE.some(([id]) => id === this.tab) ? `<span class="vtm-cost-more">${MORE.map(([id, icon]) => `<button type="button" class="vtm-cost-tab is-small ${this.tab === id ? 'is-active' : ''}" data-tab="${id}"><i class="fa-solid ${icon}"></i> ${L(`Tab.${id}`)}</button>`).join('')}</span>` : ''}</nav>
      ${head}
      ${this.tab === 'talk' && where.length ? `<select class="vtm-cost-input vtm-cost-where" name="coterieId" ${this.convo?.messages.length ? `disabled title="${L('WhereLocked')}"` : ''}><option value="">${L('Anywhere')}</option>${where.map(c => `<option value="${esc(c.id)}" ${this.convo?.coterieId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
    </header>`
  }

  footer () {
    const u = lastUsage()
    const mode = toolMode() === 'json' ? L('ModeJson') : L('ModeNative')
    const model = getConnection().model
    return `<footer class="vtm-cost-foot"><span><i class="fa-solid fa-plug"></i> ${model ? esc(model) : L('NoModel')} · ${mode}</span>${u && !u.none ? `<span><i class="fa-solid fa-gauge-simple"></i> ${esc(usageLine(u))}</span>` : ''}</footer>`
  }

  // ------------------------------------------------------------------ talk

  talk () {
    const configured = isConfigured()
    const msgs = this.convo?.messages ?? []
    const name = setting('personaName', '') || L('DefaultName')
    const bubbles = msgs.map((m, i) => (m.role === 'user' ? this.userBubble(m) : this.replyBubble(m, i, name))).join('')
    const live = this.live ? this.liveBubble(name) : ''
    const empty = !msgs.length && !this.live
      ? `<div class="vtm-cost-empty"><i class="fa-solid fa-masks-theater"></i><p>${L('EmptyHint', { name: esc(name) })}</p><div class="vtm-cost-starters">${STARTERS.map(([icon, label, text], i) => `<button type="button" class="vtm-cost-starter" data-starter="${i}" title="${esc(text)}"><i class="fa-solid ${icon}"></i> ${esc(label)}</button>`).join('')}</div></div>`
      : ''
    const chips = this.attachments.map((a, i) => `<li class="vtm-cost-chip ${a.error ? 'is-bad' : ''}" title="${esc(a.error || '')}"><i class="fa-solid ${a.kind === 'image' ? 'fa-image' : a.kind === 'pdf' ? 'fa-file-pdf' : 'fa-file-lines'}"></i> ${esc(a.name)}<button type="button" data-keep="${i}" title="${L('KeepInLibrary')}"><i class="fa-solid fa-book-bookmark"></i></button><button type="button" data-detach="${i}"><i class="fa-solid fa-xmark"></i></button></li>`).join('')
    return `${configured ? '' : `<p class="vtm-cost-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${L('NotConfigured')} <button type="button" class="vtm-cost-btn" data-act="open-forge">${L('OpenForge')}</button></p>`}
      ${this.statusLine()}
      <div class="vtm-cost-thread">${empty}${bubbles}${live}</div>
      <div class="vtm-cost-composer">
        ${chips ? `<ul class="vtm-cost-chips">${chips}</ul>` : ''}
        <textarea class="vtm-cost-input" name="draft" rows="3" placeholder="${L('Placeholder')}" ${this.busy ? 'disabled' : ''}>${esc(this.draft)}</textarea>
        <div class="vtm-cost-row">
          <span class="vtm-cost-quiet vtm-cost-autodepth" title="${L('AutoDepthHint')}"><i class="fa-solid fa-wand-magic-sparkles"></i> ${L('AutoDepth')}</span>
          <label class="vtm-cost-btn vtm-cost-ghost vtm-cost-filepick ${this.busy ? 'is-disabled' : ''}" title="${L('AttachHint')}"><i class="fa-solid fa-paperclip"></i><input type="file" name="attach" multiple accept=".pdf,.txt,.md,.markdown,.json,image/*" ${this.busy ? 'disabled' : ''}></label>
          <span class="vtm-cost-grow"></span>
          ${msgs.length ? `<button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="decided" ${this.busy || !configured ? 'disabled' : ''} title="${L('SaveDecidedHint')}"><i class="fa-solid fa-box-archive"></i> ${L('SaveDecided')}</button>` : ''}
          ${this.busy ? `<button type="button" class="vtm-cost-btn vtm-cost-danger" data-act="stop"><i class="fa-solid fa-stop"></i> ${L('Stop')}</button>` : `<button type="button" class="vtm-cost-btn vtm-cost-primary" data-act="send" ${configured ? '' : 'disabled'}><i class="fa-solid fa-paper-plane"></i> ${L('Send')}</button>`}
        </div>
        ${this.busy ? `<p class="vtm-cost-status"><i class="fa-solid fa-spinner fa-spin"></i> <span>${esc(this.busy)}</span></p>` : ''}
        ${this.error ? `<p class="vtm-cost-error">${esc(this.error)}</p>` : ''}
      </div>`
  }

  // 0.11: the Overview's next step, as one line over Talk
  statusLine () {
    if (this.busy && this._status) return this._status
    this._status = this.statusLineNow()
    return this._status
  }

  statusLineNow () {
    let loop
    try { loop = chronicleLoop(loopSnapshot()) } catch { return '' }
    this.loopSteps = [loop.next, ...loop.also]
    const stages = loop.stages.map(st => `<span class="vtm-cost-dot is-${st.state}" title="${esc(L(`Loop.Stage.${st.id}`))}: ${esc(st.line ?? st.state)}"></span>`).join('')
    return `<div class="vtm-cost-statusline">${stages}<span class="vtm-cost-quiet">${L('Loop.Next')}</span> <b>${esc(loop.next.label)}</b><span class="vtm-cost-grow"></span><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-loop="0" ${this.loopBusy ? 'disabled' : ''}><i class="fa-solid fa-arrow-right"></i> ${L('Loop.Go')}</button>${loop.also.length ? `<button type="button" class="vtm-cost-link" data-tab="overview">${L('Loop.MoreWaiting', { n: loop.also.length })}</button>` : ''}</div>`
  }

  userBubble (m) {
    return `<div class="vtm-cost-msg is-user"><div class="vtm-cost-bubble">${esc(m.display ?? '').replace(/\n/g, '<br>')}${m.files?.length ? `<div class="vtm-cost-files">${m.files.map(f => `<span><i class="fa-solid fa-paperclip"></i> ${esc(f)}</span>`).join('')}</div>` : ''}</div></div>`
  }

  replyBubble (m, i, name) {
    const { html } = renderMarkdown(m.content, { readAloudButton: `<button type="button" class="vtm-cost-tochat" data-tochat="${i}:{i}" title="${L('ToChatHint')}"><i class="fa-solid fa-comment-dots"></i> ${L('ToChat')}</button>` })
    return `<div class="vtm-cost-msg is-reply ${this.fresh === m.at ? 'is-fresh' : ''}">
      <div class="vtm-cost-who"><i class="fa-solid fa-masks-theater"></i> ${esc(name)}${m.depth ? ` <span class="vtm-cost-quiet">· ${L(`Depth.${m.depth}`)}</span>` : ''}</div>
      ${m.trace?.length ? `<details class="vtm-cost-trace"><summary><i class="fa-solid fa-magnifying-glass"></i> ${L('LookedUp', { n: m.trace.length })}</summary><ul>${m.trace.map(t => `<li>${esc(t)}</li>`).join('')}</ul></details>` : ''}
      <div class="vtm-cost-prose">${html}</div>
      ${(m.cards ?? []).map(c => this.card(c, i)).join('')}
      <div class="vtm-cost-msg-acts"><button type="button" data-copy="${i}" title="${L('Copy')}"><i class="fa-solid fa-copy"></i></button><button type="button" data-memo="${i}" title="${L('ToMemoryHint')}"><i class="fa-solid fa-brain"></i></button><button type="button" data-npc="${i}" title="${L('ToNpcHint')}"><i class="fa-solid fa-user-secret"></i></button></div>
    </div>`
  }

  liveBubble (name) {
    const { html } = renderMarkdown(this.live.text)
    return `<div class="vtm-cost-msg is-reply is-live">
      <div class="vtm-cost-who"><i class="fa-solid fa-masks-theater vtmc-pulse"></i> ${esc(name)}</div>
      ${this.live.trace.length ? `<ul class="vtm-cost-livetrace">${this.live.trace.map(t => `<li><i class="fa-solid fa-magnifying-glass"></i> ${esc(t)}</li>`).join('')}</ul>` : ''}
      <div class="vtm-cost-prose vtm-cost-stream">${html || '<span class="vtm-cost-dots"><i></i><i></i><i></i></span>'}</div>
      ${this.live.cards.length ? `<p class="vtm-cost-quiet"><i class="fa-solid fa-layer-group"></i> ${L('CardsComing', { n: this.live.cards.length })}</p>` : ''}
    </div>`
  }

  card (c, mi) {
    const t = CARD_TYPES[c.type]
    if (!t) return ''
    const head = `<header><i class="fa-solid ${t.icon}"></i> <span class="vtm-cost-card-kind">${L(`Card.${c.type}`)}</span> <strong>${esc(t.title(c.data))}</strong><span class="vtm-cost-card-state is-${c.status}">${L(`State.${c.status}`)}</span></header>`
    if (c.status !== 'pending' && !c.open) {
      return `<div class="vtm-cost-card is-${c.status}" data-card="${mi}:${c.id}">${head}${c.result ? `<p class="vtm-cost-card-result">${c.auto ? `<i class="fa-solid fa-bolt" title="${esc(L('AutoApplied'))}"></i> ` : ''}${esc(c.result)}</p>` : ''}<button type="button" class="vtm-cost-link" data-cardopen="${mi}:${c.id}">${L('ShowCard')}</button>${c.auto && c.undo && c.status === 'applied' ? ` <button type="button" class="vtm-cost-link" data-undo="${mi}:${c.id}"><i class="fa-solid fa-rotate-left"></i> ${L('Undo')}</button>` : ''}</div>`
    }
    const field = ([key, label, kind, options]) => {
      const v = Array.isArray(c.data[key]) ? c.data[key].join(', ') : c.data[key] ?? ''
      const name = `data-f="${key}"`
      const dis = c.status !== 'pending' ? 'disabled' : ''
      const input = kind === 'area'
        ? `<textarea class="vtm-cost-input" ${name} rows="${Math.min(12, Math.max(2, Math.ceil(String(v).length / 90)))}" ${dis}>${esc(v)}</textarea>`
        : kind === 'select'
          ? `<select class="vtm-cost-input" ${name} ${dis}>${options.map(o => `<option value="${esc(o)}" ${String(v) === String(o) ? 'selected' : ''}>${esc(o || '—')}</option>`).join('')}</select>`
          : `<input class="vtm-cost-input" type="${kind === 'number' ? 'number' : 'text'}" ${name} value="${esc(v)}" ${dis}>`
      return `<label class="vtm-cost-field ${kind === 'area' ? 'is-wide' : ''}"><span>${esc(label)}</span>${input}</label>`
    }
    return `<div class="vtm-cost-card is-${c.status} ${c.type === 'chat' || t.outward ? 'is-outward' : ''}" data-card="${mi}:${c.id}">
      ${head}
      ${c.why ? `<p class="vtm-cost-card-why">${esc(c.why)}</p>` : ''}
      ${c.type === 'chat' ? `<p class="vtm-cost-card-warn"><i class="fa-solid fa-eye"></i> ${L('ChatWarn')}</p>` : t.outward ? `<p class="vtm-cost-card-warn"><i class="fa-solid fa-mobile-screen"></i> ${L('PhoneWarn')}</p>` : ''}
      <div class="vtm-cost-fields">${t.fields.map(field).join('')}</div>
      ${c.error ? `<p class="vtm-cost-error">${esc(c.error)}</p>` : ''}
      ${c.result ? `<p class="vtm-cost-card-result">${esc(c.result)}</p>` : ''}
      <footer>${c.status === 'pending' ? `<button type="button" class="vtm-cost-btn vtm-cost-primary" data-apply="${mi}:${c.id}" ${c.applying ? 'disabled' : ''}><i class="fa-solid ${c.applying ? 'fa-spinner fa-spin' : 'fa-check'}"></i> ${L(c.type === 'chat' ? 'ApplyChat' : t.outward ? 'ApplyPhone' : 'Apply')}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-dismiss="${mi}:${c.id}">${L('Dismiss')}</button>` : `<button type="button" class="vtm-cost-link" data-cardopen="${mi}:${c.id}">${L('HideCard')}</button>`}</footer>
    </div>`
  }

  // --------------------------------------------------------------- library

  library () {
    const items = listLibrary()
    const row = it => `<div class="vtm-cost-ref ${it.on ? '' : 'is-off'}" data-ref="${it.id}">
      <div class="vtm-cost-ref-head">
        ${it.kind === 'image' && it.img ? `<img src="${esc(it.img)}" alt="">` : `<i class="fa-solid ${it.kind === 'pdf' ? 'fa-file-pdf' : 'fa-file-lines'}"></i>`}
        <div><strong>${esc(it.name)}</strong><span class="vtm-cost-quiet">${it.kind === 'image' ? L('Image') : L('Words', { n: Math.round(it.chars / 6).toLocaleString() })} · ${it.remembered ? L('Remembered') : L('NotRemembered')} · ${when(it.at)}</span></div>
        <span class="vtm-cost-grow"></span>
        <label class="vtm-cost-switch" title="${L('InUseHint')}"><input type="checkbox" data-refon="${it.id}" ${it.on ? 'checked' : ''}> ${L('InUse')}</label>
        <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-remember="${it.id}" ${this.libBusy ? 'disabled' : ''} title="${L('RememberHint')}"><i class="fa-solid fa-brain"></i> ${L(it.remembered ? 'RememberAgain' : 'Remember')}</button>
        <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-refdel="${it.id}" title="${L('Delete')}"><i class="fa-solid fa-trash"></i></button>
      </div>
      <label class="vtm-cost-field is-wide"><span>${L('WhatItRemembers')}</span><textarea class="vtm-cost-input" data-refdigest="${it.id}" rows="${it.digest ? 5 : 2}" placeholder="${L('DigestPlaceholder')}">${esc(it.digest)}</textarea></label>
      ${it.keywords.length ? `<div class="vtm-cost-keys">${it.keywords.map(k => `<span class="vtm-cost-key">${esc(k)}</span>`).join('')}</div>` : ''}
    </div>`
    return `<div class="vtm-cost-scroll">
      <p class="vtm-cost-hint">${L('LibraryHint')}</p>
      <label class="vtm-cost-drop ${this.libBusy ? 'is-busy' : ''}"><i class="fa-solid ${this.libBusy ? 'fa-spinner fa-spin' : 'fa-cloud-arrow-up'}"></i> <span>${esc(this.libBusy || L('DropHere'))}</span><input type="file" name="libfiles" multiple accept=".pdf,.txt,.md,.markdown,.json,image/*" ${this.libBusy ? 'disabled' : ''}></label>
      <label class="vtm-cost-switch"><input type="checkbox" name="rememberOnAdd" ${this.rememberOnAdd ? 'checked' : ''}> ${L('RememberOnAdd')}</label>
      ${this.libNote ? `<p class="vtm-cost-status">${esc(this.libNote)}</p>` : ''}
      ${items.map(row).join('') || `<p class="vtm-cost-quiet">${L('LibraryEmpty')}</p>`}
    </div>`
  }

  // --------------------------------------------------------------- persona

  persona () {
    const mode = setting('toolMode', 'auto')
    const learned = Object.entries(setting('learnedModes', {}) ?? {}).filter(([, v]) => v === 'json').map(([m]) => m)
    return `<div class="vtm-cost-scroll vtm-cost-form">
      <label class="vtm-cost-field is-wide"><span>${L('PersonaName')}</span><input class="vtm-cost-input" type="text" name="personaName" value="${esc(setting('personaName', ''))}" placeholder="${L('DefaultName')}"></label>
      <label class="vtm-cost-field is-wide"><span>${L('PersonaText')}</span><textarea class="vtm-cost-input vtm-cost-persona" name="persona" rows="16" placeholder="${esc(DEFAULT_PERSONA)}">${esc(setting('persona', ''))}</textarea></label>
      <p class="vtm-cost-hint">${L('PersonaHint')}</p>
      <div class="vtm-cost-row"><button type="button" class="vtm-cost-btn vtm-cost-primary" data-act="save-persona"><i class="fa-solid fa-check"></i> ${L('Save')}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="fill-persona">${L('StartFromDefault')}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="clear-persona">${L('UseDefault')}</button></div>
      <hr>
      <details class="vtm-cost-advanced"><summary>${L('Advanced')}</summary>
      <label class="vtm-cost-field"><span>${L('ToolModeLabel')}</span><select class="vtm-cost-input" name="toolMode">${['auto', 'native', 'json'].map(m => `<option value="${m}" ${mode === m ? 'selected' : ''}>${L(`ToolMode.${m}`)}</option>`).join('')}</select></label>
      <p class="vtm-cost-hint">${L('ToolModeHint')}${learned.length ? ` ${L('Learned', { models: esc(learned.join(', ')) })} <button type="button" class="vtm-cost-link" data-act="forget-learned">${L('Forget')}</button>` : ''}</p>
      <label class="vtm-cost-switch"><input type="checkbox" name="includeTable" ${setting('includeTable', true) ? 'checked' : ''}> ${L('IncludeTable')}</label>
      </details>
      <hr>
      <p class="vtm-cost-hint">${L('ConnectionHint', { model: esc(getConnection().model || L('NoModel')) })} <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="open-forge">${L('OpenForge')}</button></p>
      ${this.freshPanel()}
    </div>`
  }

  // 0.10: Start fresh (a soft reset that archives instead of deleting)
  freshPanel () {
    const there = whatIsThere()
    const last = lastArchive()
    return `<hr><section class="vtm-cost-fresh">
      <h3><i class="fa-solid fa-broom"></i> ${L('Fresh.Title')}</h3>
      <p class="vtm-cost-hint">${L('Fresh.Hint')}</p>
      ${Object.entries(PARTS).map(([id, [, label]]) => `<label class="vtm-cost-switch"><input type="checkbox" name="fresh-${id}" ${DEFAULT_PARTS.includes(id) ? 'checked' : ''}> ${esc(label)} <span class="vtm-cost-quiet">(${there[id] ? esc(L(`Fresh.Count.${id}`, { n: there[id] })) : L('Fresh.Empty')})</span></label>`).join('')}
      <p class="vtm-cost-hint">${L('Fresh.Kept')}</p>
      <div class="vtm-cost-row"><button type="button" class="vtm-cost-btn" data-act="fresh-start"><i class="fa-solid fa-broom"></i> ${L('Fresh.Go')}</button>${last ? `<button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="fresh-restore" title="${esc(last.name)}"><i class="fa-solid fa-clock-rotate-left"></i> ${L('Fresh.Restore')}</button>` : ''}</div>
    </section>`
  }

  // ------------------------------------------------------------------ bind

  bind () {
    const root = this.root
    const on = (sel, fn, ev = 'click') => root.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(e, n)))
    const val = name => root.querySelector(`[name="${name}"]`)?.value
    const keepDraft = () => { const v = val('draft'); if (v !== undefined) this.draft = v }

    on('[data-tab]', (e, n) => { keepDraft(); if (n.dataset.tab === 'run') { openRunner(); return } this.tab = n.dataset.tab; this.draw({ toBottom: true }) })
    on('[data-act="new"]', () => { keepDraft(); this.openConversation('') })
    on('[data-open]', (e, n) => { if (e.target.closest('button')) return; keepDraft(); this.tab = 'talk'; this.openConversation(n.dataset.open) })
    on('[data-pin]', async (e, n) => { await pinConversation(n.dataset.pin, n.dataset.pinned !== 'true'); this.draw() })
    on('[data-del]', async (e, n) => {
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('DeleteTitle') }, content: `<p>${L('DeleteConfirm')}</p>` })
      if (!ok) return
      await deleteConversation(n.dataset.del)
      if (this.convo?.id === n.dataset.del) this.convo = newConversation({ depth: this.depth })
      this.draw()
    })
    on('[name="filter"]', (e, n) => { this.filter = n.value; const pos = n.selectionStart; this.draw(); const f = this.root.querySelector('[name="filter"]'); f?.focus(); f?.setSelectionRange(pos, pos) }, 'input')
    on('[data-act="rename"]', () => { this.renaming = true; this.draw() })
    on('[name="title"]', async (e, n) => {
      if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== 'Escape') return
      if (!this.renaming) return
      this.renaming = false
      if (e.key !== 'Escape' && this.convo?.id && n.value.trim()) { this.convo.title = n.value.trim(); await renameConversation(this.convo.id, this.convo.title) }
      this.draw()
    }, 'keydown')
    root.querySelector('[name="title"]')?.addEventListener('blur', e => e.target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })))
    on('[name="coterieId"]', (e, n) => { if (this.convo) this.convo.coterieId = n.value }, 'change')
    on('[data-act="open-forge"]', () => forgeApi()?.open?.())

    if (this.tab === 'overview' || this.tab === 'talk') bindOverview(this, on)
    on('[data-act="more"]', () => { this.moreOpen = !this.moreOpen; if (!this.moreOpen && MORE.some(([id]) => id === this.tab)) this.tab = 'talk'; this.draw() })
    if (this.tab === 'talk') this.bindTalk(on, val, keepDraft)
    if (this.tab === 'city') bindCity(this, on)
    if (this.tab === 'prep') bindPrep(this, on)
    if (this.tab === 'live') bindLive(this, on)
    if (this.tab === 'library') this.bindLibrary(on)
    if (this.tab === 'persona') this.bindPersona(on, val)
  }

  bindTalk (on, val, keepDraft) {
    const root = this.root
    const box = root.querySelector('[name="draft"]')
    box?.addEventListener('input', () => { this.draft = box.value })
    box?.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.send() } })
    if (box && !this.busy) box.focus()
    on('[data-act="send"]', () => { keepDraft(); this.send() })
    on('[data-act="stop"]', () => this.abort?.abort())
    on('[data-act="decided"]', () => this.send(SAVE_DECIDED))
    on('[data-depth]', (e, n) => { keepDraft(); this.depth = n.dataset.depth; this.draw() })
    on('[data-starter]', (e, n) => {
      const s = STARTERS[Number(n.dataset.starter)]
      if (!s) return
      if (Number(n.dataset.starter) === 3) { this.draft = `${s[2]}\n\nMy plan: `; this.draw(); return }
      this.send(s[2])
    })
    on('[name="attach"]', async (e, n) => {
      keepDraft()
      const files = [...n.files]
      n.value = ''
      for (const f of files) this.attachments.push({ ...(await readAttachment(f)), file: f })
      this.draw()
    }, 'change')
    on('[data-detach]', (e, n) => { this.attachments.splice(Number(n.dataset.detach), 1); this.draw() })
    on('[data-keep]', async (e, n) => {
      const a = this.attachments[Number(n.dataset.keep)]
      if (!a?.file) return
      ui.notifications.info(L('KeepingInLibrary', { name: a.name }))
      const got = await addFile(a.file, { remember: isConfigured() })
      ui.notifications[got.error ? 'warn' : 'info'](got.error || L('KeptInLibrary', { name: a.name }))
    })

    const find = ref => {
      const [mi, id] = String(ref).split(':')
      const m = this.convo?.messages[Number(mi)]
      return { m, c: m?.cards?.find(c => c.id === id) }
    }
    const readCard = (el, c) => {
      const values = {}
      el.querySelectorAll('[data-f]').forEach(f => { values[f.dataset.f] = f.value })
      return cardFromForm(c, values)
    }
    root.querySelectorAll('.vtm-cost-card [data-f]').forEach(f => f.addEventListener('change', () => {
      const el = f.closest('[data-card]')
      const { m, c } = find(el.dataset.card)
      if (!c) return
      const next = readCard(el, c)
      Object.assign(c, { data: next.data })
      if (m) this.save()
    }))
    on('[data-apply]', async (e, n) => {
      const { m, c } = find(n.dataset.apply)
      if (!c || c.applying) return
      const el = n.closest('[data-card]')
      c.data = readCard(el, c).data
      c.applying = true
      c.error = ''
      this.draw()
      try {
        c.result = await applyCard(c)
        c.status = 'applied'
        c.open = false
        game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('success')
      } catch (err) {
        console.error(`${MODULE_ID} |`, err)
        c.error = err.message
      }
      c.applying = false
      if (m) await this.save()
      this.draw()
    })
    on('[data-dismiss]', async (e, n) => {
      const { c } = find(n.dataset.dismiss)
      if (!c) return
      c.status = 'dismissed'
      c.open = false
      await this.save()
      this.draw()
    })
    on('[data-undo]', async (e, n) => {
      const { c } = find(n.dataset.undo)
      if (!c) return
      try {
        await undoCard(c)
        c.status = 'dismissed'
        c.result = L('Undone')
        delete c.undo
        await this.save()
      } catch (err) { ui.notifications.error(err.message) }
      this.draw()
    })
    on('[data-cardopen]', (e, n) => { const { c } = find(n.dataset.cardopen); if (c) { c.open = !c.open; this.draw() } })

    const reply = n => this.convo?.messages[Number(n.dataset.copy ?? n.dataset.memo ?? n.dataset.npc)]
    on('[data-copy]', async (e, n) => { await navigator.clipboard?.writeText(reply(n)?.content ?? ''); ui.notifications.info(L('Copied')) })
    on('[data-memo]', async (e, n) => {
      const m = reply(n)
      if (!m) return
      const q = this.convo.messages[this.convo.messages.indexOf(m) - 1]?.display ?? ''
      m.cards = [...(m.cards ?? []), blankCard('memory', { title: `Co-Storyteller: ${q.slice(0, 50)}`, mode: 'new', text: m.content })]
      await this.save()
      this.draw()
    })
    on('[data-npc]', async (e, n) => {
      const m = reply(n)
      if (!m) return
      m.cards = [...(m.cards ?? []), blankCard('npc', { request: m.content.slice(0, 3000) })]
      await this.save()
      this.draw()
    })
    on('[data-tochat]', async (e, n) => {
      const [mi, pi] = n.dataset.tochat.split(':').map(Number)
      const m = this.convo?.messages[mi]
      if (!m) return
      const { passages } = renderMarkdown(m.content)
      m.cards = [...(m.cards ?? []), blankCard('chat', { text: passages[pi] ?? '', to: 'everyone' })]
      await this.save()
      this.draw()
    })
  }

  bindLibrary (on) {
    const root = this.root
    const addAll = async files => {
      if (!files.length || this.libBusy) return
      const notes = []
      for (const f of files) {
        this.libBusy = L('Reading', { name: f.name })
        this.draw()
        try {
          const got = await addFile(f, { remember: this.rememberOnAdd && isConfigured(), onStep: t => { this.libBusy = `${f.name}: ${t}`; const s = this.root?.querySelector('.vtm-cost-drop span'); if (s) s.textContent = this.libBusy } })
          notes.push(got.error ? `${f.name}: ${got.error}` : `${f.name}: ${L('Added')}${got.note ? ` ${got.note}` : ''}`)
        } catch (err) {
          notes.push(`${f.name}: ${err.message}`)
        }
      }
      this.libBusy = ''
      this.libNote = notes.join(' ')
      this.draw()
    }
    on('[name="libfiles"]', (e, n) => { const files = [...n.files]; n.value = ''; addAll(files) }, 'change')
    const drop = root.querySelector('.vtm-cost-drop')
    drop?.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('is-over') })
    drop?.addEventListener('dragleave', () => drop.classList.remove('is-over'))
    drop?.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('is-over'); addAll([...(e.dataTransfer?.files ?? [])]) })
    on('[name="rememberOnAdd"]', (e, n) => { this.rememberOnAdd = n.checked }, 'change')
    on('[data-refon]', async (e, n) => { await updateLibraryItem(n.dataset.refon, { on: n.checked }); this.draw() }, 'change')
    on('[data-refdigest]', async (e, n) => { await updateLibraryItem(n.dataset.refdigest, { digest: n.value }) }, 'change')
    on('[data-refdel]', async (e, n) => {
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('DeleteTitle') }, content: `<p>${L('DeleteRefConfirm')}</p>` })
      if (!ok) return
      await deleteLibraryItem(n.dataset.refdel)
      this.draw()
    })
    on('[data-remember]', async (e, n) => {
      if (!isConfigured()) { this.libNote = L('NotConfigured'); return this.draw() }
      this.libBusy = L('Remembering')
      this.draw()
      try {
        await rememberItem(n.dataset.remember, { onStep: t => { this.libBusy = t; const s = this.root?.querySelector('.vtm-cost-drop span'); if (s) s.textContent = t } })
        this.libNote = L('RememberedNow')
      } catch (err) {
        this.libNote = err.message
      }
      this.libBusy = ''
      this.draw()
    })
  }

  bindPersona (on, val) {
    on('[data-act="save-persona"]', async () => {
      await game.settings.set(MODULE_ID, 'personaName', String(val('personaName') ?? '').trim())
      await game.settings.set(MODULE_ID, 'persona', String(val('persona') ?? ''))
      ui.notifications.info(L('PersonaSaved'))
      this.draw()
    })
    on('[data-act="fill-persona"]', () => { const t = this.root.querySelector('[name="persona"]'); if (t) t.value = DEFAULT_PERSONA })
    on('[data-act="clear-persona"]', async () => { await game.settings.set(MODULE_ID, 'persona', ''); this.draw() })
    on('[name="defaultDepth"]', async (e, n) => { await game.settings.set(MODULE_ID, 'depth', n.value); this.depth = n.value }, 'change')
    on('[name="toolMode"]', async (e, n) => { await game.settings.set(MODULE_ID, 'toolMode', n.value); this.draw() }, 'change')
    on('[name="includeTable"]', async (e, n) => { await game.settings.set(MODULE_ID, 'includeTable', n.checked) }, 'change')
    on('[data-act="forget-learned"]', async () => { await game.settings.set(MODULE_ID, 'learnedModes', {}); this.draw() })
    on('[data-act="fresh-start"]', async () => {
      if (this.busy) return ui.notifications.warn(L('City.Busy'))
      const parts = Object.keys(PARTS).filter(id => this.root.querySelector(`[name="fresh-${id}"]`)?.checked)
      if (!parts.length) return ui.notifications.warn(L('Fresh.NonePicked'))
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('Fresh.Title') }, content: `<p>${esc(L('Fresh.Confirm', { parts: parts.map(id => PARTS[id][1]).join('; ') }))}</p>` })
      if (!ok) return
      try {
        const a = await startFresh(parts)
        ui.notifications.info(L('Fresh.Done', { name: a.name }))
        Hooks.callAll(`${MODULE_ID}.fresh`)
      } catch (err) { console.error(`${MODULE_ID} |`, err); ui.notifications.error(err.message) }
    })
    on('[data-act="fresh-restore"]', async () => {
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('Fresh.Restore') }, content: `<p>${esc(L('Fresh.RestoreConfirm', { name: lastArchive()?.name ?? '' }))}</p>` })
      if (!ok) return
      try {
        const { back, skipped } = await restoreLast()
        ui.notifications.info(L('Fresh.Restored', { back: back.join(', ') || '—' }))
        if (skipped.length) ui.notifications.warn(L('Fresh.Skipped', { skipped: skipped.join(', ') }))
        Hooks.callAll(`${MODULE_ID}.fresh`)
      } catch (err) { console.error(`${MODULE_ID} |`, err); ui.notifications.error(err.message) }
    })
  }

  // ------------------------------------------------------------------ send

  async send (text) {
    const message = String(text ?? this.draft).trim()
    if (!message || this.busy) return
    if (!isConfigured()) { this.error = L('NotConfigured'); return this.draw() }
    const convo = this.convo ?? (this.convo = newConversation({ depth: this.depth }))
    const attachments = this.attachments.filter(a => !a.error)
    const keepDraft = this.draft
    if (text === undefined) this.draft = ''
    this.attachments = []
    this.error = ''
    this.busy = L('Gathering')
    this.live = { text: '', trace: [], cards: [] }
    this.abort = new AbortController()
    this.draw({ toBottom: true })
    let raf = 0
    const paint = () => {
      raf = 0
      const el = this.root?.querySelector('.vtm-cost-stream')
      if (el) el.innerHTML = renderMarkdown(this.live.text).html || '<span class="vtm-cost-dots"><i></i><i></i><i></i></span>'
      const st = this.root?.querySelector('.vtm-cost-status span')
      if (st) st.textContent = this.busy
      const t = this.root?.querySelector('.vtm-cost-thread')
      if (t && t.scrollHeight - t.scrollTop - t.clientHeight < 160) t.scrollTop = t.scrollHeight
    }
    const before = convo.messages.length
    const snap = { sentKeys: [...(convo.sentKeys ?? [])], lastTable: convo.lastTable, told: convo.messages.flatMap(m => m.cards ?? []).filter(c => !c.told) }
    try {
      await runTurn(convo, {
        message,
        attachments,
        depth: 'auto',
        signal: this.abort.signal,
        onEvent: ev => {
          if (!this.live) return
          if (ev.type === 'status') this.busy = ev.text
          if (ev.type === 'text') this.live.text = ev.text
          if (ev.type === 'reset') this.live = { text: '', trace: [], cards: [] }
          if (ev.type === 'trace' || ev.type === 'card') {
            if (ev.type === 'trace') this.live.trace.push(ev.label)
            else this.live.cards.push(ev.card)
            return this.draw()
          }
          if (!raf) raf = requestAnimationFrame(paint)
        }
      })
      await this.save()
      game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('message')
    } catch (err) {
      console.error(`${MODULE_ID} |`, err)
      this.error = err.message
      // Take back the unanswered message so the conversation stays in turns
      convo.messages.splice(before)
      convo.sentKeys = snap.sentKeys
      convo.lastTable = snap.lastTable
      for (const c of snap.told) c.told = false
      if (text === undefined) this.draft = keepDraft
      this.attachments = attachments
    }
    if (raf) cancelAnimationFrame(raf)
    this.busy = ''
    this.live = null
    this.abort = null
    this.fresh = convo.messages.at(-1)?.role === 'assistant' ? convo.messages.at(-1).at : 0
    this.draw({ toBottom: true })
    this.fresh = 0
  }
}
