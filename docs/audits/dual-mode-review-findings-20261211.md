# Review corrections — December 11

The December 10 full CI pass applies to `98048245`, before these additional
review corrections. It is not evidence that the current changed source passed
the entire regression suite. Main remains `adc0ea93`. No release is authorized.

## Complete autosave comparison

`scratch/dbot.js` used the legacy field/type-only `compareXml` signature to skip
autosaves. It ignored changes to coordinates, enabled/collapsed state, comments,
unused variables, mutations, connections and custom block data. Explicit forced
Save did not cure the draft/autosave gap.

The corrected path compares the complete Blockly XML DOMs with `isEqualNode`,
normalizing only the `is_dbot` format marker added by the existing persistence
adapter. Other consumers of the old helper are unchanged. Full field/text/graph
and layout data is compared; attribute order alone is immaterial. The workspace
DOM is not mutated during comparison.

The new real-Blockly regression exercises actual scheduling, flush, DBot save,
persistence adaptation and reopening. Before: eight failures and one unchanged
source control passed. After: four related suites / 35 tests passed, including a
second unchanged autosave after the adapter has stamped the format marker.

## Preserve stakes when limits arrive

Both trade-option definitions rewrote the numeric amount to the broker minimum
when asynchronous account limits arrived. Actual Blockly reproduction changed
configured 2.75 to 0.35 during hydration. The handlers now update their existing
limit metadata and label without replacing user input; template defaults and
money-management formulas are unchanged.

The new regression uses real Blockly fields/connections and production handlers,
not a stubbed `updateAmountLimits`. All eight both-mode cases failed before the
correction and passed after. Three related suites / 24 tests passed. Valid,
below-minimum, zero and edited-while-pending amounts are retained exactly;
preserving invalid input does not authorize a broker purchase.

## Retain source through restart-on-error

The existing interpreter restart replaces its private engine. The new immutable
run snapshot had only been attached to the initial engine, so replacement lost
provenance and the native interface mode. The corrected path transfers the same
snapshot immediately after the existing `init()`, before initialization/start.
It does not capture later editor changes or alter account/error/Stop sequencing.
The preexisting public interpreter reference behavior was not redesigned.

Before: both mode-identity cases failed; five error/Stop controls passed. After:
three suites / 12 tests passed, including account rejection, owned/unowned
contracts and native interface checks.

## Advanced trade-type warning

The Demo browser exposed `Unavailable: risefall` in Advanced's Trade Type block.
The starter XML still encoded the legacy Rise/Fall identifier, while the current
broker-backed dropdown uses `callput`. Fresh workspace initialization loads the
starter directly. The existing legacy conversion also read/wrote XML fields via
HTML-only `innerText`, so imported/saved legacy Rise/Fall selections were not
converted reliably. It now uses XML `textContent`; the starter uses `callput`.
No block connections, category definitions, broker availability filters,
validation safeguards, execution parameters or money-management rules changed.

Before correction, three cases failed: starter selection and both documented
legacy Rise/Fall names. Sixteen current identifiers remained unchanged. After
correction, three suites / 42 tests passed, covering all 16 configured identifiers
through compatibility conversion and real Blockly dropdown hydration/validation,
unavailable-selection rejection and existing starter money-management structure.
These are controlled fixtures; they do not prove live broker availability or
successful purchases for every contract on every market/account.

## Current verification state

- The three new test files pass explicit lint with `--no-ignore`, zero errors.
- The complete TypeScript check passed after these source changes.
- New test imports were formatted and use asynchronous fixture imports instead
  of forbidden CommonJS imports; the fresh full run covers those final edits.
- The full serial run ended with 196 suites / 2969 tests passing and one test
  timing out after 5000 ms in the preexisting zombie-socket settlement fixture.
  Its isolated rerun also timed out (67 other settlement tests passed). No test
  limit was relaxed and no settlement implementation was changed.
- That full run started before the trade-type compatibility correction. It is
  not a clean final gate for the newer source, even aside from the timeout.
- A separate production build including the trade-type correction passed. This
  is compilation evidence, not a release authorization or full acceptance pass.
- Explicit lint for the new trade-type fixture and compatibility file passed.
- Earlier targeted passes do not replace that full gate.
- The existing native README now records the stake-preservation adaptation;
  upstream source hashes and MIT attribution remain unchanged.

## Browser state and release boundary

The alternate browser initially returned an OAuth state mismatch after handoff.
A fresh Login in that same visible browser completed normally; no security
check or auth source was changed. Demo was selected through the account menu,
without resetting its balance. No Run action or real-money trade was performed.

The local host now serves the fresh build. A same-URL navigation initially kept
the old page; an explicit reload loaded `index.0b240fc6.js`, matching dist. The
browser helper then exited before the refreshed metadata finished loading, so
absence of a warning on that incomplete screen is not an acceptance result.
Save/reopen, both-mode, responsive,
restart/conflict and any bounded Demo checks remain to be completed on that build.

The latest instruction requires separate approval before deployment, promotion
or a production release. No merge, deployment or promotion has been performed.
