/**
 * VtM Chronicle Suite — Forge: SPC preview
 *
 * What the GM sees before an SPC is created: every number as it will be
 * written to the sheet, and — beside each named power, merit, clan and piece
 * of gear — whether it was found in the world/compendiums (a real entry will
 * be copied) or is new (it will be generated).
 */

import { SPC_TYPES, TIER_GUIDE } from './spec-spc.js'
import { sourceLabel } from './packs.js'

const esc = s => foundry.utils.escapeHTML(String(s ?? ''))
const dots = n => '●'.repeat(n) + '○'.repeat(Math.max(0, 5 - n))

export const mark = hit => (hit
  ? `<span class="vtm-forge-found" title="A real entry will be copied from ${esc(sourceLabel(hit))}"><i class="fa-solid fa-circle-check"></i> ${esc(sourceLabel(hit))}</span>`
  : '<span class="vtm-forge-new" title="Not found in your world or compendiums: it will be generated"><i class="fa-solid fa-star"></i> new</span>')

const paragraphs = text => String(text ?? '').split(/\n\s*\n|\n/).filter(Boolean).map(p => `<p>${esc(p)}</p>`).join('')

export function spcPreview (spec, resolved, vocab, { busy = false, qty = 1, editing = false, portraitPath = '' } = {}) {
  const skillName = id => vocab.label(`skills.${id}`)
  const discName = id => vocab.disciplines.find(d => d.id === id)?.name ?? id
  const edgeName = id => vocab.edges.find(e => e.id === id)?.name ?? id
  const giftName = id => vocab.gifts.find(g => g.id === id)?.name ?? id
  const p = spec.standardPools
  const v = spec.vampire
  const powerHits = new Map(resolved.powers.map(r => [r.spec, r.hit]))
  const perkHits = new Map(resolved.perks.map(r => [r.spec, r.hit]))
  const giftHits = new Map(resolved.gifts.map(r => [r.spec, r.hit]))
  const featureHits = new Map(resolved.features.map(r => [r.spec, r.hit]))
  const gearHits = new Map(resolved.gear.map(r => [r.spec, r.hit]))

  const b = spec.bio
  const bio = [['Concept', b.concept], ['Ambition', b.ambition], ['Desire', b.desire], ['Appearance', b.appearance], ['Personality', b.personality], ['History', b.history], ['Secrets (GM only)', b.secrets]]
    .filter(([, t]) => t).map(([l, t]) => `<details class="vtm-forge-bio"><summary>${l}</summary>${paragraphs(t)}</details>`).join('')
  const hooks = b.hooks.length ? `<details class="vtm-forge-bio" open><summary>Hooks</summary><ul>${b.hooks.map(h => `<li>${esc(h)}</li>`).join('')}</ul></details>` : ''

  const vampire = v ? `<h4>${spec.spcType === 'ghoul' ? 'Ghoul' : 'Vampire'}</h4>
    <p class="vtm-forge-line">${v.clan ? `<strong>Clan</strong> ${esc(v.clan)} ${mark(resolved.clan?.hit)} · ` : ''}${v.generation ? `<strong>Generation</strong> ${esc(v.generation)} · ` : ''}${spec.spcType === 'vampire' ? `<strong>Blood Potency</strong> ${v.bloodPotency} · ` : ''}<strong>Hunger</strong> ${v.hunger} · <strong>Humanity</strong> ${v.humanity}${v.sire ? ` · <strong>${spec.spcType === 'ghoul' ? 'Domitor' : 'Sire'}</strong> ${esc(v.sire)}` : ''}${v.predatorType ? ` · <strong>Predator</strong> ${esc(v.predatorType)} ${resolved.predator?.hit ? mark(resolved.predator.hit) : '<span class="vtm-forge-quiet">(noted in the biography)</span>'}` : ''}</p>` : ''

  const disciplines = spec.disciplines.length ? `<h4>Disciplines</h4>${spec.disciplines.map(d => `<div class="vtm-forge-feature"><strong>${esc(discName(d.discipline))}</strong> <span class="vtm-forge-dots">${dots(d.dots)}</span>
    ${d.powers.length ? `<ul class="vtm-forge-items">${d.powers.map(pw => `<li><span class="vtm-forge-lvl">Lv ${pw.level}</span> ${esc(pw.name)} ${mark(powerHits.get(pw))}${!powerHits.get(pw) && pw.system ? `<div class="vtm-forge-desc">${esc(pw.system)}</div>` : ''}</li>`).join('')}</ul>` : '<span class="vtm-forge-quiet"> no named powers</span>'}</div>`).join('')}` : ''

  const h = spec.hunter
  const hunter = h ? `<h4>Hunter</h4>
    <p class="vtm-forge-line">${h.creed ? `<strong>Creed</strong> ${esc(h.creed)} · ` : ''}<strong>Desperation</strong> ${h.desperation} · <strong>Danger</strong> ${h.danger}${h.despair ? ' · <strong class="vtm-forge-mech">Despair</strong>' : ''}${h.drive ? ` · <strong>Drive</strong> ${esc(h.drive)}` : ''}</p>` : ''
  const edges = spec.edges.length ? `<h4>Edges</h4>${spec.edges.map(e => `<div class="vtm-forge-feature"><strong>${esc(edgeName(e.edge))}</strong> <span class="vtm-forge-dots">${dots(e.dots)}</span>
    ${e.perks.length ? `<ul class="vtm-forge-items">${e.perks.map(pk => `<li>${esc(pk.name)} ${mark(perkHits.get(pk))}${!perkHits.get(pk) && pk.description ? `<div class="vtm-forge-desc">${esc(pk.description)}</div>` : ''}</li>`).join('')}</ul>` : '<span class="vtm-forge-quiet"> no named perks</span>'}</div>`).join('')}` : ''

  const w = spec.werewolf
  const werewolf = w ? `<h4>Werewolf</h4>
    <p class="vtm-forge-line">${w.auspice ? `<strong>Auspice</strong> ${esc(w.auspice)} · ` : ''}${w.tribe ? `<strong>Tribe</strong> ${esc(w.tribe)} · ` : ''}<strong>Rage</strong> ${w.rage} · <strong>Renown</strong> Glory ${w.renown.glory} / Honor ${w.renown.honor} / Wisdom ${w.renown.wisdom}</p>` : ''
  const gifts = spec.gifts.length ? `<h4>Gifts</h4>${spec.gifts.map(g => `<div class="vtm-forge-feature"><strong>${esc(giftName(g.gift))}</strong> <span class="vtm-forge-dots">${dots(g.dots)}</span>
    ${g.powers.length ? `<ul class="vtm-forge-items">${g.powers.map(pw => `<li><span class="vtm-forge-lvl">Lv ${pw.level}</span> ${esc(pw.name)} ${mark(giftHits.get(pw))}${!giftHits.get(pw) && pw.description ? `<div class="vtm-forge-desc">${esc(pw.description)}</div>` : ''}</li>`).join('')}</ul>` : '<span class="vtm-forge-quiet"> no named gifts</span>'}</div>`).join('')}` : ''

  const traits = spec.traits.length ? `<h4>Traits</h4>${spec.traits.map(t => `<div class="vtm-forge-feature"><strong>${esc(t.name)}</strong>${t.dice ? ` <span class="vtm-forge-mech">${t.dice} dice</span>` : ''} ${esc(t.text)}</div>`).join('')}` : ''

  const features = spec.features.length ? `<h4>Merits, flaws and backgrounds</h4><ul class="vtm-forge-items">${spec.features.map(f => `<li>${esc(f.name)} <em>(${f.kind}, ${f.points})</em> ${mark(featureHits.get(f))}</li>`).join('')}</ul>` : ''
  const gear = spec.gear.length ? `<h4>Gear</h4><ul class="vtm-forge-items">${spec.gear.map(g => `<li>${esc(g.name)} <em>(${g.kind}${g.kind === 'weapon' ? `, ${g.weaponType}, value ${g.weaponValue}` : g.kind === 'armor' ? `, armor ${g.armorValue}` : ''})</em> ${mark(gearHits.get(g))}</li>`).join('')}</ul>` : ''

  const portrait = `<div class="vtm-forge-portrait-picker">
    <img class="vtm-forge-portrait-thumb" src="${esc(portraitPath || 'icons/svg/mystery-man.svg')}" alt="">
    <div class="vtm-forge-portrait-actions">
      <button type="button" data-act="pick-portrait" ${busy ? 'disabled' : ''}><i class="fa-solid fa-upload"></i> ${portraitPath ? 'Change Portrait' : 'Upload Portrait'}</button>
      ${portraitPath ? `<button type="button" data-act="clear-portrait" ${busy ? 'disabled' : ''}>Use Default</button>` : ''}
    </div>
  </div>`

  return `<section class="vtm-forge-card vtm-forge-preview">
    <div class="vtm-forge-head">${portrait}<div class="vtm-forge-headtext"><h3>${esc(spec.name)}</h3><small>${esc(spec.title)}${spec.title ? ' · ' : ''}${SPC_TYPES[spec.spcType]} · ${esc(TIER_GUIDE[spec.tier].label)}</small></div></div>
    ${spec.summary ? `<p class="vtm-forge-summary">${esc(spec.summary)}</p>` : ''}
    ${spec.warnings.length ? `<ul class="vtm-forge-warnlist">${spec.warnings.map(w => `<li><i class="fa-solid fa-triangle-exclamation"></i> ${esc(w)}</li>`).join('')}</ul>` : ''}
    <div class="vtm-forge-core"><span><b>Physical</b> ${p.physical}</span><span><b>Social</b> ${p.social}</span><span><b>Mental</b> ${p.mental}</span><span><b>Health</b> ${spec.health}</span><span><b>Willpower</b> ${spec.willpower}</span><span><b>Difficulty</b> ${spec.generalDifficulty.normal} / ${spec.generalDifficulty.strongest}</span></div>
    ${spec.exceptionalPools.length ? `<p class="vtm-forge-line"><strong>Exceptional pools</strong> ${spec.exceptionalPools.map(e => `${esc(skillName(e.skill))} ${e.value}`).join(', ')}</p>` : ''}
    ${vampire}${disciplines}${hunter}${edges}${werewolf}${gifts}${traits}${features}${gear}
    ${bio || hooks ? `<h4>Biography</h4>${bio}${hooks}` : ''}
    <div class="vtm-forge-refine"><label class="vtm-forge-label"><i class="fa-solid fa-wand-magic-sparkles"></i> Not quite right?</label>
      <p class="vtm-forge-hint">Describe the change in plain words — everything else stays the same.</p>
      <div class="vtm-forge-row"><input type="text" name="revise" placeholder="e.g. make her a Ventrue, drop her Willpower, give her a Guild contact" ${busy ? 'disabled' : ''}><button type="button" data-act="revise" ${busy ? 'disabled' : ''}><i class="fa-solid fa-pen-to-square"></i> Revise</button></div></div>
    <div class="vtm-forge-row vtm-forge-actions">${editing ? '' : `<label class="vtm-forge-check" title="Create this many separate actors with the same stats">How many <input type="number" name="qty" min="1" max="30" value="${qty}" ${busy ? 'disabled' : ''}></label>`}<button type="button" class="vtm-forge-primary" data-act="create" ${busy ? 'disabled' : ''}><i class="fa-solid ${editing ? 'fa-floppy-disk' : 'fa-user-plus'}"></i> ${editing ? 'Save changes' : 'Create SPC'}</button><button type="button" data-act="regenerate" ${busy ? 'disabled' : ''}><i class="fa-solid fa-dice"></i> Try a different one</button><button type="button" data-act="discard">Discard</button></div>
  </section>`
}
