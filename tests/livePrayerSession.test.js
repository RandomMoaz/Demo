import { describe, it, expect } from 'vitest'
import { createSessionOrchestrator } from '../src/lib/sessionOrchestrator'
import { createLivePrayerSession, describeLiveSessionDiagnostics } from '../src/lib/livePrayerSession'
import { integrateSession } from '../src/lib/prayerSessionIntegration'

const CYCLE = ['QIYAM', 'RUKU', 'ITIDAL', 'SUJUD', 'JALSA', 'SECOND_SUJUD']

const freshRecognition = (posture) => ({
  state: posture, confirmedPose: posture, candidate: posture, candidatePose: posture,
  stable: true, committed: true, status: 'candidate', confidence: 0.9,
})
const heldRecognition = () => ({
  state: 'QIYAM', confirmedPose: 'QIYAM', candidate: 'UNKNOWN', candidatePose: 'UNKNOWN',
  stable: false, committed: true, status: 'insufficient-evidence', confidence: 0.4,
})
const unavailableRecognition = () => ({
  state: 'UNKNOWN', confirmedPose: 'UNKNOWN', candidate: 'UNKNOWN', candidatePose: 'UNKNOWN',
  stable: false, committed: false, status: 'tracking-unavailable', confidence: 0,
})

// Mirrors the Features wiring order: the orchestrator ingests the
// adapter-shaped event first, then the recognizer output produced from
// the same tracker result is paired with the accepted record.
const createHarness = (options) => {
  const orchestrator = createSessionOrchestrator()
  orchestrator.start()
  const session = createLivePrayerSession(options)
  let nextFrameId = 1
  const ingestFrame = ({ sourceEpoch = 1 } = {}) => {
    const frameId = nextFrameId
    nextFrameId += 1
    const outcome = orchestrator.ingest({
      kind: 'PERCEPTION', frameId, sourceEpoch, tMs: frameId * 33,
      tMsSource: 'presentationTime', timingQuality: 'reliable', poseStatus: 'tracking',
      mediaTimeMs: null, visibleLandmarks: 33, confidence: 0.9,
      frameWidth: 640, frameHeight: 480, inferenceMs: 12, flags: [],
    })
    session.observeIngestOutcome(outcome)
    return { frameId, inputIndex: outcome.record.inputIndex }
  }
  const feed = (recognized, overrides) => {
    const { frameId } = ingestFrame(overrides)
    return session.attachRecognition(orchestrator, recognized, { frameId })
  }
  const feedCycle = (stages = CYCLE, overrides) => {
    for (const stage of stages) feed(freshRecognition(stage), overrides)
  }
  const restartWorker = () => {
    const outcome = orchestrator.ingest({
      kind: 'HOST_CONTROL', control: 'WORKER_RESTARTED', delegate: 'GPU', workerEpoch: 2,
    })
    session.observeIngestOutcome(outcome)
  }
  return { orchestrator, session, feed, feedCycle, restartWorker, ingestFrame }
}

describe('livePrayerSession WP3 bridge', () => {
  it('forwards a committed QIYAM exactly once despite repeated stable frames', () => {
    const { session, feed } = createHarness()
    expect(feed(freshRecognition('QIYAM'))).toBe(true)
    expect(feed(freshRecognition('QIYAM'))).toBe(false)
    expect(feed(freshRecognition('QIYAM'))).toBe(false)
    const engine = session.getSnapshot().integration.engine
    expect(engine.openCycle).not.toBeNull()
    expect(engine.openCycle.stagesObserved).toEqual(['QIYAM'])
    expect(engine.expectedStage).toBe('RUKU')
    expect(engine.ledger).toEqual([])
  })

  it('forwards an ordered sequence in order and verifies the rakah at finalization', () => {
    const { orchestrator, session, feed, feedCycle } = createHarness()
    feed(freshRecognition('QIYAM'))
    expect(session.getSnapshot().integration.engine.expectedStage).toBe('RUKU')
    feed(freshRecognition('RUKU'))
    feed(freshRecognition('ITIDAL'))
    feed(freshRecognition('SUJUD'))
    expect(session.getSnapshot().integration.engine.expectedStage).toBe('JALSA')
    feed(freshRecognition('JALSA'))
    feed(freshRecognition('SECOND_SUJUD'))
    const result = session.finalize(orchestrator)
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['VERIFIED'])
    expect(result.engine.ledger[0].stagesObserved).toEqual(CYCLE)
    expect(feedCycle).toBeTypeOf('function')
  })

  it('never forwards UNKNOWN or TRANSITIONING recognition as a stage', () => {
    const { session, feed } = createHarness()
    feed(unavailableRecognition())
    feed({
      state: 'TRANSITIONING', confirmedPose: 'TRANSITIONING', candidate: 'TRANSITIONING',
      candidatePose: 'TRANSITIONING', stable: true, committed: false, status: 'candidate', confidence: 0.5,
    })
    const snapshot = session.getSnapshot()
    // Neither output becomes a stage: UNKNOWN is journaled as NONE, and
    // TRANSITIONING reaches the engine only as non-cycle evidence.
    expect(snapshot.integration?.engine.openCycle ?? null).toBeNull()
    expect(snapshot.integration?.engine.ledger ?? []).toEqual([])
    expect(session.getJournalEntries().map((entry) => entry.posture)).toEqual(['NONE', 'TRANSITIONING'])
  })

  it('does not create stages from insufficient-evidence recognition', () => {
    const { session, feed } = createHarness()
    feed(heldRecognition())
    feed(heldRecognition())
    expect(session.getSnapshot().integration).toBeNull()
    expect(session.getJournalEntries()).toHaveLength(2)
  })

  it('does not fabricate or skip stages across tracking loss', () => {
    const { session, feed } = createHarness()
    feed(freshRecognition('QIYAM'))
    feed(unavailableRecognition())
    feed(unavailableRecognition())
    feed(freshRecognition('RUKU'))
    const engine = session.getSnapshot().integration.engine
    expect(engine.openCycle.stagesObserved).toEqual(['QIYAM', 'RUKU'])
    expect(engine.ledger).toEqual([])
  })

  it('follows the epoch and continuity contract across a worker restart', () => {
    const { orchestrator, session, feed, feedCycle, restartWorker } = createHarness()
    feed(freshRecognition('QIYAM'))
    restartWorker()
    feedCycle(CYCLE, { sourceEpoch: 2 })
    const result = session.finalize(orchestrator)
    expect(result.m1.decisions.map((decision) => decision.type)).toContain('CONTINUITY_BREAK')
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['UNVERIFIED', 'VERIFIED'])
    expect(result.engine.ledger[0].reasons[0]).toMatch(/continuity break/)
  })

  it('resets explicitly for a new session', () => {
    const { orchestrator, session, feed } = createHarness()
    feed(freshRecognition('QIYAM'))
    // A new camera activation creates a fresh orchestrator alongside the
    // controller reset, exactly as the app lifecycle does.
    orchestrator.reset()
    orchestrator.start()
    session.reset()
    const snapshot = session.getSnapshot()
    expect(snapshot.integration).toBeNull()
    expect(snapshot.journalLength).toBe(0)
    expect(snapshot.eventHistory).toEqual([])
    expect(feed(freshRecognition('QIYAM'))).toBe(true)
    expect(session.getSnapshot().integration.engine.openCycle.stagesObserved).toEqual(['QIYAM'])
  })

  it('keeps the diagnostic event history bounded and ordered', () => {
    const { session, feed } = createHarness({ historyLimit: 5 })
    for (const stage of [...CYCLE, 'QIYAM', 'RUKU']) feed(freshRecognition(stage))
    const history = session.getSnapshot().eventHistory
    expect(history).toHaveLength(5)
    expect(history.map((entry) => entry.detail)).toEqual([
      'committed posture SUJUD',
      'committed posture JALSA',
      'committed posture SECOND_SUJUD',
      'committed posture QIYAM',
      'committed posture RUKU',
    ])
  })

  it('creates no synthetic tasleem and no fabricated journal entries', () => {
    const { orchestrator, session, feed, feedCycle } = createHarness()
    feedCycle()
    feed(freshRecognition('JALSA'))
    const result = session.finalize(orchestrator)
    expect(result.tasleemSource).toBe('NONE')
    expect(result.tasleemMarkersApplied).toBe(0)
    expect(result.engine.tasleemObserved).toBe(false)
    expect(result.prayerCompletion).toBe('INCOMPLETE')
    const journal = session.getJournalEntries()
    expect(journal).toHaveLength(orchestrator.getLog().length + 1)
    expect(journal.every((entry) => entry.entryType === 'RECORD' || entry.entryType === 'BOUNDARY')).toBe(true)
    expect(journal.filter((entry) => entry.entryType === 'RECORD')).toHaveLength(orchestrator.getLog().length)
  })

  it('P1 regression: a frame without recognition never shifts later pairings', () => {
    const { orchestrator, session, feed, ingestFrame } = createHarness()
    const missed = ingestFrame()
    expect(feed(freshRecognition('RUKU'))).toBe(true)
    const journal = session.getJournalEntries()
    expect(journal).toHaveLength(1)
    expect(journal[0].inputIndex).toBe(missed.inputIndex + 1)
    expect(journal[0].posture).toBe('RUKU')
    expect(session.getSnapshot().unresolvedFrameCount).toBe(1)
    const result = session.finalize(orchestrator)
    expect(result.m1.flags).toContain('UNRESOLVED_GAP')
    expect(result.m1.lastTrustedInputIndex).toBe(missed.inputIndex - 1)
    expect(result.prayerCompletion).toBe('NOT_EVALUATED')
  })

  it('keeps later pairings aligned when recognition throws between ingest and attach', () => {
    const { session, feed, ingestFrame } = createHarness()
    const failed = ingestFrame()
    expect(() => { throw new Error('recognizer failed') }).toThrow()
    expect(feed(freshRecognition('QIYAM'))).toBe(true)
    const journal = session.getJournalEntries()
    expect(journal).toHaveLength(1)
    expect(journal[0].inputIndex).toBe(failed.inputIndex + 1)
    expect(journal[0].posture).toBe('QIYAM')
    expect(session.getSnapshot().unresolvedFrameCount).toBe(1)
  })

  it('rejects duplicate and unmatched attaches without touching the journal', () => {
    const { orchestrator, session, ingestFrame } = createHarness()
    const { frameId } = ingestFrame()
    expect(session.attachRecognition(orchestrator, freshRecognition('QIYAM'), { frameId })).toBe(true)
    expect(session.attachRecognition(orchestrator, freshRecognition('QIYAM'), { frameId })).toBe(false)
    expect(session.attachRecognition(orchestrator, freshRecognition('RUKU'), { frameId: 999 })).toBe(false)
    expect(session.getSnapshot().rejectedAttachCount).toBe(2)
    expect(session.getJournalEntries()).toHaveLength(1)
  })

  it('leaves a null recognition explicitly unresolved, then pairs the real output with the same frame', () => {
    const { orchestrator, session, ingestFrame } = createHarness()
    const { frameId } = ingestFrame()
    expect(session.attachRecognition(orchestrator, null, { frameId })).toBe(false)
    expect(session.getSnapshot().missingRecognitionCount).toBe(1)
    expect(session.getSnapshot().unresolvedFrameCount).toBe(1)
    expect(session.attachRecognition(orchestrator, freshRecognition('QIYAM'), { frameId })).toBe(true)
    expect(session.getSnapshot().unresolvedFrameCount).toBe(0)
    expect(session.getJournalEntries()[0].posture).toBe('QIYAM')
  })

  it('pairs out-of-order attaches by frame identity across an epoch change', () => {
    const { orchestrator, session, ingestFrame, restartWorker } = createHarness()
    const epochOne = ingestFrame()
    restartWorker()
    const epochTwo = ingestFrame({ sourceEpoch: 2 })
    expect(session.attachRecognition(orchestrator, freshRecognition('RUKU'), { frameId: epochTwo.frameId })).toBe(true)
    expect(session.attachRecognition(orchestrator, freshRecognition('QIYAM'), { frameId: epochOne.frameId })).toBe(true)
    const perceptionEntries = session.getJournalEntries().filter((entry) => entry.recordType === 'PERCEPTION')
    expect(perceptionEntries.map((entry) => [entry.frameId, entry.posture, entry.sourceEpoch])).toEqual([
      [epochTwo.frameId, 'RUKU', 2],
      [epochOne.frameId, 'QIYAM', 1],
    ])
    expect(session.attachRecognition(orchestrator, freshRecognition('QIYAM'), { frameId: epochOne.frameId })).toBe(false)
  })

  it('proves a pending record as a journal-gap at finalization (P-09), never a completion', () => {
    const { orchestrator, session, ingestFrame } = createHarness()
    ingestFrame()
    const result = session.finalize(orchestrator)
    // The pairing diagnostic is not erased: the frame was never paired,
    // and no journal entry is fabricated for it.
    expect(session.getSnapshot().unresolvedFrameCount).toBe(1)
    const entries = session.getJournalEntries()
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ entryType: 'BOUNDARY', boundaryType: 'SESSION_FINALIZED', acceptedInputIndexUpTo: 0 })
    // The boundary's truthful anchors make the absence a proven
    // journal-gap: the fold reconciles it as EVIDENCE_NONE, the session
    // finalizes as INCOMPLETE with UNVERIFIED integrity — never a
    // clean trusted finalization, never a completion.
    expect(result.m1.flags).toContain('JOURNAL_GAP')
    expect(result.m1.flags).not.toContain('UNRESOLVED_GAP')
    expect(result.m1.integrity).toBe('UNVERIFIED')
    expect(result.m1.termination).toBe('FINALIZED')
    expect(result.prayerCompletion).toBe('INCOMPLETE')
  })

  it('proves tail-pending records as journal-gaps at finalization and folds the paired records around them', () => {
    const { orchestrator, session, feed, ingestFrame } = createHarness()
    feed(freshRecognition('QIYAM'))
    const firstPending = ingestFrame()
    const secondPending = ingestFrame()
    feed(freshRecognition('RUKU'))
    const result = session.finalize(orchestrator)
    const entries = session.getJournalEntries()
    expect(entries.some((entry) => entry.inputIndex === firstPending.inputIndex)).toBe(false)
    expect(entries.some((entry) => entry.inputIndex === secondPending.inputIndex)).toBe(false)
    const boundary = entries[entries.length - 1]
    expect(boundary).toMatchObject({ entryType: 'BOUNDARY', boundaryType: 'SESSION_FINALIZED', acceptedInputIndexUpTo: secondPending.inputIndex + 1 })
    expect(session.getSnapshot().unresolvedFrameCount).toBe(2)
    expect(result.m1.flags).toContain('JOURNAL_GAP')
    expect(result.m1.flags).not.toContain('UNRESOLVED_GAP')
    expect(result.m1.lastTrustedInputIndex).toBe(secondPending.inputIndex + 1)
    expect(result.m1.termination).toBe('FINALIZED')
  })

  it('keeps the live fold paused at an unpaired frame until the finalization boundary proves the gap', () => {
    const { orchestrator, session, feed, ingestFrame } = createHarness()
    feed(freshRecognition('QIYAM'))
    ingestFrame()
    feed(freshRecognition('RUKU'))
    const live = session.getSnapshot().integration
    expect(live.m1.flags).toContain('UNRESOLVED_GAP')
    expect(live.m1.lastTrustedInputIndex).toBe(0)
    expect(live.engine.expectedStage).toBe('RUKU')
    const result = session.finalize(orchestrator)
    expect(result.m1.flags).toContain('JOURNAL_GAP')
    expect(result.m1.flags).not.toContain('UNRESOLVED_GAP')
    expect(result.m1.termination).toBe('FINALIZED')
    // The proven gap lets the fold reach the RUKU record the live fold
    // was paused before; finalization then closes the incomplete cycle
    // as UNVERIFIED with both observed stages recorded.
    expect(result.m1.decisions.some((decision) => decision.type === 'EVIDENCE_FRESH' && decision.inputIndex === 2)).toBe(true)
    expect(result.engine.ledger).toHaveLength(1)
    expect(result.engine.ledger[0].stagesObserved).toEqual(['QIYAM', 'RUKU'])
    expect(result.engine.ledger[0].status).toBe('UNVERIFIED')
  })

  it('appends nothing further when finalize is repeated or a late attach arrives', () => {
    const { orchestrator, session, feed, ingestFrame } = createHarness()
    feed(freshRecognition('QIYAM'))
    const pending = ingestFrame()
    session.finalize(orchestrator)
    const journalAfterFinalize = session.getJournalEntries()
    session.finalize(orchestrator)
    expect(session.attachRecognition(orchestrator, freshRecognition('RUKU'), { frameId: pending.frameId })).toBe(false)
    expect(session.getJournalEntries()).toEqual(journalAfterFinalize)
  })

  it('journals a HOST_CONTROL record before the SESSION_FINALIZED boundary and anchors it in controlsSeenUpTo', () => {
    const { orchestrator, session, feed, restartWorker } = createHarness()
    feed(freshRecognition('QIYAM'))
    restartWorker()
    session.finalize(orchestrator)
    const entries = session.getJournalEntries()
    const controlIndex = entries.findIndex((entry) => entry.recordType === 'HOST_CONTROL')
    const boundaryIndex = entries.findIndex((entry) => entry.entryType === 'BOUNDARY')
    expect(controlIndex).toBeGreaterThanOrEqual(0)
    expect(boundaryIndex).toBeGreaterThan(controlIndex)
    expect(entries[boundaryIndex].controlsSeenUpTo).toBe(entries[controlIndex].inputIndex)
  })

  it('ignores controls that arrive after finalization', () => {
    const { orchestrator, session, feedCycle, restartWorker } = createHarness()
    feedCycle()
    const result = session.finalize(orchestrator)
    const journalLengthAtFinalize = session.getJournalEntries().length
    restartWorker()
    expect(session.getJournalEntries()).toHaveLength(journalLengthAtFinalize)
    expect(session.getSnapshot().integration).toBe(result)
  })

  it('stays correct over a long session of held frames plus one full cycle', () => {
    const { orchestrator, session, feed, feedCycle } = createHarness()
    for (let index = 0; index < 300; index += 1) feed(heldRecognition())
    feedCycle()
    const result = session.finalize(orchestrator)
    expect(result.engine.ledger.map((entry) => entry.status)).toEqual(['VERIFIED'])
    expect(session.getJournalEntries()).toHaveLength(orchestrator.getLog().length + 1)
  })

  it('reports ok diagnostics in the normal state', () => {
    const { session, feed } = createHarness()
    feed(freshRecognition('QIYAM'))
    expect(describeLiveSessionDiagnostics(session.getSnapshot())).toEqual({
      level: 'ok', unresolvedFrameCount: 0, missingRecognitionCount: 0, rejectedAttachCount: 0,
    })
  })

  it('shows an unresolved diagnostic for an accepted frame with no matching recognition', () => {
    const { session, ingestFrame } = createHarness()
    ingestFrame()
    const diagnostics = describeLiveSessionDiagnostics(session.getSnapshot())
    expect(diagnostics.level).toBe('paused')
    expect(diagnostics.unresolvedFrameCount).toBe(1)
  })

  it('shows the missing-recognition count when recognition output is absent', () => {
    const { orchestrator, session, ingestFrame } = createHarness()
    const { frameId } = ingestFrame()
    session.attachRecognition(orchestrator, null, { frameId })
    const diagnostics = describeLiveSessionDiagnostics(session.getSnapshot())
    expect(diagnostics.missingRecognitionCount).toBe(1)
    expect(diagnostics.level).toBe('paused')
  })

  it('shows a notice, not a pause, for a rejected attach with nothing unresolved', () => {
    const { orchestrator, session, ingestFrame } = createHarness()
    const { frameId } = ingestFrame()
    session.attachRecognition(orchestrator, freshRecognition('QIYAM'), { frameId })
    session.attachRecognition(orchestrator, freshRecognition('QIYAM'), { frameId })
    const diagnostics = describeLiveSessionDiagnostics(session.getSnapshot())
    expect(diagnostics.rejectedAttachCount).toBe(1)
    expect(diagnostics.unresolvedFrameCount).toBe(0)
    expect(diagnostics.level).toBe('notice')
  })

  it('does not classify a matched UNKNOWN recognition as a pairing failure', () => {
    const { session, feed } = createHarness()
    feed(unavailableRecognition())
    expect(describeLiveSessionDiagnostics(session.getSnapshot()).level).toBe('ok')
  })

  it('recovers from a real late pairing, and downgrades rather than erases a recorded miss', () => {
    const { orchestrator, session, ingestFrame } = createHarness()
    const withheld = ingestFrame()
    expect(describeLiveSessionDiagnostics(session.getSnapshot()).level).toBe('paused')
    session.attachRecognition(orchestrator, freshRecognition('QIYAM'), { frameId: withheld.frameId })
    expect(describeLiveSessionDiagnostics(session.getSnapshot()).level).toBe('ok')
    const missed = ingestFrame()
    session.attachRecognition(orchestrator, null, { frameId: missed.frameId })
    session.attachRecognition(orchestrator, freshRecognition('RUKU'), { frameId: missed.frameId })
    const diagnostics = describeLiveSessionDiagnostics(session.getSnapshot())
    expect(diagnostics.unresolvedFrameCount).toBe(0)
    expect(diagnostics.missingRecognitionCount).toBe(1)
    expect(diagnostics.level).toBe('notice')
  })

  it('keeps diagnostics and the finalized result unchanged against late callbacks', () => {
    const { orchestrator, session, feedCycle, ingestFrame, restartWorker } = createHarness()
    feedCycle()
    const result = session.finalize(orchestrator)
    const before = describeLiveSessionDiagnostics(session.getSnapshot())
    const late = ingestFrame()
    session.attachRecognition(orchestrator, freshRecognition('QIYAM'), { frameId: late.frameId })
    restartWorker()
    expect(describeLiveSessionDiagnostics(session.getSnapshot())).toEqual(before)
    expect(session.getSnapshot().integration).toBe(result)
  })

  it('surfaces the WP2 integration result without changing its semantics', () => {
    const { orchestrator, session, feedCycle } = createHarness()
    feedCycle()
    const result = session.finalize(orchestrator)
    const direct = integrateSession({
      phase5Records: orchestrator.getLog(),
      journalEntries: session.getJournalEntries(),
      tasleemEvents: [],
    })
    expect(result).toEqual(direct)
    expect(session.getSnapshot().integration).toEqual(direct)
    expect(result.m1.prayerCompletion).toBe('NOT_EVALUATED')
  })
})
