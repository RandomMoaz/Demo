import { summarizePoseResult } from './poseTracker'

// Phase 5 — Perception Adapter.
//
// Converts raw pose-tracker output into the Perception-to-Host event contract.
// The adapter is a thin layer over the existing pipeline (no pipeline rewrite):
// it consumes the tracker's onResult / onLifecycle callbacks and emits:
//
//   PERCEPTION events  { kind, frameId, sourceEpoch, tMs, mediaTimeMs, tMsSource,
//                        timingQuality, poseStatus, visibleLandmarks, confidence,
//                        frameWidth, frameHeight, inferenceMs, flags }
//   HOST_CONTROL       { kind: 'HOST_CONTROL', control: 'WORKER_RESTARTED',
//                        delegate, workerEpoch }   // D56 = A: an independent
//                        // control message with NO seq, NO tMs, NO eventId.
//
// Timing honesty (OQ-3, owner-adopted Option B; Timing Correction 2026-11-23):
// - tMs is the RAW frame presentationTime (validated, never clamped), never
//   processing/arrival time and never the worker's monotonic timestamp.
// - tMsSource names the true source of tMs itself: 'presentationTime' when a
//   frame timestamp exists, 'none' when it does not. metadata.mediaTime is a
//   separate accompanying field (mediaTimeMs); it is NOT a tMs source.
// - timingQuality 'reliable' means ONLY that a frame timestamp with
//   presentation-time semantics is AVAILABLE. Three different claims must not
//   be conflated: (1) timestamp availability, (2) timestamp semantics,
//   (3) metadata-to-pixel association — (3) is NOT proven by (1) or (2) and
//   remains an open condition of OQ-3.
// - On the requestAnimationFrame fallback there is no frame timestamp:
//   tMs is null and timingQuality is 'degraded' — no time is invented.
// - Timing sources are never mixed inside one sourceEpoch: if the source
//   class changes, or the worker restarts, sourceEpoch increments.

const SOURCE_PRESENTATION = 'presentationTime'
const SOURCE_NONE = 'none'

function timingSourceOf(frameTiming) {
  if (!frameTiming) return SOURCE_NONE
  return frameTiming.tMs != null ? SOURCE_PRESENTATION : SOURCE_NONE
}

export function createPerceptionAdapter({ onEvent = () => {}, onControl = () => {} } = {}) {
  let sourceEpoch = 1
  let lastTimingSource = null
  let lastWorkerEpoch = null
  let lastFrameId = -1

  function handleResult(result) {
    if (!result || result.id == null) return null
    const timing = result.frameTiming || null
    const tMsSource = timingSourceOf(timing)
    // A new timing-source class starts a new sourceEpoch (Option B: never mix
    // time sources inside one epoch).
    if (lastTimingSource !== null && tMsSource !== lastTimingSource) sourceEpoch += 1
    lastTimingSource = tMsSource

    const summary = summarizePoseResult(result.poses)
    const flags = []
    if (result.id <= lastFrameId) flags.push('duplicate-or-out-of-order')
    if (result.id > lastFrameId) lastFrameId = result.id

    const event = {
      kind: 'PERCEPTION',
      frameId: result.id,
      sourceEpoch,
      tMs: timing?.tMs ?? null,
      mediaTimeMs: timing?.mediaTimeMs ?? null,
      tMsSource,
      // 'reliable' = a frame timestamp is available (see header: availability
      // only — metadata-to-pixel association is NOT proven; OQ-3 stays OPEN).
      timingQuality: timing?.tMs != null ? 'reliable' : 'degraded',
      poseStatus: summary.status,
      visibleLandmarks: summary.visible,
      confidence: summary.confidence,
      frameWidth: result.width || null,
      frameHeight: result.height || null,
      inferenceMs: result.durationMs ?? null,
      flags,
    }
    onEvent(event)
    return event
  }

  function handleLifecycle(state) {
    if (!state || state.epoch == null) return null
    if (lastWorkerEpoch !== null && state.epoch > lastWorkerEpoch) {
      // A worker restart is a new timing context: bump the source epoch and
      // notify the host with an independent control message (D56 = A).
      sourceEpoch += 1
      const control = {
        kind: 'HOST_CONTROL',
        control: 'WORKER_RESTARTED',
        delegate: state.activeDelegate ?? state.requestedDelegate ?? null,
        workerEpoch: state.epoch,
      }
      onControl(control)
      lastWorkerEpoch = state.epoch
      return control
    }
    lastWorkerEpoch = state.epoch
    return null
  }

  function reset() {
    sourceEpoch = 1
    lastTimingSource = null
    lastWorkerEpoch = null
    lastFrameId = -1
  }

  return {
    handleResult,
    handleLifecycle,
    reset,
    get sourceEpoch() { return sourceEpoch },
  }
}
