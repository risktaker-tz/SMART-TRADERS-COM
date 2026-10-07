# Secure Copy Trading

Smart Traders copy trading uses Deriv's V2 Bulk Purchase API. The legacy browser-side `copy_start` and `copy_stop` token exchange is not used.

## Replication pipeline

1. **Trigger** — every accepted purchase in the Trading Lab notifies the copy trading service. `purchaseDigitContract` and `purchaseDigitContractsBatch` (`src/pages/digit-trading-lab/digit-trading-engine.ts`) fire a fire-and-forget `notifyCopyTradingPurchase` right after the buy is accepted, passing the exact accepted proposal shape (amount, basis, contract_type, currency, duration, barrier, selected_tick, multiplier extras, …) and the buy transaction id (falling back to the contract id). The binary-bot purchase path (`Purchase.js`) notifies the same way. Mirroring can never slow down, block, or fail a purchase.
2. **Gate** — the client dispatches `action: execute` only while the trader's sharing marker is on. The marker is seeded across browser sessions from persistent storage, so the FIRST trade of a session dispatches immediately instead of waiting on an overview round trip; a cached off marker is still re-checked at most once every 15 s, so re-enabling sharing (even from another device) starts mirroring without a page reload, while fast tick trading never spams the overview endpoint. The server re-validates sharing, deduplicates the source transaction id, and selects only approved, enabled subscriptions whose account type matches the trader's active account (demo→demo, real→real, never a mix) and whose currency matches the contract currency. Execute/resume dispatches are sent with `keepalive`, so closing or navigating the tab right after a purchase can never silently drop the fan-out.
3. **Fan-out** — the server loads the whole credential snapshot (one query per execution, one consistent audience) and the first subscriptions page IN PARALLEL with the idempotency insert, then calls Deriv's official `POST /trading/v1/options/contracts/bulk-purchase/{real|demo}` with `Deriv-App-ID` plus per-account trade-scoped PATs in the body (never a Bearer token), exactly as documented at developers.deriv.com. The function region is co-located with the database (`fra1` next to Supabase `eu-central-1`). Per-account results (contract ids or errors) are recorded in `copy_trading_executions`.
4. **Proof** — the trader tab shows the recent replication attempts (last 15) with their copy result: Copied / Partially copied / Copy failed / No matching copy account / Sharing was paused — so replication is verifiable at a glance.

## Uniform execution window

Every copy is the same contract purchased through the same official bulk-purchase request: identical contract type, symbol, barrier, stake, duration, currency and every other parameter — copied verbatim from the provider's accepted buy, never recomputed. Each copier receives their own contract (Deriv has no contract sharing), so entry/exit spots match the provider's whenever the bulk purchase lands inside the same tick window as the provider's purchase. The whole application path is therefore optimised for minimum latency: keepalive dispatch, no pre-dispatch overview wait, the trader profile loaded IN PARALLEL with Deriv authorization on the execute path (one fewer sequential database round trip in front of the first bulk purchase), parallel audience load beside the idempotency insert, one credential snapshot per execution, and an EU-co-located function. The journal (migration 027) records each copier's REAL contract and buy price from Deriv's response — account-level differences are preserved as-is and never fabricated.

Every completed execution records honest stage timings in `result_summary.timings` (`auth_profile_ms`, `insert_audience_ms`, `first_bulk_ms`, `fanout_ms`), so the trader-entry → copier-entry window is permanently provable from live data instead of assumed; the values are measurements only and are never used to alter, retry, or re-price a copy.

## User flow

1. A trader enables sharing and receives a dynamically generated, non-secret trader code. The code is masked behind a Show/Hide control and can be changed (custom code or auto-generated) at any time — the previous code stops working for new copiers immediately, while existing copy relationships are unaffected.
2. A copier creates a separate Deriv Personal Access Token with trade permission and gives it privately to the trader, **or** adds the trader themselves from the Copy Traders tab: the copier enters the trader's code plus their own trade-enabled token, and the server authorizes copying only after the trader code validates against an existing profile. The copier token is required by Deriv itself — copied trades are placed into the copier's account with the copier's own trade token through the bulk-purchase API — and it is never visible to anyone, not even the trader.
3. When a copier token is registered (trader-side paste or copier-side join), the server validates every Options account associated with the token and then proves tradability of each (token, account) pair through the official OTP endpoint — the same permission bulk-purchase needs. Accounts the token provably cannot trade (400/401/403) are dropped, so a token created on the demo account can never hold a real-account credential and re-joining with a second token can never overwrite a working credential. Transient probe failures never block registration. Only AES-256-GCM encrypted token material is stored in the protected credential registry.
4. Joining by trader code re-authorizes (and revives) an existing relationship for the same trader/copier pair instead of leaving stale state behind, so re-adding a trader after a removal always works.
5. Tokens are never returned by an API response or displayed after registration. Each copy account and trader relationship is independent — pausing, changing, or removing one never affects another.
6. The trader sees each copy account numbered (`Copy account #1`, `#2`, …) with a stable short identifier derived from its database id, plus the account balance when the supplied token permits the balance read (the Deriv accounts endpoint requires the trade scope). If the permission is unavailable, the balance shows a clear unavailable state and Copy Trading keeps working.
7. Each accepted master purchase is offered once to the copy service. Only approved, enabled copiers with an active linked credential whose account type and currency match are included. The copier also sees when the trader has paused sharing.
8. Either party can pause or remove a connection. Removal fully deletes the relationship rows and the encrypted credential — revoked entries never linger in the active Copy Trading UI, and any legacy revoked rows are filtered out of the overview.

## Safety invariants

- Copier tokens are accepted only in the trader's registration form or the copier's join-by-code form, encrypted with AES-256-GCM before database storage, cleared from the form immediately, and never returned by an API response.
- Balance lookups decrypt tokens server-side only and return balance metadata exclusively — never token material.
- The authenticated Deriv account must match every trader or copier action, and every mutation is scoped to one credential or relationship id.
- Demo accounts copy demo trades and real accounts copy real trades. Account currencies must match.
- **Uniform execution, no retries.** One `execute` dispatch per accepted trade; the server drains the whole copy audience inside that single invocation through the official bulk-purchase endpoint. The browser never loops or re-fires — a client-driven retry can only risk duplicated purchases. The only re-issue that exists is a single bounded 429 Retry-After honour, which by definition was rejected BEFORE executing anything and therefore cannot double-purchase; every other failure is terminal for that page.
- **Keyset pagination.** The fan-out pages eligible copiers by `copier_loginid` strictly greater than the last processed loginid (persisted as `last_copier_loginid` in the execution summary) — never a numeric offset. Copiers joining or leaving mid-fan-out can shift an offset window and make the same page re-purchase or skip accounts; a keyset position is stable by construction, so a budget-tail resume (`resume_execution_id`) continues at the exact same position and never re-purchases. Executions created before keyset positioning carry no position key and are closed as `legacy_execution_not_resumable` instead of ever risking duplication.
- **No duplicate bulk pairs.** The official bulk endpoint honours duplicate (account_id, token) pairs as repeated purchases, so the accounts list is deduplicated per request by construction.
- A unique (trader, source transaction) master transaction ID prevents duplicate fan-out: an accidental re-fire of the same trade is a harmless `duplicate` no-op.
- **Parameter fidelity.** The parameter whitelist carries every field documented for the official buy `parameters` object (including `growth_rate` and `payout_per_point`), so a copied contract is the provider's accepted trade for every contract family — a dropped field would silently create a different contract on the copier's account. Unknown fields are still stripped; the bulk endpoint validates upstream.
- **Honest journaling.** Per-account journal rows record exactly what Deriv returned (per-account contract/transaction ids or the precise error). If the journal cannot be written (e.g. migration 027 not yet applied), the execution summary counts `journal_write_failed` — nothing is invented or fabricated to look uniform. Journal reads degrade to an explicit `unavailable: true` state (HTTP 200) while the schema update is pending instead of erroring.
- Copier failures never delay, retry, or alter the trader's accepted trade.
- Copy trading performs no polling or background work while sharing is disabled.

## Deployment

Apply the copy-trading migrations through `027_copy_trading_activity_journal.sql` (the activity journal table, the `journal_synced_at` / `copier_trader_name` columns, and the journal summary RPC are required — replication results and the trader-name label cannot be recorded without them). Until it is applied, replication itself keeps working end-to-end; the journal actions report `unavailable: true` and the journal view shows a pending-schema notice instead of errors. Configure these server-only Vercel variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `COPY_TRADING_ENCRYPTION_KEY`: 32 random bytes encoded as Base64, or 64 hexadecimal characters
- `APP_ID`

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` fall back to the project defaults baked into the API route (mirroring the browser client defaults), so copy trading keeps working before the dashboard variables are configured; explicit environment values always take precedence.

Never expose the service role or encryption key to the browser. Generate the encryption key with a cryptographically secure tool and retain it; replacing it makes existing copier authorizations unreadable and requires fresh consent.

Reference: [Deriv Bulk Purchase API](https://developers.deriv.com/docs/trading/bulk-purchase/).
