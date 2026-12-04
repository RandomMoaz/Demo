import { describe, it, expect, vi, beforeEach } from 'vitest'
import { integrateSession } from '../src/lib/prayerSessionIntegration'
import { replaySession } from '../src/lib/prayerResolver'

// Call-through observation seam: both wrappers delegate to the real M1
// resolver and the real WP1 engine, recording only how the adapter uses
// them (replay invocation count and the exact engine event sequence).
const seam = vi.hoisted(() => ({ ingestKinds: [], replayCalls: 0 }))

vi.mock('../src/lib/prayerResolver', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    replaySession: (...args) => {
      seam.replayCalls += 1
      return actual.replaySession(...args)
    },
  }
})

vi.mock('../src/lib/prayerSequenceEngine', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    createPrayerSequenceEngine: (...args) => {
      const engineInstance = actual.createPrayerSequenceEngine(...args)
      const realIngest = engineInstance.ingest
      engineInstance.ingest = (event) => {
        seam.ingestKinds.push(event?.kind)
        return realIngest(event)
      }
      return engineInstance
    },
  }
})

beforeEach(() => {
  seam.ingestKinds.length = 0
  seam.replayCalls = 0
})

const CYCLE = ['QIYAM', 'RUKU', 'ITIDAL', 'SUJUD', 'JALSA', 'SECOND_SUJUD']

// Builds real M1 inputs (Phase 5 records + Journal entries) in accepted
// order, using the same fixture schemas as the M1 test suite. Boundary
// anchors are computed from the records reconciled so far, exactly as the
// M1 fold requires.
const createSessionBuilder = () => {
  const phase5Records = []
  const journalEntries = []
  let nextInputIndex = 0
  let nextJournalSeq = 1
  let nextFrameId = 1
  let lastControlInputIndex = null

  const builder = {
    evidence(posture, overrides = {}) {
      const inputIndex = nextInputIndex
      const sourceEpoch = overrides.sourceEpoch ?? 1
      phase5Records.push({
        kind: 'PERCEPTION', inputIndex, hostSeq: inputIndex + 1,
        frameId: nextFrameId, sourceEpoch, poseStatus: 'tracking',
      })
      journalEntries.push({
        entryType: 'RECORD', recordType: 'PERCEPTION', journalSeq: nextJournalSeq,
        inputIndex, frameId: nextFrameId, sourceEpoch,
        posture, candidate: posture, stable: true, recognizerStatus: 'candidate',
        ...(overrides.journal ?? {}),
      })
      nextInputIndex += 1
      nextJournalSeq += 1
      nextFrameId += 1
      return inputIndex
    },
    heldEvidence() {
      return builder.evidence('QIYAM', {
        journal: { candidate: 'UNKNOWN', stable: false, recognizerStatus: 'insufficient-evidence' },
      })
    },
    noneEvidence() {
      return builder.evidence('NONE', {
        journal: { candidate: 'UNKNOWN', stable: false, recognizerStatus: 'insufficient-evidence' },
      })
    },
    control() {
      const inputIndex = nextInputIndex
      phase5Records.push({
        kind: 'HOST_CONTROL', inputIndex, control: 'WORKER_RESTARTED',
        delegate: 'GPU', workerEpoch: 2,
      })
      journalEntries.push({
        entryType: 'RECORD', recordType: 'HOST_CONTROL', journalSeq: nextJournalSeq,
        inputIndex, control: 'WORKER_RESTARTED',
      })
      lastControlInputIndex = inputIndex
      nextInputIndex += 1
      nextJournalSeq += 1
      return inputIndex
    },
    boundary(boundaryType) {
      const lastInputIndex = nextInputIndex - 1
      journalEntries.push({
        entryType: 'BOUNDARY', boundaryType, journalSeq: nextJournalSeq,
        afterInputIndex: lastInputIndex, controlsSeenUpTo: lastControlInputIndex,
        acceptedInputIndexUpTo: lastInputIndex,
      })
      nextJournalSeq += 1
    },
    cycle(stages = CYCLE, overrides = {}) {
      const indexes = stages.map((stage) => builder.evidence(stage, overrides))
      return indexes[indexes.length - 1]
    },
    build() {
      return { phase5Records, journalEntries }
    },
  }
  return builder
}

const noteTypes = (engine) => engine.notes.map((note) => note.type)

describe('prayerSessionIntegration integrateSession', () => {
  it('completes two verified rakahs with synthetic tasleem and trusted finalization', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.evidence('JALSA')
    builder.cycle()
    const sittingIndex = builder.evidence('JALSA')
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: sittingIndex }],
    })
    expect(result.prayerCompletion).toBe('COMPLETED')
    expect(result.tasleemSource).toBe('SYNTHETIC_FIXTURE')
    expect(result.tasleemMarkersApplied).toBe(1)
    expect(result.engine.tasleemObserved).toBe(true)
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['VERIFIED', 'VERIFIED'])
    expect(result.engine.sittings.map((sitting) => sitting.resolution)).toEqual(['INTERMEDIATE', 'FINAL'])
  })

  it('keeps the M1 result intact with exactly six fields and NOT_EVALUATED completion', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession(builder.build())
    expect(Object.keys(result.m1).sort()).toEqual([
      'decisions', 'flags', 'integrity', 'lastTrustedInputIndex', 'prayerCompletion', 'termination',
    ])
    expect(result.m1.prayerCompletion).toBe('NOT_EVALUATED')
    expect(result.m1.termination).toBe('FINALIZED')
    expect(result.prayerCompletion).toBe('INCOMPLETE')
  })

  it('forwards fresh evidence to the engine and held evidence as a non-advancing condition', () => {
    const builder = createSessionBuilder()
    builder.heldEvidence()
    builder.cycle()
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession(builder.build())
    expect(result.m1.decisions.map((decision) => decision.type)).toContain('EVIDENCE_HELD')
    expect(noteTypes(result.engine)).toContain('INSUFFICIENT_EVIDENCE')
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['VERIFIED'])
  })

  it('forwards a NONE record as an insufficient-evidence condition that does not advance the cycle', () => {
    const builder = createSessionBuilder()
    builder.evidence('QIYAM')
    builder.noneEvidence()
    for (const stage of CYCLE.slice(1)) builder.evidence(stage)
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession(builder.build())
    expect(result.m1.decisions.map((decision) => decision.type)).toContain('EVIDENCE_NONE')
    expect(noteTypes(result.engine)).toContain('INSUFFICIENT_EVIDENCE')
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['VERIFIED'])
  })

  it('forwards nothing for a record the fold cannot reconcile', () => {
    const builder = createSessionBuilder()
    builder.evidence('QIYAM')
    const input = builder.build()
    input.phase5Records.push({
      kind: 'PERCEPTION', inputIndex: 1, hostSeq: 2, frameId: 2, sourceEpoch: 1, poseStatus: 'tracking',
    })
    const result = integrateSession(input)
    expect(result.m1.flags).toContain('UNRESOLVED_GAP')
    expect(result.engine.openCycle).not.toBeNull()
    expect(result.engine.openCycle.stagesObserved).toEqual(['QIYAM'])
    expect(noteTypes(result.engine)).not.toContain('INSUFFICIENT_EVIDENCE')
    expect(result.prayerCompletion).toBe('NOT_EVALUATED')
  })

  it('preserves decision order across evidence, pause, and resume', () => {
    const builder = createSessionBuilder()
    builder.evidence('QIYAM')
    builder.evidence('RUKU')
    builder.boundary('PAUSED')
    builder.boundary('RESUMED')
    for (const stage of CYCLE.slice(2)) builder.evidence(stage)
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession(builder.build())
    expect(result.m1.decisions.map((decision) => decision.type)).toEqual([
      'EVIDENCE_FRESH', 'EVIDENCE_FRESH',
      'BOUNDARY_APPLIED', 'BOUNDARY_APPLIED', 'CONTINUITY_BREAK',
      'EVIDENCE_FRESH', 'EVIDENCE_FRESH', 'EVIDENCE_FRESH', 'EVIDENCE_FRESH',
      'FINALIZED',
    ])
    expect(seam.ingestKinds).toEqual([
      'EVIDENCE', 'EVIDENCE', 'PAUSED', 'RESUMED',
      'EVIDENCE', 'EVIDENCE', 'EVIDENCE', 'EVIDENCE', 'SESSION_FINALIZED',
    ])
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['VERIFIED'])
    expect(result.engine.sittings).toEqual([])
  })

  it('does not forward stale-epoch evidence after a worker restart', () => {
    const builder = createSessionBuilder()
    builder.evidence('QIYAM')
    builder.control()
    builder.evidence('RUKU')
    builder.cycle(CYCLE, { sourceEpoch: 2 })
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession(builder.build())
    expect(result.m1.decisions.map((decision) => decision.type)).toContain('EVIDENCE_STALE_EPOCH')
    expect(noteTypes(result.engine)).not.toContain('PARTIAL_SEQUENCE_OBSERVED')
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['UNVERIFIED', 'VERIFIED'])
  })

  it('sends the epoch change before the evidence that carries the new epoch', () => {
    const builder = createSessionBuilder()
    builder.evidence('QIYAM')
    builder.evidence('RUKU')
    builder.evidence('ITIDAL', { sourceEpoch: 2 })
    const result = integrateSession(builder.build())
    const types = noteTypes(result.engine)
    expect(types.indexOf('CONTINUITY_BREAK')).toBeGreaterThanOrEqual(0)
    expect(types.indexOf('CONTINUITY_BREAK')).toBeLessThan(types.indexOf('PARTIAL_SEQUENCE_OBSERVED'))
    expect(result.engine.ledger[0].status).toBe('UNVERIFIED')
    expect(result.engine.ledger[0].reasons[0]).toMatch(/continuity break/)
  })

  it('forwards exactly one worker-restart break and never resurrects the old-epoch cycle', () => {
    const builder = createSessionBuilder()
    builder.evidence('QIYAM')
    builder.evidence('RUKU')
    builder.control()
    builder.cycle(CYCLE, { sourceEpoch: 2 })
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession(builder.build())
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['UNVERIFIED', 'VERIFIED'])
    expect(result.engine.ledger[0].reasons[0]).toMatch(/continuity break/)
    // One break from the forwarded WORKER_RESTARTED plus the frozen WP1
    // engine's documented internal epoch note on the first new-epoch
    // evidence; no further breaks.
    expect(noteTypes(result.engine).filter((type) => type === 'CONTINUITY_BREAK')).toHaveLength(2)
  })

  it('forwards finalization exactly once and ignores post-finalization records', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.boundary('SESSION_FINALIZED')
    const input = builder.build()
    input.phase5Records.push({
      kind: 'PERCEPTION', inputIndex: 6, hostSeq: 7, frameId: 7, sourceEpoch: 1, poseStatus: 'tracking',
    })
    input.journalEntries.push({
      entryType: 'RECORD', recordType: 'PERCEPTION', journalSeq: 8, inputIndex: 6,
      frameId: 7, sourceEpoch: 1, posture: 'QIYAM', candidate: 'QIYAM',
      stable: true, recognizerStatus: 'candidate',
    })
    const result = integrateSession(input)
    expect(result.engine.finalized).toBe(true)
    expect(result.engine.ignoredAfterFreezeCount).toBe(0)
    expect(result.engine.ledger).toHaveLength(1)
    expect(result.engine.openCycle).toBeNull()
    expect(result.prayerCompletion).toBe('INCOMPLETE')
  })

  it('returns NOT_EVALUATED and leaves the ledger unfrozen without a qualifying finalization', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    const result = integrateSession(builder.build())
    expect(result.prayerCompletion).toBe('NOT_EVALUATED')
    expect(result.engine.finalized).toBe(false)
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['VERIFIED'])
  })

  it('returns INCOMPLETE when finalized without tasleem', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.evidence('JALSA')
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession(builder.build())
    expect(result.prayerCompletion).toBe('INCOMPLETE')
    expect(result.engine.tasleemObserved).toBe(false)
    expect(result.engine.sittings[0].resolution).toBe('UNCERTAIN')
  })

  it('returns UNVERIFIED when tasleem is observed but a rakah is unverified', () => {
    const builder = createSessionBuilder()
    builder.evidence('QIYAM')
    builder.evidence('RUKU')
    builder.evidence('SUJUD')
    builder.cycle()
    const sittingIndex = builder.evidence('TASHAHHUD')
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: sittingIndex }],
    })
    expect(result.prayerCompletion).toBe('UNVERIFIED')
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['UNVERIFIED', 'VERIFIED'])
  })

  it('does not let an out-of-context tasleem marker create tasleem with zero rakahs', () => {
    const builder = createSessionBuilder()
    const onlyIndex = builder.evidence('QIYAM')
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: onlyIndex }],
    })
    // The marker is delivered, but the frozen WP1 engine only observes
    // tasleem from a post-cycle sitting, which implies a ledger entry;
    // the zero-rakah UNVERIFIED branch is therefore defensive only.
    expect(result.tasleemMarkersApplied).toBe(1)
    expect(seam.ingestKinds.filter((kind) => kind === 'TASLEEM_DETECTED')).toHaveLength(1)
    expect(result.engine.tasleemObserved).toBe(false)
    expect(result.prayerCompletion).toBe('INCOMPLETE')
  })

  it('returns COMPLETED for a single verified rakah with tasleem and finalization', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    const sittingIndex = builder.evidence('TASHAHHUD')
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: sittingIndex }],
    })
    expect(result.prayerCompletion).toBe('COMPLETED')
    expect(result.engine.sittings[0].resolution).toBe('FINAL')
  })

  it('does not let a continuity break between verified cycles prevent COMPLETED', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.cycle(CYCLE, { sourceEpoch: 2 })
    const sittingIndex = builder.evidence('JALSA', { sourceEpoch: 2 })
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: sittingIndex }],
    })
    expect(result.prayerCompletion).toBe('COMPLETED')
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['VERIFIED', 'VERIFIED'])
  })

  it('cannot observe tasleem when no fixture markers are supplied', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.evidence('JALSA')
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession(builder.build())
    expect(result.tasleemSource).toBe('NONE')
    expect(result.tasleemMarkersApplied).toBe(0)
    expect(result.engine.tasleemObserved).toBe(false)
    expect(result.prayerCompletion).toBe('INCOMPLETE')
  })

  it('does not apply a marker whose input index was never forwarded', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.evidence('JALSA')
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: 99 }],
    })
    expect(result.tasleemSource).toBe('SYNTHETIC_FIXTURE')
    expect(result.tasleemMarkersApplied).toBe(0)
    expect(result.engine.tasleemObserved).toBe(false)
    expect(result.prayerCompletion).toBe('INCOMPLETE')
  })

  it('never treats RAISED_HANDS evidence as tasleem or completion', () => {
    const builder = createSessionBuilder()
    builder.cycle(['QIYAM', 'RUKU', 'ITIDAL', 'SUJUD', 'JALSA', 'SECOND_SUJUD'])
    builder.evidence('RAISED_HANDS')
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession(builder.build())
    expect(result.engine.tasleemObserved).toBe(false)
    expect(result.prayerCompletion).toBe('INCOMPLETE')
  })

  it('produces deep-equal deterministic results for identical inputs', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    const sittingIndex = builder.evidence('JALSA')
    builder.boundary('SESSION_FINALIZED')
    const input = { ...builder.build(), tasleemEvents: [{ afterInputIndex: sittingIndex }] }
    const first = integrateSession(input)
    const second = integrateSession(input)
    expect(second).toEqual(first)
    expect(first.prayerCompletion).toBe('COMPLETED')
  })

  it('rejects malformed fixture markers safely without applying or throwing', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.evidence('JALSA')
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [null, {}, { afterInputIndex: -1 }, { afterInputIndex: 1.5 }, { afterInputIndex: '6' }, 'marker'],
    })
    expect(result.tasleemSource).toBe('SYNTHETIC_FIXTURE')
    expect(result.tasleemMarkersApplied).toBe(0)
    expect(result.engine.tasleemObserved).toBe(false)
    const nonArray = integrateSession({ ...builder.build(), tasleemEvents: 'not-an-array' })
    expect(nonArray.tasleemSource).toBe('NONE')
    expect(nonArray.tasleemMarkersApplied).toBe(0)
  })

  it('delivers a marker on an epoch-change record exactly once, after both paired events (F1)', () => {
    const builder = createSessionBuilder()
    builder.evidence('QIYAM')
    builder.evidence('RUKU')
    const epochChangeIndex = builder.evidence('SUJUD', { sourceEpoch: 2 })
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: epochChangeIndex }],
    })
    expect(seam.ingestKinds).toEqual([
      'EVIDENCE', 'EVIDENCE', 'EPOCH_CHANGED', 'EVIDENCE', 'TASLEEM_DETECTED',
    ])
    expect(result.tasleemMarkersApplied).toBe(1)
    const tasleemNotes = result.engine.notes.filter((note) => /tasleem event/.test(note.detail))
    expect(tasleemNotes).toHaveLength(1)
  })

  it('deduplicates identical markers for the same input index into one delivery', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    const sittingIndex = builder.evidence('JALSA')
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: sittingIndex }, { afterInputIndex: sittingIndex }],
    })
    expect(result.tasleemMarkersApplied).toBe(1)
    expect(seam.ingestKinds.filter((kind) => kind === 'TASLEEM_DETECTED')).toHaveLength(1)
    expect(result.prayerCompletion).toBe('COMPLETED')
  })

  it('ignores a later marker once WP1 has already accepted tasleem', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    const firstSittingIndex = builder.evidence('JALSA')
    builder.cycle()
    const laterIndex = builder.evidence('JALSA')
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: firstSittingIndex }, { afterInputIndex: laterIndex }],
    })
    expect(result.tasleemMarkersApplied).toBe(1)
    expect(seam.ingestKinds.filter((kind) => kind === 'TASLEEM_DETECTED')).toHaveLength(1)
    expect(result.prayerCompletion).toBe('COMPLETED')
  })

  it('does not deliver a marker attached to a post-finalization record', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.boundary('SESSION_FINALIZED')
    const input = builder.build()
    input.phase5Records.push({
      kind: 'PERCEPTION', inputIndex: 6, hostSeq: 7, frameId: 7, sourceEpoch: 1, poseStatus: 'tracking',
    })
    input.journalEntries.push({
      entryType: 'RECORD', recordType: 'PERCEPTION', journalSeq: 8, inputIndex: 6,
      frameId: 7, sourceEpoch: 1, posture: 'QIYAM', candidate: 'QIYAM',
      stable: true, recognizerStatus: 'candidate',
    })
    const result = integrateSession({ ...input, tasleemEvents: [{ afterInputIndex: 6 }] })
    expect(result.tasleemMarkersApplied).toBe(0)
    expect(seam.ingestKinds).not.toContain('TASLEEM_DETECTED')
    expect(result.engine.tasleemObserved).toBe(false)
  })

  it('does not deliver a marker attached to a stale-epoch record', () => {
    const builder = createSessionBuilder()
    builder.evidence('QIYAM')
    builder.control()
    const staleIndex = builder.evidence('RUKU')
    builder.cycle(CYCLE, { sourceEpoch: 2 })
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: staleIndex }],
    })
    expect(result.m1.decisions.map((decision) => decision.type)).toContain('EVIDENCE_STALE_EPOCH')
    expect(result.tasleemMarkersApplied).toBe(0)
    expect(seam.ingestKinds).not.toContain('TASLEEM_DETECTED')
  })

  it('calls replaySession exactly once per integration', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.boundary('SESSION_FINALIZED')
    integrateSession(builder.build())
    expect(seam.replayCalls).toBe(1)
  })

  it('does not mutate the supplied records, entries, or fixture markers', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    const sittingIndex = builder.evidence('JALSA')
    builder.boundary('SESSION_FINALIZED')
    const input = { ...builder.build(), tasleemEvents: [{ afterInputIndex: sittingIndex }] }
    const snapshot = JSON.parse(JSON.stringify(input))
    integrateSession(input)
    expect(input).toEqual(snapshot)
  })

  it('returns an M1 result identical to a direct replaySession call on the same inputs', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.boundary('SESSION_FINALIZED')
    const input = builder.build()
    const result = integrateSession(input)
    expect(result.m1).toEqual(replaySession(input))
    expect(result.m1.prayerCompletion).toBe('NOT_EVALUATED')
  })

  it('maps worker restart from the Phase 5 record kind and control, not from decision text', () => {
    const builder = createSessionBuilder()
    builder.evidence('QIYAM')
    builder.evidence('RUKU')
    builder.control()
    builder.cycle(CYCLE, { sourceEpoch: 2 })
    builder.boundary('SESSION_FINALIZED')
    integrateSession(builder.build())
    expect(seam.ingestKinds.filter((kind) => kind === 'WORKER_RESTARTED')).toHaveLength(1)
    expect(seam.ingestKinds).not.toContain('EPOCH_CHANGED')
  })

  it('delivers a marker attached to a forwarded EVIDENCE_HELD record once, after its evidence event', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.evidence('JALSA')
    const heldIndex = builder.heldEvidence()
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: heldIndex }],
    })
    const heldDecision = result.m1.decisions.find((decision) => decision.inputIndex === heldIndex)
    expect(heldDecision.type).toBe('EVIDENCE_HELD')
    expect(seam.ingestKinds).toEqual([
      'EVIDENCE', 'EVIDENCE', 'EVIDENCE', 'EVIDENCE', 'EVIDENCE', 'EVIDENCE',
      'EVIDENCE', 'EVIDENCE', 'TASLEEM_DETECTED', 'SESSION_FINALIZED',
    ])
    // Delivery is counted once; acceptance is a separate WP1 decision:
    // the held evidence preserved the genuinely pending sitting, so WP1
    // accepts the tasleem against it.
    expect(result.tasleemMarkersApplied).toBe(1)
    expect(noteTypes(result.engine)).toContain('INSUFFICIENT_EVIDENCE')
    expect(result.engine.tasleemObserved).toBe(true)
    expect(result.engine.sittings.map((sitting) => sitting.resolution)).toEqual(['FINAL'])
    expect(result.engine.ledger).toHaveLength(1)
    expect(result.engine.ledger[0].status).toBe('VERIFIED')
    expect(result.prayerCompletion).toBe('COMPLETED')
  })

  it('delivers a marker attached to a forwarded EVIDENCE_NONE record once, after its evidence event', () => {
    const builder = createSessionBuilder()
    builder.cycle()
    builder.evidence('JALSA')
    const noneIndex = builder.noneEvidence()
    builder.boundary('SESSION_FINALIZED')
    const result = integrateSession({
      ...builder.build(),
      tasleemEvents: [{ afterInputIndex: noneIndex }],
    })
    const noneDecision = result.m1.decisions.find((decision) => decision.inputIndex === noneIndex)
    expect(noneDecision.type).toBe('EVIDENCE_NONE')
    expect(seam.ingestKinds).toEqual([
      'EVIDENCE', 'EVIDENCE', 'EVIDENCE', 'EVIDENCE', 'EVIDENCE', 'EVIDENCE',
      'EVIDENCE', 'EVIDENCE', 'TASLEEM_DETECTED', 'SESSION_FINALIZED',
    ])
    // Delivery is counted once; acceptance is a separate WP1 decision:
    // the NONE evidence preserved the genuinely pending sitting, so WP1
    // accepts the tasleem against it.
    expect(result.tasleemMarkersApplied).toBe(1)
    expect(noteTypes(result.engine)).toContain('INSUFFICIENT_EVIDENCE')
    expect(result.engine.tasleemObserved).toBe(true)
    expect(result.engine.sittings.map((sitting) => sitting.resolution)).toEqual(['FINAL'])
    expect(result.engine.ledger).toHaveLength(1)
    expect(result.engine.ledger[0].status).toBe('VERIFIED')
    expect(result.prayerCompletion).toBe('COMPLETED')
  })

  describe('proven gaps (WP-M3-3, P-09)', () => {
    // Hand-built M1 inputs in the M1 fixture schemas: a gap is a Phase 5
    // record with no Journal RECORD, proven by a SESSION_FINALIZED
    // boundary whose afterInputIndex precedes it and whose
    // acceptedInputIndexUpTo covers it.
    const gapP5Perception = (inputIndex) => ({
      kind: 'PERCEPTION', inputIndex, hostSeq: inputIndex + 1,
      frameId: inputIndex + 1, sourceEpoch: 1, poseStatus: 'tracking',
    })
    const gapJPerception = (journalSeq, inputIndex, posture) => ({
      entryType: 'RECORD', recordType: 'PERCEPTION', journalSeq,
      inputIndex, frameId: inputIndex + 1, sourceEpoch: 1,
      posture, candidate: posture, stable: true, recognizerStatus: 'candidate',
    })
    const gapBoundary = (journalSeq, { afterInputIndex, controlsSeenUpTo = null, acceptedInputIndexUpTo }) => ({
      entryType: 'BOUNDARY', boundaryType: 'SESSION_FINALIZED', journalSeq,
      afterInputIndex, controlsSeenUpTo, acceptedInputIndexUpTo,
    })

    const makeNonStageGapInput = () => {
      const phase5Records = [0, 1, 2, 3, 4, 5, 6].map(gapP5Perception)
      const journalEntries = [
        gapJPerception(1, 0, 'QIYAM'),
        gapJPerception(2, 1, 'RUKU'),
        gapJPerception(3, 2, 'ITIDAL'),
        gapJPerception(4, 4, 'SUJUD'),
        gapJPerception(5, 5, 'JALSA'),
        gapJPerception(6, 6, 'SECOND_SUJUD'),
        gapBoundary(7, { afterInputIndex: 2, acceptedInputIndexUpTo: 6 }),
      ]
      return { phase5Records, journalEntries }
    }

    it('forwards a journal-gap on a non-stage frame as non-advancing insufficient evidence and still verifies the rakah', () => {
      const result = integrateSession(makeNonStageGapInput())
      expect(result.m1.flags).toContain('JOURNAL_GAP')
      const gapDecision = result.m1.decisions.find((decision) => decision.inputIndex === 3)
      expect(gapDecision.type).toBe('EVIDENCE_NONE')
      expect(gapDecision.journalSeq).toBe(null)
      expect(seam.ingestKinds.filter((kind) => kind === 'EVIDENCE')).toHaveLength(7)
      expect(noteTypes(result.engine)).toContain('INSUFFICIENT_EVIDENCE')
      expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['VERIFIED'])
      expect(result.m1.termination).toBe('FINALIZED')
      expect(result.prayerCompletion).toBe('INCOMPLETE')
    })

    it('never fabricates a stage from a journal-gap on the SUJUD frame: the cycle closes UNVERIFIED', () => {
      const phase5Records = [0, 1, 2, 3, 4, 5].map(gapP5Perception)
      const journalEntries = [
        gapJPerception(1, 0, 'QIYAM'),
        gapJPerception(2, 1, 'RUKU'),
        gapJPerception(3, 2, 'ITIDAL'),
        gapJPerception(4, 4, 'JALSA'),
        gapJPerception(5, 5, 'SECOND_SUJUD'),
        gapBoundary(6, { afterInputIndex: 2, acceptedInputIndexUpTo: 5 }),
      ]
      const result = integrateSession({ phase5Records, journalEntries })
      expect(result.m1.flags).toContain('JOURNAL_GAP')
      expect(result.engine.ledger).toHaveLength(1)
      expect(result.engine.ledger[0].status).toBe('UNVERIFIED')
      expect(result.engine.ledger[0].stagesObserved).not.toContain('SUJUD')
      expect(result.engine.ledger[0].reasons.join(' ')).toContain('SUJUD')
      expect(result.prayerCompletion).toBe('INCOMPLETE')
    })

    it('stops at a proven control-gap: nothing past the cutoff reaches the engine and completion is NOT_EVALUATED', () => {
      const phase5Records = [
        gapP5Perception(0),
        { kind: 'HOST_CONTROL', inputIndex: 1, control: 'WORKER_RESTARTED', delegate: 'GPU', workerEpoch: 2 },
        gapP5Perception(2),
      ]
      const journalEntries = [
        gapJPerception(1, 0, 'QIYAM'),
        gapJPerception(2, 2, 'RUKU'),
        gapBoundary(3, { afterInputIndex: 0, controlsSeenUpTo: 1, acceptedInputIndexUpTo: 2 }),
      ]
      const result = integrateSession({ phase5Records, journalEntries })
      expect(result.m1.flags).toContain('CONTROL_GAP')
      expect(result.m1.termination).toBe('UNVERIFIED')
      expect(result.m1.lastTrustedInputIndex).toBe(0)
      expect(seam.ingestKinds).toEqual(['EVIDENCE'])
      expect(result.engine.finalized).toBe(false)
      expect(result.engine.openCycle?.stagesObserved).toEqual(['QIYAM'])
      expect(result.engine.ledger).toEqual([])
      expect(result.prayerCompletion).toBe('NOT_EVALUATED')
    })

    it('delivers a tasleem marker anchored to a gap-derived NONE index exactly once, after its evidence event', () => {
      const phase5Records = [0, 1, 2, 3, 4, 5, 6, 7].map(gapP5Perception)
      const journalEntries = [
        ...CYCLE.map((posture, inputIndex) => gapJPerception(inputIndex + 1, inputIndex, posture)),
        gapJPerception(7, 6, 'JALSA'),
        gapBoundary(8, { afterInputIndex: 6, acceptedInputIndexUpTo: 7 }),
      ]
      const result = integrateSession({
        phase5Records, journalEntries,
        tasleemEvents: [{ afterInputIndex: 7 }],
      })
      expect(result.m1.flags).toContain('JOURNAL_GAP')
      expect(result.tasleemMarkersApplied).toBe(1)
      expect(result.engine.tasleemObserved).toBe(true)
      expect(result.engine.sittings.map((sitting) => sitting.resolution)).toEqual(['FINAL'])
      expect(seam.ingestKinds.slice(-3)).toEqual(['EVIDENCE', 'TASLEEM_DETECTED', 'SESSION_FINALIZED'])
      expect(result.prayerCompletion).toBe('COMPLETED')
    })

    it('produces deeply equal output for identical input with a proven journal-gap (deterministic replay)', () => {
      expect(integrateSession(makeNonStageGapInput())).toEqual(integrateSession(makeNonStageGapInput()))
    })
  })
})
