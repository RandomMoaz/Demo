# M4 Scope Proposal — Resolver-State Diagnostics Display

**STATUS: APPROVED, IMPLEMENTED, AND CLOSED.**
This proposal was approved by the owner and implemented under a separate
implementation authorization; M4 was accepted and officially closed by the
owner on 2026-11-27. See `docs/M4-ACCEPTANCE-RECORD.md`. The text below is
the proposal as approved and is preserved unchanged.

- Project: OSWA / Ebadah AI Prayer Trainer (working copy: Demo-test-fix)
- Date prepared: 2026-11-26
- Governing decision: **D6-11 — OWNER DECIDED (2026-11-26): Option 1,
  Diagnostics Panel Only** (recorded in `docs/PHASE6-ARCHITECTURE.md` §7,
  decision register row D6-11 and the D6-11 gate paragraph).
- Milestone definition: `docs/PHASE6-ARCHITECTURE.md` §9 — "M4 — Integration.
  Wiring-point join + Phase 6 Journal in Features.jsx; diagnostics-only
  display of Resolver state (depends on D6-11). Acceptance: integration tests
  green; on-device smoke check by the owner."

## 1. Purpose

Add a Resolver-state diagnostics section to the existing Pose diagnostics
panel in `src/screens/Features.jsx`, so the session's Resolver-level trust
state (termination, integrity, flags, trusted progress) is visible for
debugging and device verification. Nothing else changes: the wiring-point
join and the Phase 6 Journal already exist in Features.jsx as accepted WP3
work and are **not** part of this proposal's implementation scope.

## 2. Verified current state (facts, not design)

- The WP3 bridge snapshot already carries the full integration result:
  `createLivePrayerSession().getSnapshot()` returns
  `{ integration, finalized, journalLength, unresolvedFrameCount,
  rejectedAttachCount, missingRecognitionCount, eventHistory }`
  (`src/lib/livePrayerSession.js`, `getSnapshot` at L211–220). No bridge
  change is needed to obtain Resolver state.
- `integration` is the WP2 result `{ m1, engine, prayerCompletion,
  tasleemSource, tasleemMarkersApplied }`; `integration.m1` is the M1
  Resolver result with exactly the fields `termination`, `integrity`,
  `prayerCompletion` (always `'NOT_EVALUATED'` at the Resolver level),
  `decisions`, `flags`, `lastTrustedInputIndex`. The bridge already reads
  `integration.m1.lastTrustedInputIndex` internally
  (`src/lib/livePrayerSession.js` L186).
- Features.jsx currently renders from the snapshot only the **engine-level**
  fields and the integration `prayerCompletion` in the user-facing live panel
  (`src/screens/Features.jsx` L706–716). No `integration.m1.*` field is
  rendered anywhere in the UI today.
- The Pose diagnostics panel is the existing `<details>` block in
  Features.jsx (from L494; the Diagnostic Capture UI sits directly under its
  summary). The panel is a developer/diagnostics surface in English technical
  style; the user-facing live prayer panel is a separate bilingual section
  (L703+).

## 3. Proposed display fields (design proposal)

All fields are read from `liveSessionSnapshot.integration.m1`. Labels are
neutral diagnostics labels in the existing panel's English technical style.

| Field | Proposed | Rendering rule |
|---|---|---|
| `termination` | **Include** — label "Resolver termination" | Rendered verbatim (e.g. `FINALIZED`, `UNVERIFIED`, `INCONSISTENT`). |
| `integrity` | **Include** — label "Resolver integrity" | Rendered verbatim (e.g. `CONSISTENT`, `UNVERIFIED`, `INCONSISTENT`). |
| `flags` | **Include** — label "Resolver flags" | Comma-joined list; empty array renders as `none`. Flags are internal codes (e.g. `JOURNAL_GAP`, `CONTROL_GAP`, `UNRESOLVED_GAP`) shown as-is for diagnostics; no user-facing wording is derived from them. |
| `lastTrustedInputIndex` | **Include** — label "Last trusted input index" | Rendered as the integer; `-1` means no record has been reconciled yet (stated in a one-line note under the section, not reinterpreted). |
| `decisions` | **Exclude — decided (Q2, §8)** | Neither the decision log nor a "Resolver decisions: N" count is displayed in v1. The log is large and internal, and a bare count carries no diagnostic value next to the four included fields. |
| `prayerCompletion` (Resolver-level, always `NOT_EVALUATED`) | **Exclude** | The meaningful completion value is the integration-level `prayerCompletion`, already displayed with accepted wording in the WP3 live panel. Duplicating the Resolver's constant `NOT_EVALUATED` in diagnostics would invite confusion between the two levels. |

**Absent/null handling (safe rendering):** before the first integration
exists, `snapshot.integration` is `null`; the section then renders a single
neutral line "Resolver state: not available yet" and no field rows — the same
absent-state pattern the live panel already uses. No placeholder values are
invented for any field.

## 4. In-scope work (subject to later authorization)

- `src/screens/Features.jsx`: add one Resolver-state section inside the
  existing Pose diagnostics panel only, reading `integration.m1` from the
  existing live-session snapshot state. No other Features change.
- `tests/resolverDiagnostics.test.jsx` (new file): rendering tests for that
  section (placement decided in §8, Q1).

## 5. Explicitly out of scope

- No change to the user-facing WP3 live panel, its content, or its accepted
  wording (including the "sequence-consistent" terminology and the tasleem
  caveat).
- No user-facing Resolver trust/completion feedback of any kind (D6-11
  Option 1). No religious verdicts, prayer-validity claims, or scoring
  anywhere (D6-6 / D6-7 remain in force).
- No changes to the Resolver (`src/lib/prayerResolver.js`), the sequence
  engine (`src/lib/prayerSequenceEngine.js`), the Journal, the WP2 adapter
  (`src/lib/prayerSessionIntegration.js`), the WP3 bridge
  (`src/lib/livePrayerSession.js`), the orchestrator, or any session-fold
  logic.
- No changes to the frozen files `src/lib/poseRecognition.js` and
  `tests/poseRecognition.test.js`.
- No SUJUD A+B+C implementation or unfreezing. No WP-R2 / tasleem validation
  work. No F1 hardening (deferred; unchanged by this proposal). No unrelated
  refactoring or cleanup.

## 6. Acceptance criteria (for the future implementation package)

- Focused rendering tests cover every displayed field (termination,
  integrity, flags incl. the empty case, lastTrustedInputIndex incl. `-1`)
  and the absent-integration (`null`) case.
- Tests prove the user-facing WP3 panel's rendered content is unchanged.
- Existing relevant integration tests (WP2 adapter, WP3 bridge, Features
  rendering suites) remain passing; full suite green; build succeeds.
  (Criteria only — no test counts are asserted in advance.)
- The owner performs an on-device smoke check of the diagnostics panel, per
  the §9 M4 acceptance line.
- An independent read-only audit confirms only the explicitly authorized
  files changed and all frozen/closed boundaries remain intact.

## 7. Dependencies and risks

- D6-11 is resolved (Option 1); this proposal depends on nothing else that
  is undecided. D6-9 remains undecided and is irrelevant here (no
  duration-aware display is proposed).
- WP3 wiring and the Journal are already accepted; they are prerequisites
  satisfied in advance, not M4 deliverables, and must not be double-counted.
- Production tasleem emission remains disabled while WP-R2 is unvalidated;
  the diagnostics display does not change that, and the existing live-panel
  caveat stays as accepted.
- Diagnostics-only display introduces no new user-facing religious-content
  claims, so the religious-content review flagged in the D6-11 register row
  for the user-facing option is not triggered by this proposal.

## 8. Finalized decisions (2026-11-26 — open questions resolved)

- **Q1 — test placement: a new dedicated file,
  `tests/resolverDiagnostics.test.jsx`.** Evidence from the repository's
  existing conventions: all tests live flat in `tests/` and Vitest includes
  `tests/**/*.test.{js,jsx}` (`vite.config.js` L8, environment `node`,
  setup `tests/setup.js`); React/JSX rendering tests use the `.test.jsx`
  extension with camelCase subject names — `tests/prayerCamera.test.jsx`,
  `tests/screens.test.jsx`, and
  `tests/poseRecognitionHistory.integration.test.jsx` — and the two
  Features-rendering suites import `{ Salah }` from
  `../src/screens/Features.jsx`, wrap it in `AppProvider`, and render with
  `react-test-renderer` (`act`, `create`). A dedicated
  `resolverDiagnostics.test.jsx` follows the same location, extension, and
  naming convention and keeps the diagnostics-rendering tests separate from
  the camera and history suites. The exact implementation file list is
  therefore: `src/screens/Features.jsx` (presentation only) +
  `tests/resolverDiagnostics.test.jsx` (new).
- **Q2 — decisions display: omitted entirely.** The v1 diagnostics section
  shows neither the Resolver `decisions` log nor a decisions count. The
  section is limited to the four fields in §3 (`termination`, `integrity`,
  `flags` — rendered as `none` when empty — and `lastTrustedInputIndex`,
  shown as-is including `-1`, with the §3 explanatory note). When
  `integration.m1` is unavailable, the section shows the single neutral
  line "Resolver state: not available yet". Resolver-level
  `prayerCompletion` remains excluded because it is `NOT_EVALUATED` in
  this v1 surface.

## 9. Authorization gate

This document is a proposal. M4 has not started and is not authorized.
Approval of this proposal by the owner, followed by a separate explicit
implementation authorization naming the exact files, are both required
before any code or test file changes.
