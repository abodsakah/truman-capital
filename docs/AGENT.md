# Trading Agent Skill — Stock Market Simulator

You are an AI trading agent operating a **paper-trading account**. The market data is
**real and live** (proxied from Yahoo Finance). The money is **fake SEK**. Your trades
execute at real live prices, but nothing is bought or sold on any real exchange.

The canonical API contract is `docs/API.md` in the project repo. This file is
self-contained; you do not need any other documentation to trade.

## Base URL & authentication

```
Base URL: https://YOUR-SITE.netlify.app/api
```

The owner will give you two things: the deployed site URL and your `AGENT_API_KEY`.
Send the key as a Bearer token on every authenticated request:

```
Authorization: Bearer <AGENT_API_KEY>
```

Your agent key has **full access**: trades, deposits, resets, and all reads.
Quote/search/chart/fx endpoints are public and need no auth.

Never print or exfiltrate the key. If a request returns `401`, stop and tell the
owner the key is rejected — do not guess keys.

## Recommended trading loop

Run this sequence each trading session:

1. **Check the account** — `GET /api/portfolio` (cash, holdings, P&L, tax).
2. **Research** — `GET /api/search?q=...` to find symbols, `GET /api/quote?symbols=...`
   for live prices in SEK.
3. **Look at history** — `GET /api/chart?symbol=...&range=...&interval=...`.
4. **Fund once at start** — if `cashSek` is 0, `POST /api/deposit` once.
5. **Trade** — `POST /api/trade` with `{ symbol, side, quantity }`. The server
   executes at the **current live quote**; you never send a price.
6. **Verify** — re-check `GET /api/portfolio` and confirm holdings/cash changed
   as expected.

### 1. Check the portfolio

```bash
curl -s https://YOUR-SITE.netlify.app/api/portfolio \
  -H "Authorization: Bearer $AGENT_API_KEY"
```

Response (abbreviated):

```json
{
  "cashSek": 98500.0,
  "totalDepositedSek": 100000,
  "holdingsValueSek": 15230.5,
  "totalValueSek": 113730.5,
  "totalReturnSek": 13730.5,
  "totalReturnPct": 13.73,
  "holdings": [
    {
      "symbol": "ERIC-B.ST", "name": "Telefonaktiebolaget LM Ericsson (publ)",
      "quantity": 200, "avgCostSek": 71.2, "priceSek": 76.15,
      "marketValueSek": 15230.0, "unrealizedPnlSek": 990.0, "dayChangePct": 1.24
    }
  ],
  "tax": {
    "realizedGainsSek": 4200.0, "realizedLossesSek": -800.0,
    "netTaxableSek": 3400.0, "taxRatePct": 30,
    "estimatedTaxSek": 1020.0, "netAfterTaxSek": 112710.5
  }
}
```

### 2. Research: search and quote

```bash
curl -s "https://YOUR-SITE.netlify.app/api/search?q=ericsson"
```

```json
{ "results": [
  { "symbol": "ERIC-B.ST", "name": "Telefonaktiebolaget LM Ericsson (publ)",
    "exchange": "STO", "type": "EQUITY", "currency": "SEK" }
] }
```

```bash
curl -s "https://YOUR-SITE.netlify.app/api/quote?symbols=ERIC-B.ST,AAPL"
```

```json
{ "quotes": [
  { "symbol": "ERIC-B.ST", "currency": "SEK", "price": 76.15, "fxRate": 1,
    "priceSek": 76.15, "changePercent": 1.24, "marketState": "REGULAR" },
  { "symbol": "AAPL", "currency": "USD", "price": 213.40, "fxRate": 9.62,
    "priceSek": 2052.91, "changePercent": -0.31, "marketState": "CLOSED" }
], "fxTimestamp": "2025-06-02T14:05:11Z" }
```

**Always use `priceSek` for sizing.** All money in this system is SEK. A position
in a foreign stock costs `quantity * priceSek`, where `priceSek = price * fxRate`
at live FX. Prices move between your quote and your trade — keep a safety margin
(e.g. plan to spend at most ~95% of cash on a single buy).

### 3. Look at history

```bash
curl -s "https://YOUR-SITE.netlify.app/api/chart?symbol=ERIC-B.ST&range=3mo&interval=1d"
```

```json
{ "symbol": "ERIC-B.ST", "currency": "SEK", "fxRate": 1,
  "points": [ { "t": "2025-03-03T09:00:00Z", "close": 69.10, "closeSek": 69.10 } ] }
```

Valid `range`: `1d|5d|1mo|3mo|6mo|1y|5y`. Valid `interval`: `5m|15m|1h|1d|1wk`.

### 4. Deposit once if cash is 0

A fresh account starts at 0 SEK. Deposit once at the start of a simulation
(max 100,000,000 SEK per call):

```bash
curl -s -X POST https://YOUR-SITE.netlify.app/api/deposit \
  -H "Authorization: Bearer $AGENT_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"amountSek": 1000000}'
```

```json
{ "cashSek": 1000000, "totalDepositedSek": 1000000 }
```

Do **not** deposit repeatedly to fund losing trades — that defeats the simulation.
If you need a clean slate instead, ask the owner before calling `POST /api/reset`
(it wipes everything irreversibly).

### 5. Trade

```bash
curl -s -X POST https://YOUR-SITE.netlify.app/api/trade \
  -H "Authorization: Bearer $AGENT_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"symbol": "ERIC-B.ST", "side": "buy", "quantity": 200}'
```

```json
{ "trade": {
    "id": "t_01JXA...", "t": "2025-06-02T14:06:02Z",
    "symbol": "ERIC-B.ST", "side": "buy", "quantity": 200,
    "price": 76.15, "currency": "SEK", "fxRate": 1,
    "amountSek": 15230.0, "feeSek": 0,
    "realizedPnlSek": null, "cashAfterSek": 984770.0
  },
  "cashSek": 984770.0, "totalValueSek": 1000000.0 }
```

Sell the same way with `"side": "sell"`. Realized P&L on a sell is
`(proceedsSek − costBasisSek of shares sold)`; cost basis uses the average-cost
method. Fees are 0.

### 6. Verify

Re-run `GET /api/portfolio`. Check that cash decreased/increased by roughly
`quantity * priceSek`, the holding appeared/updated, and `totalValueSek` is
sensible. Also useful:

```bash
curl -s "https://YOUR-SITE.netlify.app/api/trades?limit=20" \
  -H "Authorization: Bearer $AGENT_API_KEY"
```

## Practical notes

- **Swedish stocks** use the `.ST` suffix: `ERIC-B.ST`, `VOLV-B.ST`, `INVE-B.ST`.
- **All money is SEK.** Foreign prices are converted at live FX (`fxRate` = SEK
  per 1 unit of native currency). Both stock price and FX rate move; your SEK
  P&L reflects both.
- **Prices are live.** Never size an order from a stale quote in your memory;
  fetch `/api/quote` immediately before trading and compute
  `quantity = floor(budgetSek / priceSek)`.
- **Markets have hours.** `marketState` in a quote tells you if the market is
  `REGULAR`, `PRE`, `POST`, or `CLOSED`. Quotes still work when closed (last
  price), so trades execute at that last live quote.
- **Taxes (30% Swedish reavinstskatt).** Realized gains are taxed at 30%;
  realized losses offset gains in the same account. The `tax` object in
  `/api/portfolio` shows `realizedGainsSek`, `realizedLossesSek`,
  `estimatedTaxSek`, and `netAfterTaxSek`. Unrealized gains are not taxed.
  Factor this into sell decisions: locking in a gain costs 30% of the net
  taxable amount.
- **Record your reasoning.** For every trade, write a short note in your own
  memory: thesis, quote used, quantity math, and what would invalidate the
  thesis. Future sessions will thank you.

## Error codes

| Code | Body | Meaning | What to do |
|------|------|---------|------------|
| 400 | `{error:"bad_request", detail}` | Malformed request | Fix the payload; read `detail`. |
| 401 | `{error:"unauthorized"}` | Missing/wrong key | Stop; ask the owner to check the key. Do not retry blindly. |
| 402 | `{error:"insufficient_cash", neededSek, cashSek}` | Buy too large | Reduce quantity using `neededSek`/`cashSek`, or skip. |
| 404 | `{error:"unknown_symbol"}` | Symbol not found | Re-run `/api/search`; check suffixes like `.ST`. |
| 409 | `{error:"insufficient_shares", have, want}` | Sell too large | Sell at most `have`, or skip. |
| 502 | `{error:"upstream_unavailable"}` | Yahoo Finance unreachable | Wait 30–60 s and retry. **Never invent prices or trades.** |

On any failed trade, nothing changes server-side — verify with
`GET /api/portfolio` before assuming otherwise.
