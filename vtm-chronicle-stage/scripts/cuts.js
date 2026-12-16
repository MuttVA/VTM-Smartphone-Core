// VtM Chronicle Suite — Stage: the pure rules (no Foundry here, so tests run in plain Node).
// A performance is one video plus a list of cuts (the parts with the choreography). The cuts play back to back as one
// "show timeline": show time 0 is the start of the first cut, and when a cut ends the show jumps to the next cut's start.
// Every screen works out the same video position from the same show time, so the jumps land together.

/** "1:12" / "01:02:03" / "75" / "1m12s" / "75.5" -> seconds, or null. */
export function parseTime (text) {
  const s = String(text ?? '').trim().toLowerCase()
  if (!s) return null
  const hms = s.match(/^(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+(?:\.\d+)?)s)?$/)
  if (hms && (hms[1] || hms[2] || hms[3])) return (Number(hms[1] || 0) * 3600) + (Number(hms[2] || 0) * 60) + Number(hms[3] || 0)
  if (!/^\d+(?::\d{1,2}){0,2}(?:\.\d+)?$/.test(s)) return null
  return s.split(':').reduce((acc, part) => acc * 60 + Number(part), 0)
}

/** 72 -> "1:12", 3723 -> "1:02:03". Fractions are dropped. */
export function formatTime (sec) {
  if (sec == null || !Number.isFinite(Number(sec))) return '--:--'
  const t = Math.max(0, Math.floor(Number(sec)))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = String(t % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/**
 * Reads the cuts box: one cut per line (commas work too), "start-end label".
 * "1:12-2:40 Floor work", "3:05 - 3:50", "4:10-" (to the end of the video), "4:10" (same).
 * Returns { cuts: [{ start, end|null, label }], bad: [lines it could not read] }. Empty box = the whole video.
 */
export function parseCuts (text) {
  const cuts = []
  const bad = []
  for (const raw of String(text ?? '').split(/\n|;|,(?=\s*\d)/)) {
    const line = raw.trim()
    if (!line) continue
    const m = line.match(/^([\d:.hms]+)\s*(?:(?:-|–|—|to)\s*([\d:.hms]*))?\s*(.*)$/i)
    const start = m ? parseTime(m[1]) : null
    const end = m && m[2] ? parseTime(m[2]) : null
    if (start == null || (m[2] && end == null) || (end != null && end <= start)) { bad.push(line); continue }
    cuts.push({ start, end, label: (m[3] || '').replace(/^[\s:–—-]+/, '').trim() })
  }
  return { cuts, bad }
}

/** The cuts back as box text, one per line. */
export function cutsToText (cuts) {
  return (cuts ?? []).map(c => `${formatTime(c.start)}-${c.end == null ? '' : formatTime(c.end)}${c.label ? ` ${c.label}` : ''}`).join('\n')
}

/** The cuts to actually play: none means the whole video. An open end uses the video's length when it is known. */
export function segments (cuts, duration = null) {
  const list = (cuts?.length ? cuts : [{ start: 0, end: null, label: '' }])
  const dur = Number.isFinite(duration) && duration > 0 ? duration : null
  return list.map(c => {
    let end = c.end ?? dur
    if (end != null && dur != null) end = Math.min(end, dur)
    return { start: c.start, end, len: end == null ? Infinity : Math.max(0, end - c.start), label: c.label || '' }
  })
}

export function totalLength (cuts, duration = null) {
  return segments(cuts, duration).reduce((a, s) => a + s.len, 0)
}

/**
 * Show time -> where the video should be.
 * { index, real, ended } — index of the cut playing, the video second, and whether the show is over (stays on the last frame).
 */
export function locate (showTime, cuts, { duration = null, loop = false } = {}) {
  const segs = segments(cuts, duration)
  const total = segs.reduce((a, s) => a + s.len, 0)
  let t = Math.max(0, Number(showTime) || 0)
  if (loop && Number.isFinite(total) && total > 0) t %= total
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]
    if (t < s.len) return { index: i, real: s.start + t, ended: false }
    t -= s.len
  }
  const last = segs[segs.length - 1]
  return { index: segs.length - 1, real: last.end ?? last.start, ended: true }
}

/** The show time at which cut i starts (for "jump to this cut"). */
export function cutStart (index, cuts, duration = null) {
  const segs = segments(cuts, duration)
  let t = 0
  for (let i = 0; i < Math.min(index, segs.length); i++) t += segs[i].len
  return Number.isFinite(t) ? t : 0
}

/** Where the show is right now, from the shared clock. play = { playing, at (server ms), pos (show seconds) }. */
export function showTimeNow (play, now) {
  if (!play) return 0
  const pos = Number(play.pos) || 0
  return play.playing ? pos + Math.max(0, (Number(now) - Number(play.at)) / 1000) : pos
}

/** What kind of source a link or path is: { kind: 'youtube', id, start } or { kind: 'file', src }. */
export function readSource (src) {
  const s = String(src ?? '').trim()
  if (!s) return null
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return { kind: 'youtube', id: s, start: null }
  let url = null
  try { url = new URL(s) } catch { /* a Foundry file path */ }
  const host = url?.hostname.replace(/^www\.|^m\.|^music\./, '') ?? ''
  if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
    let id = null
    if (host === 'youtu.be') id = url.pathname.slice(1, 12)
    else id = url.searchParams.get('v') || (url.pathname.match(/\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})/) || [])[1] || null
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null
    const t = url.searchParams.get('t') || url.searchParams.get('start')
    return { kind: 'youtube', id, start: t ? parseTime(t) : null }
  }
  return { kind: 'file', src: s }
}

/** The window's spot on the stage, in percent of the stage: x/y of the top-left corner, w = width. Kept on the stage. */
export function clampRect (rect, aspect = 16 / 9, hostAspect = 16 / 9) {
  const w = Math.min(95, Math.max(12, Number(rect?.w) || 30))
  const hPct = w * (hostAspect / aspect) // height as percent of the host's height
  const x = Math.min(100 - w, Math.max(0, Number(rect?.x) || 0))
  const y = Math.min(Math.max(0, 100 - hPct), Math.max(0, Number(rect?.y) || 0))
  return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0, w }
}

export const DEFAULT_RECT = { x: 64, y: 8, w: 30 }
