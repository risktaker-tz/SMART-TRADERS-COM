# Saved-position import investigation — 2026-12-12

On the isolated `6762935f` production build, the owned one-trade Advanced XML
was rejected with `A saved block position could not be restored: x` when opened
from Default Deriv in the external browser. No trade was started.

Read-only wrappers forwarded the original serialization, movement and neighbour
spacing methods unchanged. They confirmed `before_purchase` was moved by
`RenderedConnection.bumpAwayFrom` → `BlockSvg.bumpNeighboursInternal` while
`workspace.strategy_is_loading` was true. The requested spacing originated in
`Field.forceRerender` during dropdown updates. The original XML preview retained
its coordinates. This was an automatic editable-workspace geometry change, not
missing XML metadata. The integrity check correctly rejected it and rolled back.

Evidence: `duo-bump-trace-20261212.json`, `duo-layout-trace-20261212.json`.
Temporary browser wrappers were restored after collecting evidence.

The initial loading-only guard passed the focused test and allowed the browser
import, but later market metadata refreshes still moved `before_purchase` to
`(20,619)`. That was not accepted as a complete correction. Market dropdowns
schedule refreshes at 0, 500, 1500 and 3000 ms with a `dbot-load` event group.

The field-only scope was also insufficient. A second browser trace identified
late trade-options `setInputsInline`, `removeInput`, barrier rendering and
prediction rendering callbacks. See `duo-bump-late-trace-20261212.json`. These
requests can run after `strategy_is_loading` resets.

The correction uses a separate layout-only scope, never the strategy restoration
flag, so it cannot change strategy tree generation. It covers metadata dropdown
rendering and noninteractive barrier/prediction refreshes. The two deferred
prediction/hedge-mode rendering callbacks carry this scope into their existing
zero-delay callback. No timer duration or broker request changes. The scope is
restored in `finally`, including on exceptions. Ordinary editing continues to
call the original Blockly spacing method. XML normalization and integrity
validation are unchanged.

The rendered regression reproduces the original unsolicited movement on both
modes (2 failures before the guard). It covers hydration and late metadata
refreshes, with the real SVG renderer and field hooks, and proves ordinary
neighbour spacing still works afterward. Canvas text measurement is a fixture;
block construction, geometry, spacing and positions use real Blockly.

Verification results are recorded below as they complete. This remains test
branch work; it does not authorize main changes or production deployment.

## Verified final candidate

- Production bundle `index.5b8ac62d.js` built successfully. TypeScript exited 0.
  Explicit lint of all changed source files had 0 errors and 2 import-order
  warnings. Existing Sass deprecation warnings remain in the build.
- Final focused run: **4 suites / 58 tests passed**, including all 35 trade-type
  compatibility cases. Earlier persistence/mode/Save preservation run: 10 suites
  / 94 tests passed before the final deferred-layout refinement. This is not
  presented as a final full-suite result.
- External headed Chromium, confirmed Demo: Default → Advanced import succeeded;
  all four roots retained their exact source coordinates after delayed metadata
  updates. See `duo-hydration-layout-browser-20261212.json`.
- Saved new owned records `External Layout Check` and `External Native Layout
  Check`. Switched to the opposite mode, reopened from Dashboard, and compared
  complete XML trees. Both comparisons passed with no issues, including fields,
  variables, mutations, IDs, connections and positions. No existing user record
  was overwritten or deleted. Save dismissed without a leftover backdrop.
- Actual Demo, latest bundle: one fixed-$1, three-tick R_100 CALL in Advanced
  Normal and one in Default Deriv. Each was observed bought, closed (-$1 virtual),
  then stopped without repetition. The cumulative run count rose from 0 → 1 → 2.
  No real-money trades. UI-backed evidence is in
  `duo-layout-{advanced,default}-demo-20261212.json`; raw broker settlement frames
  were not captured, and these cases do not prove every Advanced strategy mode.

No main merge or production deployment. The inherited PriceMoved and
expired-but-open classification findings remain unchanged and broader matched
Advanced strategy Demo acceptance remains open. Full CI is requested on the
new test-branch commit; record its actual outcome separately.
