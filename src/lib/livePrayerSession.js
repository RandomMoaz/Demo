import { integrateSession } from './prayerSessionIntegration'

// WP3 live bridge: joins the live Phase 5 stream to the accepted WP2
// adapter at the wiring point. For every record the Session Orchestrator
// accepts, this controller mirrors exactly one Journal entry: PERCEPTION
// entries carry the recognizer output produced from the same tracker
// result, HOST_CONTROL entries mirror the accepted control record
// itself. Nothing is fabricated: unrecognized, ambiguous, held, or
// unavailable recognition becomes a non-fresh journal posture, never a
// stage, and no tasleem events are ever synthesized (tasleemEvents
// stays empty — no production tasleem detector exists).
//
// Pairing is by frame identity, never by queue order: the tracker
// assigns every result a unique id, the Phase 5 adapter copies that id
// into the PERCEPTION event as frameId, and the caller passes the same
// result id back with the recognizer output computed from that result.
// A recognition output is attached only to the pending record carrying
// the identical frameId. A frame whose recognition never arrives stays
// explicitly unresolved while the session is live — it gets no journal
// entry, so the fold stops at its inputIndex with UNRESOLVED_GAP
// instead of silently shifting later pairings.
//
// P-09 append-before-boundary (WP-M3-2): every Journal RECORD this
// bridge appends is appended synchronously at its wiring moment — a
// HOST_CONTROL when the orchestrator accepts it, a PERCEPTION record
// when its recognizer output is paired — and the one BOUNDARY it
// appends (SESSION_FINALIZED at finalization) is appended in a single
// synchronous section: the orchestrator snapshot, the log scan, and
// the boundary append happen together, with no await, queue, or
// deferred callback in between, so no RECORD append can ever land
// after the boundary that snapshots it. A PERCEPTION record whose
// recognizer output never arrives cannot be mirrored — its append
// cannot complete — so the boundary does not silently claim it: the
// boundary's truthful anchors (acceptedInputIndexUpTo covers it,
// afterInputIndex does not) make it a proven journal-gap under the
// WP-M3-1 fold, and the session's finalization carries JOURNAL_GAP
// with UNVERIFIED integrity instead of a clean trusted finalization.
//
// The WP2 integration is recomputed when committed evidence changes and
// once more, exactly, at finalization.

const FRESH_STATUS = 'candidate'

const isFreshCommittedRecognition = (journalEntry) => journalEntry.posture !== 'NONE'
  && journalEntry.candidate === journalEntry.posture
  && journalEntry.stable === true
  && journalEntry.recognizerStatus === FRESH_STATUS

// Pure presentation derivation over a controller snapshot: 'paused'
// while at least one accepted frame is still unresolved (the fold
// cannot advance past it), 'notice' when every frame is accounted for
// but missing or rejected attaches were recorded earlier, otherwise
// 'ok'. A matched recognition that returned UNKNOWN pairs normally and
// never raises either level — it is not a pairing failure.
export function describeLiveSessionDiagnostics(snapshot) {
  const unresolvedFrameCount = snapshot?.unresolvedFrameCount ?? 0
  const missingRecognitionCount = snapshot?.missingRecognitionCount ?? 0
  const rejectedAttachCount = snapshot?.rejectedAttachCount ?? 0
  const level = unresolvedFrameCount > 0
    ? 'paused'
    : (missingRecognitionCount > 0 || rejectedAttachCount > 0 ? 'notice' : 'ok')
  return { level, unresolvedFrameCount, missingRecognitionCount, rejectedAttachCount }
}

const postureFromRecognition = (recognized) => {
  const confirmed = recognized?.confirmedPose ?? recognized?.state
  return typeof confirmed === 'string' && confirmed !== 'UNKNOWN' ? confirmed : 'NONE'
}

export function createLivePrayerSession({ historyLimit = 50 } = {}) {
  let journalEntries = []
  let nextJournalSeq = 1
  let pendingPerceptionRecords = []
  let integration = null
  let lastFreshPosture = null
  let lastFreshSourceEpoch = null
  let controlsSinceIntegration = false
  let finalized = false
  let rejectedAttachCount = 0
  let missingRecognitionCount = 0
  let eventHistory = []

  const pushHistory = (type, detail) => {
    eventHistory = [...eventHistory.slice(-(historyLimit - 1)), { type, detail }]
  }

  const runIntegration = (orchestrator) => {
    integration = integrateSession({
      phase5Records: orchestrator.getLog(),
      journalEntries,
      tasleemEvents: [],
    })
    controlsSinceIntegration = false
    return integration
  }

  const observeIngestOutcome = (outcome) => {
    if (finalized) return
    if (!outcome || outcome.accepted !== true || !outcome.record) return
    const record = outcome.record
    if (record.kind === 'HOST_CONTROL') {
      journalEntries.push({
        entryType: 'RECORD',
        recordType: 'HOST_CONTROL',
        journalSeq: nextJournalSeq,
        inputIndex: record.inputIndex,
        control: record.control,
      })
      nextJournalSeq += 1
      controlsSinceIntegration = true
      pushHistory('CONTROL', `HOST_CONTROL ${record.control ?? ''}`.trim())
    } else if (record.kind === 'PERCEPTION') {
      pendingPerceptionRecords.push(record)
    }
  }

  // Pairs one recognizer output with the pending PERCEPTION record that
  // carries the same tracker frame id. Returns true when the WP2
  // integration was recomputed. An attach with no matching pending
  // record (unknown, duplicate, or stale frame id) is rejected and
  // counted; it never falls back to another record. A null recognition
  // (the recognizer produced no output for the frame) leaves the record
  // pending and explicitly unresolved.
  const attachRecognition = (orchestrator, recognized, frameIdentity) => {
    if (finalized) return false
    const frameId = frameIdentity?.frameId
    if (!Number.isInteger(frameId) || frameId < 0) {
      rejectedAttachCount += 1
      return false
    }
    const pendingIndex = pendingPerceptionRecords.findIndex((record) => record.frameId === frameId)
    if (pendingIndex === -1) {
      rejectedAttachCount += 1
      return false
    }
    if (recognized === null || recognized === undefined) {
      missingRecognitionCount += 1
      return false
    }
    const [record] = pendingPerceptionRecords.splice(pendingIndex, 1)
    const journalEntry = {
      entryType: 'RECORD',
      recordType: 'PERCEPTION',
      journalSeq: nextJournalSeq,
      inputIndex: record.inputIndex,
      frameId: record.frameId,
      sourceEpoch: record.sourceEpoch,
      posture: postureFromRecognition(recognized),
      candidate: typeof recognized?.candidate === 'string' ? recognized.candidate : 'UNKNOWN',
      stable: recognized?.stable === true,
      recognizerStatus: typeof recognized?.status === 'string' ? recognized.status : 'insufficient-evidence',
    }
    nextJournalSeq += 1
    journalEntries.push(journalEntry)
    if (!isFreshCommittedRecognition(journalEntry)) return false
    const evidenceUnchanged = journalEntry.posture === lastFreshPosture
      && journalEntry.sourceEpoch === lastFreshSourceEpoch
      && !controlsSinceIntegration
    if (evidenceUnchanged) return false
    lastFreshPosture = journalEntry.posture
    lastFreshSourceEpoch = journalEntry.sourceEpoch
    pushHistory('STAGE', `committed posture ${journalEntry.posture}`)
    runIntegration(orchestrator)
    return true
  }

  const finalize = (orchestrator) => {
    if (finalized) return integration
    // P-09 critical section: snapshot, anchor capture, and the BOUNDARY
    // append are one synchronous, non-reentrant sequence. Nothing in
    // here awaits or defers, so no RECORD append can interleave.
    const snapshot = orchestrator.getSnapshot()
    const acceptedInputIndexUpTo = snapshot.logLength === 0 ? null : snapshot.logLength - 1
    let controlsSeenUpTo = null
    for (const record of orchestrator.getLog()) {
      if (record.kind === 'HOST_CONTROL') {
        if (controlsSeenUpTo === null || record.inputIndex > controlsSeenUpTo) {
          controlsSeenUpTo = record.inputIndex
        }
      }
    }
    journalEntries.push({
      entryType: 'BOUNDARY',
      boundaryType: 'SESSION_FINALIZED',
      journalSeq: nextJournalSeq,
      afterInputIndex: integration ? integration.m1.lastTrustedInputIndex : null,
      controlsSeenUpTo,
      acceptedInputIndexUpTo,
    })
    nextJournalSeq += 1
    finalized = true
    pushHistory('SESSION_FINALIZED', 'session finalized')
    runIntegration(orchestrator)
    return integration
  }

  const reset = () => {
    journalEntries = []
    nextJournalSeq = 1
    pendingPerceptionRecords = []
    integration = null
    lastFreshPosture = null
    lastFreshSourceEpoch = null
    controlsSinceIntegration = false
    finalized = false
    rejectedAttachCount = 0
    missingRecognitionCount = 0
    eventHistory = []
  }

  const getSnapshot = () => ({
    integration,
    finalized,
    journalLength: journalEntries.length,
    unresolvedFrameCount: pendingPerceptionRecords.length,
    rejectedAttachCount,
    missingRecognitionCount,
    eventHistory: [...eventHistory],
  })

  const getJournalEntries = () => [...journalEntries]

  return { observeIngestOutcome, attachRecognition, finalize, reset, getSnapshot, getJournalEntries }
}
