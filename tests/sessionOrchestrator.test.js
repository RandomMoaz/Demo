import { describe, it, expect, vi } from 'vitest'
import { createSessionOrchestrator, saturatingIncrement } from '../src/lib/sessionOrchestrator'

const perception = (overrides = {}) => ({
  kind: 'PERCEPTION', frameId: 1, sourceEpoch: 1, tMs: 100, mediaTimeMs: 100,
  tMsSource: 'presentationTime', timingQuality: 'reliable', poseStatus: 'tracking',
  visibleLandmarks: 30, confidence: 0.9, frameWidth: 640, frameHeight: 480,
  inferenceMs: 40, flags: [], ...overrides,
})

describe('sessionOrchestrator', () => {
  it('assigns monotonic inputIndex and hostSeq to accepted perception records', () => {
    const orch = createSessionOrchestrator()
    orch.start()
    const a = orch.ingest(perception({ frameId: 1 }))
    const b = orch.ingest(perception({ frameId: 2 }))
    expect(a.record.inputIndex).toBe(0)
    expect(a.record.hostSeq).toBe(1)
    expect(b.record.inputIndex).toBe(1)
    expect(b.record.hostSeq).toBe(2)
    expect(orch.getSnapshot()).toMatchObject({ state: 'ACTIVE', hostSeq: 2, logLength: 2 })
  })

  it('a validation-rejected record does not consume an inputIndex (D61.1=B) and increments schemaViolation', () => {
    const orch = createSessionOrchestrator()
    orch.start()
    const bad = orch.ingest(perception({ frameId: -1 }))
    expect(bad).toEqual({ accepted: false, reason: 'schema' })
    const good = orch.ingest(perception({ frameId: 1 }))
    expect(good.record.inputIndex).toBe(0)
    expect(orch.getSnapshot().counters.schemaViolation).toBe(1)
  })

  it('rejects invalid tMs / poseStatus / timingQuality as schema violations', () => {
    const orch = createSessionOrchestrator()
    orch.start()
    expect(orch.ingest(perception({ tMs: -5 })).accepted).toBe(false)
    expect(orch.ingest(perception({ tMs: Number.NaN })).accepted).toBe(false)
    expect(orch.ingest(perception({ poseStatus: 'flying' })).accepted).toBe(false)
    expect(orch.ingest(perception({ timingQuality: 'perfect' })).accepted).toBe(false)
    expect(orch.ingest(perception({ tMs: null })).accepted).toBe(true) // degraded frames may carry no tMs
    expect(orch.getSnapshot().counters.schemaViolation).toBe(4)
  })

  it('rejects legacy tMsSource values (mediaTime / raf are not tMs sources) as schema violations', () => {
    const orch = createSessionOrchestrator()
    orch.start()
    expect(orch.ingest(perception({ tMsSource: 'mediaTime' })).accepted).toBe(false)
    expect(orch.ingest(perception({ tMsSource: 'raf' })).accepted).toBe(false)
    expect(orch.ingest(perception({ tMsSource: 'none', tMs: null, timingQuality: 'degraded' })).accepted).toBe(true)
    expect(orch.getSnapshot().counters.schemaViolation).toBe(2)
  })

  it('drops perception records outside ACTIVE without logging them', () => {
    const orch = createSessionOrchestrator()
    expect(orch.ingest(perception()).reason).toBe('session-not-active') // IDLE
    orch.start(); orch.pause()
    expect(orch.ingest(perception()).reason).toBe('session-not-active') // PAUSED
    orch.resume()
    expect(orch.ingest(perception()).accepted).toBe(true)
    orch.end()
    expect(orch.ingest(perception()).reason).toBe('session-not-active') // TERMINAL
    const snap = orch.getSnapshot()
    expect(snap.counters.droppedOutOfSession).toBe(3)
    expect(snap.logLength).toBe(1)
  })

  it('accepts HOST_CONTROL in every state (T29-scope) with inputIndex but no hostSeq (D56=A)', () => {
    const orch = createSessionOrchestrator()
    const control = { kind: 'HOST_CONTROL', control: 'WORKER_RESTARTED', delegate: 'CPU', workerEpoch: 2 }
    const inIdle = orch.ingest(control)
    expect(inIdle.accepted).toBe(true)
    expect(inIdle.record.inputIndex).toBe(0)
    expect(inIdle.record).not.toHaveProperty('hostSeq')
    orch.start()
    const ev = orch.ingest(perception({ frameId: 1 }))
    expect(ev.record.inputIndex).toBe(1)
    expect(ev.record.hostSeq).toBe(1) // control did not consume a hostSeq
    orch.end()
    expect(orch.ingest(control).accepted).toBe(true) // TERMINAL still accepts controls
    expect(orch.getSnapshot().counters.controls).toBe(2)
  })

  it('replays the log deterministically in inputIndex order', () => {
    const orch = createSessionOrchestrator()
    orch.start()
    orch.ingest(perception({ frameId: 1 }))
    orch.ingest({ kind: 'HOST_CONTROL', control: 'WORKER_RESTARTED', delegate: 'CPU', workerEpoch: 2 })
    orch.ingest(perception({ frameId: 2 }))
    const seen = []
    const count = orch.replay((record) => seen.push(record.inputIndex))
    expect(count).toBe(3)
    expect(seen).toEqual([0, 1, 2])
  })

  it('getLog returns copies that cannot mutate the internal log', () => {
    const orch = createSessionOrchestrator()
    orch.start()
    orch.ingest(perception({ frameId: 1 }))
    const copy = orch.getLog()
    copy[0].frameId = 999
    copy[0].flags.push('tampered')
    expect(orch.getLog()[0].frameId).toBe(1)
    expect(orch.getLog()[0].flags).toEqual([])
  })

  it('saturatingIncrement saturates at MAX_SAFE_INTEGER (D58(f))', () => {
    expect(saturatingIncrement(0)).toBe(1)
    expect(saturatingIncrement(Number.MAX_SAFE_INTEGER - 1)).toBe(Number.MAX_SAFE_INTEGER)
    expect(saturatingIncrement(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER)
  })

  it('reset returns to IDLE with an empty log and zeroed counters', () => {
    const orch = createSessionOrchestrator()
    orch.start()
    orch.ingest(perception())
    orch.ingest(perception({ frameId: -1 }))
    orch.reset()
    expect(orch.getSnapshot()).toEqual({
      state: 'IDLE', hostSeq: 0, logLength: 0,
      counters: { schemaViolation: 0, accepted: 0, droppedOutOfSession: 0, controls: 0 },
      lastEvent: null,
    })
  })

  it('notifies onRecord for every logged record', () => {
    const onRecord = vi.fn()
    const orch = createSessionOrchestrator({ onRecord })
    orch.start()
    orch.ingest(perception())
    orch.ingest({ kind: 'HOST_CONTROL', control: 'WORKER_RESTARTED', delegate: 'CPU', workerEpoch: 2 })
    expect(onRecord).toHaveBeenCalledTimes(2)
  })

  it('caller-supplied inputIndex and hostSeq on a PERCEPTION event cannot override the Orchestrator-assigned values', () => {
    const orch = createSessionOrchestrator()
    orch.start()
    const event = perception({ frameId: 7, inputIndex: 999, hostSeq: -5 })
    const result = orch.ingest(event)
    expect(result.accepted).toBe(true)
    expect(result.record.inputIndex).toBe(0)
    expect(result.record.hostSeq).toBe(1)
    expect(result.record.frameId).toBe(7)
    expect(event).toEqual(perception({ frameId: 7, inputIndex: 999, hostSeq: -5 }))
  })

  it('caller-supplied inputIndex on a HOST_CONTROL event cannot override the Orchestrator-assigned value, and a supplied hostSeq never reaches the stored record', () => {
    const orch = createSessionOrchestrator()
    const event = { kind: 'HOST_CONTROL', control: 'WORKER_RESTARTED', delegate: 'CPU', workerEpoch: 2, inputIndex: 999, hostSeq: 7 }
    const result = orch.ingest(event)
    expect(result.accepted).toBe(true)
    expect(result.record.inputIndex).toBe(0)
    expect(result.record).not.toHaveProperty('hostSeq')
    expect(result.record.control).toBe('WORKER_RESTARTED')
    expect(result.record.delegate).toBe('CPU')
    expect(result.record.workerEpoch).toBe(2)
    expect(event).toEqual({ kind: 'HOST_CONTROL', control: 'WORKER_RESTARTED', delegate: 'CPU', workerEpoch: 2, inputIndex: 999, hostSeq: 7 })
  })

  it('a rejected PERCEPTION event consumes neither inputIndex nor hostSeq', () => {
    const orch = createSessionOrchestrator()
    orch.start()
    const rejected = orch.ingest(perception({ frameId: -1, inputIndex: 999, hostSeq: 99 }))
    expect(rejected.accepted).toBe(false)
    const accepted = orch.ingest(perception({ frameId: 1 }))
    expect(accepted.record.inputIndex).toBe(0)
    expect(accepted.record.hostSeq).toBe(1)
  })

  it('a mixed sequence of PERCEPTION and HOST_CONTROL events keeps stored inputIndex unique and strictly increasing, with hostSeq only on PERCEPTION records', () => {
    const orch = createSessionOrchestrator()
    orch.start()
    orch.ingest(perception({ frameId: 1, inputIndex: 50, hostSeq: 50 }))
    orch.ingest({ kind: 'HOST_CONTROL', control: 'WORKER_RESTARTED', delegate: 'CPU', workerEpoch: 2, inputIndex: 51, hostSeq: 51 })
    orch.ingest(perception({ frameId: 2, inputIndex: 52, hostSeq: 52 }))
    const log = orch.getLog()
    expect(log.map((record) => record.inputIndex)).toEqual([0, 1, 2])
    expect(log[0].hostSeq).toBe(1)
    expect(log[1]).not.toHaveProperty('hostSeq')
    expect(log[2].hostSeq).toBe(2)
  })

  it('after attempts to forge reserved fields, the last stored record inputIndex equals getSnapshot().logLength - 1', () => {
    const orch = createSessionOrchestrator()
    orch.start()
    orch.ingest(perception({ frameId: 1, inputIndex: 999, hostSeq: 999 }))
    orch.ingest({ kind: 'HOST_CONTROL', control: 'WORKER_RESTARTED', delegate: 'CPU', workerEpoch: 2, inputIndex: 999, hostSeq: 999 })
    orch.ingest(perception({ frameId: 2, inputIndex: 999, hostSeq: 999 }))
    const log = orch.getLog()
    expect(log[log.length - 1].inputIndex).toBe(orch.getSnapshot().logLength - 1)
    expect(log.map((record) => record.inputIndex)).toEqual([0, 1, 2])
  })
})
