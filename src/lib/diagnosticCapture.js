// Local, opt-in diagnostic capture for Prayer Trainer phone testing.
//
// Records only values the application already produces at the camera
// onResult point: the recognizer output object (preserved as-is), the
// tracker frame id, the raw tracker result timestamp, the tracker frame
// timing object, tracker summary fields, processed landmark counts, the
// processed joint angles, and scalar vertical geometry derived from the
// processed joints. It never records video, images, or raw landmark
// coordinate arrays, never sends data anywhere, and is never read by any
// recognition or sequence code.
//
// Timestamp semantics (verified against poseTracker.js): the raw result
// timestamp is the validated requestVideoFrameCallback presentationTime
// in milliseconds on the video clock, or null when it was absent/invalid
// or the rAF fallback path was used. It is NOT epoch time and does not
// share a clock with performance.now(). frameTiming.source records
// whether the frame arrived via 'rvfc' or 'raf'. capturedAtIso is the
// wall-clock time at capture; capturePerformanceNowMs is the monotonic
// performance.now() reading at capture. The three clocks are kept in
// separate fields on purpose.

const SCHEMA_VERSION = 1
const DEFAULT_MAX_RECORDS = 5000
const DEFAULT_MAX_BYTES = 8000000
const MAX_LABEL_LENGTH = 120

const VERTICAL_GEOMETRY_INDEXES = Object.freeze({
  shoulders: Object.freeze([11, 12]),
  hips: Object.freeze([23, 24]),
  knees: Object.freeze([25, 26]),
})

export function sanitizeCaptureLabel(label) {
  if (typeof label !== 'string') return null
  const sanitized = label
    .replace(/[\r\n]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_LABEL_LENGTH)
  return sanitized.length > 0 ? sanitized : null
}

function sanitizeFilenameSuffix(suffix) {
  const cleaned = String(suffix ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 8)
  return cleaned.length > 0 ? cleaned : 'capture'
}

export function buildCaptureFilename(date, suffix) {
  const pad = (value) => String(value).padStart(2, '0')
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  return `oswa-prayer-diagnostics-${day}-${time}-${sanitizeFilenameSuffix(suffix)}.jsonl`
}

// Pure diagnostic derivation of the same vertical geometry the pose
// classifier computes internally in poseRecognition.js (verticalOrder +
// personHeight + the two ratios). It reads only the processed pose's
// joint reliability flags and normalized Y values — never the raw
// landmark array — and its output is recorded for offline analysis
// only; nothing in recognition consumes it. Values are post-smoothing
// whenever the landmark processor smoothed the joints.
export function deriveVerticalGeometry(processedPose) {
  const joints = processedPose?.joints
  if (!Array.isArray(joints)) return null
  const meanReliableY = (indexes) => {
    const values = indexes
      .map((index) => joints[index])
      .filter((joint) => joint && joint.reliable === true && Number.isFinite(joint.y))
      .map((joint) => joint.y)
    return values.length > 0 ? values.reduce((sum, value) => sum + value, 0) / values.length : null
  }
  const shouldersY = meanReliableY(VERTICAL_GEOMETRY_INDEXES.shoulders)
  const hipsY = meanReliableY(VERTICAL_GEOMETRY_INDEXES.hips)
  const kneesY = meanReliableY(VERTICAL_GEOMETRY_INDEXES.knees)
  if (shouldersY === null || hipsY === null || kneesY === null) return null
  const personHeight = Math.max(0.001, kneesY - shouldersY)
  return {
    shouldersY,
    hipsY,
    kneesY,
    personHeight,
    hipShoulderVerticalRatio: (hipsY - shouldersY) / personHeight,
    shoulderHipLevelRatio: Math.abs(shouldersY - hipsY) / personHeight,
  }
}

function defaultPerformanceNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : null
}

function defaultSuffix() {
  return Math.random().toString(36).slice(2, 6)
}

export function createDiagnosticCapture({
  maxRecords = DEFAULT_MAX_RECORDS,
  maxBytes = DEFAULT_MAX_BYTES,
  now = () => new Date(),
  performanceNow = defaultPerformanceNow,
  createSuffix = defaultSuffix,
} = {}) {
  let phase = 'idle'
  let header = null
  let records = []
  let recordBytes = 0
  let serializationErrorCount = 0
  let stopReason = null
  let stoppedAtIso = null

  const safeIsoNow = () => {
    try {
      return now().toISOString()
    } catch {
      return null
    }
  }

  const safePerformanceNow = () => {
    try {
      const value = performanceNow()
      return Number.isFinite(value) ? value : null
    } catch {
      return null
    }
  }

  function getState() {
    return {
      phase,
      recording: phase === 'recording',
      hasCapture: header !== null,
      finalized: phase === 'stopped',
      recordCount: records.length,
      serializedRecordBytes: recordBytes,
      serializationErrorCount,
      stopReason,
      label: header?.label ?? null,
      startedAtIso: header?.startedAtIso ?? null,
      stoppedAtIso,
      filename: header?.filename ?? null,
      maxRecords,
      maxBytes,
    }
  }

  function start({ label } = {}) {
    if (phase === 'recording') return { started: false, reason: 'already-recording', state: getState() }
    if (phase === 'stopped') return { started: false, reason: 'existing-capture-held', state: getState() }
    const startedAt = now()
    header = {
      type: 'capture-header',
      schemaVersion: SCHEMA_VERSION,
      app: 'oswa-prayer-trainer',
      label: sanitizeCaptureLabel(label),
      startedAtIso: startedAt.toISOString(),
      filename: buildCaptureFilename(startedAt, createSuffix()),
      maxRecords,
      maxBytes,
    }
    records = []
    recordBytes = 0
    serializationErrorCount = 0
    stopReason = null
    stoppedAtIso = null
    phase = 'recording'
    return { started: true, reason: null, state: getState() }
  }

  function stop(reason = 'owner-stop') {
    if (phase !== 'recording') return getState()
    phase = 'stopped'
    stopReason = reason
    stoppedAtIso = safeIsoNow()
    return getState()
  }

  function record(input = {}) {
    try {
      if (phase !== 'recording') return false
      if (records.length >= maxRecords) {
        stop('record-cap-reached')
        return false
      }
      const entry = {
        type: 'record',
        seq: records.length,
        capturedAtIso: safeIsoNow(),
        capturePerformanceNowMs: safePerformanceNow(),
        frameId: input.frameId ?? null,
        resultTimestamp: input.resultTimestamp ?? null,
        frameTiming: input.frameTiming ?? null,
        trackingStatus: input.trackingStatus ?? null,
        trackerConfidence: input.trackerConfidence ?? null,
        validLandmarkCount: input.validLandmarkCount ?? null,
        landmarkCount: input.landmarkCount ?? null,
        jointAngles: input.jointAngles ?? null,
        verticalGeometry: input.verticalGeometry ?? null,
        recognized: input.recognized ?? null,
      }
      let snapshot
      try {
        snapshot = JSON.parse(JSON.stringify(entry))
      } catch {
        serializationErrorCount += 1
        snapshot = {
          type: 'record',
          seq: records.length,
          capturedAtIso: entry.capturedAtIso,
          frameId: typeof input.frameId === 'number' ? input.frameId : null,
          serializationError: true,
        }
      }
      const snapshotBytes = JSON.stringify(snapshot).length + 1
      if (recordBytes + snapshotBytes > maxBytes) {
        stop('capture-size-cap-reached')
        return false
      }
      records.push(snapshot)
      recordBytes += snapshotBytes
      return true
    } catch {
      serializationErrorCount += 1
      return false
    }
  }

  function discard() {
    if (phase === 'recording') return { discarded: false, reason: 'still-recording', state: getState() }
    header = null
    records = []
    recordBytes = 0
    serializationErrorCount = 0
    stopReason = null
    stoppedAtIso = null
    phase = 'idle'
    return { discarded: true, reason: null, state: getState() }
  }

  function buildJsonl() {
    if (header === null) return null
    const lines = [JSON.stringify(header)]
    for (const recordEntry of records) lines.push(JSON.stringify(recordEntry))
    if (phase === 'stopped') {
      const body = `${lines.join('\n')}\n`
      const serializedBytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(body).length : body.length
      lines.push(JSON.stringify({
        type: 'capture-footer',
        finalized: true,
        stopReason,
        stoppedAtIso,
        recordCount: records.length,
        serializationErrorCount,
        serializedBytesBeforeFooter: serializedBytes,
      }))
    }
    return `${lines.join('\n')}\n`
  }

  return { start, stop, record, discard, buildJsonl, getState }
}

export function triggerBlobDownload(filename, text, { documentRef, urlRef } = {}) {
  try {
    const doc = documentRef ?? (typeof document !== 'undefined' ? document : null)
    const urlApi = urlRef ?? (typeof URL !== 'undefined' ? URL : null)
    if (!doc || !urlApi || typeof urlApi.createObjectURL !== 'function') return false
    const blob = new Blob([text], { type: 'application/x-ndjson' })
    const url = urlApi.createObjectURL(blob)
    const anchor = doc.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.rel = 'noopener'
    if (doc.body) doc.body.appendChild(anchor)
    anchor.click()
    if (typeof anchor.remove === 'function') anchor.remove()
    setTimeout(() => {
      try {
        urlApi.revokeObjectURL(url)
      } catch {
        // Revocation is best-effort cleanup only.
      }
    }, 1000)
    return true
  } catch {
    return false
  }
}
