# Truman Capital API — Reference

All paths are relative to `TRUMAN_BASE_URL` (e.g. `https://truman-capital.netlify.app/api`).
Account endpoints require `Authorization: Bearer $TRUMAN_API_KEY`.
Market-data endpoints (`/search`, `/quote`, `/chart`, `/fx`, `/health`,
`/openapi.json`) are public. All money values are SEK numbers; native prices
carry a `currency` field. A machine-readable spec: `GET /openapi.json`.

## Contents

- [Account state](#account-state) — portfolio, trades, performance
- [Market data](#market-data) — search, quote, chart, fx
- [Trading](#trading) — place orders
- [Error codes](#error-codes)
- [Practical notes](#practical-notes)

## Account state

### GET /portfolio

Cash, holdings, P&L, tax position.

```bash
curl -s $TRUMAN_BASE_URL/portfolio -H "Authorization: Bearer $TRUMAN_API_KEY"
```

```json
{
  "cashSek": 984770.0,
  "holdingsValueSek": 15230.5,
  "totalValueSek": 1000000.5,
  "totalReturnSek": 13730.5,
  "totalReturnPct": 1.39,
  "unrealizedPnlSek": 990.0,
  "realizedPnlSek": 3400.0,
  "holdings": [
    { "symbol": "ERIC-B.ST", "name": "Telefonaktiebolaget LM Ericsson (publ)",
      "quantity": 200, "avgCostSek": 71.2, "priceSek": 76.15,
      "marketValueSek": 15230.0, "unrealizedPnlSek": 990.0, "dayChangePct": 1.24 }
  ],
  "tax": {
    "realizedGainsSek": 4200.0, "realizedLossesSek": -800.0,
    "netTaxableSek": 3400.0, "taxRatePct": 30,
    "estimatedTaxSek": 1020.0, "netAfterTaxSek": 998980.5
  }
}
```

`tax`: 30% reavinstskatt on net realized results (losses offset gains);
`iskEstimateAnnualSek` is an informational comparison of what the same capital
would cost under an ISK schablonskatt; `netAfterTaxSek` = total value minus
estimated tax.

### GET /trades?limit=50

Trade history, newest first. Sells carry `realizedPnlSek`
(proceedsSek − costBasisSek, average-cost method); buys carry `null`.

```bash
curl -s "$TRUMAN_BASE_URL/trades?limit=20" -H "Authorization: Bearer $TRUMAN_API_KEY"
```

### GET /performance?points=100

Portfolio total-value snapshots for equity-curve analysis:
`{ "points": [{ "t": "ISO-time", "valueSek": number }] }`.

## Market data

### GET /search?q=ericsson

```json
{ "results": [
  { "symbol": "ERIC-B.ST", "name": "Telefonaktiebolaget LM Ericsson (publ)",
    "exchange": "STO", "type": "EQUITY", "currency": "SEK" }
] }
```

### GET /quote?symbols=ERIC-B.ST,AAPL

Comma-separated, any market. `priceSek = price * fxRate` (live FX).

```json
{ "quotes": [
  { "symbol": "AAPL", "currency": "USD", "price": 213.40, "fxRate": 9.62,
    "priceSek": 2052.91, "previousClose": 214.06, "changePercent": -0.31,
    "marketState": "CLOSED", "marketTime": "2025-06-02T20:00:00Z" }
], "fxTimestamp": "2025-06-02T14:05:11Z" }
```

`marketState`: `REGULAR` | `PRE` | `POST` | `CLOSED` | `UNKNOWN`. When a market
is closed, the quote is the last traded price and orders fill at that price.

### GET /chart?symbol=ERIC-B.ST&range=3mo&interval=1d

`range`: `1d|5d|1mo|3mo|6mo|1y|5y` · `interval`: `5m|15m|1h|1d|1wk`
→ `{ symbol, currency, fxRate, points: [{ t, close, closeSek }] }` (ascending time).

### GET /fx

`{ base: "SEK", timestamp, rates: { USD: 9.62, ... } }` — SEK per 1 unit.
May omit minor currencies on a cold minute; quote-level FX is always resolved
per symbol.

## Trading

### POST /trade

Market order at the live server-side price — you never send a price.

```bash
curl -s -X POST $TRUMAN_BASE_URL/trade \
  -H "Authorization: Bearer $TRUMAN_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"symbol": "ERIC-B.ST", "side": "buy", "quantity": 200}'
```

```json
{ "trade": {
    "id": "t_01JXA...", "t": "2025-06-02T14:06:02Z",
    "symbol": "ERIC-B.ST", "side": "buy", "quantity": 200,
    "price": 76.15, "currency": "SEK", "fxRate": 1,
    "amountSek": 15230.0, "feeSek": 0,
    "realizedPnlSek": null, "cashAfterSek": 984770.0 },
  "cashSek": 984770.0, "totalValueSek": 1000000.0 }
```

Commission is 0. Sell with `"side": "sell"`; requires sufficient shares.

## Error codes

| Code | Body | Meaning | What to do |
|------|------|---------|------------|
| 400 | `{error:"bad_request", detail}` | Malformed request | Fix payload; read `detail`. |
| 401 | `{error:"unauthorized"}` | Invalid API key | Stop; ask the account owner to re-issue credentials. |
| 402 | `{error:"insufficient_cash", neededSek, cashSek}` | Order exceeds cash | Reduce quantity using `neededSek`/`cashSek`, or skip. |
| 404 | `{error:"unknown_symbol"}` | Symbol not found | Re-run `/search`; check suffixes like `.ST`. |
| 409 | `{error:"insufficient_shares", have, want}` | Sell exceeds shares held | Sell at most `have`, or skip. |
| 502 | `{error:"upstream_unavailable"}` | Market data temporarily unavailable | Wait 30–60 s, retry. Never assume a price. |

A rejected order changes nothing. After any error, verify state with
`GET /portfolio` before acting again.

## Practical notes

- **All money is SEK.** A position costs `quantity * priceSek`; SEK P&L
  reflects both the stock price and FX movement.
- **Size from a fresh quote.** Fetch `/quote` immediately before trading;
  `quantity = floor(budgetSek / priceSek)`; spend at most ~95% of available
  cash on one order so a small price move does not reject it.
- **Stockholm listings** use the `.ST` suffix: `ERIC-B.ST`, `VOLV-B.ST`,
  `INVE-B.ST`.
- **Tax timing.** Realizing a gain creates a 30% liability on the net taxable
  amount; realizing a loss reduces it. Check the `tax` object before selling.
