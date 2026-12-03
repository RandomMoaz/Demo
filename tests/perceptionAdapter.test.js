import { describe, it, expect, vi } from 'vitest'
import { createPerceptionAdapter } from '../src/lib/perceptionAdapter'

const pose = (visibleCount) => [Array.from({ length: 33 }, (_, i) => ({ x: 0, y: 0, visibility: i < visibleCount ? 0.9 : 0.1 }))]

function result(id, frameTiming, visibleCount = 30) {
  return { id, poses: pose(visibleCount), width: 640, height: 480, durationMs: 40, frameTiming }
}

// frameTiming as produced by the tracker after the Timing Correction:
// tMs is the RAW presentationTime or null; mediaTimeMs is a separate field.
const rvfcTiming = (tMs, mediaTimeMs = null) => ({ tMs, mediaTimeMs, source: 'rvfc', workerTimestampMs: tMs ?? 0, callbackTimeMs: tMs ?? 0 })
const rafTiming = () => ({ tMs: null, mediaTimeMs: null, source: 'raf', workerTimestampMs: 500, callbackTimeMs: 500 })

describe('perceptionAdapter', () => {
  it('emits a PERCEPTION event whose tMs is the raw presentationTime (reliable = timestamp available)', () => {
    const onEvent = vi.fn()
    const adapter = createPerceptionAdapter({ onEvent })
    const event = adapter.handleResult(result(1, rvfcTiming(1234, 1200)))
    expect(event.kind).toBe('PERCEPTION')
    expect(event.frameId).toBe(1)
    expect(event.tMs).toBe(1234)
    expect(event.mediaTimeMs).toBe(1200) // separate accompanying field, not the tMs source
    expect(event.tMsSource).toBe('presentationTime')
    expect(event.timingQuality).toBe('reliable')
    expect(event.poseStatus).toBe('tracking')
    expect(event.visibleLandmarks).toBe(30)
    expect(event.sourceEpoch).toBe(1)
    expect(onEvent).toHaveBeenCalledWith(event)
  })

  it('names tMsSource presentationTime whether or not mediaTime is present', () => {
    const adapter = createPerceptionAdapter()
    const withMedia = adapter.handleResult(result(1, rvfcTiming(100, 95)))
    const withoutMedia = adapter.handleResult(result(2, rvfcTiming(133, null)))
    expect(withMedia.tMsSource).toBe('presentationTime')
    expect(withoutMedia.tMsSource).toBe('presentationTime')
    expect(withoutMedia.sourceEpoch).toBe(withMedia.sourceEpoch) // mediaTime availability is not a source change
  })

  it('rAF fallback: tMs is null, source none, quality degraded — no time is invented', () => {
    const adapter = createPerceptionAdapter()
    const event = adapter.handleResult(result(1, rafTiming()))
    expect(event.tMs).toBeNull()
    expect(event.tMsSource).toBe('none')
    expect(event.timingQuality).toBe('degraded')
  })

  it('missing timing: tMs null, source none, degraded', () => {
    const adapter = createPerceptionAdapter()
    const event = adapter.handleResult(result(1, null))
    expect(event.tMs).toBeNull()
    expect(event.tMsSource).toBe('none')
    expect(event.timingQuality).toBe('degraded')
  })

  it('bumps sourceEpoch when the tMs source class changes (presentationTime <-> none), never on mediaTime flips', () => {
    const adapter = createPerceptionAdapter()
    const a = adapter.handleResult(result(1, rvfcTiming(100, 90)))
    const b = adapter.handleResult(result(2, rvfcTiming(133, null))) // mediaTime flip only
    const c = adapter.handleResult(result(3, rafTiming())) // frame time lost
    const d = adapter.handleResult(result(4, rvfcTiming(200, 190))) // frame time back
    expect(a.sourceEpoch).toBe(1)
    expect(b.sourceEpoch).toBe(1)
    expect(c.sourceEpoch).toBe(2)
    expect(d.sourceEpoch).toBe(3)
  })

  it('flags duplicate / out-of-order frame ids', () => {
    const adapter = createPerceptionAdapter()
    adapter.handleResult(result(5, rvfcTiming(5, 5)))
    const dup = adapter.handleResult(result(5, rvfcTiming(6, 6)))
    const late = adapter.handleResult(result(3, rvfcTiming(7, 7)))
    expect(dup.flags).toContain('duplicate-or-out-of-order')
    expect(late.flags).toContain('duplicate-or-out-of-order')
  })

  it('emits HOST_CONTROL WORKER_RESTARTED on worker epoch increase, with no seq/tMs/eventId (D56=A)', () => {
    const onControl = vi.fn()
    const adapter = createPerceptionAdapter({ onControl })
    expect(adapter.handleLifecycle({ epoch: 1, activeDelegate: 'GPU' })).toBeNull()
    const control = adapter.handleLifecycle({ epoch: 2, activeDelegate: 'CPU' })
    expect(control).toMatchObject({ kind: 'HOST_CONTROL', control: 'WORKER_RESTARTED', delegate: 'CPU', workerEpoch: 2 })
    expect(control).not.toHaveProperty('hostSeq')
    expect(control).not.toHaveProperty('tMs')
    expect(control).not.toHaveProperty('eventId')
    expect(onControl).toHaveBeenCalledWith(control)
    // the restart also starts a new source epoch for subsequent frames
    const event = adapter.handleResult(result(9, rvfcTiming(9, 9)))
    expect(event.sourceEpoch).toBe(2)
  })

  it('ignores results without an id and lifecycle states without an epoch', () => {
    const adapter = createPerceptionAdapter()
    expect(adapter.handleResult({ poses: [] })).toBeNull()
    expect(adapter.handleLifecycle({})).toBeNull()
    expect(adapter.handleLifecycle(null)).toBeNull()
  })
})
