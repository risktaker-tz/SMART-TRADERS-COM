# Isolated official Deriv definitions

Read-only source: `deriv-com/trading-bot-template` at
`da24196175b5a11088d8b982dd4abe83a13a198c`, MIT copyright 2024 deriv.com.
The license is included in `LICENSE`. `source-manifest.json` records the upstream
paths, SHA-256 hashes and actual registered block/generator types.

Only the 129 block modules reached by the pinned upstream registration index are
included. Other example/obsolete files in that repository are not silently added.
The original bodies are wrapped in deferred registration functions; relative
imports point to the existing application's compatible shared Blockly/runtime
helpers. The upstream localized-error helper and its sanitizer are included
locally because this application does not provide those modules.

`starter.xml` is the genuine scratch initialization workspace, not a quick-strategy
example. `toolbox-items.tsx` is the pinned upstream toolbox, retaining its full
taxonomy. No upstream application shell, auth IDs, domains or branding is copied.

Registration builds a separate dictionary and restores the Advanced dictionary
in a `finally` block. Applying either dictionary requires an empty workspace.
The mode controller must independently preserve drafts and undo/redo, block
switching during execution, and restore the prior registry on load failure.
This package alone does not implement or certify that controller or live trading.

Compatibility adapters also keep preview market selections from changing the
active editor's market. Native notification generators call `Bot.console()`;
the existing engine exposes that provider as a property instead. The interpreter
adapter supplies the callable provider only for Default Deriv runs and retains
the existing global `console.log` binding and Advanced interface unchanged.
These adaptations are covered by headless tests, not live broker certification.

Trade-option compatibility guards preserve configured duration, prediction and
stake during asynchronous metadata updates. Stake/payout limits refresh their
validation metadata and label without replacing an existing amount, including
one that needs user correction. Fresh template defaults remain in the template;
broker validation and money-management formulas are unchanged.
