/**
 * VtM Chronicle Suite — Ambiance: the hidden YouTube audio player
 *
 * One persistent YT.Player per client, created once and never recreated —
 * not when the Jukebox tab is switched away from, not when the whole app
 * window closes — so playback (and the cross-client sync in
 * jukebox-data.js) survives exactly like Foundry's own Playlist audio
 * does. It's visually hidden with near-zero size and opacity rather than
 * `display:none`, since some browsers throttle or suspend media inside a
 * display:none iframe.
 *
 * Autoplay policies block a client's very first programmatic play() until
 * that browser tab has seen a real user gesture. `primeOnFirstGesture`
 * plays-then-immediately-pauses (muted) on this client's first pointer
 * press anywhere in the window, which is the standard, well-documented way
 * to unlock a media element for the rest of the session — it's not a
 * guarantee for every browser, but it covers the common case without
 * requiring a dedicated "click to enable audio" step first.
 */

const HOST_ID = 'vtm-jukebox-player'

let apiReadyPromise = null
let player = null
let playerReadyPromise = null

function loadIframeApi () {
  if (apiReadyPromise) return apiReadyPromise
  apiReadyPromise = new Promise((resolve) => {
    if (window.YT?.Player) { resolve(window.YT); return }
    const previous = window.onYouTubeIframeAPIReady
    window.onYouTubeIframeAPIReady = () => {
      previous?.()
      resolve(window.YT)
    }
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    document.head.appendChild(script)
  })
  return apiReadyPromise
}

function injectHost () {
  if (document.getElementById(HOST_ID)) return
  const host = document.createElement('div')
  host.id = HOST_ID
  document.body.appendChild(host)
}

function primeOnFirstGesture () {
  const unlock = () => {
    try {
      player.mute()
      player.playVideo()
      player.pauseVideo()
      player.unMute()
    } catch (err) {
      console.warn(`${HOST_ID} | Autoplay priming failed (harmless — may just need one manual play)`, err)
    }
  }
  document.addEventListener('pointerdown', unlock, { once: true })
}

/** Creates the player once; later calls just return the existing instance. */
export function ensureYouTubePlayer ({ onEnded } = {}) {
  if (playerReadyPromise) return playerReadyPromise
  playerReadyPromise = (async () => {
    injectHost()
    const YT = await loadIframeApi()
    return new Promise((resolve) => {
      player = new YT.Player(HOST_ID, {
        height: '2',
        width: '2',
        playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, modestbranding: 1, playsinline: 1 },
        events: {
          onReady: () => {
            primeOnFirstGesture()
            resolve(player)
          },
          onStateChange: (event) => {
            if (event.data === YT.PlayerState.ENDED) onEnded?.()
          }
        }
      })
    })
  })()
  return playerReadyPromise
}

export function getYouTubePlayer () {
  return player
}

/**
 * Reads the video ids of a whole YouTube playlist without an API key: a
 * second, throwaway hidden player cues the playlist, and the IFrame API's
 * own getPlaylist() hands back its ids (YouTube caps this at about 200).
 * It never touches the persistent player, so whatever is playing keeps
 * playing. Resolves to [] if the list is private, empty or unreadable.
 */
export async function readYouTubePlaylist (listId, { timeoutMs = 12000 } = {}) {
  const YT = await loadIframeApi()
  // The IFrame API swaps the inner div for its iframe, so the hiding class lives on a wrapper.
  const wrap = document.createElement('div')
  wrap.className = 'vtm-jukebox-reader'
  const host = document.createElement('div')
  host.id = `vtm-jukebox-reader-${Math.random().toString(36).slice(2, 8)}`
  wrap.appendChild(host)
  document.body.appendChild(wrap)

  let reader = null
  const cleanup = () => {
    try { reader?.destroy?.() } catch { /* already gone */ }
    wrap.remove()
  }

  try {
    return await new Promise((resolve) => {
      let finished = false
      const finish = (ids) => { if (finished) return; finished = true; clearInterval(poll); clearTimeout(timer); resolve(ids) }
      const tryRead = () => {
        const ids = reader?.getPlaylist?.()
        if (Array.isArray(ids) && ids.length) finish(ids.filter(id => /^[A-Za-z0-9_-]{11}$/.test(id)))
      }
      const poll = setInterval(tryRead, 400)
      const timer = setTimeout(() => finish([]), timeoutMs)
      reader = new YT.Player(host.id, {
        height: '2',
        width: '2',
        playerVars: { autoplay: 0, controls: 0, listType: 'playlist', list: listId },
        events: {
          onReady: () => {
            try { reader.mute(); reader.cuePlaylist({ listType: 'playlist', list: listId }) } catch { /* poll still runs */ }
            tryRead()
          },
          onStateChange: tryRead,
          onError: () => finish([])
        }
      })
    })
  } finally {
    cleanup()
  }
}
