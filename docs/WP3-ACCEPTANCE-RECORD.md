# WP3 — Acceptance Record (owner decision, 2026-11-26)

## Decision
- **WP3 (Live Prayer Movement Recognition Integration) is ACCEPTED by the
  project owner**, explicitly, on 2026-11-26, based on the documented
  acceptance criteria: the WP3 brief's verification requirements are its
  automated tests (§"Tests required", recorded green), and its workflow
  requires owner acceptance (brief, §"Required workflow and report", item 8);
  `docs/PHASE6-ARCHITECTURE.md` §9 records M2 acceptance as
  "transition/invalid fixture suites green" (recorded green).
- No documented WP3 criterion makes recognition of any specific posture an
  acceptance condition; WP3's scope is the posture-agnostic live wiring
  (camera → recognizer → WP2 adapter → WP1 engine → live panel).

## On-device verification record (owner-executed, 2026-11-26)
The owner ran the W3-01…W3-08 manual checklist on-device and reported:
camera start/stop and restart behaved correctly; leaving the camera frame
and returning behaved correctly with tracking resuming; the tested movements
appeared, except SUJUD, which did not appear even when prostration was
performed; the other camera/session behaviors were fine.

| Check | Result | Basis |
|---|---|---|
| W3-01 Panel present, idle session | PASS | Owner-reported |
| W3-02 Cycle opens at committed QIYAM | PASS | Owner-reported |
| W3-03 Stage progression through one rak'ah | **BLOCKED — recognizer limitation (not FAIL)** | SUJUD never produced by the recognizer on device |
| W3-04 Sequence-consistent counting | **BLOCKED — recognizer limitation (not FAIL)** | Depends on W3-03 |
| W3-05 Pairing warning / leave-and-return | PASS | Owner-reported |
| W3-06 Second rak'ah continues | **BLOCKED — recognizer limitation (not FAIL)** | Depends on a completed first cycle (W3-03) |
| W3-07 Stop finalizes the session | PASS | Owner-reported |
| W3-08 Restart is a fresh session | PASS | Owner-reported |

Record gaps (noted, not failures): the device model and browser/version,
the verbatim panel texts (final result line, stage lines), and the pairing
warning's three counts were not quoted back in the owner's report.

## Automated evidence (recorded separately from the manual marks)
`tests/livePrayerSession.test.js` (25 tests: frameId pairing, journal
mirroring, full fixture rak'ah including SUJUD, sequence-consistent counting,
finalization with SESSION_FINALIZED, pairing diagnostics) — passing; full
suite 539/539 on this working copy (verified 2026-11-26, including on the
owner's uploaded copy). The SUJUD-dependent behaviors blocked on device are
fixture-proven at the WP3 layer.

## SUJUD recognition — tracked separately (not a WP3 item)
The on-device absence of SUJUD is a known upstream recognizer limitation
(`src/lib/poseRecognition.js`), established by the owner's diagnostic
captures (Captures 1–4) and tracked on its own track: the A+B+C design is
owner-approved (2026-11-26); implementation awaits the owner's separate
unfreeze authorization for `poseRecognition.js` / `poseRecognition.test.js`
and the threshold decisions recorded in that track. WP3's acceptance neither
depends on nor resolves that issue.

## Phase 6 position after this record
- M0, M1: closed. WP-R1, WP1, WP2: closed. **WP3: ACCEPTED (this record).**
- **M3 is NOT started.** Its gate, decision **D6-10**, remains **undecided
  and unresolved**; nothing in this record decides it.
- Next gate: the owner's D6-10 decision, required before M3.
