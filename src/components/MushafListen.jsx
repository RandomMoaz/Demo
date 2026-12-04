// The Mushaf text with a reciter: a listen bar at the bottom, the ayah and word being recited lit up as it plays.
import { useEffect, useMemo, useRef, useState } from 'react'
import usePlayer from './usePlayer'
import { reciteText } from './Recite'
import { loadReciters, loadRecitation, reciterName } from '../lib/reciters'
import './mushafListen.css'
import { TajweedWord } from './Tajweed'
import { tajweedAyah } from '../lib/tajweed'

const T = {
  en: { listen: 'Listen', prev: 'Previous ayah', next: 'Next ayah', ayah: (n, of) => `Ayah ${n} of ${of}`, fromHere: (n) => `Play from ayah ${n}` },
  ar: { listen: 'استماع', prev: 'الآية السابقة', next: 'الآية التالية', ayah: (n, of) => `الآية ${n} من ${of}`, fromHere: (n) => `شغّل من الآية ${n}` },
  de: { listen: 'Anhören', prev: 'Vorheriger Vers', next: 'Nächster Vers', ayah: (n, of) => `Vers ${n} von ${of}`, fromHere: (n) => `Ab Vers ${n} abspielen` },
  fr: { listen: 'Écouter', prev: 'Verset précédent', next: 'Verset suivant', ayah: (n, of) => `Verset ${n} sur ${of}`, fromHere: (n) => `Lire à partir du verset ${n}` },
  es: { listen: 'Escuchar', prev: 'Aleya anterior', next: 'Aleya siguiente', ayah: (n, of) => `Aleya ${n} de ${of}`, fromHere: (n) => `Reproducir desde la aleya ${n}` },
  ja: { listen: '聴く', prev: '前の節', next: '次の節', ayah: (n, of) => `${of}節中 第${n}節`, fromHere: (n) => `第${n}節から再生` },
}
const SPEEDS = [1, 1.25, 0.75]
const LOCALE_NUM = { ar: 'ar-EG' }
const arNum = (n) => String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d])

/** Mushaf text for one surah, with the built-in or installed reciter. ayat: [{ n, ar }]. */
export default function MushafListen({ surah, ayat, lang, fontSize = 27, tajweed = false, focusAyah = null }) {
  const t = { ...reciteText(lang), ...(T[lang] || T.en) }
  const num = (n) => new Intl.NumberFormat(LOCALE_NUM[lang] || lang).format(n)
  const [reciter, setReciter] = useState(null)
  const [file, setFile] = useState(null)
  const [fileErr, setFileErr] = useState(false)
  const [reload, setReload] = useState(0)
  const [pos, setPos] = useState({ ayah: null, word: 0 })
  const player = usePlayer(file || { kind: 'ayah', ayahs: {} }, ayat.length, setPos)
  const textRef = useRef(null)
  const words = useMemo(() => Object.fromEntries(ayat.map((a) => [a.n, a.ar.trim().split(/\s+/)])), [ayat])
  const tj = useMemo(() => (tajweed ? Object.fromEntries(ayat.map((a) => [a.n, tajweedAyah(a.ar)])) : null), [ayat, tajweed])

  useEffect(() => { loadReciters().then((list) => setReciter(list.find((r) => r.surahs.includes(surah)) || null)) }, [surah])
  // timings are loaded when the reader first presses play, not on every surah opened
  const [wanted, setWanted] = useState(false)
  useEffect(() => {
    if (!wanted || !reciter) return
    let alive = true
    setFileErr(false)
    loadRecitation(reciter.slug, surah).then((f) => { if (alive) { setFile(f); setFileErr(!f) } })
    return () => { alive = false }
  }, [wanted, reciter, surah, reload])
  // once the timings are in, start where the reader asked
  const startAt = useRef(null)
  useEffect(() => {
    if (!file || !startAt.current) return
    const [a, w] = startAt.current
    startAt.current = null
    player.playFrom(a, w)
  }, [file]) // eslint-disable-line react-hooks/exhaustive-deps

  // opened at one ayah: bring it into view and light it up for a moment
  const [focused, setFocused] = useState(focusAyah)
  useEffect(() => {
    if (!focusAyah) return
    const el = textRef.current?.querySelectorAll('.ml-ayah')[ayat.findIndex((a) => a.n === focusAyah)]
    el?.scrollIntoView({ block: 'center' })
    const id = setTimeout(() => setFocused(null), 3500)
    return () => clearTimeout(id)
  }, [focusAyah]) // eslint-disable-line react-hooks/exhaustive-deps

  // keep the ayah being recited in view
  useEffect(() => {
    if (!player.playing || !pos.ayah) return
    const el = textRef.current?.querySelector('.ml-ayah.on')
    if (!el) return
    const r = el.getBoundingClientRect()
    if (r.top < 120 || r.bottom > window.innerHeight - 140) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [pos.ayah, player.playing])

  function playFrom(a, w = 0) {
    if (!reciter) return
    if (!file) { startAt.current = [a, w]; setWanted(true); if (fileErr) setReload((n) => n + 1); return }
    player.playFrom(a, w)
  }
  const current = pos.ayah || (file ? player.ayah : null)
  const toggle = () => (player.playing ? player.pause() : pos.ayah ? player.resume() : playFrom(current || 1))
  const step = (d) => playFrom(Math.min(ayat.length, Math.max(1, (current || 1) + d)))
  const loading = wanted && !fileErr && (!file || player.buffering)
  const active = pos.ayah != null

  return (
    <>
      <div className="mushaf-frame">
        <div ref={textRef} className={`mushaf-flow${active ? ' ml-live' : ''}`} style={{ fontSize, lineHeight: 2.35, textAlign: 'justify', textAlignLast: 'center', direction: 'rtl' }}>
          {ayat.map((a) => (
            <span key={a.n} className={`ml-ayah${pos.ayah === a.n ? ' on' : ''}${focused === a.n ? ' focus' : ''}`}>
              {words[a.n].map((w, i) => (
                <span key={i} className={`ml-w${pos.ayah === a.n && pos.word === i + 1 ? ' now' : ''}`}
                  onClick={active ? () => playFrom(a.n, i + 1) : undefined}>{tj ? <TajweedWord segs={tj[a.n][i]} /> : w}{' '}</span>
              ))}
              <button type="button" className="ayah-num ml-num" onClick={() => playFrom(a.n)} aria-label={t.fromHere(a.n)} disabled={!reciter}>{arNum(a.n)}</button>{' '}
            </span>
          ))}
        </div>
      </div>

      {reciter && (
        <div className="ml-bar" role="region" aria-label={t.listen} dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          <div className="ml-info">
            <b title={reciterName(reciter, lang)}>{reciterName(reciter, lang, true)}</b>
            {fileErr || player.failed ? (
              <small className="err" role="alert">{t.loadErr} <button type="button" onClick={() => { player.stop(); setReload((n) => n + 1) }}>{t.retry}</button></small>
            ) : (
              <small role="status">{loading ? t.loading : current ? t.ayah(num(current), num(ayat.length)) : reciter.source}</small>
            )}
          </div>
          <div className="ml-ctl" dir="ltr">
            <button type="button" className="ml-btn" onClick={() => step(-1)} aria-label={t.prev} disabled={!current}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 5h2v14H6zM20 5v14L9 12z" /></svg>
            </button>
            <button type="button" className={`ml-play${player.playing ? ' on' : ''}${loading ? ' wait' : ''}`} onClick={toggle} aria-label={player.playing ? t.pause : t.play}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                {player.playing ? <><rect x="6.5" y="5" width="4" height="14" rx="1.2" /><rect x="13.5" y="5" width="4" height="14" rx="1.2" /></> : <path d="M8 5.5v13l11-6.5z" />}
              </svg>
            </button>
            <button type="button" className="ml-btn" onClick={() => step(1)} aria-label={t.next} disabled={!current}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16 5h2v14h-2zM4 5v14l11-7z" /></svg>
            </button>
            <button type="button" className="ml-speed latin" onClick={() => player.setSpeed(SPEEDS[(SPEEDS.indexOf(player.speed) + 1) % SPEEDS.length])} aria-label={t.speed}>{player.speed}×</button>
          </div>
        </div>
      )}
    </>
  )
}
