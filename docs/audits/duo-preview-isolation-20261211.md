# Duo Builder Save and rendered-preview corrections

Branch: `fix/builder-persistence-dual-mode`; reviewed against `46c17446`.
Both repairs were explicitly approved. No main changes or production deployment.

## Confirmed defects and narrow corrections

- Save's desktop portal remained mounted while its exit transition was pending,
  leaving a backdrop over navigation. Save now unmounts its desktop modal when
  its open state becomes false. The shared Modal and mobile implementation are
  unchanged. The foreground original-build comparison was later blocked by
  initialization, so animation timing is not certified across browser hosts.
- Cross-mode rendered XML preview failed with `Invalid block definition for
  type: trade_definition_stake`. Blockly's WorkspaceSvg owns a separate
  `newBlock` factory; the previous adapter wrapped only Workspace. Both factories
  now use the existing workspace-local registry scope. Own-property markers
  prevent the SVG prototype from inheriting a marker and skipping installation.
  Construction errors restore the editor dictionary through the existing finally.

Product files: `save-modal.tsx` and `deriv-default/registry.js` only. No strategy,
trade parameters, market subscriptions, broker callbacks, risk, money management,
account eligibility, or stored-bot payload changes in these corrections.

## Verification

- Rendered reproduction before correction: 2 failures, both mode directions.
- Registry/loading verification after correction: 3 suites / 14 tests passed.
  Real rendered Blockly workspaces cover delayed blocks, shared type names,
  exception cleanup, and continued editor construction.
- Save/persistence/mode preservation check: 10 suites / 46 tests passed.
- Final complete serial Jest run: **200 suites / 3,011 tests passed**; no failed,
  pending, or excluded suites. Exit 0; runtime 624.486 seconds.
- TypeScript: exit 0. Scoped ESLint: exit 0, three existing warnings.
- Production build: exit 0; main bundle `index.d17f61f5.js`.

Detailed local logs: `duo-registry-svg-before.log`, `duo-registry-svg-after.log`,
`duo-save-preservation-regression.log`, `duo-preview-isolation-full-regression`
(`.log`/`.json`), and `duo-preview-isolation-{lint,typecheck,build}.log`.

## Remaining acceptance limitations

The earlier Save-guard build passed browser Save/Dashboard reopening in both
modes with complete exported XML comparisons. One bounded Default live Demo
purchase settled and stopped on that earlier build; this is not broker proof
for the subsequent registry correction or all Advanced modes/trade types.

The final inbuilt browser reached the local signed-out page, then its connection
closed during normal Login. Reconnection remained unavailable after the complete
test run. Fresh final-build browser cross-mode import/reopen and live Demo
acceptance remain pending. No new broker purchase was initiated in this repair.
Do not infer a product failure or broker parity from that connection failure.

Previously reported PriceMoved and expired-but-open settlement findings remain
unmodified and outside these repair approvals. No release acceptance is claimed.
