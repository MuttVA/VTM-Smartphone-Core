/**
 * VtM Chronicle Suite — Co-Storyteller 1.0: the window
 *
 * Rebuilt (2026-12-15) as two things and nothing else:
 *   Run   the Session Runner (runner-app.js): start the session, get the outline, and call up
 *         places, SPC dialogue, encounters, events and missions as play goes.
 *   Talk  one conversation box for between sessions. She reads the sheets, the Memory, the
 *         threads and the rest of the chronicle; what gets settled is saved straight to the
 *         Memory, GM notes, threads or the city board (with Undo). Anything that makes a new
 *         document or reaches the players is a one-click card.
 * Her persona, name and the Quiet table switch live in Configure Settings (persona-settings.js).
 * The old Overview, City, Prep, Tonight and Library tabs are gone; their data stays where it was.
 */

import { isConfigured, getConnection, lastUsage, usageLine, coteriesList, readAttachment, forgeApi } from './forge-bridge.js'
import { runTurn, toolMode } from './agent.js'
import { applyNow, undoCard } from './apply.js'
import { chronicleCity } from './forge-bridge.js'
import { CARD_TYPES, cardFromForm, blankCard } from './cards.js'
import { waitReason } from './reach.js'
import { autoFacts } from './reach-world.js'
import { STARTERS, DEFAULT_NAME } from './persona.js'
import { renderMarkdown, escapeHtml as esc } from './markdown.js'
import { addFile } from './library.js'
import { MODULE_ID, newConversation, listConversations, loadConversation, saveConversation, deleteConversation } from './store.js'
import { SessionRunnerApp } from './runner-app.js'
import { onRunner } from './runner-world.js'
import { openPersonaSettings } from './persona-settings.js'
import { pictureHtml, bindPictures, onPicture } from './pictures.js'
const LR = k => game.i18n.localize(`vtm-chronicle-costoryteller.Runner.${k}`)

const L = (k, data) => (data ? game.i18n.format(`${MODULE_ID}.${k}`, data) : game.i18n.localize(`${MODULE_ID}.${k}`))
const setting = (k, fallback) => { try { return game.settings.get(MODULE_ID, k) } catch { return fallback } }
const herName = () => setting('personaName', '') || DEFAULT_NAME

const SAVE_DECIDED = 'Look back over this whole conversation. Save every decision we made and every fact we settled that is not already in the chronicle: Memory sections, threads, GM notes on characters and city board entries (these save at once), and cards for anything that needs a new document (an SPC, a journal page, a Register entry, a boon, a Lore place). Update what exists instead of duplicating it (look it up first). Then list in a few lines what you saved and anything we left undecided.'

export class CoStorytellerApp extends SessionRunnerApp {
  static DEFAULT_OPTIONS = {
    id: 'vtm-costoryteller',
    classes: ['vtmc-window', 'vtm-cost-window', 'vtm-run-window', 'vtm-co-window'],
    window: { title: `${MODULE_ID}.WindowTitle`, icon: 'fa-solid fa-masks-theater', resizable: true },
    position: { width: 1240, height: 860 }
  }

  tab = 'run'
  convo = null
  draft = ''
  attachments = []
  tBusy = ''
  tError = ''
  tAbort = null
  live = null
  fresh = 0

  async _onRender () {
    // wrap the rendered part in a shell with the tab bar; the part element itself stays, so a re-render replaces it in place
    const part = this.element.querySelector('.vtm-cost-root')
    if (!part) return
    let shell = part.closest('.vtm-co-shell')
    if (!shell) {
      shell = document.createElement('div')
      shell.className = 'vtm-co-shell'
      shell.innerHTML = '<nav class="vtm-co-nav"></nav>'
      part.before(shell)
      shell.append(part)
    }
    this.nav = shell.querySelector('.vtm-co-nav')
    this.root = part
    if (!this.unsub) this.unsub = onRunner(() => { if (this.tab === 'run') this.draw() })
    if (!this.picUnsub) this.picUnsub = onPicture(() => { if (this.rendered) this.draw() })
    this.listenRolls()
    if (!this.timer) this.timer = setInterval(() => { if (this.tab === 'run') this.tick() }, 30000)
    if (!this.convo) this.openConversation(setting('lastConversation', ''), { draw: false })
    this.draw()
  }

  /** Switch tab: 'run' or 'talk'. */
  show (tab) {
    this.tab = tab === 'talk' ? 'talk' : 'run'
    this.draw({ toBottom: true })
  }

  drawNav () {
    if (!this.nav) return
    const convos = listConversations()
    const coteries = coteriesList() ?? []
    this.nav.innerHTML = `<div class="vtm-co-tabs">
        <button type="button" class="vtm-co-tab ${this.tab === 'run' ? 'is-active' : ''}" data-cotab="run"><i class="fa-solid fa-book-skull"></i> ${L('Tab.run')}</button>
        <button type="button" class="vtm-co-tab ${this.tab === 'talk' ? 'is-active' : ''}" data-cotab="talk"><i class="fa-solid fa-comments"></i> ${L('Tab.talk', { name: esc(herName()) })}</button>
      </div>
      ${this.tab === 'talk' ? `<div class="vtm-co-convos">
        <select class="vtm-cost-input" name="convo" title="${L('Conversations')}"><option value="">${L('NewConversation')}</option>${convos.map(c => `<option value="${esc(c.id)}" ${this.convo?.id === c.id ? 'selected' : ''}>${esc(c.title)}</option>`).join('')}</select>
        <button type="button" class="vtm-cost-btn vtm-cost-ghost" data-co="new" title="${L('NewConversation')}"><i class="fa-solid fa-plus"></i></button>
        ${this.convo?.id ? `<button type="button" class="vtm-cost-btn vtm-cost-ghost" data-co="delete" title="${L('Delete')}"><i class="fa-solid fa-trash"></i></button>` : ''}
        ${coteries.length ? `<select class="vtm-cost-input" name="coterieId" ${this.convo?.messages.length ? `disabled title="${L('WhereLocked')}"` : ''}><option value="">${L('Anywhere')}</option>${coteries.map(c => `<option value="${esc(c.id)}" ${this.convo?.coterieId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
      </div>` : '<span class="vtm-co-grow"></span>'}
      <button type="button" class="vtm-cost-btn vtm-cost-ghost vtm-co-gear" data-co="settings" title="${L('SettingsTitle', { name: esc(herName()) })}"><i class="fa-solid fa-gear"></i></button>`
    const on = (sel, fn, ev = 'click') => this.nav.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(e, n)))
    on('[data-cotab]', (e, n) => { this.keepDraft(); this.show(n.dataset.cotab) })
    on('[data-co="new"]', () => { this.keepDraft(); this.openConversation('') })
    on('[data-co="settings"]', () => openPersonaSettings())
    on('[name="convo"]', (e, n) => { this.keepDraft(); this.openConversation(n.value) }, 'change')
    on('[name="coterieId"]', (e, n) => { if (this.convo) this.convo.coterieId = n.value }, 'change')
    on('[data-co="delete"]', async () => {
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: L('DeleteTitle') }, content: `<p>${L('DeleteConfirm')}</p>` })
      if (!ok || !this.convo?.id) return
      await deleteConversation(this.convo.id)
      this.openConversation('')
    })
  }

  keepDraft () {
    const v = this.root?.querySelector('[name="draft"]')?.value
    if (v !== undefined) this.draft = v
  }

  draw ({ toBottom = false } = {}) {
    if (!this.root) return
    this.drawNav()
    if (this.tab === 'run') {
      this.root.classList.add('vtm-run')
      this.root.classList.remove('vtm-co-talk')
      return super.draw()
    }
    this.root.classList.remove('vtm-run')
    this.root.classList.add('vtm-co-talk')
    const thread = this.root.querySelector('.vtm-cost-thread')
    const nearBottom = thread ? thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80 : true
    this.root.innerHTML = `<main class="vtm-cost-main">${this.talk()}${this.footer()}</main>`
    const t = this.root.querySelector('.vtm-cost-thread')
    if (t) t.scrollTop = toBottom || nearBottom ? t.scrollHeight : (thread?.scrollTop ?? 0)
    const root = this.root
    const on = (sel, fn, ev = 'click') => root.querySelectorAll(sel).forEach(n => n.addEventListener(ev, e => fn(e, n)))
    const val = name => root.querySelector(`[name="${name}"]`)?.value
    on('[data-act="open-forge"]', () => forgeApi()?.open?.())
    this.bindTalk(on, val, () => this.keepDraft())
    bindPictures(on)
  }

  // ----------------------------------------------------------- conversations

  openConversation (id, { draw = true } = {}) {
    if (this.tBusy) return
    this.convo = (id && loadConversation(id)) || newConversation({ depth: 'normal' })
    this.tError = ''
    if (this.convo.id) game.settings.set(MODULE_ID, 'lastConversation', this.convo.id)
    if (draw) this.draw({ toBottom: true })
  }

  async save () {
    if (!this.convo?.messages.length) return
    this.convo.id = await saveConversation(this.convo, { name: herName() })
    if (!this.convo.title) this.convo.title = loadConversation(this.convo.id)?.title ?? ''
    game.settings.set(MODULE_ID, 'lastConversation', this.convo.id)
  }

  footer () {
    const u = lastUsage()
    const mode = toolMode() === 'json' ? L('ModeJson') : L('ModeNative')
    const model = getConnection('costoryteller.chat').model
    return `<footer class="vtm-cost-foot"><span><i class="fa-solid fa-plug"></i> ${model ? esc(model) : L('NoModel')} · ${mode}</span>${u && !u.none ? `<span><i class="fa-solid fa-gauge-simple"></i> ${esc(usageLine(u))}</span>` : ''}</footer>`
  }

  // ------------------------------------------------------------------ talk

  talk () {
    const configured = isConfigured()
    const msgs = this.convo?.messages ?? []
    const name = herName()
    const bubbles = msgs.map((m, i) => (m.role === 'user' ? this.userBubble(m) : this.replyBubble(m, i, name))).join('')
    const live = this.live ? this.liveBubble(name) : ''
    const empty = !msgs.length && !this.live
      ? `<div class="vtm-cost-empty"><i class="fa-solid fa-masks-theater"></i><p>${L('EmptyHint', { name: esc(name) })}</p><div class="vtm-cost-starters">${STARTERS.map(([icon, label, text], i) => `<button type="button" class="vtm-cost-starter" data-starter="${i}" title="${esc(text)}"><i class="fa-solid ${icon}"></i> ${esc(label)}</button>`).join('')}</div></div>`
      : ''
    const chips = this.attachments.map((a, i) => `<li class="vtm-cost-chip ${a.error ? 'is-bad' : ''}" title="${esc(a.error || '')}"><i class="fa-solid ${a.kind === 'image' ? 'fa-image' : a.kind === 'pdf' ? 'fa-file-pdf' : 'fa-file-lines'}"></i> ${esc(a.name)}<button type="button" data-keep="${i}" title="${L('KeepInLibrary')}"><i class="fa-solid fa-book-bookmark"></i></button><button type="button" data-detach="${i}"><i class="fa-solid fa-xmark"></i></button></li>`).join('')
    return `${configured ? '' : `<p class="vtm-cost-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${L('NotConfigured')} <button type="button" class="vtm-cost-btn" data-act="open-forge">${L('OpenForge')}</button></p>`}
            <div class="vtm-cost-thread">${empty}${bubbles}${live}</div>
      <div class="vtm-cost-composer">
        ${chips ? `<ul class="vtm-cost-chips">${chips}</ul>` : ''}
        <textarea class="vtm-cost-input" name="draft" rows="3" placeholder="${L('Placeholder')}" ${this.tBusy ? 'disabled' : ''}>${esc(this.draft)}</textarea>
        <div class="vtm-cost-row">
          <span class="vtm-cost-quiet vtm-cost-autodepth" title="${L('AutoDepthHint')}"><i class="fa-solid fa-wand-magic-sparkles"></i> ${L('AutoDepth')}</span>
          <label class="vtm-cost-btn vtm-cost-ghost vtm-cost-filepick ${this.tBusy ? 'is-disabled' : ''}" title="${L('AttachHint')}"><i class="fa-solid fa-paperclip"></i><input type="file" name="attach" multiple accept=".pdf,.txt,.md,.markdown,.json,image/*" ${this.tBusy ? 'disabled' : ''}></label>
          <span class="vtm-cost-grow"></span>
          ${msgs.length ? `<button type="button" class="vtm-cost-btn vtm-cost-ghost" data-act="decided" ${this.tBusy || !configured ? 'disabled' : ''} title="${L('SaveDecidedHint')}"><i class="fa-solid fa-box-archive"></i> ${L('SaveDecided')}</button>` : ''}
          ${this.tBusy ? `<button type="button" class="vtm-cost-btn vtm-cost-danger" data-act="stop"><i class="fa-solid fa-stop"></i> ${L('Stop')}</button>` : `<button type="button" class="vtm-cost-btn vtm-cost-primary" data-act="send" ${configured ? '' : 'disabled'}><i class="fa-solid fa-paper-plane"></i> ${L('Send')}</button>`}
        </div>
        ${this.tBusy ? `<p class="vtm-cost-status"><i class="fa-solid fa-spinner fa-spin"></i> <span>${esc(this.tBusy)}</span></p>` : ''}
        ${this.tError ? `<p class="vtm-cost-error">${esc(this.tError)}</p>` : ''}
      </div>`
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
    const head = `<header><i class="fa-solid ${t.icon}"></i> <span class="vtm-cost-card-kind">${game.i18n.has(`${MODULE_ID}.Card.${c.type}`) ? L(`Card.${c.type}`) : esc(t.label)}</span> <strong>${esc(t.title(c.data))}</strong><span class="vtm-cost-card-state is-${c.status}">${L(`State.${c.status}`)}</span></header>`
    if (c.status !== 'pending' && !c.open) {
      return `<div class="vtm-cost-card is-${c.status}" data-card="${mi}:${c.id}">${head}${c.result ? `<p class="vtm-cost-card-result">${c.auto ? `<i class="fa-solid fa-bolt" title="${esc(L('AutoApplied'))}"></i> ` : ''}${esc(c.result)}</p>` : ''}${c.type === 'picture' ? pictureHtml(`card:${c.id}`, { L: LR, esc }) : ''}<button type="button" class="vtm-cost-link" data-cardopen="${mi}:${c.id}">${L('ShowCard')}</button>${c.undo && c.status === 'applied' ? ` <button type="button" class="vtm-cost-link" data-undo="${mi}:${c.id}"><i class="fa-solid fa-rotate-left"></i> ${L('Undo')}</button>` : ''}</div>`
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
      ${c.type === 'chat' ? `<p class="vtm-cost-card-warn"><i class="fa-solid fa-eye"></i> ${L('ChatWarn')}</p>` : ['phone', 'post', 'pin'].includes(c.type) ? `<p class="vtm-cost-card-warn"><i class="fa-solid fa-mobile-screen"></i> ${L('PhoneWarn')}</p>` : ''}
      ${c.status === 'pending' && !['chat', 'phone', 'post', 'pin'].includes(c.type) ? (() => { let w = ''; try { w = waitReason(c.type, c.data, autoFacts(c)) } catch { /* no world */ } return w ? `<p class="vtm-cost-card-warn"><i class="fa-solid fa-hand"></i> ${esc(w)}</p>` : '' })() : ''}
      <div class="vtm-cost-fields">${t.fields.map(field).join('')}</div>
      ${c.error ? `<p class="vtm-cost-error">${esc(c.error)}</p>` : ''}
      ${c.result ? `<p class="vtm-cost-card-result">${esc(c.result)}</p>` : ''}
      ${c.type === 'picture' ? pictureHtml(`card:${c.id}`, { L: LR, esc }) : ''}
      <footer>${c.status === 'pending' ? `<button type="button" class="vtm-cost-btn vtm-cost-primary" data-apply="${mi}:${c.id}" ${c.applying ? 'disabled' : ''}><i class="fa-solid ${c.applying ? 'fa-spinner fa-spin' : 'fa-check'}"></i> ${L(c.type === 'chat' ? 'ApplyChat' : t.outward ? 'ApplyPhone' : 'Apply')}</button><button type="button" class="vtm-cost-btn vtm-cost-ghost" data-dismiss="${mi}:${c.id}">${L('Dismiss')}</button>` : `<button type="button" class="vtm-cost-link" data-cardopen="${mi}:${c.id}">${L('HideCard')}</button>`}</footer>
    </div>`
  }

  bindTalk (on, val, keepDraft) {
    const root = this.root
    const box = root.querySelector('[name="draft"]')
    box?.addEventListener('input', () => { this.draft = box.value })
    box?.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.send() } })
    if (box && !this.tBusy) box.focus()
    on('[data-act="send"]', () => { keepDraft(); this.send() })
    on('[data-act="stop"]', () => this.tAbort?.abort())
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
        // 1.3.0: a clicked card keeps an Undo too, when what it did can be taken back
        const { result, undo, more } = await applyNow(c, { city: chronicleCity() })
        c.result = result
        if (undo) c.undo = undo
        for (const [type, data, label] of more ?? []) { const nc = blankCard(type, data, { why: `To put "${label}" into the Forge.` }); if (nc) m.cards.push(nc) }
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

  async send (text) {
    const message = String(text ?? this.draft).trim()
    if (!message || this.tBusy) return
    if (!isConfigured()) { this.tError = L('NotConfigured'); return this.draw() }
    const convo = this.convo ?? (this.convo = newConversation({ depth: this.depth }))
    const attachments = this.attachments.filter(a => !a.error)
    const keepDraft = this.draft
    if (text === undefined) this.draft = ''
    this.attachments = []
    this.tError = ''
    this.tBusy = L('Gathering')
    this.live = { text: '', trace: [], cards: [] }
    this.tAbort = new AbortController()
    this.draw({ toBottom: true })
    let raf = 0
    const paint = () => {
      raf = 0
      const el = this.root?.querySelector('.vtm-cost-stream')
      if (el) el.innerHTML = renderMarkdown(this.live.text).html || '<span class="vtm-cost-dots"><i></i><i></i><i></i></span>'
      const st = this.root?.querySelector('.vtm-cost-status span')
      if (st) st.textContent = this.tBusy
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
        signal: this.tAbort.signal,
        onEvent: ev => {
          if (!this.live) return
          if (ev.type === 'status') this.tBusy = ev.text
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
      this.tError = err.message
      // Take back the unanswered message so the conversation stays in turns
      convo.messages.splice(before)
      convo.sentKeys = snap.sentKeys
      convo.lastTable = snap.lastTable
      for (const c of snap.told) c.told = false
      if (text === undefined) this.draft = keepDraft
      this.attachments = attachments
    }
    if (raf) cancelAnimationFrame(raf)
    this.tBusy = ''
    this.live = null
    this.tAbort = null
    this.fresh = convo.messages.at(-1)?.role === 'assistant' ? convo.messages.at(-1).at : 0
    this.draw({ toBottom: true })
    this.fresh = 0
  }
}

let app = null

/** Open the window; `tab` is 'run' (default) or 'talk' (older names map: talk stays talk, anything else is run). */
export function openCoStoryteller ({ message = '', tab = '' } = {}) {
  if (!game.user?.isGM) return
  if (!app) app = new CoStorytellerApp()
  if (tab) app.tab = tab === 'talk' ? 'talk' : 'run'
  if (message) { app.draft = message; app.tab = 'talk' }
  app.render(true)
  game.modules.get('vtm-chronicle-core')?.api?.ui?.sound?.('open')
  return app
}

/** Forget the window (after Start fresh). */
export async function resetWindow () {
  const was = app
  app = null
  await was?.close?.()
}
