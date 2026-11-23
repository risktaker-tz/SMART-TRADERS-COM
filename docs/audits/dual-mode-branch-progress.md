# Dual-mode Builder — branch checkpoint

Status: work in progress; not approved for main or production.

The owner explicitly requested committing/pushing the current progress to this
working branch on 2026-11-23 while work continues, with main merged only after
all checks pass. That updates the original no-checkpoint rule for this branch
only. The release/merge acceptance gates remain in force.

Branch: `fix/builder-persistence-dual-mode`.
Protected main/base: `2968cc250ba9fe247122212fd61496a6dc0aa40c`.
Official reference: deriv-com/trading-bot-template at
`da24196175b5a11088d8b982dd4abe83a13a198c`; included MIT attribution and manifest.

## Changes in this checkpoint

- Lossless strategy serialization/hydration, stable IDs/revisions, awaited saves,
  last-valid backups, stale-write protection, and immutable run provenance.
- Dashboard/Save/name binding to the actual strategy instead of the newest row.
- Independent Advanced/Default drafts, undo/redo and metadata; one switch after
  Zoom Out; genuine isolated upstream starter, toolbox and 133 block generators.
- Untagged new basic XML imports follow the selected mode; explicit metadata is
  authoritative; saved legacy records retain Advanced semantics.
- Scoped stale metadata callbacks and non-destructive incompatible/corrupt loads.
- Mobile toolbar receives taps above the invisible Blockly flyout scrollbar.
- Atomic commit in the existing localForage IndexedDB store: expected container,
  backup and immutable run records commit together, including without Web Locks.
  No new database, schema, backend, dependency or trading strategy.

The persistence audit reproduced two final failures before correcting them:
both independent writers could report success while losing one record without
Web Locks; a failed strategy commit could leave a partial run snapshot. The
native transaction correction also preserves existing empty/corrupt run IDs.

## Evidence and scope

- Last full regression: 165 suites / 2,501 tests pass, no failures/skips, in
  1,643.338 seconds. This includes the mobile toolbar change but PRECEDES the
  atomic commit correction and its two new regressions.
- Last production build: pass in 1.27 minutes, also before the atomic correction.
- Atomic repository focused tests: 21 pass against a controlled storage model;
  before correction, two failures / 19 passes.
- Actual browser integration: 15 assertions pass using real IndexedDB and two
  independent repository instances/connections with Web Locks disabled in the
  isolated test fixture. Covers competing writers, rollback, immutable identities,
  repeated/late acknowledgements and explicit unsafe-driver rejection.
- Current scoped lint: 195 JS/TS paths, zero errors / 215 warnings. A fresh
  type-check is in progress; full build/regression must cover the newest code.
- Actual signed-in tests: separate named bots, correct mode reopening, full XML
  graph comparisons after reset/mode/resize/logout-login, Native edit/undo/redo,
  and mobile Save/Import cancellation. Rename retained five cards, no duplicate.
- Actual broker Demo: three settled trades in each mode, stopped manually;
  mode switching disabled during execution. Those runs predate the atomic change.
  No real-money trades were placed. Mock tests do not certify broker reliability.

Selected fixtures, comparison results, source inventory and transaction evidence
are included. Large historical logs, local server files, authentication/browser
captures and machine-specific configuration are intentionally excluded.
`atomic-repository-verification.json` summarizes the focused before/after logs;
raw logs remain local under the repository's existing ignore policy. The pinned
upstream modules retain source formatting, including existing trailing spaces;
those vendor whitespace warnings are not silently hidden by repository settings.

## Remaining release gates

- Fresh type-check/build/full regression for the atomic persistence boundary.
- Recheck full-app Save/Open and Demo start/stop using that boundary.
- Complete signed-in two-tab conflict recovery, browser-restart and remaining
  storage-failure/account/lifecycle acceptance.
- Earlier coordinate deltas are not fully explained. Controlled full-XML reset,
  responsive and reauthentication comparisons pass; no speculative layout fix.
  Temporary tracing was removed and its hook restored byte-for-byte.
- Final preservation matrix, source review, current-main comparison and release
  evidence before merging. Do not merge merely because a function exists.

Strategies retain the existing browser-local origin storage model. This is not
cross-device sync or a newly introduced authenticated strategy service. Unsafe
nontransactional storage drivers now fail clearly and retain the current editor.

The live Advanced builder and main deployment have not been changed by this
checkpoint. Trading Lab, auth/API handlers, charts, voice assets, existing money
management/hedging strategies and deployment configuration are outside its diff.
