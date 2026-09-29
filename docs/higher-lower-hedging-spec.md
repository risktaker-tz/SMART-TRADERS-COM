# Higher & Lower Hedging Tool — Full Specification

See the user's original message for the complete end-to-end specification.
This file serves as the implementation reference document.

## Key Points Summary

- New tool: "Higher & Lower Hedging Tool" placed after Over & Under Pro
- Two-leg hedge: Higher (CALL) + Lower (PUT) on same market, same duration (default 5 ticks)
- Default total stake: $1 (split $0.50/$0.50), martingale multiplier: 2
- 1-hour trend classification: UP / DOWN / CONSOLIDATION (cached, refreshed hourly)
- 1-minute candle alignment check against cached 1H direction
- Exclude consolidation markets from ranking/execution
- Proposal-driven barrier calculation: request live Higher + Lower proposals, validate hedge economics
- Auto execution targets the beginning of each new 1-minute candle
- Manual mode uses user's Start action as immediate trigger
- Hedge-level P/L controls money management (not individual legs)
- Combined P/L > 0 → reset to base stake; Combined P/L < 0 → apply martingale
- Duplicate execution prevention per candle boundary
- Partial execution safety (one leg succeeds, other fails)
- No artificial delays between legs
- User-editable barriers with proposal refresh
- Preserve all existing Trading Lab tools
