# Default Bot Custom Hedge Monitor

## Trading Lab reference

The default bot implementation borrows these proven Trading Lab patterns:

- Parse custom digit groups as comma/space-separated digits, remove duplicates, reject values outside `0-9`, and sort the result.
- Normalize saved condition data before evaluation so old saved strategies receive safe defaults.
- Discover contract-compatible markets before opening tick subscriptions.
- Give each market its own history buffer, confirmation state, subscription id, and last-tick key.
- Load bounded tick history before subscribing, ingest the subscription's initial tick, and then evaluate live ticks.
- Start subscriptions in bounded parallel batches and isolate one market's failure from the remaining markets.
- Tear down the live message listener and all server subscriptions on stop or reconfiguration.

## Default bot hardening

The default bot adds protections required by its synchronized hedge purchase flow:

- A signal candidate is consumed once and staged as an isolated purchase context. It no longer mutates the engine's primary symbol or tick cache.
- The selected symbol and that market's digit buffer are passed directly into every synchronized hedge leg.
- Ranked hedge barriers are resolved from the triggering market's buffer, not the original workspace market.
- A purchase-pending gate blocks duplicate first-signal purchases while synchronized requests are in flight.
- A consumed candidate is released after the purchase request finishes. If execution never starts, it expires and the scanner resumes instead of deadlocking.
- Monitor setup is retried after `Bot.start`, when API state, currency, trade options, and the `BEFORE_PURCHASE` gate are ready.
- One routed browser message listener dispatches ticks into per-market state, avoiding the Trading Lab pattern of one global listener per subscribed market.

## Condition contract

Custom IF conditions use one normalized shape from generated configuration through runtime evaluation:

```text
source, count, countMode, operator, value,
groupPreset, customGroup,
matchTarget, matchDigit, matchLookback, matchGroupSize,
percentage fields,
confirmation and landing fields
```

`within_group` uses `groupPreset: "custom"` and a canonical `customGroup` such as `0,1,2,3,4`. The existing `count` and `countMode` fields define how many trailing digits must belong to that group.

## Debug events

Browser debug output uses the `[PredictionHedgeAutoMarket]` prefix. Significant events include market compatibility, subscription success/failure, signal arming, purchase start/release, candidate expiry, and final monitor readiness. The journal remains concise and reports only status, selected signals, and actionable failures.
