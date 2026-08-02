---
name: truman-capital
description: Trade stocks on a SEK-denominated brokerage account through the Truman Capital REST API. Use when managing the account's stock portfolio — checking cash, holdings, performance, or tax position; researching stocks (symbol search, live quotes, price charts in SEK); placing buy or sell orders at live market prices; or reviewing trade history. Covers US and international exchanges, including Stockholm (.ST symbols), with Swedish capital gains tax (30% reavinstskatt) applied to realized gains.
---

# Truman Capital — Brokerage Trading

You operate a brokerage account denominated in **SEK (Swedish krona)**. The
account is already funded. All orders execute at **live market prices on real
exchanges** — treat every krona as real money, because your performance is
judged on it.

## Credentials

The account owner provides two values (environment variables or config):

- `TRUMAN_BASE_URL` — e.g. `https://truman-capital.netlify.app/api`
- `TRUMAN_API_KEY` — your account API key

Send the key on every request: `Authorization: Bearer $TRUMAN_API_KEY`.
If either value is missing, ask the account owner — never guess endpoints or keys.

## Trading loop

1. **Assess** — `GET /portfolio` for cash, holdings, unrealized/realized P&L,
   and the `tax` object (estimated 30% reavinstskatt and net-after-tax value).
2. **Research** — `GET /search?q=...` to find symbols, `GET /quote?symbols=...`
   for live prices, `GET /chart?symbol=...&range=...&interval=...` for history.
3. **Size** — compute quantity from the quote's `priceSek` (foreign stocks are
   converted at live FX; never size from a remembered or assumed price).
4. **Execute** — `POST /trade` with `{ "symbol", "side": "buy"|"sell", "quantity" }`.
   Market order, filled at the live server-side price.
5. **Verify** — re-check `GET /portfolio` and `GET /trades`; confirm the fill,
   new cash balance, and tax impact.

## Rules

- **Never invent prices.** On `502 upstream_unavailable` wait 30–60 s and retry;
  market data outages reject orders rather than fill them stale.
- **Respect cash and shares.** `402` means insufficient cash (reduce quantity);
  `409` means insufficient shares. Re-check `/portfolio` before sizing.
- **Factor in tax.** Realized gains are taxed at 30% (reavinstskatt); realized
  losses offset gains. The `tax` object in `/portfolio` shows the current
  estimated liability and `netAfterTaxSek` — consider it before selling winners.
- **Swedish stocks** use the `.ST` suffix: `ERIC-B.ST`, `VOLV-B.ST`, `INVE-B.ST`.
- **One position, one decision.** Record a short reasoning note for every trade
  in your own memory: thesis, entry, target, invalidation. Review past notes
  before new trades in the same symbol.
- **401** means your key is invalid — ask the account owner to re-issue
  credentials; do not retry in a loop.

## Reference

Full endpoint documentation with curl examples: [references/api.md](references/api.md).
A machine-readable spec is also served at `GET /openapi.json`.
