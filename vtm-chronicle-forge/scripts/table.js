/**
 * VtM Chronicle Suite — Forge: what is happening at the table (pure logic)
 *
 * The Co-GM answers during play, so it should know the night as it stands:
 * the chronicle's date and hour (the Calendar), the weather, the mood the
 * Ambiance is playing, the scene, who is on Mind's Theater's stage and in its
 * spotlight, the coterie's Hunger, damage and Humanity, the fight if there is
 * one, the last few lines of chat and rolls, the Masquerade heat on the
 * chosen coterie's domain, and the Session tab's live log. table-world.js
 * reads it all from Foundry into one snapshot; this turns the snapshot into
 * text. Ported from the DnD Athenaeum's table state (cogm-context.js).
 */

export const TABLE_PARTS = [
  ['scene', 'The night: date, hour, weather, mood, scene, stage'],
  ['coterie', 'The coterie: Hunger, damage, Humanity'],
  ['combat', 'The fight, when there is one'],
  ['chat', 'The last lines of chat and rolls'],
  ['session', 'Tonight so far (the Session tab\'s live log)']
]
export const TABLE_DEFAULTS = { scene: true, coterie: true, combat: true, chat: true, session: true, chatLines: 8 }

const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

/** A track's damage as words: "Health 7, 2 superficial and 1 aggravated (Impaired)". */
export function damageLine (label, t) {
  if (!t || !Number(t.max)) return ''
  const sup = Number(t.superficial) || 0
  const agg = Number(t.aggravated) || 0
  const hurt = [sup && `${sup} superficial`, agg && `${agg} aggravated`].filter(Boolean).join(' and ')
  const impaired = sup + agg >= Number(t.max)
  return `${label} ${t.max}${hurt ? `, ${hurt}` : ', unhurt'}${impaired ? (agg >= Number(t.max) ? ' (FALLEN: all aggravated)' : ' (Impaired)') : ''}`
}

/** One player character as a line. `c`: { name, clan, kind, hunger, health, willpower, humanity, stains, potency, owner }. */
export function characterLine (c) {
  const bits = [`${c.name}${c.owner ? ` (played by ${c.owner})` : ''}${c.clan || c.kind ? `, ${c.clan || c.kind}` : ''}`]
  if (c.hunger !== null && c.hunger !== undefined) bits.push(`Hunger ${c.hunger}${c.hunger >= 4 ? ' (close to frenzy: the Beast is at the door)' : c.hunger >= 3 ? ' (hungry: feeding is on their mind)' : ''}`)
  const h = damageLine('Health', c.health)
  const w = damageLine('Willpower', c.willpower)
  if (h) bits.push(h)
  if (w) bits.push(w)
  if (c.humanity !== null && c.humanity !== undefined) bits.push(`Humanity ${c.humanity}${c.stains ? ` with ${c.stains} stain${c.stains === 1 ? '' : 's'}` : ''}`)
  if (c.potency) bits.push(`Blood Potency ${c.potency}`)
  return bits.join('; ')
}

/**
 * The table as text for the Co-GM ("" when nothing is known). `s`: { date, hour, weather, mood, scene, sceneNote, stage: { active,
 * backdrop, shown, spotlight, caption, title }, present, party: [character], combat: { round, turn, order: [{ name, health, defeated }] },
 * chat: [{ who, text, roll }], heat: { coterie, value, notes, threats }, tonight: [lines] }. `parts`: which parts (TABLE_DEFAULTS).
 */
export function tableText (s = {}, parts = TABLE_DEFAULTS) {
  const p = { ...TABLE_DEFAULTS, ...parts }
  const out = []
  if (p.scene) {
    const lines = [
      s.date && `When: ${s.date}${s.hour ? `, ${s.hour}` : ''}`,
      s.weather && `Weather: ${s.weather}`,
      s.scene && `Scene: ${s.scene}${s.sceneNote ? ` (${clip(s.sceneNote, 300)})` : ''}`,
      s.mood && `Mood (the music playing): ${s.mood}`,
      s.present?.length && `On the map: ${s.present.slice(0, 16).join(', ')}${s.present.length > 16 ? ` and ${s.present.length - 16} more` : ''}`
    ].filter(Boolean)
    if (lines.length) out.push(`THE NIGHT\n${lines.join('\n')}`)
    const st = s.stage
    if (st?.active) {
      const stage = [
        st.title && `Scene title: ${st.title}`,
        st.backdrop && `Backdrop: ${st.backdrop}`,
        st.shown?.length && `On stage: ${st.shown.join(', ')}`,
        st.spotlight && `In the spotlight: ${st.spotlight}`,
        st.caption && `Caption shown: ${clip(st.caption, 200)}`
      ].filter(Boolean)
      if (stage.length) out.push(`MIND'S THEATER (what is on the players' screens now)\n${stage.join('\n')}`)
    }
    if (s.heat && (s.heat.value || s.heat.notes || s.heat.threats?.length)) {
      out.push(`MASQUERADE HEAT (${s.heat.coterie}'s domain)\n${[`Heat ${s.heat.value ?? 0}${s.heat.notes ? `: ${clip(s.heat.notes, 300)}` : ''}`, ...(s.heat.threats ?? []).slice(0, 5).map(t => `Threat: ${t.name}${t.status ? ` (${t.status})` : ''}${t.description ? `: ${clip(t.description, 160)}` : ''}`)].join('\n')}`)
    }
  }
  if (p.coterie && s.party?.length) out.push(`THE COTERIE (the players' characters, as their sheets stand now; refer to them by name)\n${s.party.map(c => `- ${characterLine(c)}`).join('\n')}`)
  if (p.combat && s.combat?.order?.length) {
    out.push(`THE FIGHT (round ${s.combat.round || 1}${s.combat.turn ? `, ${s.combat.turn}'s turn` : ''})\n${s.combat.order.map(c => `- ${c.name}${c.defeated ? ' (down)' : ''}${c.health ? `: ${c.health}` : ''}`).join('\n')}`)
  }
  if (p.chat && s.chat?.length) out.push(`THE LAST LINES OF CHAT (oldest first)\n${s.chat.slice(-(p.chatLines || 8)).map(m => `- ${m.who ? `${m.who}: ` : ''}${clip(m.text, 220)}${m.roll ? ` [${clip(m.roll, 120)}]` : ''}`).join('\n')}`)
  if (p.session && s.tonight?.length) out.push(`TONIGHT SO FAR (the Storyteller's live notes, oldest first)\n${s.tonight.slice(-8).map(t => `- ${clip(t, 300)}`).join('\n')}`)
  return out.length ? `AT THE TABLE NOW (live; it changes as play goes on)\n\n${out.join('\n\n')}` : ''
}

/** The blocks of a table text by heading, so a follow-up can send only the ones that changed. */
export function tableBlocks (text) {
  const out = {}
  for (const block of String(text ?? '').split(/\n\n(?=[A-Z][A-Z' ]+[A-Z](?: \(|\n))/)) {
    const head = block.split('\n')[0]
    if (/^AT THE TABLE NOW/.test(head)) continue
    out[head.replace(/ \(.*$/, '')] = block
  }
  return out
}

/** What changed at the table since `before` (both from tableText): the changed blocks, under the same heading, or "". */
export function tableChanges (before, now) {
  if (!now) return ''
  if (!before) return now
  const a = tableBlocks(before)
  const b = tableBlocks(now)
  const changed = Object.entries(b).filter(([k, v]) => a[k] !== v).map(([, v]) => v)
  const gone = Object.keys(a).filter(k => !(k in b))
  if (!changed.length && !gone.length) return ''
  return `AT THE TABLE NOW (what changed since your last answer)\n\n${[...changed, ...gone.map(k => `${k}: nothing now`)].join('\n\n')}`
}

/** A chat message as one plain line: { who, text, roll } ("" text and roll for something with nothing to say). */
export function chatLine ({ alias = '', content = '', flavor = '', rolls = [] } = {}) {
  const plain = html => String(html ?? '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim()
  const rolled = rolls.length
  const text = rolled ? plain(flavor) || 'a roll' : plain(content)
  const roll = rolled ? rolls.map(r => [r.formula, r.total !== undefined && r.total !== null ? `= ${r.total}` : ''].filter(Boolean).join(' ')).join('; ') + (plain(content) ? `; ${clip(plain(content), 120)}` : '') : ''
  return { who: alias, text, roll }
}
