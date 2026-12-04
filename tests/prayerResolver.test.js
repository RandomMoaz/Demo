import { describe, it, expect } from 'vitest'
import { replaySession } from '../src/lib/prayerResolver'

const p5Perception = (overrides = {}) => ({
  kind: 'PERCEPTION', inputIndex: 0, hostSeq: 1, frameId: 1, sourceEpoch: 1,
  tMs: 100, mediaTimeMs: 100, tMsSource: 'presentationTime', timingQuality: 'reliable',
  poseStatus: 'tracking', ...overrides,
})
const p5Control = (overrides = {}) => ({
  kind: 'HOST_CONTROL', inputIndex: 1, control: 'WORKER_RESTARTED',
  delegate: 'GPU', workerEpoch: 2, ...overrides,
})
const jPerception = (overrides = {}) => ({
  entryType: 'RECORD', recordType: 'PERCEPTION', journalSeq: 1, inputIndex: 0,
  frameId: 1, sourceEpoch: 1, posture: 'QIYAM', candidate: 'QIYAM',
  stable: true, recognizerStatus: 'candidate', ...overrides,
})
const jControl = (overrides = {}) => ({
  entryType: 'RECORD', recordType: 'HOST_CONTROL', journalSeq: 2, inputIndex: 1,
  control: 'WORKER_RESTARTED', ...overrides,
})
const jBoundary = (overrides = {}) => ({
  entryType: 'BOUNDARY', boundaryType: 'SESSION_FINALIZED', journalSeq: 3,
  afterInputIndex: 1, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 1, ...overrides,
})
const decisionTypes = (result) => result.decisions.map((decision) => decision.type)

describe('prayerResolver replaySession', () => {
  it('produces deeply equal output for identical input (deterministic replay)', () => {
    const input = {
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [jPerception(), jControl(), jBoundary()],
    }
    const first = replaySession(input)
    const second = replaySession(input)
    expect(second).toEqual(first)
    expect(first.termination).toBe('FINALIZED')
  })

  it('does not mutate its input arrays or entries', () => {
    const input = {
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [jPerception(), jControl(), jBoundary()],
    }
    const snapshot = JSON.parse(JSON.stringify(input))
    replaySession(input)
    expect(input).toEqual(snapshot)
  })

  it('folds records in inputIndex order, never hostSeq order', () => {
    const result = replaySession({
      phase5Records: [
        p5Perception({ inputIndex: 0, hostSeq: 2 }),
        p5Control({ inputIndex: 1 }),
        p5Perception({ inputIndex: 2, hostSeq: 1, frameId: 2 }),
      ],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0, hostSeq: 99 }),
        jControl({ journalSeq: 2, inputIndex: 1, hostSeq: 5 }),
        jPerception({ journalSeq: 3, inputIndex: 2, frameId: 2 }),
      ],
    })
    const foldedIndexes = result.decisions
      .filter((decision) => decision.inputIndex !== null)
      .map((decision) => decision.inputIndex)
    expect(foldedIndexes).toEqual([0, 1, 2])
    expect(result.lastTrustedInputIndex).toBe(2)
  })

  it('validates journalSeq in supplied order and never sorts to repair it', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 })],
      journalEntries: [
        jPerception({ journalSeq: 2, inputIndex: 1, frameId: 2 }),
        jPerception({ journalSeq: 1, inputIndex: 0 }),
      ],
    })
    expect(result.flags).toContain('JOURNAL_CORRUPT')
    expect(result.integrity).toBe('INCONSISTENT')
    expect(result.lastTrustedInputIndex).toBe(-1)
    expect(decisionTypes(result)).not.toContain('EVIDENCE_FRESH')
  })

  it('accepts skipped journalSeq values without requiring contiguity', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [jPerception({ journalSeq: 1 }), jControl({ journalSeq: 2 }), jBoundary({ journalSeq: 5 })],
    })
    expect(result.flags).not.toContain('JOURNAL_CORRUPT')
    expect(result.termination).toBe('FINALIZED')
  })

  it('cuts the suffix at the first invalid journalSeq and keeps the validated prefix', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [
        jPerception({ journalSeq: 1 }),
        jControl({ journalSeq: 1 }),
        jBoundary({ journalSeq: 2 }),
      ],
    })
    expect(result.flags).toContain('JOURNAL_CORRUPT')
    expect(result.lastTrustedInputIndex).toBe(0)
    expect(result.termination).toBe('UNVERIFIED')
    expect(decisionTypes(result)).not.toContain('FINALIZED')
  })

  it('selects the first duplicate RECORD by journalSeq and ignores later duplicates', () => {
    const result = replaySession({
      phase5Records: [p5Perception()],
      journalEntries: [
        jPerception({ journalSeq: 1, posture: 'NONE', candidate: 'UNKNOWN', stable: false, recognizerStatus: 'insufficient-evidence' }),
        jPerception({ journalSeq: 2, posture: 'QIYAM', candidate: 'QIYAM', stable: true, recognizerStatus: 'candidate' }),
      ],
    })
    expect(result.flags).toContain('DUPLICATE_RECORD')
    expect(result.integrity).toBe('INCONSISTENT')
    expect(decisionTypes(result)).toContain('EVIDENCE_NONE')
    expect(decisionTypes(result)).not.toContain('EVIDENCE_FRESH')
    expect(result.lastTrustedInputIndex).toBe(0)
  })

  it('flags an orphan RECORD, never applies it, and does not stop Phase 5 folding', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 })],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jPerception({ journalSeq: 2, inputIndex: 9 }),
        jPerception({ journalSeq: 3, inputIndex: 1, frameId: 2 }),
      ],
    })
    expect(result.flags).toContain('ORPHAN_RECORD')
    expect(result.lastTrustedInputIndex).toBe(1)
    expect(result.decisions.filter((decision) => decision.type === 'EVIDENCE_FRESH')).toHaveLength(2)
  })

  it('lets a later valid SESSION_FINALIZED finalize despite an orphan, with integrity INCONSISTENT', () => {
    const result = replaySession({
      phase5Records: [p5Perception()],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jPerception({ journalSeq: 2, inputIndex: 7 }),
        jBoundary({ journalSeq: 3, afterInputIndex: 0, controlsSeenUpTo: null, acceptedInputIndexUpTo: 0 }),
      ],
    })
    expect(result.termination).toBe('FINALIZED')
    expect(result.integrity).toBe('INCONSISTENT')
    expect(result.flags).toContain('ORPHAN_RECORD')
    expect(result.flags).not.toContain('JOURNAL_TRUNCATED_OR_OPEN')
  })

  it('stops conservatively at the first unmatched inputIndex without synthesizing a gap', () => {
    const result = replaySession({
      phase5Records: [
        p5Perception({ inputIndex: 0 }),
        p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
        p5Perception({ inputIndex: 2, hostSeq: 3, frameId: 3 }),
      ],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jPerception({ journalSeq: 2, inputIndex: 2, frameId: 3 }),
      ],
    })
    expect(result.lastTrustedInputIndex).toBe(0)
    expect(result.flags).toContain('UNRESOLVED_GAP')
    expect(result.integrity).toBe('UNVERIFIED')
    expect(result.decisions.some((decision) => decision.inputIndex === 2)).toBe(false)
    expect(decisionTypes(result)).not.toContain('JOURNAL_GAP')
    expect(decisionTypes(result)).not.toContain('CONTROL_GAP')
  })

  it('does not accept a BOUNDARY whose afterInputIndex already covers a missing RECORD as its witness (P-09 window)', () => {
    const result = replaySession({
      phase5Records: [
        p5Perception({ inputIndex: 0 }),
        p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
        p5Perception({ inputIndex: 2, hostSeq: 3, frameId: 3 }),
      ],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jBoundary({ journalSeq: 2, boundaryType: 'PAUSED', afterInputIndex: 2, controlsSeenUpTo: null, acceptedInputIndexUpTo: 2 }),
        jPerception({ journalSeq: 3, inputIndex: 2, frameId: 3 }),
      ],
    })
    expect(result.lastTrustedInputIndex).toBe(0)
    expect(result.flags).toContain('UNRESOLVED_GAP')
    expect(result.flags).not.toContain('JOURNAL_GAP')
    expect(result.decisions.some((decision) => decision.inputIndex === 2)).toBe(false)
  })

  it('applies a boundary whose D6-14 anchors are valid and consistent', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [
        jPerception({ journalSeq: 1 }),
        jControl({ journalSeq: 2 }),
        jBoundary({ journalSeq: 3, boundaryType: 'PAUSED', afterInputIndex: 1, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 1 }),
      ],
    })
    expect(decisionTypes(result)).toContain('BOUNDARY_APPLIED')
    expect(result.flags).not.toContain('ANCHOR_INVALID')
    expect(result.flags).not.toContain('ANCHOR_INCONSISTENT')
  })

  it('rejects boundaries with malformed, missing, contradictory, or unverifiable anchors', () => {
    const base = { phase5Records: [p5Perception(), p5Control()], }
    const malformed = replaySession({
      ...base,
      journalEntries: [jPerception({ journalSeq: 1 }), jControl({ journalSeq: 2 }), jBoundary({ journalSeq: 3, acceptedInputIndexUpTo: 'two' })],
    })
    expect(malformed.flags).toContain('ANCHOR_INVALID')
    expect(malformed.termination).toBe('UNVERIFIED')

    const missing = replaySession({
      ...base,
      journalEntries: [jPerception({ journalSeq: 1 }), jControl({ journalSeq: 2 }), jBoundary({ journalSeq: 3, acceptedInputIndexUpTo: undefined })],
    })
    expect(missing.flags).toContain('ANCHOR_INVALID')

    const contradictory = replaySession({
      ...base,
      journalEntries: [jPerception({ journalSeq: 1 }), jControl({ journalSeq: 2 }), jBoundary({ journalSeq: 3, afterInputIndex: 1, controlsSeenUpTo: 0, acceptedInputIndexUpTo: 0 })],
    })
    expect(contradictory.flags).toContain('ANCHOR_INCONSISTENT')
    expect(contradictory.termination).toBe('UNVERIFIED')

    const beyondLog = replaySession({
      ...base,
      journalEntries: [jPerception({ journalSeq: 1 }), jControl({ journalSeq: 2 }), jBoundary({ journalSeq: 3, afterInputIndex: 9, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 9 })],
    })
    expect(beyondLog.flags).toContain('ANCHOR_INCONSISTENT')
  })

  it('finalizes only when all five P-03 conditions hold', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [jPerception({ journalSeq: 1 }), jControl({ journalSeq: 2 }), jBoundary({ journalSeq: 3 })],
    })
    expect(result.termination).toBe('FINALIZED')
    expect(decisionTypes(result)).toContain('FINALIZED')
    expect(result.integrity).toBe('TRUSTED')
  })

  it('does not finalize when the SESSION_FINALIZED is cut by corruption or follows a stopped fold', () => {
    const cutByCorruption = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [
        jPerception({ journalSeq: 1 }),
        jControl({ journalSeq: 1 }),
        jBoundary({ journalSeq: 2 }),
      ],
    })
    expect(cutByCorruption.termination).toBe('UNVERIFIED')

    const afterStoppedFold = replaySession({
      phase5Records: [
        p5Perception({ inputIndex: 0 }),
        p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
        p5Perception({ inputIndex: 2, hostSeq: 3, frameId: 3 }),
      ],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jPerception({ journalSeq: 2, inputIndex: 2, frameId: 3 }),
        jBoundary({ journalSeq: 3, afterInputIndex: 2, controlsSeenUpTo: null, acceptedInputIndexUpTo: 2 }),
      ],
    })
    expect(afterStoppedFold.termination).toBe('UNVERIFIED')
    expect(decisionTypes(afterStoppedFold)).not.toContain('FINALIZED')
    expect(afterStoppedFold.lastTrustedInputIndex).toBe(0)
  })

  it('keeps a finalization applied before later corruption FINALIZED without the truncated flag', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [
        jPerception({ journalSeq: 1 }),
        jControl({ journalSeq: 2 }),
        jBoundary({ journalSeq: 3 }),
        jPerception({ journalSeq: 3, inputIndex: 0 }),
      ],
    })
    expect(result.termination).toBe('FINALIZED')
    expect(result.integrity).toBe('INCONSISTENT')
    expect(result.flags).toContain('JOURNAL_CORRUPT')
    expect(result.flags).not.toContain('JOURNAL_TRUNCATED_OR_OPEN')
  })

  it('reports an ordinary end without qualifying finalization as UNVERIFIED and truncated/open', () => {
    const result = replaySession({
      phase5Records: [p5Perception()],
      journalEntries: [jPerception({ journalSeq: 1 })],
    })
    expect(result.termination).toBe('UNVERIFIED')
    expect(result.flags).toContain('JOURNAL_TRUNCATED_OR_OPEN')
    expect(result.integrity).toBe('TRUSTED')
    expect(result.lastTrustedInputIndex).toBe(0)
  })

  it('never emits NOT_FINALIZED in any scenario', () => {
    const scenarios = [
      replaySession({ phase5Records: [], journalEntries: [] }),
      replaySession({ phase5Records: [p5Perception()], journalEntries: [] }),
      replaySession({ phase5Records: [p5Perception()], journalEntries: [jPerception()] }),
    ]
    for (const result of scenarios) {
      expect(result.termination).not.toBe('NOT_FINALIZED')
      expect(['FINALIZED', 'UNVERIFIED']).toContain(result.termination)
    }
  })

  it('aggregates integrity with INCONSISTENT over UNVERIFIED and preserves all flags', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 })],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jPerception({ journalSeq: 2, inputIndex: 8 }),
      ],
    })
    expect(result.integrity).toBe('INCONSISTENT')
    expect(result.flags).toContain('ORPHAN_RECORD')
    expect(result.flags).toContain('UNRESOLVED_GAP')
  })

  it('accepts fresh committed evidence under the exact Alternative A predicate', () => {
    const result = replaySession({
      phase5Records: [p5Perception()],
      journalEntries: [jPerception({ posture: 'RUKU', candidate: 'RUKU', stable: true, recognizerStatus: 'candidate' })],
    })
    expect(decisionTypes(result)).toContain('EVIDENCE_FRESH')
  })

  it('rejects contradictory and non-committed evidence combinations', () => {
    const cases = [
      { posture: 'RUKU', candidate: 'RUKU', stable: true, recognizerStatus: 'insufficient-evidence' },
      { posture: 'RUKU', candidate: 'RUKU', stable: true, recognizerStatus: 'ambiguous' },
      { posture: 'RUKU', candidate: 'RUKU', stable: true, recognizerStatus: 'tracking-unavailable' },
      { posture: 'RUKU', candidate: 'UNKNOWN', stable: false, recognizerStatus: 'insufficient-evidence' },
      { posture: 'RUKU', candidate: 'SUJUD', stable: false, recognizerStatus: 'candidate' },
    ]
    for (const evidence of cases) {
      const result = replaySession({
        phase5Records: [p5Perception()],
        journalEntries: [jPerception(evidence)],
      })
      expect(decisionTypes(result)).toContain('EVIDENCE_HELD')
      expect(decisionTypes(result)).not.toContain('EVIDENCE_FRESH')
    }
    const none = replaySession({
      phase5Records: [p5Perception()],
      journalEntries: [jPerception({ posture: 'NONE', candidate: 'UNKNOWN', stable: false, recognizerStatus: 'insufficient-evidence' })],
    })
    expect(decisionTypes(none)).toContain('EVIDENCE_NONE')
  })

  it('invalidates old evidence after RESUMED, WORKER_RESTARTED, and sourceEpoch changes until fresh evidence appears', () => {
    const resumed = replaySession({
      phase5Records: [
        p5Perception({ inputIndex: 0 }),
        p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
        p5Perception({ inputIndex: 2, hostSeq: 3, frameId: 3 }),
      ],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jBoundary({ journalSeq: 2, boundaryType: 'RESUMED', afterInputIndex: 0, controlsSeenUpTo: null, acceptedInputIndexUpTo: 0 }),
        jPerception({ journalSeq: 3, inputIndex: 1, frameId: 2, candidate: 'UNKNOWN', stable: false, recognizerStatus: 'insufficient-evidence' }),
        jPerception({ journalSeq: 4, inputIndex: 2, frameId: 3 }),
      ],
    })
    expect(decisionTypes(resumed)).toContain('CONTINUITY_BREAK')
    expect(decisionTypes(resumed).filter((type) => type === 'EVIDENCE_FRESH')).toHaveLength(2)
    expect(decisionTypes(resumed)).toContain('EVIDENCE_HELD')

    const restarted = replaySession({
      phase5Records: [
        p5Perception({ inputIndex: 0, sourceEpoch: 1 }),
        p5Control({ inputIndex: 1 }),
        p5Perception({ inputIndex: 2, hostSeq: 2, frameId: 2, sourceEpoch: 1 }),
        p5Perception({ inputIndex: 3, hostSeq: 3, frameId: 3, sourceEpoch: 2 }),
      ],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0, sourceEpoch: 1 }),
        jControl({ journalSeq: 2, inputIndex: 1 }),
        jPerception({ journalSeq: 3, inputIndex: 2, frameId: 2, sourceEpoch: 1 }),
        jPerception({ journalSeq: 4, inputIndex: 3, frameId: 3, sourceEpoch: 2 }),
      ],
    })
    expect(decisionTypes(restarted)).toContain('EVIDENCE_STALE_EPOCH')
    expect(decisionTypes(restarted).filter((type) => type === 'EVIDENCE_FRESH')).toHaveLength(2)

    const epochChanged = replaySession({
      phase5Records: [
        p5Perception({ inputIndex: 0, sourceEpoch: 1 }),
        p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2, sourceEpoch: 2 }),
      ],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0, sourceEpoch: 1 }),
        jPerception({ journalSeq: 2, inputIndex: 1, frameId: 2, sourceEpoch: 2 }),
      ],
    })
    expect(decisionTypes(epochChanged)).toContain('CONTINUITY_BREAK')
  })

  it('always reports prayerCompletion NOT_EVALUATED and never emits a prayer COMPLETED outcome', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [jPerception(), jControl(), jBoundary()],
    })
    expect(result.prayerCompletion).toBe('NOT_EVALUATED')
    expect(JSON.stringify(result)).not.toContain('COMPLETED')
    expect(Object.keys(result).sort()).toEqual(['decisions', 'flags', 'integrity', 'lastTrustedInputIndex', 'prayerCompletion', 'termination'])
  })

  it('never uses timestamps to join or order records', () => {
    const withMisleadingTimestamps = replaySession({
      phase5Records: [
        p5Perception({ inputIndex: 0, tMs: 9000, mediaTimeMs: 9000 }),
        p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2, tMs: 5, mediaTimeMs: 5 }),
      ],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jPerception({ journalSeq: 2, inputIndex: 1, frameId: 2 }),
      ],
    })
    const withoutTimestamps = replaySession({
      phase5Records: [
        p5Perception({ inputIndex: 0, tMs: null, mediaTimeMs: null }),
        p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2, tMs: null, mediaTimeMs: null }),
      ],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jPerception({ journalSeq: 2, inputIndex: 1, frameId: 2 }),
      ],
    })
    expect(withMisleadingTimestamps).toEqual(withoutTimestamps)
    expect(withMisleadingTimestamps.lastTrustedInputIndex).toBe(1)
  })

  it('stops trusted folding with IDENTITY_MISMATCH when a PERCEPTION frameId differs from the Phase 5 record (D-A)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 })],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jPerception({ journalSeq: 2, inputIndex: 1, frameId: 999 }),
      ],
    })
    expect(result.flags).toContain('IDENTITY_MISMATCH')
    expect(decisionTypes(result)).toContain('IDENTITY_MISMATCH')
    expect(result.integrity).toBe('INCONSISTENT')
    expect(result.lastTrustedInputIndex).toBe(0)
    expect(result.decisions.filter((decision) => decision.type === 'EVIDENCE_FRESH')).toHaveLength(1)
  })

  it('stops trusted folding with IDENTITY_MISMATCH when a PERCEPTION sourceEpoch differs (D-A)', () => {
    const result = replaySession({
      phase5Records: [p5Perception()],
      journalEntries: [jPerception({ sourceEpoch: 7 })],
    })
    expect(result.flags).toContain('IDENTITY_MISMATCH')
    expect(result.integrity).toBe('INCONSISTENT')
    expect(result.lastTrustedInputIndex).toBe(-1)
    expect(decisionTypes(result)).not.toContain('EVIDENCE_FRESH')
  })

  it('treats missing or malformed PERCEPTION identity on either side as IDENTITY_MISMATCH, never a match (D-A)', () => {
    const cases = [
      { phase5: [p5Perception()], journal: [jPerception({ frameId: undefined })] },
      { phase5: [p5Perception()], journal: [jPerception({ sourceEpoch: 'one' })] },
      { phase5: [p5Perception({ frameId: undefined })], journal: [jPerception({ frameId: undefined })] },
      { phase5: [p5Perception({ sourceEpoch: undefined })], journal: [jPerception({ sourceEpoch: undefined })] },
    ]
    for (const fixture of cases) {
      const result = replaySession({ phase5Records: fixture.phase5, journalEntries: fixture.journal })
      expect(result.flags).toContain('IDENTITY_MISMATCH')
      expect(result.integrity).toBe('INCONSISTENT')
      expect(result.lastTrustedInputIndex).toBe(-1)
      expect(decisionTypes(result)).not.toContain('EVIDENCE_FRESH')
    }
  })

  it('does not subject HOST_CONTROL records to PERCEPTION identity matching (D-A)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [
        jPerception({ journalSeq: 1 }),
        jControl({ journalSeq: 2, frameId: 999, sourceEpoch: 999 }),
      ],
    })
    expect(result.flags).not.toContain('IDENTITY_MISMATCH')
    expect(decisionTypes(result)).toContain('CONTINUITY_BREAK')
    expect(result.lastTrustedInputIndex).toBe(1)
  })

  it('never lets matching timestamps rescue a PERCEPTION identity mismatch (D-A)', () => {
    const result = replaySession({
      phase5Records: [p5Perception({ tMs: 100, mediaTimeMs: 100 })],
      journalEntries: [jPerception({ frameId: 999, tMs: 100, mediaTimeMs: 100 })],
    })
    expect(result.flags).toContain('IDENTITY_MISMATCH')
    expect(decisionTypes(result)).not.toContain('EVIDENCE_FRESH')
  })

  it('cuts corruption at a missing, malformed, zero, negative, or non-integer journalSeq (D-B)', () => {
    for (const badSequence of [undefined, 'two', 0, -3, 1.5]) {
      const result = replaySession({
        phase5Records: [p5Perception()],
        journalEntries: [jPerception({ journalSeq: badSequence })],
      })
      expect(result.flags).toContain('JOURNAL_CORRUPT')
      expect(result.integrity).toBe('INCONSISTENT')
      expect(result.lastTrustedInputIndex).toBe(-1)
      expect(decisionTypes(result)).not.toContain('EVIDENCE_FRESH')
    }
  })

  it('stops trusted folding at the smallest duplicated Phase 5 inputIndex and retains the first occurrence (D-C Policy B)', () => {
    const phase5Records = [
      p5Perception({ inputIndex: 0 }),
      p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
      p5Perception({ inputIndex: 1, hostSeq: 3, frameId: 77 }),
      p5Perception({ inputIndex: 2, hostSeq: 4, frameId: 3 }),
    ]
    const phase5Snapshot = JSON.parse(JSON.stringify(phase5Records))
    const result = replaySession({
      phase5Records,
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jPerception({ journalSeq: 2, inputIndex: 1, frameId: 2 }),
        jPerception({ journalSeq: 3, inputIndex: 2, frameId: 3 }),
      ],
    })
    expect(result.flags).toContain('PHASE5_DUPLICATE_INPUT_INDEX')
    expect(result.integrity).toBe('INCONSISTENT')
    expect(result.lastTrustedInputIndex).toBe(0)
    expect(result.decisions.filter((decision) => decision.type === 'EVIDENCE_FRESH')).toHaveLength(1)
    expect(result.decisions.some((decision) => decision.inputIndex === 2)).toBe(false)
    expect(phase5Records).toEqual(phase5Snapshot)
  })

  it('uses the smallest duplicated inputIndex as the stop point when several indices are duplicated (D-C Policy B)', () => {
    const result = replaySession({
      phase5Records: [
        p5Perception({ inputIndex: 0 }),
        p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
        p5Perception({ inputIndex: 1, hostSeq: 3, frameId: 78 }),
        p5Perception({ inputIndex: 2, hostSeq: 4, frameId: 3 }),
        p5Perception({ inputIndex: 2, hostSeq: 5, frameId: 79 }),
      ],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jPerception({ journalSeq: 2, inputIndex: 1, frameId: 2 }),
        jPerception({ journalSeq: 3, inputIndex: 2, frameId: 3 }),
      ],
    })
    expect(result.flags).toContain('PHASE5_DUPLICATE_INPUT_INDEX')
    expect(result.lastTrustedInputIndex).toBe(0)
  })

  it('rejects a boundary whose snapshot is ahead of the reconciled fold, without synthesizing a gap (R2)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 })],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jBoundary({ journalSeq: 2, boundaryType: 'PAUSED', afterInputIndex: 1, controlsSeenUpTo: null, acceptedInputIndexUpTo: 1 }),
        jPerception({ journalSeq: 3, inputIndex: 1, frameId: 2 }),
      ],
    })
    expect(result.flags).toContain('BOUNDARY_UNRECONCILED')
    expect(decisionTypes(result)).toContain('BOUNDARY_REJECTED')
    expect(decisionTypes(result)).not.toContain('BOUNDARY_APPLIED')
    expect(result.flags).not.toContain('UNRESOLVED_GAP')
    expect(result.lastTrustedInputIndex).toBe(1)
    expect(result.termination).toBe('UNVERIFIED')
  })

  it('rejects a RESUMED boundary whose snapshot is ahead of the reconciled fold (R2)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 })],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jBoundary({ journalSeq: 2, boundaryType: 'RESUMED', afterInputIndex: 1, controlsSeenUpTo: null, acceptedInputIndexUpTo: 1 }),
        jPerception({ journalSeq: 3, inputIndex: 1, frameId: 2 }),
      ],
    })
    expect(result.flags).toContain('BOUNDARY_UNRECONCILED')
    expect(decisionTypes(result)).not.toContain('BOUNDARY_APPLIED')
    expect(result.lastTrustedInputIndex).toBe(1)
  })

  it('rejects a SESSION_FINALIZED whose snapshot is behind the reconciled fold as ANCHOR_INCONSISTENT (R2)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 })],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jPerception({ journalSeq: 2, inputIndex: 1, frameId: 2 }),
        jBoundary({ journalSeq: 3, afterInputIndex: 0, controlsSeenUpTo: null, acceptedInputIndexUpTo: 0 }),
      ],
    })
    expect(result.flags).toContain('ANCHOR_INCONSISTENT')
    expect(decisionTypes(result)).not.toContain('FINALIZED')
    expect(result.termination).toBe('UNVERIFIED')
    expect(result.lastTrustedInputIndex).toBe(1)
  })

  it('does not let a SESSION_FINALIZED bypass an earlier unreconciled record (R2, Finding 2 regression)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 })],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jBoundary({ journalSeq: 2, afterInputIndex: 1, controlsSeenUpTo: null, acceptedInputIndexUpTo: 1 }),
      ],
    })
    expect(result.flags).toContain('BOUNDARY_UNRECONCILED')
    expect(result.flags).toContain('UNRESOLVED_GAP')
    expect(decisionTypes(result)).not.toContain('FINALIZED')
    expect(result.termination).toBe('UNVERIFIED')
    expect(result.lastTrustedInputIndex).toBe(0)
  })

  it('applies a null-snapshot boundary only when the supplied Phase 5 array is completely empty (R2)', () => {
    const result = replaySession({
      phase5Records: [],
      journalEntries: [jBoundary({ journalSeq: 1, afterInputIndex: null, controlsSeenUpTo: null, acceptedInputIndexUpTo: null })],
    })
    expect(result.termination).toBe('FINALIZED')
    expect(result.integrity).toBe('TRUSTED')
  })

  it('rejects a null-snapshot boundary as unverifiable while accepted Phase 5 records exist (R2)', () => {
    const result = replaySession({
      phase5Records: [p5Perception()],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jBoundary({ journalSeq: 2, afterInputIndex: null, controlsSeenUpTo: null, acceptedInputIndexUpTo: null }),
      ],
    })
    expect(result.flags).toContain('BOUNDARY_UNVERIFIED')
    expect(decisionTypes(result)).not.toContain('FINALIZED')
    expect(result.termination).toBe('UNVERIFIED')
  })

  it('does not force afterInputIndex to equal the reconciled fold progress (R2)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [
        jPerception({ journalSeq: 1 }),
        jControl({ journalSeq: 2 }),
        jBoundary({ journalSeq: 3, afterInputIndex: 0, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 1 }),
      ],
    })
    expect(result.termination).toBe('FINALIZED')
    expect(result.integrity).toBe('TRUSTED')
  })

  it('rejects a boundary whose controlsSeenUpTo points at a PERCEPTION record (R3)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [
        jPerception({ journalSeq: 1 }),
        jControl({ journalSeq: 2 }),
        jBoundary({ journalSeq: 3, afterInputIndex: 1, controlsSeenUpTo: 0, acceptedInputIndexUpTo: 1 }),
      ],
    })
    expect(result.flags).toContain('ANCHOR_INCONSISTENT')
    expect(decisionTypes(result)).not.toContain('FINALIZED')
    expect(result.termination).toBe('UNVERIFIED')
  })

  it('rejects a boundary whose controlsSeenUpTo skips the latest reconciled HOST_CONTROL (R3)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control({ inputIndex: 1 }), p5Control({ inputIndex: 2 })],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jControl({ journalSeq: 2, inputIndex: 1 }),
        jControl({ journalSeq: 3, inputIndex: 2 }),
        jBoundary({ journalSeq: 4, afterInputIndex: 2, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 2 }),
      ],
    })
    expect(result.flags).toContain('ANCHOR_INCONSISTENT')
    expect(decisionTypes(result)).not.toContain('FINALIZED')
  })

  it('rejects a boundary whose controlsSeenUpTo is null despite a reconciled HOST_CONTROL (R3)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [
        jPerception({ journalSeq: 1 }),
        jControl({ journalSeq: 2 }),
        jBoundary({ journalSeq: 3, afterInputIndex: 1, controlsSeenUpTo: null, acceptedInputIndexUpTo: 1 }),
      ],
    })
    expect(result.flags).toContain('ANCHOR_INCONSISTENT')
    expect(decisionTypes(result)).not.toContain('FINALIZED')
  })

  it('rejects at R2, before R3, when the covered HOST_CONTROL Journal RECORD appears after the boundary (R3)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jBoundary({ journalSeq: 2, afterInputIndex: 1, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 1 }),
        jControl({ journalSeq: 3, inputIndex: 1 }),
      ],
    })
    expect(result.flags).toContain('BOUNDARY_UNRECONCILED')
    expect(result.flags).not.toContain('ANCHOR_INCONSISTENT')
    expect(decisionTypes(result)).not.toContain('FINALIZED')
    expect(result.lastTrustedInputIndex).toBe(1)
  })

  it('does not apply a RECORD that follows an applied SESSION_FINALIZED (D-D)', () => {
    const result = replaySession({
      phase5Records: [
        p5Perception({ inputIndex: 0 }),
        p5Control({ inputIndex: 1 }),
        p5Perception({ inputIndex: 2, hostSeq: 2, frameId: 2 }),
      ],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jControl({ journalSeq: 2, inputIndex: 1 }),
        jBoundary({ journalSeq: 3, afterInputIndex: 1, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 1 }),
        jPerception({ journalSeq: 4, inputIndex: 2, frameId: 2 }),
      ],
    })
    expect(decisionTypes(result)).toContain('POST_FINALIZATION_ENTRY')
    expect(result.flags).toContain('POST_FINALIZATION_ENTRY')
    expect(result.termination).toBe('FINALIZED')
    expect(result.integrity).toBe('INCONSISTENT')
    expect(result.decisions.filter((decision) => decision.type === 'EVIDENCE_FRESH')).toHaveLength(1)
    expect(result.lastTrustedInputIndex).toBe(1)
  })

  it('does not apply a BOUNDARY that follows an applied SESSION_FINALIZED (D-D)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Control()],
      journalEntries: [
        jPerception({ journalSeq: 1 }),
        jControl({ journalSeq: 2 }),
        jBoundary({ journalSeq: 3 }),
        jBoundary({ journalSeq: 4, boundaryType: 'PAUSED', afterInputIndex: 1, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 1 }),
      ],
    })
    expect(decisionTypes(result)).toContain('POST_FINALIZATION_ENTRY')
    expect(decisionTypes(result)).not.toContain('BOUNDARY_APPLIED')
    expect(result.termination).toBe('FINALIZED')
    expect(result.integrity).toBe('INCONSISTENT')
  })

  it('does not activate the post-finalization rule after an unapplied SESSION_FINALIZED (D-D)', () => {
    const result = replaySession({
      phase5Records: [p5Perception(), p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 })],
      journalEntries: [
        jPerception({ journalSeq: 1, inputIndex: 0 }),
        jBoundary({ journalSeq: 2, acceptedInputIndexUpTo: 'two' }),
        jPerception({ journalSeq: 3, inputIndex: 1, frameId: 2 }),
      ],
    })
    expect(result.flags).toContain('ANCHOR_INVALID')
    expect(decisionTypes(result)).not.toContain('POST_FINALIZATION_ENTRY')
    expect(result.decisions.filter((decision) => decision.type === 'EVIDENCE_FRESH')).toHaveLength(2)
    expect(result.lastTrustedInputIndex).toBe(1)
  })

  describe('proven gaps (WP-M3-1, P-09)', () => {
    it('folds a witnessed missing PERCEPTION RECORD as posture NONE and continues the fold', () => {
      const result = replaySession({
        phase5Records: [
          p5Perception({ inputIndex: 0 }),
          p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
          p5Perception({ inputIndex: 2, hostSeq: 3, frameId: 3 }),
        ],
        journalEntries: [
          jPerception({ journalSeq: 1, inputIndex: 0 }),
          jPerception({ journalSeq: 2, inputIndex: 2, frameId: 3 }),
          jBoundary({ journalSeq: 3, boundaryType: 'PAUSED', afterInputIndex: 0, controlsSeenUpTo: null, acceptedInputIndexUpTo: 2 }),
        ],
      })
      expect(result.flags).toContain('JOURNAL_GAP')
      expect(result.flags).not.toContain('UNRESOLVED_GAP')
      expect(result.flags).not.toContain('IDENTITY_MISMATCH')
      expect(result.integrity).toBe('UNVERIFIED')
      expect(result.lastTrustedInputIndex).toBe(2)
      const gapDecision = result.decisions.find((decision) => decision.inputIndex === 1)
      expect(gapDecision.type).toBe('EVIDENCE_NONE')
      expect(gapDecision.journalSeq).toBe(null)
      expect(gapDecision.detail).toContain('journal-gap')
      expect(gapDecision.detail).toContain('never re-paired')
      expect(result.decisions.some((decision) => decision.inputIndex === 2 && decision.type === 'EVIDENCE_FRESH')).toBe(true)
      expect(decisionTypes(result)).toContain('BOUNDARY_APPLIED')
    })

    it('orders a proven gap before the BOUNDARY that witnesses it (scenario A)', () => {
      const result = replaySession({
        phase5Records: [0, 1, 2, 3, 4, 5].map((inputIndex) => p5Perception({ inputIndex, hostSeq: inputIndex + 1, frameId: inputIndex + 1 })),
        journalEntries: [
          ...[0, 1, 2, 3, 4].map((inputIndex) => jPerception({ journalSeq: inputIndex + 1, inputIndex, frameId: inputIndex + 1 })),
          jBoundary({ journalSeq: 6, boundaryType: 'PAUSED', afterInputIndex: 4, controlsSeenUpTo: null, acceptedInputIndexUpTo: 5 }),
        ],
      })
      const gapIndex = result.decisions.findIndex((decision) => decision.type === 'EVIDENCE_NONE' && decision.inputIndex === 5)
      const boundaryIndex = result.decisions.findIndex((decision) => decision.type === 'BOUNDARY_APPLIED')
      expect(gapIndex).toBeGreaterThanOrEqual(0)
      expect(boundaryIndex).toBeGreaterThan(gapIndex)
      expect(result.lastTrustedInputIndex).toBe(5)
      expect(result.flags).not.toContain('UNRESOLVED_GAP')
    })

    it('does not let a BOUNDARY appended before a missing RECORD witness it (scenario B)', () => {
      const result = replaySession({
        phase5Records: [
          p5Perception({ inputIndex: 0 }),
          p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
          p5Perception({ inputIndex: 2, hostSeq: 3, frameId: 3 }),
        ],
        journalEntries: [
          jPerception({ journalSeq: 1, inputIndex: 0 }),
          jBoundary({ journalSeq: 2, boundaryType: 'PAUSED', afterInputIndex: 0, controlsSeenUpTo: null, acceptedInputIndexUpTo: 0 }),
          jPerception({ journalSeq: 3, inputIndex: 2, frameId: 3 }),
        ],
      })
      expect(decisionTypes(result)).toContain('BOUNDARY_APPLIED')
      expect(result.flags).toContain('UNRESOLVED_GAP')
      expect(result.flags).not.toContain('JOURNAL_GAP')
      expect(result.lastTrustedInputIndex).toBe(0)
    })

    it('stops the fold at a witnessed missing HOST_CONTROL RECORD and never finalizes from the suffix (control-gap)', () => {
      const result = replaySession({
        phase5Records: [
          p5Perception({ inputIndex: 0 }),
          p5Control({ inputIndex: 1 }),
          p5Perception({ inputIndex: 2, hostSeq: 2, frameId: 2 }),
        ],
        journalEntries: [
          jPerception({ journalSeq: 1, inputIndex: 0 }),
          jBoundary({ journalSeq: 2, afterInputIndex: 0, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 2 }),
          jPerception({ journalSeq: 3, inputIndex: 2, frameId: 2 }),
        ],
      })
      expect(result.flags).toContain('CONTROL_GAP')
      expect(result.decisions.some((decision) => decision.type === 'CONTROL_GAP' && decision.inputIndex === 1)).toBe(true)
      expect(decisionTypes(result)).not.toContain('FINALIZED')
      expect(result.termination).toBe('UNVERIFIED')
      expect(result.lastTrustedInputIndex).toBe(0)
      expect(result.decisions.some((decision) => decision.inputIndex === 2)).toBe(false)
    })

    it('applies a trusted-prefix BOUNDARY before a control-gap and still stops the fold at the gap', () => {
      const result = replaySession({
        phase5Records: [
          p5Perception({ inputIndex: 0 }),
          p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
          p5Control({ inputIndex: 2 }),
          p5Perception({ inputIndex: 3, hostSeq: 3, frameId: 3 }),
          p5Control({ inputIndex: 4, control: 'WORKER_RESTARTED' }),
          p5Perception({ inputIndex: 5, hostSeq: 4, frameId: 4 }),
        ],
        journalEntries: [
          jPerception({ journalSeq: 1, inputIndex: 0 }),
          jPerception({ journalSeq: 2, inputIndex: 1, frameId: 2 }),
          jControl({ journalSeq: 3, inputIndex: 2 }),
          jPerception({ journalSeq: 4, inputIndex: 3, frameId: 3 }),
          jBoundary({ journalSeq: 5, boundaryType: 'PAUSED', afterInputIndex: 3, controlsSeenUpTo: 2, acceptedInputIndexUpTo: 3 }),
          jPerception({ journalSeq: 6, inputIndex: 5, frameId: 4 }),
          jBoundary({ journalSeq: 7, boundaryType: 'PAUSED', afterInputIndex: 3, controlsSeenUpTo: 4, acceptedInputIndexUpTo: 5 }),
        ],
      })
      expect(decisionTypes(result)).toContain('BOUNDARY_APPLIED')
      expect(result.flags).toContain('CONTROL_GAP')
      expect(result.lastTrustedInputIndex).toBe(3)
      expect(result.decisions.some((decision) => decision.inputIndex === 5)).toBe(false)
    })

    it('does not apply the witnessing BOUNDARY of a control-gap even when its afterInputIndex precedes the gap (exact regression)', () => {
      const result = replaySession({
        phase5Records: [
          p5Perception({ inputIndex: 0 }),
          p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
          p5Control({ inputIndex: 2 }),
          p5Perception({ inputIndex: 3, hostSeq: 3, frameId: 3 }),
        ],
        journalEntries: [
          jPerception({ journalSeq: 1, inputIndex: 0 }),
          jPerception({ journalSeq: 2, inputIndex: 1, frameId: 2 }),
          jBoundary({ journalSeq: 3, boundaryType: 'PAUSED', afterInputIndex: 1, controlsSeenUpTo: 2, acceptedInputIndexUpTo: 3 }),
          jPerception({ journalSeq: 4, inputIndex: 3, frameId: 3 }),
        ],
      })
      expect(result.flags).toContain('CONTROL_GAP')
      expect(result.decisions.some((decision) => decision.type === 'BOUNDARY_APPLIED' && decision.journalSeq === 3)).toBe(false)
      expect(result.lastTrustedInputIndex).toBe(1)
      expect(result.termination).toBe('UNVERIFIED')
    })

    it('classifies a BOUNDARY with controlsSeenUpTo behind the gap and afterInputIndex covering it as inconsistent and unproven (contradictory anchors regression)', () => {
      const result = replaySession({
        phase5Records: [
          p5Perception({ inputIndex: 0 }),
          p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
          p5Control({ inputIndex: 2 }),
          p5Perception({ inputIndex: 3, hostSeq: 3, frameId: 3 }),
        ],
        journalEntries: [
          jPerception({ journalSeq: 1, inputIndex: 0 }),
          jPerception({ journalSeq: 2, inputIndex: 1, frameId: 2 }),
          jBoundary({ journalSeq: 3, boundaryType: 'PAUSED', afterInputIndex: 2, controlsSeenUpTo: null, acceptedInputIndexUpTo: 3 }),
          jPerception({ journalSeq: 4, inputIndex: 3, frameId: 3 }),
        ],
      })
      expect(decisionTypes(result)).toContain('BOUNDARY_REJECTED')
      expect(result.flags).toContain('BOUNDARY_UNRECONCILED')
      expect(result.flags).toContain('UNRESOLVED_GAP')
      expect(result.flags).not.toContain('CONTROL_GAP')
      expect(result.lastTrustedInputIndex).toBe(1)
    })

    it('reconstructs a unique interleaving for two proven gaps and two BOUNDARY entries (scenario C)', () => {
      const result = replaySession({
        phase5Records: [0, 1, 2, 3, 4, 5, 6].map((inputIndex) => p5Perception({ inputIndex, hostSeq: inputIndex + 1, frameId: inputIndex + 1 })),
        journalEntries: [
          ...[0, 1, 2, 3].map((inputIndex) => jPerception({ journalSeq: inputIndex + 1, inputIndex, frameId: inputIndex + 1 })),
          jBoundary({ journalSeq: 5, boundaryType: 'PAUSED', afterInputIndex: 3, controlsSeenUpTo: null, acceptedInputIndexUpTo: 4 }),
          jBoundary({ journalSeq: 6, boundaryType: 'PAUSED', afterInputIndex: 4, controlsSeenUpTo: null, acceptedInputIndexUpTo: 5 }),
          jPerception({ journalSeq: 7, inputIndex: 6, frameId: 7 }),
        ],
      })
      const sequence = result.decisions
        .filter((decision) => decision.type === 'EVIDENCE_NONE' || decision.type === 'BOUNDARY_APPLIED' || (decision.type === 'EVIDENCE_FRESH' && decision.inputIndex === 6))
        .map((decision) => `${decision.type}:${decision.inputIndex ?? decision.journalSeq}`)
      expect(sequence).toEqual(['EVIDENCE_NONE:4', 'BOUNDARY_APPLIED:5', 'EVIDENCE_NONE:5', 'BOUNDARY_APPLIED:6', 'EVIDENCE_FRESH:6'])
      expect(result.lastTrustedInputIndex).toBe(6)
      expect(result.flags).not.toContain('UNRESOLVED_GAP')
    })

    it('treats a BOUNDARY with a malformed acceptedInputIndexUpTo in a gap interval as unverified and never finalizes from it (scenario D)', () => {
      const result = replaySession({
        phase5Records: [
          p5Perception({ inputIndex: 0 }),
          p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
        ],
        journalEntries: [
          jPerception({ journalSeq: 1, inputIndex: 0 }),
          jBoundary({ journalSeq: 2, afterInputIndex: 0, controlsSeenUpTo: null, acceptedInputIndexUpTo: undefined }),
        ],
      })
      expect(result.flags).toContain('ANCHOR_INVALID')
      expect(decisionTypes(result)).toContain('BOUNDARY_REJECTED')
      expect(result.flags).toContain('UNRESOLVED_GAP')
      expect(result.flags).not.toContain('JOURNAL_GAP')
      expect(decisionTypes(result)).not.toContain('FINALIZED')
      expect(result.termination).toBe('UNVERIFIED')
    })

    it('lets no BOUNDARY or RECORD in the suffix of a control-gap advance or finalize the fold (scenario E)', () => {
      const result = replaySession({
        phase5Records: [
          p5Perception({ inputIndex: 0 }),
          p5Control({ inputIndex: 1 }),
          p5Perception({ inputIndex: 2, hostSeq: 2, frameId: 2 }),
        ],
        journalEntries: [
          jPerception({ journalSeq: 1, inputIndex: 0 }),
          jBoundary({ journalSeq: 2, boundaryType: 'PAUSED', afterInputIndex: 0, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 2 }),
          jBoundary({ journalSeq: 3, afterInputIndex: 0, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 2 }),
          jPerception({ journalSeq: 4, inputIndex: 2, frameId: 2 }),
        ],
      })
      expect(result.flags).toContain('CONTROL_GAP')
      expect(decisionTypes(result)).not.toContain('FINALIZED')
      expect(result.termination).toBe('UNVERIFIED')
      expect(result.lastTrustedInputIndex).toBe(0)
    })

    it('continues past a proven journal-gap and stops at a later proven control-gap in the same journal', () => {
      const result = replaySession({
        phase5Records: [
          p5Perception({ inputIndex: 0 }),
          p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
          p5Perception({ inputIndex: 2, hostSeq: 3, frameId: 3 }),
          p5Control({ inputIndex: 3 }),
          p5Perception({ inputIndex: 4, hostSeq: 4, frameId: 4 }),
        ],
        journalEntries: [
          jPerception({ journalSeq: 1, inputIndex: 0 }),
          jBoundary({ journalSeq: 2, boundaryType: 'PAUSED', afterInputIndex: 0, controlsSeenUpTo: null, acceptedInputIndexUpTo: 1 }),
          jPerception({ journalSeq: 3, inputIndex: 2, frameId: 3 }),
          jBoundary({ journalSeq: 4, boundaryType: 'PAUSED', afterInputIndex: 2, controlsSeenUpTo: 3, acceptedInputIndexUpTo: 4 }),
          jPerception({ journalSeq: 5, inputIndex: 4, frameId: 4 }),
        ],
      })
      expect(result.flags).toContain('JOURNAL_GAP')
      expect(result.flags).toContain('CONTROL_GAP')
      expect(result.decisions.some((decision) => decision.type === 'EVIDENCE_NONE' && decision.inputIndex === 1)).toBe(true)
      expect(result.lastTrustedInputIndex).toBe(2)
      expect(result.decisions.some((decision) => decision.inputIndex === 4)).toBe(false)
    })

    it('keeps an unwitnessed HOST_CONTROL gap conservative when only acceptedInputIndexUpTo covers it', () => {
      const result = replaySession({
        phase5Records: [
          p5Perception({ inputIndex: 0 }),
          p5Control({ inputIndex: 1 }),
          p5Perception({ inputIndex: 2, hostSeq: 2, frameId: 2 }),
        ],
        journalEntries: [
          jPerception({ journalSeq: 1, inputIndex: 0 }),
          jBoundary({ journalSeq: 2, boundaryType: 'PAUSED', afterInputIndex: 0, controlsSeenUpTo: null, acceptedInputIndexUpTo: 2 }),
          jPerception({ journalSeq: 3, inputIndex: 2, frameId: 2 }),
        ],
      })
      expect(result.flags).toContain('UNRESOLVED_GAP')
      expect(result.flags).not.toContain('CONTROL_GAP')
      expect(result.lastTrustedInputIndex).toBe(0)
    })

    it('produces deeply equal output for identical input with proven gaps (deterministic replay)', () => {
      const input = {
        phase5Records: [
          p5Perception({ inputIndex: 0 }),
          p5Perception({ inputIndex: 1, hostSeq: 2, frameId: 2 }),
          p5Perception({ inputIndex: 2, hostSeq: 3, frameId: 3 }),
        ],
        journalEntries: [
          jPerception({ journalSeq: 1, inputIndex: 0 }),
          jPerception({ journalSeq: 2, inputIndex: 2, frameId: 3 }),
          jBoundary({ journalSeq: 3, boundaryType: 'PAUSED', afterInputIndex: 0, controlsSeenUpTo: null, acceptedInputIndexUpTo: 2 }),
        ],
      }
      expect(replaySession(input)).toEqual(replaySession(input))
    })
  })
})
