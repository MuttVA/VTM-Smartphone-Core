/**
 * VtM Chronicle Suite — Forge: ask before inventing (0.67.0)
 *
 * Poorly (2026-12-18): "if a json or profile doesn't come with certain names or info then it
 * should pause generating and notify me, and I can choose whether I want to give it that context
 * in boxes or let it make it up itself." Before a profile is written, one short AI call lists the
 * names and facts the entry will need that the request does not give. The Profile tab pauses and
 * shows them as boxes; each one is answered, left to the AI, or left open. Pure logic here.
 */

export const MAX_QUESTIONS = 10

/** The pre-check messages: what will the entry need that the request leaves out? */
export function gapQuestionMessages (request, { city = 'Las Vegas' } = {}) {
  return [
    {
      role: 'system',
      content: `You check a Storyteller's request for a Vampire: The Masquerade character entry (a city sourcebook profile, chronicle set in ${city}) BEFORE it is written. List the concrete names and facts the entry will need that the request does NOT already give, so the Storyteller can supply them instead of having them invented. Think of: the sire's name (or domitor's), birthplace and hometown, family, the year (and only if it matters, the month) of birth and Embrace, how and when they came to ${city}, where their haven is and who owns it, their job or cover and employer, named people the entry will lean on (mentors, rivals, lovers, retainers, touchstones), the group or business they belong to, and any custom power whose rules are not stated. Only ask about what is truly missing: if the request gives it, or plainly says it is unknown or should stay open, do not ask. Leave out small texture (food, clothes, habits). At most ${MAX_QUESTIONS} questions, most important first.
Reply with ONE JSON object and nothing else: {"questions": [{"id": "short-kebab-id", "label": "short question, e.g. Sire's name", "hint": "a few words on what would fit, from the request"}]}. If nothing important is missing, reply {"questions": []}.`
    },
    { role: 'user', content: `THE REQUEST:\n${String(request ?? '').trim()}` }
  ]
}

const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

/** The AI's reply as [{ id, label, hint }] (at most MAX_QUESTIONS, no duplicates). */
export function parseGapQuestions (obj) {
  const list = Array.isArray(obj?.questions) ? obj.questions : Array.isArray(obj) ? obj : []
  const out = []
  for (const q of list) {
    const label = clean(typeof q === 'string' ? q : q?.label ?? q?.question, 160)
    if (!label) continue
    const id = clean(q?.id, 40).toLowerCase().replace(/[^a-z0-9-]+/g, '-') || label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)
    if (out.some(x => x.id === id || x.label.toLowerCase() === label.toLowerCase())) continue
    out.push({ id, label, hint: clean(q?.hint, 200) })
    if (out.length >= MAX_QUESTIONS) break
  }
  return out
}

/** Choices for a box left empty. */
export const GAP_CHOICES = { invent: 'Make it up', open: 'Leave it open' }

/**
 * The Storyteller's answers as a block for the request ('' when there were no questions).
 * `answers`: { [id]: { value, choice } }; a filled value wins, an empty one uses its choice
 * (default: make it up).
 */
export function gapAnswersBlock (questions, answers = {}) {
  if (!questions?.length) return ''
  const given = []
  const invent = []
  const open = []
  for (const q of questions) {
    const a = answers[q.id] ?? {}
    const value = clean(a.value, 1000)
    if (value) given.push(`- ${q.label}: ${value}`)
    else if (a.choice === 'open') open.push(q.label)
    else invent.push(q.label)
  }
  const out = []
  if (given.length) out.push("STORYTELLER'S ANSWERS (canon; use them exactly):", ...given)
  if (invent.length) out.push(`YOU MAY INVENT these (the Storyteller asked you to; make them fit everything else): ${invent.join('; ')}.`)
  if (open.length) out.push(`LEAVE THESE OPEN (do not name or state them anywhere, on the sheet or in the entry): ${open.join('; ')}.`)
  return out.join('\n')
}

/** A key for "this request was already checked", so a regenerate of the same request doesn't ask again. */
export const gapKey = request => {
  const s = String(request ?? '')
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return `${s.length}:${h}`
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** 0.67.0: the paused "missing details" card. */
export function gapsPanel (ps) {
  if (!ps.gapsPending || !ps.gapQuestions?.length) return ''
  const rows = ps.gapQuestions.map(q => {
    const a = ps.gapAnswers[q.id] ?? {}
    return `<li class="vtm-forge-gap">
      <label class="vtm-forge-brief-field"><span>${esc(q.label)}</span><input type="text" data-gap="${esc(q.id)}" value="${esc(a.value ?? '')}" placeholder="${esc(q.hint || 'Type it, or leave it empty')}"></label>
      <label class="vtm-forge-inline">If empty <select data-gap-choice="${esc(q.id)}">${Object.entries(GAP_CHOICES).map(([k, v]) => `<option value="${k}" ${(a.choice ?? 'invent') === k ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    </li>`
  }).join('')
  return `<section class="vtm-forge-card vtm-forge-gaps">
    <h4><i class="fa-solid fa-circle-question"></i> Paused: the request doesn't give these</h4>
    <p class="vtm-forge-hint">Fill in what you know. For an empty box, choose whether the Forge makes it up or leaves it out of the entry.</p>
    <ul class="vtm-forge-items">${rows}</ul>
    <div class="vtm-forge-row">
      <button type="button" class="vtm-forge-primary" data-act="gaps-go"><i class="fa-solid fa-play"></i> Continue writing</button>
      <button type="button" data-act="gaps-cancel">Cancel</button>
    </div>
  </section>`
}
