/**
 * WP1 — Prayer Sequence Engine (Phase 6 / M2).
 *
 * Pure, deterministic engine that consumes validated fold outcomes in
 * accepted input order (the owner-approved WP1 input contract) and tracks
 * the six-stage rak'ah cycle, the sitting slot machine, interruptions, and
 * a provisional rak'ah ledger.
 *
 * Invariants:
 * - A cycle opens only at an observed fresh committed QIYAM.
 * - Every stage of QIYAM -> RUKU -> ITIDAL -> SUJUD -> JALSA -> SECOND_SUJUD
 *   must be observed in order for a rak'ah to be VERIFIED; a missing stage
 *   is never inferred, bridged, or repaired by a later rak'ah.
 * - Ledger outcomes are provisional: this engine never emits a
 *   prayer-completion value. Completion is derived later (WP2) only at a
 *   qualifying applied M1 finalization.
 * - TASLEEM_DETECTED is accepted only as a synthetic fixture input and
 *   only resolves a pending sitting; it is never inferred from a posture.
 */

export const RAKA_STAGE_ORDER = Object.freeze([
  'QIYAM', 'RUKU', 'ITIDAL', 'SUJUD', 'JALSA', 'SECOND_SUJUD',
])

const SITTING_CLASS_POSTURES = new Set(['JALSA', 'TASHAHHUD'])
const JALSA_STAGE_INDEX = RAKA_STAGE_ORDER.indexOf('JALSA')

function isSittingClass(posture) {
  return SITTING_CLASS_POSTURES.has(posture)
}

// The approved freshness predicate (D6-8 / P-12), evaluated from the
// fold-outcome fields exactly as recorded; nothing is inferred.
function isFreshCommittedEvidence(event) {
  return event.posture !== 'NONE'
    && event.candidate === event.posture
    && event.stable === true
    && event.recognizerStatus === 'candidate'
}

// Position of a posture inside the cycle; sitting-class postures map to
// the JALSA slot. Returns -1 for postures that are not cycle stages.
function cycleStageIndex(posture) {
  if (isSittingClass(posture)) return JALSA_STAGE_INDEX
  return RAKA_STAGE_ORDER.indexOf(posture)
}

export function createPrayerSequenceEngine() {
  let mode = 'OBSERVING' // 'OBSERVING' | 'TRACKING' | 'ENDED'
  let openCycle = null // { rakah, stagesObserved, expectedStageIndex, insertionCount }
  let awaitingPostCycle = false
  let pendingSitting = null // { afterRakah }
  let lastClosedRakah = 0
  let cyclesOpened = 0
  let currentEpoch = null
  let tasleemObserved = false
  let finalized = false
  let ignoredInvalidEventCount = 0
  let ignoredAfterFreezeCount = 0
  const ledger = []
  const sittings = []
  const notes = []

  function addNote(type, detail) {
    notes.push({ type, detail })
  }

  function openCycleWithQiyam() {
    cyclesOpened += 1
    openCycle = {
      rakah: cyclesOpened,
      stagesObserved: ['QIYAM'],
      expectedStageIndex: 1,
      insertionCount: 0,
    }
    mode = 'TRACKING'
    awaitingPostCycle = false
  }

  function closeCycleVerified() {
    const reasons = ['all six required stages observed in order']
    if (openCycle.insertionCount > 0) {
      reasons.push('unexpected transitions were recorded, but every required stage was observed in order')
    }
    ledger.push({
      rakah: openCycle.rakah,
      status: 'VERIFIED',
      stagesObserved: [...openCycle.stagesObserved],
      reasons,
    })
    lastClosedRakah = openCycle.rakah
    openCycle = null
    mode = 'OBSERVING'
    awaitingPostCycle = true
  }

  function closeCycleUnverified(reason) {
    ledger.push({
      rakah: openCycle.rakah,
      status: 'UNVERIFIED',
      stagesObserved: [...openCycle.stagesObserved],
      reasons: [reason],
    })
    lastClosedRakah = openCycle.rakah
    openCycle = null
    mode = 'OBSERVING'
    awaitingPostCycle = false
  }

  function resolvePendingSitting(resolution, reason = null) {
    const entry = { afterRakah: pendingSitting.afterRakah, resolution }
    if (reason) entry.reason = reason
    sittings.push(entry)
    pendingSitting = null
  }

  // A continuity break severs the open cycle and any pending sitting.
  // Nothing observed before the break may be completed by later evidence.
  function handleContinuityBreak(kind) {
    if (mode === 'ENDED') return
    if (openCycle) {
      closeCycleUnverified(kind === 'WORKER_RESTARTED'
        ? 'continuity break: worker restarted while the cycle was open'
        : 'continuity break: source epoch changed while the cycle was open')
    }
    if (pendingSitting) {
      resolvePendingSitting('UNCERTAIN', 'continuity break before the sitting was resolved')
    }
    awaitingPostCycle = false
    mode = 'OBSERVING'
    addNote('CONTINUITY_BREAK', kind)
  }

  function handleSittingEvidence(posture) {
    if (posture === 'QIYAM') {
      resolvePendingSitting('INTERMEDIATE')
      openCycleWithQiyam()
      return
    }
    if (isSittingClass(posture)) return // re-confirmation: still pending
    addNote('UNEXPECTED_TRANSITION', `${posture} observed while sitting was pending; sitting remains unresolved`)
  }

  function reprocessAfterOmissionClosure(posture) {
    // The arriving evidence is re-processed exactly once against the
    // fresh state. Only QIYAM may open the next cycle.
    if (posture === 'QIYAM') {
      openCycleWithQiyam()
      return
    }
    addNote('UNEXPECTED_TRANSITION', `${posture} could not open a cycle after the previous cycle closed unverified`)
  }

  function handleCycleEvidence(posture) {
    const expectedStage = RAKA_STAGE_ORDER[openCycle.expectedStageIndex]
    const satisfiesExpected = posture === expectedStage
      || (expectedStage === 'JALSA' && isSittingClass(posture))
    if (satisfiesExpected) {
      openCycle.stagesObserved.push(expectedStage)
      openCycle.expectedStageIndex += 1
      if (expectedStage === 'SECOND_SUJUD') closeCycleVerified()
      return
    }
    const lastObservedStage = openCycle.stagesObserved[openCycle.stagesObserved.length - 1]
    const isRepeat = posture === lastObservedStage
      || (lastObservedStage === 'JALSA' && isSittingClass(posture))
    if (isRepeat) return // idempotent: repeated evidence never double-counts
    const arrivingIndex = cycleStageIndex(posture)
    if (posture === 'QIYAM' || arrivingIndex > openCycle.expectedStageIndex) {
      closeCycleUnverified(`required stage ${expectedStage} was not observed before later evidence arrived`)
      reprocessAfterOmissionClosure(posture)
      return
    }
    openCycle.insertionCount += 1
    addNote('UNEXPECTED_TRANSITION', `${posture} observed while expecting ${expectedStage}; expected stage held`)
  }

  function handleObservingEvidence(posture) {
    if (posture === 'QIYAM') {
      openCycleWithQiyam()
      return
    }
    if (awaitingPostCycle && isSittingClass(posture)) {
      pendingSitting = { afterRakah: lastClosedRakah }
      awaitingPostCycle = false
      return
    }
    if (cycleStageIndex(posture) >= 0) {
      // Mid-cycle material with no observed cycle beginning: it is
      // recorded as partial and can never become a verified cycle.
      addNote('PARTIAL_SEQUENCE_OBSERVED', `${posture} observed with no cycle open; beginning of cycle not observed`)
    }
    // Non-cycle postures (e.g. RAISED_HANDS) are ignored while observing.
  }

  function handleEvidence(event) {
    if (Number.isInteger(event.sourceEpoch)) {
      if (currentEpoch === null) {
        currentEpoch = event.sourceEpoch
      } else if (event.sourceEpoch !== currentEpoch) {
        handleContinuityBreak('EPOCH_CHANGED')
        currentEpoch = event.sourceEpoch
      }
    }
    if (mode === 'ENDED') return
    if (!isFreshCommittedEvidence(event)) {
      // Conditions never advance a cycle or resolve a sitting.
      addNote(
        event.recognizerStatus === 'tracking-unavailable' ? 'TRACKING_UNAVAILABLE' : 'INSUFFICIENT_EVIDENCE',
        `no fresh committed evidence (posture ${String(event.posture)}, status ${String(event.recognizerStatus)})`,
      )
      return
    }
    if (pendingSitting) {
      handleSittingEvidence(event.posture)
      return
    }
    if (openCycle) {
      handleCycleEvidence(event.posture)
      return
    }
    handleObservingEvidence(event.posture)
  }

  function handleFinalization() {
    if (openCycle) {
      closeCycleUnverified('session finalized while the cycle was incomplete')
    }
    if (pendingSitting) {
      resolvePendingSitting('UNCERTAIN', 'session finalized while the sitting was unresolved')
    }
    awaitingPostCycle = false
    finalized = true
  }

  function ingest(event) {
    if (!event || typeof event !== 'object' || typeof event.kind !== 'string') {
      ignoredInvalidEventCount += 1
      return
    }
    if (finalized) {
      // The ledger is frozen at applied finalization; later input is
      // counted and never mutates engine state.
      ignoredAfterFreezeCount += 1
      return
    }
    switch (event.kind) {
      case 'EVIDENCE':
        handleEvidence(event)
        break
      case 'EPOCH_CHANGED':
        handleContinuityBreak('EPOCH_CHANGED')
        if (Number.isInteger(event.sourceEpoch)) currentEpoch = event.sourceEpoch
        break
      case 'WORKER_RESTARTED':
        handleContinuityBreak('WORKER_RESTARTED')
        if (Number.isInteger(event.sourceEpoch)) currentEpoch = event.sourceEpoch
        break
      case 'PAUSED':
      case 'RESUMED':
        // Boundaries themselves never advance or clear state; the first
        // fresh committed evidence after them performs re-confirmation.
        break
      case 'TASLEEM_DETECTED':
        if (pendingSitting) {
          resolvePendingSitting('FINAL')
          tasleemObserved = true
          mode = 'ENDED'
        } else {
          addNote('UNEXPECTED_TRANSITION', 'tasleem event without a pending sitting context; not accepted')
        }
        break
      case 'SESSION_FINALIZED':
        handleFinalization()
        break
      default:
        ignoredInvalidEventCount += 1
    }
  }

  function getSnapshot() {
    return {
      mode,
      finalized,
      tasleemObserved,
      expectedStage: openCycle ? RAKA_STAGE_ORDER[openCycle.expectedStageIndex] : null,
      openCycle: openCycle
        ? { rakah: openCycle.rakah, stagesObserved: [...openCycle.stagesObserved] }
        : null,
      sittingPending: pendingSitting !== null,
      ledger: ledger.map((entry) => ({ ...entry, stagesObserved: [...entry.stagesObserved], reasons: [...entry.reasons] })),
      sittings: sittings.map((entry) => ({ ...entry })),
      notes: notes.map((entry) => ({ ...entry })),
      ignoredInvalidEventCount,
      ignoredAfterFreezeCount,
    }
  }

  return { ingest, getSnapshot }
}
