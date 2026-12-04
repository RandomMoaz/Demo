import { beforeEach, describe, expect, it, vi } from 'vitest'

const { createFromOptions, forVisionTasks } = vi.hoisted(() => ({
  createFromOptions: vi.fn(),
  forVisionTasks: vi.fn(),
}))

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks },
  PoseLandmarker: { createFromOptions },
}))

async function loadWorker() {
  vi.resetModules()
  await import('../src/workers/poseLandmarker.worker.js')
  return globalThis.self
}

const okResponse = (body = null) => new Response(body, { status: 200 })

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('self', { postMessage: vi.fn(), onmessage: null })
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => options.method === 'HEAD' ? okResponse() : okResponse(new Uint8Array([1, 2, 3]))))
  forVisionTasks.mockResolvedValue({ wasmLoaderPath: '/wasm/vision_wasm_module_internal.js', wasmBinaryPath: '/wasm/vision_wasm_module_internal.wasm' })
})

describe('MediaPipe pose worker pipeline', () => {
  it('checks local WASM/model HTTP status and falls back from GPU to CPU with diagnostic details', async () => {
    const landmarker = { detectForVideo: vi.fn(), close: vi.fn() }
    createFromOptions.mockRejectedValueOnce(new Error('WebGL context unavailable')).mockResolvedValueOnce(landmarker)
    const worker = await loadWorker()
    worker.onmessage({ data: { type: 'init', wasmPath: 'http://localhost/mediapipe/wasm/', modelPath: 'http://localhost/models/pose_landmarker_lite.task' } })

    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready', delegate: 'CPU' })))
    expect(fetch).toHaveBeenCalledWith('http://localhost/mediapipe/wasm/vision_wasm_module_internal.js', { method: 'HEAD', cache: 'no-store' })
    expect(fetch).toHaveBeenCalledWith('http://localhost/mediapipe/wasm/vision_wasm_module_internal.wasm', { method: 'HEAD', cache: 'no-store' })
    expect(fetch).toHaveBeenCalledWith('http://localhost/models/pose_landmarker_lite.task', { method: 'GET', cache: 'default' })
    expect(createFromOptions.mock.calls[0][1].baseOptions.delegate).toBe('GPU')
    expect(createFromOptions.mock.calls[1][1].baseOptions.delegate).toBe('CPU')
    expect(forVisionTasks).toHaveBeenCalledTimes(2)
    expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'diagnostic', stage: 'gpu-failure', message: 'GPU initialization failed; trying CPU fallback',
      details: expect.objectContaining({ error: 'Error: WebGL context unavailable' }),
    }))
    expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'diagnostic', message: 'Pose Landmarker model HTTP 200' }))
  })

  it('returns actual MediaPipe landmarks after receiving a transferable frame', async () => {
    const landmarks = Array.from({ length: 33 }, (_, index) => ({ x: index / 33, y: 0.5, z: 0, visibility: 0.9 }))
    const landmarker = { detectForVideo: vi.fn(() => ({ landmarks: [landmarks] })) }
    createFromOptions.mockResolvedValue(landmarker)
    const worker = await loadWorker()
    worker.onmessage({ data: { type: 'init', wasmPath: 'http://localhost/mediapipe/wasm/', modelPath: 'http://localhost/models/pose_landmarker_lite.task' } })
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready', delegate: 'GPU' })))

    const bitmap = { width: 640, height: 480, close: vi.fn() }
    worker.onmessage({ data: { type: 'frame', id: 7, timestamp: 1234, bitmap } })
    expect(landmarker.detectForVideo).toHaveBeenCalledWith(bitmap, 1234)
    expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'result', id: 7, timestamp: 1234, width: 640, height: 480, poses: [expect.arrayContaining([expect.objectContaining({ x: 0, visibility: 0.9 })])],
    }))
    expect(worker.postMessage.mock.calls.find(([message]) => message.type === 'result')[0].poses[0]).toHaveLength(33)
    expect(bitmap.close).toHaveBeenCalledOnce()
  })

  it('skips GPU initialization for a recovered CPU-only worker', async () => {
    createFromOptions.mockResolvedValue({ detectForVideo: vi.fn(), close: vi.fn() })
    const worker = await loadWorker()
    worker.onmessage({ data: { type: 'init', delegate: 'CPU', wasmPath: 'http://localhost/mediapipe/wasm/', modelPath: 'http://localhost/models/pose_landmarker_lite.task' } })
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready', delegate: 'CPU' })))
    expect(createFromOptions).toHaveBeenCalledOnce()
    expect(createFromOptions.mock.calls[0][1].baseOptions.delegate).toBe('CPU')
  })

  it('reports inference failure and always releases the transferred bitmap', async () => {
    const landmarker = { detectForVideo: vi.fn(() => { throw new Error('WASM inference failed') }), close: vi.fn() }
    createFromOptions.mockResolvedValue(landmarker)
    const worker = await loadWorker()
    worker.onmessage({ data: { type: 'init', wasmPath: 'http://localhost/mediapipe/wasm/', modelPath: 'http://localhost/models/pose_landmarker_lite.task' } })
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' })))
    const bitmap = { width: 640, height: 480, close: vi.fn() }
    worker.onmessage({ data: { type: 'frame', id: 8, timestamp: 1450, bitmap } })
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'frame-error', id: 8, message: 'Error: WASM inference failed' })
    expect(bitmap.close).toHaveBeenCalledOnce()
    expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'diagnostic', stage: 'frame-received', details: expect.objectContaining({ id: 8 }) }))
    expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'diagnostic', stage: 'inference-start', details: expect.objectContaining({ id: 8 }) }))
  })

  it('reports a missing local model with its actual HTTP status', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
      if (options.method === 'HEAD') return okResponse()
      return new Response('missing', { status: 404 })
    }))
    const worker = await loadWorker()
    worker.onmessage({ data: { type: 'init', wasmPath: 'http://localhost/mediapipe/wasm/', modelPath: 'http://localhost/models/pose_landmarker_lite.task' } })
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'error', stage: 'asset-check', message: expect.stringContaining('HTTP 404'),
    })))
    expect(createFromOptions).not.toHaveBeenCalled()
  })

  it('reports both delegate failures without losing the original GPU exception', async () => {
    createFromOptions.mockRejectedValueOnce(new Error('GPU delegate unavailable')).mockRejectedValueOnce(new Error('CPU kernel rejected model'))
    const worker = await loadWorker()
    worker.onmessage({ data: { type: 'init', wasmPath: 'http://localhost/mediapipe/wasm/', modelPath: 'http://localhost/models/pose_landmarker_lite.task' } })
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'error', stage: 'delegate-initialization',
      message: 'GPU failed: Error: GPU delegate unavailable; CPU failed: Error: CPU kernel rejected model',
    })))
  })
})

describe('MediaPipe pose worker initialization diagnostics', () => {
  const init = (worker, extra = {}) => worker.onmessage({ data: { type: 'init', wasmPath: 'http://localhost/mediapipe/wasm/', modelPath: 'http://localhost/models/pose_landmarker_lite.task', ...extra } })

  it('rejects an asset that answers 200 with an HTML page (SPA fallback or tunnel interstitial)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => new Response('<html></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } })))
    const worker = await loadWorker()
    init(worker)
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'error', stage: 'asset-check', message: expect.stringContaining('returned HTML instead of an asset'),
    })))
    expect(createFromOptions).not.toHaveBeenCalled()
  })

  it('reports content type and length of each asset response', async () => {
    createFromOptions.mockResolvedValue({ detectForVideo: vi.fn() })
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1]), { status: 200, headers: { 'content-type': 'application/wasm', 'content-length': '1' } })))
    const worker = await loadWorker()
    init(worker)
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' })))
    expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({
      stage: 'asset-response', details: expect.objectContaining({ contentType: 'application/wasm', contentLength: '1' }),
    }))
  })

  it('says that fileset resolution is path-only and reports heartbeats only while initialization is running', async () => {
    vi.useFakeTimers()
    try {
      let finishGpu
      createFromOptions.mockImplementationOnce(() => new Promise((resolve) => { finishGpu = resolve }))
      const worker = await loadWorker()
      init(worker)
      await vi.advanceTimersByTimeAsync(0)
      await vi.waitFor(() => expect(createFromOptions).toHaveBeenCalledOnce())
      expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ stage: 'wasm-resolving' }))
      const heartbeats = () => worker.postMessage.mock.calls.filter(([message]) => message.stage === 'init-heartbeat').length
      expect(heartbeats()).toBe(0)
      await vi.advanceTimersByTimeAsync(10000)
      expect(heartbeats()).toBe(2)
      finishGpu({ detectForVideo: vi.fn() })
      await vi.advanceTimersByTimeAsync(0)
      expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready', delegate: 'GPU' }))
      await vi.advanceTimersByTimeAsync(20000)
      expect(heartbeats()).toBe(2)
    } finally { vi.useRealTimers() }
  })

  it('does not report a GPU attempt for a CPU-only recovery worker', async () => {
    createFromOptions.mockResolvedValue({ detectForVideo: vi.fn() })
    const worker = await loadWorker()
    init(worker, { delegate: 'CPU' })
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready', delegate: 'CPU' })))
    const stages = worker.postMessage.mock.calls.map(([message]) => message.stage)
    expect(stages).not.toContain('gpu-initialization')
    expect(stages).toContain('cpu-initialization')
  })

  it('stops heartbeats when an asset check fails', async () => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal('fetch', vi.fn(async () => new Response('missing', { status: 404 })))
      const worker = await loadWorker()
      init(worker)
      await vi.advanceTimersByTimeAsync(0)
      await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', stage: 'asset-check' })))
      await vi.advanceTimersByTimeAsync(30000)
      expect(worker.postMessage.mock.calls.filter(([message]) => message.stage === 'init-heartbeat')).toHaveLength(0)
    } finally { vi.useRealTimers() }
  })

  it('stops heartbeats when both delegates fail', async () => {
    vi.useFakeTimers()
    try {
      createFromOptions.mockRejectedValue(new Error('boom'))
      const worker = await loadWorker()
      init(worker)
      await vi.advanceTimersByTimeAsync(0)
      await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', stage: 'delegate-initialization' })))
      const before = worker.postMessage.mock.calls.length
      await vi.advanceTimersByTimeAsync(30000)
      expect(worker.postMessage.mock.calls.length).toBe(before)
    } finally { vi.useRealTimers() }
  })
})

describe('MediaPipe pose worker: stage timing, environment probe and runtime observation', () => {
  const initMessage = { data: { type: 'init', wasmPath: 'http://localhost/mediapipe/wasm/', modelPath: 'http://localhost/models/pose_landmarker_lite.task' } }
  const richSelf = (extra = {}) => {
    const listeners = {}
    const stub = {
      postMessage: vi.fn(), onmessage: null,
      navigator: { userAgent: 'TestAgent/1.0 (iPhone)', hardwareConcurrency: 6 },
      console: { warn: vi.fn(), error: vi.fn() },
      WebAssembly: { instantiateStreaming: vi.fn(async () => ({})), compile: vi.fn(async () => ({})) },
      fetch: vi.fn(async () => okResponse(new Uint8Array([1]))),
      addEventListener: vi.fn((name, handler) => { listeners[name] = handler }),
      ...extra,
    }
    vi.stubGlobal('self', stub)
    return { stub, listeners }
  }
  const events = (worker, stage) => worker.postMessage.mock.calls.map(([message]) => message).filter((message) => message.stage === stage)

  it('reports whether WebGL2/WebGL exist inside the worker before MediaPipe starts', async () => {
    richSelf()
    vi.stubGlobal('OffscreenCanvas', class { getContext(kind) { return kind === 'webgl2' ? null : { getExtension: () => null } } })
    createFromOptions.mockResolvedValue({ detectForVideo: vi.fn() })
    const worker = await loadWorker()
    worker.onmessage(initMessage)
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' })))
    const [probe] = events(worker, 'env-probe')
    expect(probe.details).toMatchObject({ build: expect.stringContaining('phase4'), userAgent: 'TestAgent/1.0 (iPhone)', webgl2: false, webgl: true, offscreenCanvas: 'function', hardwareConcurrency: 6 })
    expect(typeof probe.details.wasmSimd).toBe('boolean')
    // the probe is announced first so a hang inside it would still be visible
    const stages = worker.postMessage.mock.calls.map(([message]) => message.stage)
    expect(stages.indexOf('env-probe-start')).toBeLessThan(stages.indexOf('env-probe'))
    expect(stages.indexOf('env-probe')).toBeLessThan(stages.indexOf('wasm-loading'))
  })

  it('records a throwing WebGL probe and still initializes', async () => {
    richSelf()
    vi.stubGlobal('OffscreenCanvas', class { getContext() { throw new Error('SecurityError: no GL in worker') } })
    createFromOptions.mockResolvedValue({ detectForVideo: vi.fn() })
    const worker = await loadWorker()
    worker.onmessage(initMessage)
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' })))
    expect(events(worker, 'env-probe')[0].details.webgl2).toContain('no GL in worker')
  })

  it('times every MediaPipe call and reports rejections with their error and stack', async () => {
    richSelf()
    createFromOptions.mockRejectedValueOnce(new Error('GL context creation failed')).mockResolvedValueOnce({ detectForVideo: vi.fn() })
    const worker = await loadWorker()
    worker.onmessage(initMessage)
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready', delegate: 'CPU' })))
    const settled = events(worker, 'call-settled').map((event) => event.details)
    expect(settled).toEqual(expect.arrayContaining([
      expect.objectContaining({ call: 'FilesetResolver.forVisionTasks', outcome: 'resolved' }),
      expect.objectContaining({ call: 'PoseLandmarker.createFromOptions(GPU)', outcome: 'rejected', error: 'Error: GL context creation failed', stack: expect.stringContaining('GL context creation failed') }),
      expect.objectContaining({ call: 'FilesetResolver.forVisionTasks(CPU)', outcome: 'resolved' }),
      expect.objectContaining({ call: 'PoseLandmarker.createFromOptions(CPU)', outcome: 'resolved' }),
    ]))
    expect(events(worker, 'call-start').map((event) => event.details.call)).toContain('PoseLandmarker.createFromOptions(GPU)')
  })

  it('names the in-flight call in every heartbeat while createFromOptions never settles', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
    try {
      richSelf()
      createFromOptions.mockImplementation(() => new Promise(() => {}))
      const worker = await loadWorker()
      worker.onmessage(initMessage)
      await vi.advanceTimersByTimeAsync(0)
      await vi.waitFor(() => expect(createFromOptions).toHaveBeenCalledOnce())
      await vi.advanceTimersByTimeAsync(15000)
      const beats = events(worker, 'init-heartbeat').map((event) => event.details)
      expect(beats).toHaveLength(3)
      expect(beats.at(-1)).toMatchObject({ pendingCall: 'PoseLandmarker.createFromOptions(GPU)' })
      expect(beats.at(-1).pendingForMs).toBeGreaterThanOrEqual(14000)
      expect(worker.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' }))
      expect(worker.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'error' }))
    } finally { vi.useRealTimers() }
  })

  it('observes MediaPipe fetch / WebAssembly / console during creation without changing results, then restores them', async () => {
    const { stub } = richSelf()
    const originals = { fetch: stub.fetch, instantiateStreaming: stub.WebAssembly.instantiateStreaming, warn: stub.console.warn }
    const wasmResult = { instance: 'x' }
    stub.WebAssembly.instantiateStreaming = vi.fn(async () => wasmResult)
    originals.instantiateStreaming = stub.WebAssembly.instantiateStreaming
    createFromOptions.mockImplementation(async () => {
      const response = await self.fetch('http://localhost/mediapipe/wasm/vision_wasm_module_internal.wasm?v=1')
      expect(await self.WebAssembly.instantiateStreaming(Promise.resolve(response), {})).toBe(wasmResult) // result passes through untouched
      self.console.warn('gl_context: Creating a context with WebGL 2 failed')
      return { detectForVideo: vi.fn() }
    })
    const worker = await loadWorker()
    worker.onmessage(initMessage)
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' })))
    expect(events(worker, 'runtime-fetch-start')[0].details).toMatchObject({ url: 'vision_wasm_module_internal.wasm', method: 'GET' })
    expect(events(worker, 'runtime-fetch-end')[0].details).toMatchObject({ status: 200 })
    expect(events(worker, 'runtime-wasm-instantiateStreaming-start')).toHaveLength(1)
    expect(events(worker, 'runtime-wasm-instantiateStreaming-end')).toHaveLength(1)
    expect(events(worker, 'runtime-console')[0].details).toMatchObject({ level: 'warn', text: expect.stringContaining('WebGL 2 failed') })
    expect(originals.warn).toHaveBeenCalledWith('gl_context: Creating a context with WebGL 2 failed') // original console still called
    // restored after initialization finished
    expect(stub.fetch).toBe(originals.fetch)
    expect(stub.WebAssembly.instantiateStreaming).toBe(originals.instantiateStreaming)
    expect(stub.console.warn).toBe(originals.warn)
  })

  it('reports a failing WebAssembly compile from inside MediaPipe, and restores the hooks when both delegates fail', async () => {
    const { stub } = richSelf()
    const originalCompile = stub.WebAssembly.compile
    createFromOptions.mockImplementation(async () => {
      await self.WebAssembly.compile(new Uint8Array(4)).catch(() => {})
      throw new Error('boom')
    })
    stub.WebAssembly.compile = vi.fn(async () => { throw new Error('CompileError: unsupported opcode') })
    const originalAfterAssign = stub.WebAssembly.compile
    const worker = await loadWorker()
    worker.onmessage(initMessage)
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'error', stage: 'delegate-initialization' })))
    expect(events(worker, 'runtime-wasm-compile-error')[0].details).toMatchObject({ bytes: 4, error: 'Error: CompileError: unsupported opcode' })
    expect(stub.WebAssembly.compile).toBe(originalAfterAssign)
    expect(originalCompile).not.toBe(stub.WebAssembly.compile)
  })

  it('bounds the number of forwarded runtime console messages', async () => {
    const { stub } = richSelf()
    createFromOptions.mockImplementation(async () => { for (let index = 0; index < 100; index++) self.console.error(`noise ${index}`); return { detectForVideo: vi.fn() } })
    const worker = await loadWorker()
    worker.onmessage(initMessage)
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' })))
    expect(events(worker, 'runtime-console')).toHaveLength(30)
    expect(stub.console.error).toHaveBeenCalledTimes(100) // nothing swallowed
  })

  it('forwards unhandled rejections and uncaught errors that no await would observe', async () => {
    const { listeners } = richSelf()
    const worker = await loadWorker()
    listeners.unhandledrejection({ reason: new Error('late rejection inside MediaPipe') })
    listeners.error({ message: 'Script error at runtime', filename: 'http://localhost/x/vision_wasm_module_internal.js?v=1', lineno: 77 })
    expect(events(worker, 'worker-unhandledrejection')[0].details.error).toBe('Error: late rejection inside MediaPipe')
    expect(events(worker, 'worker-uncaught-error')[0].details).toMatchObject({ filename: 'vision_wasm_module_internal.js', line: 77 })
  })

  describe('download observation', () => {
    const timers = { toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] }
    const streamed = (chunks, headers = {}) => {
      let controller
      const body = new ReadableStream({ start(c) { controller = c } })
      const response = new Response(body, { status: 200, headers: { 'content-type': 'application/wasm', 'content-length': String(chunks.reduce((sum, c) => sum + c.length, 0)), ...headers } })
      return { response, push: (index) => controller.enqueue(chunks[index]), close: () => controller.close() }
    }

    it('reports bytes received while the WASM body is still downloading, and leaves the consumer\'s bytes intact', async () => {
      vi.useFakeTimers(timers)
      try {
        const { stub } = richSelf()
        const source = streamed([new Uint8Array(600), new Uint8Array(400)])
        stub.fetch = vi.fn(async (url, options = {}) => (String(url).endsWith('.wasm') && options.method !== 'HEAD' ? source.response : okResponse(new Uint8Array([1]))))
        let consumed
        createFromOptions.mockImplementation(async () => {
          const response = await self.fetch('http://localhost/mediapipe/wasm/vision_wasm_module_internal.wasm')
          consumed = response.arrayBuffer() // what MediaPipe does with the original response
          await consumed
          return { detectForVideo: vi.fn() }
        })
        const worker = await loadWorker()
        worker.onmessage(initMessage)
        await vi.advanceTimersByTimeAsync(0)
        await vi.waitFor(() => expect(createFromOptions).toHaveBeenCalledOnce())
        source.push(0)
        await vi.advanceTimersByTimeAsync(5000)
        const beat = events(worker, 'init-heartbeat').at(-1).details
        expect(beat.downloads).toEqual([{ name: 'vision_wasm_module_internal.wasm', received: 600, total: 1000, done: false }])
        expect(worker.postMessage).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' }))
        source.push(1); source.close()
        await vi.advanceTimersByTimeAsync(0)
        await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' })))
        expect((await consumed).byteLength).toBe(1000)
        expect(events(worker, 'runtime-download-end')[0].details).toMatchObject({ url: 'vision_wasm_module_internal.wasm', bytes: 1000, total: 1000 })
        expect(events(worker, 'runtime-fetch-end').find((event) => event.details.url.endsWith('.wasm') && event.details.status === 200)).toBeTruthy()
      } finally { vi.useRealTimers() }
    })

    it('does not clone small or failed responses, and cancels observers when initialization ends', async () => {
      const { stub } = richSelf()
      const small = { ok: true, status: 200, headers: { get: (name) => (name === 'content-length' ? '500' : '') }, clone: vi.fn() }
      const reader = { read: vi.fn(() => new Promise(() => {})), cancel: vi.fn(async () => {}) }
      const bigPending = { ok: true, status: 200, headers: { get: (name) => (name === 'content-length' ? '14603372' : '') }, clone: vi.fn(() => ({ body: { getReader: () => reader } })) }
      const failed = { ok: false, status: 404, headers: { get: () => '' }, clone: vi.fn() }
      // drive the wrapped fetch with fake upstream responses
      const upstream = { 'a.bin': small, 'big.wasm': bigPending, 'missing.wasm': failed }
      stub.fetch = vi.fn(async (url, options = {}) => (options.method === 'HEAD' ? okResponse() : upstream[String(url).split('/').pop()] || okResponse(new Uint8Array([1]))))
      createFromOptions.mockImplementation(async () => {
        for (const name of ['a.bin', 'big.wasm', 'missing.wasm']) await self.fetch(`http://localhost/${name}`)
        return { detectForVideo: vi.fn() }
      })
      const worker = await loadWorker()
      worker.onmessage(initMessage)
      await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' })))
      expect(small.clone).not.toHaveBeenCalled()
      expect(failed.clone).not.toHaveBeenCalled()
      expect(bigPending.clone).toHaveBeenCalledOnce()
      expect(reader.cancel).toHaveBeenCalledOnce() // stopped when initialization finished
    })

    it('reports model fetch time and throughput so slow links are visible', async () => {
      richSelf()
      createFromOptions.mockResolvedValue({ detectForVideo: vi.fn() })
      const worker = await loadWorker()
      worker.onmessage(initMessage)
      await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ type: 'ready' })))
      expect(events(worker, 'model-ready')[0].details).toMatchObject({ byteLength: 3, modelFetchMs: expect.any(Number) })
      expect(Object.keys(events(worker, 'model-ready')[0].details)).toContain('kbPerSec')
    })
  })
})
