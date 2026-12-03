# Q1 — Cessation Threshold G: Deliberation Package

Status: DELIBERATION ONLY. This document prepares an owner decision. It does not
select, approve, recommend as final, or hardcode any value of G for either
callback path, and it does not start, implement, or modify Q1.

Claims are labeled throughout: [Observed] = measured/reported fact,
[Interpretation] = reasoning from facts, [Unresolved] = open question.

## 1. Purpose and status

- [Observed] A preliminary callback-timing pilot was implemented as an isolated,
  manually launched page (`public/timing-pilot.html`) and run once by the owner
  on the primary device, in a foreground browser tab, with separate 20-second
  sessions for requestVideoFrameCallback (rVFC) and requestAnimationFrame (rAF).
- [Observed] Q1 has not started. No Q1 protocol text, code, or acceptance
  criteria exist in this repository (verified by inspection of `docs/`, `src/`,
  and `tests/`); the protocol decisions referenced here are the owner's,
  recorded in project correspondence, and are reproduced unchanged in §2.
- [Observed] G is unresolved and blank for both rVFC and rAF. Its relationship
  to T6 is also unresolved.
- Purpose: to give the owner an evidence-based basis for choosing G separately
  per path (decision C2), with the limits of the evidence stated plainly.

Protocol decisions in force (owner's, unchanged by this document):

- A1: absolute-gap cessation, strict comparison `gap > G`.
- B0: no separate rate rule.
- C2: a separate G per callback path.
- D2: post-hoc classification.
- S4: the cessation test applies to consecutive gaps, the initial delay, and
  the final gap.
- K1: `perfAtCallback` is the timestamp basis for all Q1 gaps.
- W1: a planned stop passes V1 but post-hoc cessation fails V3.
- T5 gaps are computed only from valid in-window callbacks; no gap is
  synthesized when valid in-window callbacks are absent (T5 is then
  reporting-only).

## 2. Pilot observations

[Observed] rVFC session summary (synthetic canvas-backed video as frame source):

- status completed; 579 valid callbacks; 0 invalid timestamps; 578 intervals.
- interval min 6.9 ms, median 34.7 ms, mean 34.558 ms, max 132 ms.
- elapsed duration 20,002.4 ms.

[Observed] rAF session summary:

- status completed; 2,862 valid callbacks; 0 invalid timestamps; 2,861 intervals.
- interval min 0 ms (ambiguous — see §4), median 7 ms, mean 6.992 ms, max 14.1 ms.
- elapsed duration 20,003.8 ms.

[Observed] The pilot's interval basis is the callback receipt timestamp:
`performance.now()` read inside each callback. The pilot page has since been
corrected so future summaries retain full-precision values and report a
`zeroIntervalCount`; the run above predates that correction, and its raw
receipts were not retained. No rerun has been requested or performed.

## 3. What the evidence supports

- [Observed] The two paths operate at clearly different cadence scales in this
  run: rAF intervals centered near 7 ms; rVFC intervals centered near 35 ms.
  [Interpretation] This scale separation is consistent with C2 (separate G per
  path): a single shared threshold would sit at very different relative
  positions against the two cadences.
- [Observed] Under pilot conditions (foreground tab, primary device, no
  competing load recorded), neither path produced an invalid timestamp, and
  both completed their full windows.
- [Observed] The largest intervals seen were 14.1 ms (rAF) and 132 ms (rVFC).
  [Interpretation] These maxima are lower bounds on "stalls that can occur
  while nothing has ceased" under pilot conditions only; they are single-run
  extremes, not distribution tails.
- [Interpretation] The rAF cadence (~143 callbacks/second sustained) is
  consistent with a high-refresh-rate display driving rAF on this device. This
  is an inference from the rate, not a measured device property.
- [Interpretation] The rVFC cadence is consistent with the synthetic source's
  requested production rate (a canvas stream requested at 30 fps), i.e. the
  ~35 ms median primarily reflects the synthetic source, not a camera.

## 4. What remains unknown

- [Unresolved] The rAF minimum of 0 ms: the original summary rounded values to
  3 decimals before serialization, so the reported 0 is either an exactly-zero
  interval or a raw value below 0.0005 ms. The raw receipts no longer exist;
  the specific cause cannot be established. [Interpretation] This ambiguity is
  confined to the minimum statistic and carries no information about large
  gaps, which are what cessation deliberation concerns.
- [Unresolved] The full distributions: only min/median/mean/max were retained.
  No percentiles, no counts of intervals above any candidate value, and no
  per-interval series are available. Any statement about how often gaps of a
  given size occur would be fabrication.
- [Unresolved] Camera-sourced rVFC behavior: the pilot's rVFC session used a
  synthetic canvas-backed video. Camera frame production (sensor cadence,
  exposure-driven variation, device processing) may produce a different
  interval profile. The pilot characterizes callback delivery for a presenting
  video on this device/browser, not camera cadence.
- [Unresolved] The timestamp-basis difference: Q1 gaps are defined on
  `perfAtCallback` (K1); the pilot measured receipt timestamps
  (`performance.now()` inside the callback). The two bases are related but not
  identical quantities. Whether pilot-scale evidence transfers to
  `perfAtCallback`-scale gaps is an assumption, not a measurement.
- [Unresolved] Behavior outside pilot conditions: backgrounded or occluded
  tabs, device load, thermal throttling, other browsers, other refresh rates,
  and other devices are all unmeasured.
- [Unresolved] The relationship between G and T6.

## 5. Threshold approaches and tradeoffs

No candidate values are proposed here. The approaches differ in what the
threshold is anchored to; each is compatible with A1's strict `gap > G`.

Consequence of strictness, common to all approaches [Interpretation]: a gap
exactly equal to G does not trigger cessation; cessation requires a gap
strictly greater than G. The chosen value is therefore an exclusive boundary,
and — per S4 — the same boundary is applied to three different quantities:
consecutive gaps, the initial delay, and the final gap. Initial delays include
startup effects and final gaps include end-of-window effects, so one value
governs quantities whose natural scales may differ; the owner should choose
with all three applications in mind, not only consecutive gaps.

Approach A — fixed absolute threshold per path.
G is a single duration per path, chosen directly.
- Strengths: simplest to state, implement, and audit; behavior is identical on
  every device and browser; no runtime dependence on measured cadence.
- Weaknesses: it embeds one device's cadence assumptions. On hardware with a
  different native cadence (a slower or faster display for rAF; a different
  camera frame rate for rVFC), the same absolute value sits at a different
  relative position and may over- or under-trigger. It also ages poorly if the
  app later supports devices unlike the pilot device.

Approach B — cadence-relative threshold.
G is expressed relative to a validated expected callback cadence for the path
(for example, as a multiple of the expected interval), with the cadence itself
established by validation rather than assumed.
- Strengths: travels across devices and refresh rates; the cessation criterion
  means "callbacks have been absent for an abnormally long time relative to
  how often they should arrive," which matches the intent of cessation.
- Weaknesses: it is only as good as the cadence validation behind it. For rAF,
  expected cadence varies with display refresh rate and must be established
  per environment or measured at runtime. For rVFC, expected cadence depends
  on the actual frame source — and the only rVFC evidence currently available
  comes from a synthetic source, so a cadence-relative rVFC threshold would
  today rest on an unvalidated cadence. It is also more complex to audit:
  two quantities (cadence and multiple) replace one.

Approach C — hybrid.
An absolute floor combined with a cadence-relative component (cessation only
when both criteria are exceeded, or the greater of the two).
- Strengths: the floor prevents absurdly small thresholds on very fast
  cadences; the relative component preserves cross-device meaning.
- Weaknesses: the most complex option; two interacting boundaries make
  post-hoc classification (D2) explanations and edge-case reasoning harder,
  and each component still needs its own justification.

[Interpretation] Nothing in the pilot evidence selects among A, B, and C. The
pilot establishes the cadence scale of each path on one device under one set
of conditions; the choice among approaches is a judgment about portability,
auditability, and how much validation the owner wants behind the threshold.

## 6. Separate rVFC and rAF considerations

rAF:
- [Observed] Typical interval ~7 ms; worst interval 14.1 ms in 2,861 intervals.
- [Interpretation] The distribution's center is tight (median ≈ mean), and the
  observed maximum is about two cadence periods. Deliberation for rAF can
  reasonably start from this run, with the caveat that it reflects one
  high-refresh device; on a 60 Hz display the same path's cadence would be
  roughly 16.7 ms, which is precisely the portability question Approach A
  must answer and Approach B is designed to absorb.
- [Unresolved] The ambiguous 0 ms minimum (see §4). It does not bear on
  cessation, which is governed by the upper tail.

rVFC:
- [Observed] Typical interval ~35 ms; worst interval 132 ms in 578 intervals.
- [Interpretation] The ~35 ms center reflects the synthetic source's requested
  production rate, so this run principally demonstrates that rVFC delivery on
  this device tracks a presenting video's frames and can stall to ~132 ms in
  a foreground tab without anything ceasing.
- [Unresolved] Whether these numbers say anything quantitative about the
  production camera path. A camera's cadence on the primary device has never
  been measured. The owner must decide whether deliberation for rVFC proceeds
  on synthetic-source evidence (treating it as delivery-mechanism evidence
  only) or waits for camera-sourced evidence.

Both paths:
- [Unresolved] The `perfAtCallback` basis (K1) versus the pilot's receipt
  basis (§4) applies to both paths equally and should be resolved as a single
  decision, not per path.

## 7. Owner decisions required

Before Q1 can be specified, the owner needs to decide:

1. The approach per path (A, B, or C in §5) — the approaches may differ
   between rVFC and rAF, since C2 already separates the values.
2. The value of G for rVFC, under the chosen approach.
3. The value of G for rAF, under the chosen approach.
4. The relationship between G and T6.
5. Whether the synthetic-source rVFC pilot evidence is an acceptable basis
   for the rVFC decision, or whether camera-sourced rVFC evidence is required
   first.
6. Whether the receipt-timestamp basis of the pilot is accepted as a proxy
   for the `perfAtCallback` basis Q1 will use (K1), or whether evidence on
   the `perfAtCallback` basis is required first.
7. Whether the single-device, single-run, summary-only evidence is sufficient
   for a first Q1 specification, or whether raw-distribution evidence (which
   the corrected pilot page can now retain in full precision, including
   `zeroIntervalCount`) is required first. This document does not demand a
   rerun; it records the choice as the owner's.

## 8. Recommendation for the next protocol step

Recommended process (no numerical recommendation is made or implied):

1. The owner reviews this package and records decisions 1–7 in §7, in writing,
   in a decisions document alongside this one.
2. Any decision that requires further evidence (items 5–7, if answered that
   way) is scoped as its own small measurement task, separately approved,
   before Q1 is specified — evidence gathering stays outside Q1, as the pilot
   did.
3. Only after G is recorded for both paths, with its T6 relationship stated,
   does Q1 specification work begin, with the recorded values entering Q1 as
   owner-supplied constants rather than as values derived inside Q1.

Until step 1 is complete, G remains unresolved and blank for both paths, and
Q1 remains unstarted.
