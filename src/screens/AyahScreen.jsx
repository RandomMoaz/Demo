// آية وعبرة: the ayah of the day on Home, and its own screen — listen word by word, the meaning and a short tafsir,
// the lesson and one thing to do today, an ayah for how you feel, the days before, saved ayat, and sharing.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '../context/AppContext'
import { hijriLabel } from '../lib/events'
import { THEME_NAMES } from '../lib/dailyAyat'
import {
  ayahOfDay, dayNumber, pastDays, forTheme, themes, byKey, loadMine, toggleReflected, toggleSaved, markSeen, streak,
  loadMeaning, loadTafsir, shareText,
} from '../lib/dailyAyah'
import { loadReciters, loadRecitation, reciterName } from '../lib/reciters'
import usePlayer from '../components/usePlayer'
import './ayah.css'

const TX = {
  en: {
    title: 'Ayah of the day', lessonH: 'The lesson', actH: 'For today', listen: 'Listen', pause: 'Pause', loading: 'Loading…',
    mushaf: 'Read in the Mushaf', share: 'Share', copied: 'Copied', save: 'Save', saved: 'Saved',
    reflect: 'I reflected on it today', reflected: 'Reflected today', streak: (n) => `${n}-day streak`,
    meaningBy: (s) => `Translation: ${s}`, tafsirH: 'Tafsir', tafsirLoad: 'Loading the tafsir…', tafsirOff: 'Couldn’t load the tafsir. Check your connection.',
    readMore: 'Read the full tafsir on Quran.com', inEnglish: 'in English', feel: 'An ayah for how you feel', another: 'Another ayah',
    backToday: 'Back to today’s ayah', pastH: 'The days before', savedH: 'Saved ayat', noSaved: 'Tap Save on an ayah to keep it here.',
    isNew: 'New', open: 'Read and reflect', yesterday: 'Yesterday', audioOff: 'Couldn’t load the recitation.',
  },
  ar: {
    title: 'آية وعبرة', lessonH: 'العبرة', actH: 'عمل اليوم', listen: 'استمع', pause: 'إيقاف', loading: 'جارٍ التحميل…',
    mushaf: 'اقرأها في المصحف', share: 'مشاركة', copied: 'نُسخت', save: 'حفظ', saved: 'محفوظة',
    reflect: 'تأمّلتها اليوم', reflected: 'تأمّلتها اليوم ✓', streak: (n) => `${n} أيام متتالية`,
    meaningBy: (s) => `الترجمة: ${s}`, tafsirH: 'التفسير', tafsirLoad: 'جارٍ تحميل التفسير…', tafsirOff: 'تعذّر تحميل التفسير. تحقّق من اتصالك.',
    readMore: 'اقرأ التفسير كاملًا على Quran.com', inEnglish: 'بالإنجليزية', feel: 'آية لما تشعر به', another: 'آية أخرى',
    backToday: 'العودة إلى آية اليوم', pastH: 'الأيام السابقة', savedH: 'آيات محفوظة', noSaved: 'اضغط «حفظ» على آية لتجدها هنا.',
    isNew: 'جديدة', open: 'اقرأ وتأمّل', yesterday: 'أمس', audioOff: 'تعذّر تحميل التلاوة.',
  },
  de: {
    title: 'Vers des Tages', lessonH: 'Die Lehre', actH: 'Für heute', listen: 'Anhören', pause: 'Pause', loading: 'Wird geladen…',
    mushaf: 'Im Mushaf lesen', share: 'Teilen', copied: 'Kopiert', save: 'Speichern', saved: 'Gespeichert',
    reflect: 'Ich habe heute darüber nachgedacht', reflected: 'Heute nachgedacht', streak: (n) => `${n} Tage in Folge`,
    meaningBy: (s) => `Übersetzung: ${s}`, tafsirH: 'Tafsir', tafsirLoad: 'Tafsir wird geladen…', tafsirOff: 'Der Tafsir konnte nicht geladen werden. Prüfe deine Verbindung.',
    readMore: 'Den ganzen Tafsir auf Quran.com lesen', inEnglish: 'auf Englisch', feel: 'Ein Vers für dein Gefühl', another: 'Ein anderer Vers',
    backToday: 'Zurück zum Vers des Tages', pastH: 'Die Tage davor', savedH: 'Gespeicherte Verse', noSaved: 'Tippe bei einem Vers auf Speichern, um ihn hier zu finden.',
    isNew: 'Neu', open: 'Lesen und nachdenken', yesterday: 'Gestern', audioOff: 'Die Rezitation konnte nicht geladen werden.',
  },
  fr: {
    title: 'Le verset du jour', lessonH: 'La leçon', actH: 'Pour aujourd’hui', listen: 'Écouter', pause: 'Pause', loading: 'Chargement…',
    mushaf: 'Lire dans le Mushaf', share: 'Partager', copied: 'Copié', save: 'Enregistrer', saved: 'Enregistré',
    reflect: 'J’y ai réfléchi aujourd’hui', reflected: 'Médité aujourd’hui', streak: (n) => `${n} jours d’affilée`,
    meaningBy: (s) => `Traduction : ${s}`, tafsirH: 'Tafsir', tafsirLoad: 'Chargement du tafsir…', tafsirOff: 'Impossible de charger le tafsir. Vérifiez votre connexion.',
    readMore: 'Lire tout le tafsir sur Quran.com', inEnglish: 'en anglais', feel: 'Un verset pour ce que vous ressentez', another: 'Un autre verset',
    backToday: 'Revenir au verset du jour', pastH: 'Les jours précédents', savedH: 'Versets enregistrés', noSaved: 'Touchez Enregistrer sur un verset pour le retrouver ici.',
    isNew: 'Nouveau', open: 'Lire et méditer', yesterday: 'Hier', audioOff: 'Impossible de charger la récitation.',
  },
  es: {
    title: 'La aleya del día', lessonH: 'La lección', actH: 'Para hoy', listen: 'Escuchar', pause: 'Pausa', loading: 'Cargando…',
    mushaf: 'Leer en el Mushaf', share: 'Compartir', copied: 'Copiado', save: 'Guardar', saved: 'Guardada',
    reflect: 'Hoy he reflexionado sobre ella', reflected: 'Reflexionada hoy', streak: (n) => `${n} días seguidos`,
    meaningBy: (s) => `Traducción: ${s}`, tafsirH: 'Tafsir', tafsirLoad: 'Cargando el tafsir…', tafsirOff: 'No se pudo cargar el tafsir. Revisa tu conexión.',
    readMore: 'Leer el tafsir completo en Quran.com', inEnglish: 'en inglés', feel: 'Una aleya para lo que sientes', another: 'Otra aleya',
    backToday: 'Volver a la aleya del día', pastH: 'Los días anteriores', savedH: 'Aleyas guardadas', noSaved: 'Toca Guardar en una aleya para encontrarla aquí.',
    isNew: 'Nueva', open: 'Leer y reflexionar', yesterday: 'Ayer', audioOff: 'No se pudo cargar la recitación.',
  },
  ja: {
    title: '今日の一節', lessonH: '教訓', actH: '今日の実践', listen: '聴く', pause: '一時停止', loading: '読み込み中…',
    mushaf: 'ムスハフで読む', share: '共有', copied: 'コピーしました', save: '保存', saved: '保存済み',
    reflect: '今日この一節を味わった', reflected: '今日味わいました', streak: (n) => `${n}日連続`,
    meaningBy: (s) => `訳：${s}`, tafsirH: 'タフスィール（注釈）', tafsirLoad: 'タフスィールを読み込み中…', tafsirOff: 'タフスィールを読み込めませんでした。接続を確認してください。',
    readMore: 'Quran.com で全文を読む', inEnglish: '英語', feel: '今の気持ちに寄り添う一節', another: '別の一節',
    backToday: '今日の一節に戻る', pastH: 'これまでの日々', savedH: '保存した一節', noSaved: '一節の「保存」をタップするとここに残ります。',
    isNew: '新着', open: '読んで味わう', yesterday: '昨日', audioOff: '朗誦を読み込めませんでした。',
  },
}
export const ayahText = (lang) => TX[lang] || TX.en
const LOCALE = { en: 'en-GB', ar: 'ar', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', ja: 'ja-JP' }
const dayLabel = (date, lang) => `${date.toLocaleDateString(LOCALE[lang] || 'en-GB', { weekday: 'long' })} · ${hijriLabel(date, lang)}`
const ref = (ayah, lang) => (lang === 'ar' ? `${ayah.name} · ${ayah.a}` : `${ayah.ename} · ${ayah.key}`)

/** Today's ayah, kept current past midnight. */
function useToday() {
  const [day, setDay] = useState(() => dayNumber())
  useEffect(() => { const id = setInterval(() => setDay(dayNumber()), 60000); return () => clearInterval(id) }, [])
  return useMemo(() => ayahOfDay(), [day]) // eslint-disable-line react-hooks/exhaustive-deps
}

/* ---------------- Home card ---------------- */
export function AyahCard() {
  const { t, lang, go } = useApp()
  const tx = ayahText(lang)
  const ayah = useToday()
  const [mine] = useState(loadMine)
  const isNew = mine.seen !== ayah.day
  const done = mine.reflected.includes(ayah.day)
  const days = streak(mine.reflected, ayah.day)
  const open = () => { markSeen(ayah.day); go('ayah') }
  return (
    <button type="button" className="ayah-card ad-card" onClick={open} aria-label={`${t.ayahLab}: ${tx.open}`}>
      <div className="ayah-head">
        <span style={{ color: 'var(--gold)' }} aria-hidden="true">۞</span><span className="lab">{t.ayahLab}</span>
        {isNew && <span className="ad-new">{tx.isNew}</span>}
        <span className="ad-theme">{THEME_NAMES[lang]?.[ayah.theme] || THEME_NAMES.en[ayah.theme]}</span>
      </div>
      <div className="ayah-verse ar" lang="ar">{ayah.v}</div>
      <div className="ad-ref">{ref(ayah, lang)}</div>
      <p className="ad-lesson">{ayah.lesson[lang] || ayah.lesson.en}</p>
      <div className="ad-foot">
        {days > 0 ? <span className="ad-streak">🔥 {tx.streak(days)}</span> : <span />}
        <span className={`ad-open${done ? ' done' : ''}`}>{done ? `✓ ${tx.reflected}` : `${tx.open} ›`}</span>
      </div>
    </button>
  )
}

/* ---------------- the screen ---------------- */
export default function AyahScreen() {
  const { t, lang, back, go } = useApp()
  const tx = ayahText(lang)
  const today = useToday()
  const [shown, setShown] = useState(null) // another ayah being looked at: { ayah, from: 'theme' | 'past' | 'saved', theme? }
  const [turns, setTurns] = useState({}) // how many times "another" was pressed per theme
  const [mine, setMine] = useState(loadMine)
  const [meaning, setMeaning] = useState(undefined) // undefined: loading; null: none needed (Arabic)
  const [tafsir, setTafsir] = useState({ state: 'idle' })
  const [toast, setToast] = useState('')
  const topRef = useRef(null)
  const ayah = shown?.ayah || today
  const isToday = !shown

  useEffect(() => { setMine(markSeen(today.day)) }, [today.day])
  useEffect(() => {
    let alive = true
    setMeaning(undefined)
    loadMeaning(ayah, lang).then((m) => alive && setMeaning(m))
    setTafsir({ state: 'idle' })
    return () => { alive = false }
  }, [ayah.key, lang]) // eslint-disable-line react-hooks/exhaustive-deps

  /* --- the sheikh's recitation of this ayah, word by word --- */
  const [reciter, setReciter] = useState(null)
  const [file, setFile] = useState(null)
  const [audioErr, setAudioErr] = useState(false)
  const [pos, setPos] = useState({ ayah: null, word: 0 })
  const player = usePlayer(file || { kind: 'ayah', ayahs: {} }, 300, setPos)
  const [waiting, setWaiting] = useState(false) // pressed Listen, the timings are still loading
  useEffect(() => { loadReciters().then((l) => setReciter(l.find((r) => r.surahs.includes(ayah.s)) || null)) }, [ayah.s])
  useEffect(() => { player.stop(); setFile(null); setAudioErr(false); setWaiting(false) }, [ayah.key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (file && waiting) { setWaiting(false); player.playAyah(ayah.a) } }, [file]) // eslint-disable-line react-hooks/exhaustive-deps
  function listen() {
    if (player.playing) { player.pause(); return }
    if (file) { player.playAyah(ayah.a); return }
    if (!reciter) return
    setWaiting(true); setAudioErr(false)
    const key = ayah.key
    loadRecitation(reciter.slug, ayah.s).then((f) => {
      if (key !== ayahKey.current) return // moved on to another ayah meanwhile
      if (f) setFile(f); else { setWaiting(false); setAudioErr(true) }
    })
  }
  const ayahKey = useRef(ayah.key); ayahKey.current = ayah.key
  const loadingAudio = waiting || player.buffering
  const words = ayah.v.split(/\s+/)
  const lit = pos.ayah === ayah.a ? pos.word : 0

  function show(next) { setShown(next); topRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }
  function feel(theme) {
    const n = turns[theme] || 0
    setTurns({ ...turns, [theme]: n + 1 })
    show({ ayah: forTheme(theme, n, today.key), from: 'theme', theme })
  }
  function say(text) { setToast(text); setTimeout(() => setToast(''), 2200) }
  async function share() {
    const text = shareText(ayah, { lang, meaning, lesson: ayah.lesson[lang] || ayah.lesson.en, label: t.ayahLab })
    if (navigator.share) {
      try { await navigator.share({ title: tx.title, text }); return } catch (e) { if (e?.name === 'AbortError') return } // closed the sheet
    }
    // no share sheet (or it could not open): copy instead
    try { await navigator.clipboard.writeText(text); say(tx.copied) } catch { /* no clipboard either */ }
  }
  function openTafsir(e) {
    if (!e.currentTarget.open || tafsir.state !== 'idle') return
    setTafsir({ state: 'loading' })
    loadTafsir(ayah, lang).then((r) => setTafsir(r ? { state: 'ok', ...r } : { state: 'off' }))
  }

  const savedHere = mine.saved.includes(ayah.key)
  const reflectedToday = mine.reflected.includes(today.day)
  const days = streak(mine.reflected, today.day)
  const themeName = (k) => THEME_NAMES[lang]?.[k] || THEME_NAMES.en[k]

  return (
    <div className="ad" dir={t.dir}>
      <div className="feat-top">
        <button className="back-ic" onClick={back} aria-label="back">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div><div className="h1">{t.ayahLab}</div><div className="h2">{dayLabel(new Date(), lang)}</div></div>
        <span className="ar-tag">آية</span>
      </div>

      <div className="feat-body ad-body">
        <div ref={topRef} />
        {!isToday && <button type="button" className="ad-backtoday" onClick={() => show(null)}>‹ {tx.backToday}</button>}

        <article className="ad-hero">
          <div className="ad-hero-top">
            <span className="ad-theme">{themeName(ayah.theme)}</span>
            <span className="ad-ref">{ref(ayah, lang)}</span>
          </div>
          <p className="ad-verse" lang="ar" dir="rtl">
            {words.map((w, i) => <span key={i} className={lit === i + 1 ? 'now' : undefined}>{w} </span>)}
          </p>
          {meaning === undefined && <p className="ad-meaning wait">…</p>}
          {meaning && (
            <p className="ad-meaning" lang={meaning.lang}>
              “{meaning.text}”
              <small>{tx.meaningBy(meaning.source)}</small>
            </p>
          )}

          <div className="ad-tools">
            <button type="button" className={`ad-tool${player.playing ? ' on' : ''}`} onClick={listen} disabled={!reciter}>
              {player.playing ? '⏸' : '▶'} {loadingAudio && !player.playing ? tx.loading : player.playing ? tx.pause : tx.listen}
            </button>
            <button type="button" className="ad-tool" onClick={() => go('mushaf', { surah: ayah.s, ayah: ayah.a })}>📖 {tx.mushaf}</button>
            <button type="button" className="ad-tool" onClick={share}>↗ {tx.share}</button>
            <button type="button" className={`ad-tool${savedHere ? ' on' : ''}`} aria-pressed={savedHere} onClick={() => setMine(toggleSaved(ayah.key, mine))}>
              {savedHere ? '★' : '☆'} {savedHere ? tx.saved : tx.save}
            </button>
          </div>
          {(audioErr || player.failed) && <p className="ad-err" role="alert">{tx.audioOff}</p>}
          {reciter && <p className="ad-credit">{reciterName(reciter, lang)} · {reciter.source}</p>}
        </article>

        <section className="ad-box lesson">
          <h2>{tx.lessonH}</h2>
          <p>{ayah.lesson[lang] || ayah.lesson.en}</p>
        </section>
        <section className="ad-box act">
          <h2>{tx.actH}</h2>
          <p>{ayah.act[lang] || ayah.act.en}</p>
          {isToday && (
            <button type="button" className={`ad-reflect${reflectedToday ? ' on' : ''}`} aria-pressed={reflectedToday} onClick={() => setMine(toggleReflected(today.day, mine))}>
              {reflectedToday ? `✓ ${tx.reflected}` : tx.reflect}
            </button>
          )}
          {isToday && days > 0 && <p className="ad-streak">🔥 {tx.streak(days)}</p>}
        </section>

        <details className="ad-box ad-tafsir" key={ayah.key} onToggle={openTafsir}>
          <summary><h2>{tx.tafsirH}</h2></summary>
          {tafsir.state === 'loading' && <p className="muted">{tx.tafsirLoad}</p>}
          {tafsir.state === 'off' && <p className="ad-err">{tx.tafsirOff}</p>}
          {tafsir.state === 'ok' && (
            <>
              <div className="ad-tafsir-text" lang={tafsir.lang} dir={tafsir.lang === 'ar' ? 'rtl' : 'ltr'}>
                {tafsir.text.split('\n\n').map((p, i) => <p key={i}>{p}</p>)}
              </div>
              <p className="ad-credit">{tafsir.source}{tafsir.lang !== lang && tafsir.lang !== 'ar' ? ` (${tx.inEnglish})` : ''} · <a href={tafsir.url} target="_blank" rel="noopener noreferrer">{tx.readMore}</a></p>
            </>
          )}
        </details>

        <section className="ad-sec">
          <h2>{tx.feel}</h2>
          <div className="ad-feel">
            {themes().map((k) => (
              <button key={k} type="button" className={shown?.from === 'theme' && shown.theme === k ? 'on' : ''} onClick={() => feel(k)}>
                {themeName(k)}{shown?.from === 'theme' && shown.theme === k ? ' ↻' : ''}
              </button>
            ))}
          </div>
        </section>

        <section className="ad-sec">
          <h2>{tx.pastH}</h2>
          <ul className="ad-list">
            {pastDays(7).map((p, i) => (
              <li key={p.day}>
                <button type="button" onClick={() => show({ ayah: p.ayah, from: 'past' })}>
                  <span className="ad-list-d">{i === 0 ? tx.yesterday : p.date.toLocaleDateString(LOCALE[lang] || 'en-GB', { weekday: 'short', day: 'numeric' })}</span>
                  <span className="ad-list-t"><b lang="ar">{p.ayah.v.split(/\s+/).slice(0, 6).join(' ')}{p.ayah.v.split(/\s+/).length > 6 ? ' …' : ''}</b><small>{themeName(p.ayah.theme)} · {ref(p.ayah, lang)}</small></span>
                  {mine.reflected.includes(p.day) && <span className="ad-tick" aria-label={tx.reflected}>✓</span>}
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="ad-sec">
          <h2>{tx.savedH}</h2>
          {mine.saved.length === 0 ? <p className="muted">{tx.noSaved}</p> : (
            <ul className="ad-list">
              {mine.saved.map(byKey).filter(Boolean).map((a) => (
                <li key={a.key}>
                  <button type="button" onClick={() => show({ ayah: a, from: 'saved' })}>
                    <span className="ad-list-d">★</span>
                    <span className="ad-list-t"><b lang="ar">{a.v.split(/\s+/).slice(0, 6).join(' ')}{a.v.split(/\s+/).length > 6 ? ' …' : ''}</b><small>{themeName(a.theme)} · {ref(a, lang)}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {toast && <div className="alm-toast ad-toast" role="status"><span>{toast}</span></div>}
    </div>
  )
}
