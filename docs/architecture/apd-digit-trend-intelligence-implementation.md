# APD Digit Trend Intelligence Implementation

- Status: Approved future workstream, implementation not started
- Scope: APD, Adaptive Market Intelligence, Differs Intelligence, Super Intelligence, and Live Markets
- Safety class: Production-critical financial decision support
- Source: User-provided `APD_Digit_Trend_Intelligence_Implementation_Agent_Ready.md`, updated with the 20,000-tick training and Live Markets requirements

## 1. Mission

Add a disciplined, per-market Digit Trend Intelligence layer without rewriting or destabilizing the APD.

The layer classifies current digit behavior as:

- strong, medium, or weak Over;
- strong, medium, or weak Under;
- strong, medium, or weak Differs;
- strong, medium, or weak Even;
- strong, medium, or weak Odd;
- consolidation;
- insufficient data.

It is an evidence layer, not an independent trade generator. APD remains the execution authority. When the user's existing conditions and all required gates pass, execution must proceed through the existing atomic purchase path. When they do not pass, no trade occurs.

## 2. Baseline Protection

Before implementation, freeze and verify:

- APD market discovery, history warm-up, canonical tick flow, and reconnect behavior;
- per-market digit buffers and distribution;
- Over, Under, Differs, Even, and Odd semantics;
- entry qualification, prediction barriers, contract settings, MM, recovery, locks, and settlement;
- Markets to Monitor and group selection;
- Adaptive Market Intelligence, Differs Intelligence, and Super Intelligence lifecycle;
- current market workers and one-minute learning snapshots;
- Live Markets rendering and update frequency.

The trend layer must add:

- zero WebSockets;
- zero duplicate subscriptions;
- zero purchase paths;
- zero hidden live-history settings;
- zero changes when disabled.

## 3. Canonical Runtime Data

Live trend state consumes only the stabilized canonical APD tick stream. Each market owns one isolated, bounded trend engine keyed by user, market, family, and policy version.

The runtime engine must use the APD's configured tick-history value. It must update incrementally rather than rescanning the complete history on every tick.

On stop, scope change, user change, or runtime replacement, stale callbacks must not mutate the new worker. Reconnect must avoid history/live overlap and duplicate-tick counting.

## 4. Controlled 20,000-Tick Training

The training dataset and live runtime buffer are separate concepts.

### Training rules

- Seed each APD-supported market with up to 20,000 historical digit ticks.
- Train one market at a time through a bounded scheduler to avoid history and tick-rate pressure.
- Reuse the established history transport and capability filters. Do not open live subscriptions for training.
- Persist only compact learned aggregates, policy version, evidence windows, and provenance. Do not persist 20,000 raw ticks per market indefinitely.
- Record symbol, fetch time, sample size, history range, policy version, and data-integrity checks.
- A partial, failed, stale, or contaminated dataset produces no mature learning claim.

### No hard-coded strategy rule

The initial trend definitions are training foundations, not immutable trading truth. Training may estimate persistence, interruptions, transitions, stability, recurrence, and decay. It may not convert one historical pattern into an automatic production trade rule.

Every learned conclusion must be revalidated against current canonical market data. Old evidence loses authority as current behavior changes. No training record can execute or influence a stale signal.

## 5. Central Versioned Policy

All thresholds live in one versioned policy module. No scattered magic numbers.

The initial research foundations are:

### Over and Under

- Strong: favored-zone persistence above roughly 10 ticks with opposite-zone interruptions around 2-3 ticks maximum.
- Medium: favored-zone persistence around 4-7 ticks with short interruptions.
- Weak: favored-zone persistence around 2-3 ticks or visible deterioration.
- Consolidation: frequent switching with no stable dominance.

Under mirrors Over with lower and upper zones reversed.

### Differs

- Strong requires a declining target-digit share plus repeated meaningful absence, commonly 7-10 or more ticks.
- Medium requires declining share and a meaningful but shorter recurrence gap.
- Weak means increasing target share, frequent touches, short gaps, or contradictory evidence.

### Even and Odd

- Strong parity trend: opposite parity appears briefly, commonly 1-2 touches, followed by about 5-10 or more favored-parity touches.
- Medium: a brief interruption followed by about 3-4 favored-parity touches.
- Weak or consolidation: runs are short, alternating, or unstable.

These values seed the deterministic V1 policy. Super Intelligence may research refinements but cannot silently mutate production thresholds outside promotion governance.

## 6. Trend Evidence

Do not classify from one run length. Combine:

- current zone or parity run;
- recent prior runs;
- interruption length;
- rolling residence ratios;
- digit distribution and recent shift;
- target-digit percentage slope and recurrence gap for Differs;
- transition frequency;
- stability, deterioration, and recency;
- warm-up maturity.

Every result includes:

- family and direction;
- strength;
- measured confidence;
- state version and change time;
- compact evidence fields;
- strengthening, stable, weakening, transitioning, consolidating, or reversing state.

Use hysteresis, separate enter/exit thresholds, minimum confirmation samples, and confidence decay to prevent flapping.

## 7. User Authority and Decision Policy

Trend Intelligence filters and scores an already-valid APD opportunity. It does not create trades in isolation.

- Only user-enabled contract families and barriers remain eligible.
- If the preferred barrier is disabled, it cannot be used.
- If no enabled barrier is compatible, return `NO TREND-COMPATIBLE ENTRY`.
- Low confidence defaults to avoid trend-based influence.
- Consolidation is a valid no-trend state.
- Even/Odd never receives invented numeric barriers.
- Trend cannot change stake, duration, MM, recovery, locks, duplicate protection, or settlement.
- Intelligence failure or insufficient data leaves baseline APD behavior intact unless the user explicitly configured trend as a mandatory condition.

## 8. Intelligence Integration

### Adaptive Market Intelligence

Receives the compact read-only trend snapshot from the existing per-market worker. It may learn which APD patterns perform in each trend state, but it cannot create workers, subscriptions, or stale signals.

### Differs Intelligence

Receives target-digit percentage direction, recurrence gaps, rank, trend strength, confidence, and transition state. Its existing learning store and contract semantics remain separate.

### Super Intelligence

May use trend state as context for virtual hypotheses, paired research, decay study, and governed recommendations. It may not bypass evidence maturity, current-signal freshness, enabled barriers, capital protection, Decision Influence, or promotion gates.

## 9. Live Markets Trend Type Display

After the user clicks Run, the Live Markets table shows one read-only column labeled `Trend Type`.

The column displays the exact state object used internally, including confidence. Examples:

- `OVER · STRONG · 82%`
- `UNDER · MEDIUM · 68%`
- `DIFFERS · WEAK · 44%`
- `EVEN · STRONG · 79%`
- `ODD · MEDIUM · 63%`
- `CONSOLIDATION`
- `INSUFFICIENT DATA`

Display rules:

- no UI-only trend calculation;
- no subscription, history request, timer, or worker created by the column;
- no trading behavior change from rendering;
- compact responsive presentation on desktop and mobile;
- update only on a meaningful state or confidence-band change, not every tick;
- concise expandable evidence may show residence, interruption, recurrence, or stability without raw tick arrays.

## 10. Execution Contract

The complete path remains:

```text
canonical live digit
  -> isolated market trend snapshot
  -> existing APD opportunity
  -> user-enabled family/barrier gate
  -> existing qualification and intelligence governance
  -> latest-signal freshness and atomic execution guard
  -> existing proposal/purchase/settlement path
```

The goal is neither analysis-only behavior nor forced execution. A current signal executes when every user-configured condition and safety gate is satisfied. It is rejected when any required condition is not satisfied, stale, ambiguous, or unsupported.

## 11. Implementation Order

1. Freeze baseline behavior and subscription counts.
2. Add versioned trend types and one central policy.
3. Build deterministic incremental Over/Under engine.
4. Add consolidation, transitions, hysteresis, and maturity.
5. Add independent Differs recurrence/share model.
6. Add independent Even/Odd persistence model.
7. Integrate one bounded state object per existing market worker.
8. Build the one-market-at-a-time 20,000-tick training scheduler.
9. Expose read-only APD context and user-barrier filtering.
10. Integrate Adaptive, Differs, and Super Intelligence context.
11. Add the Live Markets `Trend Type` projection.
12. Run deterministic, performance, fault, subscription, and full regression gates.

No later step starts until the previous gate passes.

## 12. Required Tests

- strong, medium, weak, consolidation, strengthening, weakening, and reversal for Over and Under;
- declining/gaining target rate, recurrence gaps, rank changes, and prediction isolation for Differs;
- strong/medium/weak/consolidation for Even and Odd;
- no strong state from insufficient samples;
- hysteresis and non-flapping transitions;
- user-disabled family/barrier can never be selected;
- one market cannot contaminate another;
- no look-ahead and deterministic replay;
- 20,000-tick training is sequential, bounded, cancellable, and subscription-free;
- reconnect and history/live overlap do not double-count;
- UI state equals internal state exactly;
- no extra subscriptions or purchase calls;
- disabled feature preserves baseline APD behavior;
- current valid opportunities still execute through the existing path;
- existing APD, intelligence, MM, recovery, and settlement suites remain green.

## 13. Release Verdict

Before commit, report:

- architecture and files;
- policy version and evidence fields;
- training provenance and scheduler limits;
- per-market memory and per-tick processing cost;
- subscription/request deltas;
- deterministic and integration test results;
- protected APD confirmation;
- explicit `GO FOR COMMIT` or `NO-GO - FIX BEFORE COMMIT`.

Any mandatory safety failure is `NO-GO`.
