import { useEffect, useMemo, useRef, useState } from 'react'
import { getLocation, savedLocation } from '../lib/location'
import { readPhotoText } from '../lib/ocrRun'
import { readCertificate } from '../lib/certificate'
import { classifyPhoto } from '../lib/photoModel'
import { judgePhoto, judgeHalalText, judgeMosqueText, judgeLocation, nearbyDuplicates, photoAgeDays, evaluate, readExif } from '../lib/placeCheck'
import { preparePhoto, submitPlace, loadSubmissions, removeSubmission, syncSubmissions } from '../lib/placeSubmit'

const T = {
  en: {
    title: 'Add a place', mine: 'My submissions', kindQ: 'What are you adding?', mosque: 'Mosque or prayer room', restaurant: 'Halal restaurant',
    photoTitle: 'Take a photo', hint: { mosque: 'Photograph the outside with the dome, minaret or sign — or the prayer hall inside.', restaurant: 'Photograph the front with its name, or its halal sign or certificate.' },
    privacy: 'Please avoid people’s faces. The photo is checked on your phone first, then by AI and a person before it appears on the map.',
    take: 'Take or choose a photo', other: 'Use another photo', loading: 'Loading the photo checker (first time only)…', checking: 'Checking the photo…',
    verdict: { likely: 'Looks right', unsure: 'Not sure — a reviewer will look closely', unlikely: 'This doesn’t look right' },
    unlikely: { mosque: 'We couldn’t see a mosque in this photo. Try the outside with the dome, minaret or sign, or the prayer hall.', restaurant: 'We couldn’t see a restaurant in this photo. Try the front with its name, or the halal sign.' },
    c: {
      photo: { pass: (l) => `The photo looks like: ${l}`, unsure: 'The photo is not clear enough to tell', fail: (l) => `The photo looks like something else (${l})` },
      halal: { pass: 'Halal sign or certificate found', unsure: 'No halal sign or certificate seen — a reviewer will ask', expired: 'The halal certificate looks expired' },
      sign: { pass: 'The sign names a mosque' },
      location: { pass: (m) => `You are ${m} from the pin`, unsure: (m) => (m == null ? 'We don’t know where you are' : `You are ${m} from the pin — a reviewer will check`), fail: (m) => `The photo was taken ${m} away from the pin` },
      age: { pass: 'Recent photo', unsure: 'The photo has no date or is old' },
    },
    details: 'About the place', name: 'Name', namePh: { mosque: 'e.g. Masjid Al-Noor', restaurant: 'e.g. Noor Grill House' }, address: 'Address (optional)',
    halalQ: 'How halal is it?', halalOpts: { only: 'Fully halal', yes: 'Halal', limited: 'Some halal options' }, cuisine: 'Food (optional)', note: 'Anything else? (optional)',
    pinQ: 'Where is it?', pinHere: 'Where I am now', pinMap: 'Centre of the map', locating: 'Finding your location…',
    dup: (n, m) => `Already on the map ${m} away: ${n || 'unnamed'}. Is it the same place?`, dupSame: 'Same place', dupNew: 'A different place',
    send: 'Send for review', sending: 'Sending…', needName: 'Please add the name.', needPin: 'Choose where the place is.',
    doneT: 'Thank you!', sent: 'Sent for review. It appears on the map once it has been checked.', queued: 'Saved on this device. It will be sent when the places service is ready.',
    status: { queued: 'Waiting to send', pending: 'In review', approved: 'Approved', rejected: 'Not accepted' }, remove: 'Remove', empty: 'You haven’t added any places yet.',
    close: 'Close', back: 'Back', addAnother: 'Add another place', m: (n) => (n < 1000 ? `${n} m` : `${(n / 1000).toFixed(1)} km`),
  },
  ar: {
    title: 'إضافة مكان', mine: 'إضافاتي', kindQ: 'ماذا تضيف؟', mosque: 'مسجد أو مصلى', restaurant: 'مطعم حلال',
    photoTitle: 'التقط صورة', hint: { mosque: 'صوّر المسجد من الخارج بالقبة أو المئذنة أو اللافتة، أو صوّر قاعة الصلاة من الداخل.', restaurant: 'صوّر واجهة المطعم باسمه، أو لافتة الحلال أو شهادته.' },
    privacy: 'تجنّب تصوير وجوه الناس. تُفحص الصورة على هاتفك أولًا، ثم بالذكاء الاصطناعي ومراجع بشري قبل ظهورها على الخريطة.',
    take: 'التقط صورة أو اخترها', other: 'استخدم صورة أخرى', loading: 'جارٍ تحميل فاحص الصور (أول مرة فقط)…', checking: 'جارٍ فحص الصورة…',
    verdict: { likely: 'تبدو صحيحة', unsure: 'غير متأكدين — سيدقق المراجع فيها', unlikely: 'لا تبدو صحيحة' },
    unlikely: { mosque: 'لم نتعرّف على مسجد في هذه الصورة. جرّب صورة من الخارج بالقبة أو المئذنة أو اللافتة، أو قاعة الصلاة.', restaurant: 'لم نتعرّف على مطعم في هذه الصورة. جرّب الواجهة باسم المطعم أو لافتة الحلال.' },
    c: {
      photo: { pass: (l) => `تبدو الصورة: ${l}`, unsure: 'الصورة غير واضحة بما يكفي', fail: (l) => `تبدو الصورة شيئًا آخر (${l})` },
      halal: { pass: 'وُجدت لافتة حلال أو شهادة', unsure: 'لم تظهر لافتة حلال أو شهادة — سيسأل المراجع', expired: 'يبدو أن شهادة الحلال منتهية' },
      sign: { pass: 'اللافتة تذكر مسجدًا' },
      location: { pass: (m) => `أنت على بعد ${m} من الدبوس`, unsure: (m) => (m == null ? 'لا نعرف موقعك' : `أنت على بعد ${m} من الدبوس — سيتحقق المراجع`), fail: (m) => `التُقطت الصورة على بعد ${m} من الدبوس` },
      age: { pass: 'صورة حديثة', unsure: 'الصورة بلا تاريخ أو قديمة' },
    },
    details: 'عن المكان', name: 'الاسم', namePh: { mosque: 'مثلًا: مسجد النور', restaurant: 'مثلًا: مطعم النور' }, address: 'العنوان (اختياري)',
    halalQ: 'ما درجة الحلال؟', halalOpts: { only: 'حلال بالكامل', yes: 'حلال', limited: 'بعض الخيارات حلال' }, cuisine: 'نوع الطعام (اختياري)', note: 'ملاحظة أخرى (اختياري)',
    pinQ: 'أين يقع؟', pinHere: 'حيث أنا الآن', pinMap: 'وسط الخريطة', locating: 'جارٍ تحديد موقعك…',
    dup: (n, m) => `موجود على الخريطة على بعد ${m}: ${n || 'بلا اسم'}. هل هو المكان نفسه؟`, dupSame: 'المكان نفسه', dupNew: 'مكان آخر',
    send: 'أرسل للمراجعة', sending: 'جارٍ الإرسال…', needName: 'أضف الاسم من فضلك.', needPin: 'اختر موقع المكان.',
    doneT: 'شكرًا لك!', sent: 'أُرسل للمراجعة، وسيظهر على الخريطة بعد التحقق منه.', queued: 'حُفظ على هذا الجهاز، وسيُرسل عندما تكون خدمة الأماكن جاهزة.',
    status: { queued: 'بانتظار الإرسال', pending: 'قيد المراجعة', approved: 'مقبول', rejected: 'غير مقبول' }, remove: 'حذف', empty: 'لم تضف أي مكان بعد.',
    close: 'إغلاق', back: 'رجوع', addAnother: 'أضف مكانًا آخر', m: (n) => (n < 1000 ? `${n} م` : `${(n / 1000).toFixed(1)} كم`),
  },
  de: {
    title: 'Ort hinzufügen', mine: 'Meine Einträge', kindQ: 'Was fügst du hinzu?', mosque: 'Moschee oder Gebetsraum', restaurant: 'Halal-Restaurant',
    photoTitle: 'Foto aufnehmen', hint: { mosque: 'Fotografiere die Außenseite mit Kuppel, Minarett oder Schild – oder den Gebetsraum.', restaurant: 'Fotografiere die Front mit dem Namen oder das Halal-Schild bzw. -Zertifikat.' },
    privacy: 'Bitte keine Gesichter fotografieren. Das Foto wird zuerst auf deinem Handy geprüft, dann von einer KI und einem Menschen, bevor es auf der Karte erscheint.',
    take: 'Foto aufnehmen oder wählen', other: 'Anderes Foto', loading: 'Fotoprüfung wird geladen (nur beim ersten Mal)…', checking: 'Foto wird geprüft…',
    verdict: { likely: 'Sieht richtig aus', unsure: 'Nicht sicher – ein Prüfer schaut genau hin', unlikely: 'Das sieht nicht richtig aus' },
    unlikely: { mosque: 'Auf diesem Foto haben wir keine Moschee erkannt. Versuche die Außenseite mit Kuppel, Minarett oder Schild oder den Gebetsraum.', restaurant: 'Auf diesem Foto haben wir kein Restaurant erkannt. Versuche die Front mit dem Namen oder das Halal-Schild.' },
    c: {
      photo: { pass: (l) => `Das Foto zeigt: ${l}`, unsure: 'Das Foto ist nicht eindeutig', fail: (l) => `Das Foto zeigt etwas anderes (${l})` },
      halal: { pass: 'Halal-Schild oder -Zertifikat gefunden', unsure: 'Kein Halal-Schild oder -Zertifikat zu sehen – der Prüfer fragt nach', expired: 'Das Halal-Zertifikat scheint abgelaufen' },
      sign: { pass: 'Das Schild nennt eine Moschee' },
      location: { pass: (m) => `Du bist ${m} vom Pin entfernt`, unsure: (m) => (m == null ? 'Wir wissen nicht, wo du bist' : `Du bist ${m} vom Pin entfernt – ein Prüfer schaut es sich an`), fail: (m) => `Das Foto wurde ${m} vom Pin entfernt aufgenommen` },
      age: { pass: 'Aktuelles Foto', unsure: 'Das Foto hat kein Datum oder ist alt' },
    },
    details: 'Zum Ort', name: 'Name', namePh: { mosque: 'z. B. Masjid Al-Noor', restaurant: 'z. B. Noor Grill' }, address: 'Adresse (optional)',
    halalQ: 'Wie halal ist es?', halalOpts: { only: 'Komplett halal', yes: 'Halal', limited: 'Einige Halal-Gerichte' }, cuisine: 'Küche (optional)', note: 'Sonst noch etwas? (optional)',
    pinQ: 'Wo ist es?', pinHere: 'Wo ich gerade bin', pinMap: 'Kartenmitte', locating: 'Standort wird ermittelt…',
    dup: (n, m) => `Schon auf der Karte, ${m} entfernt: ${n || 'ohne Namen'}. Ist es derselbe Ort?`, dupSame: 'Derselbe Ort', dupNew: 'Ein anderer Ort',
    send: 'Zur Prüfung senden', sending: 'Wird gesendet…', needName: 'Bitte gib den Namen an.', needPin: 'Wähle, wo der Ort ist.',
    doneT: 'Danke!', sent: 'Zur Prüfung gesendet. Nach der Prüfung erscheint er auf der Karte.', queued: 'Auf diesem Gerät gespeichert. Er wird gesendet, sobald der Dienst bereit ist.',
    status: { queued: 'Wartet auf Versand', pending: 'In Prüfung', approved: 'Angenommen', rejected: 'Nicht angenommen' }, remove: 'Entfernen', empty: 'Du hast noch keine Orte hinzugefügt.',
    close: 'Schließen', back: 'Zurück', addAnother: 'Weiteren Ort hinzufügen', m: (n) => (n < 1000 ? `${n} m` : `${(n / 1000).toFixed(1).replace('.', ',')} km`),
  },
  fr: {
    title: 'Ajouter un lieu', mine: 'Mes ajouts', kindQ: 'Que voulez-vous ajouter ?', mosque: 'Mosquée ou salle de prière', restaurant: 'Restaurant halal',
    photoTitle: 'Prendre une photo', hint: { mosque: 'Photographiez l’extérieur avec le dôme, le minaret ou l’enseigne — ou la salle de prière.', restaurant: 'Photographiez la façade avec son nom, ou l’affiche ou le certificat halal.' },
    privacy: 'Évitez les visages. La photo est d’abord vérifiée sur votre téléphone, puis par une IA et une personne avant d’apparaître sur la carte.',
    take: 'Prendre ou choisir une photo', other: 'Utiliser une autre photo', loading: 'Chargement du vérificateur de photos (la première fois)…', checking: 'Vérification de la photo…',
    verdict: { likely: 'Semble correct', unsure: 'Pas sûr — un relecteur regardera de près', unlikely: 'Cela ne semble pas correct' },
    unlikely: { mosque: 'Nous n’avons pas reconnu de mosquée sur cette photo. Essayez l’extérieur avec le dôme, le minaret ou l’enseigne, ou la salle de prière.', restaurant: 'Nous n’avons pas reconnu de restaurant. Essayez la façade avec son nom, ou l’affiche halal.' },
    c: {
      photo: { pass: (l) => `La photo ressemble à : ${l}`, unsure: 'La photo n’est pas assez claire', fail: (l) => `La photo ressemble à autre chose (${l})` },
      halal: { pass: 'Affiche ou certificat halal trouvé', unsure: 'Aucune affiche ni certificat halal vu — le relecteur demandera', expired: 'Le certificat halal semble expiré' },
      sign: { pass: 'L’enseigne indique une mosquée' },
      location: { pass: (m) => `Vous êtes à ${m} de l’épingle`, unsure: (m) => (m == null ? 'Nous ne savons pas où vous êtes' : `Vous êtes à ${m} de l’épingle — un relecteur vérifiera`), fail: (m) => `La photo a été prise à ${m} de l’épingle` },
      age: { pass: 'Photo récente', unsure: 'La photo n’a pas de date ou est ancienne' },
    },
    details: 'À propos du lieu', name: 'Nom', namePh: { mosque: 'ex. Masjid Al-Nour', restaurant: 'ex. Noor Grill' }, address: 'Adresse (facultatif)',
    halalQ: 'Est-ce halal ?', halalOpts: { only: 'Entièrement halal', yes: 'Halal', limited: 'Quelques plats halal' }, cuisine: 'Cuisine (facultatif)', note: 'Autre chose ? (facultatif)',
    pinQ: 'Où est-ce ?', pinHere: 'Là où je suis', pinMap: 'Centre de la carte', locating: 'Recherche de votre position…',
    dup: (n, m) => `Déjà sur la carte à ${m} : ${n || 'sans nom'}. Est-ce le même lieu ?`, dupSame: 'Même lieu', dupNew: 'Un autre lieu',
    send: 'Envoyer pour vérification', sending: 'Envoi…', needName: 'Ajoutez le nom, s’il vous plaît.', needPin: 'Choisissez où se trouve le lieu.',
    doneT: 'Merci !', sent: 'Envoyé pour vérification. Il apparaîtra sur la carte une fois vérifié.', queued: 'Enregistré sur cet appareil. Il sera envoyé quand le service sera prêt.',
    status: { queued: 'En attente d’envoi', pending: 'En vérification', approved: 'Accepté', rejected: 'Refusé' }, remove: 'Supprimer', empty: 'Vous n’avez encore ajouté aucun lieu.',
    close: 'Fermer', back: 'Retour', addAnother: 'Ajouter un autre lieu', m: (n) => (n < 1000 ? `${n} m` : `${(n / 1000).toFixed(1).replace('.', ',')} km`),
  },
  es: {
    title: 'Añadir un lugar', mine: 'Mis aportes', kindQ: '¿Qué vas a añadir?', mosque: 'Mezquita o sala de oración', restaurant: 'Restaurante halal',
    photoTitle: 'Haz una foto', hint: { mosque: 'Fotografía el exterior con la cúpula, el minarete o el letrero, o la sala de oración.', restaurant: 'Fotografía la fachada con su nombre, o el cartel o certificado halal.' },
    privacy: 'Evita fotografiar caras. La foto se revisa primero en tu teléfono y luego por una IA y una persona antes de aparecer en el mapa.',
    take: 'Hacer o elegir una foto', other: 'Usar otra foto', loading: 'Cargando el revisor de fotos (solo la primera vez)…', checking: 'Revisando la foto…',
    verdict: { likely: 'Parece correcto', unsure: 'No estamos seguros: un revisor lo mirará con atención', unlikely: 'Esto no parece correcto' },
    unlikely: { mosque: 'No vimos una mezquita en esta foto. Prueba el exterior con la cúpula, el minarete o el letrero, o la sala de oración.', restaurant: 'No vimos un restaurante en esta foto. Prueba la fachada con su nombre o el cartel halal.' },
    c: {
      photo: { pass: (l) => `La foto parece: ${l}`, unsure: 'La foto no es lo bastante clara', fail: (l) => `La foto parece otra cosa (${l})` },
      halal: { pass: 'Se encontró un cartel o certificado halal', unsure: 'No se ve cartel ni certificado halal: el revisor preguntará', expired: 'El certificado halal parece caducado' },
      sign: { pass: 'El letrero nombra una mezquita' },
      location: { pass: (m) => `Estás a ${m} del pin`, unsure: (m) => (m == null ? 'No sabemos dónde estás' : `Estás a ${m} del pin: un revisor lo comprobará`), fail: (m) => `La foto se tomó a ${m} del pin` },
      age: { pass: 'Foto reciente', unsure: 'La foto no tiene fecha o es antigua' },
    },
    details: 'Sobre el lugar', name: 'Nombre', namePh: { mosque: 'p. ej. Masjid Al-Nur', restaurant: 'p. ej. Noor Grill' }, address: 'Dirección (opcional)',
    halalQ: '¿Qué tan halal es?', halalOpts: { only: 'Totalmente halal', yes: 'Halal', limited: 'Algunas opciones halal' }, cuisine: 'Comida (opcional)', note: '¿Algo más? (opcional)',
    pinQ: '¿Dónde está?', pinHere: 'Donde estoy ahora', pinMap: 'Centro del mapa', locating: 'Buscando tu ubicación…',
    dup: (n, m) => `Ya está en el mapa a ${m}: ${n || 'sin nombre'}. ¿Es el mismo lugar?`, dupSame: 'El mismo lugar', dupNew: 'Otro lugar',
    send: 'Enviar a revisión', sending: 'Enviando…', needName: 'Añade el nombre, por favor.', needPin: 'Elige dónde está el lugar.',
    doneT: '¡Gracias!', sent: 'Enviado a revisión. Aparecerá en el mapa cuando se compruebe.', queued: 'Guardado en este dispositivo. Se enviará cuando el servicio esté listo.',
    status: { queued: 'Pendiente de envío', pending: 'En revisión', approved: 'Aprobado', rejected: 'No aceptado' }, remove: 'Eliminar', empty: 'Aún no has añadido ningún lugar.',
    close: 'Cerrar', back: 'Atrás', addAnother: 'Añadir otro lugar', m: (n) => (n < 1000 ? `${n} m` : `${(n / 1000).toFixed(1).replace('.', ',')} km`),
  },
  ja: {
    title: '場所を追加', mine: '投稿した場所', kindQ: '何を追加しますか？', mosque: 'モスク・礼拝室', restaurant: 'ハラールレストラン',
    photoTitle: '写真を撮る', hint: { mosque: 'ドーム・ミナレット・看板が写る外観、または礼拝室の中を撮ってください。', restaurant: '店名が見える正面、またはハラールの表示や認証書を撮ってください。' },
    privacy: '人の顔は写さないでください。写真はまずスマホで確認され、その後AIと担当者が確認してから地図に表示されます。',
    take: '写真を撮る・選ぶ', other: '別の写真を使う', loading: '写真チェッカーを読み込み中（初回のみ）…', checking: '写真を確認中…',
    verdict: { likely: '問題なさそうです', unsure: '判断できません — 担当者が詳しく確認します', unlikely: 'この写真は合っていないようです' },
    unlikely: { mosque: 'この写真からモスクを確認できませんでした。ドームやミナレット、看板が写る外観か礼拝室を撮ってください。', restaurant: 'この写真からレストランを確認できませんでした。店名が見える正面かハラール表示を撮ってください。' },
    c: {
      photo: { pass: (l) => `写真の内容: ${l}`, unsure: '写真がはっきりしません', fail: (l) => `別のものが写っているようです（${l}）` },
      halal: { pass: 'ハラール表示または認証書が見つかりました', unsure: 'ハラール表示・認証書が見当たりません — 担当者が確認します', expired: 'ハラール認証書の期限が切れているようです' },
      sign: { pass: '看板にモスクと書かれています' },
      location: { pass: (m) => `ピンから${m}の場所にいます`, unsure: (m) => (m == null ? '現在地がわかりません' : `ピンから${m}離れています — 担当者が確認します`), fail: (m) => `写真はピンから${m}離れた場所で撮影されています` },
      age: { pass: '最近の写真', unsure: '写真に日付がないか、古い写真です' },
    },
    details: '場所について', name: '名前', namePh: { mosque: '例: 東京ジャーミイ', restaurant: '例: ヌール・グリル' }, address: '住所（任意）',
    halalQ: 'ハラールの程度は？', halalOpts: { only: 'すべてハラール', yes: 'ハラール', limited: '一部ハラール' }, cuisine: '料理の種類（任意）', note: 'その他（任意）',
    pinQ: '場所はどこですか？', pinHere: '今いる場所', pinMap: '地図の中心', locating: '現在地を取得中…',
    dup: (n, m) => `${m}先にすでに登録があります: ${n || '名前なし'}。同じ場所ですか？`, dupSame: '同じ場所', dupNew: '別の場所',
    send: '確認に送る', sending: '送信中…', needName: '名前を入力してください。', needPin: '場所を選んでください。',
    doneT: 'ありがとうございます！', sent: '確認に送りました。確認後に地図に表示されます。', queued: 'この端末に保存しました。サービスの準備ができたら送信されます。',
    status: { queued: '送信待ち', pending: '確認中', approved: '承認', rejected: '不採用' }, remove: '削除', empty: 'まだ場所を追加していません。',
    close: '閉じる', back: '戻る', addAnother: '別の場所を追加', m: (n) => (n < 1000 ? `${n} m` : `${(n / 1000).toFixed(1)} km`),
  },
}
export const addPlaceText = (lang) => T[lang] || T.en

const ICON = { pass: '✓', unsure: '?', fail: '✕' }

/** Add a mosque or halal restaurant: photo, on-device check, details, then send for review. */
export default function AddPlace({ lang, loc, setLoc, places, mapCenter, onClose, onChange }) {
  const t = addPlaceText(lang)
  const [step, setStep] = useState('kind') // kind | photo | checking | details | done | mine
  const [kind, setKind] = useState(null)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [progress, setProgress] = useState('')
  const [seen, setSeen] = useState(null) // what the checks found: { photo, halal, sign, exif, ocr, labels }
  const [form, setForm] = useState({ name: '', address: '', halal: 'yes', cuisine: '', note: '' })
  const [pinMode, setPinMode] = useState('here')
  const [here, setHere] = useState(loc || null)
  const [dupOf, setDupOf] = useState(undefined) // undefined: not answered; null: different place; id: same place
  const [err, setErr] = useState('')
  const [result, setResult] = useState(null)
  const [mine, setMine] = useState(loadSubmissions)
  const fileRef = useRef(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const pin = pinMode === 'here' ? here : mapCenter()
  const loc8 = useMemo(() => (seen && pin ? judgeLocation({ pin, device: here, photoGps: seen.exif.gps }) : null), [seen, pin?.lat, pin?.lng, here]) // eslint-disable-line react-hooks/exhaustive-deps
  const report = seen && loc8 ? evaluate(kind, { photo: seen.photo, halal: seen.halal, sign: seen.sign, location: loc8, ageDays: photoAgeDays(seen.exif.taken) }) : null
  const dups = kind && pin ? nearbyDuplicates(kind, pin, places) : []

  function pickKind(k) {
    setKind(k); setStep('photo')
    if (!here) getLocation().then((l) => { if (alive.current) { setHere(l); setLoc?.(l) } }, () => { const s = savedLocation(); if (s) setHere(s); else setPinMode('map') })
  }

  async function check(f) {
    if (!f) return
    setFile(f); setPreview(URL.createObjectURL(f)); setStep('checking'); setErr('')
    setProgress(t.loading)
    try {
      const exif = readExif(await f.arrayBuffer())
      const img = await createImageBitmap(f)
      const [preds, text] = await Promise.all([
        classifyPhoto(img).then((p) => { if (alive.current) setProgress(t.checking); return p }),
        readPhotoText(f, { langs: 'eng+ara', psm: '11' }).then((r) => r.raw || r.text || '').catch(() => ''),
      ])
      img.close?.()
      if (!alive.current) return
      const photo = judgePhoto(kind, preds)
      const cert = kind === 'restaurant' ? readCertificate(text) : null
      setSeen({
        photo, exif, ocr: text.slice(0, 300),
        halal: kind === 'restaurant' ? judgeHalalText(text, cert) : null,
        sign: kind === 'mosque' ? judgeMosqueText(text) : null,
        labels: preds.map((p) => ({ label: p.className.split(',')[0], p: Math.round(p.probability * 100) / 100 })),
      })
      setStep('details')
    } catch {
      if (!alive.current) return
      // the checker could not run (offline the first time, old phone): a reviewer checks everything instead
      setSeen({ photo: { result: 'unsure', hits: [], top: null }, exif: { gps: null, taken: null }, ocr: '', halal: kind === 'restaurant' ? { result: 'unsure', why: 'none' } : null, sign: null, labels: [] })
      setStep('details')
    }
  }

  async function send() {
    if (!form.name.trim()) { setErr(t.needName); return }
    if (!pin) { setErr(t.needPin); return }
    setStep('sending')
    const photo = await preparePhoto(file)
    const s = await submitPlace({
      kind, name: form.name.trim(), lat: +pin.lat.toFixed(6), lng: +pin.lng.toFixed(6), address: form.address.trim() || null,
      halal: kind === 'restaurant' ? form.halal : null, cuisine: form.cuisine.trim() || null, note: form.note.trim() || null,
      duplicateOf: dupOf || null, lang,
      check: {
        model: 'mobilenet_v2_1.0_224', verdict: report.verdict, checks: report.checks, labels: seen.labels,
        halalWhy: seen.halal?.why || null, signText: seen.ocr, distanceToUserM: loc8.deviceM, photoGpsDistanceM: loc8.photoM,
        photoAgeDays: photoAgeDays(seen.exif.taken), pin: pinMode,
      },
    }, photo)
    if (!alive.current) return
    setResult(s); setMine(loadSubmissions()); onChange?.(); setStep('done')
  }

  function reset() {
    setKind(null); setFile(null); setPreview(null); setSeen(null); setDupOf(undefined); setResult(null); setErr('')
    setForm({ name: '', address: '', halal: 'yes', cuisine: '', note: '' }); setStep('kind')
  }

  const head = (title, onBack) => (
    <div className="ap-h">
      {onBack ? <button type="button" className="ap-x" onClick={onBack} aria-label={t.back}>‹</button> : <span />}
      <h2>{title}</h2>
      <button type="button" className="ap-x" onClick={onClose} aria-label={t.close}>×</button>
    </div>
  )

  let body
  if (step === 'mine') {
    body = (
      <>
        {head(t.mine, () => setStep('kind'))}
        {!mine.length && <p className="ap-muted">{t.empty}</p>}
        <ul className="ap-mine">
          {mine.slice().reverse().map((s) => (
            <li key={s.localId}>
              {s.thumb && <img src={s.thumb} alt="" />}
              <span className="ap-mine-t"><b>{s.name}</b><small>{s.kind === 'mosque' ? t.mosque : t.restaurant}</small></span>
              <em className={`ap-st st-${s.status}`}>{t.status[s.status] || s.status}</em>
              {(s.status === 'queued' || s.status === 'rejected') && <button type="button" className="ap-link" onClick={async () => { setMine(await removeSubmission(s.localId)); onChange?.() }}>{t.remove}</button>}
            </li>
          ))}
        </ul>
      </>
    )
  } else if (step === 'kind') {
    body = (
      <>
        {head(t.title)}
        <p className="ap-q">{t.kindQ}</p>
        <div className="ap-kinds">
          <button type="button" onClick={() => pickKind('mosque')}><span aria-hidden="true">🕌</span>{t.mosque}</button>
          <button type="button" onClick={() => pickKind('restaurant')}><span aria-hidden="true">🍽️</span>{t.restaurant}</button>
        </div>
        <button type="button" className="ap-link block" onClick={async () => { setStep('mine'); setMine(await syncSubmissions()) }}>{t.mine} ({mine.length})</button>
      </>
    )
  } else if (step === 'photo') {
    body = (
      <>
        {head(t.photoTitle, reset)}
        <p className="ap-q">{t.hint[kind]}</p>
        <p className="ap-muted">{t.privacy}</p>
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => check(e.target.files?.[0])} />
        <button type="button" className="btn block" onClick={() => fileRef.current?.click()}>📷 {t.take}</button>
      </>
    )
  } else if (step === 'checking' || step === 'sending') {
    body = (
      <>
        {head(step === 'sending' ? t.sending : t.photoTitle)}
        {preview && <img className="ap-preview" src={preview} alt="" />}
        <p className="ap-progress"><span className="mp-spin" aria-hidden="true" /> {step === 'sending' ? t.sending : progress}</p>
      </>
    )
  } else if (step === 'details' && report) {
    const lbl = seen.photo.hits.length ? seen.photo.hits.slice(0, 2).join(', ') : seen.photo.top || '—'
    const rows = [
      ['photo', seen.photo.result === 'pass' ? t.c.photo.pass(lbl) : seen.photo.result === 'fail' ? t.c.photo.fail(seen.photo.top || '—') : t.c.photo.unsure, report.checks.photo],
      kind === 'mosque' && seen.sign?.result === 'pass' ? ['sign', t.c.sign.pass, 'pass'] : null,
      kind === 'restaurant' ? ['halal', seen.halal.why === 'expired' ? t.c.halal.expired : seen.halal.result === 'pass' ? t.c.halal.pass : t.c.halal.unsure, report.checks.halal] : null,
      ['location', report.checks.location === 'pass' ? t.c.location.pass(t.m(loc8.photoM ?? loc8.deviceM)) : report.checks.location === 'fail' ? t.c.location.fail(t.m(loc8.photoM)) : t.c.location.unsure(loc8.deviceM == null ? null : t.m(loc8.deviceM)), report.checks.location],
      ['age', report.checks.age === 'pass' ? t.c.age.pass : t.c.age.unsure, report.checks.age],
    ].filter(Boolean)
    body = (
      <>
        {head(t.details, () => setStep('photo'))}
        <div className={`ap-verdict v-${report.verdict}`}>
          {preview && <img src={preview} alt="" />}
          <div><b>{t.verdict[report.verdict]}</b>{!report.canSend && <p>{t.unlikely[kind]}</p>}</div>
        </div>
        <ul className="ap-checks">
          {rows.map(([id, text, r]) => <li key={id} className={`r-${r}`}><span aria-hidden="true">{ICON[r]}</span>{text}</li>)}
        </ul>
        {!report.canSend ? (
          <button type="button" className="btn block" onClick={() => { setSeen(null); setStep('photo') }}>📷 {t.other}</button>
        ) : (
          <>
            <label className="ap-field">{t.name}<input value={form.name} placeholder={t.namePh[kind]} maxLength={80} dir="auto" onChange={(e) => { setForm({ ...form, name: e.target.value }); setErr('') }} /></label>
            {kind === 'restaurant' && (
              <div className="ap-field">{t.halalQ}
                <div className="ap-seg">{['only', 'yes', 'limited'].map((h) => <button key={h} type="button" className={form.halal === h ? 'on' : ''} aria-pressed={form.halal === h} onClick={() => setForm({ ...form, halal: h })}>{t.halalOpts[h]}</button>)}</div>
              </div>
            )}
            <div className="ap-field">{t.pinQ}
              <div className="ap-seg">
                <button type="button" className={pinMode === 'here' ? 'on' : ''} aria-pressed={pinMode === 'here'} disabled={!here} onClick={() => setPinMode('here')}>📍 {here ? t.pinHere : t.locating}</button>
                <button type="button" className={pinMode === 'map' ? 'on' : ''} aria-pressed={pinMode === 'map'} onClick={() => setPinMode('map')}>🗺️ {t.pinMap}</button>
              </div>
            </div>
            {dups.length > 0 && (
              <div className="ap-dup">
                <p>{t.dup(dups[0].name, t.m(dups[0].m))}</p>
                <div className="ap-seg">
                  <button type="button" className={dupOf === dups[0].id ? 'on' : ''} onClick={() => setDupOf(dups[0].id)}>{t.dupSame}</button>
                  <button type="button" className={dupOf === null ? 'on' : ''} onClick={() => setDupOf(null)}>{t.dupNew}</button>
                </div>
              </div>
            )}
            <label className="ap-field">{t.address}<input value={form.address} maxLength={140} dir="auto" onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
            {kind === 'restaurant' && <label className="ap-field">{t.cuisine}<input value={form.cuisine} maxLength={60} dir="auto" onChange={(e) => setForm({ ...form, cuisine: e.target.value })} /></label>}
            <label className="ap-field">{t.note}<textarea rows={2} value={form.note} maxLength={300} dir="auto" onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
            {err && <p className="ap-err" role="alert">{err}</p>}
            <button type="button" className="btn block" onClick={send} disabled={dups.length > 0 && dupOf === undefined}>{t.send}</button>
            <button type="button" className="ap-link block" onClick={() => { setSeen(null); setStep('photo') }}>{t.other}</button>
          </>
        )}
      </>
    )
  } else if (step === 'done') {
    body = (
      <>
        {head(t.doneT)}
        <p className="ap-done">{result?.status === 'queued' ? t.queued : t.sent}</p>
        <button type="button" className="btn block" onClick={reset}>{t.addAnother}</button>
        <button type="button" className="ap-link block" onClick={() => setStep('mine')}>{t.mine} ({mine.length})</button>
      </>
    )
  }

  return (
    <div className="ap-bg" onClick={onClose}>
      <div className="ap" role="dialog" aria-modal="true" aria-label={t.title} onClick={(e) => e.stopPropagation()}>{body}</div>
    </div>
  )
}
