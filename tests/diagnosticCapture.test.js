import { describe, expect, it } from 'vitest'
import {
  buildCaptureFilename,
  createDiagnosticCapture,
  deriveVerticalGeometry,
  sanitizeCaptureLabel,
} from '../src/lib/diagnosticCapture.js'
import { processPoseLandmarks } from '../src/lib/poseLandmarks.js'

const FIXED_DATE = new Date('2026-11-26T10:15:30.000Z')

function createTestCapture(overrides = {}) {
  return createDiagnosticCapture({
    now: () => new Date(FIXED_DATE.getTime()),
    performanceNow: () => 1234.5,
    createSuffix: () => 'ab12',
    ...overrides,
  })
}

function realisticRecognized() {
  return {
    state: 'QIYAM',
    candidate: 'SUJUD',
    status: 'candidate',
    stable: false,
    pendingFrames: 2,
    stableFramesRequired: 3,
    confidence: 0.71,
    confidenceBreakdown: {
      overall: 0.71,
      pose: 0.83,
      measurements: { torso: 0.79, knees: 0.66, hips: 0.9, shoulders: 0.95 },
    },
    measurements: {
      torsoInclination: { value: 55.2, confidence: 0.79, available: true, unit: 'degrees', reason: null },
      leftKnee: { value: 92.4, confidence: 0.66, available: true, unit: 'degrees', reason: null },
      rightKnee: { value: 95.1, confidence: 0.68, available: true, unit: 'degrees', reason: null },
    },
    reasons: ['low-torso-inclination'],
    evidence: ['low-torso-inclination'],
    rejectionReasons: [],
    candidateRejections: [
      { state: 'SUJUD', reason: 'SUJUD: missing extended-knees' },
      { state: 'RUKU', reason: 'RUKU: missing extended-knees' },
    ],
    candidates: [
      { state: 'TRANSITIONING', score: 0.54, reasons: ['joint-movement-detected'] },
      { state: 'QIYAM', score: 0.2, reasons: [] },
    ],
    criticalLandmarks: [11, 12, 23, 24, 25, 26, 27, 28].map((index) => ({
      index,
      name: `landmark${index}`,
      reliable: index !== 27,
      confidence: index === 27 ? 0.31 : 0.9,
      reason: index === 27 ? 'low-confidence' : null,
    })),
    diagnosticReason: 'Candidate SUJUD is being confirmed.',
    timeSincePreviousMs: 112,
  }
}

function realisticRecordInput(sequence) {
  return {
    frameId: 100 + sequence,
    resultTimestamp: 5000 + sequence * 112,
    frameTiming: { tMs: 5000 + sequence * 112, mediaTimeMs: null, source: 'rvfc', workerTimestampMs: 5001 + sequence * 112, callbackTimeMs: 900 + sequence * 112 },
    trackingStatus: 'tracking',
    trackerConfidence: 0.88,
    validLandmarkCount: 31,
    landmarkCount: 33,
    jointAngles: {
      leftKnee: { value: 92.4, confidence: 0.66, available: true, unit: 'degrees', reason: null },
      rightKnee: { value: 95.1, confidence: 0.68, available: true, unit: 'degrees', reason: null },
      leftHip: { value: 41.2, confidence: 0.9, available: true, unit: 'degrees', reason: null },
      rightHip: { value: 43.8, confidence: 0.9, available: true, unit: 'degrees', reason: null },
    },
    verticalGeometry: { shouldersY: 0.42, hipsY: 0.45, kneesY: 0.5, personHeight: 0.08, hipShoulderVerticalRatio: 0.375, shoulderHipLevelRatio: 0.375 },
    recognized: realisticRecognized(),
  }
}

function parseJsonl(text) {
  return text.trim().split('\n').map((line) => JSON.parse(line))
}

describe('diagnosticCapture', () => {
  it('is off by default and records nothing before start', () => {
    const capture = createTestCapture()
    expect(capture.getState()).toMatchObject({ phase: 'idle', recording: false, hasCapture: false, recordCount: 0 })
    expect(capture.record(realisticRecordInput(0))).toBe(false)
    expect(capture.buildJsonl()).toBeNull()
  })

  it('start, N records, stop produces a valid header, N records, and a footer', () => {
    const capture = createTestCapture()
    expect(capture.start({ label: 'sujud-take-1' }).started).toBe(true)
    for (let index = 0; index < 3; index += 1) expect(capture.record(realisticRecordInput(index))).toBe(true)
    capture.stop('owner-stop')
    const lines = parseJsonl(capture.buildJsonl())
    expect(lines).toHaveLength(5)
    expect(lines[0]).toMatchObject({ type: 'capture-header', schemaVersion: 1, label: 'sujud-take-1' })
    expect(lines.slice(1, 4).map((line) => line.seq)).toEqual([0, 1, 2])
    expect(lines[1]).toMatchObject({ type: 'record', frameId: 100, resultTimestamp: 5000, trackingStatus: 'tracking', validLandmarkCount: 31 })
    expect(lines[1].recognized.candidate).toBe('SUJUD')
    expect(lines[4]).toMatchObject({ type: 'capture-footer', finalized: true, stopReason: 'owner-stop', recordCount: 3, serializationErrorCount: 0 })
  })

  it('repeated start and stop are safe and idempotent', () => {
    const capture = createTestCapture()
    capture.start({})
    expect(capture.start({}).started).toBe(false)
    expect(capture.getState().recordCount).toBe(0)
    capture.record(realisticRecordInput(0))
    const firstStop = capture.stop('owner-stop')
    const secondStop = capture.stop('camera-stopped')
    expect(secondStop.stopReason).toBe('owner-stop')
    expect(secondStop).toEqual(firstStop)
  })

  it('ignores records after stop, including late camera results', () => {
    const capture = createTestCapture()
    capture.start({})
    capture.record(realisticRecordInput(0))
    capture.stop('owner-stop')
    expect(capture.record(realisticRecordInput(1))).toBe(false)
    expect(capture.getState().recordCount).toBe(1)
  })

  it('refuses a new start while a finished capture is held, until it is discarded', () => {
    const capture = createTestCapture()
    capture.start({})
    capture.record(realisticRecordInput(0))
    capture.stop('owner-stop')
    expect(capture.start({})).toMatchObject({ started: false, reason: 'existing-capture-held' })
    expect(capture.getState().recordCount).toBe(1)
    expect(capture.discard().discarded).toBe(true)
    expect(capture.getState()).toMatchObject({ phase: 'idle', hasCapture: false, recordCount: 0 })
    expect(capture.start({}).started).toBe(true)
  })

  it('refuses discard while recording so a live capture cannot be lost accidentally', () => {
    const capture = createTestCapture()
    capture.start({})
    capture.record(realisticRecordInput(0))
    expect(capture.discard()).toMatchObject({ discarded: false, reason: 'still-recording' })
    expect(capture.getState().recordCount).toBe(1)
  })

  it('auto-stops at the record cap and preserves the capture with its reason', () => {
    const capture = createTestCapture({ maxRecords: 3 })
    capture.start({})
    expect(capture.record(realisticRecordInput(0))).toBe(true)
    expect(capture.record(realisticRecordInput(1))).toBe(true)
    expect(capture.record(realisticRecordInput(2))).toBe(true)
    expect(capture.record(realisticRecordInput(3))).toBe(false)
    expect(capture.getState()).toMatchObject({ phase: 'stopped', stopReason: 'record-cap-reached', recordCount: 3 })
    const lines = parseJsonl(capture.buildJsonl())
    expect(lines.at(-1)).toMatchObject({ type: 'capture-footer', stopReason: 'record-cap-reached', recordCount: 3 })
  })

  it('stop preserves the buffer and repeated builds are identical and non-destructive', () => {
    const capture = createTestCapture()
    capture.start({})
    capture.record(realisticRecordInput(0))
    capture.stop('owner-stop')
    const first = capture.buildJsonl()
    const second = capture.buildJsonl()
    expect(second).toBe(first)
    expect(capture.getState().recordCount).toBe(1)
  })

  it('every JSONL line parses independently', () => {
    const capture = createTestCapture()
    capture.start({ label: 'parse-check' })
    for (let index = 0; index < 5; index += 1) capture.record(realisticRecordInput(index))
    capture.stop('owner-stop')
    const rawLines = capture.buildJsonl().trim().split('\n')
    expect(rawLines).toHaveLength(7)
    for (const line of rawLines) expect(() => JSON.parse(line)).not.toThrow()
  })

  it('counts serialization failures without throwing and keeps a fallback record', () => {
    const capture = createTestCapture()
    capture.start({})
    const input = realisticRecordInput(0)
    input.recognized = { state: 'QIYAM', bad: 10n }
    expect(() => capture.record(input)).not.toThrow()
    expect(capture.record(realisticRecordInput(1))).toBe(true)
    expect(capture.getState()).toMatchObject({ recordCount: 2, serializationErrorCount: 1 })
    const lines = parseJsonl(capture.buildJsonl())
    expect(lines[1]).toMatchObject({ type: 'record', serializationError: true, frameId: 100 })
    expect(lines[2].recognized.candidate).toBe('SUJUD')
  })

  it('survives circular references in the recognized object the same way', () => {
    const capture = createTestCapture()
    capture.start({})
    const input = realisticRecordInput(0)
    input.recognized.self = input.recognized
    expect(capture.record(input)).toBe(true)
    expect(capture.getState().serializationErrorCount).toBe(1)
  })

  it('does not mutate the recognized object and isolates the snapshot from later mutation', () => {
    const capture = createTestCapture()
    capture.start({})
    const input = realisticRecordInput(0)
    const beforeRecord = JSON.parse(JSON.stringify(input.recognized))
    capture.record(input)
    expect(input.recognized).toEqual(beforeRecord)
    input.recognized.candidate = 'MUTATED'
    input.recognized.measurements.leftKnee.value = 1
    capture.stop('owner-stop')
    const lines = parseJsonl(capture.buildJsonl())
    expect(lines[1].recognized.candidate).toBe('SUJUD')
    expect(lines[1].recognized.measurements.leftKnee.value).toBe(92.4)
  })

  it('records a null recognized object instead of dropping the tracker result', () => {
    const capture = createTestCapture()
    capture.start({})
    const input = realisticRecordInput(0)
    input.recognized = null
    expect(capture.record(input)).toBe(true)
    const lines = parseJsonl(capture.buildJsonl())
    expect(lines[1].recognized).toBeNull()
    expect(lines[1].frameId).toBe(100)
  })

  it('preserves a null raw result timestamp as null and keeps frame timing metadata', () => {
    const capture = createTestCapture()
    capture.start({})
    const input = realisticRecordInput(0)
    input.resultTimestamp = null
    input.frameTiming = { tMs: null, mediaTimeMs: null, source: 'raf', workerTimestampMs: 42, callbackTimeMs: 7 }
    capture.record(input)
    const lines = parseJsonl(capture.buildJsonl())
    expect(lines[1].resultTimestamp).toBeNull()
    expect(lines[1].frameTiming).toMatchObject({ source: 'raf', tMs: null })
    expect(lines[1].capturedAtIso).toBe(FIXED_DATE.toISOString())
    expect(lines[1].capturePerformanceNowMs).toBe(1234.5)
  })

  it('sanitizes labels so they cannot corrupt the JSONL structure', () => {
    expect(sanitizeCaptureLabel('sujud-take-1\ncamera=side\r\ndistance=2m')).toBe('sujud-take-1 camera=side distance=2m')
    expect(sanitizeCaptureLabel('   ')).toBeNull()
    expect(sanitizeCaptureLabel(null)).toBeNull()
    const capture = createTestCapture()
    capture.start({ label: 'take\n1' })
    capture.record(realisticRecordInput(0))
    capture.stop('owner-stop')
    const rawLines = capture.buildJsonl().trim().split('\n')
    expect(rawLines).toHaveLength(3)
    expect(JSON.parse(rawLines[0]).label).toBe('take 1')
  })

  it('builds Windows-safe filenames without colons that do not collide across suffixes', () => {
    const first = buildCaptureFilename(FIXED_DATE, 'ab12')
    const second = buildCaptureFilename(FIXED_DATE, 'cd34')
    expect(first).not.toContain(':')
    expect(first).toMatch(/^oswa-prayer-diagnostics-\d{8}-\d{6}-ab12\.jsonl$/)
    expect(second).not.toBe(first)
  })

  it('measures a realistic record size and shows the byte cap bounds the buffer first', () => {
    const capture = createTestCapture()
    capture.start({})
    for (let index = 0; index < 200; index += 1) capture.record(realisticRecordInput(index))
    const jsonl = capture.buildJsonl()
    const averageLineBytes = new TextEncoder().encode(jsonl).length / 201
    // Measured on this fixture: roughly 2.6 KB per record, so the
    // 8 MB byte cap stops capture before the 5,000-record cap.
    expect(averageLineBytes).toBeGreaterThan(1000)
    expect(averageLineBytes).toBeLessThan(3000)
    expect(Math.floor(8_000_000 / averageLineBytes)).toBeLessThan(5000)
    expect(capture.getState().maxBytes).toBe(8_000_000)
  })

  it('auto-stops at the byte cap and preserves the capture with its reason', () => {
    const capture = createTestCapture({ maxBytes: 6000 })
    capture.start({})
    expect(capture.record(realisticRecordInput(0))).toBe(true)
    expect(capture.record(realisticRecordInput(1))).toBe(true)
    expect(capture.record(realisticRecordInput(2))).toBe(false)
    const state = capture.getState()
    expect(state).toMatchObject({ phase: 'stopped', stopReason: 'capture-size-cap-reached', recordCount: 2 })
    expect(state.serializedRecordBytes).toBeLessThanOrEqual(6000)
    const lines = parseJsonl(capture.buildJsonl())
    expect(lines.at(-1)).toMatchObject({ type: 'capture-footer', stopReason: 'capture-size-cap-reached', recordCount: 2 })
    expect(lines.at(-1).serializedBytesBeforeFooter).toBeGreaterThan(0)
  })
})

describe('deriveVerticalGeometry', () => {
  function processedPoseWithJoints(jointOverrides) {
    const joints = Array.from({ length: 33 }, (_, index) => ({ index, x: 0.5, y: 0.5, reliable: false, confidence: 0 }))
    for (const [index, joint] of Object.entries(jointOverrides)) joints[Number(index)] = { index: Number(index), ...joint }
    return { joints }
  }

  it('matches the classifier vertical-order formula on a hand-computed fixture', () => {
    const geometry = deriveVerticalGeometry(processedPoseWithJoints({
      11: { y: 0.2, reliable: true }, 12: { y: 0.3, reliable: true },
      23: { y: 0.5, reliable: true }, 24: { y: 0.5, reliable: true },
      25: { y: 0.9, reliable: true }, 26: { y: 0.9, reliable: true },
    }))
    expect(geometry.shouldersY).toBeCloseTo(0.25)
    expect(geometry.hipsY).toBeCloseTo(0.5)
    expect(geometry.kneesY).toBeCloseTo(0.9)
    expect(geometry.personHeight).toBeCloseTo(0.65)
    expect(geometry.hipShoulderVerticalRatio).toBeCloseTo(0.25 / 0.65)
    expect(geometry.shoulderHipLevelRatio).toBeCloseTo(0.25 / 0.65)
  })

  it('averages only reliable joints, exactly like the classifier', () => {
    const geometry = deriveVerticalGeometry(processedPoseWithJoints({
      11: { y: 0.2, reliable: true }, 12: { y: 0.99, reliable: false },
      23: { y: 0.4, reliable: true }, 24: { y: 0.6, reliable: true },
      25: { y: 0.8, reliable: true }, 26: { y: 0.8, reliable: true },
    }))
    expect(geometry.shouldersY).toBeCloseTo(0.2)
    expect(geometry.personHeight).toBeCloseTo(0.6)
  })

  it('returns null when any required joint group has no reliable joint', () => {
    const geometry = deriveVerticalGeometry(processedPoseWithJoints({
      11: { y: 0.2, reliable: true }, 12: { y: 0.3, reliable: true },
      23: { y: 0.5, reliable: true }, 24: { y: 0.5, reliable: true },
      25: { y: 0.9, reliable: false }, 26: { y: 0.9, reliable: false },
    }))
    expect(geometry).toBeNull()
    expect(deriveVerticalGeometry(null)).toBeNull()
    expect(deriveVerticalGeometry({})).toBeNull()
  })

  it('agrees with the real landmark processor output on a synthetic landmark set', () => {
    const landmarks = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.95, presence: 0.95 }))
    const setJoint = (index, x, y) => { landmarks[index] = { x, y, visibility: 0.95, presence: 0.95 } }
    setJoint(11, 0.4, 0.2); setJoint(12, 0.6, 0.3)
    setJoint(23, 0.42, 0.5); setJoint(24, 0.58, 0.5)
    setJoint(25, 0.42, 0.9); setJoint(26, 0.58, 0.9)
    const processed = processPoseLandmarks(landmarks, { width: 640, height: 480 })
    const geometry = deriveVerticalGeometry(processed)
    expect(geometry.shouldersY).toBeCloseTo(0.25)
    expect(geometry.hipsY).toBeCloseTo(0.5)
    expect(geometry.kneesY).toBeCloseTo(0.9)
    expect(geometry.shoulderHipLevelRatio).toBeCloseTo(0.25 / 0.65)
  })
})
