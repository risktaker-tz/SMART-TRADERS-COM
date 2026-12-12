# Duo Builder loading delay investigation

The user authorized investigating and correcting the observed delay on
2026-12-12. Work remains on `fix/builder-persistence-dual-mode`; no main change
or production deployment is authorized by this report.

## Confirmed cause and correction

Advanced's `trade_definition_entry_trigger` synchronizes the current rank
dropdown and hidden legacy order/index fields. The validators previously
scheduled their reciprocal updates before checking the migration flag. By the
time those callbacks executed, the flag had reset and each side scheduled the
other again, even when the selected entry mode was None.

Browser sampling collected 200 timer calls; all 80 sampled call stacks came
from this block's rank synchronization validator. A 100 ms timer probe in the
affected app page timed out, while a separate local control page in the same
external browser completed in 104/109 ms. A bounded real-Blockly fake-timer
regression reproduced two failures out of three original checks, with recurring
callbacks still pending after eight drain batches.

Three early validator guards now suppress reciprocal scheduling while the
existing migration flag is active. There are no changes to field values,
serialization, trading decisions, thresholds, money management, purchase or
settlement handlers, accounts, subscriptions, or the persistence integrity gate.
History identifies the original block implementation at `a730a283`; the new
preview-registry correction is not the origin of this validator cycle.

## Verified results

- Targeted regression: 3 suites / 49 tests passed, including four rank scheduling
  and saved XML cases, trade-option persistence, and trade-type compatibility.
- Source lint, explicit test lint (`--no-ignore`), TypeScript and production build
  exited 0. The explicit test lint initially caught test-only namespace
  assignments; those use the existing window test fixture now and lint passed.
- Corrected browser bundle: `index.4fd1005a.js`.
- In the authenticated external browser, both cross-mode previews/imports worked.
- On the corrected build, both saved audit bots reopened in their intended mode.
  Complete exported XML comparisons passed with no differences (all fields,
  variables, IDs, connections, mutations, comments, data and layout, excluding
  namespace declarations and formatting-only whitespace).
- After the correction, 100 ms probes completed in 139 ms after Advanced reopen
  and 134 ms after Default reopen. These are single responsiveness observations,
  not broker latency or a statistically controlled performance benchmark.
- Save left zero Save portals and zero backdrops in both checked modes.
- One bounded Default live Demo case (fixed virtual stake 1, R_100 CALL, three
  ticks, no repeat/restart) showed exactly one closed trade and stopped. The
  external session used broker-backed UI evidence; raw final websocket frames
  were not captured. Do not claim all-mode or all-contract broker reliability.
- No real-money purchase or balance reset was performed.

## Remaining blockers and limitations

The first complete regression attempt timed out inside unchanged Automation
tests and produced overlapping-act follow-on failures. The attempt was stopped
after preserving its log, only after verifying the exact owned Jest process.
External app tabs were closed with the Demo bot confirmed stopped. The isolated
Automation suite passed 116/124 tests and failed eight, beginning with another
five-second timeout in a different mounted case and overlapping-act follow-ons.
This remains unresolved, not a verified environment-only explanation. A fresh
complete serial gate is running without concurrent browser activity; see
`duo-rank-timer-clean-regression.log` and its JSON result when complete. No test
limits were increased and no Automation code was edited.

After resizing to 1440x900, importing the separate Advanced one-trade fixture
hit `A saved block position could not be restored: x`. The import was rejected;
the previous Default workspace remained. Toolbar and workspace mode briefly
disagreed during the failed switch/rollback. This is an additional unresolved
geometry/rollback finding; the integrity check has not been weakened and no
repair is included here. An Advanced live Demo case was not run from that
rejected import. The normal 1038x703 viewport was restored before closing the
temporary app tab.

Earlier PriceMoved and expired-but-open settlement findings remain unmodified.
Release acceptance is not complete.

Local evidence: `duo-rank-timer-{before,after,lint,test-lint,typecheck,build}.log`,
`duo-rank-timer-full-regression.log`, `duo-rank-timer-automation-isolated.log`,
`duo-external-{advanced,default}-compare.json`, and
`duo-external-default-demo-20261212.json`.

## Completed independent gate and baseline control

Commit `6762935fe3c020408ebc2438ebdd7083bc03df7c` is pushed to the test branch.
GitHub Actions run 127 (`48888361873`) completed successfully: TypeScript,
**201 suites / 3,015 tests**, and production build all passed. The test counts
were read from job `150348087584` logs, not inferred from a status badge.
https://github.com/risktaker-tz/SMART-TRADERS-COM/actions/runs/48888361873

A separate detached `a245cbff` baseline checkout, without the rank correction,
also reproduced the Windows Automation timeout/follow-on pattern (114 passed,
10 failed out of 124). This establishes that failure class also occurs before
the change; it does not establish the precise timing-harness cause. No Automation
logic or limits were changed to obtain the independent green CI result.

The saved-position/rollback finding and broader Advanced Demo acceptance remain
open. Successful CI does not replace those browser checks or authorize release.
