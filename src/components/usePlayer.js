// The reciter player shared by the Mushaf and Recite: follows the active word, repeats an ayah, plays one word.
import { useEffect, useRef, useState } from 'react'
import { activeAt, ayahSpan, wordSpan } from '../lib/recitation'

/**
 * Plays a reciter with word timings (QUL or Quran.com): follows the active word, repeats an ayah, plays one word on its own.
 * file is an app recitation file (src/lib/recitation.js).
 */
export default function usePlayer(file, lastAyah, onPos) {
  const audio = useRef(null)
  const st = useRef({ ayah: 1, left: 1, repeat: 1, stopAt: null, raf: 0 })
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeedState] = useState(1)
  const [buffering, setBuffering] = useState(false)
  const [failed, setFailed] = useState(false)
  const posRef = useRef(onPos); posRef.current = onPos
  // the audio element's handlers outlive renders: read the current reciter and speed through refs
  const fileRef = useRef(file); fileRef.current = file
  const speedRef = useRef(speed); speedRef.current = speed

  function el() {
    if (!audio.current) {
      const a = new Audio()
      a.preload = 'auto'
      a.addEventListener('ended', () => ended())
      a.addEventListener('pause', () => { setPlaying(false); setBuffering(false) })
      a.addEventListener('play', () => { setPlaying(true); setFailed(false) })
      // streamed audio: show when it is still loading, and when it cannot be played at all
      a.addEventListener('waiting', () => setBuffering(true))
      a.addEventListener('playing', () => setBuffering(false))
      a.addEventListener('error', () => { if (a.getAttribute('src')) { setFailed(true); setBuffering(false); setPlaying(false) } })
      audio.current = a
    }
    return audio.current
  }
  function tick() {
    const a = audio.current, s = st.current
    if (!a || a.paused) return
    const ms = a.currentTime * 1000
    if (s.stopAt != null && ms >= s.stopAt) { a.pause(); s.stopAt = null; return }
    if (fileRef.current.kind === 'surah') {
      const span = ayahSpan(fileRef.current, s.ayah)
      if (span && ms >= span[1]) {
        if (s.left > 1) { s.left--; a.currentTime = span[0] / 1000 } // repeat this ayah
        else { s.left = s.repeat; s.ayah = Math.min(s.ayah + 1, lastAyah) }
      }
    }
    const at = activeAt(fileRef.current, ms, fileRef.current.kind === 'ayah' ? s.ayah : null)
    posRef.current(at)
    s.raf = requestAnimationFrame(tick)
  }
  function ended() {
    const s = st.current
    if (fileRef.current.kind === 'ayah' && s.stopAt == null) {
      if (s.left > 1) { s.left--; start(s.ayah, 0); return }
      if (s.ayah < lastAyah && fileRef.current.ayahs[s.ayah + 1]) { s.left = s.repeat; start(s.ayah + 1, 0); return }
    }
    setPlaying(false); posRef.current({ ayah: null, word: 0 })
  }
  function start(ayah, fromMs, stopAt = null) {
    const a = el(), s = st.current
    s.ayah = ayah; s.stopAt = stopAt
    const src = fileRef.current.kind === 'surah' ? fileRef.current.audio : fileRef.current.ayahs[ayah]?.audio
    if (!src) return
    const go = () => {
      a.currentTime = (fileRef.current.kind === 'surah' && fromMs == null ? ayahSpan(fileRef.current, ayah)[0] : fromMs || 0) / 1000
      a.playbackRate = speedRef.current
      a.play().then(() => { cancelAnimationFrame(s.raf); s.raf = requestAnimationFrame(tick) }, () => { setPlaying(false); setBuffering(false) })
    }
    if (!a.src.endsWith(src)) { setBuffering(true); setFailed(false); a.src = src; a.addEventListener('loadedmetadata', go, { once: true }); a.load() } else go()
  }
  const api = {
    playing, speed, buffering, failed,
    /** The ayah playing now (or last played). */
    get ayah() { return st.current.ayah },
    /** Play from an ayah (and word), carrying on to the end of the surah. */
    playFrom(ayah, word = 0) {
      const s = st.current
      s.left = s.repeat
      const ws = word ? wordSpan(fileRef.current, ayah, word) : null
      start(ayah, ws ? ws[0] : (fileRef.current.kind === 'surah' ? null : 0))
    },
    /** Just one ayah, then stop. */
    playAyah(ayah) {
      const s = st.current
      s.left = 1
      const span = ayahSpan(fileRef.current, ayah)
      if (!span) return
      start(ayah, fileRef.current.kind === 'surah' ? span[0] : 0, span[1] ?? Infinity)
    },
    /** Just one word: how it should sound. */
    playWord(ayah, word) {
      const ws = wordSpan(fileRef.current, ayah, word)
      if (ws) start(ayah, ws[0], ws[1])
    },
    pause() { audio.current?.pause() },
    resume() { if (audio.current?.src) { audio.current.play(); cancelAnimationFrame(st.current.raf); st.current.raf = requestAnimationFrame(tick) } },
    setRepeat(n) { st.current.repeat = n; st.current.left = n },
    setSpeed(v) { setSpeedState(v); if (audio.current) audio.current.playbackRate = v },
    stop() { const a = audio.current; if (a) { a.pause(); a.removeAttribute('src') } cancelAnimationFrame(st.current.raf); posRef.current({ ayah: null, word: 0 }) },
  }
  useEffect(() => () => { audio.current?.pause(); cancelAnimationFrame(st.current.raf) }, [])
  return api
}
