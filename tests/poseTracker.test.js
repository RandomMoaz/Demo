import { describe, expect, it, vi } from 'vitest'
import { createPoseTracker, drawPoseSkeleton, summarizePoseResult } from '../src/lib/poseTracker.js'

const points = (visibility = 0.9) => Array.from({ length: 33 }, (_, index) => ({ x: index / 33, y: index / 33, z: 0, visibility, presence: visibility }))

describe('real pose result handling', () => {
  it('keeps empty and multi-person results unclassified', () => {
    expect(summarizePoseResult([])).toMatchObject({ status: 'no-pose', confidence: 0, landmarks: null })
    expect(summarizePoseResult([points(), points()])).toMatchObject({ status: 'multiple', landmarks: null })
  })

  it('reports complete, partial, and insufficient visibility with confidence', () => {
    expect(summarizePoseResult([points()])).toMatchObject({ status: 'tracking', visible: 33 }); expect(summarizePoseResult([points()]).confidence).toBeCloseTo(0.9)
    const partial = points(0.1); partial[0].visibility = 0.9; partial[1].visibility = 0.9; partial[2].visibility = 0.9; partial[3].visibility = 0.9; partial[4].visibility = 0.9; partial[5].visibility = 0.9; partial[6].visibility = 0.9; partial[7].visibility = 0.9; partial[8].visibility = 0.9
    expect(summarizePoseResult([partial])).toMatchObject({ status: 'partial', visible: 9 })
    expect(summarizePoseResult([points(0.1)])).toMatchObject({ status: 'no-pose', visible: 0 })
  })

  it('draws only sufficiently visible real landmarks and clears previous strokes', () => {
    const ctx = { clearRect: vi.fn(), save: vi.fn(), translate: vi.fn(), scale: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(), restore: vi.fn() }
    const canvas = { width: 640, height: 480, getContext: () => ctx }
    const pose = points()
    pose[0].visibility = 0.1
    drawPoseSkeleton(canvas, pose)
    expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 640, 480)
    expect(ctx.stroke).toHaveBeenCalled()
    expect(ctx.fill).toHaveBeenCalledTimes(32)
    expect(ctx.scale).toHaveBeenCalledWith(-1, 1)
  })
})

describe('pose tracker worker lifecycle', () => {
  it('loads the on-device model, transfers camera frames, reports results, and terminates on stop', async () => {
    const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null }
    let videoFrame
    const video = {
      readyState: 2,
      videoWidth: 640,
      videoHeight: 480,
      requestVideoFrameCallback: vi.fn((callback) => { videoFrame = callback; return 11 }),
      cancelVideoFrameCallback: vi.fn(),
    }
    const bitmap = { width: 640, height: 480, close: vi.fn() }
    const onResult = vi.fn(), onStatus = vi.fn()
    const tracker = createPoseTracker(video, {
      workerFactory: () => worker,
      bitmapFactory: vi.fn().mockResolvedValue(bitmap),
      onResult, onStatus,
    })
    expect(worker.postMessage.mock.calls[0][0]).toMatchObject({ type: 'init', modelPath: expect.stringContaining('pose_landmarker_lite.task'), wasmPath: expect.stringContaining('/mediapipe/wasm/') })
    worker.onmessage({ data: { type: 'ready' } })
    await videoFrame(200, { mediaTime: 0.2 })
    expect(worker.postMessage).toHaveBeenLastCalledWith({ type: 'frame', id: 1, timestamp: 200, bitmap }, [bitmap])
    worker.onmessage({ data: { type: 'result', id: 1, poses: [points()], width: 640, height: 480 } })
    expect(onResult).toHaveBeenCalledOnce()
    expect(onStatus).toHaveBeenCalledWith('initializing', '')
    expect(onStatus).toHaveBeenCalledWith('loading-model', 'Loading model')
    expect(onStatus).toHaveBeenCalledWith('waiting-person', 'Ready (undefined)')
    expect(onResult.mock.calls[0][0].poses[0]).toHaveLength(33)
    tracker.stop()
    expect(video.cancelVideoFrameCallback).toHaveBeenCalledWith(11)
    expect(worker.terminate).toHaveBeenCalledOnce()
    worker.onmessage({ data: { type: 'result', id: 2, poses: [], width: 640, height: 480 } })
    expect(onResult).toHaveBeenCalledOnce()
  })

  it('uses one monotonic clock for MediaPipe video timestamps', async () => {
    const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null }
    let videoFrame
    const video = { readyState: 2, videoWidth: 640, videoHeight: 480, requestVideoFrameCallback: (callback) => { videoFrame = callback; return 1 }, cancelVideoFrameCallback: vi.fn() }
    const bitmap = { width: 640, height: 480, close: vi.fn() }
    createPoseTracker(video, { workerFactory: () => worker, bitmapFactory: async () => bitmap })
    worker.onmessage({ data: { type: 'ready', delegate: 'CPU' } })
    await videoFrame(5000, { mediaTime: 0 })
    expect(worker.postMessage.mock.calls.at(-1)[0].timestamp).toBe(5000)
    worker.onmessage({ data: { type: 'result', id: 1, poses: [], width: 640, height: 480 } })
    await videoFrame(5110, { mediaTime: 0.11 })
    expect(worker.postMessage.mock.calls.at(-1)[0].timestamp).toBe(5110)
  })

  it('surfaces the exact worker/model error and terminates the failed worker', () => {
    const workers = []
    const makeWorker = () => { const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null }; workers.push(worker); return worker }
    const onStatus = vi.fn(), onDiagnostic = vi.fn()
    createPoseTracker({ requestVideoFrameCallback: vi.fn(), cancelVideoFrameCallback: vi.fn() }, { workerFactory: makeWorker, onStatus, onDiagnostic })
    workers[0].onmessage({ data: { type: 'error', stage: 'asset-check', message: 'Pose Landmarker model request returned HTTP 404' } })
    workers[1].onmessage({ data: { type: 'error', stage: 'asset-check', message: 'Pose Landmarker model request returned HTTP 404' } })
    expect(onStatus).toHaveBeenLastCalledWith('error', 'asset-check: Error: Pose Landmarker model request returned HTTP 404')
    expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ stage: 'asset-check', message: 'Error: Pose Landmarker model request returned HTTP 404', details: expect.objectContaining({ fatal: true }) }))
    expect(workers[0].terminate).toHaveBeenCalledOnce()
    expect(workers[1].terminate).toHaveBeenCalledOnce()
  })

  it('reports frame transfer failures with their real error text', async () => {
    const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null }
    let videoFrame
    const video = { readyState: 2, videoWidth: 640, videoHeight: 480, requestVideoFrameCallback: (callback) => { videoFrame = callback; return 1 }, cancelVideoFrameCallback: vi.fn() }
    const onStatus = vi.fn()
    createPoseTracker(video, { workerFactory: () => worker, bitmapFactory: async () => { throw new Error('ImageBitmap decode failed') }, onStatus })
    worker.onmessage({ data: { type: 'ready', delegate: 'CPU' } })
    await videoFrame(200, { mediaTime: 0.1 })
    expect(onStatus).toHaveBeenLastCalledWith('error', 'frame-transfer: Error: ImageBitmap decode failed')
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('recovers from a frame timeout using one fresh CPU worker without duplicating frame processing', async () => {
    vi.useFakeTimers()
    const workers = []
    const makeWorker = () => { const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null }; workers.push(worker); return worker }
    let videoFrame
    const video = { readyState: 2, videoWidth: 640, videoHeight: 480, requestVideoFrameCallback: (callback) => { videoFrame = callback; return 1 }, cancelVideoFrameCallback: vi.fn() }
    const bitmaps = [0, 1].map(() => ({ width: 640, height: 480, close: vi.fn() }))
    const onDiagnostic = vi.fn(), onResult = vi.fn()
    const tracker = createPoseTracker(video, { workerFactory: makeWorker, bitmapFactory: vi.fn().mockImplementation(() => Promise.resolve(bitmaps.shift())), onDiagnostic, onResult, initTimeoutMs: 1000, frameTimeoutMs: 50 })
    workers[0].onmessage({ data: { type: 'ready', delegate: 'GPU' } })
    await videoFrame(200, { mediaTime: 0.2 })
    expect(workers[0].postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'frame', id: 1 }), expect.any(Array))
    workers[0].onmessage({ data: { type: 'diagnostic', stage: 'frame-received', message: 'received' } })
    workers[0].onmessage({ data: { type: 'diagnostic', stage: 'inference-start', message: 'detect started' } })
    await vi.advanceTimersByTimeAsync(50)
    expect(workers[0].terminate).toHaveBeenCalledOnce()
    expect(workers).toHaveLength(2)
    expect(workers[1].postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'init', delegate: 'CPU' }))
    workers[1].onmessage({ data: { type: 'ready', delegate: 'CPU' } })
    await videoFrame(400, { mediaTime: 0.4 })
    const points = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }))
    workers[1].onmessage({ data: { type: 'result', id: 2, poses: [points], width: 640, height: 480, durationMs: 14 } })
    expect(onResult).toHaveBeenCalledOnce()
    expect(onDiagnostic).toHaveBeenCalledWith(expect.objectContaining({ stage: 'detectForVideo-timeout', details: expect.objectContaining({ recovery: 'restarting worker with CPU delegate' }) }))
    expect(workers[1].postMessage.mock.calls.filter(([message]) => message.type === 'frame')).toHaveLength(1)
    tracker.stop()
    vi.useRealTimers()
  })

  it('times out model initialization and retries exactly once with CPU', async () => {
    vi.useFakeTimers()
    const workers = []
    const tracker = createPoseTracker({}, { workerFactory: () => { const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null }; workers.push(worker); return worker }, initTimeoutMs: 25 })
    await vi.advanceTimersByTimeAsync(25)
    expect(workers).toHaveLength(2)
    expect(workers[1].postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'init', delegate: 'CPU' }))
    await vi.advanceTimersByTimeAsync(25)
    expect(workers[1].terminate).toHaveBeenCalledOnce()
    tracker.stop()
    vi.useRealTimers()
  })

  it('recovers once from worker startup errors and then reports CPU failure clearly', () => {
    const workers = []
    const onStatus = vi.fn()
    const tracker = createPoseTracker({}, { workerFactory: () => { const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null }; workers.push(worker); return worker }, onStatus })
    workers[0].onerror({ message: 'module parse failed' })
    expect(workers[0].terminate).toHaveBeenCalledOnce()
    workers[1].onerror({ message: 'worker unavailable' })
    expect(onStatus).toHaveBeenLastCalledWith('error', 'worker-runtime: Error: worker unavailable')
    expect(workers[1].terminate).toHaveBeenCalledOnce()
    tracker.stop()
  })
})

describe('pose tracker lifecycle state (independent of the event history)', () => {
  const idleVideo = () => ({ readyState: 0, videoWidth: 0, videoHeight: 0, requestVideoFrameCallback: vi.fn(() => 1), cancelVideoFrameCallback: vi.fn() })
  const makeWorkers = () => {
    const workers = []
    const factory = () => { const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null }; workers.push(worker); return worker }
    return { workers, factory }
  }
  const stage = (worker, name, details = {}, at = 10) => worker.onmessage({ data: { type: 'diagnostic', stage: name, message: name, details, at } })

  it('tracks worker, WASM, model and delegate stages and keeps them after the event stream moves on', () => {
    const { workers, factory } = makeWorkers()
    const states = []
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory, onLifecycle: (state) => states.push(state) })
    expect(tracker.getLifecycle()).toMatchObject({ worker: 'starting', epoch: 1, requestedDelegate: 'AUTO', wasm: 'pending', model: 'pending', delegateInit: 'pending' })
    stage(workers[0], 'wasm-loading'); expect(tracker.getLifecycle().wasm).toBe('url-check')
    stage(workers[0], 'wasm-ready'); expect(tracker.getLifecycle().wasm).toBe('urls-validated')
    stage(workers[0], 'model'); expect(tracker.getLifecycle().model).toBe('fetching')
    stage(workers[0], 'model-ready'); expect(tracker.getLifecycle().model).toBe('bytes-loaded')
    stage(workers[0], 'gpu-initialization')
    // URL validation is finished, but the binary is only downloaded/compiled inside createFromOptions: not "ready" yet
    expect(tracker.getLifecycle()).toMatchObject({ delegateInit: 'initializing', worker: 'starting', lastWorkerStage: 'gpu-initialization', wasm: 'loading', model: 'bytes-loaded' })
    workers[0].onmessage({ data: { type: 'ready', delegate: 'GPU' } })
    expect(tracker.getLifecycle()).toMatchObject({ worker: 'ready', delegateInit: 'ready', activeDelegate: 'GPU', wasm: 'ready', model: 'ready' })
    expect(states.at(-1).worker).toBe('ready')
    tracker.stop()
    expect(tracker.getLifecycle().worker).toBe('terminated')
  })

  it('does not forget initialization after hundreds of later diagnostic events', () => {
    const { workers, factory } = makeWorkers()
    const events = []
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory, onDiagnostic: (event) => { events.push(event); if (events.length > 40) events.shift() } })
    stage(workers[0], 'wasm-ready'); stage(workers[0], 'model-ready'); stage(workers[0], 'cpu-initialization')
    workers[0].onmessage({ data: { type: 'ready', delegate: 'CPU' } })
    for (let index = 0; index < 300; index++) stage(workers[0], 'inference-complete', { id: index })
    expect(events.some((event) => event.stage === 'worker-ready')).toBe(false) // the capped history evicted it...
    expect(tracker.getLifecycle()).toMatchObject({ worker: 'ready', wasm: 'ready', model: 'ready', activeDelegate: 'CPU' }) // ...the lifecycle did not
    tracker.stop()
  })

  it('counts frames sent, received by the worker and completed separately', async () => {
    const { workers, factory } = makeWorkers()
    let videoFrame
    const video = { readyState: 2, videoWidth: 640, videoHeight: 480, requestVideoFrameCallback: vi.fn((cb) => { videoFrame = cb; return 1 }), cancelVideoFrameCallback: vi.fn() }
    const bitmap = () => ({ width: 640, height: 480, close: vi.fn() })
    const tracker = createPoseTracker(video, { workerFactory: factory, bitmapFactory: vi.fn(async () => bitmap()) })
    workers[0].onmessage({ data: { type: 'ready', delegate: 'GPU' } })
    await videoFrame(200)
    expect(tracker.getLifecycle()).toMatchObject({ framesSent: 1, framesReceivedByWorker: 0, framesCompleted: 0, lastSentFrameId: 1 })
    stage(workers[0], 'frame-received', { id: 1 })
    expect(tracker.getLifecycle()).toMatchObject({ framesSent: 1, framesReceivedByWorker: 1, framesCompleted: 0, lastReceivedFrameId: 1 })
    workers[0].onmessage({ data: { type: 'result', id: 1, poses: [points()], width: 640, height: 480, durationMs: 57 } })
    expect(tracker.getLifecycle()).toMatchObject({
      framesCompleted: 1, lastCompletedFrameId: 1,
      lastResult: { id: 1, durationMs: 57, poseCount: 1, landmarkCounts: [33], visibleLandmarkCounts: [33] },
    })
    tracker.stop()
  })

  it('retains the last error with stage, message and worker context across a recovery restart', async () => {
    vi.useFakeTimers()
    const { workers, factory } = makeWorkers()
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory, initTimeoutMs: 25 })
    stage(workers[0], 'model-ready', {}, 1234)
    stage(workers[0], 'init-heartbeat', { initElapsedMs: 5000 }, 5000)
    stage(workers[0], 'gpu-initialization', {}, 1300)
    await vi.advanceTimersByTimeAsync(25)
    expect(workers).toHaveLength(2)
    const life = tracker.getLifecycle()
    expect(life).toMatchObject({ worker: 'starting', epoch: 2, requestedDelegate: 'CPU', wasm: 'pending', model: 'pending', recoveryUsed: true })
    expect(life.lastError).toMatchObject({
      stage: 'worker-init-timeout', epoch: 1, fatal: false, recovery: 'restarting worker with CPU delegate',
      message: expect.stringContaining('last worker stage: gpu-initialization'),
      context: expect.stringContaining('1 heartbeat'),
    })
    await vi.advanceTimersByTimeAsync(25)
    expect(tracker.getLifecycle()).toMatchObject({ worker: 'failed', lastError: { stage: 'worker-init-timeout', fatal: true, epoch: 2 } })
    expect(tracker.getLifecycle().lastError.message).toContain('no message was received from the worker')
    tracker.stop()
    vi.useRealTimers()
  })

  it('marks the model or delegate as failed from the worker error stage', () => {
    const { workers, factory } = makeWorkers()
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory })
    stage(workers[0], 'model')
    workers[0].onmessage({ data: { type: 'error', stage: 'asset-check', message: 'Pose Landmarker model request returned HTTP 404' } })
    expect(tracker.getLifecycle()).toMatchObject({ epoch: 2, requestedDelegate: 'CPU' }) // one CPU recovery
    expect(tracker.getLifecycle().lastError).toMatchObject({ stage: 'asset-check', message: expect.stringContaining('HTTP 404') })
    stage(workers[1], 'cpu-initialization')
    workers[1].onmessage({ data: { type: 'error', stage: 'delegate-initialization', message: 'GPU failed: x; CPU failed: y' } })
    expect(tracker.getLifecycle()).toMatchObject({ worker: 'failed', delegateInit: 'failed', lastError: { stage: 'delegate-initialization', fatal: true } })
    tracker.stop()
  })

  it('ignores a late ready message from an obsolete worker epoch and leaves no duplicate worker', async () => {
    vi.useFakeTimers()
    const { workers, factory } = makeWorkers()
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory, initTimeoutMs: 25 })
    await vi.advanceTimersByTimeAsync(25)
    expect(workers).toHaveLength(2)
    expect(workers[0].terminate).toHaveBeenCalledOnce()
    workers[0].onmessage({ data: { type: 'ready', delegate: 'GPU' } }) // late, from epoch 1
    stage(workers[0], 'wasm-ready')
    expect(tracker.getLifecycle()).toMatchObject({ worker: 'starting', epoch: 2, activeDelegate: null, wasm: 'pending' })
    workers[1].onmessage({ data: { type: 'ready', delegate: 'CPU' } })
    expect(tracker.getLifecycle()).toMatchObject({ worker: 'ready', activeDelegate: 'CPU' })
    await vi.advanceTimersByTimeAsync(100) // the epoch-2 init timer was cleared by ready
    expect(workers).toHaveLength(2)
    expect(workers[1].terminate).not.toHaveBeenCalled()
    tracker.stop()
    expect(workers[1].terminate).toHaveBeenCalledOnce()
    vi.useRealTimers()
  })

  it('does not let heartbeats overwrite the last real worker stage', () => {
    const { workers, factory } = makeWorkers()
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory })
    stage(workers[0], 'cpu-initialization', {}, 900)
    stage(workers[0], 'init-heartbeat', { initElapsedMs: 5000, resources: [] }, 5000)
    expect(tracker.getLifecycle()).toMatchObject({ lastWorkerStage: 'cpu-initialization', heartbeats: 1, lastHeartbeatAtMs: 5000, workerMessagesReceived: 2 })
    tracker.stop()
  })

  it('timing out during delegate initialization leaves WASM "loading" (unconfirmed), not "ready" or "failed"', async () => {
    vi.useFakeTimers()
    const { workers, factory } = makeWorkers()
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory, initTimeoutMs: 25, ...{} })
    stage(workers[0], 'wasm-loading'); stage(workers[0], 'wasm-ready'); stage(workers[0], 'model-ready'); stage(workers[0], 'gpu-initialization')
    await vi.advanceTimersByTimeAsync(25) // restart with CPU
    stage(workers[1], 'wasm-loading'); stage(workers[1], 'wasm-ready'); stage(workers[1], 'model-ready'); stage(workers[1], 'cpu-initialization')
    await vi.advanceTimersByTimeAsync(25) // CPU epoch also times out: fatal
    expect(tracker.getLifecycle()).toMatchObject({ worker: 'failed', wasm: 'loading', delegateInit: 'failed', model: 'bytes-loaded' })
    expect(tracker.getLifecycle().lastError).toMatchObject({ stage: 'worker-init-timeout', fatal: true, context: expect.stringContaining('cpu-initialization') })
    tracker.stop()
    expect(tracker.getLifecycle().worker).toBe('failed') // stop() does not hide the failure
    vi.useRealTimers()
  })

  it('marks WASM failed when the URL check fails before any delegate work', () => {
    const { workers, factory } = makeWorkers()
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory })
    stage(workers[0], 'wasm-loading')
    workers[0].onmessage({ data: { type: 'error', stage: 'asset-check', message: 'MediaPipe WASM loader request returned HTTP 404' } })
    // recovery restarted a CPU worker; the failure of epoch 1 is retained in lastError
    expect(tracker.getLifecycle()).toMatchObject({ epoch: 2, wasm: 'pending' })
    stage(workers[1], 'wasm-loading')
    workers[1].onmessage({ data: { type: 'error', stage: 'asset-check', message: 'MediaPipe WASM loader request returned HTTP 404' } })
    expect(tracker.getLifecycle()).toMatchObject({ worker: 'failed', wasm: 'failed', delegateInit: 'pending' })
    tracker.stop()
  })

  it('records the worker environment probe, the in-flight call and settled calls with timing', () => {
    const { workers, factory } = makeWorkers()
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory })
    stage(workers[0], 'env-probe', { build: 'b', webgl2: false, webgl: true, userAgent: 'UA' }, 5)
    stage(workers[0], 'call-start', { call: 'PoseLandmarker.createFromOptions(GPU)' }, 200)
    expect(tracker.getLifecycle()).toMatchObject({ env: { webgl2: false, userAgent: 'UA' }, pendingCall: { name: 'PoseLandmarker.createFromOptions(GPU)' } })
    stage(workers[0], 'call-settled', { call: 'PoseLandmarker.createFromOptions(GPU)', outcome: 'rejected', durationMs: 90, error: 'Error: no GL' }, 290)
    expect(tracker.getLifecycle()).toMatchObject({ pendingCall: null, calls: { 'PoseLandmarker.createFromOptions(GPU)': { outcome: 'rejected', durationMs: 90, error: 'Error: no GL' } } })
    tracker.stop()
  })

  it('keeps a bounded runtime log and clears worker-reported facts for the next epoch', async () => {
    vi.useFakeTimers()
    const { workers, factory } = makeWorkers()
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory, initTimeoutMs: 25 })
    for (let index = 0; index < 40; index++) stage(workers[0], 'runtime-console', { level: 'warn', text: `line ${index}` }, index)
    stage(workers[0], 'worker-uncaught-error', { message: 'boom' }, 41)
    const log = tracker.getLifecycle().runtimeLog
    expect(log).toHaveLength(14)
    expect(log.at(-1)).toContain('worker-uncaught-error')
    expect(log[0]).toContain('line 27')
    stage(workers[0], 'env-probe', { webgl2: true }, 1)
    await vi.advanceTimersByTimeAsync(25) // epoch 2
    expect(tracker.getLifecycle()).toMatchObject({ epoch: 2, env: null, pendingCall: null, calls: {}, runtimeLog: [] })
    tracker.stop()
    vi.useRealTimers()
  })

  it('timeout context says whether the worker thread was still alive and which call was pending', async () => {
    vi.useFakeTimers()
    const { workers, factory } = makeWorkers()
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory, initTimeoutMs: 25 })
    stage(workers[0], 'model-ready', {}, 10)
    stage(workers[0], 'call-start', { call: 'PoseLandmarker.createFromOptions(GPU)' }, 11)
    stage(workers[0], 'runtime-fetch-end', { url: 'vision_wasm_module_internal.wasm', status: 200 }, 12)
    stage(workers[0], 'init-heartbeat', { initElapsedMs: 5000, pendingCall: 'PoseLandmarker.createFromOptions(GPU)', pendingForMs: 4990 }, 5000)
    await vi.advanceTimersByTimeAsync(25)
    const { lastError } = tracker.getLifecycle()
    expect(lastError.message).toContain('last worker stage: runtime-fetch-end')
    expect(lastError.message).toContain('1 heartbeat(s) (last at +5000ms')
    expect(lastError.message).toContain('pending call: PoseLandmarker.createFromOptions(GPU)')
    tracker.stop()
    vi.useRealTimers()
  })

  it('keeps per-epoch asset throughput from the worker and clears it on restart', async () => {
    vi.useFakeTimers()
    const { workers, factory } = makeWorkers()
    const tracker = createPoseTracker(idleVideo(), { workerFactory: factory, initTimeoutMs: 25 })
    stage(workers[0], 'model-ready', { byteLength: 5777746, modelFetchMs: 11400, kbPerSec: 495 })
    stage(workers[0], 'runtime-download-end', { url: 'vision_wasm_module_internal.wasm', bytes: 14603372, durationMs: 28000, kbPerSec: 509 })
    expect(tracker.getLifecycle().throughput).toEqual({
      model: { bytes: 5777746, durationMs: 11400, kbPerSec: 495 },
      'vision_wasm_module_internal.wasm': { bytes: 14603372, durationMs: 28000, kbPerSec: 509 },
    })
    await vi.advanceTimersByTimeAsync(25)
    expect(tracker.getLifecycle()).toMatchObject({ epoch: 2, throughput: {} })
    tracker.stop()
    vi.useRealTimers()
  })
})

describe('phase 5 timing correction (raw presentationTime vs worker timestamp)', () => {
  function rig() {
    const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null }
    let videoFrame
    const video = {
      readyState: 2, videoWidth: 640, videoHeight: 480,
      requestVideoFrameCallback: vi.fn((callback) => { videoFrame = callback; return 1 }),
      cancelVideoFrameCallback: vi.fn(),
    }
    const bitmap = { width: 640, height: 480, close: vi.fn() }
    const onResult = vi.fn()
    createPoseTracker(video, { workerFactory: () => worker, bitmapFactory: async () => bitmap, onResult })
    worker.onmessage({ data: { type: 'ready', delegate: 'GPU' } })
    return { worker, onResult, frame: (now, metadata) => videoFrame(now, metadata) }
  }
  const lastFramePost = (worker) => worker.postMessage.mock.calls.filter((c) => c[0].type === 'frame').at(-1)[0]
  const reply = (worker, id) => worker.onmessage({ data: { type: 'result', id, poses: [], width: 640, height: 480 } })

  it('keeps tMs as the RAW presentationTime while the worker timestamp stays monotonic when presentationTime regresses', async () => {
    const { worker, onResult, frame } = rig()
    await frame(1000, { presentationTime: 900, mediaTime: 0.9 })
    expect(lastFramePost(worker).timestamp).toBe(900)
    reply(worker, 1)
    expect(onResult.mock.calls[0][0].timestamp).toBe(900)
    expect(onResult.mock.calls[0][0].frameTiming).toMatchObject({ tMs: 900, mediaTimeMs: 900, workerTimestampMs: 900, source: 'rvfc' })
    await frame(1200, { presentationTime: 850, mediaTime: 0.95 }) // presentationTime went backwards
    expect(lastFramePost(worker).timestamp).toBe(901) // worker value clamped monotonic
    reply(worker, 2)
    expect(onResult.mock.calls[1][0].timestamp).toBe(850) // contract value stays raw, unclamped
    expect(onResult.mock.calls[1][0].frameTiming).toMatchObject({ tMs: 850, workerTimestampMs: 901 })
  })

  it('yields tMs = null when presentationTime is absent, while the worker still gets a monotonic value from the callback time', async () => {
    const { worker, onResult, frame } = rig()
    await frame(2000, { mediaTime: 2 })
    expect(lastFramePost(worker).timestamp).toBe(2000)
    reply(worker, 1)
    expect(onResult.mock.calls[0][0].timestamp).toBeNull()
    expect(onResult.mock.calls[0][0].frameTiming).toMatchObject({ tMs: null, mediaTimeMs: 2000, workerTimestampMs: 2000 })
  })

  it('yields tMs = null for invalid presentationTime values (NaN, negative) and never leaks them to the worker or the contract', async () => {
    const { worker, onResult, frame } = rig()
    await frame(3000, { presentationTime: Number.NaN, mediaTime: 3 })
    expect(lastFramePost(worker).timestamp).toBe(3000)
    reply(worker, 1)
    expect(onResult.mock.calls[0][0].timestamp).toBeNull()
    expect(onResult.mock.calls[0][0].frameTiming.tMs).toBeNull()
    await frame(3200, { presentationTime: -5 })
    expect(lastFramePost(worker).timestamp).toBe(3200)
    reply(worker, 2)
    expect(onResult.mock.calls[1][0].timestamp).toBeNull()
  })

  it('keeps mediaTimeMs separate: it never becomes tMs', async () => {
    const { worker, onResult, frame } = rig()
    await frame(4000, { presentationTime: 3900, mediaTime: 3.95 })
    reply(worker, 1)
    const payload = onResult.mock.calls[0][0]
    expect(payload.timestamp).toBe(3900)
    expect(payload.frameTiming.mediaTimeMs).toBe(3950)
    expect(payload.frameTiming.tMs).toBe(3900)
  })
})

describe('phase 5 timing correction (invalid callback time)', () => {
  function rig() {
    const worker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null }
    let videoFrame
    const video = {
      readyState: 2, videoWidth: 640, videoHeight: 480,
      requestVideoFrameCallback: vi.fn((callback) => { videoFrame = callback; return 1 }),
      cancelVideoFrameCallback: vi.fn(),
    }
    const bitmap = { width: 640, height: 480, close: vi.fn() }
    const onResult = vi.fn()
    createPoseTracker(video, { workerFactory: () => worker, bitmapFactory: async () => bitmap, onResult })
    worker.onmessage({ data: { type: 'ready', delegate: 'GPU' } })
    const framePosts = () => worker.postMessage.mock.calls.filter((c) => c[0].type === 'frame').map((c) => c[0].timestamp)
    const reply = (id) => worker.onmessage({ data: { type: 'result', id, poses: [], width: 640, height: 480 } })
    return { worker, onResult, framePosts, reply, frame: (now, metadata) => videoFrame(now, metadata) }
  }

  it('videoFrame(NaN, {}): worker receives lastTimestamp + 1, stays finite and strictly increasing, no reliable tMs, and rate limiting survives', async () => {
    // performance.now() is the throttle fallback reference for invalid callback times.
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => 620)
    try {
      const { onResult, framePosts, reply, frame } = rig()
      // establish a known lastTimestamp = 500 via a valid frame
      await frame(500, { presentationTime: 500 })
      reply(1)
      expect(framePosts()).toEqual([500])
      expect(onResult.mock.calls[0][0].timestamp).toBe(500)

      // the NaN callback: no crash, worker gets the monotonic continuation 501
      await frame(Number.NaN, {})
      reply(2)
      expect(framePosts()).toEqual([500, 501])
      expect(Number.isFinite(framePosts()[1])).toBe(true)
      const nanPayload = onResult.mock.calls[1][0]
      expect(nanPayload.timestamp).toBeNull() // no reliable tMs from an invalid callback
      expect(nanPayload.frameTiming).toMatchObject({ tMs: null, workerTimestampMs: 501, callbackTimeMs: null })

      // rate limiting still works after the NaN frame: a frame 80ms after the
      // throttle reference (620) is throttled, not sent
      await frame(700, { presentationTime: 700 })
      expect(framePosts()).toEqual([500, 501])

      // and later frames continue normally, strictly increasing, uncorrupted
      await frame(900, { presentationTime: 900 })
      reply(3)
      expect(framePosts()).toEqual([500, 501, 900])
      expect(onResult.mock.calls[2][0].timestamp).toBe(900)
      expect(onResult.mock.calls[2][0].frameTiming).toMatchObject({ tMs: 900, workerTimestampMs: 900, callbackTimeMs: 900 })
    } finally {
      perfSpy.mockRestore()
    }
  })

  it('videoFrame(Infinity, ...): lastSentAt is not poisoned, later frames are not blocked, and rate limiting still applies', async () => {
    const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => 700)
    try {
      const { onResult, framePosts, reply, frame } = rig()
      await frame(500, { presentationTime: 500 })
      reply(1)
      expect(framePosts()).toEqual([500])

      // Infinity callback time: the frame still flows (its raw presentationTime
      // drives the worker value), and lastSentAt takes the finite perf reference
      await frame(Infinity, { presentationTime: 600 })
      reply(2)
      expect(framePosts()).toEqual([500, 600])
      expect(onResult.mock.calls[1][0].timestamp).toBe(600)
      expect(onResult.mock.calls[1][0].frameTiming).toMatchObject({ tMs: 600, workerTimestampMs: 600, callbackTimeMs: null })

      // rate limiting still applies: 650 is within 110ms of the last reference (700)
      await frame(650, { presentationTime: 650 })
      expect(framePosts()).toEqual([500, 600])

      // later frames are NOT permanently blocked (the old Infinity bug)
      await frame(900, { presentationTime: 900 })
      reply(3)
      expect(framePosts()).toEqual([500, 600, 900])
      expect(framePosts().every(Number.isFinite)).toBe(true)
    } finally {
      perfSpy.mockRestore()
    }
  })
})
