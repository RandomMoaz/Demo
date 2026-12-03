# Phase 4 — Decision Record (owner decisions, 2026-11-23)

This record supplements the Phase 4 audit (`Phase-4-Audit-Report.md`, kept in the
project archive) and the Phase 5 closeout review. It does not rewrite or erase any
prior audit finding or verdict; it records the owner's decisions on the items those
reviews left open.

## Status summary
- **Phase 5: formally ACCEPTED by the owner.** (The `poseTracker.js` timing-comment
  correction that closed Phase 5's last documentation note was a comment-only change.)
- **Phase 4: ACCEPTED WITH DEFERRED ITEMS** — the owner's explicit, formal decision
  (2026-11-23). The prior technical verdict was ACCEPTED WITH CONDITIONS; the owner
  has decided each open condition as recorded below. Phase 4 is not accepted
  unconditionally: F5 and the Lifecycle Diagnostics deployment remain outstanding
  as deferred work.
- **OQ-3: OPEN.** Nothing in this record closes it.

## F5 — Pose Recognition History survives camera stop: DEFERRED (not fixed)
- Finding: the pose recognition history recorder (Features.jsx) is created once per
  component mount and is not cleared by the camera-stop reset path, so entries can
  mix across camera sessions. Impact assessed as low: the history is consumed only
  by the diagnostics panel; recognition and the Phase 5 contract do not read it.
- **Owner decision: defer the fix until after Phase 4.** It is recorded as a known,
  low-risk UX/diagnostics limitation, scheduled for a later reliability/cleanup pass.
- F5 is NOT fixed. Do not mark it fixed.

## F6 — Shared per-session recovery budget: ACCEPTED KNOWN LIMITATION (not fixed)
- Finding: `recoveryUsed` in poseTracker.js is a single per-session boolean consumed
  by unlike failure kinds (frame timeout, init timeout, init error, inference error,
  worker runtime/message/creation errors); one kind's recovery removes recovery for
  the others within the same camera session. A new tracker per camera activation
  resets the budget.
- **Owner decision: accept as a known limitation for now. The current recovery
  policy is preserved and must not be changed.**
- Mixed-failure-sequence tests may be added in a later reliability pass; they are
  not added now. F6 is NOT fixed. Do not mark it fixed.

## Lifecycle Diagnostics deployment: DEFERRED until final integrated release
- The **local working copy** contains the Lifecycle Diagnostics fix (diagnostics
  status derived from independent lifecycle state instead of the 40-event ring
  buffer — the audit's F1/F2 defect).
- The **currently deployed Vercel build does NOT contain that fix** and still has
  the old ring-buffer behavior. The deployment is not fixed; do not imply otherwise.
- **Owner decision: defer deployment** until the trained model is integrated and
  the application is ready for its final integrated release. No deployment now,
  and no final deployment until model integration and release readiness.

## Deferred-work register (Phase 4)
| Item | State | Scheduled for |
|---|---|---|
| F5 history reset on camera stop | Deferred, not fixed | Later reliability/cleanup pass |
| F6 mixed-failure tests (policy itself accepted) | Deferred, not added | Later reliability pass |
| Lifecycle Diagnostics deployment | Deferred | Final integrated release |
| OQ-3 (metadata-to-pixel association) | OPEN | Unscheduled — research item |
