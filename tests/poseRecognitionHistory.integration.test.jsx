import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, create } from 'react-test-renderer'
import { AppProvider } from '../src/context/AppContext.jsx'

const trackerState = vi.hoisted(() => ({ callbacks: null, stop: null }))
vi.mock('../src/lib/poseTracker', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    createPoseTracker: vi.fn((_video, callbacks) => {
      trackerState.callbacks = callbacks
      trackerState.stop = vi.fn()
      return { stop: trackerState.stop }
    }),
  }
})

import { Salah } from '../src/screens/Features.jsx'

function makeStream() {
  const track = { stop: vi.fn() }
  const stream = { getTracks: () => [track] }
  return { track, stream }
}

afterEach(() => {
  trackerState.callbacks = null
  trackerState.stop = null
  vi.unstubAllGlobals()
})

describe('pose recognition history screen integration', () => {
  it('continues recording and shows results while the diagnostics panel stays collapsed', async () => {
    const { track, stream } = makeStream()
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) } })
    vi.stubGlobal('window', { isSecureContext: true, devicePixelRatio: 1 })
    const video = { play: vi.fn().mockResolvedValue(undefined), srcObject: null, videoWidth: 640, videoHeight: 480 }
    let root
    await act(async () => {
      root = create(<AppProvider><Salah /></AppProvider>, {
        createNodeMock: (element) => element.type === 'video' ? video : null,
      })
    })
    const start = root.root.findAllByType('button').find((button) => button.props.className === 'btn block')
    await act(async () => { start.props.onClick(); await Promise.resolve(); await Promise.resolve() })
    expect(trackerState.callbacks).toBeTruthy()

    await act(async () => trackerState.callbacks.onResult({ poses: [], width: 640, height: 480, timestamp: 100 }))
    const details = root.root.findAllByType('details')
    expect(details.length).toBeGreaterThanOrEqual(2)
    expect(details[0].props.open).toBeUndefined()
    expect(details[1].props.open).toBeUndefined()
    expect(root.root.findAllByType('summary').some((summary) => String(summary.props.children).includes('Pose Recognition History'))).toBe(true)
    expect(JSON.stringify(root.toJSON())).toContain('UNKNOWN')

    const clear = root.root.findAllByType('button').find((button) => button.children.includes('Clear History'))
    await act(async () => clear.props.onClick())
    expect(root.root.findAllByType('details')).toHaveLength(2)
    expect(root.root.findAllByType('p').some((item) => item.children.includes('No results recorded yet.'))).toBe(true)
    await act(async () => root.unmount())
    expect(track.stop).toHaveBeenCalledOnce()
  })

  it('shows tracker lifecycle state in diagnostics even when the capped event log holds only frame events', async () => {
    vi.useFakeTimers()
    try {
      const { stream } = makeStream()
      vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn().mockResolvedValue(stream) } })
      vi.stubGlobal('window', { isSecureContext: true, devicePixelRatio: 1 })
      const video = { play: vi.fn().mockResolvedValue(undefined), srcObject: null, videoWidth: 640, videoHeight: 480 }
      let root
      await act(async () => { root = create(<AppProvider><Salah /></AppProvider>, { createNodeMock: (element) => element.type === 'video' ? video : null }) })
      const start = root.root.findAllByType('button').find((button) => button.props.className === 'btn block')
      await act(async () => { start.props.onClick(); await Promise.resolve(); await Promise.resolve() })
      const { onDiagnostic, onLifecycle } = trackerState.callbacks
      await act(async () => {
        for (let index = 0; index < 100; index++) onDiagnostic({ stage: 'frame-transfer', message: 'frame', details: { id: index }, at: new Date().toISOString() })
        onLifecycle({
          worker: 'ready', epoch: 2, requestedDelegate: 'CPU', activeDelegate: 'CPU', wasm: 'ready', model: 'ready', delegateInit: 'ready',
          lastWorkerStage: 'ready', lastWorkerStageAtMs: 900, heartbeats: 0, framesSent: 62, framesReceivedByWorker: 62, framesCompleted: 61,
          lastSentFrameId: 62, lastReceivedFrameId: 62, lastCompletedFrameId: 61,
          lastResult: { id: 61, durationMs: 57, poseCount: 1, landmarkCounts: [33], visibleLandmarkCounts: [13] },
          env: { build: 'phase4-init-diagnostics-3', userAgent: 'TestAgent', webgl2: false, webgl: true, offscreenCanvas: 'function', wasmSimd: true, instantiateStreaming: 'function', crossOriginIsolated: false, hardwareConcurrency: 6 },
          pendingCall: { name: 'PoseLandmarker.createFromOptions(CPU)', startedAtMs: 900 },
          calls: { 'FilesetResolver.forVisionTasks': { outcome: 'resolved', durationMs: 1, error: null } },
          runtimeLog: ['+950ms wasm-instantiateStreaming-start: 14603372B'],
          throughput: { model: { bytes: 5777746, durationMs: 11400, kbPerSec: 495 } },
          lastHeartbeatDetails: { pendingForMs: 24000, downloads: [{ name: 'vision_wasm_module_internal.wasm', received: 7301686, total: 14603372, done: false }] },
          lastError: { stage: 'worker-init-timeout', message: 'Worker did not initialize within 30000ms (delegate: AUTO)', epoch: 1, fatal: false, recovery: 'restarting worker with CPU delegate', context: 'last worker stage: gpu-initialization (+900ms); 1 heartbeat(s)' },
        })
        vi.advanceTimersByTime(600)
      })
      const text = JSON.stringify(root.toJSON())
      expect(text).toContain('Ready (epoch 2)')
      expect(text).not.toContain('Starting / initializing')
      expect(text).toContain('62 (62 sent)')
      expect(text).toContain('62 (62 received)')
      expect(text).toContain('61 (61 completed)')
      expect(text).toContain('Landmarks returned (array size)')
      expect(text).toContain('Landmarks visible')
      expect(text).toContain('UI phase4-init-diagnostics-3 · worker phase4-init-diagnostics-3')
      expect(text).toContain('WebGL2 false')
      expect(text).toContain('PoseLandmarker.createFromOptions(CPU) · pending 24000 ms at last heartbeat')
      expect(text).toContain('FilesetResolver.forVisionTasks: resolved in 1 ms')
      expect(text).toContain('wasm-instantiateStreaming-start: 14603372B')
      expect(text).toContain('model: 5777746 B in 11400 ms (495 KB/s)')
      expect(text).toContain('vision_wasm_module_internal.wasm: 7301686 / 14603372 B (50%)')
      expect(text).toContain('worker-init-timeout: Worker did not initialize within 30000ms (delegate: AUTO)')
      await act(async () => root.unmount())
    } finally { vi.useRealTimers() }
  })
})
