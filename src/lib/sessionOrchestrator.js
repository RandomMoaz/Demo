// Phase 5 — Host / Session Orchestrator.
//
// Owns the session lifecycle and the Serialized Input Log: every accepted
// record is appended in arrival order with a monotonically increasing
// inputIndex, so a session can be replayed deterministically (Phase 6's
// Prayer Resolver consumes exactly this log).
//
// Rules carried from the owner decision register:
// - D61.1 = B: a record REJECTED by validation does not consume an inputIndex,
//   so rejections never break the index sequence of accepted records.
// - D56 = A / T29-scope = YES: HOST_CONTROL records (e.g. WORKER_RESTARTED)
//   are accepted in every session state (IDLE, ACTIVE, PAUSED, TERMINAL).
//   They carry an inputIndex but NO hostSeq.
// - hostSeq is assigned only to PERCEPTION records, monotonically, and is a
//   different numbering from frameId and from tMs.
// - D58(f) CONFIRMED: the validation-failure counter is named `schemaViolation`
//   and saturates at Number.MAX_SAFE_INTEGER instead of wrapping.

export const SESSION_STATES = ['IDLE', 'ACTIVE', 'PAUSED', 'TERMINAL']

const POSE_STATUSES = ['tracking', 'partial', 'no-pose', 'multiple']
const TIMING_QUALITIES = ['reliable', 'degraded']
// tMsSource names the true source of tMs (Timing Correction): the raw frame
// presentationTime, or 'none' when no frame timestamp exists. mediaTime is a
// separate field, never a tMs source.
const TMS_SOURCES = ['presentationTime', 'none']

export function saturatingIncrement(value) {
  return value >= Number.MAX_SAFE_INTEGER ? Number.MAX_SAFE_INTEGER : value + 1
}

function isValidPerception(event) {
  if (!event || event.kind !== 'PERCEPTION') return false
  if (!Number.isInteger(event.frameId) || event.frameId < 0) return false
  if (!Number.isInteger(event.sourceEpoch) || event.sourceEpoch < 1) return false
  if (!(event.tMs === null || (Number.isFinite(event.tMs) && event.tMs >= 0))) return false
  if (!POSE_STATUSES.includes(event.poseStatus)) return false
  if (!TIMING_QUALITIES.includes(event.timingQuality)) return false
  if (!TMS_SOURCES.includes(event.tMsSource)) return false
  return true
}

export function createSessionOrchestrator({ onRecord = () => {} } = {}) {
  let state = 'IDLE'
  let hostSeq = 0
  let inputIndex = 0
  let log = []
  let lastEvent = null
  const counters = { schemaViolation: 0, accepted: 0, droppedOutOfSession: 0, controls: 0 }

  function append(record) {
    log.push(record)
    onRecord(record)
    return record
  }

  function ingest(event) {
    if (event?.kind === 'HOST_CONTROL') {
      const controlEventWithoutHostSeq = { ...event }
      delete controlEventWithoutHostSeq.hostSeq
      const record = { ...controlEventWithoutHostSeq, inputIndex: inputIndex++ }
      counters.controls += 1
      return { accepted: true, record: append(record) }
    }
    if (!isValidPerception(event)) {
      counters.schemaViolation = saturatingIncrement(counters.schemaViolation)
      return { accepted: false, reason: 'schema' }
    }
    if (state !== 'ACTIVE') {
      counters.droppedOutOfSession += 1
      return { accepted: false, reason: 'session-not-active' }
    }
    const record = { ...event, inputIndex: inputIndex++, hostSeq: ++hostSeq }
    counters.accepted += 1
    lastEvent = {
      tMsSource: event.tMsSource, timingQuality: event.timingQuality, sourceEpoch: event.sourceEpoch,
    }
    return { accepted: true, record: append(record) }
  }

  function start() {
    if (state === 'IDLE') state = 'ACTIVE'
    return state
  }
  function pause() {
    if (state === 'ACTIVE') state = 'PAUSED'
    return state
  }
  function resume() {
    if (state === 'PAUSED') state = 'ACTIVE'
    return state
  }
  function end() {
    if (state !== 'TERMINAL') state = 'TERMINAL'
    return state
  }
  function reset() {
    state = 'IDLE'
    hostSeq = 0
    inputIndex = 0
    log = []
    lastEvent = null
    counters.schemaViolation = 0
    counters.accepted = 0
    counters.droppedOutOfSession = 0
    counters.controls = 0
  }

  function getLog() {
    return log.map((record) => ({ ...record, flags: record.flags ? [...record.flags] : record.flags }))
  }

  // Deterministic replay: records are delivered in inputIndex order, exactly
  // as accepted. Returns how many records were replayed.
  function replay(handler) {
    let count = 0
    for (const record of getLog()) {
      handler(record)
      count += 1
    }
    return count
  }

  function getSnapshot() {
    return {
      state,
      hostSeq,
      logLength: log.length,
      counters: { ...counters },
      lastEvent: lastEvent ? { ...lastEvent } : null,
    }
  }

  return {
    ingest, start, pause, resume, end, reset, getLog, replay, getSnapshot,
    get state() { return state },
  }
}
