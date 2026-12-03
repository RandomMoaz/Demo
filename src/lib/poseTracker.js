export const POSE_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 7], [0, 4], [4, 5], [5, 6], [6, 8], [9, 10],
  [11, 12], [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20], [11, 23],
  [12, 24], [23, 24], [23, 25], [25, 27], [27, 29], [29, 31], [27, 31],
  [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
]

export function summarizePoseResult(poses, threshold = 0.4) {
  if (!poses?.length) return { status: 'no-pose', confidence: 0, visible: 0, landmarks: null }
  if (poses.length > 1) return { status: 'multiple', confidence: 0, visible: 0, landmarks: null }
  const landmarks = poses[0]
  const scores = landmarks.map((point) => Number(point?.visibility ?? point?.presence ?? 0)).filter(Number.isFinite)
  const visible = landmarks.filter((point) => point && Number(point.visibility ?? point.presence ?? 0) >= threshold).length
  const confidence = scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : 0
  return { status: visible >= 27 ? 'tracking' : visible >= 8 ? 'partial' : 'no-pose', confidence, visible, landmarks }
}

export function drawPoseSkeleton(canvas, landmarks, { threshold = 0.35, mirrored = true } = {}) {
  const ctx = canvas?.getContext?.('2d')
  if (!ctx) return
  const { width, height } = canvas
  ctx.clearRect(0, 0, width, height)
  if (!landmarks?.length || !width || !height) return
  ctx.save()
  if (mirrored) { ctx.translate(width, 0); ctx.scale(-1, 1) }
  ctx.lineWidth = Math.max(2, width / 240)
  ctx.strokeStyle = '#54d6ba'
  ctx.fillStyle = '#fff'
  for (const [a, b] of POSE_CONNECTIONS) {
    const p = landmarks[a], q = landmarks[b]
    if (!isDrawable(p, threshold) || !isDrawable(q, threshold)) continue
    ctx.beginPath(); ctx.moveTo(p.x * width, p.y * height); ctx.lineTo(q.x * width, q.y * height); ctx.stroke()
  }
  for (const point of landmarks) {
    if (!isDrawable(point, threshold)) continue
    ctx.beginPath(); ctx.arc(point.x * width, point.y * height, Math.max(2.5, width / 160), 0, Math.PI * 2); ctx.fill()
  }
  ctx.restore()
}

function isDrawable(point, threshold) {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y) && Number(point.visibility ?? point.presence ?? 0) >= threshold)
}

function errorText(error) {
  if (error instanceof Error) return `${error.name}: ${error.message}`
  return String(error || 'Unknown error')
}

/** Sends local camera frames to a MediaPipe worker. No frame leaves this device. */
export function createPoseTracker(video, { onStatus = () => {}, onResult = () => {}, onDiagnostic = () => {}, onLifecycle = () => {}, workerFactory, bitmapFactory, initTimeoutMs = 90000, frameTimeoutMs = 10000 } = {}) {
  let worker
  let stopped = false
  let failed = false
  let ready = false
  let inFlight = false
  let recoveryUsed = false
  let workerEpoch = 0
  let frameHandle
  let fallbackRaf
  let lastSentAt = 0
  let lastTimestamp = 0
  let frameId = 0
  // Phase 5: per-frame timing captured at send time so results can be correlated by id.
  // tMs = the RAW rVFC metadata.presentationTime when valid (finite, >= 0), else null —
  // never the callback time, never clamped. `now` is the callback time, recorded
  // separately as callbackTimeMs (null when not finite). mediaTimeMs is the independent
  // metadata.mediaTime in ms when present. workerTimestampMs is the separate
  // strictly-increasing value sent to MediaPipe.
  const frameTimings = new Map()
  let frameCount = 0
  let responseTimer
  let initTimer
  let workerStartedAt = 0
  let inferenceStartedAt = 0
  const useVideoFrameCallback = typeof video?.requestVideoFrameCallback === 'function'
  const base = new URL(import.meta.env.BASE_URL || '/', globalThis.document?.baseURI || 'http://localhost/')
  const makeWorker = workerFactory || (() => new Worker(new URL('../workers/poseLandmarker.worker.js', import.meta.url), { type: 'module' }))
  const makeBitmap = bitmapFactory || ((source) => createImageBitmap(source))

  // Lifecycle state is stored independently of the capped diagnostic event history,
  // so ring-buffer eviction can never make a completed stage look "not started".
  // Frame counters are cumulative across worker epochs; everything else describes the current epoch.
  const life = {
    worker: 'not-started', epoch: 0, requestedDelegate: null, activeDelegate: null,
    // wasm: 'url-check' = HEAD requests in flight; 'urls-validated' = loader/binary answered HTTP 200 (not HTML) and
    // MediaPipe returned their URLs (nothing downloaded yet); 'loading' = the binary is being downloaded and compiled
    // inside createFromOptions (completion not confirmed); 'ready' = a delegate was created, so it was loaded and compiled.
    // model: 'fetching' -> 'bytes-loaded' (fetched, not yet given to a delegate) -> 'ready' (accepted by the delegate).
    wasm: 'pending', model: 'pending', delegateInit: 'pending',
    lastWorkerStage: null, lastWorkerStageAtMs: null, workerMessagesReceived: 0,
    heartbeats: 0, lastHeartbeatAtMs: null, lastHeartbeatDetails: null,
    framesSent: 0, framesReceivedByWorker: 0, framesCompleted: 0,
    lastSentFrameId: null, lastReceivedFrameId: null, lastCompletedFrameId: null,
    lastResult: null, lastError: null, recoveryUsed: false,
    // Worker-reported facts for the current epoch (bounded): environment probe, in-flight MediaPipe call,
    // settled calls with timing/errors, and the last runtime (fetch / WebAssembly / console) observations.
    env: null, pendingCall: null, calls: {}, runtimeLog: [], throughput: {},
  }
  const snapshot = () => ({
    ...life,
    lastHeartbeatDetails: life.lastHeartbeatDetails ? { ...life.lastHeartbeatDetails } : null,
    lastResult: life.lastResult ? { ...life.lastResult } : null,
    lastError: life.lastError ? { ...life.lastError } : null,
    env: life.env ? { ...life.env } : null,
    pendingCall: life.pendingCall ? { ...life.pendingCall } : null,
    calls: Object.fromEntries(Object.entries(life.calls).map(([name, call]) => [name, { ...call }])),
    runtimeLog: [...life.runtimeLog],
    throughput: Object.fromEntries(Object.entries(life.throughput).map(([name, entry]) => [name, { ...entry }])),
  })
  const publishLifecycle = () => { if (!stopped) onLifecycle(snapshot()) }
  const noteError = (stage, error, { fatal = false, recovery = null } = {}) => {
    life.lastError = { stage, message: errorText(error).replace(/^Error: /, ''), epoch: workerEpoch, at: new Date().toISOString(), fatal, recovery, context: stageSummary() }
    life.recoveryUsed = recoveryUsed
  }
  const sinceWorkerStart = () => (workerStartedAt ? Math.round(performance.now() - workerStartedAt) : null)
  const stageSummary = () => {
    if (!life.lastWorkerStage) return 'no message was received from the worker'
    const heartbeat = life.lastHeartbeatAtMs != null ? ` (last at +${life.lastHeartbeatAtMs}ms, now +${sinceWorkerStart()}ms)` : ''
    const pending = life.pendingCall ? `; pending call: ${life.pendingCall.name}` : ''
    return `last worker stage: ${life.lastWorkerStage} (+${life.lastWorkerStageAtMs}ms); ${life.heartbeats} heartbeat(s)${heartbeat}${pending}`
  }
  const RUNTIME_LOG_KEEP = 14
  const pushRuntime = (line) => { life.runtimeLog.push(line); if (life.runtimeLog.length > RUNTIME_LOG_KEEP) life.runtimeLog.shift() }
  const runtimeLine = (stage, at, d = {}) => {
    const name = stage.replace(/^runtime-/, '')
    const bits = [d.url, d.status != null ? `HTTP ${d.status}` : null, d.contentType, d.bytes != null ? `${d.bytes}B` : null, d.durationMs != null ? `${d.durationMs}ms` : null, d.error, d.text].filter(Boolean)
    return `+${at}ms ${name}${bits.length ? ': ' + bits.join(' ') : ''}`.slice(0, 260)
  }
  const applyWorkerStage = (stage, details = {}) => {
    switch (stage) {
      case 'wasm-loading': life.wasm = 'url-check'; break
      case 'wasm-ready': life.wasm = 'urls-validated'; break
      case 'cpu-wasm-ready': if (life.wasm !== 'loading') life.wasm = 'urls-validated'; break
      case 'model': life.model = 'fetching'; break
      case 'model-ready':
        life.model = 'bytes-loaded'
        life.throughput.model = { bytes: details.byteLength ?? null, durationMs: details.modelFetchMs ?? null, kbPerSec: details.kbPerSec ?? null }
        break
      case 'runtime-download-end': life.throughput[details.url] = { bytes: details.bytes ?? null, durationMs: details.durationMs ?? null, kbPerSec: details.kbPerSec ?? null }; break
      case 'gpu-initialization': case 'cpu-initialization':
        life.delegateInit = 'initializing'
        if (life.wasm === 'urls-validated') life.wasm = 'loading'
        break
      case 'env-probe': life.env = details; break
      case 'call-start': life.pendingCall = { name: details.call, startedAtMs: life.lastWorkerStageAtMs }; break
      case 'call-settled':
        life.pendingCall = null
        life.calls[details.call] = { outcome: details.outcome, durationMs: details.durationMs, error: details.error || null }
        break
      case 'gpu-failure': noteError('gpu-failure', details.error || 'GPU delegate initialization failed', { recovery: 'trying CPU delegate inside the worker' }); break
      default: break
    }
  }
  const markInitFailure = (stage) => {
    if (stage === 'delegate-initialization') life.delegateInit = 'failed'
    else if (life.model === 'fetching') life.model = 'failed'
    else if (life.wasm === 'url-check') life.wasm = 'failed'
    else if (stage === 'wasm-initialization') life.wasm = 'failed'
    else if (stage === 'model-initialization' && life.model !== 'bytes-loaded') life.model = 'failed'
    else if (life.delegateInit === 'initializing') life.delegateInit = 'failed'
  }

  const diagnostic = (stage, message, details = {}) => {
    if (stopped) return
    onDiagnostic({ stage, message, details, at: new Date().toISOString() })
  }
  const publish = (state, detail = '') => {
    if (!stopped) onStatus(state, detail)
  }
  const cancelScheduledFrame = () => {
    if (useVideoFrameCallback && frameHandle != null) video.cancelVideoFrameCallback?.(frameHandle)
    if (!useVideoFrameCallback && fallbackRaf != null) cancelAnimationFrame(fallbackRaf)
    frameHandle = null
    fallbackRaf = null
  }
  const fail = (stage, error) => {
    if (stopped || failed) return
    failed = true
    ready = false
    inFlight = false
    clearTimeout(responseTimer)
    clearTimeout(initTimer)
    cancelScheduledFrame()
    const message = errorText(error)
    noteError(stage, error, { fatal: true })
    life.worker = 'failed'
    diagnostic(stage, message, { fatal: true })
    publish('error', `${stage}: ${message}`)
    worker?.terminate()
    diagnostic('worker', 'Worker terminated after an unrecoverable error')
    publishLifecycle()
  }
  const schedule = () => {
    if (stopped || failed || !ready) return
    if (useVideoFrameCallback) frameHandle = video.requestVideoFrameCallback(onFrame)
    else fallbackRaf = requestAnimationFrame((time) => onFrame(time))
  }
  const onFrame = async (now, metadata) => {
    if (stopped || failed) return
    schedule()
    frameCount++
    if (!ready || inFlight) return
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      if (frameCount === 1 || frameCount % 30 === 0) {
        diagnostic('video-frame', 'Waiting for decoded video dimensions/frame', {
          readyState: video?.readyState, videoWidth: video?.videoWidth, videoHeight: video?.videoHeight,
        })
      }
      publish('initializing', 'Waiting for a decoded camera frame')
      return
    }
    // Rate limiting is keyed on a local throttle reference, never directly on the
    // callback time: an invalid `now` (NaN / Infinity) must not corrupt lastSentAt
    // (NaN would silently disable throttling for every later frame; Infinity would
    // block every later frame). When `now` is not finite, performance.now() is the
    // reference - it shares the same time origin, and it is used ONLY for throttling:
    // it never reaches tMs, the frame timings, or the Perception contract.
    const throttleRef = Number.isFinite(now) ? now : performance.now()
    if (throttleRef - lastSentAt < 110) return
    lastSentAt = throttleRef
    inFlight = true
    const id = ++frameId
    let bitmap
    try {
      bitmap = await makeBitmap(video)
      if (stopped || failed) { bitmap?.close?.(); return }
      // Phase 5 Timing Correction: the contract frame time (raw presentationTime) is kept
      // strictly separate from the worker timestamp. presentationTime is validated
      // (finite, >= 0) and NEVER clamped; an invalid or absent value yields tMs = null,
      // so no invalid value can leak into the Perception contract.
      const rawFrameTimeMs = useVideoFrameCallback && metadata && Number.isFinite(metadata.presentationTime) && metadata.presentationTime >= 0
        ? metadata.presentationTime : null
      const mediaTimeMs = metadata && Number.isFinite(metadata.mediaTime) && metadata.mediaTime >= 0 ? metadata.mediaTime * 1000 : null
      // MediaPipe requires strictly increasing timestamps: the worker value is derived from
      // the raw frame time (or the callback time when no frame time exists) and clamped
      // monotonic. If the candidate itself is not finite, the monotonic continuation is
      // used, so an invalid value can never reach MediaPipe.
      const candidate = rawFrameTimeMs ?? now
      const timestamp = Number.isFinite(candidate) ? Math.max(candidate, lastTimestamp + 1) : lastTimestamp + 1
      lastTimestamp = timestamp
      frameTimings.set(id, { tMs: rawFrameTimeMs, mediaTimeMs, source: useVideoFrameCallback ? 'rvfc' : 'raf', workerTimestampMs: timestamp, callbackTimeMs: Number.isFinite(now) ? now : null })
      if (frameTimings.size > 128) frameTimings.delete(frameTimings.keys().next().value)
      diagnostic('frame-transfer', 'Camera frame transferred to pose worker', {
        id, workerTimestampMs: timestamp, rawPresentationTimeMs: rawFrameTimeMs, bitmapWidth: bitmap.width, bitmapHeight: bitmap.height,
        readyState: video.readyState, videoWidth: video.videoWidth, videoHeight: video.videoHeight,
      })
      inferenceStartedAt = performance.now()
      responseTimer = setTimeout(() => {
        const elapsedMs = Math.round(performance.now() - inferenceStartedAt)
        const stage = lastWorkerStage === 'inference-start' ? 'detectForVideo-timeout' : 'worker-frame-timeout'
        const error = new Error(`Frame ${id} timed out after ${elapsedMs}ms; last worker stage: ${lastWorkerStage || 'no worker acknowledgement'}`)
        if (!recoveryUsed) {
          recoveryUsed = true
          noteError(stage, error, { recovery: 'restarting worker with CPU delegate' })
          diagnostic(stage, error.message, { id, elapsedMs, recovery: 'restarting worker with CPU delegate' })
          restartWorker('CPU', stage)
        } else {
          fail(stage, error)
        }
      }, frameTimeoutMs)
      worker.postMessage({ type: 'frame', id, timestamp, bitmap }, [bitmap])
      life.framesSent++
      life.lastSentFrameId = id
      publishLifecycle()
      diagnostic('frame-transfer', 'Frame posted to worker; waiting for worker receipt and inference result', { id, timeoutMs: frameTimeoutMs })
    } catch (error) {
      bitmap?.close?.()
      fail('frame-transfer', error)
    }
  }

  let lastWorkerStage = ''
  publish('initializing')
  diagnostic('video', 'Pose tracker attached to camera video element', {
    readyState: video?.readyState, videoWidth: video?.videoWidth, videoHeight: video?.videoHeight,
    requestVideoFrameCallback: useVideoFrameCallback, devicePixelRatio: globalThis.devicePixelRatio || 1,
  })
  const restartWorker = (delegate, reason = 'initialization') => {
    if (stopped || failed) return
    clearTimeout(responseTimer)
    clearTimeout(initTimer)
    cancelScheduledFrame()
    ready = false
    inFlight = false
    const oldWorker = worker
    worker = null
    oldWorker?.terminate()
    if (oldWorker) life.worker = 'terminated'
    const epoch = ++workerEpoch
    lastWorkerStage = ''
    Object.assign(life, {
      worker: 'starting', epoch, requestedDelegate: delegate, activeDelegate: null,
      wasm: 'pending', model: 'pending', delegateInit: 'pending',
      lastWorkerStage: null, lastWorkerStageAtMs: null, workerMessagesReceived: 0,
      heartbeats: 0, lastHeartbeatAtMs: null, lastHeartbeatDetails: null, recoveryUsed,
      env: null, pendingCall: null, calls: {}, runtimeLog: [], throughput: {},
    })
    try {
      worker = makeWorker()
      const activeWorker = worker
      workerStartedAt = performance.now()
      diagnostic('worker-start', 'Worker instance created', { epoch, delegate, reason, atMs: Math.round(workerStartedAt) })
      publishLifecycle()
      initTimer = setTimeout(() => {
        if (stopped || failed || epoch !== workerEpoch || ready) return
        // Covers the whole handshake: asset checks, model fetch, and delegate initialization
        // (including the WASM download/compile that happens inside createFromOptions).
        const message = `Worker did not initialize within ${initTimeoutMs}ms (delegate: ${delegate}); ${stageSummary()}`
        markInitFailure('worker-init-timeout')
        if (delegate !== 'CPU' && !recoveryUsed) {
          recoveryUsed = true
          noteError('worker-init-timeout', message, { recovery: 'restarting worker with CPU delegate' })
          diagnostic('worker-init-timeout', message, { epoch, recovery: 'restarting worker with CPU delegate' })
          restartWorker('CPU', 'worker-init-timeout')
        } else fail('worker-init-timeout', new Error(message))
      }, initTimeoutMs)
      activeWorker.onmessage = ({ data }) => {
        if (stopped || epoch !== workerEpoch) return
        life.workerMessagesReceived++
        if (data.type === 'diagnostic') {
          if (data.stage === 'init-heartbeat') {
            life.heartbeats++
            life.lastHeartbeatAtMs = data.at ?? null
            life.lastHeartbeatDetails = data.details || null
          } else if (data.stage) {
            lastWorkerStage = data.stage
            life.lastWorkerStage = data.stage
            life.lastWorkerStageAtMs = data.at ?? sinceWorkerStart()
            applyWorkerStage(data.stage, data.details)
            if (/^runtime-|^worker-(uncaught-error|unhandledrejection)$/.test(data.stage)) pushRuntime(runtimeLine(data.stage, data.at ?? sinceWorkerStart(), data.details))
            if (data.stage === 'frame-received') {
              life.framesReceivedByWorker++
              life.lastReceivedFrameId = data.details?.id ?? null
            }
          }
          diagnostic(data.stage, data.message, { ...data.details, workerEpoch: epoch, workerAt: data.at })
          publishLifecycle()
          return
        }
        if (data.type === 'ready') {
          clearTimeout(initTimer)
          ready = true
          lastWorkerStage = 'ready'
          life.worker = 'ready'
          life.delegateInit = 'ready'
          life.wasm = 'ready'
          life.model = 'ready'
          life.activeDelegate = data.delegate || null
          life.lastWorkerStage = 'ready'
          life.lastWorkerStageAtMs = sinceWorkerStart()
          publishLifecycle()
          diagnostic('worker-ready', 'Pose model ready; inference delegate selected', { delegate: data.delegate, epoch, initializationDurationMs: Math.round(performance.now() - workerStartedAt) })
          publish('waiting-person', `Ready (${data.delegate})`)
          schedule()
          return
        }
        if (data.type === 'error') {
          const stage = data.stage || 'model-initialization'
          markInitFailure(stage)
          if (delegate !== 'CPU' && !recoveryUsed) {
            recoveryUsed = true
            noteError(stage, data.message || 'Worker initialization failed', { recovery: 'restarting worker with CPU delegate' })
            diagnostic(stage, data.message || 'Worker initialization failed', { epoch, recovery: 'restarting worker with CPU delegate' })
            restartWorker('CPU', stage)
          } else fail(stage, new Error(data.message || 'Worker reported an unspecified initialization error'))
          return
        }
        if (data.type === 'frame-error') {
          clearTimeout(responseTimer)
          inFlight = false
          lastWorkerStage = 'inference-error'
          noteError('inference-error', data.message || 'detectForVideo failed', { recovery: recoveryUsed ? null : 'restarting worker with CPU delegate' })
          diagnostic('inference-error', data.message || 'detectForVideo failed', { id: data.id, epoch, durationMs: Math.round(performance.now() - inferenceStartedAt) })
          if (!recoveryUsed) {
            recoveryUsed = true
            restartWorker('CPU', 'inference-error')
            return
          }
          fail('inference', new Error(data.message || 'detectForVideo failed'))
          return
        }
        if (data.type === 'result') {
          clearTimeout(responseTimer)
          inFlight = false
          lastWorkerStage = 'result'
          const counts = (data.poses || []).map((pose) => pose.filter((point) => (point.visibility ?? point.presence ?? 0) >= 0.4).length)
          diagnostic('landmarks-received', 'Landmark result received on main thread', {
            id: data.id, poseCount: data.poses?.length || 0, landmarkCounts: (data.poses || []).map((pose) => pose.length),
            visibleLandmarkCounts: counts, frameWidth: data.width, frameHeight: data.height,
            durationMs: data.durationMs ?? Math.round(performance.now() - inferenceStartedAt), epoch,
          })
          life.framesCompleted++
          life.lastCompletedFrameId = data.id ?? null
          life.lastResult = {
            id: data.id ?? null, durationMs: data.durationMs ?? null, poseCount: data.poses?.length || 0,
            landmarkCounts: (data.poses || []).map((pose) => pose.length), visibleLandmarkCounts: counts,
          }
          publishLifecycle()
          const frameTiming = data.id != null ? frameTimings.get(data.id) || null : null
          if (data.id != null) frameTimings.delete(data.id)
          // result.timestamp is the RAW frame time (or null) - never the worker's
          // monotonic timestamp that the worker echoes back in data.timestamp.
          onResult({ ...data, timestamp: frameTiming ? frameTiming.tMs : null, frameTiming })
        }
      }
      activeWorker.onerror = (event) => {
        if (stopped || epoch !== workerEpoch) return
        const error = new Error(event.message || `Worker error at ${event.filename || 'unknown file'}:${event.lineno || 0}`)
        if (delegate !== 'CPU' && !recoveryUsed) { recoveryUsed = true; noteError('worker-runtime', error, { recovery: 'restarting worker with CPU delegate' }); restartWorker('CPU', 'worker-runtime'); return }
        fail('worker-runtime', error)
      }
      activeWorker.onmessageerror = () => {
        if (stopped || epoch !== workerEpoch) return
        if (delegate !== 'CPU' && !recoveryUsed) { recoveryUsed = true; noteError('worker-message', 'Browser could not deserialize a worker message', { recovery: 'restarting worker with CPU delegate' }); restartWorker('CPU', 'worker-message'); return }
        fail('worker-message', new Error('Browser could not deserialize a worker message'))
      }
      publish('loading-model', delegate === 'CPU' ? 'Loading CPU fallback' : 'Loading model')
      diagnostic('worker-init', 'Sending MediaPipe initialization request', {
        wasmPath: new URL('mediapipe/wasm/', base).href,
        modelPath: new URL('models/pose_landmarker_lite.task', base).href, delegate,
      })
      activeWorker.postMessage({ type: 'init', wasmPath: new URL('mediapipe/wasm/', base).href, modelPath: new URL('models/pose_landmarker_lite.task', base).href, delegate })
    } catch (error) {
      if (delegate !== 'CPU' && !recoveryUsed) { recoveryUsed = true; noteError('worker-creation', error, { recovery: 'restarting worker with CPU delegate' }); diagnostic('worker-creation', errorText(error), { recovery: 'restarting worker with CPU delegate' }); restartWorker('CPU', 'worker-creation') }
      else fail('worker-creation', error)
    }
  }

  try {
    restartWorker('AUTO', 'initialization')
  } catch (error) {
    fail('worker-creation', error)
  }

  return {
    stop() {
      if (stopped) return
      diagnostic('lifecycle', 'Pose tracker stopped; in-flight worker will be terminated')
      if (life.worker !== 'failed') life.worker = 'terminated' // keep 'failed' visible: the cause is more useful than the cleanup
      publishLifecycle()
      stopped = true
      ready = false
      clearTimeout(responseTimer)
      clearTimeout(initTimer)
      cancelScheduledFrame()
      worker?.terminate()
    },
    getLifecycle: snapshot,
  }
}
