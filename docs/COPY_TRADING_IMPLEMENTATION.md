# Secure Copy Trading

Smart Traders copy trading uses Deriv's V2 Bulk Purchase API. The legacy browser-side `copy_start` and `copy_stop` token exchange is not used.

## User flow

1. A trader enables sharing and receives a non-secret trader code.
2. A copier creates a separate Deriv Personal Access Token with trade permission and gives it privately to the trader.
3. The trader registers that token in Share My Trades. The server validates every Options account associated with the token and stores only AES-256-GCM encrypted token material in the trader's protected credential registry.
4. The copier enters only the trader code while signed in to the same Deriv account. The server links the request to the matching credential already registered by that trader.
5. The trader approves or rejects the linked request. Tokens are never returned by an API response or displayed after registration.
6. Each accepted master purchase is offered once to the copy service. Only approved, enabled copiers with an active linked credential whose account type and currency match are included.
7. Either party can revoke access. Revocation stops the relationship and deletes the encrypted credential.

## Safety invariants

- Copier tokens are accepted only in the trader's registration form, encrypted with AES-256-GCM before database storage, cleared from the form immediately, and never returned by an API response.
- Copy requests contain only the trader code and are rejected unless the signed-in copier account matches a trader-registered credential.
- The authenticated Deriv account must match every trader or copier action.
- Demo accounts copy demo trades and real accounts copy real trades. Account currencies must match.
- A unique master transaction ID prevents duplicate fan-out.
- Unknown contract fields are stripped before forwarding to Deriv.
- Copier failures never delay, retry, or alter the trader's accepted trade.
- Copy trading performs no polling or background work while sharing is disabled.

## Deployment

Apply the copy-trading migrations through `026_remove_subscription_token_material.sql`. Configure these server-only Vercel variables:

- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `COPY_TRADING_ENCRYPTION_KEY`: 32 random bytes encoded as Base64, or 64 hexadecimal characters
- `APP_ID`

Never expose the service role or encryption key to the browser. Generate the encryption key with a cryptographically secure tool and retain it; replacing it makes existing copier authorizations unreadable and requires fresh consent.

Reference: [Deriv Bulk Purchase API](https://developers.deriv.com/docs/trading/bulk-purchase/).
