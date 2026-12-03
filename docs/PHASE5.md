# Phase 5 — Perception-to-Host Integration (implemented 2026-11-23)

Goal: connect the pose perception pipeline to the host/session layer through a
defined event contract, so Phase 6 (Prayer Resolver) consumes a deterministic,
replayable input log instead of raw tracker callbacks.

## What was added

### `src/lib/perceptionAdapter.js` — Perception Adapter
Thin layer over the existing tracker (no pipeline rewrite). Consumes the
tracker's `onResult` / `onLifecycle` and emits contract events:

- **PERCEPTION** `{ kind, frameId, sourceEpoch, tMs, mediaTimeMs, tMsSource,
  timingQuality, poseStatus, visibleLandmarks, confidence, frameWidth,
  frameHeight, inferenceMs, flags }`
- **HOST_CONTROL** `{ kind: 'HOST_CONTROL', control: 'WORKER_RESTARTED',
  delegate, workerEpoch }` — per **D56 = A**: an independent control message
  with no seq, no tMs, no eventId. Emitted when the worker epoch increases
  (a worker restart), which also starts a new sourceEpoch.

Timing (OQ-3, owner-adopted Option B — OQ-3 itself remains OPEN;
Timing Correction applied 2026-11-23):
- `tMs` is the RAW frame `presentationTime` from rVFC metadata — validated
  (finite, >= 0) and NEVER clamped. Invalid or absent values yield
  `tMs = null`; no invalid value can enter the contract.
- The MediaPipe worker timestamp is a SEPARATE value (`workerTimestampMs`):
  derived from the raw frame time (or the callback time) and clamped strictly
  increasing, because MediaPipe requires it. It is never the contract's tMs,
  and the worker's echo of it is never surfaced as frame time
  (`result.timestamp` is the raw frame time or null).
- `tMsSource` names the true source of tMs: `'presentationTime'` or `'none'`.
  `mediaTimeMs` is a separate accompanying field, never a tMs source.
- `timingQuality: 'reliable'` means ONLY that a frame timestamp with
  presentation-time semantics is AVAILABLE. Availability, semantics, and
  metadata-to-pixel association are three different claims: the third is NOT
  proven by the first two and remains an open condition of OQ-3.
- rAF fallback: no frame timestamp exists, so `tMs = null`,
  `tMsSource: 'none'`, `timingQuality: 'degraded'` — no time is invented.
- Sources are never mixed inside one `sourceEpoch`: a source-class change
  (presentationTime <-> none) or a worker restart increments `sourceEpoch`.
  mediaTime availability changes do not affect the epoch.

### `src/lib/sessionOrchestrator.js` — Host / Session Orchestrator
- Session states: IDLE → ACTIVE ⇄ PAUSED → TERMINAL.
- **Serialized Input Log**: accepted records get a monotonic `inputIndex`;
  PERCEPTION records also get a monotonic `hostSeq` (distinct from frameId
  and tMs). `replay(handler)` re-delivers the log in inputIndex order.
- **D61.1 = B**: validation-rejected records do not consume an inputIndex.
- **T29-scope = YES**: HOST_CONTROL is accepted in every session state and
  consumes an inputIndex but no hostSeq.
- **D58(f)**: the validation counter is named `schemaViolation` and saturates
  at `Number.MAX_SAFE_INTEGER` (exported `saturatingIncrement`).
- PERCEPTION records are only accepted while ACTIVE; otherwise they are
  counted as `droppedOutOfSession` (not schema violations).
- Validation: integer frameId ≥ 0, integer sourceEpoch ≥ 1, tMs null or a
  finite number ≥ 0, poseStatus, timingQuality and tMsSource
  ('presentationTime' | 'none') within their enums.

### `src/lib/poseTracker.js` — timing hooks (additive, Timing Correction)
- `onFrame(now, metadata)` captures rVFC metadata per frame id:
  `{ tMs, mediaTimeMs, source, workerTimestampMs, callbackTimeMs }`, where
  `tMs` is the validated RAW `metadata.presentationTime` (or null),
  `workerTimestampMs` is the separate monotonic value sent to MediaPipe, and
  `mediaTimeMs` is `metadata.mediaTime` in ms (or null).
- Results are delivered as `{ ...data, timestamp, frameTiming }` where
  `timestamp` is the raw frame time or null — never the worker's monotonic
  echo. (Previously consumers fell back to processing time via
  `result.timestamp ?? performance.now()`; that fallback still applies
  whenever the raw frame time is null.)

### `src/screens/Features.jsx` — wiring
- Adapter + orchestrator are created with the tracker, started with the
  session, fed from `onResult` / `onLifecycle`, and ended on cleanup.
- The Pose diagnostics panel gains two rows: **Session (Phase 5)** and
  **Timing (last event)**, refreshed with the existing 500 ms diagnostics sync.

## Verification
- `npm test`: 370/370 passed (341 pre-existing + 29 Phase 5 / Timing
  Correction tests across `tests/perceptionAdapter.test.js`,
  `tests/sessionOrchestrator.test.js`, `tests/poseTracker.test.js` and the
  landmark-smoothing robustness cases in `tests/poseLandmarks.test.js`:
  increasing, repeated, regressing and null timestamps — the processor
  resets smoothing history on non-monotonic input instead of emitting
  invalid values).
- `npm run build`: succeeds.

## Explicitly NOT done (later phases / open items)
- No Prayer Resolver yet (Phase 6) — it will consume `getLog()` / `replay()`.
  D61.2 = X (timer drain only for handled records) applies at that layer.
- OQ-3 remains OPEN: this implementation does not claim proof that metadata
  belongs to the same pixels sent to the worker; it labels timing quality
  honestly instead.
- D51-S2 epoch hardening inside the tracker is unchanged by this phase.
