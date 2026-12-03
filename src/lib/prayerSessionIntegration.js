import { replaySession } from './prayerResolver'
import { createPrayerSequenceEngine } from './prayerSequenceEngine'

// WP2 adapter: runs the accepted M1 replay, translates its decisions in
// their supplied order into WP1 sequence-engine events, forwards a
// qualifying applied finalization exactly once, and derives the WP2-level
// completion classification. It adds no validation of its own: records are
// resolved only through the references M1 decisions carry (journalSeq and
// inputIndex), freshness is passed through for the WP1 predicate to judge,
// and nothing the M1 fold did not apply is ever forwarded.
//
// WP-M3-3: a proven journal-gap (WP-M3-1) applies a Phase 5 record as
// posture NONE with no Journal RECORD to mirror — its EVIDENCE_NONE
// decision carries journalSeq null. The adapter forwards that decision
// as the same non-advancing insufficient-evidence condition a real
// NONE record produces, built from the Phase 5 record, so the gap is
// visible to the engine as a condition and fixture markers anchored to
// the gap index keep their delivery parity with real NONE records.
//
// Tasleem enters only through the synthetic fixture parameter
// (tasleemEvents). No production tasleem source exists in this interface;
// any fixture-derived completion is labeled tasleemSource
// 'SYNTHETIC_FIXTURE' so it can never be mistaken for detector evidence.
// tasleemMarkersApplied counts distinct fixture markers actually delivered
// to WP1 (at most one per distinct afterInputIndex, delivered once after
// the final forwarded event for that index) — delivery, not WP1
// acceptance. Once WP1 has accepted tasleem, later markers are ignored.

const isNonNegativeInteger = (value) => Number.isInteger(value) && value >= 0

const buildEvidenceEvent = (journalRecord, phase5Record) => ({
  kind: 'EVIDENCE',
  posture: journalRecord.posture ?? 'NONE',
  candidate: journalRecord.candidate,
  stable: journalRecord.stable,
  recognizerStatus: journalRecord.recognizerStatus,
  sourceEpoch: phase5Record.sourceEpoch,
})

export function integrateSession({ phase5Records = [], journalEntries = [], tasleemEvents = [] } = {}) {
  const m1 = replaySession({ phase5Records, journalEntries })
  const engine = createPrayerSequenceEngine()

  const phase5RecordByInputIndex = new Map()
  for (const record of phase5Records) {
    if (record && !phase5RecordByInputIndex.has(record.inputIndex)) {
      phase5RecordByInputIndex.set(record.inputIndex, record)
    }
  }
  const journalEntryBySeq = new Map()
  for (const entry of journalEntries) {
    if (entry && !journalEntryBySeq.has(entry.journalSeq)) {
      journalEntryBySeq.set(entry.journalSeq, entry)
    }
  }

  const suppliedMarkers = Array.isArray(tasleemEvents) ? tasleemEvents : []
  const tasleemSource = suppliedMarkers.length > 0 ? 'SYNTHETIC_FIXTURE' : 'NONE'
  const scheduledMarkerIndexes = new Set()
  for (const marker of suppliedMarkers) {
    if (marker && typeof marker === 'object' && isNonNegativeInteger(marker.afterInputIndex)) {
      scheduledMarkerIndexes.add(marker.afterInputIndex)
    }
  }

  // Build the forwarding plan from the decision walk first, so each
  // fixture marker can be delivered exactly once — immediately after the
  // final forwarded event associated with its inputIndex (for example,
  // after both the EPOCH_CHANGED and the EVIDENCE of an epoch-change
  // record), never between paired events for the same record.
  const forwardingPlan = []
  let qualifyingFinalizationSeen = false
  for (const decision of m1.decisions) {
    if (decision.type === 'EVIDENCE_FRESH' || decision.type === 'EVIDENCE_HELD' || decision.type === 'EVIDENCE_NONE') {
      const journalRecord = journalEntryBySeq.get(decision.journalSeq)
      const phase5Record = phase5RecordByInputIndex.get(decision.inputIndex)
      if (journalRecord && phase5Record) {
        forwardingPlan.push({ event: buildEvidenceEvent(journalRecord, phase5Record), inputIndex: decision.inputIndex })
      } else if (decision.type === 'EVIDENCE_NONE' && decision.journalSeq === null && phase5Record) {
        forwardingPlan.push({
          event: buildEvidenceEvent(
            { posture: 'NONE', candidate: 'UNKNOWN', stable: false, recognizerStatus: 'insufficient-evidence' },
            phase5Record,
          ),
          inputIndex: decision.inputIndex,
        })
      }
    } else if (decision.type === 'CONTINUITY_BREAK' && decision.inputIndex !== null && decision.inputIndex !== undefined) {
      const phase5Record = phase5RecordByInputIndex.get(decision.inputIndex)
      if (phase5Record && phase5Record.kind === 'HOST_CONTROL' && phase5Record.control === 'WORKER_RESTARTED') {
        forwardingPlan.push({ event: { kind: 'WORKER_RESTARTED' }, inputIndex: decision.inputIndex })
      } else if (phase5Record && phase5Record.kind === 'PERCEPTION') {
        forwardingPlan.push({ event: { kind: 'EPOCH_CHANGED', sourceEpoch: phase5Record.sourceEpoch }, inputIndex: decision.inputIndex })
      }
    } else if (decision.type === 'BOUNDARY_APPLIED') {
      const boundaryEntry = journalEntryBySeq.get(decision.journalSeq)
      if (boundaryEntry && boundaryEntry.boundaryType === 'PAUSED') {
        forwardingPlan.push({ event: { kind: 'PAUSED' }, inputIndex: null })
      } else if (boundaryEntry && boundaryEntry.boundaryType === 'RESUMED') {
        forwardingPlan.push({ event: { kind: 'RESUMED' }, inputIndex: null })
      }
    } else if (decision.type === 'FINALIZED') {
      qualifyingFinalizationSeen = true
    }
  }

  const lastPlanPositionByInputIndex = new Map()
  forwardingPlan.forEach((step, position) => {
    if (step.inputIndex !== null) {
      lastPlanPositionByInputIndex.set(step.inputIndex, position)
    }
  })

  let tasleemMarkersApplied = 0
  let tasleemAcceptedByEngine = false
  const deliveredMarkerIndexes = new Set()
  forwardingPlan.forEach((step, position) => {
    engine.ingest(step.event)
    if (step.inputIndex === null) return
    if (lastPlanPositionByInputIndex.get(step.inputIndex) !== position) return
    if (!scheduledMarkerIndexes.has(step.inputIndex)) return
    if (deliveredMarkerIndexes.has(step.inputIndex)) return
    if (tasleemAcceptedByEngine) return
    engine.ingest({ kind: 'TASLEEM_DETECTED' })
    deliveredMarkerIndexes.add(step.inputIndex)
    tasleemMarkersApplied += 1
    if (engine.getSnapshot().tasleemObserved) {
      tasleemAcceptedByEngine = true
    }
  })

  if (qualifyingFinalizationSeen) {
    engine.ingest({ kind: 'SESSION_FINALIZED' })
  }
  const engineSnapshot = engine.getSnapshot()

  let prayerCompletion = 'NOT_EVALUATED'
  if (qualifyingFinalizationSeen) {
    if (!engineSnapshot.tasleemObserved) {
      prayerCompletion = 'INCOMPLETE'
    } else if (engineSnapshot.ledger.length === 0
      || engineSnapshot.ledger.some((ledgerEntry) => ledgerEntry.status !== 'VERIFIED')) {
      prayerCompletion = 'UNVERIFIED'
    } else {
      prayerCompletion = 'COMPLETED'
    }
  }

  return {
    m1,
    engine: engineSnapshot,
    prayerCompletion,
    tasleemSource,
    tasleemMarkersApplied,
  }
}
