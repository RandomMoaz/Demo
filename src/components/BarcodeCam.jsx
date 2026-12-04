import { useEffect, useRef, useState, useCallback } from 'react'
import { BrowserMultiFormatReader } from '@zxing/browser'
import { DecodeHintType, BarcodeFormat } from '@zxing/library'
import { parseScannedCode } from '../lib/scanCodes'
import { decodeImage } from '../lib/barcodeDecode'
import { scanFrame } from '../lib/frameScan'

export const MSG = {
  en: {
    open: 'Open camera', close: 'Close camera', starting: 'Starting camera…',
    idle: 'Scan a product barcode or QR code with the camera, or choose a saved image of one.',
    pickImage: 'Choose a barcode image', readingImage: 'Reading the image…',
    imgFail: 'No barcode could be read from this image. Use a sharper photo where the barcode fills more of the frame, or type the number.',
    hint: 'Point the camera at the barcode or QR code and hold steady.',
    qrLink: (h) => `This QR code is a link to a website (${h}), not a product code. We did not open it. Scan the product barcode, or paste the ingredients.`,
    qrOther: 'This QR code does not contain a product code. Scan the product barcode, or paste the ingredients.',
    denied: 'Camera permission was denied. Allow it in the browser settings, or type the code below.',
    nocam: 'No camera was found on this device. Type the code below.',
    busy: 'The camera is in use by another app. Close it and try again.',
    insecure: 'The camera needs a secure (HTTPS) page. Type the code below.',
    error: 'Could not start the camera. Type the code below.',
  },
  ar: {
    open: 'افتح الكاميرا', close: 'اقفل الكاميرا',
    idle: 'امسح باركود المنتج أو كود QR بالكاميرا، أو اختر صورة محفوظة منهم.',
    pickImage: 'اختر صورة باركود', readingImage: 'جارٍ قراءة الصورة…',
    imgFail: 'ماقدرتش أقرا باركود من الصورة دي. استخدم صورة أوضح والباركود يملأ مساحة أكبر منها، أو اكتب الرقم.', starting: 'جارٍ تشغيل الكاميرا…',
    hint: 'وجّه الكاميرا للباركود أو كود QR وثبّتها.',
    qrLink: (h) => `كود QR ده رابط لموقع (${h}) وليس كود منتج. ما فتحناهوش. امسح باركود المنتج أو الصق المكونات.`,
    qrOther: 'كود QR ده مفيهوش كود منتج. امسح باركود المنتج أو الصق المكونات.',
    denied: 'تم رفض إذن الكاميرا. اسمح بها من إعدادات المتصفح، أو اكتب الرقم بالأسفل.',
    nocam: 'مفيش كاميرا على الجهاز ده. اكتب الرقم بالأسفل.',
    busy: 'الكاميرا مستخدمة في تطبيق تاني. اقفله وجرّب تاني.',
    insecure: 'الكاميرا بتحتاج صفحة آمنة (HTTPS). اكتب الرقم بالأسفل.',
    error: 'تعذّر تشغيل الكاميرا. اكتب الرقم بالأسفل.',
  },
  de: {
    open: 'Kamera öffnen', close: 'Kamera schließen', starting: 'Kamera wird gestartet…',
    idle: 'Scanne einen Produktbarcode oder QR-Code mit der Kamera oder wähle ein gespeichertes Bild davon.',
    pickImage: 'Barcode-Bild auswählen', readingImage: 'Bild wird gelesen…',
    imgFail: 'Aus diesem Bild konnte kein Barcode gelesen werden. Verwende ein schärferes Foto, auf dem der Barcode mehr vom Bild ausfüllt, oder tippe die Nummer ein.',
    hint: 'Richte die Kamera auf den Barcode oder QR-Code und halte sie ruhig.',
    qrLink: (h) => `Dieser QR-Code ist ein Link zu einer Website (${h}), kein Produktcode. Wir haben ihn nicht geöffnet. Scanne den Produktbarcode oder füge die Zutaten ein.`,
    qrOther: 'Dieser QR-Code enthält keinen Produktcode. Scanne den Produktbarcode oder füge die Zutaten ein.',
    denied: 'Die Kameraberechtigung wurde verweigert. Erlaube sie in den Browsereinstellungen oder tippe den Code unten ein.',
    nocam: 'Auf diesem Gerät wurde keine Kamera gefunden. Tippe den Code unten ein.',
    busy: 'Die Kamera wird von einer anderen App verwendet. Schließe sie und versuche es erneut.',
    insecure: 'Die Kamera benötigt eine sichere Seite (HTTPS). Tippe den Code unten ein.',
    error: 'Die Kamera konnte nicht gestartet werden. Tippe den Code unten ein.',
  },
  fr: {
    open: 'Ouvrir la caméra', close: 'Fermer la caméra', starting: 'Démarrage de la caméra…',
    idle: 'Scannez un code-barres produit ou un QR code avec la caméra, ou choisissez une image enregistrée.',
    pickImage: 'Choisir une image de code-barres', readingImage: 'Lecture de l\'image…',
    imgFail: 'Aucun code-barres n\'a pu être lu dans cette image. Utilisez une photo plus nette où le code-barres occupe une plus grande partie du cadre, ou saisissez le numéro.',
    hint: 'Pointez la caméra vers le code-barres ou le QR code et restez immobile.',
    qrLink: (h) => `Ce QR code est un lien vers un site web (${h}), pas un code produit. Nous ne l\'avons pas ouvert. Scannez le code-barres du produit, ou collez les ingrédients.`,
    qrOther: 'Ce QR code ne contient pas de code produit. Scannez le code-barres du produit, ou collez les ingrédients.',
    denied: 'L\'autorisation de la caméra a été refusée. Autorisez-la dans les réglages du navigateur, ou saisissez le code ci-dessous.',
    nocam: 'Aucune caméra n\'a été trouvée sur cet appareil. Saisissez le code ci-dessous.',
    busy: 'La caméra est utilisée par une autre application. Fermez-la et réessayez.',
    insecure: 'La caméra nécessite une page sécurisée (HTTPS). Saisissez le code ci-dessous.',
    error: 'Impossible de démarrer la caméra. Saisissez le code ci-dessous.',
  },
  es: {
    open: 'Abrir la cámara', close: 'Cerrar la cámara', starting: 'Iniciando la cámara…',
    idle: 'Escanea un código de barras de producto o un código QR con la cámara, o elige una imagen guardada de uno.',
    pickImage: 'Elegir una imagen de código de barras', readingImage: 'Leyendo la imagen…',
    imgFail: 'No se pudo leer ningún código de barras en esta imagen. Usa una foto más nítida donde el código de barras ocupe más parte del encuadre, o escribe el número.',
    hint: 'Apunta la cámara al código de barras o código QR y mantenla firme.',
    qrLink: (h) => `Este código QR es un enlace a un sitio web (${h}), no un código de producto. No lo abrimos. Escanea el código de barras del producto, o pega los ingredientes.`,
    qrOther: 'Este código QR no contiene un código de producto. Escanea el código de barras del producto, o pega los ingredientes.',
    denied: 'Se denegó el permiso de la cámara. Permítelo en los ajustes del navegador, o escribe el código abajo.',
    nocam: 'No se encontró ninguna cámara en este dispositivo. Escribe el código abajo.',
    busy: 'La cámara está siendo usada por otra aplicación. Ciérrala e inténtalo de nuevo.',
    insecure: 'La cámara necesita una página segura (HTTPS). Escribe el código abajo.',
    error: 'No se pudo iniciar la cámara. Escribe el código abajo.',
  },
  ja: {
    open: 'カメラを開く', close: 'カメラを閉じる', starting: 'カメラを起動しています…',
    idle: 'カメラで商品バーコードまたはQRコードをスキャンするか、保存した画像を選んでください。',
    pickImage: 'バーコード画像を選ぶ', readingImage: '画像を読み取っています…',
    imgFail: 'この画像からバーコードを読み取れませんでした。バーコードが画面のより大きな部分を占める、鮮明な写真を使うか、番号を入力してください。',
    hint: 'バーコードまたはQRコードにカメラを向けて、動かさないでください。',
    qrLink: (h) => `このQRコードはウェブサイトへのリンク（${h}）で、商品コードではありません。開いていません。商品バーコードをスキャンするか、原材料を貼り付けてください。`,
    qrOther: 'このQRコードには商品コードが含まれていません。商品バーコードをスキャンするか、原材料を貼り付けてください。',
    denied: 'カメラの許可が拒否されました。ブラウザの設定で許可するか、下にコードを入力してください。',
    nocam: 'このデバイスにはカメラが見つかりませんでした。下にコードを入力してください。',
    busy: 'カメラは別のアプリで使用中です。そのアプリを閉じてもう一度お試しください。',
    insecure: 'カメラには安全な（HTTPS）ページが必要です。下にコードを入力してください。',
    error: 'カメラを起動できませんでした。下にコードを入力してください。',
  },
}

const hints = new Map([
  [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.QR_CODE]],
  [DecodeHintType.TRY_HARDER, true],
])

export default function BarcodeCam({ lang = 'en', onCode }) {
  const m = MSG[lang] || MSG.en
  const videoRef = useRef(null)
  const controlsRef = useRef(null)
  const lastRef = useRef({ code: '', n: 0 })
  const enhRef = useRef({ stop: true, timer: null }) // extra help loop for hard-to-read frames
  const readRef = useRef(null) // always points at the latest handleRead
  const [state, setState] = useState('idle') // idle | starting | scanning | error key
  const [note, setNote] = useState('') // shown when a QR code is not a product code or an image cannot be read
  const [imgBusy, setImgBusy] = useState(false)

  const stop = useCallback(() => {
    enhRef.current.stop = true; clearTimeout(enhRef.current.timer)
    try { controlsRef.current?.stop() } catch { /* already stopped */ }
    controlsRef.current = null
    const v = videoRef.current
    if (v?.srcObject) { v.srcObject.getTracks().forEach((t) => t.stop()); v.srcObject = null }
    lastRef.current = { code: '', n: 0 }
  }, [])

  // One place decides what a read means, whether it came from ZXing, the helper loop or the native detector.
  const handleRead = (text, isQr) => {
    const p = parseScannedCode(text)
    // 1D barcodes that are not a valid product code are misreads: ignore silently
    if (!isQr && p.kind !== 'gtin') return
    // the same content must be read twice before we trust it
    const key = p.kind === 'gtin' ? p.gtin : `${p.kind}:${p.host || ''}`
    const last = lastRef.current
    last.n = last.code === key ? last.n + 1 : 1
    last.code = key
    if (last.n < 2) return
    stop(); setState('idle')
    if (p.kind === 'gtin') onCode(p.gtin)
    else setNote(p.kind === 'url' ? m.qrLink(p.host) : m.qrOther) // links are shown as text only, never opened
  }
  readRef.current = handleRead

  /* Normal ZXing keeps running. If it has read nothing after ~1.2 s (barcode far, small or blurry), this loop adds:
     the browser's native BarcodeDetector when it exists, and a sharpen/tilt/enlarge pass on the barcode region.
     Everything is wrapped so a failure here can never break the normal scan. */
  const startEnhancer = useCallback(() => {
    const e = enhRef.current
    e.stop = false
    const t0 = Date.now()
    let native = null
    try { if ('BarcodeDetector' in window) native = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'qr_code'] }) } catch { native = null }
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    let n = 0
    const loop = async () => {
      if (e.stop) return
      try {
        const v = videoRef.current
        if (v && v.readyState >= 2 && v.videoWidth) {
          if (native) {
            try { const found = await native.detect(v); if (found[0] && !e.stop) readRef.current(found[0].rawValue, found[0].format === 'qr_code') } catch { native = null }
          }
          if (!e.stop && Date.now() - t0 > 1200) {
            const k = Math.min(1, 1280 / v.videoWidth) // the helper was tuned on 1280-wide frames
            canvas.width = Math.round(v.videoWidth * k); canvas.height = Math.round(v.videoHeight * k)
            ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
            const r = await scanFrame(ctx.getImageData(0, 0, canvas.width, canvas.height), { whole: ++n % 2 === 0 })
            if (r && !e.stop) readRef.current(r.text, r.format === 'QR_CODE')
          }
        }
      } catch { /* the normal pass is unaffected */ }
      if (!e.stop) e.timer = setTimeout(loop, 250)
    }
    e.timer = setTimeout(loop, 400)
  }, [])

  const start = useCallback(async () => {
    if (!window.isSecureContext) return setState('insecure')
    if (!navigator.mediaDevices?.getUserMedia) return setState('nocam')
    setState('starting'); setNote('')
    try {
      // the library default is one attempt every 500 ms; 150 ms catches a sharp frame much sooner
      const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150, delayBetweenScanSuccess: 500 })
      controlsRef.current = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 }, advanced: [{ focusMode: 'continuous' }] }, audio: false },
        videoRef.current,
        (result) => { if (result) readRef.current(result.getText(), result.getBarcodeFormat() === BarcodeFormat.QR_CODE) }
      )
      setState('scanning')
      startEnhancer()
    } catch (e) {
      stop()
      const n = e?.name
      setState(n === 'NotAllowedError' || n === 'SecurityError' ? 'denied'
        : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'nocam'
        : n === 'NotReadableError' ? 'busy' : 'error')
    }
  }, [stop, startEnhancer])

  useEffect(() => stop, [stop]) // release the camera when leaving the screen

  // Read a barcode from a saved photo or screenshot (no camera needed)
  async function readImage(file) {
    if (!file) return
    stop(); setState('idle'); setNote(''); setImgBusy(true)
    const url = URL.createObjectURL(file)
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
      const k = Math.min(1, 3000 / Math.max(img.width, img.height)) // keep detail for small barcodes, cap memory
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
      const ctx = c.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(img, 0, 0, c.width, c.height)
      const d = ctx.getImageData(0, 0, c.width, c.height)
      const r = await decodeImage({ data: d.data, width: c.width, height: c.height })
      const p = r ? parseScannedCode(r.text) : null
      if (p && p.kind === 'gtin') onCode(p.gtin)
      else if (p && r.format === 'QR_CODE') setNote(p.kind === 'url' ? m.qrLink(p.host) : m.qrOther)
      else setNote(m.imgFail)
    } catch {
      setNote(m.imgFail)
    } finally {
      URL.revokeObjectURL(url)
      setImgBusy(false)
    }
  }

  const active = state === 'starting' || state === 'scanning'
  return (
    <div className="cam">
      {/* playsInline + muted are required for iOS Safari */}
      <div className="cam-view" style={{ display: active ? 'block' : 'none' }}>
        <video ref={videoRef} playsInline muted autoPlay />
        <div className="cam-frame"><i /></div>
      </div>
      {state === 'idle' && !note && !imgBusy && <p className="cam-note">{m.idle}</p>}
      {state === 'starting' && <p className="cam-note">{m.starting}</p>}
      {state === 'scanning' && <p className="cam-note">{m.hint}</p>}
      {note && <p className="cam-note err">{note}</p>}
      {m[state] && !active && state !== 'idle' && <p className="cam-note err">{m[state]}</p>}
      <button className="btn block" disabled={imgBusy} onClick={active ? () => { stop(); setState('idle') } : start}>
        {active ? m.close : m.open}
      </button>
      <label className={`btn block${imgBusy ? ' disabled' : ''}`} style={{ marginTop: 8 }}>
        {imgBusy ? m.readingImage : m.pickImage}
        <input type="file" accept="image/*" hidden disabled={imgBusy}
          onChange={(e) => { readImage(e.target.files?.[0]); e.target.value = '' }} />
      </label>
    </div>
  )
}
