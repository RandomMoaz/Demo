import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'

let landmarker
let frameCount = 0
let heartbeatTimer
let pendingCall = null
let removeRuntimeHooks = null
// Large downloads MediaPipe makes itself (WASM binary) are observed through a cloned response body,
// purely to report bytes received; the response MediaPipe consumes is never touched.
const observedDownloads = new Map()
const downloadReaders = []
const OBSERVE_MIN_BYTES = 1000000
const workerStartedAt = performance.now()
const HEARTBEAT_MS = 5000
// Lets a screenshot prove which worker code actually ran on a device.
const DIAGNOSTICS_BUILD = 'phase4-init-diagnostics-3'
const RUNTIME_LOG_LIMIT = 30

function emit(stage, message, details = {}) {
  self.postMessage({ type: 'diagnostic', stage, message, details, at: Math.round(performance.now() - workerStartedAt) })
}

function describeError(error) {
  if (error instanceof Error) return `${error.name}: ${error.message}`
  return String(error || 'Unknown error')
}

function resourceSummary() {
  try {
    return (performance.getEntriesByType?.('resource') || []).slice(-8).map((entry) => ({
      name: String(entry.name).split('/').pop().split('?')[0],
      durationMs: Math.round(entry.duration),
      transferSize: entry.transferSize ?? null,
    }))
  } catch { return [] }
}

// While initialization runs, report that the worker thread is alive. A stalled
// network request keeps heartbeats coming; a blocked thread (e.g. a long
// synchronous WASM compile) stops them. Bounded: stops on ready or error.
function startHeartbeat() {
  stopHeartbeat()
  const startedAt = performance.now()
  heartbeatTimer = setInterval(() => {
    emit('init-heartbeat', 'Worker thread is alive and initialization is still running', {
      initElapsedMs: Math.round(performance.now() - startedAt), resources: resourceSummary(),
      pendingCall: pendingCall ? pendingCall.name : null,
      pendingForMs: pendingCall ? Math.round(performance.now() - pendingCall.startedAt) : null,
      downloads: [...observedDownloads.values()].map(({ name, received, total, done }) => ({ name, received, total, done })),
    })
  }, HEARTBEAT_MS)
}
function stopHeartbeat() {
  if (heartbeatTimer != null) clearInterval(heartbeatTimer)
  heartbeatTimer = undefined
}
function finishInitialization() {
  stopHeartbeat()
  pendingCall = null
  for (const reader of downloadReaders.splice(0)) { try { reader.cancel().catch(() => {}) } catch { /* nothing to cancel */ } }
  observedDownloads.clear()
  if (removeRuntimeHooks) { removeRuntimeHooks(); removeRuntimeHooks = null }
}

// Counts bytes of a clone of the response body so a stalled download can be told from slow progress.
function observeDownload(response, url) {
  const name = shortName(url)
  const total = Number(response?.headers?.get?.('content-length')) || null
  const big = /\.(wasm|task)$/i.test(name) || (total != null && total >= OBSERVE_MIN_BYTES)
  if (!big || typeof response?.clone !== 'function') return
  let reader
  try { reader = response.clone().body?.getReader?.() } catch { return }
  if (!reader) return
  const entry = { name, received: 0, total, startedAt: performance.now(), done: false }
  observedDownloads.set(name, entry)
  downloadReaders.push(reader)
  ;(async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        entry.received += value?.byteLength || 0
      }
      entry.done = true
      const durationMs = Math.round(performance.now() - entry.startedAt)
      emit('runtime-download-end', 'MediaPipe asset body fully received', { url: name, bytes: entry.received, total, durationMs, kbPerSec: durationMs ? Math.round(entry.received / 1024 / (durationMs / 1000)) : null })
    } catch (error) {
      if (!entry.done) emit('runtime-download-stopped', 'MediaPipe asset body observation stopped', { url: name, bytes: entry.received, total, error: describeError(error) })
    }
  })()
}

const shortName = (value) => String(value || '').split('?')[0].split('/').pop() || String(value || '')
const clip = (value, length = 240) => String(value ?? '').slice(0, length)

// SIMD probe module: a function returning v128. Validates only on engines with WebAssembly SIMD.
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])

// Facts about the worker's own environment. WebGL in a worker needs OffscreenCanvas; MediaPipe Tasks Vision
// uses it even for the CPU delegate, so a missing context here is a prime suspect on devices that stall.
function probeEnvironment() {
  const probe = {
    build: DIAGNOSTICS_BUILD,
    userAgent: clip(self.navigator?.userAgent, 200),
    crossOriginIsolated: self.crossOriginIsolated ?? null,
    sharedArrayBuffer: typeof SharedArrayBuffer,
    hardwareConcurrency: self.navigator?.hardwareConcurrency ?? null,
    deviceMemoryGb: self.navigator?.deviceMemory ?? null,
    importScripts: typeof importScripts,
    webAssembly: typeof WebAssembly,
    instantiateStreaming: typeof WebAssembly?.instantiateStreaming,
    offscreenCanvas: typeof OffscreenCanvas,
  }
  try { probe.wasmSimd = WebAssembly.validate(SIMD_PROBE) } catch (error) { probe.wasmSimd = `error: ${describeError(error)}` }
  if (typeof OffscreenCanvas === 'function') {
    for (const kind of ['webgl2', 'webgl']) {
      try {
        const canvas = new OffscreenCanvas(1, 1)
        const context = canvas.getContext(kind)
        probe[kind] = Boolean(context)
        context?.getExtension?.('WEBGL_lose_context')?.loseContext?.()
      } catch (error) { probe[kind] = `error: ${describeError(error)}` }
    }
  }
  return probe
}

async function timedCall(name, call) {
  const startedAt = performance.now()
  pendingCall = { name, startedAt }
  emit('call-start', `${name} started`, { call: name })
  try {
    const result = await call()
    emit('call-settled', `${name} resolved`, { call: name, outcome: 'resolved', durationMs: Math.round(performance.now() - startedAt) })
    return result
  } catch (error) {
    emit('call-settled', `${name} rejected`, {
      call: name, outcome: 'rejected', durationMs: Math.round(performance.now() - startedAt),
      error: describeError(error), stack: clip(error?.stack, 400),
    })
    throw error
  } finally {
    pendingCall = null
  }
}

// Observes (never alters) what MediaPipe does internally while createFromOptions runs: network fetches,
// WebAssembly compilation/instantiation and console output. Promises are returned untouched. Removed when
// initialization finishes, and bounded so it cannot flood the diagnostics.
function installRuntimeHooks() {
  const restores = []
  let logged = 0
  const wrap = (owner, name, describe) => {
    const original = owner?.[name]
    if (typeof original !== 'function') return
    owner[name] = function wrapped(...args) {
      const startedAt = performance.now()
      const info = describe(args)
      emit(`runtime-${info.label}-start`, `${info.label} started`, info.details)
      const result = original.apply(this, args)
      if (result && typeof result.then === 'function') {
        result.then(
          (value) => emit(`runtime-${info.label}-end`, `${info.label} finished`, { ...info.details, ...(info.onResolve?.(value) || {}), durationMs: Math.round(performance.now() - startedAt) }),
          (error) => emit(`runtime-${info.label}-error`, `${info.label} failed`, { ...info.details, durationMs: Math.round(performance.now() - startedAt), error: describeError(error) }),
        )
      }
      return result
    }
    restores.push(() => { owner[name] = original })
  }
  try {
    wrap(self, 'fetch', ([input, init]) => ({
      label: 'fetch', details: { url: shortName(typeof input === 'string' ? input : input?.url), method: init?.method || 'GET' },
      onResolve: (response) => {
        if (response?.ok) observeDownload(response, typeof input === 'string' ? input : input?.url)
        return { status: response?.status, contentType: response?.headers?.get?.('content-type') || '', contentLength: response?.headers?.get?.('content-length') || '', contentEncoding: response?.headers?.get?.('content-encoding') || '' }
      },
    }))
    for (const name of ['instantiateStreaming', 'compileStreaming', 'instantiate', 'compile']) {
      wrap(self.WebAssembly, name, ([source]) => ({ label: `wasm-${name}`, details: { bytes: source?.byteLength ?? null } }))
    }
    for (const level of ['warn', 'error']) {
      const original = self.console?.[level]
      if (typeof original !== 'function') continue
      self.console[level] = function wrappedConsole(...args) {
        if (logged < RUNTIME_LOG_LIMIT) { logged++; emit('runtime-console', `console.${level}`, { level, text: clip(args.map((arg) => (arg instanceof Error ? describeError(arg) : String(arg))).join(' ')) }) }
        return original.apply(this, args)
      }
      restores.push(() => { self.console[level] = original })
    }
  } catch (error) {
    emit('runtime-hooks-unavailable', 'Could not install runtime observers', { error: describeError(error) })
  }
  return () => { for (const restore of restores.reverse()) { try { restore() } catch { /* already restored */ } } }
}

async function requireHttp200(url, label, method = 'HEAD') {
  const startedAt = performance.now()
  emit('asset-request', `Requesting ${label}`, { url, method })
  // GET responses (the 5.8MB model) must be cacheable: with 'no-store' every worker restart
  // re-downloaded the whole model, which blew the init timeout on slow links. HEAD checks stay uncached.
  const response = await fetch(url, { method, cache: method === 'GET' ? 'default' : 'no-store' })
  const contentType = response.headers?.get?.('content-type') || ''
  const contentLength = response.headers?.get?.('content-length') || ''
  emit('asset-response', `${label} HTTP ${response.status}`, { url, status: response.status, ok: response.ok, contentType, contentLength, durationMs: Math.round(performance.now() - startedAt) })
  if (!response.ok) throw Object.assign(new Error(`${label} request returned HTTP ${response.status} (${url})`), { stage: 'asset-check' })
  // A 200 HTML page is never a valid WASM/JS/model asset: it is an SPA fallback or a tunnel/proxy interstitial.
  if (/text\/html/i.test(contentType)) throw Object.assign(new Error(`${label} returned HTML instead of an asset (content-type: ${contentType}) (${url})`), { stage: 'asset-check' })
  return response
}

async function initialize({ wasmPath, modelPath, delegate: requestedDelegate = 'AUTO' }) {
  const initializationStartedAt = performance.now()
  startHeartbeat()
  emit('env-probe-start', 'Probing worker environment (WebGL / OffscreenCanvas / SIMD)')
  emit('env-probe', 'Worker environment probe', probeEnvironment())
  emit('wasm-loading', 'Loading MediaPipe WASM fileset', { wasmPath })
  const wasmLoader = new URL('vision_wasm_module_internal.js', wasmPath).href
  const wasmBinary = new URL('vision_wasm_module_internal.wasm', wasmPath).href
  await Promise.all([
    requireHttp200(wasmLoader, 'MediaPipe WASM loader'),
    requireHttp200(wasmBinary, 'MediaPipe WASM binary'),
  ])

  // Start the model download NOW, in parallel with the WASM fileset work below:
  // downloading ~5.8MB serially after the fileset step was a big slice of the slow first init.
  const modelStartedAt = performance.now()
  const modelPromise = requireHttp200(modelPath, 'Pose Landmarker model', 'GET')
    .then(async (response) => new Uint8Array(await response.arrayBuffer()))
  modelPromise.catch(() => {}) // the real await below surfaces any error; this only prevents an unhandled rejection

  let files
  emit('wasm-resolving', 'Resolving MediaPipe fileset paths (no download happens in this step)')
  try {
    files = await timedCall('FilesetResolver.forVisionTasks', () => FilesetResolver.forVisionTasks(wasmPath, true))
  } catch (error) {
    throw Object.assign(new Error(`MediaPipe WASM initialization failed: ${describeError(error)}`), { stage: 'wasm-initialization' })
  }
  emit('wasm-ready', 'MediaPipe WASM fileset resolved', { wasmLoaderPath: files.wasmLoaderPath, wasmBinaryPath: files.wasmBinaryPath, durationMs: Math.round(performance.now() - initializationStartedAt) })

  emit('model', 'Loading pose_landmarker_lite.task')
  const modelAssetBuffer = await modelPromise
  const modelFetchMs = Math.round(performance.now() - modelStartedAt)
  emit('model-ready', 'Pose model bytes loaded', {
    byteLength: modelAssetBuffer.byteLength, durationMs: Math.round(performance.now() - initializationStartedAt),
    modelFetchMs, kbPerSec: modelFetchMs ? Math.round(modelAssetBuffer.byteLength / 1024 / (modelFetchMs / 1000)) : null,
  })

  removeRuntimeHooks = installRuntimeHooks()
  const commonOptions = {
    runningMode: 'VIDEO',
    numPoses: 2,
    minPoseDetectionConfidence: 0.45,
    minPosePresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
    outputPoseSegmentationMasks: false,
  }
  if (requestedDelegate !== 'CPU') emit('gpu-initialization', 'Attempting GPU delegate initialization')
  let gpuFailure = 'GPU initialization was not attempted'
  try {
    if (requestedDelegate === 'CPU') throw Object.assign(new Error('CPU delegate selected by recovery policy'), { skipGpu: true })
    landmarker = await timedCall('PoseLandmarker.createFromOptions(GPU)', () => PoseLandmarker.createFromOptions(files, {
      ...commonOptions,
      baseOptions: { modelAssetBuffer: new Uint8Array(modelAssetBuffer), delegate: 'GPU' },
    }))
    emit('gpu-ready', 'GPU delegate initialized')
    finishInitialization()
    self.postMessage({ type: 'ready', delegate: 'GPU', initializationDurationMs: Math.round(performance.now() - initializationStartedAt) })
    return
  } catch (gpuError) {
    if (gpuError.skipGpu) gpuFailure = 'GPU skipped by recovery policy'
    else gpuFailure = describeError(gpuError)
    if (!gpuError.skipGpu) emit('gpu-failure', 'GPU initialization failed; trying CPU fallback', { error: gpuFailure })
  }

  emit('cpu-initialization', 'Attempting CPU delegate initialization', { reason: gpuFailure })
  try {
    // Recreate the WASM fileset after a failed GPU graph initialization so the
    // CPU fallback gets a clean task runtime in browsers with partial GPU setup.
    emit('cpu-wasm-resolving', 'Resolving MediaPipe fileset paths for CPU fallback')
    const cpuFiles = await timedCall('FilesetResolver.forVisionTasks(CPU)', () => FilesetResolver.forVisionTasks(wasmPath, true))
    emit('cpu-wasm-ready', 'CPU fallback WASM fileset resolved', { wasmLoaderPath: cpuFiles.wasmLoaderPath, wasmBinaryPath: cpuFiles.wasmBinaryPath })
    landmarker = await timedCall('PoseLandmarker.createFromOptions(CPU)', () => PoseLandmarker.createFromOptions(cpuFiles, {
      ...commonOptions,
      baseOptions: { modelAssetBuffer: new Uint8Array(modelAssetBuffer), delegate: 'CPU' },
    }))
    emit('cpu-ready', 'CPU fallback initialized')
    finishInitialization()
    self.postMessage({ type: 'ready', delegate: 'CPU', initializationDurationMs: Math.round(performance.now() - initializationStartedAt) })
  } catch (cpuError) {
    const message = `GPU failed: ${gpuFailure}; CPU failed: ${describeError(cpuError)}`
    try { landmarker?.close?.() } catch { /* no live task to close */ }
    landmarker = undefined
    finishInitialization()
    self.postMessage({ type: 'error', stage: 'delegate-initialization', message })
  }
}

function detectFrame({ bitmap, id, timestamp }) {
  const startedAt = performance.now()
  frameCount++
  emit('frame-received', 'Pose worker received transferred camera frame', {
    id, timestampMs: timestamp, width: bitmap.width, height: bitmap.height, frameCount,
  })
  try {
    if (!landmarker) throw new Error('Pose Landmarker is not initialized')
    emit('inference-start', 'Calling PoseLandmarker.detectForVideo', { id, timestampMs: timestamp })
    const result = landmarker.detectForVideo(bitmap, timestamp)
    const poses = (result.landmarks || []).map((landmarks) => landmarks.map((point) => ({
      x: point.x, y: point.y, z: point.z,
      visibility: point.visibility ?? point.presence ?? 0,
      presence: point.presence ?? point.visibility ?? 0,
    })))
    const visibleCounts = poses.map((pose) => pose.filter((point) => point.visibility >= 0.4).length)
    const durationMs = Math.round((performance.now() - startedAt) * 10) / 10
    emit('inference-complete', 'detectForVideo completed', {
      id, durationMs, poseCount: poses.length, landmarkCounts: poses.map((pose) => pose.length), visibleCounts,
    })
    self.postMessage({ type: 'result', id, timestamp, poses, width: bitmap.width, height: bitmap.height, durationMs })
  } catch (error) {
    const message = describeError(error)
    emit('inference-error', message, { id })
    self.postMessage({ type: 'frame-error', id, message })
  } finally {
    bitmap.close()
  }
}

self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    emit('init-received', 'Initialization message received', { requestedDelegate: data.delegate || 'AUTO' })
    initialize(data).catch((error) => {
      finishInitialization()
      self.postMessage({ type: 'error', stage: error.stage || 'model-initialization', message: describeError(error) })
    })
    return
  }
  if (data.type === 'frame') detectFrame(data)
}

// Errors that no await in this file would ever see (e.g. thrown inside MediaPipe/Emscripten callbacks).
self.addEventListener?.('unhandledrejection', (event) => emit('worker-unhandledrejection', describeError(event.reason), { error: describeError(event.reason) }))
self.addEventListener?.('error', (event) => emit('worker-uncaught-error', clip(event.message), { message: clip(event.message), filename: shortName(event.filename), line: event.lineno ?? null }))
