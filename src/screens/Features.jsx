import { useState, useEffect, useRef } from 'react'
import { useApp } from '../context/AppContext'
import { analyze, pick } from '../lib/data'
import { Anim } from '../components/Lottie'
import BarcodeCam from '../components/BarcodeCam'
import IngredientOCR from '../components/IngredientOCR'
import { OCR_BLOCK, OCR_TRUST } from '../lib/ocrPrep'
import { lookupProduct } from '../lib/productLookup'
import { createPrayerCameraController } from '../lib/prayerCamera'
import { createPoseTracker, drawPoseSkeleton, summarizePoseResult } from '../lib/poseTracker'
import { createPerceptionAdapter } from '../lib/perceptionAdapter'
import { createSessionOrchestrator } from '../lib/sessionOrchestrator'
import { createPoseLandmarkProcessor, drawJointAngleLabels } from '../lib/poseLandmarks'
import { createPrayerPoseRecognizer } from '../lib/poseRecognition'
import { createLivePrayerSession, describeLiveSessionDiagnostics } from '../lib/livePrayerSession'
import { createDiagnosticCapture, deriveVerticalGeometry, triggerBlobDownload } from '../lib/diagnosticCapture'
import { createPoseRecognitionHistory } from '../lib/poseRecognitionHistory'

const Back = ({ onClick }) => (
  <button className="back-ic" onClick={onClick} aria-label="back">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
  </button>
)

/* ---------------- Scanner ---------------- */
export function Scanner() {
  const { t, lang, go , back} = useApp()
  const [tab, setTab] = useState('paste')
  const [text, setText] = useState('')
  const [ocrConf, setOcrConf] = useState(null) // set after an OCR read, cleared once the user edits the text
  const [result, setResult] = useState(null)
  const [code, setCode] = useState('')
  const [status, setStatus] = useState('')

  const show = (name, txt, trusted = true) => setResult({ name, ...analyze(txt || '', { trusted }) })

  async function lookup(c) {
    // the whole lookup path (GTIN validation, UPC-A form, response validation,
    // missing-data and name-conflict safety) lives in lib/productLookup.js (WP-HS2)
    setStatus(t.looking); setResult(null)
    const o = await lookupProduct(c)
    if (o.kind === 'product') { setStatus(''); setResult({ name: o.name, v: o.v, found: o.found, cert: o.cert, ingredientsText: o.ingredientsText }) }
    else if (o.kind === 'not-found') setStatus(t.notfound) // not in the database — distinct from an unknown verdict
    else if (o.kind === 'invalid-code') setStatus(t.badcode)
    else if (o.kind === 'http-error') setStatus(t.bcHttp) // WP-HS3 G5: the service answered with an HTTP error — distinct from a network failure
    else setStatus(t.neterr) // network-error or malformed response
  }

  const verdict = result && (result.v === 'ok' ? t.vOk : result.v === 'warn' ? t.vWarn : result.v === 'bad' ? t.vBad : t.vUnknown)
  const icon = { ok: '✓', warn: '!', bad: '✕', unknown: '?' }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }} dir={t.dir}>
      <div className="feat-top">
        <Back onClick={back} />
        <div><div className="h1">{t.scanH1}</div><div className="h2">{t.scanH2}</div></div>
        <span className="ar-tag">حلال</span>
      </div>
      <div className="feat-body">
        <div style={{ display: 'flex', gap: 7, marginBottom: 12 }}>
          {['barcode', 'photo', 'paste'].map((x) => (
            <button key={x} className="btn ghost" style={{ flex: 1, minHeight: 42, padding: '10px 6px', borderColor: tab === x ? 'var(--accent)' : undefined, color: tab === x ? 'var(--accent)' : undefined }} onClick={() => { setTab(x); setResult(null) }}>
              {x === 'barcode' ? t.tabBarcode : x === 'photo' ? (lang === 'ar' ? 'صورة' : 'Photo') : t.tabPaste}
            </button>
          ))}
        </div>

        {tab === 'barcode' ? (
          <>
            <BarcodeCam lang={lang} onCode={(c) => { setCode(c); lookup(c) }} />
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <input className="name-input" inputMode="numeric" placeholder="3017624010701" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && lookup(code)} />
              <button className="btn" onClick={() => lookup(code)}>{t.bcLookup}</button>
            </div>
            <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 7 }}>
              {['3017624010701', '5000159407236', '7622210449283'].map((c) => (
                <button key={c} className="btn ghost" style={{ minHeight: 36, fontSize: 11, padding: '7px 11px' }} onClick={() => { setCode(c); lookup(c) }}>{c}</button>
              ))}
            </div>
          </>
        ) : (
          <>
            {tab === 'photo'
              ? <IngredientOCR lang={lang} onResult={({ text: tx, conf }) => { setText(tx); setOcrConf(conf) }} />
              : <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>{t.pasteLead}</p>}
            <textarea className="paste" value={text} onChange={(e) => { setText(e.target.value); setOcrConf(null) }} placeholder="Sugar, palm oil, gelatin, soy lecithin, mono- and diglycerides…" />
            <button className="btn block" style={{ marginTop: 12 }} disabled={!text.trim() || (ocrConf != null && ocrConf < OCR_BLOCK)} onClick={() => show(tab === 'photo' ? 'Photo ingredients' : 'Pasted ingredients', text, ocrConf == null || ocrConf >= OCR_TRUST)}>{t.analyze}</button>
          </>
        )}

        {status && <p style={{ marginTop: 14, fontSize: 12, color: 'var(--muted)' }}>{status}</p>}

        {result && verdict && (
          <div>
            {result.name && <div style={{ fontSize: 13.5, fontWeight: 600, marginTop: 15 }}>{result.name}</div>}
            <div className={`verdict ${result.v}`}>
              <div className="vb">{icon[result.v]}</div>
              <div><div className="vt">{verdict[0]}</div><div className="vs">{verdict[1]}</div></div>
            </div>
            {result.ingredientsText && (
              <details style={{ marginTop: 10 }}>
                <summary style={{ fontSize: 12, cursor: 'pointer', color: 'var(--muted)' }}>{t.ingredientsUsed}</summary>
                <p style={{ fontSize: 12, marginTop: 6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', maxHeight: 160, overflowY: 'auto' }}>{result.ingredientsText}</p>
              </details>
            )}
            {result.found.map((f) => (
              <div key={f.id} className="flg">
                <div className="fn">{pick(f.n, lang)} · {f.s === 'haram' ? t.haram : t.doubtful}</div>
                <div className="fw">{pick(f.w, lang)}</div>
              </div>
            ))}
            {result.cert && <div className="fine">{lang === 'ar' ? 'النص يذكر كلمة «حلال» — هذا ادّعاء على الملصق ولم نتحقق منه.' : 'The text mentions "halal" — that is a label claim we have not verified.'}</div>}
            <div className="fine">{t.scanFine}</div>
            {result.found[0] && (
              <button className="btn ghost block" style={{ marginTop: 12 }}
                onClick={() => go('rashed', (result.found[0].n.ar) + ' حلال')}>{t.askRashed}</button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------------- Alarm ---------------- */
export function Alarm() {
  const { t, go, back } = useApp()
  const [challenge, setChallenge] = useState(null)
  const [answer, setAnswer] = useState('')
  const [msg, setMsg] = useState(null)
  const [ringing, setRinging] = useState(true)

  const dismiss = () => {
    if (!challenge) {
      const a = 6 + Math.floor(Math.random() * 8), b = 7 + Math.floor(Math.random() * 8)
      setChallenge({ a, b, sum: a + b }); setMsg(null); setAnswer('')
      return
    }
    if (parseInt(answer, 10) === challenge.sum) { setMsg({ ok: true, text: t.alarmDone }); setRinging(false) }
    else setMsg({ ok: false, text: t.alarmWrong })
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }} dir={t.dir}>
      <div className="feat-top">
        <Back onClick={back} />
        <div><div className="h1">{t.alarmH1}</div><div className="h2">{t.alarmH2}</div></div>
        <span className="ar-tag">فجر</span>
      </div>
      <div className="feat-body" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
        <div style={{ fontSize: 56, fontWeight: 700, color: 'var(--coral)', fontVariantNumeric: 'tabular-nums' }}>05:02</div>
        <div className="ar" style={{ fontSize: 22 }}>صلاة الفجر</div>
        <div style={{ width: 220, height: 220 }}><Anim name="wakeup" /></div>
        {ringing && <div style={{ display: 'flex', alignItems: 'center', gap: 9, color: 'var(--muted)', fontSize: 13 }}>
          <span style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--coral)' }} />{t.alarmRing}</div>}
        {challenge && (
          <div style={{ width: '100%', maxWidth: 320, background: 'var(--surface)', border: '1px solid var(--line)', borderRadius: 18, padding: 16, textAlign: 'center', marginBottom: 8 }}>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{challenge.a} + {challenge.b} = ?</div>
            <input className="name-input" style={{ width: 120, textAlign: 'center', marginTop: 12 }} inputMode="numeric" value={answer} onChange={(e) => setAnswer(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && dismiss()} />
            {msg && <div style={{ marginTop: 8, fontSize: 12, color: msg.ok ? 'var(--accent)' : 'var(--coral)' }}>{msg.text}</div>}
          </div>
        )}
        {ringing && <button className="btn block" style={{ maxWidth: 320 }} onClick={dismiss}>{challenge ? t.alarmSolve : t.alarmDismiss}</button>}
        <p style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.6, textAlign: 'center', maxWidth: 320, marginTop: 12 }}>{t.alarmNote}</p>
      </div>
    </div>
  )
}

/* ---------------- Map (Leaflet loaded on demand) ---------------- */
export function MapScreen() {
  const { t, go, back, loc, setLoc } = useApp()
  const [phase, setPhase] = useState(loc ? 'map' : 'gate')
  const [status, setStatus] = useState('')
  const mapRef = useRef(null)

  useEffect(() => { if (phase === 'map' && loc) start(loc) /* eslint-disable-next-line */ }, [phase])

  // Warm the HTTP cache for the pose assets (~20MB) as soon as this screen mounts,
  // so pressing Start camera does not pay the full download inside worker init.
  useEffect(() => {
    try {
      const base = new URL(import.meta.env.BASE_URL || '/', document.baseURI)
      fetch(new URL('models/pose_landmarker_lite.task', base).href, { cache: 'default' }).catch(() => {})
      fetch(new URL('mediapipe/wasm/vision_wasm_module_internal.wasm', base).href, { cache: 'default' }).catch(() => {})
    } catch { /* prefetch is best-effort only */ }
  }, [])

  function requestLoc() {
    setStatus(t.mapLocating)
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => { const l = { lat: pos.coords.latitude, lng: pos.coords.longitude }; setLoc(l); setPhase('map') },
        () => setStatus(t.mapDenied), { enableHighAccuracy: false, timeout: 8000 })
    } else setStatus(t.mapDenied)
  }

  async function loadLeaflet() {
    if (window.L) return
    await new Promise((res) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(l); res() })
    await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s) })
  }

  async function start(l) {
    setStatus(t.mapSearching)
    await loadLeaflet()
    const L = window.L
    if (!mapRef.current._map) {
      const map = L.map(mapRef.current).setView([l.lat, l.lng], 14)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map)
      mapRef.current._map = map
      L.circleMarker([l.lat, l.lng], { radius: 7, color: '#48B9A2', fillColor: '#48B9A2', fillOpacity: .9 }).addTo(map)
      setTimeout(() => map.invalidateSize(), 200)
      const q = `[out:json][timeout:20];(node["amenity"="place_of_worship"]["religion"="muslim"](around:3000,${l.lat},${l.lng});way["amenity"="place_of_worship"]["religion"="muslim"](around:3000,${l.lat},${l.lng}););out center 40;`
      try {
        const res = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: q })
        const data = await res.json(); let n = 0
        ;(data.elements || []).forEach((el) => {
          const la = el.lat || (el.center && el.center.lat), ln = el.lon || (el.center && el.center.lon)
          if (la == null || ln == null) return; n++
          const nm = (el.tags && (el.tags['name:ar'] || el.tags.name)) || 'مسجد'
          L.marker([la, ln]).addTo(map).bindPopup(`<b>${nm}</b>`)
        })
        setStatus(n ? t.mapFound(n) : t.mapNone)
      } catch { setStatus(t.mapNone) }
    }
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }} dir={t.dir}>
      <div className="feat-top">
        <Back onClick={back} />
        <div><div className="h1">{t.mapH1}</div><div className="h2">{t.mapH2}</div></div>
        <span className="ar-tag">مساجد</span>
      </div>
      {phase === 'gate' ? (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, padding: 30, textAlign: 'center' }}>
          <div style={{ width: 220, height: 130 }}><Anim name="mosque" /></div>
          <h1 className="display" style={{ fontSize: 20 }}>{t.mapGate}</h1>
          <p style={{ fontSize: 13, color: 'var(--muted)', maxWidth: '30ch', marginBottom: 10 }}>{status || t.mapGateLead}</p>
          <button className="btn" onClick={requestLoc}>{t.mapUse}</button>
        </div>
      ) : (
        <>
          <div ref={mapRef} style={{ flex: 1, width: '100%' }} />
          <div style={{ padding: '12px 18px', fontSize: 12.5, color: 'var(--muted)', borderTop: '1px solid var(--line)', background: 'var(--surface)' }}>{status}</div>
        </>
      )}
    </div>
  )
}

/* ---------------- Salah camera (pose inference is implemented separately) ---------------- */
// Shown in the diagnostics so a screenshot proves which UI/worker code a device is actually running.
const POSE_DIAGNOSTICS_BUILD = 'phase4-init-diagnostics-3'
export function Salah() {
  const { t, lang, back } = useApp()
  const [cameraState, setCameraState] = useState('idle')
  const [poseStatus, setPoseStatus] = useState('idle')
  const [poseSummary, setPoseSummary] = useState(null)
  const [poseError, setPoseError] = useState('')
  const [diagnostics, setDiagnostics] = useState([])
  const [sessionSnapshot, setSessionSnapshot] = useState(null)
  const [liveSessionSnapshot, setLiveSessionSnapshot] = useState(null)
  const diagnosticCaptureRef = useRef(null)
  const [captureUi, setCaptureUi] = useState(null)
  const [captureLabel, setCaptureLabel] = useState('')
  const [captureCountdown, setCaptureCountdown] = useState(null)
  const [captureDownloaded, setCaptureDownloaded] = useState(false)
  const [captureDownloadFailed, setCaptureDownloadFailed] = useState(false)
  const getDiagnosticCapture = () => {
    if (!diagnosticCaptureRef.current) diagnosticCaptureRef.current = createDiagnosticCapture()
    return diagnosticCaptureRef.current
  }
  const startCaptureNow = () => {
    const capture = getDiagnosticCapture()
    capture.start({ label: captureLabel })
    setCaptureDownloaded(false)
    setCaptureDownloadFailed(false)
    setCaptureUi(capture.getState())
  }
  const stopCaptureNow = () => {
    const capture = getDiagnosticCapture()
    capture.stop('owner-stop')
    setCaptureUi(capture.getState())
  }
  const downloadCaptureNow = () => {
    const capture = getDiagnosticCapture()
    const jsonl = capture.buildJsonl()
    if (!jsonl) return
    const downloaded = triggerBlobDownload(capture.getState().filename, jsonl)
    setCaptureDownloaded(downloaded)
    setCaptureDownloadFailed(!downloaded)
  }
  const discardCaptureNow = () => {
    if (typeof window !== 'undefined' && !window.confirm('Discard the captured diagnostics? This cannot be undone.')) return
    const capture = getDiagnosticCapture()
    capture.discard()
    setCaptureDownloaded(false)
    setCaptureDownloadFailed(false)
    setCaptureUi(capture.getState())
  }
  const beginCaptureCountdown = () => {
    if (cameraState !== 'active') return
    const state = getDiagnosticCapture().getState()
    if (state.recording || state.hasCapture) return
    setCaptureCountdown(5)
  }
  const cancelCaptureCountdown = () => setCaptureCountdown(null)
  useEffect(() => {
    if (captureCountdown === null) return undefined
    if (captureCountdown <= 0) {
      startCaptureNow()
      setCaptureCountdown(null)
      return undefined
    }
    const timer = setTimeout(() => setCaptureCountdown((value) => (value === null ? null : value - 1)), 1000)
    return () => clearTimeout(timer)
  }, [captureCountdown])
  useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'hidden') return
      const capture = diagnosticCaptureRef.current
      if (capture?.getState().recording) {
        capture.stop('app-backgrounded')
        setCaptureUi(capture.getState())
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [])
  useEffect(() => {
    if (typeof window === 'undefined' || !captureUi?.hasCapture || captureDownloaded) return undefined
    const handleBeforeUnload = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [captureUi?.hasCapture, captureDownloaded])
  const [lifecycle, setLifecycle] = useState(null)
  const [poseHistory, setPoseHistory] = useState([])
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const cameraRef = useRef(null)
  const trackerRef = useRef(null)
  const adapterRef = useRef(null)
  const orchestratorRef = useRef(null)
  const liveSessionRef = useRef(null)
  const diagnosticsRef = useRef([])
  const lifecycleRef = useRef(null)
  const landmarkProcessorRef = useRef(null)
  const processedPoseRef = useRef(null)
  const poseRecognizerRef = useRef(null)
  const recognizedPoseRef = useRef(null)
  const poseHistoryRecorderRef = useRef(null)
  if (!poseHistoryRecorderRef.current) poseHistoryRecorderRef.current = createPoseRecognitionHistory({ limit: 30 })
  const showAngleOverlayRef = useRef(false)
  const [showAngleOverlay, setShowAngleOverlay] = useState(false)
  const hadTrackedPersonRef = useRef(false)
  const ar = lang === 'ar'
  const text = {
    idle: ar ? 'تُستخدم الكاميرا لعرضك أثناء التدريب. لا يتم حفظ الفيديو أو رفعه.' : 'The camera shows you during practice. Video is not saved or uploaded.',
    starting: ar ? 'جارٍ طلب إذن الكاميرا…' : 'Requesting camera access…',
    active: ar ? 'الكاميرا تعمل. أوقفها في أي وقت.' : 'Camera is on. You can stop it at any time.',
    denied: ar ? 'لم يُسمح بالوصول إلى الكاميرا. يمكنك السماح بها من إعدادات المتصفح.' : 'Camera access was denied. You can allow it in your browser settings.',
    unavailable: ar ? 'لا توجد كاميرا متاحة على هذا الجهاز.' : 'No camera is available on this device.',
    busy: ar ? 'الكاميرا مستخدمة حاليًا. أغلق التطبيق الآخر ثم حاول مجددًا.' : 'The camera is in use. Close the other app and try again.',
    insecure: ar ? 'يتطلب الوصول للكاميرا صفحة آمنة عبر HTTPS.' : 'Camera access requires a secure HTTPS page.',
    error: ar ? 'تعذر تشغيل الكاميرا. تحقق من إعدادات الجهاز وحاول مجددًا.' : 'Could not start the camera. Check device settings and try again.',
  }

  function start() { void cameraRef.current?.start() }
  function stop() { cameraRef.current?.stop() }

  useEffect(() => {
    const camera = createPrayerCameraController(videoRef.current, { onState: setCameraState })
    cameraRef.current = camera
    return () => {
      camera.dispose()
      if (cameraRef.current === camera) cameraRef.current = null
    }
  }, [])

  useEffect(() => {
    if (cameraState !== 'active' || !videoRef.current) {
      trackerRef.current?.stop()
      trackerRef.current = null
      landmarkProcessorRef.current?.reset()
      landmarkProcessorRef.current = null
      processedPoseRef.current = null
      poseRecognizerRef.current?.reset()
      poseRecognizerRef.current = null
      recognizedPoseRef.current = null
      setPoseStatus('idle')
      setPoseSummary(null)
      setPoseError('')
      diagnosticsRef.current = []
      setDiagnostics([])
      lifecycleRef.current = null
      setLifecycle(null)
      hadTrackedPersonRef.current = false
      const ctx = canvasRef.current?.getContext?.('2d')
      if (ctx && canvasRef.current) ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height)
      return
    }
    landmarkProcessorRef.current = createPoseLandmarkProcessor({ minConfidence: 0.5, smoothingFactor: 0.55 })
    poseRecognizerRef.current = createPrayerPoseRecognizer({ stableFrames: 3 })
    // Phase 5: Perception Adapter + Session Orchestrator wrap the tracker output
    // into the event contract and the serialized input log (Resolver input, Phase 6).
    const orchestrator = createSessionOrchestrator()
    // WP3: the live prayer session bridge mirrors every accepted
    // orchestrator record into a Journal entry at this wiring point and
    // keeps the WP2 integration result current during the session.
    const liveSession = createLivePrayerSession()
    const adapter = createPerceptionAdapter({
      onEvent: (event) => liveSession.observeIngestOutcome(orchestrator.ingest(event)),
      onControl: (control) => liveSession.observeIngestOutcome(orchestrator.ingest(control)),
    })
    orchestrator.start()
    adapterRef.current = adapter
    orchestratorRef.current = orchestrator
    liveSessionRef.current = liveSession
    setLiveSessionSnapshot(liveSession.getSnapshot())
    const tracker = createPoseTracker(videoRef.current, {
      onStatus: (status, detail) => {
        setPoseStatus(status)
        setPoseError(status === 'error' ? detail || 'The pose worker reported an unspecified error' : '')
      },
      onDiagnostic: (event) => {
        diagnosticsRef.current = [...diagnosticsRef.current.slice(-39), event]
      },
      onLifecycle: (state) => { lifecycleRef.current = state; adapterRef.current?.handleLifecycle(state) },
      onResult: (result) => {
        adapterRef.current?.handleResult(result)
        const processingStartedAt = performance.now()
        const summary = summarizePoseResult(result.poses)
        const processed = landmarkProcessorRef.current?.process(summary.landmarks, {
          timestamp: result.timestamp ?? performance.now(),
          width: result.width || videoRef.current?.videoWidth || 1,
          height: result.height || videoRef.current?.videoHeight || 1,
          trackingStatus: summary.status,
        })
        processedPoseRef.current = processed || null
        const recognized = poseRecognizerRef.current?.process(processed || { trackingStatus: 'no-pose' }) || null
        recognizedPoseRef.current = recognized
        liveSession.attachRecognition(orchestrator, recognized, { frameId: result.id })
        try {
          const diagnosticCapture = diagnosticCaptureRef.current
          if (diagnosticCapture?.getState().recording) {
            diagnosticCapture.record({
              frameId: result.id ?? null,
              resultTimestamp: result.timestamp ?? null,
              frameTiming: result.frameTiming ?? null,
              trackingStatus: summary.status ?? null,
              trackerConfidence: summary.confidence ?? null,
              validLandmarkCount: processed?.validLandmarkCount ?? null,
              landmarkCount: processed?.landmarkCount ?? null,
              jointAngles: processed?.jointAngles ?? null,
              verticalGeometry: deriveVerticalGeometry(processed),
              recognized: recognized ?? null,
            })
          }
        } catch { /* Diagnostic capture must never disturb the camera callback. */ }
        setLiveSessionSnapshot((previousSnapshot) => {
          const nextSnapshot = liveSession.getSnapshot()
          if (previousSnapshot
            && previousSnapshot.integration === nextSnapshot.integration
            && previousSnapshot.finalized === nextSnapshot.finalized
            && previousSnapshot.journalLength === nextSnapshot.journalLength
            && previousSnapshot.unresolvedFrameCount === nextSnapshot.unresolvedFrameCount
            && previousSnapshot.missingRecognitionCount === nextSnapshot.missingRecognitionCount
            && previousSnapshot.rejectedAttachCount === nextSnapshot.rejectedAttachCount
            && previousSnapshot.eventHistory.length === nextSnapshot.eventHistory.length) return previousSnapshot
          return nextSnapshot
        })
        if (recognized) {
          const recorded = poseHistoryRecorderRef.current.record(recognized, {
            trackingStatus: processed?.trackingStatus || summary.status,
            landmarkCount: processed?.landmarkCount ?? summary.landmarks?.length,
            validLandmarkCount: processed?.validLandmarkCount,
            confidence: processed?.confidence,
          })
          if (recorded) setPoseHistory(poseHistoryRecorderRef.current.getEntries())
        }
        setPoseSummary(summary)
        if (summary.status === 'tracking') {
          hadTrackedPersonRef.current = true
          setPoseStatus('tracking')
        } else if (summary.status === 'partial') {
          hadTrackedPersonRef.current = true
          setPoseStatus('partial')
        } else if (summary.status === 'multiple') {
          setPoseStatus('multiple')
        } else {
          setPoseStatus(hadTrackedPersonRef.current ? 'tracking-lost' : 'waiting-person')
        }
        const canvas = canvasRef.current
        if (canvas && result.width && result.height) {
          const dpr = Math.max(1, window.devicePixelRatio || 1)
          const backingWidth = Math.round(result.width * dpr)
          const backingHeight = Math.round(result.height * dpr)
          if (canvas.width !== backingWidth) canvas.width = backingWidth
          if (canvas.height !== backingHeight) canvas.height = backingHeight
          // Video and canvas share object-fit and mirror transforms. Draw source coordinates
          // without a second mirror; CSS mirrors both once for the user-facing preview.
          drawPoseSkeleton(canvas, summary.landmarks, { mirrored: false })
          if (import.meta.env.DEV && showAngleOverlayRef.current && processed) drawJointAngleLabels(canvas, processed)
          const videoRect = videoRef.current?.getBoundingClientRect?.()
          const canvasRect = canvas.getBoundingClientRect?.()
          diagnosticsRef.current = [...diagnosticsRef.current.slice(-39), {
            stage: 'canvas-render', message: 'Rendered returned landmarks on the camera canvas',
            at: new Date().toISOString(), details: {
              sourceWidth: result.width, sourceHeight: result.height,
              canvasBackingWidth: canvas.width, canvasBackingHeight: canvas.height, devicePixelRatio: dpr,
              videoIntrinsicWidth: videoRef.current?.videoWidth, videoIntrinsicHeight: videoRef.current?.videoHeight,
              videoClientWidth: videoRect?.width, videoClientHeight: videoRect?.height,
              canvasClientWidth: canvasRect?.width, canvasClientHeight: canvasRect?.height,
              cssBoxDimensionsMatch: Boolean(videoRect && canvasRect && Math.abs(videoRect.width - canvasRect.width) < 1 && Math.abs(videoRect.height - canvasRect.height) < 1),
            },
          }]
        }
        if (processed) diagnosticsRef.current = [...diagnosticsRef.current.slice(-39), {
          stage: 'landmark-processing', message: 'Validated landmarks and calculated smoothed body measurements',
          at: new Date().toISOString(), details: {
            timestamp: processed.timestamp, trackingStatus: processed.trackingStatus,
            landmarkCount: processed.landmarkCount, validLandmarkCount: processed.validLandmarkCount,
            jointAngles: Object.fromEntries(Object.entries(processed.jointAngles).map(([key, value]) => [key, { degrees: value.value, confidence: value.confidence, available: value.available }])),
            torsoInclination: { degrees: processed.torsoInclination.value, confidence: processed.torsoInclination.confidence, available: processed.torsoInclination.available },
            confidence: processed.confidence, qualityWarnings: processed.qualityWarnings,
            smoothing: processed.smoothing, processingDurationMs: Math.max(processed.processingDurationMs, performance.now() - processingStartedAt),
          },
        }]
        if (recognized) diagnosticsRef.current = [...diagnosticsRef.current.slice(-39), {
          stage: 'pose-recognition', message: 'Rule-based visual posture assessment',
          at: new Date().toISOString(), details: recognized,
        }]
      },
    })
    trackerRef.current = tracker
    const diagnosticsTimer = setInterval(() => { setDiagnostics([...diagnosticsRef.current]); setLifecycle(lifecycleRef.current); setSessionSnapshot(orchestratorRef.current?.getSnapshot() || null); setLiveSessionSnapshot(liveSessionRef.current?.getSnapshot() || null); setCaptureUi((previous) => { const next = diagnosticCaptureRef.current?.getState() || null; if (!next) return previous; if (previous && previous.phase === next.phase && previous.recordCount === next.recordCount && previous.serializationErrorCount === next.serializationErrorCount && previous.stopReason === next.stopReason && previous.hasCapture === next.hasCapture) return previous; return next }) }, 500)
    return () => {
      if (diagnosticsTimer) clearInterval(diagnosticsTimer)
      tracker.stop()
      const diagnosticCapture = diagnosticCaptureRef.current
      if (diagnosticCapture?.getState().recording) diagnosticCapture.stop('camera-stopped')
      setCaptureCountdown(null)
      setCaptureUi(diagnosticCapture?.getState() || null)
      liveSession.finalize(orchestrator)
      setLiveSessionSnapshot(liveSession.getSnapshot())
      orchestrator.end()
      if (trackerRef.current === tracker) trackerRef.current = null
      if (adapterRef.current === adapter) adapterRef.current = null
      if (orchestratorRef.current === orchestrator) orchestratorRef.current = null
      if (liveSessionRef.current === liveSession) liveSessionRef.current = null
    }
  }, [cameraState])

  const trackingText = {
    idle: '',
    initializing: ar ? 'جارٍ تهيئة الكاميرا والتتبّع…' : 'Initializing camera tracking…',
    'loading-model': ar ? 'جارٍ تحميل نموذج تتبّع الجسم…' : 'Loading Pose Landmarker model…',
    'waiting-person': ar ? 'بانتظار ظهور شخص داخل الإطار.' : 'Waiting for a person to enter the frame.',
    tracking: ar ? 'يجري تتبّع الجسم' : 'Tracking body',
    partial: ar ? 'التتبّع جزئي — أظهر جسمك كاملًا.' : 'Tracking partial body — show your full body.',
    'tracking-lost': ar ? 'فُقد التتبّع. عد إلى منتصف الإطار.' : 'Tracking lost. Move back into the frame.',
    multiple: ar ? 'يظهر أكثر من شخص. استخدم الكاميرا لشخص واحد فقط.' : 'More than one person detected. Please track one person at a time.',
    error: ar ? 'حدث خطأ في تتبّع الجسم.' : 'Pose tracking error.',
  }
  const liveDiagnostics = liveSessionSnapshot ? describeLiveSessionDiagnostics(liveSessionSnapshot) : null
  const latestProcessedPose = processedPoseRef.current
  const formatAngle = (name) => {
    const value = latestProcessedPose?.jointAngles?.[name]
    return value?.available ? `${value.value.toFixed(1)}° · ${Math.round(value.confidence * 100)}%` : 'Unavailable'
  }

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }} dir={t.dir}>
      <div className="feat-top">
        <Back onClick={back} />
        <div><div className="h1">{t.salahH1}</div><div className="h2">{t.salahH2}</div></div>
        <span className="ar-tag">صلاة</span>
      </div>
      <div className="feat-body">
        <div style={{ position: 'relative', borderRadius: 20, overflow: 'hidden', background: '#05070a', aspectRatio: '3/4', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <video ref={videoRef} playsInline muted autoPlay aria-label={ar ? 'معاينة الكاميرا' : 'Camera preview'} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)', visibility: cameraState === 'active' ? 'visible' : 'hidden' }} />
          <canvas ref={canvasRef} aria-hidden="true" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)', pointerEvents: 'none' }} />
          {cameraState !== 'active' && <div style={{ position: 'relative', textAlign: 'center', padding: 26, color: 'var(--muted)' }}><p style={{ fontSize: 12.5, lineHeight: 1.6, maxWidth: '30ch' }}>{cameraState === 'idle' ? t.poseHint : text[cameraState]}</p></div>}
        </div>
        <p role="status" aria-live="polite" style={{ marginTop: 10, fontSize: 12, color: 'var(--muted)' }}>{text[cameraState] || text.error}</p>
        {cameraState === 'active' && <div aria-live="polite" style={{ marginTop: 4, fontSize: 12, color: poseStatus === 'tracking' ? 'var(--accent)' : 'var(--muted)' }}>
          <p style={{ margin: 0 }}>{trackingText[poseStatus] || trackingText.initializing}{poseSummary && poseSummary.visible > 0 && poseStatus !== 'multiple' && ` · ${ar ? 'الثقة' : 'Confidence'} ${Math.round(poseSummary.confidence * 100)}% · ${poseSummary.visible}/33`}</p>
          {poseStatus === 'error' && <p style={{ margin: '4px 0 0', color: 'var(--coral)', overflowWrap: 'anywhere' }}>{poseError}</p>}
        </div>}
        {(cameraState === 'active' || diagnostics.length > 0 || poseHistory.length > 0) && <details style={{ marginTop: 10, fontSize: 11, color: 'var(--muted)' }}>
          <summary>Pose diagnostics ({diagnostics.length})</summary>
          <div style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 10px', margin: '8px 0' }}>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Diagnostic capture — local only · تسجيل تشخيصي محلي</div>
            <div>Records the recognizer diagnostics already shown here into a local .jsonl file for later review. Nothing is uploaded. لا يُرفع أي شيء لأي خادم.</div>
            {captureCountdown !== null ? <div style={{ marginTop: 6 }}>
              <div>Starting capture in {captureCountdown}… get into position. · يبدأ التسجيل بعد {captureCountdown} ثوانٍ</div>
              <button type="button" onClick={cancelCaptureCountdown} style={{ marginTop: 4 }}>Cancel · إلغاء</button>
            </div> : <>
              {!captureUi?.recording && !captureUi?.hasCapture && <div style={{ marginTop: 6 }}>
                <label>Label (optional) · وصف اختياري
                  <input type="text" value={captureLabel} onChange={(event) => setCaptureLabel(event.target.value)} placeholder="sujud-take-1; camera=side; distance=2m" style={{ width: '100%', marginTop: 2 }} />
                </label>
              </div>}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                <button type="button" onClick={beginCaptureCountdown} disabled={cameraState !== 'active' || Boolean(captureUi?.recording) || Boolean(captureUi?.hasCapture)}>Start capture · بدء التسجيل</button>
                <button type="button" onClick={stopCaptureNow} disabled={!captureUi?.recording}>Stop capture · إيقاف</button>
                <button type="button" onClick={downloadCaptureNow} disabled={!captureUi?.hasCapture}>Download capture · تنزيل</button>
                <button type="button" onClick={discardCaptureNow} disabled={!captureUi?.hasCapture || Boolean(captureUi?.recording)}>Discard · حذف</button>
              </div>
              {captureUi?.recording && <div style={{ marginTop: 6, color: '#d33', fontWeight: 700 }}>● REC — {captureUi.recordCount} records{captureUi.label ? ` · ${captureUi.label}` : ''}{captureUi.serializationErrorCount > 0 ? ` · ${captureUi.serializationErrorCount} serialization errors` : ''}</div>}
              {captureUi?.hasCapture && !captureUi.recording && <div style={{ marginTop: 6 }}>
                Capture stopped ({captureUi.stopReason}) — {captureUi.recordCount} records{captureUi.serializationErrorCount > 0 ? `, ${captureUi.serializationErrorCount} serialization errors` : ''}. {captureDownloaded ? 'Downloaded. You can download again, or discard it when you are done.' : 'Not downloaded yet — download or discard it before starting a new capture. Leaving this screen may discard it.'}
              </div>}
              {captureDownloadFailed && <div style={{ marginTop: 6 }}>Download did not start in this browser. On iPhone, check Files / Downloads or try again.</div>}
              {cameraState !== 'active' && !captureUi?.hasCapture && <div style={{ marginTop: 6 }}>Start the camera first, then start capture.</div>}
            </>}
          </div>
          <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 10px', overflowWrap: 'anywhere' }}>
            <dt>Worker</dt><dd>{lifecycle ? ({ 'not-started': 'Not started', starting: `Starting / initializing (epoch ${lifecycle.epoch}, requested ${lifecycle.requestedDelegate})`, ready: `Ready (epoch ${lifecycle.epoch})`, failed: 'Failed', terminated: 'Terminated' }[lifecycle.worker] || lifecycle.worker) : 'Not started'}</dd>
            <dt>WASM</dt><dd>{lifecycle ? ({ pending: 'Pending', 'url-check': 'Checking loader/binary URLs (HTTP)', 'urls-validated': 'URLs reachable (HTTP 200, not HTML); binary not downloaded yet', loading: 'Downloading/compiling inside delegate initialization (completion not confirmed)', ready: 'Loaded and compiled (delegate initialized)', failed: 'Failed' }[lifecycle.wasm] || lifecycle.wasm) : 'Pending'}</dd>
            <dt>Model</dt><dd>{lifecycle ? ({ pending: 'Pending', fetching: 'Fetching model file', 'bytes-loaded': 'File bytes fetched (not yet given to a delegate)', ready: 'Accepted by the delegate', failed: 'Failed' }[lifecycle.model] || lifecycle.model) : 'Pending'}</dd>
            <dt>Delegate</dt><dd>{lifecycle ? (lifecycle.delegateInit === 'ready' ? lifecycle.activeDelegate : ({ pending: 'Pending', initializing: 'Initializing', failed: 'Failed' }[lifecycle.delegateInit] || lifecycle.delegateInit)) : 'Pending'}</dd>
            <dt>Diagnostics build</dt><dd>{`UI ${POSE_DIAGNOSTICS_BUILD} · worker ${lifecycle?.env?.build || 'no environment probe received yet'}`}</dd>
            <dt>Worker environment</dt><dd>{lifecycle?.env ? `WebGL2 ${String(lifecycle.env.webgl2)} · WebGL ${String(lifecycle.env.webgl)} · OffscreenCanvas ${lifecycle.env.offscreenCanvas} · WASM SIMD ${String(lifecycle.env.wasmSimd)} · instantiateStreaming ${lifecycle.env.instantiateStreaming} · cross-origin isolated ${String(lifecycle.env.crossOriginIsolated)} · cores ${lifecycle.env.hardwareConcurrency ?? '?'}` : 'None'}</dd>
            <dt>Worker user agent</dt><dd>{lifecycle?.env?.userAgent || 'None'}</dd>
            <dt>In-flight MediaPipe call</dt><dd>{lifecycle?.pendingCall ? `${lifecycle.pendingCall.name}${lifecycle.lastHeartbeatDetails?.pendingForMs != null ? ` · pending ${lifecycle.lastHeartbeatDetails.pendingForMs} ms at last heartbeat` : ''}` : 'None'}</dd>
            <dt>Settled MediaPipe calls</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{lifecycle?.calls && Object.keys(lifecycle.calls).length ? Object.entries(lifecycle.calls).map(([name, call]) => `${name}: ${call.outcome} in ${call.durationMs} ms${call.error ? ` (${call.error})` : ''}`).join('\n') : 'None'}</dd>
            <dt>Asset transfer (completed)</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{lifecycle?.throughput && Object.keys(lifecycle.throughput).length ? Object.entries(lifecycle.throughput).map(([name, entry]) => `${name}: ${entry.bytes ?? '?'} B in ${entry.durationMs ?? '?'} ms (${entry.kbPerSec ?? '?'} KB/s)`).join('\n') : 'None'}</dd>
            <dt>Download in progress (last heartbeat)</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{lifecycle?.lastHeartbeatDetails?.downloads?.length ? lifecycle.lastHeartbeatDetails.downloads.map((item) => `${item.name}: ${item.received} / ${item.total ?? 'unknown'} B${item.total ? ` (${Math.round((item.received / item.total) * 100)}%)` : ''}${item.done ? ' · body fully received' : ''}`).join('\n') : 'None'}</dd>
            <dt>Runtime log (fetch / WASM / console)</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{lifecycle?.runtimeLog?.length ? lifecycle.runtimeLog.join('\n') : 'None'}</dd>
            <dt>Last worker stage</dt><dd>{lifecycle?.lastWorkerStage ? `${lifecycle.lastWorkerStage} (+${lifecycle.lastWorkerStageAtMs} ms) · ${lifecycle.heartbeats} heartbeat(s)` : 'None'}</dd>
            <dt>Last sent frame</dt><dd>{lifecycle?.lastSentFrameId != null ? `${lifecycle.lastSentFrameId} (${lifecycle.framesSent} sent)` : 'None'}</dd>
            <dt>Last worker-received frame</dt><dd>{lifecycle?.lastReceivedFrameId != null ? `${lifecycle.lastReceivedFrameId} (${lifecycle.framesReceivedByWorker} received)` : 'None'}</dd>
            <dt>Last completed frame</dt><dd>{lifecycle?.lastCompletedFrameId != null ? `${lifecycle.lastCompletedFrameId} (${lifecycle.framesCompleted} completed)` : 'None'}</dd>
            <dt>Session (Phase 5)</dt><dd>{sessionSnapshot ? `${sessionSnapshot.state} · ${sessionSnapshot.counters.accepted} events · hostSeq ${sessionSnapshot.hostSeq} · log ${sessionSnapshot.logLength} · controls ${sessionSnapshot.counters.controls} · dropped ${sessionSnapshot.counters.droppedOutOfSession}` : 'Not started'}</dd>
            <dt>Timing (last event)</dt><dd>{sessionSnapshot?.lastEvent ? `${sessionSnapshot.lastEvent.tMsSource} · ${sessionSnapshot.lastEvent.timingQuality} · sourceEpoch ${sessionSnapshot.lastEvent.sourceEpoch} · schema violations ${sessionSnapshot.counters.schemaViolation}` : 'None'}</dd>
            <dt>Inference duration</dt><dd>{lifecycle?.lastResult?.durationMs != null ? `${lifecycle.lastResult.durationMs} ms` : 'None'}</dd>
            <dt>Landmarks returned (array size)</dt><dd>{lifecycle?.lastResult?.landmarkCounts?.join(', ') || 'None'}</dd>
            <dt>Landmarks visible (≥ 0.4)</dt><dd>{lifecycle?.lastResult?.visibleLandmarkCounts?.join(', ') || 'None'}</dd>
            <dt>Last error</dt><dd>{lifecycle?.lastError ? `${lifecycle.lastError.stage}: ${lifecycle.lastError.message} (epoch ${lifecycle.lastError.epoch}${lifecycle.lastError.fatal ? ', fatal' : ', recovery: ' + (lifecycle.lastError.recovery || 'none')}; ${lifecycle.lastError.context})` : 'None'}</dd>
          </dl>
          <h4 style={{ margin: '10px 0 4px' }}>Resolver state</h4>
          {liveSessionSnapshot?.integration?.m1 ? <>
            <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 10px', overflowWrap: 'anywhere' }}>
              <dt>Resolver termination</dt><dd>{liveSessionSnapshot.integration.m1.termination}</dd>
              <dt>Resolver integrity</dt><dd>{liveSessionSnapshot.integration.m1.integrity}</dd>
              <dt>Resolver flags</dt><dd>{liveSessionSnapshot.integration.m1.flags.length ? liveSessionSnapshot.integration.m1.flags.join(', ') : 'none'}</dd>
              <dt>Last trusted input index</dt><dd>{liveSessionSnapshot.integration.m1.lastTrustedInputIndex}</dd>
            </dl>
            <p dir="ltr" style={{ margin: '4px 0', textAlign: 'left' }}>-1 means no record has been reconciled yet.</p>
          </> : <p style={{ margin: '4px 0' }}>Resolver state: not available yet</p>}
          <h4 style={{ margin: '10px 0 4px' }}>Landmark processing</h4>
          <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 10px', overflowWrap: 'anywhere' }}>
            <dt>Recognized posture</dt><dd>{recognizedPoseRef.current?.state || 'UNKNOWN'}{recognizedPoseRef.current?.stable ? ' · stable' : ' · confirming'}</dd>
            <dt>Posture confidence</dt><dd>{recognizedPoseRef.current ? `${Math.round(recognizedPoseRef.current.confidence * 100)}% · ${recognizedPoseRef.current.status}` : 'Unavailable'}</dd>
            <dt>Rule evidence</dt><dd>{recognizedPoseRef.current?.reasons?.join(', ') || 'Insufficient evidence'}</dd>
          </dl>
          <details style={{ margin: '10px 0', borderTop: '1px solid var(--line)', paddingTop: 8 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Pose Recognition History ({poseHistory.length}/30)</summary>
            <p style={{ margin: '7px 0', lineHeight: 1.45 }}>Recent recognition summaries only. No camera images or video are stored.</p>
            <button type="button" onClick={() => { poseHistoryRecorderRef.current.clear(); setPoseHistory([]) }} disabled={poseHistory.length === 0} style={{ minHeight: 36, marginBottom: 8 }}>
              Clear History
            </button>
            {poseHistory.length === 0 ? <p style={{ margin: '5px 0' }}>No results recorded yet.</p> :
              <ol aria-label="Recent pose recognition results" style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: 280, overflowY: 'auto', display: 'grid', gap: 7 }}>
                {poseHistory.map((entry, index) => <li key={`${entry.timestamp}-${index}`} style={{ border: '1px solid var(--line)', borderRadius: 10, padding: '8px 10px', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
                  <time dateTime={entry.timestamp} style={{ display: 'block', fontSize: 10.5 }}>{new Date(entry.timestamp).toLocaleString(ar ? 'ar' : 'en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })}</time>
                  <div><strong>Candidate:</strong> {entry.candidatePose} · <strong>Confirmed:</strong> {entry.confirmedPose}</div>
                  <div>{entry.candidatePose !== 'UNKNOWN' ? `${Math.round(entry.confidence * 100)}% candidate score` : 'No pose score'}{entry.decisionConfidence !== null ? ` · ${Math.round(entry.decisionConfidence * 100)}% input confidence` : ''} · {entry.status}{entry.stable ? ` · stable for ${entry.pendingFrames}+ frames (required ${entry.stableFramesRequired ?? '—'})` : entry.pendingFrames !== null ? ` · pending ${entry.pendingFrames}/${entry.stableFramesRequired ?? '—'} frames` : ''}</div>
                  <div>Reason: {entry.recognitionReason}</div>
                  {entry.evidence.length > 0 && <div>Candidate evidence: {entry.evidence.join(', ')}</div>}
                  {entry.rejectionReasons.length > 0 && <div>Rejected: {entry.rejectionReasons.join('; ')}</div>}
                  {entry.measurements && <div style={{ marginTop: 3 }}>
                    Torso: {entry.measurements.torsoInclination.available ? `${entry.measurements.torsoInclination.degrees.toFixed(1)}°` : 'unavailable'} ({entry.measurements.torsoInclination.confidence !== null ? `${Math.round(entry.measurements.torsoInclination.confidence * 100)}%` : 'no confidence'}) · Left knee: {entry.measurements.leftKnee.available ? `${entry.measurements.leftKnee.degrees.toFixed(1)}°` : 'unavailable'} ({entry.measurements.leftKnee.confidence !== null ? `${Math.round(entry.measurements.leftKnee.confidence * 100)}%` : 'no confidence'}) · Right knee: {entry.measurements.rightKnee.available ? `${entry.measurements.rightKnee.degrees.toFixed(1)}°` : 'unavailable'} ({entry.measurements.rightKnee.confidence !== null ? `${Math.round(entry.measurements.rightKnee.confidence * 100)}%` : 'no confidence'})
                  </div>}
                  {entry.criticalLandmarks.some((point) => !point.reliable) && <div>Critical landmarks unavailable: {entry.criticalLandmarks.filter((point) => !point.reliable).map((point) => `${point.name} (${point.reason})`).join(', ')}</div>}
                  <div>Tracking: {entry.trackingStatus} · valid landmarks {entry.validLandmarkCount ?? '—'}/{entry.landmarkCount ?? '—'}{entry.trackingConfidence !== null ? ` · ${Math.round(entry.trackingConfidence * 100)}%` : ''}{entry.timeSincePreviousMs !== null ? ` · ${entry.timeSincePreviousMs >= 0 ? '+' : ''}${entry.timeSincePreviousMs}ms since previous result` : ''}</div>
                </li>)}
              </ol>}
          </details>
          <dl style={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 10px', overflowWrap: 'anywhere' }}>
            <dt>Detected / valid landmarks</dt><dd>{latestProcessedPose ? `${latestProcessedPose.landmarkCount} / ${latestProcessedPose.validLandmarkCount}` : 'None'}</dd>
            <dt>Landmark confidence</dt><dd>{latestProcessedPose ? `${Math.round(latestProcessedPose.confidence * 100)}%` : 'None'}</dd>
            <dt>Left / right elbow</dt><dd>{formatAngle('leftElbow')} / {formatAngle('rightElbow')}</dd>
            <dt>Left / right shoulder</dt><dd>{formatAngle('leftShoulder')} / {formatAngle('rightShoulder')}</dd>
            <dt>Left / right hip</dt><dd>{formatAngle('leftHip')} / {formatAngle('rightHip')}</dd>
            <dt>Left / right knee</dt><dd>{formatAngle('leftKnee')} / {formatAngle('rightKnee')}</dd>
            <dt>Torso inclination</dt><dd>{latestProcessedPose?.torsoInclination?.available ? `${latestProcessedPose.torsoInclination.value.toFixed(1)}° · ${Math.round(latestProcessedPose.torsoInclination.confidence * 100)}%` : 'Unavailable'}</dd>
            <dt>Landmark quality</dt><dd>{latestProcessedPose?.qualityWarnings?.length ? latestProcessedPose.qualityWarnings.join(', ') : latestProcessedPose ? 'No quality warnings' : 'None'}</dd>
            <dt>Smoothing</dt><dd>{latestProcessedPose?.smoothing ? `${latestProcessedPose.smoothing.enabled ? 'On' : 'Off'} · factor ${latestProcessedPose.smoothing.factor.toFixed(2)} · ${latestProcessedPose.smoothing.landmarksApplied} joints / ${latestProcessedPose.smoothing.anglesApplied} angles` : 'Not started'}</dd>
            <dt>Processing duration</dt><dd>{latestProcessedPose ? `${latestProcessedPose.processingDurationMs.toFixed(2)} ms` : 'None'}</dd>
          </dl>
          {import.meta.env.DEV && <label style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '8px 0' }}>
            <input type="checkbox" checked={showAngleOverlay} onChange={(event) => { showAngleOverlayRef.current = event.target.checked; setShowAngleOverlay(event.target.checked) }} />
            Show joint angle overlay (development)
          </label>}
          <ol style={{ maxHeight: 180, overflowY: 'auto', paddingLeft: 24 }}>
            {diagnostics.map((event, index) => <li key={`${event.at}-${event.stage}-${index}`} style={{ margin: '5px 0', overflowWrap: 'anywhere' }}>
              <strong>{event.stage}</strong> <time>{event.at}</time> — {event.message} {Object.keys(event.details || {}).length > 0 && <code>{JSON.stringify(event.details)}</code>}
            </li>)}
          </ol>
        </details>}
        {liveDiagnostics && liveDiagnostics.level !== 'ok' && <section role="alert" style={{ marginTop: 12, border: '1px solid var(--coral)', borderRadius: 12, padding: '10px 12px' }}>
          <h4 style={{ margin: '0 0 6px' }}>{ar ? 'تعذّر تأكيد بعض الإطارات' : 'Some frames could not be confirmed'}</h4>
          <p style={{ margin: '3px 0', fontSize: 13 }}>{liveDiagnostics.level === 'paused'
            ? (ar ? 'توجد إطارات لم يصلها تحليل مطابق. أوقفنا تحديث تسلسل الصلاة بدلًا من تخمين الحركة.' : 'Some frames never received a matching analysis. Prayer-sequence updates are paused rather than guessing the movement.')
            : (ar ? 'كل الإطارات المقبولة محسومة الآن، لكن حدثت مشكلات ربط سابقة.' : 'Every accepted frame is now accounted for, but earlier pairing issues occurred.')}</p>
          <p style={{ margin: '3px 0', fontSize: 12.5 }}>{ar ? 'إطارات غير محسومة: ' : 'Unresolved frames: '}{liveDiagnostics.unresolvedFrameCount} · {ar ? 'نتائج تحليل مفقودة: ' : 'Missing recognition results: '}{liveDiagnostics.missingRecognitionCount} · {ar ? 'محاولات ربط مرفوضة: ' : 'Rejected attach attempts: '}{liveDiagnostics.rejectedAttachCount}</p>
        </section>}
        {liveSessionSnapshot?.integration && <section aria-live="polite" style={{ marginTop: 12, border: '1px solid var(--line)', borderRadius: 12, padding: '10px 12px' }}>
          <h4 style={{ margin: '0 0 6px' }}>{ar ? 'تسلسل الصلاة — مباشر' : 'Prayer sequence — live'}</h4>
          <p style={{ margin: '3px 0', fontSize: 13 }}>
            {liveSessionSnapshot.integration.engine.openCycle
              ? (ar ? `الركعة ${liveSessionSnapshot.integration.engine.openCycle.rakah} — بانتظار: ` : `Rak'ah ${liveSessionSnapshot.integration.engine.openCycle.rakah} — expecting: `) + (ar ? ({ QIYAM: 'القيام', RUKU: 'الركوع', ITIDAL: 'الاعتدال', SUJUD: 'السجود', JALSA: 'الجلوس', SECOND_SUJUD: 'السجود الثاني' }[liveSessionSnapshot.integration.engine.expectedStage] || liveSessionSnapshot.integration.engine.expectedStage) : liveSessionSnapshot.integration.engine.expectedStage)
              : liveSessionSnapshot.integration.engine.sittingPending
                ? (ar ? 'جلوس — بانتظار الحركة التالية' : 'Sitting — waiting for the next movement')
                : (ar ? 'بانتظار بداية ركعة (القيام)' : 'Waiting for a rak\'ah to begin (QIYAM)')}
            {liveDiagnostics?.level === 'paused' && <span>{' '}{ar ? '— آخر حالة مؤكدة، والتحديث متوقف.' : '— last confirmed state; updates are paused.'}</span>}
          </p>
          <p style={{ margin: '3px 0', fontSize: 13 }}>{ar ? 'الركعات المسجلة: ' : 'Recorded rak\'ahs: '}{liveSessionSnapshot.integration.engine.ledger.length} · {ar ? 'متسقة التسلسل: ' : 'sequence-consistent: '}{liveSessionSnapshot.integration.engine.ledger.filter((entry) => entry.status === 'VERIFIED').length}</p>
          <p style={{ margin: '3px 0', fontSize: 12, color: 'var(--muted)' }}>
            {liveSessionSnapshot.finalized
              ? (ar ? 'نتيجة الجلسة (تقييم التسلسل فقط): ' : 'Session result (sequence assessment only): ') + (ar ? ({ COMPLETED: 'مكتمل التسلسل', UNVERIFIED: 'غير مُتحقق من التسلسل', INCOMPLETE: 'غير مكتمل', NOT_EVALUATED: 'غير مُقيَّم' }[liveSessionSnapshot.integration.prayerCompletion] || liveSessionSnapshot.integration.prayerCompletion) : liveSessionSnapshot.integration.prayerCompletion)
              : (ar ? 'الجلسة جارية — تُقيَّم النتيجة عند انتهاء الجلسة.' : 'Session in progress — the result is assessed when the session ends.')}
            {' '}{ar ? '«متسقة التسلسل» تعني أن الحركات المرصودة طابقت قواعد ترتيب المحرك، وليست حكمًا على صحة الصلاة شرعًا. تنبيه: كشف التسليم غير متاح في هذا الإصدار، فلا يمكن تأكيد اكتمال الصلاة.' : '“Sequence-consistent” means the observed movements matched the engine’s ordered sequence rules; it is not a judgment of religious correctness. Note: Tasleem detection is not available in this build, so a completed prayer cannot be confirmed.'}
          </p>
          {liveSessionSnapshot.eventHistory.length > 0 && <details style={{ marginTop: 6, fontSize: 12 }}>
            <summary style={{ cursor: 'pointer' }}>{ar ? 'سجل أحداث الجلسة' : 'Session event history'} ({liveSessionSnapshot.eventHistory.length})</summary>
            <ol style={{ maxHeight: 140, overflowY: 'auto', paddingLeft: 22, margin: '6px 0 0' }}>
              {liveSessionSnapshot.eventHistory.map((entry, index) => <li key={`${entry.type}-${index}`} style={{ margin: '3px 0' }}>{entry.type} — {entry.detail}</li>)}
            </ol>
          </details>}
        </section>}
        <button className="btn block" disabled={cameraState === 'starting'} onClick={cameraState === 'active' ? stop : start}>{cameraState === 'active' ? (ar ? 'إيقاف الكاميرا' : 'Stop camera') : cameraState === 'starting' ? text.starting : t.poseStart}</button>
        <p style={{ fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.6, marginTop: 14 }}>{t.salahNote}</p>
      </div>
    </div>
  )
}
