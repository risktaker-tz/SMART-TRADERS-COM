# Secure Copy Trading

Smart Traders copy trading uses Deriv's V2 Bulk Purchase API. The legacy browser-side `copy_start` and `copy_stop` token exchange is not used.

## User flow

1. A trader enables sharing and receives a non-secret trader code.
2. A copier enters that code, a separate Deriv Personal Access Token with trade permission for the active account, and a maximum copied stake.
3. The trader approves or rejects the request. The trader never sees the copier token.
4. Each accepted master purchase is offered once to the copy service. Only approved, enabled copiers whose account type, currency, and maximum stake match are included.
5. Either party can pause the relationship. The copier can revoke it, which erases the encrypted token material.

## Safety invariants

- Copier tokens are encrypted with AES-256-GCM before database storage and never returned by an API response.
- The authenticated Deriv account must match every trader or copier action.
- Demo accounts copy demo trades and real accounts copy real trades. Account currencies must match.
- A unique master transaction ID prevents duplicate fan-out.
- Unknown contract fields are stripped before forwarding to Deriv.
- Copier failures never delay, retry, or alter the trader's accepted trade.
- Copy trading performs no polling or background work while sharing is disabled.

## Deployment

Apply `supabase/migrations/023_secure_copy_trading.sql` with the service role. Configure these server-only Vercel variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `COPY_TRADING_ENCRYPTION_KEY`: 32 random bytes encoded as Base64, or 64 hexadecimal characters
- `APP_ID`

Never expose the service role or encryption key to the browser. Generate the encryption key with a cryptographically secure tool and retain it; replacing it makes existing copier authorizations unreadable and requires fresh consent.

Reference: [Deriv Bulk Purchase API](https://developers.deriv.com/docs/trading/bulk-purchase/).
