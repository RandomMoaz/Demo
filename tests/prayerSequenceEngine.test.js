import { describe, expect, it } from 'vitest'
import { createPrayerSequenceEngine, RAKA_STAGE_ORDER } from '../src/lib/prayerSequenceEngine'

const fresh = (posture, sourceEpoch = 1) => ({
  kind: 'EVIDENCE',
  posture,
  candidate: posture,
  stable: true,
  recognizerStatus: 'candidate',
  sourceEpoch,
})

const held = (recognizerStatus = 'insufficient-evidence', sourceEpoch = 1) => ({
  kind: 'EVIDENCE',
  posture: 'NONE',
  candidate: 'UNKNOWN',
  stable: false,
  recognizerStatus,
  sourceEpoch,
})

const feedAll = (engine, events) => events.forEach((event) => engine.ingest(event))
const feedCycle = (engine, sourceEpoch = 1) => feedAll(engine, RAKA_STAGE_ORDER.map((stage) => fresh(stage, sourceEpoch)))
const feedCycleThenSitting = (engine, sourceEpoch = 1) => {
  feedCycle(engine, sourceEpoch)
  engine.ingest(fresh('JALSA', sourceEpoch))
}

describe('WP1 prayer sequence engine', () => {
  it('verifies a rakah when all six stages are observed in order', () => {
    const engine = createPrayerSequenceEngine()
    feedCycle(engine)
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger).toHaveLength(1)
    expect(snapshot.ledger[0]).toMatchObject({ rakah: 1, status: 'VERIFIED', stagesObserved: [...RAKA_STAGE_ORDER] })
    expect(snapshot.openCycle).toBeNull()
    expect(snapshot.mode).toBe('OBSERVING')
  })

  it('does not open a cycle without an observed QIYAM', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [fresh('RUKU'), fresh('ITIDAL'), fresh('SUJUD')])
    const snapshot = engine.getSnapshot()
    expect(snapshot.openCycle).toBeNull()
    expect(snapshot.ledger).toHaveLength(0)
  })

  it('keeps mid-cycle evidence before QIYAM partial and unverifiable', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [fresh('SUJUD'), fresh('JALSA'), fresh('SECOND_SUJUD')])
    let snapshot = engine.getSnapshot()
    expect(snapshot.openCycle).toBeNull()
    expect(snapshot.ledger).toHaveLength(0)
    expect(snapshot.notes.some((note) => note.type === 'PARTIAL_SEQUENCE_OBSERVED')).toBe(true)
    feedCycle(engine)
    snapshot = engine.getSnapshot()
    expect(snapshot.ledger).toHaveLength(1)
    expect(snapshot.ledger[0]).toMatchObject({ rakah: 1, status: 'VERIFIED' })
  })

  it.each([
    ['RUKU', ['QIYAM', 'ITIDAL']],
    ['ITIDAL', ['QIYAM', 'RUKU', 'SUJUD']],
    ['SUJUD', ['QIYAM', 'RUKU', 'ITIDAL', 'JALSA']],
    ['JALSA', ['QIYAM', 'RUKU', 'ITIDAL', 'SUJUD', 'SECOND_SUJUD']],
    ['SECOND_SUJUD', ['QIYAM', 'RUKU', 'ITIDAL', 'SUJUD', 'JALSA', 'QIYAM']],
  ])('closes the cycle UNVERIFIED when stage %s is omitted', (omittedStage, stream) => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, stream.map((posture) => fresh(posture)))
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger).toHaveLength(1)
    expect(snapshot.ledger[0].status).toBe('UNVERIFIED')
    expect(snapshot.ledger[0].reasons.join(' ')).toContain(omittedStage)
  })

  it('tolerates insertions when every required stage is still observed in order', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [
      fresh('QIYAM'), fresh('RAISED_HANDS'), fresh('RUKU'), fresh('ITIDAL'),
      fresh('RUKU'), fresh('SUJUD'), fresh('TASHAHHUD'), fresh('SECOND_SUJUD'),
    ])
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger[0]).toMatchObject({ status: 'VERIFIED', stagesObserved: [...RAKA_STAGE_ORDER] })
    expect(snapshot.notes.some((note) => note.type === 'UNEXPECTED_TRANSITION')).toBe(true)
  })

  it('re-processes arriving QIYAM exactly once after omission closure', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [fresh('QIYAM'), fresh('RUKU'), fresh('QIYAM')])
    let snapshot = engine.getSnapshot()
    expect(snapshot.ledger).toHaveLength(1)
    expect(snapshot.ledger[0].status).toBe('UNVERIFIED')
    expect(snapshot.openCycle).toMatchObject({ rakah: 2, stagesObserved: ['QIYAM'] })
    feedAll(engine, [fresh('RUKU'), fresh('ITIDAL'), fresh('SUJUD'), fresh('JALSA'), fresh('SECOND_SUJUD')])
    snapshot = engine.getSnapshot()
    expect(snapshot.ledger).toHaveLength(2)
    expect(snapshot.ledger[1]).toMatchObject({ rakah: 2, status: 'VERIFIED' })
  })

  it('treats duplicate committed stage evidence as an idempotent no-op', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [
      fresh('QIYAM'), fresh('QIYAM'), fresh('RUKU'), fresh('RUKU'),
      fresh('ITIDAL'), fresh('SUJUD'), fresh('SUJUD'), fresh('JALSA'), fresh('JALSA'), fresh('SECOND_SUJUD'),
    ])
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger).toHaveLength(1)
    expect(snapshot.ledger[0]).toMatchObject({ status: 'VERIFIED', stagesObserved: [...RAKA_STAGE_ORDER] })
  })

  it('counts successive rakahs separately without double-counting', () => {
    const engine = createPrayerSequenceEngine()
    feedCycle(engine)
    feedCycle(engine)
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger.map((entry) => [entry.rakah, entry.status])).toEqual([[1, 'VERIFIED'], [2, 'VERIFIED']])
  })

  it('holds the expected stage across an observation gap and continues on the expected stage', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [fresh('QIYAM'), held(), held('tracking-unavailable'), fresh('RUKU'), fresh('ITIDAL'), fresh('SUJUD'), fresh('JALSA'), fresh('SECOND_SUJUD')])
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger[0].status).toBe('VERIFIED')
    expect(snapshot.notes.some((note) => note.type === 'INSUFFICIENT_EVIDENCE')).toBe(true)
    expect(snapshot.notes.some((note) => note.type === 'TRACKING_UNAVAILABLE')).toBe(true)
  })

  it('closes the cycle as an omission when a later stage arrives after a gap', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [fresh('QIYAM'), held('tracking-unavailable'), fresh('ITIDAL')])
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger[0].status).toBe('UNVERIFIED')
    expect(snapshot.ledger[0].reasons.join(' ')).toContain('RUKU')
    expect(snapshot.openCycle).toBeNull()
  })

  it('never advances on held or non-fresh evidence', () => {
    const engine = createPrayerSequenceEngine()
    engine.ingest(fresh('QIYAM'))
    engine.ingest({ kind: 'EVIDENCE', posture: 'RUKU', candidate: 'UNKNOWN', stable: false, recognizerStatus: 'candidate', sourceEpoch: 1 })
    engine.ingest({ kind: 'EVIDENCE', posture: 'RUKU', candidate: 'RUKU', stable: true, recognizerStatus: 'ambiguous', sourceEpoch: 1 })
    const snapshot = engine.getSnapshot()
    expect(snapshot.openCycle).toMatchObject({ stagesObserved: ['QIYAM'] })
    expect(snapshot.expectedStage).toBe('RUKU')
  })

  it('preserves an open cycle across pause and resume boundaries', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [fresh('QIYAM'), fresh('RUKU'), { kind: 'PAUSED' }, { kind: 'RESUMED' }, fresh('ITIDAL'), fresh('SUJUD'), fresh('JALSA'), fresh('SECOND_SUJUD')])
    expect(engine.getSnapshot().ledger[0].status).toBe('VERIFIED')
  })

  it('closes an open cycle UNVERIFIED on sourceEpoch change and never bridges the gap', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [fresh('QIYAM', 1), fresh('RUKU', 1), { kind: 'EPOCH_CHANGED', sourceEpoch: 2 }, fresh('ITIDAL', 2), fresh('SUJUD', 2)])
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger).toHaveLength(1)
    expect(snapshot.ledger[0].status).toBe('UNVERIFIED')
    expect(snapshot.openCycle).toBeNull()
    expect(snapshot.notes.some((note) => note.type === 'CONTINUITY_BREAK')).toBe(true)
  })

  it('treats an epoch change carried on evidence as a break before processing that evidence', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [fresh('QIYAM', 1), fresh('RUKU', 2)])
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger[0].status).toBe('UNVERIFIED')
    expect(snapshot.openCycle).toBeNull()
  })

  it('establishes SITTING_PENDING only from post-cycle sitting evidence', () => {
    const engine = createPrayerSequenceEngine()
    engine.ingest(fresh('JALSA'))
    expect(engine.getSnapshot().sittingPending).toBe(false)
    feedCycleThenSitting(engine)
    expect(engine.getSnapshot().sittingPending).toBe(true)
  })

  it('does not establish sitting after a continuity break intervenes', () => {
    const engine = createPrayerSequenceEngine()
    feedCycle(engine)
    engine.ingest({ kind: 'EPOCH_CHANGED', sourceEpoch: 2 })
    engine.ingest(fresh('JALSA', 2))
    expect(engine.getSnapshot().sittingPending).toBe(false)
  })

  it.each([
    ['insufficient evidence', (engine) => engine.ingest(held())],
    ['tracking unavailable', (engine) => engine.ingest(held('tracking-unavailable'))],
    ['pause and resume', (engine) => { engine.ingest({ kind: 'PAUSED' }); engine.ingest({ kind: 'RESUMED' }) }],
  ])('preserves SITTING_PENDING across %s', (_label, interrupt) => {
    const engine = createPrayerSequenceEngine()
    feedCycleThenSitting(engine)
    interrupt(engine)
    expect(engine.getSnapshot().sittingPending).toBe(true)
  })

  it('re-confirms a pending sitting with fresh sitting evidence after recovery', () => {
    const engine = createPrayerSequenceEngine()
    feedCycleThenSitting(engine)
    engine.ingest(held('tracking-unavailable'))
    engine.ingest(fresh('TASHAHHUD'))
    const snapshot = engine.getSnapshot()
    expect(snapshot.sittingPending).toBe(true)
    expect(snapshot.sittings).toHaveLength(0)
  })

  it('resolves a pending sitting as intermediate when QIYAM opens the next cycle', () => {
    const engine = createPrayerSequenceEngine()
    feedCycleThenSitting(engine)
    engine.ingest(fresh('QIYAM'))
    const snapshot = engine.getSnapshot()
    expect(snapshot.sittings).toMatchObject([{ afterRakah: 1, resolution: 'INTERMEDIATE' }])
    expect(snapshot.openCycle).toMatchObject({ rakah: 2, stagesObserved: ['QIYAM'] })
  })

  it('resolves a pending sitting as final on a synthetic TASLEEM_DETECTED event', () => {
    const engine = createPrayerSequenceEngine()
    feedCycleThenSitting(engine)
    engine.ingest({ kind: 'TASLEEM_DETECTED' })
    const snapshot = engine.getSnapshot()
    expect(snapshot.sittings).toMatchObject([{ afterRakah: 1, resolution: 'FINAL' }])
    expect(snapshot.tasleemObserved).toBe(true)
    expect(snapshot.sittingPending).toBe(false)
  })

  it('does not accept a tasleem event without a pending sitting context', () => {
    const engine = createPrayerSequenceEngine()
    engine.ingest({ kind: 'TASLEEM_DETECTED' })
    const snapshot = engine.getSnapshot()
    expect(snapshot.tasleemObserved).toBe(false)
    expect(snapshot.sittings).toHaveLength(0)
  })

  it('never infers tasleem from RAISED_HANDS', () => {
    const engine = createPrayerSequenceEngine()
    feedCycleThenSitting(engine)
    engine.ingest(fresh('RAISED_HANDS'))
    const snapshot = engine.getSnapshot()
    expect(snapshot.tasleemObserved).toBe(false)
    expect(snapshot.sittingPending).toBe(true)
    expect(snapshot.sittings).toHaveLength(0)
  })

  it('invalidates a pending sitting on worker restart and records it uncertain', () => {
    const engine = createPrayerSequenceEngine()
    feedCycleThenSitting(engine)
    engine.ingest({ kind: 'WORKER_RESTARTED', sourceEpoch: 2 })
    const snapshot = engine.getSnapshot()
    expect(snapshot.sittingPending).toBe(false)
    expect(snapshot.sittings).toMatchObject([{ afterRakah: 1, resolution: 'UNCERTAIN' }])
    expect(snapshot.mode).toBe('OBSERVING')
  })

  it('closes an incomplete cycle UNVERIFIED at finalization', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [fresh('QIYAM'), fresh('RUKU'), { kind: 'SESSION_FINALIZED' }])
    const snapshot = engine.getSnapshot()
    expect(snapshot.finalized).toBe(true)
    expect(snapshot.ledger[0].status).toBe('UNVERIFIED')
    expect(snapshot.ledger[0].reasons.join(' ')).toContain('finalized')
  })

  it('records an uncertain sitting at finalization while sitting is pending', () => {
    const engine = createPrayerSequenceEngine()
    feedCycleThenSitting(engine)
    engine.ingest({ kind: 'SESSION_FINALIZED' })
    const snapshot = engine.getSnapshot()
    expect(snapshot.sittings).toMatchObject([{ afterRakah: 1, resolution: 'UNCERTAIN' }])
    expect(snapshot.tasleemObserved).toBe(false)
  })

  it('freezes the ledger at finalization and ignores later input', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [fresh('QIYAM'), { kind: 'SESSION_FINALIZED' }])
    feedCycle(engine)
    engine.ingest({ kind: 'TASLEEM_DETECTED' })
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger).toHaveLength(1)
    expect(snapshot.tasleemObserved).toBe(false)
    expect(snapshot.ignoredAfterFreezeCount).toBeGreaterThan(0)
  })

  it('exposes no prayer-completion output of any kind', () => {
    const engine = createPrayerSequenceEngine()
    feedCycleThenSitting(engine)
    engine.ingest({ kind: 'TASLEEM_DETECTED' })
    engine.ingest({ kind: 'SESSION_FINALIZED' })
    const snapshot = engine.getSnapshot()
    expect('prayerCompletion' in snapshot).toBe(false)
    expect(JSON.stringify(snapshot)).not.toContain('prayerCompletion')
    expect(JSON.stringify(snapshot)).not.toContain('COMPLETED')
  })

  it('records verified cycles without tasleem as provisional only, with no completion decision', () => {
    const engine = createPrayerSequenceEngine()
    feedCycle(engine)
    feedCycle(engine)
    engine.ingest({ kind: 'SESSION_FINALIZED' })
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger.map((entry) => entry.status)).toEqual(['VERIFIED', 'VERIFIED'])
    expect(snapshot.tasleemObserved).toBe(false)
    expect(snapshot.mode).toBe('OBSERVING')
  })

  it('handles malformed and unknown events deterministically without mutating state', () => {
    const engine = createPrayerSequenceEngine()
    engine.ingest(null)
    engine.ingest({})
    engine.ingest({ kind: 'SOMETHING_ELSE' })
    const snapshot = engine.getSnapshot()
    expect(snapshot.ignoredInvalidEventCount).toBe(3)
    expect(snapshot.ledger).toHaveLength(0)
    expect(snapshot.openCycle).toBeNull()
  })

  it('establishes SITTING_PENDING from post-cycle TASHAHHUD-labelled sitting evidence', () => {
    const engine = createPrayerSequenceEngine()
    feedCycle(engine)
    expect(engine.getSnapshot().sittingPending).toBe(false)
    engine.ingest(fresh('TASHAHHUD'))
    const snapshot = engine.getSnapshot()
    expect(snapshot.sittingPending).toBe(true)
    expect(snapshot.mode).toBe('OBSERVING')
    expect(snapshot.openCycle).toBeNull()
    expect(snapshot.ledger).toMatchObject([{ rakah: 1, status: 'VERIFIED' }])
    expect(snapshot.sittings).toHaveLength(0)
  })

  it('ignores evidence received after ENDED and leaves all state unchanged', () => {
    const engine = createPrayerSequenceEngine()
    feedCycleThenSitting(engine)
    engine.ingest({ kind: 'TASLEEM_DETECTED' })
    const endedSnapshot = engine.getSnapshot()
    expect(endedSnapshot.mode).toBe('ENDED')
    engine.ingest(fresh('QIYAM'))
    engine.ingest(fresh('RUKU'))
    const snapshot = engine.getSnapshot()
    expect(snapshot.mode).toBe('ENDED')
    expect(snapshot.openCycle).toBeNull()
    expect(snapshot.tasleemObserved).toBe(true)
    expect(snapshot.ledger).toEqual(endedSnapshot.ledger)
    expect(snapshot.sittings).toEqual(endedSnapshot.sittings)
    expect(snapshot.notes).toEqual(endedSnapshot.notes)
    expect(snapshot.ledger).toHaveLength(1)
  })

  it('does not let a later verified rakah repair an earlier unverified rakah', () => {
    const engine = createPrayerSequenceEngine()
    feedAll(engine, [fresh('QIYAM'), fresh('RUKU'), fresh('SUJUD')])
    feedCycle(engine)
    const snapshot = engine.getSnapshot()
    expect(snapshot.ledger).toHaveLength(2)
    expect(snapshot.ledger[0]).toMatchObject({ rakah: 1, status: 'UNVERIFIED', stagesObserved: ['QIYAM', 'RUKU'] })
    expect(snapshot.ledger[0].reasons.join(' ')).toContain('ITIDAL')
    expect(snapshot.ledger[1]).toMatchObject({ rakah: 2, status: 'VERIFIED', stagesObserved: [...RAKA_STAGE_ORDER] })
  })
})
