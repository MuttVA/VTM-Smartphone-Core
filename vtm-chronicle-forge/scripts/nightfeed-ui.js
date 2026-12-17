/**
 * VtM Chronicle Suite — Forge: the "Twitter account" fold-out (0.41.0; called Nightfeed until 0.61.1)
 *
 * Shown under the Character brief on the Profile tab and the Create tab's SPC
 * mode, only while the Nightfeed phone app is active. It asks how the new
 * character's account is set up: whether they're on Nightfeed at all, a
 * free-text note ("a private finsta, 300 followers, moody casino photos")
 * and how much post history to write. Nothing here talks to Nightfeed: the
 * choice rides on the new actor as a Nightfeed flag (see feedFlags), and
 * Nightfeed writes the account when the actor is created.
 */

const FEED_ID = 'vtm-chronicle-phone-feed'
const esc = s => foundry.utils.escapeHTML(String(s ?? ''))

export const FEED_MODES = { auto: 'Let the AI decide', yes: 'Has an account', none: 'Stays off it' }
export const FEED_HISTORY = { none: 'None', few: 'A few (6)', some: 'Some (12)', lots: 'Lots (24)' }

/** A fresh, empty setup (the defaults: the AI decides, some history). */
export const newNightfeed = () => ({ mode: 'auto', notes: '', history: 'some', open: false })

/** Whether Nightfeed is installed and on, so the fold-out is worth showing. */
export function nightfeedActive () {
  try { return !!game.modules.get(FEED_ID)?.active } catch (err) { return false }
}

/** True when the Storyteller changed anything from the defaults. */
export const nightfeedChosen = nf => !!nf && (nf.mode !== 'auto' || !!String(nf.notes ?? '').trim() || nf.history !== 'some')

/**
 * The flags to add to a new actor's data, or null to leave Nightfeed's own
 * defaults (its "accounts for Forge characters" setting) in charge.
 */
export function feedFlags (nf) {
  if (!nf || !nightfeedActive() || !nightfeedChosen(nf)) return null
  return {
    [FEED_ID]: {
      setup: {
        mode: FEED_MODES[nf.mode] ? nf.mode : 'auto',
        notes: String(nf.notes ?? '').trim().slice(0, 4000),
        history: FEED_HISTORY[nf.history] ? nf.history : 'some'
      }
    }
  }
}

function summary (nf) {
  if (!nightfeedChosen(nf)) return 'optional: whether they post, what their account looks like, past posts'
  if (nf.mode === 'none') return 'stays off social media'
  return [FEED_MODES[nf.mode], nf.notes.trim() && 'a setup note', `${FEED_HISTORY[nf.history].toLowerCase()} past posts`].filter(Boolean).join(', ')
}

/** The fold-out's HTML, or '' when Nightfeed isn't active. */
export function nightfeedPanel (nf, { busy = false } = {}) {
  if (!nightfeedActive()) return ''
  const dis = busy ? 'disabled' : ''
  const modes = Object.entries(FEED_MODES).map(([id, label]) => `<button type="button" class="vtm-forge-brief-tone ${nf.mode === id ? 'on' : ''}" data-nf-mode="${id}" ${dis}>${esc(label)}</button>`).join('')
  const sizes = Object.entries(FEED_HISTORY).map(([id, label]) => `<option value="${id}" ${nf.history === id ? 'selected' : ''}>${esc(label)}</option>`).join('')
  return `<details class="vtm-forge-brief vtm-forge-nightfeed" data-nf-fold ${nf.open ? 'open' : ''}>
    <summary><i class="fa-brands fa-twitter"></i> Twitter account <span class="vtm-forge-quiet">${esc(summary(nf))}</span></summary>
    <p class="vtm-forge-hint">How they show up on the phone's Twitter. When the actor is created, Twitter carries out every detail in this note: follower and following counts, private or verified, the tweets you name (quote them for exact words), the people who reply (fans, stalkers, trolls, haters, by @handle or name, and how often) and how many people usually like, retweet and reply. The AI writes the rest. Photos in old tweets show blurred.</p>
    <div class="vtm-forge-brief-tones">${modes}</div>
    <label class="vtm-forge-brief-field"><span>How is their Twitter set up?</span>
      <textarea data-nf-notes rows="4" maxlength="4000" placeholder="e.g. 40K followers, follows about 900. Pinned tweet: &quot;guest list closes at midnight&quot;. A stalker, @desertrose92, replies to almost every tweet. 30-50 people reply to each tweet." ${dis}>${esc(nf.notes)}</textarea>
    </label>
    <label class="vtm-forge-inline"><i class="fa-solid fa-clock-rotate-left"></i> Past posts <select data-nf-history ${dis}>${sizes}</select></label>
  </details>`
}

/** Wire the fold-out. `get` returns the tab's current setup; `redraw` redraws the tab. */
export function bindNightfeed (get, on, redraw) {
  on('[data-nf-fold]', (e, n) => { get().open = n.open }, 'toggle')
  on('[data-nf-mode]', (e, n) => {
    get().mode = n.dataset.nfMode
    redraw()
  })
  on('[data-nf-notes]', (e, n) => { get().notes = n.value }, 'input')
  on('[data-nf-history]', (e, n) => { get().history = n.value }, 'change')
}
