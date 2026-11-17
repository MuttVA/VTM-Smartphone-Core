/**
 * VtM Chronicle Suite — Forge: the chronicle's health check (pure logic)
 *
 * One look at everything the Forge keeps, for what has gone stale or loose:
 * the connection and libraries, the memory, the cast, the Register, the
 * boons, the History and the sessions. health-world.js gathers the facts
 * from Foundry; this turns them into findings, worst first. Nothing is
 * changed by a check.
 */

const LEVEL_ORDER = { problem: 0, stale: 1, tip: 2, ok: 3 }
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const names = (list, n = 4) => `${list.slice(0, n).join(', ')}${list.length > n ? ` and ${list.length - n} more` : ''}`
const norm = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').replace(/^the /, '').trim()

/**
 * The findings: [{ level: problem|stale|tip|ok, area, text, where }], worst first. `where` names the tab
 * that fixes it. Every fact is optional; a part with no facts is left out.
 * f: { connection: { configured, model }, rules: { installed, enabled }, lore: { on },
 *   memory: { sections, filled }, cast: [{ name, place }] (not the players'), orgs: [{ name, people, clock, due }],
 *   missingMembers: [{ org, count }], adoptable, boons: [{ debtor, creditor, live }], known: [names],
 *   history: { recaps, stale, digest }, sessions: [{ name, log, recap, saved, pending }], toCreate, threads: [{ title, status, detail }] }
 */
export function healthReport (f = {}) {
  const out = []
  const add = (level, area, text, where = '') => out.push({ level, area, text, where })

  if (f.connection) {
    if (!f.connection.configured) add('problem', 'Connection', 'The AI connection is not set up, so nothing can be written.', 'connection')
    else add('ok', 'Connection', `Set up (model: ${f.connection.model || 'unnamed'}).`, 'connection')
  }
  if (f.rules) {
    if (!f.rules.installed) add('tip', 'Rules library', 'The Chronicle Library is not active, so new powers are not measured against real ones.', 'memory')
    else if (!f.rules.enabled) add('tip', 'Rules library', 'The Chronicle Library is installed but switched off in the Memory tab.', 'memory')
  }
  if (f.memory) {
    if (!f.memory.filled) add('problem', 'Memory', 'The Chronicle Memory is empty: the AI knows nothing of your chronicle but what it finds in journals.', 'memory')
    else add('ok', 'Memory', `${plural(f.memory.filled, 'section')} with text.`, 'memory')
  }
  if (f.lore && !f.lore.on) add('tip', 'Lore library', 'No journals are in the Lore library, so your own writing is never sent.', 'memory')

  if (f.cast) {
    const placeless = f.cast.filter(c => !c.place).map(c => c.name)
    if (placeless.length) add('tip', 'Cast', `${plural(placeless.length, 'person', 'people')} with no place or coterie: ${names(placeless)}. A request about a place can't find them.`, 'memory')
    else if (f.cast.length) add('ok', 'Cast', `All ${plural(f.cast.length, 'person', 'people')} have a place.`, 'memory')
  }

  if (f.orgs) {
    const empty = f.orgs.filter(o => !o.people).map(o => o.name)
    const still = f.orgs.filter(o => !o.clock).map(o => o.name)
    const due = f.orgs.filter(o => o.due).map(o => o.name)
    if (due.length) add('stale', 'Register', `Their next move has come due: ${names(due)}. Play it, then reset the clock.`, 'register')
    if (empty.length) add('tip', 'Register', `${plural(empty.length, 'organization')} with nobody in them: ${names(empty)}.`, 'register')
    if (still.length) add('tip', 'Register', `${plural(still.length, 'organization')} with no next move on a clock: ${names(still)}. Nothing pushes them forward.`, 'register')
    if (f.orgs.length && !empty.length && !still.length && !due.length) add('ok', 'Register', `${plural(f.orgs.length, 'organization')}, all with people and a next move.`, 'register')
  }
  for (const m of f.missingMembers ?? []) add('problem', 'Register', `${m.org} lists ${plural(m.count, 'member')} whose actor no longer exists.`, 'register')
  if (f.adoptable) add('tip', 'Register', `${plural(f.adoptable, 'organization or coterie', 'organizations and coteries')} from your lore could be adopted into the Register.`, 'register')

  if (f.boons) {
    const known = new Set((f.known ?? []).map(norm))
    const stray = [...new Set(f.boons.filter(b => b.live).flatMap(b => [b.debtor, b.creditor]).filter(n => n && !known.has(norm(n))))]
    if (stray.length) add('tip', 'Boons', `Boons in play name ${plural(stray.length, 'party', 'parties')} who are neither an actor nor an organization: ${names(stray)}. Check the spelling, or make them.`, 'register')
  }

  if (f.history) {
    const h = f.history
    if (h.recaps && !h.digest) add('stale', 'History', `${plural(h.recaps, 'recap')} but no story so far yet. Write it in the Memory tab.`, 'memory')
    else if (h.stale) add('stale', 'History', `The story so far is missing ${plural(h.stale, 'session')}. Update it in the Memory tab.`, 'memory')
    else if (h.recaps) add('ok', 'History', `The story so far covers all ${plural(h.recaps, 'recap')}.`, 'memory')
  }
  for (const s of f.sessions ?? []) {
    if (s.log && !s.recap) add('stale', 'Sessions', `${s.name} was played (it has a live log) but never wrapped up.`, 'session')
    else if (s.recap && !s.saved) add('stale', 'Sessions', `${s.name} is wrapped up but its recap is not in the Chronicle History.`, 'session')
    if (s.pending) add('tip', 'Sessions', `${s.name}'s recap proposes ${plural(s.pending, 'change')} not yet applied or dismissed.`, 'session')
  }
  if (f.toCreate) add('tip', 'People', `${plural(f.toCreate, 'person', 'people')} your lore, prep or recaps name ${f.toCreate === 1 ? 'has' : 'have'} no actor yet. See the Register's To create.`, 'register')
  if (f.threads) {
    const open = f.threads.filter(t => t.status === 'open')
    const bare = open.filter(t => !String(t.detail ?? '').trim()).map(t => t.title)
    if (bare.length) add('tip', 'Threads', `${plural(bare.length, 'open thread')} with no word on where ${bare.length === 1 ? 'it stands' : 'they stand'}: ${names(bare)}.`, 'register')
    if (open.length > 15) add('tip', 'Threads', `${open.length} open threads; the oldest may be ready to go dormant.`, 'register')
  }
  return out.map((x, i) => ({ ...x, i })).sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.i - b.i).map(({ i, ...x }) => x)
}

/** "2 problems, 3 to bring up to date, 4 suggestions" ("All well" when there are none). */
export function healthSummary (findings) {
  const n = l => findings.filter(x => x.level === l).length
  const bits = [n('problem') && plural(n('problem'), 'problem'), n('stale') && `${n('stale')} to bring up to date`, n('tip') && plural(n('tip'), 'suggestion')].filter(Boolean)
  return bits.length ? bits.join(', ') : 'All well'
}
