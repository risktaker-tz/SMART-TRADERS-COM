# APD Intelligence and Capital Stewardship Master Plan

- Status: Implemented, release-controlled source of truth
- Scope: Auto Pattern Detector (APD), Adaptive Intelligence, Super Intelligence, and the Super Intelligence virtual research account
- Safety classification: Production-critical financial decision support
- Implementation state: Phases 0-8 implemented and verified; restricted research-only rollout is active, while V2 Decision Influence remains fail-closed pending the explicit human approval in Section 21

## 1. Mission

Strengthen the APD intelligence ecosystem so that it can learn, test, self-evaluate, and improve without destabilizing the working APD or risking a user's demo or real account.

The completed system must:

- keep the deterministic APD scanner and execution flow working exactly as it does when intelligence is disabled;
- let Adaptive Intelligence learn from each market without owning tick subscriptions or mutating APD runtime state;
- let Super Intelligence research APD behavior, test candidate strategies in a strictly virtual account, and promote only economically proven knowledge;
- simulate every virtual contract from current Deriv proposal terms and the same market ticks used by APD;
- protect the virtual research capital as a finite business asset;
- reject expired, superseded, cross-market, and cross-session signals;
- allow decision influence only after evidence, risk, freshness, compatibility, and user-configuration gates all pass;
- remain explainable, deterministic, auditable, bounded, and reversible.

Success is not defined as maximum trading frequency or raw win rate. Success is capital survival plus positive proposal-adjusted expectancy under current market evidence.

## 2. Safety Position

This plan corrects one unsafe interpretation of the product goal:

> The intelligence must use the virtual capital productively, but it must never force a trade merely to avoid inactivity.

No qualifying trade is a valid decision. A weak candidate may be retired, and a depleted research cycle may be halted, but the core intelligence service must continue observing safely. Inactivity does not earn promotion, while unsupported activity is forbidden.

The implementation hierarchy is:

```text
STOP / SESSION VALIDITY / RISK LIMITS
                |
USER-ENABLED MARKETS AND CONTRACT FAMILIES
                |
CURRENT APD SIGNAL AND CURRENT PROPOSAL TERMS
                |
ECONOMIC AND STATISTICAL EVIDENCE
                |
OPTIONAL INTELLIGENCE INFLUENCE
                |
ATOMIC EXECUTION DECISION
```

No intelligence layer may bypass a higher layer.

## 3. Non-Negotiable Invariants

1. The base APD remains independently operational. Intelligence cannot own, restart, or disconnect APD market streams.
2. Disabled intelligence performs no subscriptions, polling loops, proposal requests, or decision work.
3. Learning and decision influence are separate switches. Learning may run while influence is off.
4. Super Intelligence uses virtual funds only. It must never call a buy endpoint or debit a Deriv demo or real balance.
5. A virtual quote uses the active account currency and authoritative proposal values. No payout table or guessed return is allowed.
6. A market worker reads only its own bounded history, sequence number, patterns, candidates, proposals, positions, and evidence.
7. A signal can be consumed at most once and only during its originating run, market, pattern version, and freshness window.
8. Intelligence can recommend only contract families enabled by the user.
9. Even/Odd research or influence is impossible unless Even/Odd is enabled.
10. Research may study every valid Over barrier 0-8 and Under barrier 1-9. Over 9 and Under 0 are impossible and must never be quoted. Influence is conservative by default: Over 0-4 and Under 9-5 form the lower-risk band, with Over 1-3 and Under 8-6 preferred when evidence is otherwise comparable. Higher-risk influence requires both explicit user opt-in and a separately proven, proposal-positive evidence tier.
11. Recovery and money-management research never mutates the user's live APD stake, recovery, or money-management state.
12. One failed quote, stale signal, insufficient balance, or circuit breaker produces no virtual trade and no positive evidence.
13. Capital refill is never automatic. A depleted cycle halts and requires an explicit governed reset.
14. Historical or persisted knowledge may provide context but can never execute without current-market revalidation.
15. Every promoted decision is reproducible from stored inputs, model version, proposal terms, and market ticks.

## 4. Current System Map

The current repository already has valuable foundations that must be preserved:

| Concern                    | Current implementation                                                           | Preserve                                                        |
| -------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| APD orchestration          | `src/pages/auto-pattern-detector/apd-runtime.ts`                                 | Base scanner, run identity, market isolation, execution flow    |
| Contract semantics         | `src/pages/auto-pattern-detector/configuration.ts`                               | Shared `evaluatePrediction` behavior                            |
| Proposal-only quoting      | `src/pages/auto-pattern-detector/virtual-proposal.ts`                            | Proposal transport with no purchase call                        |
| Super Intelligence service | `src/pages/auto-pattern-detector/super-intelligence/service.ts`                  | Lifecycle, persistence boundaries, timeline, worker integration |
| Specialist workers         | `src/pages/auto-pattern-detector/super-intelligence/specialists.ts`              | Per-market research ownership                                   |
| Hypothesis generation      | `src/pages/auto-pattern-detector/super-intelligence/hypothesis-engine.ts`        | Candidate discovery boundary                                    |
| Promotion governance       | `src/pages/auto-pattern-detector/super-intelligence/promotion.ts`                | Explicit promotion/demotion lifecycle                           |
| Influence                  | `src/pages/auto-pattern-detector/super-intelligence/influence.ts`                | Optional recommendation boundary                                |
| Self-evaluation            | `src/pages/auto-pattern-detector/super-intelligence/self-eval.ts`                | Advice-outcome comparison boundary                              |
| Virtual wallet             | `src/pages/auto-pattern-detector/super-intelligence/sandbox/virtual-account.ts`  | Separate virtual capital object                                 |
| Virtual resolution         | `src/pages/auto-pattern-detector/super-intelligence/sandbox/virtual-resolver.ts` | Shared contract outcome semantics                               |
| Virtual ledger             | `src/pages/auto-pattern-detector/super-intelligence/sandbox/ledger.ts`           | Auditable research history                                      |

The target is an audited evolution of these boundaries, not a parallel replacement.

## 5. Audit Findings

### 5.1 Risk is based on configured capital, not current equity

The current research stake is 2% of configured capital. After losses, the same nominal risk becomes a larger percentage of remaining equity. This creates accelerating relative risk during drawdown.

Target correction:

```text
riskBudget = min(
  currentEquity * policyRiskFraction,
  availableExposureBudget,
  perMarketExposureBudget
)
```

The quoted ask price must fit that budget before a virtual position can open.

### 5.2 Aggregate exposure is not governed at wallet level

Baseline and candidate arms can run across many markets. A per-market pending-arm limit does not protect one shared wallet.

Target correction: one capital steward reserves exposure atomically and enforces wallet-wide, per-market, per-family, and correlated-opportunity ceilings.

### 5.3 Promotion evidence emphasizes hit rate, not profitability

A high hit rate can lose money when the quoted payout is too small for the failure rate. Promotion must use proposal-adjusted economics.

For each quote:

```text
cost = askPrice
netWin = payout - askPrice
netLoss = askPrice
breakEvenWinRate = askPrice / payout
expectedValue = estimatedWinProbability * payout - askPrice
expectedReturn = expectedValue / askPrice
```

Promotion requires positive out-of-sample expected return after conservative uncertainty adjustment, not merely `winRate > threshold`.

### 5.4 Exact proposal accounting is lost after quote creation

The current pending arm primarily retains a derived payout rate. Wallet debits and ledger records must instead preserve exact `ask_price`, `payout`, currency, proposal time, entry spot, and proposal identity.

Target correction: reserve the exact quoted cost and settle the exact quoted payout. Derived rates are display fields, not accounting truth.

### 5.5 Virtual entry can begin before the quote is authoritative

The current arm originates from the APD signal time, while the proposal arrives asynchronously. Ticks between those events can be counted as contract outcome ticks even though a real contract could not yet have started.

Target correction: use a quote-first activation protocol. A position becomes active only after a fresh proposal is accepted by the sandbox coordinator. Outcome ticks must have a greater per-market sequence than the authoritative activation sequence.

### 5.6 Epoch-only settlement is ambiguous

Multiple ticks can share coarse timestamps, and asynchronous delivery can reorder callbacks.

Target correction: every market worker assigns a strictly increasing run-local sequence. Resolution uses `(runId, symbol, streamGeneration, sequence)` and the exact configured duration.

### 5.7 Automatic capital refill hides business failure

Automatically creating a fresh full-capital cycle after reaching the minimum stake can turn repeated bankruptcy into apparently continuous research.

Target correction: enter `capital_halted`, close or invalidate pending research safely, publish the failure, and require an explicit user or governed administrator reset. Lifetime drawdown and failed-cycle counts remain visible.

### 5.8 Self-evaluation does not measure economic value added

Advice accuracy alone cannot show whether the intelligence protected capital or improved APD decisions.

Target correction: evaluate paired baseline and candidate outcomes using exact proposals, including PnL uplift, regret, drawdown impact, calibration, and stability by market regime.

### 5.9 Quote currency is fixed to USD

The proposal request currently hardcodes USD. Proposal currency must match the active account currency. The virtual account remains separate but is denominated in the same currency so quoted costs and payouts are comparable.

### 5.10 Research activity can outrun proposal and market limits

Every possible arm cannot request a proposal immediately across all markets.

Target correction: deduplicate equivalent arms, rank candidates first, apply exposure gates before quoting, and use one bounded quote scheduler. Quote failure or staleness creates no outcome evidence.

## 6. Required Intelligence Separation

### 6.1 Base APD

The base APD owns:

- market discovery and compatibility;
- historical warmup and live streams;
- deterministic pattern extraction;
- current signal lifecycle;
- user-configured execution and recovery;
- final live/demo purchase authority.

It remains unchanged when intelligence is disabled.

### 6.2 Adaptive Intelligence

Adaptive Intelligence is a market-local observer and optional gate. It may:

- learn current pattern reliability and regime behavior;
- weaken, veto, or annotate a current APD candidate when its own evidence is current;
- emit an explainable recommendation.

It may not subscribe independently, restart a stream, create a stale candidate, or alter another market's state.

### 6.3 Super Intelligence

Super Intelligence is a research and governance layer. It may:

- observe APD and Adaptive Intelligence decisions;
- generate bounded hypotheses;
- run paired virtual baseline/challenger experiments;
- test contract and virtual money-management policies;
- promote, demote, or retire knowledge;
- optionally recommend a current eligible action.

It may not directly buy, modify live stake, mutate recovery, or replace the current APD signal. Influence is a synchronous, bounded recommendation evaluated against the latest candidate.

### 6.4 Shared feed, independent workers

Both layers consume immutable APD tick events:

```text
APD market stream
       |
immutable tick event + run identity + market sequence
       |--------------------|
APD worker        intelligence observers
       |                    |
authoritative signal   research/advice only
```

No intelligence layer opens a second WebSocket for the same market. Enabling or disabling intelligence attaches or detaches observers without changing APD subscription state.

## 7. Contract Truth Model

The first implementation covers only APD's enabled digit families:

| Family  | Deriv contract | Required input       | Virtual win rule                         |
| ------- | -------------- | -------------------- | ---------------------------------------- |
| Over    | `DIGITOVER`    | barrier 0-8          | settlement digit is greater than barrier |
| Under   | `DIGITUNDER`   | barrier 1-9          | settlement digit is less than barrier    |
| Differs | `DIGITDIFF`    | prediction digit 0-9 | settlement digit differs from prediction |
| Even    | `DIGITEVEN`    | none                 | settlement digit is even                 |
| Odd     | `DIGITODD`     | none                 | settlement digit is odd                  |

Rules:

- compatibility comes from the same current `contracts_for` capability data used by APD;
- Over 9 and Under 0 are rejected before a proposal request because they have no possible winning settlement digit;
- unsupported symbol/family combinations are excluded before research;
- proposal construction uses the same adapter and parameter normalization as live APD proposals;
- the sandbox stores the contract type and exact user/research barrier that was quoted;
- settlement calls the shared authoritative prediction evaluator;
- tests use exhaustive digits 0-9 for every family and barrier;
- a contract family disabled by the user cannot be researched for influence or executed by recommendation.

## 8. Quote-Accurate Virtual Contract Protocol

### 8.1 Detect

APD emits an immutable research opportunity containing:

- run ID and stream generation;
- symbol and market sequence;
- APD pattern ID and version;
- contract family, barrier, duration, and duration unit;
- signal detection time and freshness deadline;
- user-enabled capability snapshot;
- model and policy versions.

### 8.2 Validate before quote

Reject if stopped, superseded, stale, incompatible, disabled, duplicated, exposure-blocked, or not supported by current market evidence.

### 8.3 Request authoritative proposal

Request a fresh proposal using the active account currency and the exact candidate terms. Store:

- proposal ID;
- ask price and payout;
- currency;
- spot and spot time;
- date start and expiry metadata when supplied;
- contract type, barrier, duration, symbol;
- received-at monotonic time.

### 8.4 Validate after quote

Recheck run, stop, signal version, freshness, capability, and exposure. Reject stale or changed opportunities. A rejected quote creates no simulated trade result.

### 8.5 Activate atomically

The capital steward reserves `askPrice`, assigns an immutable virtual position ID, records the current market sequence, and marks the signal consumed in one transaction. Only one activation can win the race.

### 8.6 Resolve

Only later ticks from the same run, stream generation, and symbol count toward duration. The exact settlement digit is evaluated by the shared contract semantics.

### 8.7 Settle

```text
win  -> wallet receives exact proposal payout
loss -> reserved ask price remains spent
PnL  -> received payout - exact ask price
```

Settlement records the before/after balance, equity high-water mark, drawdown, policy state, and evidence attribution.

## 9. Sandbox Runtime State Machine

```text
observing
   -> candidate_ranked
   -> quote_pending
   -> position_active
   -> settling
   -> observing

Any pre-activation state -> rejected -> observing
Any state -> session_stopped
Risk breach -> defensive
Capital floor / integrity failure -> capital_halted
Explicit governed reset -> observing with a new cycle ID
```

State rules:

- each transition is validated against the current run ID;
- quote and active-position maps are separate;
- stopping cancels quote tasks and prevents activation, while already active virtual positions may be marked cancelled/excluded rather than scored with incomplete data;
- enabling influence does not restart research or market streams;
- changing strategy or market eligibility invalidates pending candidates and proposals;
- a stale callback cannot move a newer run's state.

## 10. Capital Stewardship Model

### 10.1 Wallet truth

The default research capital is 100 units of the active account currency. For a USD account, the UI displays `$100.00`. It is not a Deriv balance and never funds a buy request.

The wallet tracks:

- starting capital, cash, reserved exposure, and equity;
- realized PnL and pending maximum loss;
- high-water mark, current drawdown, and maximum drawdown;
- open exposure by market, family, hypothesis, and policy;
- cycle number, failed cycles, and explicit resets;
- defensive and halted reasons.

### 10.2 Risk sizing

Initial conservative defaults must be calibrated by replay before release. All limits are centralized and versioned.

```text
equity = cash + reservedCost
riskBase = min(currentEquity, cycleStartingCapital)
requestedRisk = riskBase * policyRiskFraction
allowedRisk = min(requestedRisk, walletHeadroom, marketHeadroom, familyHeadroom)
```

The exact proposal ask price must be less than or equal to `allowedRisk`. The minimum contract stake never justifies exceeding a risk limit.

### 10.3 Exposure limits

At minimum enforce:

- maximum total open risk as a percentage of equity;
- maximum per-market risk;
- maximum per-family risk;
- maximum count of pending quotes and active positions;
- one baseline/challenger experiment group per source signal;
- duplicate and correlated-opportunity suppression.

### 10.4 Defensive states

The steward transitions from `active` to `defensive` when drawdown, consecutive losses, calibration drift, quote anomalies, or data integrity warnings cross configured limits. Defensive mode lowers research concurrency and risk but does not influence live decisions.

It transitions to `capital_halted` when:

- available capital cannot fund the minimum valid quote within risk limits;
- a hard maximum drawdown is reached;
- accounting invariants fail;
- repeated quote/settlement mismatches indicate bad data.

There is no automatic refill. Reset creates a new cycle only after explicit approval and retains lifetime history.

## 11. Virtual Money-Management Research

Money management is evaluated as a policy, separately from signal quality. The initial policy set may reuse pure, tested calculations from Trading Lab/APD where semantics match:

- fixed risk from current virtual equity;
- percentage of current virtual equity;
- bounded add-after-loss;
- bounded Martingale from the policy base stake;
- compound win;
- compound loss;
- compound recovery/reset.

Rules:

- the baseline always includes a simple fixed-risk policy;
- a strategy hypothesis and a money-management policy have separate IDs and evidence;
- policy stakes derive from the virtual policy state, never from a user's live stake state;
- percentage means percentage of current virtual balance/equity, not prior stake;
- recovery cannot override wallet, drawdown, exposure, or stop limits;
- the same signal outcomes are replayed through challenger policies where possible to avoid unfair comparisons;
- promotion requires improved risk-adjusted PnL, not recovery frequency or stake growth;
- no policy can manufacture positive evidence by resetting losses or automatically refilling capital.

## 12. Self-Evaluation and Experience Growth

Every eligible opportunity should support paired evaluation:

```text
champion = current APD action under fixed-risk virtual terms
challenger = intelligence recommendation under equivalent quote timing and risk
```

The evaluator records:

- sample count and effective sample size;
- exact realized PnL and return;
- proposal-adjusted expected value;
- win probability and break-even probability;
- Brier score or equivalent probability calibration;
- profit factor;
- maximum drawdown and return-to-drawdown ratio;
- downside deviation;
- PnL uplift versus APD baseline;
- regret when an avoided baseline would have won;
- benefit when an avoided baseline would have lost;
- stability across recent and broader windows;
- market, family, barrier, duration, regime, and policy slices;
- stale/invalid/quote-failed exclusions.

Experience growth means evidence becomes better calibrated and more selective. It does not mean accumulating opaque weights or preserving every historical conclusion forever.

## 13. Promotion, Demotion, and Auto-Promotion

### 13.1 Promotion gate

A candidate may become `ready_for_promotion` only when all gates pass:

1. minimum independent observations and effective sample size;
2. positive conservative proposal-adjusted expected value;
3. lower confidence bound above break-even, not just point-estimate hit rate;
4. positive out-of-sample or forward-window PnL;
5. acceptable drawdown and capital survival;
6. stable recent-versus-broader performance;
7. no unresolved data-integrity or quote anomalies;
8. current contract compatibility and user-enabled family;
9. no evidence of look-ahead bias or duplicate scoring;
10. model, contract, and policy versions are current.

Auto-promotion applies this same gate. It never lowers evidence requirements.

### 13.2 Conservative barrier policy

- Super Intelligence may research every valid Over 0-8 and Under 1-9 barrier so discovery is not artificially constrained.
- Over 0-4 and Under 9-5 form the default lower-risk influence band. When evidence is otherwise comparable, prefer Over 1-3 and Under 8-6.
- Over 5-8 and Under 1-4 are higher-risk influence bands. They require an explicit `Allow high-risk contract influence` user toggle, larger independent samples, stronger lower-bound expectancy, stricter drawdown limits, and current proposal-positive evidence.
- The user toggle grants eligibility only. It never promotes a strategy, weakens evidence thresholds, or bypasses compatibility, freshness, capital, or circuit-breaker gates.
- Over 9 and Under 0 are invalid and cannot be researched, quoted, promoted, or influenced.
- Differs may discover its own prediction digit, subject to current proposal economics.
- Even/Odd is researched only when the user enabled that family.

### 13.3 Demotion and retirement

Promoted knowledge is continuously shadow-tested. It is demoted or retired when expectancy turns non-positive, calibration degrades, contradiction rises, drawdown breaches limits, market regime shifts, or its schema/model becomes obsolete.

Promotion is reversible. Historical status is retained for audit, but retired knowledge cannot influence a signal.

## 14. Decision Influence Contract

Super Intelligence may influence only the latest current APD candidate. The request must include:

- current run ID;
- exact symbol and stream generation;
- candidate ID, pattern ID, and pattern version;
- detection and expiry sequence/time;
- user-enabled contract snapshot;
- current recovery/execution state;
- latest market sequence.

The response is one of:

- `no_opinion`;
- `support_baseline`;
- `avoid_current_signal`;
- `recommend_same_enabled_family` with exact evidence reference.

Before accepting advice, APD rechecks freshness and all identifiers. Advice cannot revive, queue, or replay a stale signal. If research is slow, APD proceeds according to its existing behavior; no old advice is applied later.

Influence is fail-closed:

- missing proposal economics -> no opinion;
- insufficient evidence -> no opinion;
- disabled family -> no opinion;
- circuit breaker -> no opinion;
- stale/superseded signal -> discard and log;
- any disagreement in run or market identity -> discard and log.

## 15. Persistence and Schema V2

Introduce a versioned schema rather than silently interpreting old records as new economic evidence.

Required records:

- `ResearchWalletV2`;
- `ResearchCycleV2`;
- `ResearchQuoteV2`;
- `VirtualPositionV2`;
- `VirtualSettlementV2`;
- `HypothesisEvidenceV2`;
- `PolicyEvidenceV2`;
- `PromotionDecisionV2`;
- `InfluenceDecisionV2`.

Migration rules:

- preserve old records as read-only legacy history;
- do not use legacy payout-rate-only settlements for V2 promotion;
- demote or mark prior promoted knowledge `requires_v2_revalidation`;
- retain explainable discovery metadata where valid;
- never restore a pending signal, quote, or virtual position into a new APD run;
- validate persisted currency against the active account before a new research cycle.

## 16. Journal and User Visibility

The Super Intelligence panel must make virtual activity understandable without implying a real purchase.

Each ledger entry shows:

- `VIRTUAL` status prominently;
- time, symbol, market, family, barrier, and duration;
- baseline or challenger and hypothesis/policy name;
- proposal ID/time, ask price, payout, return, and break-even win rate;
- entry spot/sequence and settlement digit/sequence;
- exact PnL and balance before/after;
- current and maximum drawdown;
- why the trade was admitted, rejected, settled, promoted, or demoted.

Summary views show:

- current virtual balance and equity;
- reserved exposure;
- realized PnL;
- high-water mark and drawdown;
- active/defensive/halted state;
- champion/challenger comparison;
- promotion readiness and blockers;
- failed cycles and explicit reset history.

Logs are structured, gated, and bounded. They must not force UI tab changes or create render loops.

## 17. Implementation Phases

Each phase is a small, reviewable commit. Do not begin a later phase until the prior phase passes its gate.

### Phase 0 - Freeze and baseline

- Capture current APD behavior with intelligence off, learning only, and influence on.
- Add deterministic fixtures for every contract family and barrier.
- Record current performance, subscription count, reconnect count, and render behavior.
- Confirm no sandbox code can reach purchase transport.

Gate: baseline evidence is reproducible and working APD tests remain unchanged.

### Phase 1 - Contract and proposal truth

- Centralize the shared contract descriptor and proposal adapter.
- Use active account currency.
- Preserve exact proposal fields.
- Add exhaustive contract-semantics and quote-parsing tests.
- Add bounded proposal scheduling and deduplication.

Gate: every virtual result matches the shared APD evaluator and exact proposal arithmetic.

### Phase 2 - Atomic virtual lifecycle

- Add run-local market sequences.
- Implement quote-first activation and signal consumption.
- Reject stale callbacks at every async boundary.
- Separate quote-pending, active, and settled state.
- Add deterministic stop/session-change tests.

Implementation status (2026-08-27): complete.

- APD passes its unique run ID into the optional Super Intelligence session boundary.
- Each Super market worker owns a run-local stream generation and monotonic sequence that advances only for accepted live ticks.
- Stake-bearing sandbox arms remain quote-pending until an exact proposal is validated; activation is atomic and requires the run, market generation, signal identity, and tick sequence to remain current.
- Pre-quote ticks, superseded signals, stops, user changes, market-scope removal, and new sessions cancel the pending arm and refund its virtual reservation exactly once.
- Once activated, a simulated contract settles normally even when a newer signal appears, matching the non-cancellable lifecycle of a real purchased contract.
- Existing hydrated history is not replayed into a persistent learning worker when APD restarts.
- The Super worker adapts the shared APD contract evaluator with the correct target-object signature for Over, Under, Differs, Even, and Odd.
- Validation evidence: 12 focused suites and 92 tests passed; changed-file lint had zero errors; production build passed. Existing repository-wide Sass deprecation warnings remain unrelated.

Gate: no pre-quote ticks, duplicate arms, cross-market ticks, or stale sessions can settle a position.

### Phase 3 - Capital steward

- Replace configured-capital stake sizing with current-equity risk sizing.
- Add atomic reservation and wallet-wide exposure limits.
- Add defensive and capital-halted states.
- Remove automatic refill.
- Add accounting property tests and invariant checks.

Implementation status (2026-08-27): complete.

- The sandbox now keeps pending quotes capital-neutral and reserves only an accepted proposal's exact ask price after all run, market, stream, sequence, and signal-freshness checks pass.
- One integer-cent capital steward enforces current-equity risk, wallet-wide exposure, per-market exposure, per-family exposure, defensive drawdown, hard halt, and exact one-time release/settlement.
- Virtual wins credit the exact quoted payout; losses retain the exact quoted ask. Derived payout rates are display evidence only.
- Stale quotes, rejected activations, stops, scope changes, user changes, and explicit cycle changes release an existing reservation exactly once and never fabricate a settlement.
- A depleted or risk-halted cycle never refills automatically. Starting a new cycle is an explicit user action and retains lifetime and failed-cycle history.
- Validation evidence: 34 focused integration/accounting tests passed; touched-file ESLint passed; Prettier and `git diff --check` passed. Repository-wide TypeScript remains blocked by unrelated pre-existing syntax errors in `demo-accounts.tsx` and `copy-trading-api.js`.

Gate: cash, reserve, payouts, PnL, and equity reconcile exactly after every generated sequence.

### Phase 4 - Economic self-evaluation

- Add paired champion/challenger experiments.
- Add expectancy, break-even, calibration, drawdown, uplift, and regret metrics.
- Separate strategy evidence from MM-policy evidence.
- Add no-look-ahead replay tests.

Implementation status (2026-08-29): complete.

- Strategy quality and money-management performance now have separate stable identities and evidence records. Strategy returns are normalized by exact proposal cost; policy results retain exact-currency cost, credited payout, PnL, and drawdown.
- Champion and challenger arms are paired by their originating experiment regardless of settlement order. The evaluator records uplift and regret without allowing an unresolved or duplicate arm to fabricate paired evidence.
- Challenger policies are selected through a bounded deterministic portfolio covering percentage of current equity, add-after-loss, Martingale from base, compound win, compound loss, and compound recovery/reset. The capital steward's current-equity risk budget remains authoritative over every policy.
- Percentage sizing is recalculated from current virtual equity for each selection. Add and Martingale derive from policy base stake, and compound recovery resets only after exact cycle PnL recovers.
- Persisted policy and economic snapshots are strictly validated. Malformed identity, stake, recovery, counter, PnL, or drawdown records are discarded rather than trusted or silently repaired.
- A settlement credits only the exact candidate and policy that generated the arm; candidates sharing a market or contract family receive no evidence.
- Validation evidence: all 12 Super Intelligence suites passed with 96 tests. Focused policy/economic/accounting suites passed 51 tests. Touched-file ESLint, Prettier, and `git diff --check` passed.

Gate: promotion decisions are invariant to event order and reject high-hit-rate negative-expectancy candidates.

### Phase 5 - Promotion governance

- Implement V2 economic promotion gates.
- Add conservative/default barrier policy and the opt-in higher-risk influence gate.
- Add continuous shadow review, demotion, and retirement.
- Migrate legacy knowledge to `requires_v2_revalidation`.

Implementation status (2026-08-29): complete.

- Promotion now requires both the existing statistical/out-of-sample gate and exact proposal-adjusted V2 economic evidence tied to the precise sandbox strategy identity.
- The V2 decision records exact sample count, average realized return, average expected return, Wilson-lower-bound conservative expectancy, positive-EV share, drawdown per sample, evidence time, and barrier risk tier.
- High hit rate cannot promote a negative-return or negative-expectancy strategy. Missing, malformed, stale, or mismatched economic evidence fails closed.
- Over 0-4 and Under 5-9 remain the standard influence tier. Over 5-8 and Under 1-4 require the explicit `Allow higher-risk contract influence` setting plus larger samples, stronger conservative expectancy, higher positive-EV share, and tighter drawdown.
- Every recommended barrier must also exist in the user's enabled APD targets for the current run. Even/Odd remains structurally barrier-free and cannot receive a digit recommendation.
- Legacy promoted records retain their evidence but migrate to `requires_v2_revalidation`; influence ignores any promoted record without a fresh V2 economic decision.
- Continuous review demotes expired V2 economics and retains the existing deterioration and retirement history.
- Completion-audit correction (2026-08-31): knowledge that reached `ready_for_promotion` while Auto Promotion was off is reconsidered by the same strict V2 gate when Auto Promotion is enabled later. It can no longer remain stranded in the manual-ready state, and no maturity, expectancy, freshness, barrier-risk, or user-eligibility gate is weakened.
- Latest completion evidence (2026-08-31): the service-owned manual-ready to Auto Promotion handoff regression passed; the complete APD suite passed 43/43 suites and 384/384 tests; touched-file ESLint and Prettier passed; `git diff --check` passed; the production build completed; commit `415d59f` deployed Ready as Vercel deployment `dpl_F9r2ENSJPraYjtZQNeZivjg6uaDo`; and an authenticated Demo-account hard refresh rendered the stopped APD, Adaptive Intelligence, and Super Intelligence controls without changing Trend Intelligence or initiating a trade.
- Validation evidence: all 12 Super Intelligence suites passed with 100 tests. The APD runtime safety suite passed 17 tests after its recovery fixture was updated to explicitly enable MM, matching the production opt-in invariant. Touched-file ESLint, Prettier, and `git diff --check` passed. Repository-wide TypeScript remains blocked only by the documented unrelated syntax errors in `demo-accounts.tsx` and `copy-trading-api.js`.

Gate: no candidate can influence without current V2 evidence and all user/risk gates.

### Phase 6 - Optional influence integration

- Add bounded synchronous influence requests against current APD candidates.
- Revalidate all identifiers after advice.
- Preserve APD behavior on timeout, no opinion, disabled intelligence, or failure.
- Verify enabling/disabling intelligence never changes subscriptions.

Implementation status (2026-08-29): complete.

- The APD execution path now gives optional Super Intelligence a 25 ms synchronous decision budget. Slow, absent, disabled, or failed advice is ignored and the original APD candidate continues unchanged.
- Learning-only callbacks remain active for evidence capture, but a separate `canInfluence` gate makes their return values structurally unable to alter execution while Decision Influence is off.
- Immediately after Adaptive and Super Intelligence review, APD revalidates the run ID, worker identity, configured target identity, contract family, source barrier, signal age, pattern ID, and pattern version. A changed, future-dated, expired, or superseded candidate cannot reach reservation or purchase.
- Trigger advice is revalidated again at the execution boundary. It must preserve the contract family, match the current source barrier, use a mathematically valid barrier, and point to a target explicitly enabled by the user for the current run.
- Invalid advice produces a clear English intelligence event and falls back to the user's original APD trade. It never changes stake, duration, MM, recovery, market lock, subscription ownership, or purchase count.
- Validation evidence: all 14 APD suites passed with 126 tests and all 12 Super Intelligence suites passed with 100 tests. Coverage includes intelligence-off event/purchase equivalence, learning-only isolation, malformed-family/source/boundary advice, disabled targets, stale-during-review signals, timeout fallback, failure injection, exact execution parameters, and zero additional API traffic.

Gate: intelligence off is behaviorally identical to the baseline; stale advice can never execute.

### Phase 7 - UI and journal

- Add exact virtual economics, equity, drawdown, state, and ledger details.
- Keep advanced evidence collapsed by default.
- Validate mobile/desktop layout and bounded rendering.
- Add clear virtual-only labels and no-guarantee language.

Implementation status (2026-08-29):

- The Super Intelligence panel now reads its capital state directly from the authoritative Capital Steward snapshot and shows virtual cash, reserved exposure, equity, realized P/L, current drawdown, current risk budget, open virtual positions, policy state, halt reason, and accounting-invariant status.
- The virtual trade journal now exposes the exact retained proposal economics for each bounded ledger entry: ask price, payout, net win, currency, balance before/after, P/L, and money-management policy. No assumed payout is presented as exact evidence.
- Every qualified APD signal receives a bounded, immutable in-memory influence audit recording learning-only, baseline/no-opinion, avoid, allow, or trigger-advice decisions together with reasons, reliability, sample count, recommended barrier, execution status, and outcome.
- Advanced research evidence is collapsed by default and bounded to the 20 most recent decisions, audit events, and ledger movements. The primary capital-steward values remain visible without opening advanced evidence.
- The UI and generated weekly journal state clearly that the account is virtual research only, never debits Demo or real funds, and does not guarantee future performance.
- The responsive capital grid uses four columns on wide screens and two columns at narrower widths; audit rows wrap their content instead of imposing fixed heights.
- Verification evidence: the focused immutable-decision suite passed 9/9 tests; the complete APD folder suite passed 34/34 suites and 302/302 tests; the production build completed successfully; `git diff --check` is clean. Touched-file ESLint reported zero errors, with only the repository's two pre-existing APD hook-dependency warnings. The Jest runner still requires `--forceExit` after completed assertions because of the existing open-handle issue. Repository-wide TypeScript remains blocked by unrelated pre-existing syntax errors in `demo-accounts.tsx` and `copy-trading-api.js`.
- Authenticated production verification passed on deployment `f46fc13`: the APD loaded without a visible page error, the desktop capital grid rendered in four columns, the 390 x 844 mobile viewport rendered it in two columns without overlap, the virtual-only/no-guarantee language remained readable, and Advanced Research Evidence stayed collapsed. The APD remained stopped throughout; no subscriptions, purchases, Decision Influence changes, or account mutations were initiated. The temporary viewport override and panel state were restored after inspection.

Gate: users can audit every virtual balance movement and every influence decision.

### Phase 8 - Controlled release

- Release V2 sandbox behind an internal feature flag.
- Run replay, long-duration soak, and Demo-account observation with live purchases disabled for sandbox.
- Enable research for a small cohort before enabling influence.
- Keep one-click rollback to the current APD path.

Implementation status (2026-08-29):

- Super Intelligence V2 is now release-controlled in the production APD host. The service starts fail-closed and preserves the prior unrestricted constructor behavior only for isolated library/test instances that do not opt into release control.
- The release policy is administered through three existing `app_settings` values: a master sandbox switch, a research cohort and a separate influence cohort. The initial research cohort is restricted to the authorized Demo identity `DOT92632356` plus the `VRTC1` test fixture. The influence cohort is empty and must remain empty until the explicit human-approval gate in Section 21 is satisfied.
- Cohort membership is evaluated by the same-origin `/api/apd-si-release` endpoint using the server's existing protected Supabase connection. The browser receives only normalized access booleans and never receives cohort lists. Service errors, invalid identities, rejected responses and network failures all fail closed.
- The APD refreshes release access every 30 seconds while mounted and immediately after an in-app admin setting change. Turning off the master switch detaches Super Intelligence workers and shared-stream listeners, cancels pending virtual arms, clears runtime-only signal/session state and returns the user to baseline APD without deleting retained research evidence.
- Research-only admission cannot enable Decision Influence, Auto Promotion or higher-risk influence even when older persisted toggles requested them. The visible controls are disabled and the status report reflects effective policy rather than persisted intent.
- APD lifecycle bookkeeping remains available while the gate is closed so enabling Learning during an already-live APD session reuses the APD-owned canonical stream instead of opening a duplicate subscription. Hydration, tick analysis, signal analysis, virtual research and influence remain gated by their effective modes.
- Deterministic soak evidence passed across 20 isolated markets and 1,200 ticks per market (24,000 delivered ticks): one subscription per market, no repeated subscription on scope refresh, no proposal request without a qualified signal, and zero remaining subscriptions/workers after rollback.
- Verification evidence: the server release-policy suite passed 4/4 tests; the focused release/client/lifecycle suites passed 19/19 tests; the complete APD folder suite passed 37/37 suites and 309/309 tests; the production build completed successfully; `git diff --check` is clean. Touched-file ESLint reports zero errors with only the repository's two pre-existing APD hook-dependency warnings. Jest still reports the known open-handle warning after all assertions complete and therefore runs with `--forceExit`.
- Production release evidence passed on deployment `981808f`: the protected endpoint admitted `DOT92632356` to sandbox/research with Decision Influence false, rejected an outside-cohort identity with every capability false, and returned no cohort list to the browser.
- Authenticated Demo observation ran from the APD Start control with Simulation enabled, Adaptive Market Intelligence and Super Intelligence learning, and Decision Influence, Auto Promotion, and higher-risk influence disabled by release policy. All 20 market rows reached the configured isolated 1,000-tick history and remained at `20 connected` across repeated samples without reconnect flicker, missing rows, browser errors, or warnings.
- The existing virtual research account remained visibly capital-halted at its retained 42.00 USD balance with zero reserved exposure and zero open virtual positions. The observation created no APD trade and did not reset, refill, or alter the retained research cycle.
- Both supported stop paths were exercised. Drawer Stop returned the APD to stopped; after collapsing the drawer overlay, the APD header Stop also returned immediately to stopped. Five seconds later the Live Markets projection remained at `0 connected` with zero rows, proving cleanup was not followed by a stale reconnect.
- Final regression evidence on the deployed tree passed 37/37 APD suites and 310/310 tests, including the compact money-management UI invariant. The component harness now awaits protected release-access initialization, so the complete APD suite exits normally without `--forceExit`, React async-update warnings, or an open-handle warning.

Phase 8 gate verdict: `GO` for the restricted research-only cohort and rollback path. The influence cohort remains empty. This verdict does not satisfy or bypass the explicit human approval required before enabling V2 Decision Influence.

Gate: all release criteria in Section 20 pass with documented evidence.

## 18. Validation Matrix

### Unit and property tests

- exhaustive digits 0-9 for valid Over barriers 0-8, valid Under barriers 1-9, Differs 0-9, Even, and Odd;
- proposal arithmetic with varied ask prices, payouts, currencies, and decimal precision;
- break-even and expected-value calculations;
- wallet conservation: `endingCash + reservedExposure` reconciles with all debits and credits;
- risk sizing through wins, losses, drawdowns, minimum stake, and insufficient funds;
- no automatic refill at the capital floor;
- policy isolation and resets;
- promotion rejection for negative expectancy despite high hit rate;
- demotion on drift and drawdown;
- schema migration and legacy evidence exclusion.

### Deterministic replay

- no look-ahead bias;
- identical input produces identical decisions;
- late quote excludes pre-activation ticks;
- stale/superseded signal cannot activate;
- same-epoch ticks resolve by market sequence;
- market A can never resolve market B's position;
- stopped/new run callbacks cannot alter current state;
- current live patterns outweigh historical calibration.

### Integration tests

- intelligence off: no observers, proposals, or behavior changes;
- learning on/influence off: research occurs, APD decisions unchanged;
- influence on: only current eligible signals can receive advice;
- Even/Odd off: no Even/Odd research or influence;
- incompatible markets: no proposal request;
- proposal rejection/staleness: reservation released, no scored result;
- quote scheduler respects rate and concurrency limits;
- 20 parallel markets retain isolated state and stable subscriptions;
- UI does not cause reconnects or arm/disarm loops.

### Soak and fault tests

- long-running 20-market session with both intelligence layers enabled;
- network interruption and controlled reconnect;
- delayed, duplicated, and out-of-order callbacks;
- persistence reload with no pending-state restoration;
- storage failure and malformed V1/V2 records;
- quote anomalies and circuit breaker activation;
- capital drawdown to defensive and halted states;
- repeated enable/disable without listener or timer leaks.

### Browser verification

- hard refresh into Demo account;
- start only from the APD Start button;
- confirm live markets remain visible and connected;
- confirm APD scans/arms/executes according to existing logic;
- confirm intelligence learning does not flicker APD state;
- confirm sandbox ledger and balance update without any Deriv buy;
- confirm APD Stop and drawer Stop are absolute;
- confirm navigation does not kill an intentionally running APD session;
- verify desktop and mobile layouts and drawer access.

## 19. Observability and Circuit Breakers

Required structured events include:

- `SI_RESEARCH_CANDIDATE_RANKED`;
- `SI_QUOTE_REQUESTED`, `SI_QUOTE_ACCEPTED`, `SI_QUOTE_REJECTED`;
- `SI_VIRTUAL_POSITION_OPENED`, `SI_VIRTUAL_POSITION_SETTLED`;
- `SI_CANDIDATE_EXCLUDED_STALE`;
- `SI_CAPITAL_DEFENSIVE`, `SI_CAPITAL_HALTED`, `SI_CYCLE_RESET`;
- `SI_EVIDENCE_UPDATED`;
- `SI_PROMOTION_READY`, `SI_PROMOTED`, `SI_DEMOTED`, `SI_RETIRED`;
- `SI_INFLUENCE_ACCEPTED`, `SI_INFLUENCE_REJECTED`;
- `SI_SESSION_CLEANUP`.

Circuit breakers stop new virtual exposure and decision influence when accounting, sequence, quote, storage, or model-version integrity is uncertain. The base APD continues according to its existing safe behavior unless its own controls require stopping.

## 20. Definition of Done

The goal is complete only when all of the following are proven:

1. With both intelligence layers disabled, APD behavior, timing, streams, execution, and UI match the frozen baseline.
2. Enabling learning does not create extra tick subscriptions, reconnects, render loops, or APD state races.
3. The sandbox makes zero purchase requests and cannot access demo or real funds.
4. Every virtual debit and credit uses exact current proposal values in the active account currency.
5. Virtual entry and settlement use the correct market, run, sequence, duration, barrier, and contract semantics.
6. Wallet-wide exposure, drawdown, and capital-halt controls cannot be bypassed by workers or recovery policies.
7. A high-win-rate but negative-expectancy strategy is rejected.
8. A promoted strategy has positive conservative expectancy, forward evidence, acceptable drawdown, and capital survival.
9. Auto-promotion uses the same strict gate as manual promotion.
10. Only the latest non-expired signal can be influenced, and it is consumed once.
11. Disabled contract families are never researched for influence or recommended.
12. Higher-risk Over 5-8 and Under 1-4 cannot influence without explicit user opt-in and elevated evidence; Over 9 and Under 0 are always invalid.
13. A depleted research account halts visibly and never silently refills.
14. Every virtual trade and promotion decision is auditable from proposal through settlement.
15. Replay, integration, soak, static, build, and browser gates have recorded evidence.
16. Production rollout has a tested rollback path and introduces no unrelated application changes.

## 21. Human Approval Gates

Explicit approval is required before:

- changing current live APD execution semantics;
- enabling V2 decision influence for users;
- changing initial virtual capital or risk ceilings;
- allowing any new contract family or high-risk barrier tier;
- accepting a new money-management policy for influence;
- resetting a capital-halted research cycle automatically;
- removing the V1 rollback path.

## 22. Change Procedure

Every future intelligence task must reference this document and state:

1. which invariant it affects;
2. which phase and gate it belongs to;
3. whether it changes APD, learning, research, influence, or only UI;
4. what exact evidence will prove it safe;
5. how it rolls back without touching unrelated flows.

If a request conflicts with an invariant, update this plan through an explicit reviewed decision before changing code.

## 23. Official Contract References

- Deriv proposal API: <https://developers.deriv.com/llms/proposal.md>
- Deriv available contracts API: <https://developers.deriv.com/llms/contracts-for.md>
- Deriv contract types: <https://developers.deriv.com/llms/contract-types.md>
- Deriv open-contract stream: <https://developers.deriv.com/llms/proposal-open-contract.md>
- Deriv documentation index: <https://developers.deriv.com/llms.txt>

These references define current external contract and proposal behavior. The implementation must still use the repository's established Deriv transport adapter so legacy/new API parameter naming is normalized in one place rather than changed blindly.

## 24. First Approved Implementation Slice

After this plan is reviewed, the smallest safe code slice is Phase 1 only:

1. introduce a versioned virtual proposal record containing exact ask price, payout, currency, spot, time, and contract terms;
2. remove hardcoded USD in favor of active account currency;
3. preserve proposal-only transport and prove no buy path is reachable;
4. add exhaustive contract-semantics and proposal-arithmetic tests;
5. do not alter promotion, influence, APD subscriptions, or live execution yet.

That slice establishes economic truth before any attempt to make Super Intelligence more active.

## 25. Digit Trend Context Slice (2026-08-30)

The approved Digit Trend slice is implemented as a read-only intelligence context and explicit historical research workflow:

- one bounded, versioned trend engine per existing APD market worker;
- no additional live socket, subscription, proposal, purchase, or settlement path;
- adaptive family-specific horizons using the existing user-configured history, with 1,000 ticks remaining the default;
- the freshest horizon is authoritative, while older horizons may confirm but never override current consolidation;
- a live-candidate admission gate that rejects insufficient, conflicted, low-confidence, and consolidating evidence while preserving the user-selected contract and barrier;
- current canonical trend snapshots delivered defensively to Adaptive Intelligence and Super Intelligence;
- sequential, cancellable 20,000-tick training stored as compact per-login evidence;
- exact internal state projected in the Live Markets `Trend Type` column;
- user-enabled family and barrier filtering retained as the authority boundary.

This slice does not approve production decision influence. Super Intelligence Learning and Research remain optional and release-controlled. Decision Influence, Auto Promotion, and higher-risk contract influence remain fail-closed until separate evidence and human approval satisfy sections 20 and 21.
