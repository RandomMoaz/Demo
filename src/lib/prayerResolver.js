// Phase 6 M1 — Pure Resolver Core + Replay.
//
// replaySession folds a Phase 6 Journal (supplied as an in-memory array in
// its original append order) against the authoritative accepted Phase 5
// records and returns a deterministic result. It is a pure function: no
// browser APIs, no clocks, no storage, no global mutable state, and it never
// mutates its inputs. It never sorts Journal entries, never uses timestamps
// to join or order records, and never infers the provenance of its inputs —
// for M1 the caller supplies synthetic in-memory fixtures only.
//
// Prayer-domain progression is out of scope for M1 (owner decisions D6-2
// through D6-7 are still open): the fold validates, reconciles, and records
// structural decisions only, and prayerCompletion is always NOT_EVALUATED.
//
// WP-M3-1 extension (P-09 proven gaps): a missing Journal RECORD is a
// proven gap when a BOUNDARY in the validated prefix witnesses it — the
// missing inputIndex lies in the boundary's (afterInputIndex,
// acceptedInputIndexUpTo] window and the kind-specific anchor covers it
// (acceptedInputIndexUpTo for PERCEPTION, controlsSeenUpTo for
// HOST_CONTROL). A proven PERCEPTION gap folds as posture NONE and the
// fold continues; a proven HOST_CONTROL gap stops the fold at that index
// with the suffix untrusted. Without a qualifying witness the fold keeps
// the conservative M1 stop (P-10).

const BOUNDARY_TYPES = new Set(['PAUSED', 'RESUMED', 'SESSION_FINALIZED'])
const RECORD_TYPES = new Set(['PERCEPTION', 'HOST_CONTROL'])

const isNonNegativeInteger = (value) => Number.isInteger(value) && value >= 0
const isAnchorValue = (value) => value === null || isNonNegativeInteger(value)

function isStructurallyValidEntry(entry) {
  if (!entry || typeof entry !== 'object') return false
  if (entry.entryType === 'RECORD') {
    return RECORD_TYPES.has(entry.recordType) && isNonNegativeInteger(entry.inputIndex)
  }
  if (entry.entryType === 'BOUNDARY') {
    return BOUNDARY_TYPES.has(entry.boundaryType)
  }
  return false
}

function validateBoundaryAnchors(boundary, maxAcceptedInputIndex, previousAcceptedAnchor) {
  const { afterInputIndex, controlsSeenUpTo, acceptedInputIndexUpTo } = boundary
  if (!isAnchorValue(afterInputIndex) || !isAnchorValue(controlsSeenUpTo) || !isAnchorValue(acceptedInputIndexUpTo)) {
    return 'malformed'
  }
  if (acceptedInputIndexUpTo !== null && afterInputIndex !== null && acceptedInputIndexUpTo < afterInputIndex) {
    return 'inconsistent'
  }
  if (acceptedInputIndexUpTo !== null && controlsSeenUpTo !== null && controlsSeenUpTo > acceptedInputIndexUpTo) {
    return 'inconsistent'
  }
  if (acceptedInputIndexUpTo !== null && previousAcceptedAnchor !== null && acceptedInputIndexUpTo < previousAcceptedAnchor) {
    return 'inconsistent'
  }
  if (acceptedInputIndexUpTo !== null && acceptedInputIndexUpTo > maxAcceptedInputIndex) {
    return 'inconsistent'
  }
  return null
}

function isFreshCommittedEvidence(journalRecord) {
  return journalRecord.posture !== 'NONE'
    && journalRecord.posture !== undefined
    && journalRecord.candidate === journalRecord.posture
    && journalRecord.stable === true
    && journalRecord.recognizerStatus === 'candidate'
}

export function replaySession({ phase5Records = [], journalEntries = [] } = {}) {
  const acceptedRecords = Array.isArray(phase5Records) ? phase5Records : []
  const suppliedEntries = Array.isArray(journalEntries) ? journalEntries : []

  const decisions = []
  const flags = []
  const flagSet = new Set()
  const addFlag = (flag) => {
    if (!flagSet.has(flag)) {
      flagSet.add(flag)
      flags.push(flag)
    }
  }
  const addDecision = (type, inputIndex, journalSeq, detail) => {
    decisions.push({ decisionSeq: decisions.length, type, inputIndex, journalSeq, detail })
  }

  let integrityCause = null
  const raiseInconsistent = () => { integrityCause = 'INCONSISTENT' }
  const raiseUnverified = () => { if (integrityCause !== 'INCONSISTENT') integrityCause = 'UNVERIFIED' }

  // Step 1: validate journalSeq and entry structure in supplied order.
  // The first invalid entry is the corruption cut; it and its suffix are
  // never applied. Skipped sequence values are valid.
  const validatedPrefix = []
  let previousJournalSeq = null
  let corruptionIndex = -1
  for (let index = 0; index < suppliedEntries.length; index += 1) {
    const entry = suppliedEntries[index]
    const sequenceIsValid = entry
      && Number.isInteger(entry.journalSeq)
      && entry.journalSeq >= 1
      && (previousJournalSeq === null || entry.journalSeq > previousJournalSeq)
    if (!sequenceIsValid || !isStructurallyValidEntry(entry)) {
      corruptionIndex = index
      break
    }
    previousJournalSeq = entry.journalSeq
    validatedPrefix.push(entry)
  }
  if (corruptionIndex >= 0) {
    addFlag('JOURNAL_CORRUPT')
    raiseInconsistent()
    addDecision('JOURNAL_CORRUPT', null, null, `journal entry at supplied position ${corruptionIndex} failed validation; suffix not applied`)
  }

  // Step 2: index the accepted Phase 5 records and the prefix RECORDs.
  const phase5ByInputIndex = new Map()
  let smallestDuplicatedInputIndex = null
  for (const record of acceptedRecords) {
    if (!record || !isNonNegativeInteger(record.inputIndex)) continue
    if (phase5ByInputIndex.has(record.inputIndex)) {
      if (smallestDuplicatedInputIndex === null || record.inputIndex < smallestDuplicatedInputIndex) {
        smallestDuplicatedInputIndex = record.inputIndex
      }
      continue
    }
    phase5ByInputIndex.set(record.inputIndex, record)
  }
  if (smallestDuplicatedInputIndex !== null) {
    addFlag('PHASE5_DUPLICATE_INPUT_INDEX')
    raiseInconsistent()
    addDecision('PHASE5_DUPLICATE_INPUT_INDEX', smallestDuplicatedInputIndex, null, 'duplicate accepted Phase 5 inputIndex; first occurrence retained for lookup, trusted fold stops before it')
  }
  const foldLimitInputIndex = smallestDuplicatedInputIndex === null ? Number.POSITIVE_INFINITY : smallestDuplicatedInputIndex
  const maxAcceptedInputIndex = phase5ByInputIndex.size === 0 ? -1 : Math.max(...phase5ByInputIndex.keys())

  const journalRecordByInputIndex = new Map()
  for (const entry of validatedPrefix) {
    if (entry.entryType !== 'RECORD') continue
    if (journalRecordByInputIndex.has(entry.inputIndex)) {
      addFlag('DUPLICATE_RECORD')
      raiseInconsistent()
      addDecision('DUPLICATE_RECORD', entry.inputIndex, entry.journalSeq, 'later duplicate RECORD ignored; first by journalSeq wins')
      continue
    }
    journalRecordByInputIndex.set(entry.inputIndex, entry)
    if (!phase5ByInputIndex.has(entry.inputIndex)) {
      addFlag('ORPHAN_RECORD')
      raiseInconsistent()
      addDecision('ORPHAN_RECORD', entry.inputIndex, entry.journalSeq, 'RECORD has no matching accepted Phase 5 record; never applied')
    }
  }

  // Step 3: deterministic fold over the validated prefix in journalSeq
  // order, reconciling RECORDs against Phase 5 records in inputIndex order.
  let nextInputIndex = 0
  let lastTrustedInputIndex = -1
  let foldStopped = false
  let finalized = false
  let currentEpoch = null
  let restartPending = false
  let previousAcceptedAnchor = null

  const stopFoldAtUnmatched = (inputIndex, journalSeq) => {
    foldStopped = true
    addFlag('UNRESOLVED_GAP')
    raiseUnverified()
    addDecision('UNRESOLVED_RECORD', inputIndex, journalSeq, 'no matching Journal RECORD and no qualifying witness; trusted fold stops (conservative M1 behavior)')
  }

  const foldPerceptionEvidence = (phase5Record, journalRecord, noneDetail = 'no committed posture evidence recorded') => {
    if (currentEpoch === null) {
      currentEpoch = phase5Record.sourceEpoch
    } else if (restartPending) {
      if (phase5Record.sourceEpoch === currentEpoch) {
        addDecision('EVIDENCE_STALE_EPOCH', phase5Record.inputIndex, journalRecord.journalSeq, 'evidence from the pre-restart sourceEpoch after WORKER_RESTARTED')
        return
      }
      currentEpoch = phase5Record.sourceEpoch
      restartPending = false
    } else if (phase5Record.sourceEpoch !== currentEpoch) {
      currentEpoch = phase5Record.sourceEpoch
      addDecision('CONTINUITY_BREAK', phase5Record.inputIndex, journalRecord.journalSeq, 'sourceEpoch changed; fresh committed evidence required')
    }
    if (journalRecord.posture === 'NONE' || journalRecord.posture === undefined) {
      addDecision('EVIDENCE_NONE', phase5Record.inputIndex, journalRecord.journalSeq, noneDetail)
    } else if (isFreshCommittedEvidence(journalRecord)) {
      addDecision('EVIDENCE_FRESH', phase5Record.inputIndex, journalRecord.journalSeq, `fresh committed evidence: ${journalRecord.posture}`)
    } else {
      addDecision('EVIDENCE_HELD', phase5Record.inputIndex, journalRecord.journalSeq, 'candidate, held, ambiguous, insufficient, or unavailable evidence cannot drive a decision')
    }
  }

  // A BOUNDARY witnesses a missing RECORD only when the missing inputIndex
  // lies in its (afterInputIndex, acceptedInputIndexUpTo] window — the
  // record was accepted before the boundary was appended, but the fold had
  // not yet reached it at append time — its anchors are internally
  // consistent, and its kind-specific anchor covers the index. A boundary
  // whose afterInputIndex already covers the index claims the fold passed
  // a record the Journal does not contain; it is inconsistent with the
  // Journal, never a witness.
  const findGapWitness = (inputIndex, kind) => {
    for (const entry of validatedPrefix) {
      if (entry.entryType !== 'BOUNDARY') continue
      if (validateBoundaryAnchors(entry, maxAcceptedInputIndex, null) !== null) continue
      const afterInputIndex = entry.afterInputIndex === null ? -1 : entry.afterInputIndex
      if (afterInputIndex >= inputIndex) continue
      if (kind === 'PERCEPTION') {
        if (entry.acceptedInputIndexUpTo !== null && entry.acceptedInputIndexUpTo >= inputIndex) return entry
      } else if (entry.controlsSeenUpTo !== null && entry.controlsSeenUpTo >= inputIndex) {
        return entry
      }
    }
    return null
  }

  // Attempts to prove the unmatched Phase 5 record at inputIndex is a
  // proven gap. Returns 'journal-gap' (folded as posture NONE; the fold
  // continues) or 'control-gap' (the fold stops; the suffix is untrusted)
  // when a qualifying witness exists, or null when it does not — in which
  // case the conservative stop stands. An index whose Journal RECORD
  // exists anywhere in the validated prefix is never a gap.
  const resolveGapAt = (inputIndex) => {
    if (journalRecordByInputIndex.has(inputIndex)) return null
    const phase5Record = phase5ByInputIndex.get(inputIndex)
    if (!phase5Record) return null
    const witness = findGapWitness(inputIndex, phase5Record.kind)
    if (witness === null) return null
    if (phase5Record.kind === 'HOST_CONTROL') {
      addFlag('CONTROL_GAP')
      raiseUnverified()
      foldStopped = true
      addDecision('CONTROL_GAP', inputIndex, witness.journalSeq, `missing HOST_CONTROL Journal RECORD proven by the controlsSeenUpTo witness of BOUNDARY journalSeq ${witness.journalSeq}; trusted fold stops and the suffix is untrusted`)
      return 'control-gap'
    }
    addFlag('JOURNAL_GAP')
    raiseUnverified()
    foldPerceptionEvidence(phase5Record, { journalSeq: null, posture: 'NONE' }, `posture NONE from proven journal-gap: missing Journal RECORD, ingestion witnessed by BOUNDARY journalSeq ${witness.journalSeq}; never re-paired`)
    lastTrustedInputIndex = inputIndex
    nextInputIndex = inputIndex + 1
    return 'journal-gap'
  }

  const foldBoundary = (entry) => {
    const anchorProblem = validateBoundaryAnchors(entry, maxAcceptedInputIndex, previousAcceptedAnchor)
    if (anchorProblem !== null) {
      addFlag(anchorProblem === 'malformed' ? 'ANCHOR_INVALID' : 'ANCHOR_INCONSISTENT')
      raiseUnverified()
      addDecision('BOUNDARY_REJECTED', null, entry.journalSeq, `${entry.boundaryType} boundary has ${anchorProblem} anchors; not applied`)
      return
    }
    // R2: the boundary's accepted snapshot must be exactly reconciled at
    // this Journal position. A greater value is unreconciled/unverifiable
    // (never a gap witness); a smaller value contradicts records already
    // reconciled. A null snapshot is verifiable in M1 only when no
    // accepted Phase 5 records were supplied at all.
    if (entry.acceptedInputIndexUpTo === null) {
      if (acceptedRecords.length !== 0) {
        addFlag('BOUNDARY_UNVERIFIED')
        raiseUnverified()
        addDecision('BOUNDARY_REJECTED', null, entry.journalSeq, `${entry.boundaryType} boundary has a null acceptedInputIndexUpTo while accepted Phase 5 records exist; unverifiable in M1, not applied`)
        return
      }
    } else if (entry.acceptedInputIndexUpTo > lastTrustedInputIndex) {
      addFlag('BOUNDARY_UNRECONCILED')
      raiseUnverified()
      addDecision('BOUNDARY_REJECTED', null, entry.journalSeq, `${entry.boundaryType} boundary snapshot covers accepted records not yet reconciled at this position; not applied`)
      return
    } else if (entry.acceptedInputIndexUpTo < lastTrustedInputIndex) {
      addFlag('ANCHOR_INCONSISTENT')
      raiseUnverified()
      addDecision('BOUNDARY_REJECTED', null, entry.journalSeq, `${entry.boundaryType} boundary snapshot is behind records already reconciled at this position; not applied`)
      return
    }
    // R3: controlsSeenUpTo must exactly equal the latest HOST_CONTROL
    // reconciled before this position. This validates consistency of the
    // supplied data only; it cannot prove real-time capture or atomicity.
    let expectedControlsSeenUpTo = null
    for (const [inputIndex, record] of phase5ByInputIndex) {
      if (inputIndex <= lastTrustedInputIndex && record.kind === 'HOST_CONTROL') {
        if (expectedControlsSeenUpTo === null || inputIndex > expectedControlsSeenUpTo) {
          expectedControlsSeenUpTo = inputIndex
        }
      }
    }
    if (entry.controlsSeenUpTo !== expectedControlsSeenUpTo) {
      addFlag('ANCHOR_INCONSISTENT')
      raiseUnverified()
      addDecision('BOUNDARY_REJECTED', null, entry.journalSeq, `${entry.boundaryType} boundary controlsSeenUpTo does not match the latest reconciled HOST_CONTROL; not applied`)
      return
    }
    if (entry.acceptedInputIndexUpTo !== null) previousAcceptedAnchor = entry.acceptedInputIndexUpTo
    if (entry.boundaryType === 'SESSION_FINALIZED') {
      finalized = true
      addDecision('FINALIZED', null, entry.journalSeq, 'valid, trusted, consistent SESSION_FINALIZED applied')
      return
    }
    addDecision('BOUNDARY_APPLIED', null, entry.journalSeq, `${entry.boundaryType} boundary applied`)
    if (entry.boundaryType === 'RESUMED') {
      addDecision('CONTINUITY_BREAK', null, entry.journalSeq, 'session resumed; fresh committed evidence required before progression')
    }
  }

  for (const entry of validatedPrefix) {
    if (foldStopped) break
    if (finalized) {
      addFlag('POST_FINALIZATION_ENTRY')
      raiseInconsistent()
      addDecision('POST_FINALIZATION_ENTRY', entry.entryType === 'RECORD' ? entry.inputIndex : null, entry.journalSeq, 'entry after an applied SESSION_FINALIZED; not applied')
      continue
    }
    if (entry.entryType === 'BOUNDARY') {
      // A boundary whose accepted snapshot runs ahead of the fold first
      // gives any missing records inside its witness window the chance to
      // resolve as proven gaps; the boundary itself is then folded (and
      // its anchors re-checked) at the reconciled position.
      if (entry.acceptedInputIndexUpTo !== null && entry.acceptedInputIndexUpTo > lastTrustedInputIndex) {
        while (nextInputIndex <= entry.acceptedInputIndexUpTo && nextInputIndex < foldLimitInputIndex && !foldStopped) {
          if (resolveGapAt(nextInputIndex) !== 'journal-gap') break
        }
        if (foldStopped) break
      }
      foldBoundary(entry)
      continue
    }
    if (!phase5ByInputIndex.has(entry.inputIndex)) continue
    if (journalRecordByInputIndex.get(entry.inputIndex) !== entry) continue
    if (entry.inputIndex > nextInputIndex) {
      while (nextInputIndex < entry.inputIndex && nextInputIndex < foldLimitInputIndex && !foldStopped) {
        if (resolveGapAt(nextInputIndex) !== 'journal-gap') {
          if (!foldStopped) stopFoldAtUnmatched(nextInputIndex, entry.journalSeq)
          break
        }
      }
      if (foldStopped) break
    }
    if (entry.inputIndex < nextInputIndex) continue
    if (entry.inputIndex >= foldLimitInputIndex) {
      foldStopped = true
      break
    }
    const phase5Record = phase5ByInputIndex.get(entry.inputIndex)
    if (phase5Record.kind !== entry.recordType) {
      addFlag('RECORD_KIND_MISMATCH')
      raiseInconsistent()
      foldStopped = true
      addDecision('UNRESOLVED_RECORD', entry.inputIndex, entry.journalSeq, 'Journal RECORD type does not match the accepted Phase 5 record kind; trusted fold stops')
      break
    }
    if (entry.recordType === 'PERCEPTION') {
      const identityMatches = isNonNegativeInteger(phase5Record.frameId)
        && isNonNegativeInteger(entry.frameId)
        && phase5Record.frameId === entry.frameId
        && isNonNegativeInteger(phase5Record.sourceEpoch)
        && isNonNegativeInteger(entry.sourceEpoch)
        && phase5Record.sourceEpoch === entry.sourceEpoch
      if (!identityMatches) {
        addFlag('IDENTITY_MISMATCH')
        raiseInconsistent()
        foldStopped = true
        addDecision('IDENTITY_MISMATCH', entry.inputIndex, entry.journalSeq, 'Journal RECORD frameId/sourceEpoch do not exactly match the accepted Phase 5 record; trusted fold stops at this inputIndex')
        break
      }
      foldPerceptionEvidence(phase5Record, entry)
    } else if (phase5Record.control === 'WORKER_RESTARTED') {
      restartPending = true
      addDecision('CONTINUITY_BREAK', phase5Record.inputIndex, entry.journalSeq, 'WORKER_RESTARTED; pending correlations invalidated, fresh committed evidence required')
    } else {
      addDecision('CONTROL_APPLIED', phase5Record.inputIndex, entry.journalSeq, `HOST_CONTROL ${phase5Record.control ?? ''} folded`.trim())
    }
    lastTrustedInputIndex = entry.inputIndex
    nextInputIndex = entry.inputIndex + 1
  }

  // A supplied Journal that ends before every accepted Phase 5 record is
  // reconciled leaves the remaining records unmatched: each is first
  // given the chance to resolve as a proven gap; the first one that
  // cannot keeps the conservative stop. After an applied finalization,
  // unreconciled records keep the original conservative stop (nothing is
  // applied after SESSION_FINALIZED).
  if (!foldStopped && nextInputIndex <= maxAcceptedInputIndex && nextInputIndex < foldLimitInputIndex) {
    if (finalized) {
      stopFoldAtUnmatched(nextInputIndex, null)
    } else {
      while (nextInputIndex <= maxAcceptedInputIndex && nextInputIndex < foldLimitInputIndex && !foldStopped) {
        if (resolveGapAt(nextInputIndex) !== 'journal-gap') {
          if (!foldStopped) stopFoldAtUnmatched(nextInputIndex, null)
          break
        }
      }
    }
  }

  // Step 4: termination and aggregate integrity stay separate concepts.
  let termination
  if (finalized) {
    termination = 'FINALIZED'
  } else {
    termination = 'UNVERIFIED'
    addFlag('JOURNAL_TRUNCATED_OR_OPEN')
  }

  return {
    termination,
    integrity: integrityCause ?? 'TRUSTED',
    prayerCompletion: 'NOT_EVALUATED',
    decisions,
    flags,
    lastTrustedInputIndex,
  }
}
