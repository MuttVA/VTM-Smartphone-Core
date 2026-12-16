// VtM Chronicle Suite — Stage: one small video player with the same few calls for YouTube and for video files.
// load() resolves once the player can seek; time() / duration() read it; seek(), play(), pause(), setVolume(), setMuted() steer it.
// play() resolves false when the browser refused to start it with sound (autoplay rules): the window then starts it muted
// and shows "Click for sound".

let ytApi = null
function loadYouTubeApi () {
  if (ytApi) return ytApi
  ytApi = new Promise((resolve) => {
    if (window.YT?.Player) return resolve(window.YT)
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => { previous?.(); resolve(window.YT) }
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const s = document.createElement('script')
      s.src = 'https://www.youtube.com/iframe_api'
      document.head.appendChild(s)
    }
  })
  return ytApi
}

const YT_ERRORS = {
  2: 'That YouTube link is not a valid video.',
  5: 'YouTube could not play this video in a window.',
  100: 'That YouTube video was removed or made private.',
  101: 'The owner of this video does not allow it to play outside YouTube. Save it as a video file and use the file instead.',
  150: 'The owner of this video does not allow it to play outside YouTube. Save it as a video file and use the file instead.'
}

export class YouTubeStagePlayer {
  constructor (mount, id, { onError } = {}) {
    this.mount = mount
    this.id = id
    this.onError = onError
    this.yt = null
    this.wantPlay = false
  }

  async load () {
    const YT = await loadYouTubeApi()
    const host = document.createElement('div')
    this.mount.appendChild(host)
    await new Promise((resolve) => {
      this.yt = new YT.Player(host, {
        width: '100%',
        height: '100%',
        videoId: this.id,
        playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, modestbranding: 1, playsinline: 1, rel: 0, iv_load_policy: 3 },
        events: {
          onReady: () => resolve(),
          onError: (e) => { this.onError?.(YT_ERRORS[e.data] ?? `YouTube error ${e.data}.`); resolve() }
        }
      })
    })
    return this
  }

  time () { try { return Number(this.yt?.getCurrentTime?.()) || 0 } catch { return 0 } }
  duration () { try { const d = Number(this.yt?.getDuration?.()); return d > 0 ? d : null } catch { return null } }
  playing () { try { return [1, 3].includes(this.yt?.getPlayerState?.()) } catch { return false } }
  paused () { return !this.playing() }
  seek (t) { try { this.yt?.seekTo?.(Math.max(0, t), true) } catch { /* not ready */ } }
  pause () { this.wantPlay = false; try { this.yt?.pauseVideo?.() } catch { /* not ready */ } }
  setVolume (v) { try { this.yt?.setVolume?.(Math.round(Math.max(0, Math.min(100, v)))) } catch { /* not ready */ } }
  setMuted (m) { try { if (m) this.yt?.mute?.(); else this.yt?.unMute?.() } catch { /* not ready */ } }
  isMuted () { try { return !!this.yt?.isMuted?.() } catch { return false } }

  /** YouTube never says no out loud: it just stays paused. Wait a moment and look. */
  async play () {
    this.wantPlay = true
    try { this.yt?.playVideo?.() } catch { return false }
    for (let i = 0; i < 12; i++) {
      await new Promise(r => setTimeout(r, 120))
      if (this.playing()) return true
    }
    return this.playing()
  }

  destroy () { try { this.yt?.destroy?.() } catch { /* gone */ } this.mount.innerHTML = '' }
}

export class FileStagePlayer {
  constructor (mount, src, { onError } = {}) {
    this.mount = mount
    this.src = src
    this.onError = onError
    this.v = null
  }

  async load () {
    const v = document.createElement('video')
    v.className = 'vs-video'
    v.playsInline = true
    v.preload = 'auto'
    v.disablePictureInPicture = true
    v.src = this.src
    this.v = v
    this.mount.appendChild(v)
    await new Promise((resolve) => {
      v.addEventListener('loadedmetadata', () => resolve(), { once: true })
      v.addEventListener('error', () => { this.onError?.('That video file could not be opened. Check the path, and that it is MP4 (H.264) or WebM.'); resolve() }, { once: true })
    })
    return this
  }

  time () { return Number(this.v?.currentTime) || 0 }
  duration () { const d = Number(this.v?.duration); return Number.isFinite(d) && d > 0 ? d : null }
  playing () { return !!this.v && !this.v.paused && !this.v.ended }
  paused () { return !this.playing() }
  seek (t) { if (this.v) try { this.v.currentTime = Math.max(0, t) } catch { /* not seekable yet */ } }
  pause () { this.v?.pause() }
  setVolume (v) { if (this.v) this.v.volume = Math.max(0, Math.min(1, v / 100)) }
  setMuted (m) { if (this.v) this.v.muted = !!m }
  isMuted () { return !!this.v?.muted }

  async play () {
    if (!this.v) return false
    try { await this.v.play(); return true } catch (err) { return err?.name === 'NotAllowedError' ? false : this.playing() }
  }

  destroy () { try { this.v?.pause(); this.v?.removeAttribute('src'); this.v?.load() } catch { /* gone */ } this.mount.innerHTML = '' }
}
