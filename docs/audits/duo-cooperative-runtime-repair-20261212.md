# Duo Builder cooperative runtime repair — 2026-12-12

Release status: scoped repair verified on `fix/builder-persistence-dual-mode`,
product commit `3b5ac6973a2bbc5e87d7ab1d441678171e73e162`.
No main change or production deployment is authorized by this report.

## Confirmed defects and limited corrections

1. `Purchase.js`: recovery attempted to unsubscribe before its subscription
   existed when proposals were already ready. Subscribe before the first check.
2. `OpenContract.js`: an expired, still-open contract with a provisional sell
   price was treated as settled. Require broker-confirmed sold state. Keep the
   detached-contract stream alive until that confirmation as well.
3. `index.js`: accumulator condition history likewise treated expiry alone as
   a completed result. Require confirmed settlement; preserve result formulas.
4. `Ticks.js`: a previously waiting synchronized market left the global waiting
   flag set when an accepted auto-market or recovery entry took an early return.
   Clear that flag only when the existing entry gate actually returns true.
5. `OpenContract.js`: newer broker responses identify the market with
   `underlying_symbol`. The runtime read only `underlying` and could apply the
   scanner-selected contract's result to the workspace market. Normalize the
   broker-provided field at contract reception, retaining legacy compatibility.
   This changes neither market selection nor recovery calculations.

Deriv documents the symbol-field change here:
https://developers.deriv.com/comparison/proposal-open-contract/

## Reproduction evidence

- Original safety probes: two inherited failures, also reproduced on baseline.
- New standard safety suite: six failures before settlement/subscription fixes.
- Synchronized wait regression: two failures before the accepted-entry fix.
- Expanded real-engine settlement test: 16 newer-format cases failed while all
  76 other cases passed before symbol normalization. The traded and workspace
  markets deliberately differ; legacy/new responses cover all control settings.
  See local `duo-symbol-field-reproduction-scoped.log`.
- Live Demo, initial repaired build `index.c1e0e04c.js`: the bounded two-trade
  fixture still stalled after one settled trade. Manual STOP was issued. Runtime
  logs and journal showed scanner market `1HZ10V` but recovery on `R_100`.
  This failed replay is retained, not represented as a successful acceptance.
- Full saved XML before/after refresh matched, including graph, settings,
  variables, mutations, IDs and layout. Only namespace/formatting whitespace is
  excluded. See `duo-controls-saved-comparison.json`.

## Scope and limitations

Only four runtime files and focused regressions change. Strategy algorithms,
money-management formulas, UI, Default Deriv source, configuration values and
subscription architecture remain unchanged. Existing unrelated working files
are excluded from the checkpoint.

Live validation uses an explicitly confirmed Demo account, owned bounded fixtures,
fixed virtual stake 1, and no account reset. Mock tests do not establish live
broker reliability or every supported contract's behavior. Real-account live
trades are prohibited; implementation remains available to eligible account types.

## Final verification

- Focused regression: **13 suites / 271 tests passed**. Includes the four
  conditional modes, all eight control combinations, actual engine settlement,
  legacy/new broker market identifiers, duplicate results, negative conditions,
  recovery and manual stop. See `duo-cooperative-final-regression.json`.
- Full GitHub CI, attempt 2: **203 suites / 3,100 tests passed**, TypeScript and
  production build passed. Run `48965245025`, job `150605805981`:
  https://github.com/risktaker-tz/SMART-TRADERS-COM/actions/runs/48965245025
- Attempt 1: 202 suites passed; the existing DTA timing measurement failed its
  unchanged consistency limit (166 ms spread versus 60 ms maximum). The entire
  verification job was retried without changing source, thresholds or assertions.
  Attempt 2 measured 1200–1202 ms, average 1201 ms, within that original limit.
  This is an unrelated zero-RTT timing harness, not measured broker latency.
- Local production build passed (3.10 minutes under local machine load).
  Served candidate bundle: `index.c6cc31fa.js`.
- Forced lint comparison found identical baseline/candidate diagnostics for
  all four changed runtime files. There are existing unused-variable errors
  (four each in Purchase, Ticks and index) and import warnings. Strict forced
  lint is therefore not claimed green. No unrelated lint cleanup was made.

## Broker-connected Demo replay on the final bundle

All runs used the positively verified Demo account. Counts below are cumulative
within the final-build page; no statistics/account reset was used.

| Check | Observed result |
| --- | --- |
| Advanced Synchronized, all three controls enabled | Bounded two-trade fixture: one loss settled, the next trade executed automatically and won, then the fixture naturally stopped at two. Total count 0 → 2. |
| Same controls, impossible digit >9 | Running/waiting with no purchase; manual STOP worked; total stayed 2, including after STOP. |
| Advanced Normal, controls disabled | One purchase settled and naturally stopped. Total 2 → 3. |
| Advanced custom hedge | CALL and PUT legs settled, then naturally stopped. Total 3 → 5. |
| Default Deriv | One purchase settled and naturally stopped. Total 5 → 6. |

Evidence: `duo-controls-loop-repaired-demo.json`,
`duo-controls-negative-final-{running,stopped}.json`,
`duo-{normal,hedge,default}-repaired-demo.json`, and
`duo-repaired-demo-transactions.json`. These observations supersede the failed
pre-symbol-fix continuation replay for this bounded scenario.

Advanced saved XML matched after refresh and Dashboard reopening. A final
controlled reload, waiting for initialization to finish, also matched exactly
(`duo-controls-final-reload-comparison.json`). Default Save
dismissed its dialog and Dashboard reopening matched its complete XML exactly;
see `duo-controls-{saved,dashboard}-comparison.json` and
`duo-default-final-comparison.json`. Import, Save and reopening did not autostart.

Final browser state: Demo, stopped, no open fixture contracts, no modal or
temporary debug flag; viewport restored to 1038×703. No real-money trades.

## Remaining limits and preservation

This is not exhaustive live validation of every contract type, all strategies,
all recovery outcomes, reconnect/account switching, or unsaved-draft startup
ordering. An early reload observation showed the starter workspace; the final
controlled reload restored the saved Advanced record exactly after initialization.
This does not certify every unsaved-draft startup scenario. Earlier
all-mode smoke results remain historical evidence, not new final-build tests.
No comparable broker/network latency benchmark was performed.

Remote main remained `adc0ea93d40aa67f85dcc44b1590750275608694`. No main commit,
production deployment, catalog change, or unrelated project change occurred.
The existing locally modified branch-progress and changed-files documents were
left untouched. Production release requires the separately agreed decision.
