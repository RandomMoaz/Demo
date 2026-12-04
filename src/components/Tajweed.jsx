// Tajweed colours for the Mushaf and Recite: the coloured text, a legend of the rules on the page, and the on/off choice.
import { useState, useEffect } from 'react'
import './tajweed.css'

const TJ = {
  en: {
    toggle: 'Tajweed', legend: 'Tajweed colours', on: 'With tajweed', off: 'Without tajweed',
    note: 'Colours show the tajweed rules. The microphone checks your words; listen to the sheikh to compare your tajweed.',
    name: { madd: 'Long madd', madd2: 'Madd (2)', ghunnah: 'Ghunnah', ikhfa: 'Ikhfa', idgham: 'Idgham', idghamNo: 'Idgham, no ghunnah', iqlab: 'Iqlab', qalqalah: 'Qalqalah', silent: 'Not read' },
    how: {
      madd: 'Stretch 4 to 6 counts (the wavy maddah sign).',
      madd2: 'Stretch 2 counts: the ha of “him” joined to the next word.',
      ghunnah: 'A nasal sound held for 2 counts on نّ and مّ.',
      ikhfa: 'Nun or tanween hidden with a nasal sound before the next letter; also م before ب.',
      idgham: 'Nun or tanween merged into ي ن م و, with ghunnah.',
      idghamNo: 'Nun or tanween merged into ل or ر, without ghunnah.',
      iqlab: 'Nun or tanween becomes a م sound before ب.',
      qalqalah: 'A light bounce on ق ط ب ج د when still, and when stopping on them.',
      silent: 'Written but not read when carrying on: hamzat al-wasl, a silent lam or alif.',
    },
  },
  ar: {
    toggle: 'تجويد', legend: 'ألوان التجويد', on: 'مع التجويد', off: 'بدون تجويد',
    note: 'الألوان تبيّن أحكام التجويد. الميكروفون يراجع الكلمات؛ استمع إلى الشيخ لتقارن تجويدك.',
    name: { madd: 'مدّ طويل', madd2: 'مدّ الصلة', ghunnah: 'غنّة', ikhfa: 'إخفاء', idgham: 'إدغام بغنّة', idghamNo: 'إدغام بلا غنّة', iqlab: 'إقلاب', qalqalah: 'قلقلة', silent: 'لا يُنطق' },
    how: {
      madd: 'يُمدّ ٤ إلى ٦ حركات (عليه علامة المدّ).',
      madd2: 'يُمدّ حركتين: هاء الضمير الموصولة بما بعدها.',
      ghunnah: 'صوت أغنّ مقدار حركتين في النون والميم المشدّدتين.',
      ikhfa: 'إخفاء النون الساكنة أو التنوين عند حروفه مع غنّة، وإخفاء الميم عند الباء.',
      idgham: 'إدغام النون الساكنة أو التنوين في (ي ن م و) مع غنّة.',
      idghamNo: 'إدغام النون الساكنة أو التنوين في اللام والراء بلا غنّة.',
      iqlab: 'قلب النون الساكنة أو التنوين ميمًا عند الباء.',
      qalqalah: 'اضطراب الصوت في (ق ط ب ج د) عند السكون وعند الوقف.',
      silent: 'يُكتب ولا يُقرأ في الوصل: همزة الوصل، واللام الشمسية، والألف الزائدة.',
    },
  },
  de: {
    toggle: 'Tadschwid', legend: 'Tadschwid-Farben', on: 'Mit Tadschwid', off: 'Ohne Tadschwid',
    note: 'Die Farben zeigen die Tadschwid-Regeln. Das Mikrofon prüft die Wörter; hör dem Scheich zu, um dein Tadschwid zu vergleichen.',
    name: { madd: 'Langes Madd', madd2: 'Madd (2)', ghunnah: 'Ghunna', ikhfa: 'Ikhfa', idgham: 'Idgham', idghamNo: 'Idgham ohne Ghunna', iqlab: 'Iqlab', qalqalah: 'Qalqala', silent: 'Nicht gelesen' },
    how: {
      madd: '4 bis 6 Zählzeiten dehnen (Madda-Zeichen).',
      madd2: '2 Zählzeiten dehnen: das „hu/hi“ des Pronomens, mit dem nächsten Wort verbunden.',
      ghunnah: 'Ein Nasallaut von 2 Zählzeiten auf نّ und مّ.',
      ikhfa: 'Nun oder Tanwin nasal verborgen vor dem nächsten Buchstaben; auch م vor ب.',
      idgham: 'Nun oder Tanwin geht in ي ن م و über, mit Ghunna.',
      idghamNo: 'Nun oder Tanwin geht in ل oder ر über, ohne Ghunna.',
      iqlab: 'Nun oder Tanwin wird vor ب zu einem م-Laut.',
      qalqalah: 'Ein leichtes Nachfedern bei ق ط ب ج د ohne Vokal und beim Anhalten.',
      silent: 'Geschrieben, aber beim Weiterlesen nicht gesprochen: Hamzat al-Wasl, stummes Lam oder Alif.',
    },
  },
  fr: {
    toggle: 'Tajwid', legend: 'Couleurs du tajwid', on: 'Avec tajwid', off: 'Sans tajwid',
    note: 'Les couleurs montrent les règles du tajwid. Le micro vérifie les mots ; écoutez le cheikh pour comparer votre tajwid.',
    name: { madd: 'Madd long', madd2: 'Madd (2)', ghunnah: 'Ghunna', ikhfa: 'Ikhfa', idgham: 'Idgham', idghamNo: 'Idgham sans ghunna', iqlab: 'Iqlab', qalqalah: 'Qalqala', silent: 'Non prononcé' },
    how: {
      madd: 'Allonger de 4 à 6 temps (signe de madda).',
      madd2: 'Allonger de 2 temps : le « hu/hi » du pronom lié au mot suivant.',
      ghunnah: 'Un son nasal de 2 temps sur نّ et مّ.',
      ikhfa: 'Noun ou tanwin cachés avec un son nasal devant la lettre suivante ; aussi م devant ب.',
      idgham: 'Noun ou tanwin fondus dans ي ن م و, avec ghunna.',
      idghamNo: 'Noun ou tanwin fondus dans ل ou ر, sans ghunna.',
      iqlab: 'Noun ou tanwin deviennent un son م devant ب.',
      qalqalah: 'Un léger rebond sur ق ط ب ج د sans voyelle, et à l’arrêt.',
      silent: 'Écrit mais non lu en continuant : hamzat al-wasl, lam ou alif muets.',
    },
  },
  es: {
    toggle: 'Taywid', legend: 'Colores del taywid', on: 'Con taywid', off: 'Sin taywid',
    note: 'Los colores muestran las reglas del taywid. El micrófono revisa las palabras; escucha al jeque para comparar tu taywid.',
    name: { madd: 'Madd largo', madd2: 'Madd (2)', ghunnah: 'Gunna', ikhfa: 'Ijfa', idgham: 'Idgam', idghamNo: 'Idgam sin gunna', iqlab: 'Iqlab', qalqalah: 'Qalqala', silent: 'No se lee' },
    how: {
      madd: 'Alargar de 4 a 6 tiempos (signo de madda).',
      madd2: 'Alargar 2 tiempos: el «hu/hi» del pronombre unido a la palabra siguiente.',
      ghunnah: 'Un sonido nasal de 2 tiempos en نّ y مّ.',
      ikhfa: 'Nun o tanwin ocultos con sonido nasal ante la letra siguiente; también م ante ب.',
      idgham: 'Nun o tanwin se funden en ي ن م و, con gunna.',
      idghamNo: 'Nun o tanwin se funden en ل o ر, sin gunna.',
      iqlab: 'Nun o tanwin suenan como م ante ب.',
      qalqalah: 'Un ligero rebote en ق ط ب ج د sin vocal, y al detenerse.',
      silent: 'Escrito pero no leído al continuar: hamzat al-wasl, lam o alif mudos.',
    },
  },
  ja: {
    toggle: 'タジュウィード', legend: 'タジュウィードの色', on: 'タジュウィードあり', off: 'タジュウィードなし',
    note: '色はタジュウィードの規則を示します。マイクは語を確認します。シェイフの朗誦を聴いてタジュウィードを比べましょう。',
    name: { madd: '長いマッド', madd2: 'マッド（2）', ghunnah: 'グンナ', ikhfa: 'イフファー', idgham: 'イドガーム', idghamNo: 'グンナなしのイドガーム', iqlab: 'イクラーブ', qalqalah: 'カルカラ', silent: '読まない字' },
    how: {
      madd: '4〜6拍のばす（マッダ記号）。',
      madd2: '2拍のばす：代名詞の「フ／ヒ」を次の語につなげて。',
      ghunnah: 'نّ と مّ で2拍の鼻音。',
      ikhfa: 'ヌーンやタンウィーンを次の文字の前で鼻音にして隠す。ب の前の م も。',
      idgham: 'ヌーンやタンウィーンを ي ن م و に溶け込ませる（グンナあり）。',
      idghamNo: 'ヌーンやタンウィーンを ل ・ ر に溶け込ませる（グンナなし）。',
      iqlab: 'ب の前でヌーンやタンウィーンを م の音にする。',
      qalqalah: '無母音の ق ط ب ج د と、そこで止まるときに軽くはずませる。',
      silent: '書かれているが続けて読むときは発音しない：ハムザトゥル・ワスル、黙字のラームやアリフ。',
    },
  },
}
export const tajweedText = (lang) => TJ[lang] || TJ.en

const KEY = 'mc_tajweed_v1'
const read = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }

/** With or without tajweed colours: one choice for the Mushaf and Recite, kept on this device. */
export function useTajweed(initial = null) {
  const [on, setOn] = useState(() => (initial == null ? read() : initial))
  useEffect(() => { try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* private mode */ } }, [on])
  return [on, setOn]
}

/** One word in tajweed colours. segs: [{ t, r }] from tajweedAyah. */
export function TajweedWord({ segs }) {
  return segs.map((s, i) => (s.r ? <span key={i} className={`tj tj-${s.r}`}>{s.t}</span> : s.t))
}

/** The rules on this page, each with its colour; open it to read what each one means. */
export function TajweedLegend({ rules, lang }) {
  const t = tajweedText(lang)
  if (!rules.length) return null
  return (
    <details className="tj-legend" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
      <summary>
        <span className="tj-legend-h">{t.legend}</span>
        <span className="tj-chips">{rules.map((r) => <span key={r} className={`tj-chip tj-${r}`}><i aria-hidden="true" />{t.name[r]}</span>)}</span>
      </summary>
      <ul>
        {rules.map((r) => <li key={r}><b className={`tj-${r}`}>{t.name[r]}</b> {t.how[r]}</li>)}
      </ul>
    </details>
  )
}
