# Skeleton / Pose init fixes — 2026-11-23 (v2: speed pass)

Base: local working copy of branch `qr-visible` @ `09dbed5` (incl. Phase 4 diagnostics build `phase4-init-diagnostics-3`).

## Problem
Locally, the pose Worker never became ready: "Worker did not initialize within
30000ms (delegate: CPU)". Init had to download ~20MB (WASM 14.6MB + model 5.8MB)
inside a 30s budget, the model fetch used `cache: 'no-store'` (full re-download on
every attempt), and the main-thread recovery spawned a fresh Worker that repeated
the whole download — so slow links / Dev Tunnel runs timed out twice and pose
tracking never started (no skeleton).

## Changes
1. `src/workers/poseLandmarker.worker.js` — `requireHttp200`: GET responses now use
   `cache: 'default'` so the model is cached and worker restarts are cheap. HEAD
   asset checks stay `no-store` so replaced assets are still detected.
2. `src/lib/poseTracker.js` — default `initTimeoutMs` raised 30000 → 90000 to cover
   the full handshake (HEAD checks + WASM + model + delegate creation) on slow links.
3. `tests/poseLandmarker.worker.test.js` — updated the one expectation that encoded
   the old behavior (model GET `no-store` → `default`).

## Verification
- `npm test`: 341/341 passed.
- `npm run build`: succeeds; dist contains the pose worker chunk,
  `dist/mediapipe/wasm/*` and `dist/models/pose_landmarker_lite.task`.

## Notes
- The diagnostics panel in this copy already carries the Phase 4 lifecycle-state
  fix (status no longer derived from the 40-event ring buffer).
- Still requires a real camera to see the skeleton; the dev PC has none.
- Architecture items from the review track (OQ-3 frame identity, D51-S2) are
  unchanged — these fixes are runtime reliability only.

## v2 — speed pass (skeleton appeared but took ~90s)
4. `src/workers/poseLandmarker.worker.js` — the model download now starts in
   parallel with the WASM fileset resolution instead of serially after it.
5. `src/screens/Features.jsx` — on mount, the app pre-fetches the model and the
   WASM binary into the HTTP cache, so by the time Start camera is pressed most
   of the ~20MB is already local. First-ever visit still pays one full download;
   subsequent opens are fast.
