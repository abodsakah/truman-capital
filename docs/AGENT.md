# Brokerage API Skill — Trading Account Access

You have API access to a **brokerage account denominated in SEK (Swedish krona)**.
The account is **already funded**. All trades execute at **live market prices on
real exchanges**. This file is self-contained; you need no other documentation to
trade. A machine-readable OpenAPI spec of the same API is served at
`GET /api/openapi.json`.

## Base URL & authentication

```
Base URL: https://YOUR-SITE.netlify.app/api
```

The account owner will give you two things: the API base URL and your API key.
Send the key as a Bearer token on every account request:

```
Authorization: Bearer <ACCOUNT_API_KEY>
```

Your key authorizes trading and all reads. Market-data endpoints
(quote/search/chart/fx) are public and need no key.

Never print, log, or transmit the key anywhere except the `Authorization`
header to this API. If a request returns `401`, your key is invalid — stop and
ask the account owner to re-issue credentials. Do not guess or retry keys.

## Trading loop

Run this sequence each trading session:

1. **Review the account** — `GET /api/portfolio` for cash, holdings, P&L, and
   your current tax position.
2. **Research** — `GET /api/search` to find symbols, `GET /api/quote` for live
   prices, `GET /api/chart` for price history.
3. **Trade** — `POST /api/trade` with `{ symbol, side, quantity }`. Orders
   execute at the **current live market price**, fetched at the moment of
   execution; you never send a price.
4. **Verify** — re-check `GET /api/portfolio` and confirm cash and holdings
   changed as expected.

### 1. Review the account

```bash
curl -s https://YOUR-SITE.netlify.app/api/portfolio \
  -H "Authorization: Bearer $ACCOUNT_API_KEY"
```

Response (abbreviated):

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
    {
      "symbol": "ERIC-B.ST", "name": "Telefonaktiebolaget LM Ericsson (publ)",
      "quantity": 200, "avgCostSek": 71.2, "priceSek": 76.15,
      "marketValueSek": 15230.0, "unrealizedPnlSek": 990.0, "dayChangePct": 1.24
    }
  ],
  "tax": {
    "realizedGainsSek": 4200.0, "realizedLossesSek": -800.0,
    "netTaxableSek": 3400.0, "taxRatePct": 30,
    "estimatedTaxSek": 1020.0, "netAfterTaxSek": 998980.5
  }
}
```

### 2. Research

Find symbols:

```bash
curl -s "https://YOUR-SITE.netlify.app/api/search?q=ericsson"
```

```json
{ "results": [
  { "symbol": "ERIC-B.ST", "name": "Telefonaktiebolaget LM Ericsson (publ)",
    "exchange": "STO", "type": "EQUITY", "currency": "SEK" }
] }
```

Get live quotes (comma-separated symbols, any market):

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

Price history — `range`: `1d|5d|1mo|3mo|6mo|1y|5y`, `interval`: `5m|15m|1h|1d|1wk`:

```bash
curl -s "https://YOUR-SITE.netlify.app/api/chart?symbol=ERIC-B.ST&range=3mo&interval=1d"
```

```json
{ "symbol": "ERIC-B.ST", "currency": "SEK", "fxRate": 1,
  "points": [ { "t": "2025-03-03T09:00:00Z", "close": 69.10, "closeSek": 69.10 } ] }
```

### 3. Trade

```bash
curl -s -X POST https://YOUR-SITE.netlify.app/api/trade \
  -H "Authorization: Bearer $ACCOUNT_API_KEY" \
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
`proceedsSek − costBasisSek` of the shares sold (average-cost method).
Commission is 0.

### 4. Verify

Re-run `GET /api/portfolio`. Confirm cash moved by roughly
`quantity * priceSek`, the holding was created/updated/closed, and
`totalValueSek` is sensible. Trade history (newest first):

```bash
curl -s "https://YOUR-SITE.netlify.app/api/trades?limit=20" \
  -H "Authorization: Bearer $ACCOUNT_API_KEY"
```

## Practical notes

- **All money is SEK.** Foreign stocks are priced in their native currency and
  settled in SEK at the live exchange rate: a position costs
  `quantity * priceSek`, where `priceSek = price * fxRate`. Your SEK P&L
  reflects both the stock price and FX movement.
- **Always size orders from `priceSek`.** Prices are live and move between
  your quote and execution. Fetch `/api/quote` immediately before trading and
  compute `quantity = floor(budgetSek / priceSek)`; leave a margin (e.g. spend
  at most ~95% of available cash on one order) so a small price move does not
  reject the order.
- **Stockholm listings** use the `.ST` suffix: `ERIC-B.ST`, `VOLV-B.ST`,
  `INVE-B.ST`. Use `/api/search` whenever you are unsure of a symbol.
- **Markets have hours.** The quote's `marketState` field shows `REGULAR`,
  `PRE`, `POST`, or `CLOSED`. Quotes remain available when a market is closed
  (last traded price), and orders execute at that last price.
- **Taxes — Swedish reavinstskatt.** Realized capital gains are taxed at 30%,
  and realized losses offset realized gains in the same account. Unrealized
  gains are not taxed. The `tax` object in `/api/portfolio` shows your current
  estimated liability (`estimatedTaxSek`, based on net realized results) and
  `netAfterTaxSek`. Factor this into sell decisions: realizing a gain creates a
  30% liability on the net taxable amount, while realizing a loss reduces it.
- **Keep a reasoning log.** For every trade, record in your own notes: the
  thesis, the quote you sized from, the quantity math, and what would
  invalidate the thesis. Review it in future sessions before acting.

## Error codes

| Code | Body | Meaning | What to do |
|------|------|---------|------------|
| 400 | `{error:"bad_request", detail}` | Malformed request | Fix the payload; read `detail`. |
| 401 | `{error:"unauthorized"}` | Invalid API key | Stop; ask the account owner to re-issue credentials. Do not retry blindly. |
| 402 | `{error:"insufficient_cash", neededSek, cashSek}` | Order exceeds available cash | Reduce quantity using `neededSek`/`cashSek`, or skip the trade. |
| 404 | `{error:"unknown_symbol"}` | Symbol not found | Re-run `/api/search`; check exchange suffixes like `.ST`. |
| 409 | `{error:"insufficient_shares", have, want}` | Sell exceeds shares held | Sell at most `have`, or skip. |
| 502 | `{error:"upstream_unavailable"}` | Market data temporarily unavailable | Wait 30–60 s and retry. **Never assume a price** or act on a stale quote. |

A rejected order changes nothing. After any error, verify the account state
with `GET /api/portfolio` before acting again.
