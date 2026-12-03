# Phase 6 — Prayer Resolver: Architecture Specification (PROPOSAL)
Status: design proposal for owner review, 2026-11-23; revised the same day after
owner review corrections (full-log ordering by inputIndex, pause/resume and
terminal semantics verified against sessionOrchestrator.js, wiring-point
correlation API verified against Features.jsx / sessionOrchestrator.js, and a
single-journal logging strategy). Nothing in this document is
implemented. **D6-1 was OWNER APPROVED on 2026-11-23** (Option 1, subject to
the safeguards recorded in §3 and §7), and **D6-8, D6-12, D6-13, and D6-14
were OWNER APPROVED on 2026-11-23** (decision records in §4, §6, and §7).
Every other item marked OWNER DECISION remains unsettled. These approvals
are architecture decisions only — they do not authorize implementation. The accepted Phase 5
contract (docs/PHASE5.md) is unchanged by this document. OQ-3 remains OPEN and is
out of scope for Phase 6: nothing here claims or requires metadata-to-pixel
association.

## 1. Inspected sources (ground truth for this spec)
- `docs/PHASE5.md` — accepted Phase 5 contract and decision register references.
- `src/lib/perceptionAdapter.js` — PERCEPTION / HOST_CONTROL event shapes.
- `src/lib/sessionOrchestrator.js` — session states, Serialized Input Log,
  inputIndex / hostSeq, validation, replay.
- `src/lib/poseRecognition.js` — the existing posture recognizer
  (`classifyPrayerPose`, `createPrayerPoseRecognizer`).
- `src/lib/poseLandmarks.js` — landmark processing/smoothing feeding the recognizer.
- `src/screens/Features.jsx` — current wiring: tracker → adapter → orchestrator;
  tracker → landmark processor → recognizer → history panel.
- Tests: `tests/perceptionAdapter.test.js`, `tests/sessionOrchestrator.test.js`,
  `tests/poseRecognitionHistory.integration.test.jsx` (wiring behavior).
No Phase 6 code, notes, or prior specification exist in the repository.

## 2. Component boundaries
- **Pose tracker / worker** (existing): frames, landmarks, lifecycle. Unchanged.
- **Perception Adapter** (existing, accepted): tracker output → PERCEPTION events
  and HOST_CONTROL (WORKER_RESTARTED). Unchanged.
- **Session Orchestrator** (existing, accepted): session lifecycle + Serialized
  Input Log; the ordering and replay authority (inputIndex, hostSeq). Unchanged.
- **Pose recognizer** (existing): processed landmarks → posture classification
  with candidate/committed semantics (`stableFrames` temporal confirmation),
  taxonomy `QIYAM, RUKU, ITIDAL, SUJUD, JALSA, SECOND_SUJUD, TASHAHHUD` plus
  `UNKNOWN`; statuses include `candidate`, `ambiguous`, `insufficient-evidence`,
  `tracking-unavailable`. Unchanged by Phase 6.
- **Prayer Resolver** (new, this phase): consumes ordered records and committed
  posture evidence; owns prayer-state decisions only — progression through the
  prayer sequence, rak'ah counting (once rules are approved), and session
  completion classification. It owns no perception, no classification, and no
  session lifecycle.

## 3. The recognition-input problem (critical)
The accepted PERCEPTION contract carries `poseStatus`
(tracking / partial / no-pose / multiple) — **not** the posture classification.
The recognizer's output today flows only to the Features history panel. The two
streams carry **no shared persisted identity**:

| Identity / field | PERCEPTION event (in orchestrator log) | Recognizer output (today) |
|---|---|---|
| frameId | yes (= tracker result id) | **no** — never passed in |
| hostSeq / inputIndex | yes (log-assigned) | no |
| sourceEpoch | yes | no |
| timestamp | tMs: raw presentationTime or null | input pose timestamp = `result.timestamp ?? performance.now()` (Features wiring); history entries use wall-clock `Date.now()` |
| posture | no | yes: state / candidate / confirmedPose / stable / committed / status / confidence |

Consequences:
- A post-hoc join of the two streams from stored data is **not safe**: the only
  common value is a timestamp that is nullable on one side and a processing-time
  fallback on the other. **tMs must never be the join key** (nullable by design;
  and OQ-3 forbids assuming timestamp↔pixel association anyway).
- However, both streams are *produced* inside the same Features `onResult`
  callback from the same tracker result (`result.id`). A join **at the wiring
  point, at production time**, is exact by construction — the frameId is in scope
  for both. Nothing today records that join.

### Option 1 — Two coordinated inputs, joined at the wiring point (OWNER APPROVED — see the D6-1 decision record below)
The Resolver consumes (a) the orchestrator log for session/order/control
semantics and (b) committed-recognition records assembled **in Features at
production time**, each stamped with the frameId and sourceEpoch of the tracker
result that produced it, and the hostSeq/inputIndex of the corresponding log
record once ingested. The assembled pairs are appended to a new Phase 6
**Journal** (see §6) — without a recorded join, replay cannot reproduce posture
decisions, because posture is not in the orchestrator log.
- Correlation API — verified against the actual code: `orchestrator.ingest()`
  **synchronously returns** `{ accepted, record }`, and the returned record
  carries the assigned `inputIndex` and, for PERCEPTION, `hostSeq`
  (sessionOrchestrator.js:57–73; the internal `append` returns the record,
  L51–55). Features today **discards** that return value
  (Features.jsx:330–331: `onEvent: (event) => orchestrator.ingest(event)`).
  Capturing it is a Phase 6 wiring change inside Features only — **no
  orchestrator API addition and no Phase 5 contract change is needed**. One
  ordering caveat inside the callback: the adapter ingests the result *before*
  the recognizer processes it (Features.jsx onResult), so the join is assembled
  after recognition, within the same callback, from the captured record.
  tMs, mediaTimeMs, performance.now(), and Date.now() are never join keys.
- Correlation safety: pairing is by construction (same callback, same result),
  not by inference. A recognition record may only pair with a PERCEPTION record
  of the **same sourceEpoch**; a HOST_CONTROL WORKER_RESTARTED between them voids
  any pending pairing. The recognizer instance is per-session in Features and is
  recreated on session change, so committed posture cannot leak across sessions;
  the Resolver must still treat a sourceEpoch change as a continuity break (§4).
- Late / missing / duplicate / out-of-order: at the wiring point the recognition
  is synchronous with its PERCEPTION event, so late or out-of-order arrivals do
  not occur in the live path by construction. Missing posture is a normal case:
  frames with no usable landmarks (no-pose / multiple / tracking-unavailable)
  produce a journal entry with posture evidence = NONE for that record — an
  explicit absence, distinct from a lost record. Duplicates are impossible
  unless a tracker result is delivered twice; the adapter already flags
  duplicate frameIds, and the Resolver dedupes by frameId within a sourceEpoch.
- Cost: a new recorded artifact (Phase 6 Journal) and a small Features wiring
  addition at integration time (M4). **No Phase 5 contract change.**

#### Owner decision D6-1 — APPROVED (2026-11-23): Option 1, with safeguards

The owner has approved **D6-1 = Option 1: Wiring-Point Join + Phase 6
Journal**, subject to the safeguards below. Under this decision:

- Features joins the accepted Orchestrator PERCEPTION record with the
  corresponding committed-recognition evidence at the production-time wiring
  point, within the same tracker-result callback, using the actual accepted
  record returned synchronously by `orchestrator.ingest()`.
- The Phase 6 Journal records the joined evidence and the ordering/identity
  fields needed for deterministic replay.
- The existing Pose Recognizer remains the sole posture-classification
  authority. The Prayer Resolver consumes the recorded evidence and owns
  prayer progression and completion decisions; it does not perform pose
  classification.
- No Phase 5 event-contract extension is authorized or required by this
  decision.

Mandatory safeguards:

1. **Accepted input only:** a joined PERCEPTION Journal record is created
   only when `orchestrator.ingest()` returns `accepted: true` with a valid
   corresponding record. No joined record is created for rejected or absent
   input.
2. **Authoritative identity:** `inputIndex` and `hostSeq` are taken from the
   returned Orchestrator record — never copied from caller-supplied event
   data and never synthesized.
3. **Same-result correlation:** only the recognizer output produced from the
   same tracker result in the same Features callback may be joined, with
   matching `frameId` and `sourceEpoch` verified.
4. **No timestamp joins:** `tMs`, `mediaTimeMs`, `performance.now()`,
   `Date.now()`, and any timestamp fallback are never correlation keys. This
   does not resolve OQ-3 and claims no metadata-to-pixel association.
5. **Committed evidence only:** candidate posture must not drive Resolver
   transitions. The distinction between candidate, committed, ambiguous,
   insufficient-evidence, and unavailable recognition states is preserved.
6. **Explicit absence:** when an accepted PERCEPTION record has no usable
   committed posture evidence, posture evidence is recorded as NONE (with
   the appropriate recognizer status); no posture is inferred or fabricated.
7. **Continuity boundaries:** a WORKER_RESTARTED control or a sourceEpoch
   change is a continuity break. No recognition evidence may be paired
   across that boundary, and pending correlation must be invalidated.
8. **Replay and ordering:** the approved Phase 5 ordering semantics are
   preserved. The complete accepted input stream is folded by `inputIndex`;
   `hostSeq` exists only for PERCEPTION records and must not be used as the
   global ordering key.
9. **Journal integrity:** the gap, boundary, and crash-recovery safeguards
   of this proposal are retained. The distinctions among `afterInputIndex`,
   `controlsSeenUpTo`, `acceptedInputIndexUpTo`, and `journalSeq` must not
   be weakened.
10. **Phase boundaries:** this approval does not approve D6-2 through D6-14,
    does not authorize implementation, and does not close OQ-3.

### Option 2 — Extend the PERCEPTION contract with a posture field (NOT authorized)
Add e.g. `posture` / `postureStatus` to PERCEPTION events at the adapter.
- Cost: reopens an **accepted** contract — adapter changes, orchestrator
  validation changes, Phase 5 test suite rework, docs/PHASE5.md revision, and a
  new owner acceptance round for Phase 5 semantics. It also couples the adapter
  (a perception-shaping layer) to recognizer output that is produced from a
  different branch of the Features pipeline (landmark processor → recognizer),
  inverting the current data flow. Cleanest long-term shape, highest immediate
  cost. Recorded here for completeness; **not** proposed for Phase 6 start.

### Option 3 — Re-derive posture inside the Resolver (NOT recommended)
Duplicating `classifyPrayerPose` + temporal confirmation inside the Resolver
creates two sources of classification truth that will drift, doubles the test
burden, and discards the recognizer's existing committed-state semantics.
Rejected unless the owner directs otherwise.

**Decision status:** Option 1 is OWNER APPROVED as D6-1 (2026-11-23; see
the decision record above). All data-flow additions it needs (wiring-point
assembly + Phase 6 Journal) are new Phase 6 artifacts. The approval settles
the architecture choice only; implementation must not start before the
remaining M0 gates are settled and implementation is separately authorized.

## 4. Proposed prayer state machine (PROPOSAL — not a rule set)
Posture (recognizer, observed) and prayer state (Resolver, decided) are different
layers. Only **committed** recognizer posture may drive a transition; candidates
never do.

**Owner decision D6-8 — APPROVED (2026-11-23): Recognizer committed only.**
Resolver transitions require valid, **fresh** committed-recognition evidence;
no second general confirmation/stability layer is added in the Resolver.
"Fresh" is defined operationally from the recognizer's actual output
(poseRecognition.js): a frame carries fresh committed evidence for posture X
only when the recognizer's current candidate equals X (`candidate ===
confirmedPose === X`) **and** `stable` is true — i.e. X is supported by a
current stable classification run. A previously committed posture merely
retained while the current candidate is UNKNOWN, a different posture, or not
yet stable (`stable: false`) is **held** evidence and must not be treated as
fresh evidence for a new transition. After continuity boundaries (RESUMED,
WORKER_RESTARTED, sourceEpoch change), fresh committed evidence is required
before progression. This policy is frame-count based (the recognizer's
existing `stableFrames` rule) and introduces no duration-aware behavior; it
does not depend on, and does not settle, D6-9. Implementation note for the
later wiring/milestone work: the journal must carry enough of the recognizer
output to evaluate freshness at replay (the posture recorded as evidence,
the recognizer status, `stable`, and the candidate), or equivalently record
posture as evidence only when the freshness test passes at the wiring point
with the status preserved — that mechanical choice is an implementation
detail within this approved policy, not a new decision.

Proposed states: `IDLE, QIYAM, RUKU, ITIDAL, SUJUD, JALSA, SECOND_SUJUD,
TASHAHHUD, COMPLETED, INCOMPLETE` (terminal classification at session end).
Proposed core transitions (one rak'ah):
`IDLE → QIYAM → RUKU → ITIDAL → SUJUD → JALSA → SECOND_SUJUD → QIYAM` (next
rak'ah), with `JALSA → TASHAHHUD` at owner-defined points and
`TASHAHHUD → QIYAM | COMPLETED`. Which of these edges exist, when TASHAHHUD is
expected, and how rak'ahs are counted are **domain decisions (D6-2…D6-4)** — this
spec deliberately does not settle them.

Event semantics (proposals):
- **Invalid transition** (committed posture not a valid next edge): no state
  change; the Resolver records a rejected-transition note with the current state
  and the observed posture. Never silently reinterpreted as a valid edge.
- **Repeated committed posture** equal to current state: idempotent no-op.
- **Missing evidence** (posture NONE, `no-pose`, `tracking-unavailable`):
  hold state; mark an evidence gap on the decision record. Absence of evidence
  is never evidence of a transition. Note: PAUSED drops do NOT create sequence
  gaps — a dropped PERCEPTION event consumes neither inputIndex nor hostSeq
  and is not logged (§4 pause/resume correction) — and pause/resume boundaries
  are not inferable from the Phase 5 log at all; they may only be represented
  by explicit Phase 6 Journal boundary entries if D6-13 is approved.
- **Ambiguous / unstable recognition** (`ambiguous`, `insufficient-evidence`,
  uncommitted candidates): no transition; uncertainty is carried explicitly on
  the Resolver's decision record. No confidence value is fabricated; the
  recognizer's own confidence may be carried through verbatim for diagnostics.
- **Ordering:** the complete Resolver input is folded in **inputIndex** order —
  the full-log order of the accepted Phase 5 semantics. `hostSeq` exists only on
  PERCEPTION records and is used only to validate, deduplicate, and order
  PERCEPTION records relative to other PERCEPTION records; HOST_CONTROL records
  carry no hostSeq and are folded at their inputIndex position. Ordering is
  never by tMs (nullable) and never by wall clock. Corruption rules for stored
  input: a duplicate inputIndex is kept once (first wins) and flagged; a
  missing inputIndex means the input is incomplete — the fold stops at the gap
  and later decisions are marked not replay-verified (never guess across a
  gap); out-of-order inputIndex is corruption — flag and stop, never silently
  re-sort, because order is semantics. A PERCEPTION record whose hostSeq is
  ≤ the last processed hostSeq is dropped as late/out-of-order and flagged.
- **Pause / resume — corrected against the actual code:** a PERCEPTION event
  dropped while PAUSED consumes **neither inputIndex nor hostSeq and is not
  written to the log at all** (sessionOrchestrator.js:67–69); there is no
  sequence gap and no log trace of the pause. `start / pause / resume / end`
  are in-memory state changes only (sessionOrchestrator.js:79–94) and append no
  records; Features currently calls only `start()` (Features.jsx:333) and
  `end()` (Features.jsx:426), never pause/resume. **Consequence: pause/resume
  boundaries are NOT deterministically replayable from the current log alone,
  and the Resolver must not infer a pause from any gap.** Smallest Phase 6
  design (proposal, D6-13): the wiring appends PAUSED / RESUMED boundary
  entries to the Phase 6 Journal (§6) when it invokes those transitions — a
  Phase 6 artifact requiring no Phase 5 contract change. With a boundary entry,
  the Resolver holds state across the pause and requires fresh committed
  posture after RESUMED before progressing.
- **Worker restart:** WORKER_RESTARTED is a HOST_CONTROL record folded at its
  inputIndex position. At that boundary, pending correlations are invalidated.
  `sourceEpoch` is checked on every PERCEPTION / recognition evidence record:
  evidence from an older epoch can never pair with, or advance state alongside,
  records from a newer epoch. Prayer progress is preserved, but fresh committed
  posture evidence under the new epoch is required before any further
  transition (proposal).
- **Camera stop / session end — corrected:** TERMINAL is an in-memory
  orchestrator state only (sessionOrchestrator.js:91–94); **no terminal record
  exists in the log**, so replay data alone cannot finalize a session
  deterministically. Proposal (D6-13): the wiring appends a SESSION_FINALIZED
  entry to the Phase 6 Journal (§6) when the session ends, and the Resolver
  finalizes only on that entry — COMPLETED if the approved completion rule is
  met, else INCOMPLETE. During replay, reaching end-of-journal without a
  SESSION_FINALIZED entry means the session is treated as truncated/INCOMPLETE
  and flagged, never silently COMPLETED.
- **D61.2 = X** (owner decision; source: Owner Decision Sheet
  `07_Owner_Decision_Sheet.md`, D61.2 row, in the project review package; the
  same gloss appears in docs/PHASE5.md): **X = only handled records drain due
  timers** — a record that passes initial acceptance (stage S2) but is not
  handled does **not** first drain due timers; the rejected alternative Y
  would have every S2-passing record drain. At the Resolver layer: any
  timer-based drain applies only to records the Resolver has handled.
- **Determinism:** the Resolver is a pure fold over its input log — same input
  sequence, same decisions, independent of wall clock, frame timing, or UI state.

## 5. Continuity, ordering, and lifecycle rules

Continuity, ordering, and lifecycle rules are specified in §4 and §6, as
corrected against sessionOrchestrator.js — see especially the pause/resume
and terminal-semantics corrections in §4 and §6. This section adds no rules
of its own.

## 6. Replay and persistence — single Phase 6 Journal (D6-12 OWNER APPROVED)
Corrected design: instead of two independently-appended logs, the Resolver's
replay source of truth is a **single combined Phase 6 Journal**, appended
synchronously by the Features wiring in the same callback that produces each
record, immediately after `orchestrator.ingest()` returns the accepted record.

**Owner decision D6-12 — APPROVED (2026-11-23): one combined Phase 6
Journal.** The accepted Phase 5 log remains the Phase 5 authority; the
Journal is the replay/reconciliation artifact for joined posture evidence,
control records, and lifecycle boundaries. The Phase 5 append and the
Journal append remain **separate writes and are not transactionally
atomic**; the single Journal does not prevent partial writes — it provides
one reconciliation target, and the journal-gap / control-gap reconciliation
and trusted-prefix cutoff rules below are preserved unchanged.

**Owner decision D6-13 — APPROVED (2026-11-23): Journal BOUNDARY entries**
for PAUSED, RESUMED, and SESSION_FINALIZED, appended by the wiring as Phase 6
Journal entries (no Phase 5 contract change). Pause/resume boundaries are
thereby replayable; prayer state is held across a pause, with fresh
committed evidence required after RESUMED (per D6-8); session completion is
recognized only through a valid SESSION_FINALIZED entry, and end-of-journal
without one remains truncated/INCOMPLETE. The control-gap and
untrusted-suffix rules are preserved.

- **Journal contents and identity:** every journal entry carries
  `journalSeq` — a journal-local sequence that is **unique and strictly
  increasing in append order across all entries**; it is the journal's own
  ordering/identity field. Two entry kinds (proposal):
  - `entryType: "RECORD"` — one per accepted orchestrator record:
    `{ entryType, journalSeq, inputIndex, recordType: "PERCEPTION" |
    "HOST_CONTROL", frameId, sourceEpoch, posture, recognizerStatus, stable,
    schemaVersion }`. `inputIndex` is a *reference* to the corresponding
    Phase 5 record: it is unique **only among RECORD entries** and maps 1:1 to
    accepted Phase 5 records. PERCEPTION entries carry the posture evidence
    assembled at the wiring point (committed posture, or the explicit value
    NONE) plus `sourceEpoch`, with `frameId` as cross-check; HOST_CONTROL
    entries mirror the control details (e.g. WORKER_RESTARTED).
  - `entryType: "BOUNDARY"` — Phase 6 lifecycle boundaries (D6-13, OWNER APPROVED):
    `{ entryType, journalSeq, boundaryType: "PAUSED" | "RESUMED" |
    "SESSION_FINALIZED", afterInputIndex, controlsSeenUpTo }`. The two anchor
    fields are **different facts** and must not be conflated:
    - `afterInputIndex`: the latest Phase 5 inputIndex already **folded by
      the Resolver** when the boundary is appended; **null** means no Phase 5
      record had yet been folded. It describes fold progress only — it is
      **not** proof of whether any particular HOST_CONTROL had already been
      ingested.
    - `controlsSeenUpTo`: the highest Phase 5 `HOST_CONTROL.inputIndex`
      already **ingested by the orchestrator** at the exact moment the
      boundary is appended — a snapshot of the Phase 5 ingestion state at
      boundary creation, never a value inferred later from afterInputIndex.
      **null** means no HOST_CONTROL record had yet been ingested at that
      moment (it does not imply anything about which Phase 5 record is
      first). If an implementation cannot reliably capture this snapshot at
      append time, the boundary must be classified unverified/ambiguous —
      afterInputIndex must never be substituted for it.
    - `acceptedInputIndexUpTo` — **field approved under D6-14 (OWNER
      APPROVED, 2026-11-23, with the four capture safeguards below):** the highest Phase 5 inputIndex already
      accepted/assigned by the orchestrator at the exact moment the boundary
      is appended. It snapshots **accepted-input progress** (both PERCEPTION
      and HOST_CONTROL records — inputIndex orders all accepted records), not
      Resolver fold progress. It must be captured from the orchestrator's
      authoritative accepted-input state at the append point, never inferred
      from afterInputIndex, controlsSeenUpTo, timestamps, or journal
      contents. **null** means no Phase 5 record had yet been accepted at
      that moment. Missing, malformed, or stale values make the boundary's
      relative order against synthetic gaps unverified/ambiguous (see the
      ordering rule in this section). Capture feasibility, verified from
      source: sessionOrchestrator.js assigns inputIndex from a single
      counter incremented only on acceptance, so the value equals
      `getSnapshot().logLength - 1` (null when 0) under that
      sequential-assignment invariant — the existing read-only snapshot
      suffices, or a dedicated read-only accessor may be added; either way
      this is Phase 6 wiring under approved D6-14, is not implemented, and
      does not change the accepted Phase 5 event contract.
      **Capture method (proposed, per the source-verification report on
      sessionOrchestrator.js):**
      `const snapshot = orchestrator.getSnapshot()` then
      `acceptedInputIndexUpTo = snapshot.logLength === 0 ? null :
      snapshot.logLength - 1`. This derivation is valid only under four
      mandatory capture conditions:
      (1) **Synchronous capture-and-append** — reading the snapshot,
      computing the value, and appending the BOUNDARY happen in one
      synchronous path with no `await` or yield between the read and the
      append, in the same program order that processes `ingest()`
      acceptances. (2) **One Journal per Orchestrator instance** — every
      Journal belongs to exactly one Orchestrator instance/session; a
      snapshot from a different instance must never be used. (3) **No
      reset() across a Journal** — `reset()` must not occur during a
      Journal's lifetime; if an Orchestrator instance ends or is reset, its
      Journal must be finalized or re-initialized with it — a Journal never
      spans a reset boundary. (4) **Dependence on the current
      implementation** — deriving the value from `logLength - 1` relies on
      the current sequential-assignment invariant (single counter,
      increments only on acceptance, D61.1 = B as implemented); a dedicated
      read-only accessor returning the highest accepted inputIndex would be
      a more robust future option, but is not required now and is not
      implemented by this proposal. If any of the four conditions cannot be
      guaranteed at implementation time, the boundary's ordering relative to
      synthetic gaps must be classified unverified/ambiguous and the boundary
      must not be applied where the ambiguity affects the outcome.
    Boundary entries are ordered by journalSeq; they **do not consume or
    duplicate** any Phase 5 inputIndex or hostSeq.
  Resolver decisions are appended to a separate **Resolver Decision Log**,
  never written back into the orchestrator log or the journal.
- **Why one journal (crash-consistent recovery — NOT atomicity):** the
  Phase 5 log append (inside `orchestrator.ingest()`) and the Phase 6 Journal
  append (by the Features wiring) are **two separate writes and are not
  transactionally atomic**: the application can stop between them. This design
  does **not** prevent partial writes. What a single journal provides is one
  reconciliation target: partial writes are **detected and handled during
  reconstruction** by the rules below, so recovery is deterministic even
  though the writes are not atomic. The orchestrator log remains the Phase 5
  authority for session/order; the journal is derived from it plus wiring-time
  evidence and is authoritative for posture pairing.
- **Failure handling (partial writes / crashes):** on reconstruction, the
  journal is folded in journalSeq order, and RECORD entries are reconciled
  against the orchestrator log by inputIndex. A missing journal entry is
  handled **by Phase 5 record kind**, because the two kinds carry different
  risks:
  - Missing **PERCEPTION** record → the frame's posture evidence is MISSING:
    an explicit NONE with reason `journal-gap`, never paired retroactively
    with a later recognition. The fold may continue: one frame's evidence is
    absent, and absence of evidence is handled conservatively (hold state).
  - Missing **HOST_CONTROL** record → reason `control-gap`; it is **not**
    converted to posture NONE. Continuity state from that point is
    **unreliable**, and **the fold stops at that inputIndex**. Rationale: a
    control record changes the meaning of everything after it — above all a
    lost WORKER_RESTARTED means an epoch change may have occurred, pending
    correlations may have needed invalidation, and posture re-confirmation
    requirements may have reset. Continuing the fold would silently assume
    none of that happened and could pair pre-restart evidence with
    post-restart state. A missing frame loses evidence; a missing control can
    falsify state — so replay must not proceed past a control-gap as if
    nothing happened.
  A journal RECORD entry whose inputIndex has no Phase 5 record is
  corruption: the fold stops at that journalSeq and flags it. A duplicate
  inputIndex among RECORD entries keeps the first entry (by journalSeq) and
  is flagged. (journalSeq itself cannot duplicate: it is assigned by the
  single journal writer in append order.) With these rules both stores
  reconstruct deterministically after a partial failure; neither store alone
  is sufficient (the log has no posture; the journal's RECORD ordering
  references the log's inputIndex).
- **Reconciliation algorithm and the control-gap cutoff (deterministic):**
  1. Validate `journalSeq`: unique and strictly increasing in append order
     across all entries; any violation is corruption — stop before folding.
  2. Index RECORD entries by `inputIndex`; a duplicate inputIndex keeps the
     first entry by journalSeq and flags the rest.
  3. Walk the accepted Phase 5 log in inputIndex order, matching each record
     to its RECORD entry. A journal RECORD whose inputIndex has no Phase 5
     record is corruption — stop at that journalSeq. A missing entry is
     classified by the Phase 5 record's actual kind (PERCEPTION or
     HOST_CONTROL), per the failure-handling rules above. **No journalSeq is
     ever invented for a missing entry.**
  4. **Cutoff at a missing HOST_CONTROL (inputIndex = K):** records with
     inputIndex < K fold normally and are trusted (the decision log reports
     `lastTrustedInputIndex = K - 1`). At K the fold **stops**. Everything
     from K onward is the **untrusted suffix**: no PERCEPTION or HOST_CONTROL
     record with inputIndex >= K may advance or finalize the Resolver, the
     missing control's effect is never inferred and never assumed harmless,
     and the session outcome is reported INCOMPLETE/UNVERIFIED — never
     COMPLETED — regardless of what the suffix contains.
  5. **BOUNDARY entries around K** — **authoritative trust rule:**
     `controlsSeenUpTo` is the sole trust evidence about whether the missing
     control at K had already been ingested when a boundary was appended.
     `afterInputIndex` is fold-progress metadata only: it never independently
     proves a boundary was appended before or after K's ingestion (a boundary
     can be appended *after* the missing control was ingested while its
     afterInputIndex still points at an earlier folded record), and its only
     role here is as a consistency check (see the consistency rule below).
     - `controlsSeenUpTo < K` → **proven** appended before the missing
       control at K was ingested; the boundary may be included in the trusted
       prefix, subject to normal journalSeq ordering, the cutoff at K, and
       the consistency rule below.
     - `controlsSeenUpTo >= K` → **untrusted**: the missing control had
       already been ingested when the boundary was appended, so its effects
       may be relevant. Do not apply the boundary; it must not advance or
       finalize the Resolver. (`afterInputIndex >= K` is not a separate trust
       criterion — see the consistency rule below for what it means when the
       two anchors disagree.)
     - `controlsSeenUpTo: null` → no HOST_CONTROL had been ingested at
       boundary creation; since K is itself a HOST_CONTROL, the boundary
       precedes K and may be included in the trusted prefix, subject to the
       other ordering and cutoff rules and the consistency rule below. (Distinct from `afterInputIndex:
       null`, which means only that no Phase 5 record had yet been *folded*;
       neither null says anything about whether K is the first Phase 5
       record or the first HOST_CONTROL.)
     - `controlsSeenUpTo` missing, malformed (e.g. naming an inputIndex that
       is not a HOST_CONTROL in the Phase 5 log), or unverifiable → mark the
       boundary **unverified/ambiguous** and do not apply it.
     - **Consistency rule (contradictory anchor pairs):** by construction
       the combination `afterInputIndex >= K` with `controlsSeenUpTo < K`
       (or null) is **impossible** under this architecture: the orchestrator
       assigns inputIndex sequentially in ingestion order
       (sessionOrchestrator.js: a single counter incremented per accepted
       record), so if control K had not yet been ingested, no record with
       inputIndex >= K had been ingested at all; and the Resolver folds only
       ingested records, in order — so no record >= K could already have
       been folded, i.e. afterInputIndex would necessarily be < K. A
       persisted boundary that violates this invariant therefore has
       **inconsistent/corrupt metadata**: classify it
       **unverified/ambiguous** and do not apply it. The same applies to any
       contradictory anchor pair. Trust under the `< K` / null cases above is
       conditional on the pair being internally consistent
       (afterInputIndex < K).
     - A SESSION_FINALIZED boundary that is untrusted, ambiguous, or
       inconsistent must **never** finalize the session as COMPLETED after a
       control-gap.
     - Deterministic replay is claimed **only up to K - 1**; nothing past a
       control-gap is replay-verified.
- **Ordering synthetic journal-gaps relative to BOUNDARY entries:** a
  journal-gap is synthetic reconciliation output, **not** a persisted entry,
  and is **never assigned a journalSeq** (nor is one fabricated for the
  missing RECORD). Persisted entries keep journalSeq as their sole ordering
  authority. **Why afterInputIndex cannot order a gap:** consider —
  (1) the orchestrator accepts a PERCEPTION at inputIndex 5; (2) the Phase 5
  log append succeeds; (3) the app stops, or the Journal RECORD append fails,
  before that RECORD is persisted; (4) a BOUNDARY is appended afterward;
  (5) afterInputIndex may still be 4, because the Resolver has not folded
  inputIndex 5. So afterInputIndex = 4 cannot prove the boundary was
  appended before the accepted record at 5 existed — it is fold-progress
  metadata only, and the earlier version of this rule that placed gaps by
  afterInputIndex is withdrawn. **Rule (under approved D6-14):** for a
  missing accepted PERCEPTION at inputIndex i and a BOUNDARY with snapshot
  `acceptedInputIndexUpTo` A: if `i <= A`, the record had already been
  accepted when the boundary was appended, so its synthetic gap is emitted
  **before** that boundary in the reconstructed fold; if `i > A`, it had not
  yet been accepted, so the gap is emitted **after** that boundary; if A is
  null, no record had yet been accepted, so every gap follows that boundary.
  The anchor only places synthetic reconciliation events relative to a
  boundary; it never reorders persisted entries, and no timestamps,
  wall-clock values, nearest-record heuristics, or afterInputIndex are used.
  With multiple missing PERCEPTION records and multiple boundaries in one
  interval, each boundary independently partitions the gaps by its own
  snapshot, and because snapshots are taken from a monotonic counter the
  partitions are mutually consistent, giving a unique interleaving. If a
  boundary's acceptedInputIndexUpTo is missing, malformed, or stale, its
  relative order against gaps in its interval **cannot be established**:
  the boundary is marked ordering-ambiguous and is not applied where the
  ambiguity matters (records and gaps continue to fold; an ambiguous
  SESSION_FINALIZED never produces COMPLETED — the session is then
  INCOMPLETE/UNVERIFIED). The same ambiguous handling applies if any of the
  four capture conditions in the schema above cannot be guaranteed. For any
  journal written without the snapshot, this ambiguous handling is the
  default for every boundary in
  a gap interval. The rule operates only up to any control-gap: once a
  control-gap at K stops the fold, later records, gaps, and boundaries are
  all untrusted suffix. No deterministic replay is claimed for any
  interleaving left ambiguous.
- **The four anchors, kept distinct:**

  | Field | Fact represented | Must not be used for |
  |---|---|---|
  | journalSeq | Order/identity of persisted Journal entries | Assigning sequence to missing synthetic gaps |
  | afterInputIndex | Resolver fold progress at BOUNDARY append | Proving when a Phase 5 record was accepted |
  | controlsSeenUpTo | Highest ingested HOST_CONTROL at BOUNDARY append | Ordering missing PERCEPTION gaps |
  | acceptedInputIndexUpTo (D6-14, OWNER APPROVED) | Highest accepted Phase 5 inputIndex at BOUNDARY append | Resolver fold progress, or replacing control-gap trust checks |

  Consistency constraints (each guaranteed by the definitions above):
  `acceptedInputIndexUpTo >= afterInputIndex` when both are non-null
  (folded records were accepted first); `controlsSeenUpTo <=
  acceptedInputIndexUpTo` when both are non-null (an ingested HOST_CONTROL
  holds an assigned inputIndex, which cannot exceed the highest accepted);
  and acceptedInputIndexUpTo is non-decreasing across boundaries in
  journalSeq order (the acceptance counter is monotonic). Any violation
  marks the boundary's metadata inconsistent/unverified — do not apply it.
  The control-gap trust rules are unchanged: controlsSeenUpTo >= K →
  untrusted; < K or null → trusted only if all anchor metadata is internally
  consistent; missing/malformed/unverifiable → unverified/ambiguous; a
  contradictory afterInputIndex / controlsSeenUpTo pair remains
  inconsistent/unverified; a missing HOST_CONTROL at K still stops the fold
  at K, and no deterministic replay is claimed beyond K.
- **Missing recognition results** are represented in-band as posture NONE
  entries (written for every accepted PERCEPTION record that receives a
  journal RECORD), so absence of recognition is data, not a hole. The
  **intended normal-path invariant** is one RECORD entry per accepted Phase 5
  record, plus boundary entries — but this is **not an unconditional
  guarantee**: the Phase 5 log append and the Journal append are two separate
  writes (§6, reconciliation), so a missing Journal RECORD is a possible
  partial-write outcome. It is handled asymmetrically, exactly as specified
  in the reconciliation algorithm above: a missing PERCEPTION RECORD becomes
  posture NONE with `journal-gap`, is never paired retroactively, and the
  fold continues; a missing HOST_CONTROL RECORD becomes `control-gap` and the
  fold stops at that inputIndex with the conservative cutoff.
- **Reconstruction:** Resolver state at any point = the pure fold of the
  journal prefix in journalSeq order. No Resolver state may live in Features
  refs, wall-clock values, or UI state.
- **Terminal semantics:** finalization happens only on a SESSION_FINALIZED
  journal entry (§4). End-of-journal without one = truncated session.
- **Versioning:** the journal and the decision log carry `schemaVersion`; a
  version bump requires a migration note in this document and fixture updates.
- **Development data:** synthetic fixtures only. No real participant data is
  collected, labeled, or ingested in Phase 6.

## 7. Owner-decision register (D6-1, D6-8, D6-12, D6-13, D6-14 decided; all other items remain undecided)
| ID | Question | Options | Technical consequences |
|---|---|---|---|
| D6-1 | Recognition input architecture | **OWNER APPROVED (2026-11-23): Opt. 1 wiring-point join + Phase 6 Journal**, subject to the §3 safeguards / Opt. 2 contract extension / Opt. 3 re-derivation (not approved) | §3 — Opt. 1: new artifacts, no contract change; verified: `ingest()` already returns the accepted record (inputIndex/hostSeq) synchronously, so Opt. 1 needs no orchestrator API change. Opt. 2: Phase 5 re-acceptance cost. Opt. 3: duplicated truth |
| D6-2 | Prayer scope: which prayers/types are in scope for v1? | Single fixed prayer / configurable rak'ah count / full set | State machine size; fixture count; UI selection needs |
| D6-3 | Rak'ah counting rule | Count SECOND_SUJUD completions / count QIYAM returns / other | Edge cases at session start/end differ per rule |
| D6-4 | TASHAHHUD expectation | After every 2 rak'ahs + final / final only / per selected prayer | Adds states/edges; affects completion rule |
| D6-5 | Missed or repeated posture in a real prayer | Strict (flag only) / tolerant (allow skip edges) / trainer-hint only | Changes invalid-transition policy from §4 |
| D6-6 | Completion semantics | COMPLETED only on full sequence / partial credit states / INCOMPLETE always unless final TASHAHHUD | Terminal classification + results screen content |
| D6-7 | Trainer vs evaluator per rule | Trainer (guide, forgiving) / evaluator (score, strict) / both modes | Whether "invalid" means "wrong" or merely "unexpected"; feedback wording (Phase 7/9 impact) |
| D6-8 | Confirmation policy | **OWNER APPROVED (2026-11-23): Recognizer committed only**, with the fresh-committed-evidence safeguards in §4 / + Resolver-level re-confirmation (not approved) | Extra latency vs extra stability; double stabilization risk |
| D6-9 | Degraded-timing policy | Ordering-only (hostSeq) decisions / duration-aware rules allowed when tMs present | Any duration-based rule must degrade honestly when tMs is null |
| D6-10 | D61.2 = X timer-drain detail at Resolver layer | **OWNER DECIDED (2026-11-26): Option 2 — No timers in Resolver v1.** The Resolver remains a pure, timer-free fold; timer behavior remains outside the Resolver; D61.2 = X remains the existing policy at the host/orchestrator layer / Drain handled records only at the Resolver layer (not chosen) | Affects shutdown/flush behavior. This decision satisfies the before-M3 gate only; it does not authorize M3 implementation (separate scope approval and implementation authorization still required) |
| D6-11 | Resolver output surface in v1 | **OWNER DECIDED (2026-11-26): Option 1 — Diagnostics panel only.** Resolver-state output in v1 is restricted to the diagnostics panel; the existing WP3 user-facing live panel remains unchanged, and no user-facing Resolver trust/completion feedback is added in v1 / User-facing live feedback (not chosen) | UI scope; religious-content review needs if user-facing. This decision resolves the D6-11 prerequisite for preparing an M4 scope proposal only; it does not authorize M4 implementation (separate scope approval and implementation authorization still required) |
| D6-12 | Resolver logging strategy | **OWNER APPROVED (2026-11-23): Single combined Phase 6 Journal** (see §6) / two separate logs (not approved) | §6 — single journal: intended one entry per accepted record plus boundary entries under journalSeq (normal-path invariant, not a guarantee); the two writes (Phase 5 log, journal) are NOT atomic — partial writes are detected and reconciled during reconstruction, not prevented. Two logs: split-write failure modes with weaker guarantees |
| D6-13 | Boundary representation (pause/resume/finalize) | **OWNER APPROVED (2026-11-23): Journal boundary entries appended by the wiring, carrying `controlsSeenUpTo`** (see §6) / leave unrepresented (not approved) | Without entries, pause/resume boundaries and session finalization are NOT deterministically replayable — verified absent from the current log (sessionOrchestrator.js:79–94) |
| D6-14 | BOUNDARY acceptance-order anchor | **OWNER APPROVED (2026-11-23): Add `acceptedInputIndexUpTo` snapshot to BOUNDARY entries and adopt the §6 synthetic-gap interleaving rule**, under the four capture safeguards in §6 / omit the field (not approved) | Capture (proposed): `getSnapshot().logLength - 1`, with logLength 0 → null, under the four mandatory capture conditions in §6 (synchronous capture-and-append with no await between read and append; one Journal per Orchestrator instance; no reset() during a Journal's lifetime; derivation relies on the current sequential-assignment invariant — a dedicated read-only accessor is a more robust future option, not required now). Source-verified against sessionOrchestrator.js; no Phase 5 contract change. If any capture condition cannot be guaranteed for a given journal: gap-vs-boundary ordering stays ambiguous-conservative and affected boundaries are not applied. **Gate: required before M1**, because M1 implements replay |


**Decision deadlines for the remaining register items** (all still OWNER
DECISION; nothing below settles any of them):
- **D6-9 (degraded-timing policy) — conditional gate (no blanket
  deadline).** The current design contains no duration-aware Resolver
  behavior: M1's fold is ordering-based and carries the timing policy as an
  explicit configuration input exercised both ways on synthetic fixtures, so
  M1 does not depend on the choice. The gate is exactly this: **if** the M2
  state machine approved under D6-2…D6-7 introduces any duration-aware rule
  or behavior, D6-9 must be decided and approved **before M2 starts**; if M2
  introduces no duration-aware behavior, D6-9 is **not** an M2 gate and must
  instead be decided before the first later milestone that introduces
  duration-aware behavior. If no planned milestone introduces duration-aware
  behavior, D6-9 **may remain unresolved for Phase 6 v1**, with this explicit
  limitation: the v1 Resolver is ordering-only, and no duration-based rule
  may be implemented until D6-9 is decided. D6-9 remains an OWNER DECISION
  until the owner explicitly decides it.
- **D6-10 (D61.2 = X timer-drain detail) — decide before M3. OWNER DECIDED
  (2026-11-26): Option 2 — no timers in Resolver v1.** The Resolver remains
  a pure, timer-free fold; timer behavior remains outside the Resolver, and
  D61.2 = X remains the existing policy at the host/orchestrator layer. M1's pure
  fold/replay operates on a completed journal and involves no timers, so M1
  does not need it. Timer-drain behavior concerns live session end and flush
  ordering, which M3 (lifecycle robustness) is the first milestone to
  exercise. This decision satisfies the before-M3 gate; it does not
  authorize M3 implementation, which still requires its own scope approval
  and implementation authorization.
- **D6-11 (Resolver output surface) — decide before M4. OWNER DECIDED
  (2026-11-26): Option 1 — diagnostics panel only.** M1–M3 implement no
  UI; M4's diagnostics display of Resolver state depends on this decision
  (§9). Under the decision, Resolver-state output in v1 is restricted to
  the diagnostics panel; the existing WP3 user-facing live panel remains
  unchanged, and no user-facing Resolver trust/completion feedback is
  added in v1. This decision satisfies the before-M4 gate for preparing
  an M4 scope proposal; it does not authorize M4 implementation, which
  still requires its own scope approval and implementation
  authorization.

## 8. Testing strategy (proposed; no tests created by this document)
- Unit tests for every approved transition edge; invalid-transition tests;
  repeated-state idempotence.
- Missing / late / out-of-order / duplicate input tests (hostSeq discipline).
- Epoch-mismatch and worker-restart tests (pairing voided across sourceEpoch;
  re-confirmation required).
- Pause/resume and camera-stop tests (state held across journal boundary
  entries, terminal classification).
- Replay determinism: same input logs → byte-identical decision log, twice.
- Duplicate and missing recognition-result tests at the wiring-join boundary.
- Boundary tests with the Session Orchestrator (HOST_CONTROL interleaving by
  inputIndex; journal boundary entries for pause/resume/finalization — the
  orchestrator log itself contains neither, by design of Phase 5).
- Journal consistency tests: journalSeq unique and strictly increasing
  across RECORD and BOUNDARY entries; duplicate RECORD inputIndex (first by
  journalSeq wins, flagged); boundary entries carry both anchors
  (afterInputIndex, including its null case, and the controlsSeenUpTo
  ingestion snapshot used for trust classification); missing PERCEPTION
  RECORD reconciliation (becomes posture NONE with `journal-gap`, never
  re-paired, fold continues); missing HOST_CONTROL RECORD (`control-gap`:
  not converted to posture NONE, fold stops at that inputIndex and replay
  does not continue normally past it); fold stops on corrupted ordering;
  truncated session without SESSION_FINALIZED is INCOMPLETE.
- Control-gap boundary scenarios (synthetic), all with a HOST_CONTROL
  missing from the journal at inputIndex K: BOUNDARY with
  `controlsSeenUpTo < K` (trusted prefix; boundary applied; fold still stops
  at K and the suffix is reported untrusted with
  `lastTrustedInputIndex = K - 1`); BOUNDARY with `controlsSeenUpTo: null`
  (trusted prefix, same cutoff); BOUNDARY with missing or malformed
  `controlsSeenUpTo` (marked unverified/ambiguous, not applied); a later
  SESSION_FINALIZED after the control-gap never finalizes the session as
  COMPLETED; replay stops at K and reports the incomplete/untrusted suffix;
  and a journal containing both a missing PERCEPTION (journal-gap, fold
  continues) and a later missing HOST_CONTROL (fold stops) to pin the
  asymmetric behavior.
- **Regression scenario (exact):** HOST_CONTROL missing at K; a BOUNDARY with
  `afterInputIndex < K` **and** `controlsSeenUpTo >= K` — the boundary is
  classified **untrusted** and is not applied, despite the early
  afterInputIndex anchor; if that boundary is SESSION_FINALIZED, it must not
  finalize the Resolver as COMPLETED.
- **Regression scenario (contradictory anchors):** HOST_CONTROL missing at K;
  a BOUNDARY with `controlsSeenUpTo < K` (or null) **and**
  `afterInputIndex >= K` — an anchor pair that is impossible by construction
  under the sequential-ingestion invariant — is flagged
  **inconsistent/unverified** and is not applied; if it is SESSION_FINALIZED,
  it does not finalize the Resolver as COMPLETED.
- Journal-gap / BOUNDARY ordering scenarios (synthetic; all under the
  approved D6-14 anchor — no synthetic gap is ever assigned a journalSeq):
  **A** — PERCEPTION accepted at inputIndex 5, its Journal RECORD missing,
  BOUNDARY appended afterward with `acceptedInputIndexUpTo: 5` and
  `afterInputIndex: 4`: gap(5) is ordered **before** the BOUNDARY (the old
  afterInputIndex-based rule would have misplaced it). **B** — BOUNDARY
  appended with `acceptedInputIndexUpTo: 4`, PERCEPTION 5 accepted
  afterward with its RECORD missing: gap(5) is ordered **after** the
  BOUNDARY. **C** — two missing PERCEPTION records and two BOUNDARY entries
  with distinct acceptedInputIndexUpTo snapshots in one inter-RECORD
  interval: the reconstructed interleaving is unique, using journalSeq for
  persisted entries and the snapshots only for gap placement. **D** — a
  BOUNDARY in a gap interval with missing/malformed acceptedInputIndexUpTo:
  relative order ambiguous, boundary not applied; if SESSION_FINALIZED, the
  session is not finalized COMPLETED. **E** — control-gap interaction:
  missing HOST_CONTROL at K still cuts the fold at K; no synthetic gap or
  BOUNDARY in the untrusted suffix advances or finalizes the Resolver.
- Domain-rule tests **only after** the owner approves D6-2…D6-7.
- Synthetic fixtures only; no real participant data.

## 9. Milestones (proposals)
- **M0 — Decisions.** The architecture gates required before M1 are all
  **SETTLED**: D6-1, D6-8, D6-12, D6-13, and D6-14 (owner approved
  2026-11-23). The domain gates D6-2…D6-7 remain open (required before M2,
  not before M1). Settling these gates is not implementation authorization:
  M1 execution still requires the owner's separate authorization. No code.
  Acceptance: decisions recorded in an update to this document.
- **M1 — Pure Resolver core + replay.** `src/lib/prayerResolver.js` (new):
  fold over Phase 6 Journal fixtures, decision log, replay determinism
  tests (`tests/prayerResolver.test.js`, new). No Features wiring, no posture
  input yet — synthetic committed-posture fixtures only. Acceptance: full suite
  + build green; replay test proves identical decisions.
- **M2 — Single-prayer sequence.** Approved state machine for one prayer type
  (depends on M0 domain decisions; if the approved state machine introduces
  any duration-aware rule, D6-9 becomes a gate that must be settled before
  M2 starts — see §7). Acceptance: transition/invalid fixture
  suites green.
- **M3 — Lifecycle robustness.** Pause/resume, worker restart/epoch breaks,
  missing/late/duplicate handling (depends on M1–M2 and on D6-10, due before
  this milestone per §7). Acceptance: §8 lifecycle
  suites green.
- **M4 — Integration.** Wiring-point join + Phase 6 Journal in Features.jsx;
  diagnostics-only display of Resolver state (depends on D6-11). Acceptance:
  integration tests green; on-device smoke check by the owner.

## 10. Risks and dependencies
- The posture stream's lack of shared identity is the central risk; Option 1
  contains it at the wiring point, but any future refactor that separates
  production of the two streams reopens it.
- Domain rules are entirely owner-supplied; engineering cannot substitute for
  them, and user-facing religious content needs the owner's review (trainer
  guidance is not a fatwa — a standing project principle).
- OQ-3 remains OPEN: Resolver ordering deliberately never depends on tMs, so
  Phase 6 neither needs nor provides metadata-to-pixel proof.
- Dependencies: Phase 5 accepted (done), Phase 4 accepted with deferred items
  (done); F5/F6 deferred items do not block Phase 6.
