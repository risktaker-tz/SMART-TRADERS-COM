# Broader Duo Builder acceptance — 2026-12-12

**Release verdict: HOLD.** The established regression gate is green, but two
additional controlled safety probes fail on both candidate and baseline. No
production release or main change was made. This round changed audit fixtures
and evidence only; product source remains exactly `4cdb419a`.

## Candidate and baseline

- Candidate: `4cdb419ad02c49f4a869fb9dae1bf8e931904ab9`, branch
  `fix/builder-persistence-dual-mode`; served bundle `index.5b8ac62d.js`.
- Baseline: `e6e5dbc533f4c9efa7f9695578bd289fae498673`, isolated existing worktree.
- Pinned official Default reference remains `da24196175b5a11088d8b982dd4abe83a13a198c`.
- Candidate's established full CI: **202 suites / 3,022 tests**, TypeScript and
  production build passed (run `48937255696`). This does **not** mean the new
  standalone acceptance probes passed.
- Additional runtime selection: candidate **9 suites / 194 tests passed**;
  baseline **8 suites / 191 tests passed**. All 191 common case names, outcomes
  and assertion counts matched. Three candidate-only cases concern immutable
  contract-source metadata. See `duo-broad-runtime-comparison.json`.
- Purchase, strategy, hedge and timing decision modules are unchanged versus
  this baseline. Runtime source differences are interpreter snapshot ownership
  and OpenContract source metadata. That source comparison is supplemental to
  tests, not a universal behavior-equivalence claim.

## Actual broker Demo checks

External headed Chromium; visible Demo account verified before every Run.
Owned fixtures only, R_100, $1 virtual per contract, three ticks, no repeat block,
no recovery, no automatic market switching. No account reset or real-money trade.

| Mode | Observed result |
| --- | --- |
| Advanced Normal | Previous same-build bounded case: one purchase, closed, stopped. |
| Advanced Hedging | Two configured CALL/PUT legs bought; both settled, then stopped. Total run count increased by exactly two. |
| Synchronized Entry | Custom 5-second timing setting; one purchase, settled, stopped. |
| Strategy Builder | Saved digit-range condition with one action; one purchase, settled, stopped. |
| Advanced Synchronized Entry | Custom 5-second timing plus the saved path; one purchase, settled, stopped. |
| Default Deriv | Previous same-build bounded case: one purchase, settled, stopped. |

New Demo evidence: `duo-broad-{hedging,synchronized,strategy_builder,advanced_synchronized}-demo.json`.
Normal/Default evidence: `duo-layout-{advanced,default}-demo-20261212.json`.
The broader round added five contracts (two hedge legs and three single trades).
The pre-refresh cumulative count moved from 2 to 7, with no repeated purchases.
These are UI-backed broker-connected observations; raw settlement WebSocket
frames were not captured. They are smoke cases, not proof of every contract,
strategy, recovery setting or comparable broker/network execution timing.

## Persistence, isolation and STOP

- Saved a new owned `Broad Advanced Sync Check` record. Full page refresh restored
  its complete XML exactly. Switching to Default and returning also retained it
  exactly. Comparisons include IDs, fields, variables, mutations, connections and
  positions, excluding only XML namespace/formatting whitespace.
- Default's existing owned draft had an exact match under the same canonical
  comparison after an Advanced round-trip. The earlier two-mode Dashboard
  Save/reopen comparisons remain applicable to the same product build.
- Negative Strategy Builder case: last digit strictly **over 9** (valid field
  value, mathematically unmet condition). It stayed running/waiting with **zero
  purchases**. Mode switching was disabled while running. Manual STOP returned
  to stopped, re-enabled switching, and later callbacks still produced zero
  purchases. See `duo-broad-negative-{before,after}-stop.json`.
- Imports, reopening and mode changes did not autostart trading.
- Browser helper intermittently reported connection/interactability timeouts.
  Fresh DOM checks were used to confirm the actual loaded mode before any Run;
  no stale command was treated as execution proof. A 100 ms page timer probe
  completed in 156.7 ms; this one probe is not a performance benchmark.
- Real-account navigation was not completed: a menu target became noninteractable.
  The active account remained Demo. This is not sufficient evidence of a product
  switching defect or of successful Real-account acceptance. No Run was issued
  during account-menu checks.
- Cleanup: restored 1038x703 viewport, removed the temporary probe variable,
  reopened the owned bounded Advanced Normal record, confirmed Demo, stopped,
  and no modal. No user saved bot was overwritten or deleted.

## Failed additional safety probes — approval required before runtime repairs

`duo-runtime-safety.audit.js` contains explicit desired-safety assertions. Run it
separately with the normal project Jest environment:

```text
node node_modules/jest/bin/jest.js --runInBand --coverage=false --testMatch **/docs/audits/duo-runtime-safety.audit.js --runTestsByPath docs/audits/duo-runtime-safety.audit.js
```

Both assertions fail on **candidate and baseline**, proving these cases are
inherited, not newly introduced by the layout/loading repair. They are not part
of the earlier 3,022-test result. They must not be described as passing merely
because the established CI job is green.

1. **Recovery callback initialization:** with streamed proposals already ready,
   the production retry callback calls `tryRevert()` before assigning
   `unsubscribe`. The controlled PriceMoved delivery throws
   `unsubscribe is not a function` in the transpiled test. The recovery helper is
   mocked solely to deliver the error; the callback and purchase routing are
   production code. No broker call is made. Location:
   `services/tradeEngine/trade/Purchase.js:2529–2533`.
2. **Expired versus settled:** `setContractFlags` receives
   `{is_expired:1,is_sold:0,status:'open',sell_price:null}`. It correctly marks
   expired, but incorrectly sets `isSold=true`. The desired assertion is false.
   Location: `services/tradeEngine/trade/OpenContract.js:357` (and inspect the
   related settlement predicates before proposing a repair). This synthetic
   payload was not observed in these Demo runs; no live incident is claimed.

Deriv's [integration guidance](https://developers.deriv.com/docs/best-practices/)
directs clients to track contract subscriptions and use `is_sold` for completion.
Its [API comparison](https://developers.deriv.com/comparison/proposal-open-contract/)
also documents nullable `sell_price`. Provider/version applicability still needs
careful handling; do not introduce guessed fallback settlement semantics.

## Remaining release requirements

Obtain approval for the two inherited runtime repairs before changing trading
code, reproduce the red probes as normal regressions for the repair, then rerun
both failure cases, existing execution/money-management tests, full CI and
bounded Demo checks. Complete the remaining field/touch, multi-tab conflict
recovery, reconnect and account-switch acceptance; this round does not certify
those unperformed cases. Production promotion remains a separate decision.
