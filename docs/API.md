# Stock Market Simulator — API Contract (v1)

This file is the **single source of truth** for the backend (Netlify Functions) and the
frontend (React dashboard). Base URL in production: `https://<site>.netlify.app/api`.
In local dev (`netlify dev`): `http://localhost:<port>/api`.

All money values are numbers in **SEK** unless suffixed otherwise. Native-currency prices
carry an explicit `currency` field (ISO 4217). All timestamps are ISO-8601 UTC strings.

## Auth

Three Bearer tokens, checked server-side (env vars, never committed), forming a
privilege hierarchy **owner ⊃ agent ⊃ view**:

- `Authorization: Bearer <OWNER_API_KEY>` — everything: deposits, resets, trades, reads.
- `Authorization: Bearer <AGENT_API_KEY>` — trades + all reads. **Cannot** deposit or reset.
- `Authorization: Bearer <VIEW_API_KEY>` — read-only: portfolio, trades, performance.

A higher key is accepted wherever a lower level is required. If an env var is
unset, that level is always denied (401). Auth failure → `401 { "error": "unauthorized" }`.
Quote/search/chart/fx/docs endpoints are public (no auth).

## Market data sources

A routing layer (`netlify/functions/lib/providers.ts`) serves quotes, charts,
search, and FX from up to three providers, falling through on failure:

- **US symbols** (no `.` in the symbol): Finnhub (`FINNHUB_API_KEY`) →
  Twelve Data (`TWELVEDATA_API_KEY`) → Yahoo.
- **FX pairs** (`{CCY}SEK=X`, SEK treated as 1): Twelve Data (mapped to
  `CCY/SEK`) → Yahoo. Unknown currencies are resolved dynamically.
- **International symbols** (e.g. `ERIC-B.ST`, `VOW3.DE`): Yahoo → Twelve Data
  (suffix stripped).
- **Search**: Yahoo → Twelve Data → Finnhub.

Unset keys simply remove that provider from the chain; with no keys the system
is Yahoo-only. Quotes are cached 15 s in-function; FX from Twelve Data is
cached 120 s to fit its free-tier credit budget. If every eligible provider
fails, return `502 { "error": "upstream_unavailable" }` — never fabricate prices.
Swedish stocks use `.ST` suffix (e.g. `ERIC-B.ST`, `VOLV-B.ST`, `INVE-B.ST`).

## Endpoints

### Public

**GET /api/health** → `{ ok: true, time: string }`

**GET /api/search?q=apple**
→ `{ results: [{ symbol, name, exchange, type, currency }] }` (max 10)

**GET /api/quote?symbols=AAPL,ERIC-B.ST**
→ `{ quotes: [Quote], fxTimestamp: string }`

```
Quote = {
  symbol: string, name: string, exchange: string,
  currency: string,           // native currency, e.g. "USD", "SEK"
  price: number,              // native price (regularMarketPrice)
  previousClose: number, change: number, changePercent: number,
  marketState: string,        // "REGULAR" | "PRE" | "POST" | "CLOSED" ...
  marketTime: string,         // ISO time of quote
  fxRate: number,             // SEK per 1 unit of native currency
  priceSek: number            // price * fxRate
}
```

**GET /api/chart?symbol=AAPL&range=1mo&interval=1d**
`range`: `1d|5d|1mo|3mo|6mo|1y|5y`, `interval`: `5m|15m|1h|1d|1wk`
→ `{ symbol, currency, fxRate, points: [{ t: string, close: number, closeSek: number }] }`

**GET /api/fx** → `{ base: "SEK", timestamp: string, rates: { USD: number, EUR: number, ... } }`
(`rates[c]` = SEK per 1 unit of currency c)

**GET /api/openapi.json** → OpenAPI 3.1 JSON spec of the **agent-facing** endpoints (public;
meant to be handed to an AI agent). Written in brokerage framing: presents the API as a real,
pre-funded brokerage account. Deposit and reset are owner-only and are NOT included in this spec.

### Read-only (VIEW or AGENT key)

**GET /api/portfolio**
→
```
{
  cashSek: number,
  totalDepositedSek: number,
  holdingsValueSek: number,
  totalValueSek: number,          // cashSek + holdingsValueSek
  totalReturnSek: number,         // totalValueSek - totalDepositedSek
  totalReturnPct: number,
  unrealizedPnlSek: number,
  realizedPnlSek: number,         // sum of realized P&L before tax
  holdings: [Holding],
  tax: TaxSummary
}
```

```
Holding = {
  symbol, name, exchange, currency,
  quantity: number,
  avgCostSek: number,             // SEK cost per share (FX at purchase time)
  price: number, priceSek: number, fxRate: number,
  marketValueSek: number,
  costBasisSek: number,
  unrealizedPnlSek: number,
  unrealizedPnlPct: number,
  dayChangePct: number,
  stale?: boolean,                // true when price could not be refreshed live
  priceAsOf?: string              // ISO time of the price actually used (set when stale)
}
```

**Degraded valuation (important):** a portfolio read MUST NOT fail because one
holding's provider is down. When a live quote or FX rate cannot be fetched for
a holding, value it at the last known price persisted in state (updated on
every trade and every successful valuation), set `stale: true` and `priceAsOf`.
If no last known price exists, fall back to the holding's average cost and
`stale: true`. Totals are computed from whatever prices were used. `/api/portfolio`
itself only returns 502 when state storage is unreachable. Trades are NOT
degraded: a trade for an unquoteable symbol still returns 502 — no fills
without a live price.

```
TaxSummary = {                    // Swedish rules, standard account (aktie- & fondkonto)
  realizedGainsSek: number,       // positive realized results this account
  realizedLossesSek: number,      // negative realized results (as negative number)
  netTaxableSek: number,          // gains + losses, floored at 0
  taxRatePct: 30,
  estimatedTaxSek: number,        // netTaxableSek * 0.30
  iskEstimateAnnualSek: number,   // informational: ISK schablonskatt estimate on current capital base
  netAfterTaxSek: number          // totalValueSek - estimatedTaxSek
}
```

Tax model: realized gain on each sell = (proceedsSek − costBasisSek of shares sold). Losses offset
gains: `estimatedTax = max(0, gains + losses) * 30%`. (Simplification of the 70%-kvottering rule —
documented in README.) ISK estimate: capital base ≈ current total value; schablonintäkt = base ×
(statslåneränta + 1%, floored at 1.25%) taxed at 30%. Use statslåneränta constant 2.96% (2025) →
effective ~1.186% of base per year. Informational only.

**GET /api/trades?limit=50**
→ `{ trades: [Trade] }` newest first.

```
Trade = {
  id: string, t: string,           // ISO time
  symbol: string, name: string,
  side: "buy" | "sell",
  quantity: number,
  price: number, currency: string, fxRate: number,
  amountSek: number,               // quantity * priceSek (positive)
  feeSek: number,                  // commission (0 by default)
  realizedPnlSek: number | null,   // set on sells
  cashAfterSek: number
}
```

**GET /api/performance?points=100**
→ `{ points: [{ t: string, valueSek: number }] }` — portfolio total-value snapshots taken on
portfolio reads and trades (server appends a snapshot on every mutating call and on portfolio reads
when ≥60s since last snapshot; keep last 2000).

### Owner (OWNER key only)

**POST /api/deposit** `{ amountSek: number }` (0 < amountSek ≤ 100_000_000)
→ `{ cashSek, totalDepositedSek }`

**POST /api/reset** `{}` → wipes cash, holdings, trades, snapshots. → `{ ok: true }`

Deposit and reset are deliberately **not** part of the agent-facing surface: the
AI agent must experience the API as a real, pre-funded brokerage account. They
are also **excluded from the public /api/openapi.json document**, which is
written for the agent (brokerage framing — no mention of paper/simulated money,
no deposit/reset operations).

### Agent (AGENT or OWNER key)

**POST /api/trade** `{ symbol: string, side: "buy" | "sell", quantity: number }`
- Executes at the **current live quote** fetched at trade time (never client-supplied price).
- Buy: needs `cashSek >= quantity * priceSek`. Sell: needs enough shares.
- Fees: 0 (constant, documented; easy to change later).
→ `200 { trade: Trade, cashSek: number, totalValueSek: number }`

Errors: `400 {error:"bad_request", detail}`, `401`, `402 {error:"insufficient_cash", neededSek, cashSek}`,
`404 {error:"unknown_symbol"}`, `409 {error:"insufficient_shares", have, want}`, `502 {error:"upstream_unavailable"}`.

## Concurrency & storage

State lives in Netlify Blobs store `portfolio` (key `state.json`):
`{ cashSek, totalDepositedSek, realizedGainsSek, realizedLossesSek, holdings: [{symbol,name,exchange,currency,quantity,totalCostSek}], trades: [], snapshots: [] }`
Average-cost method for cost basis. Read-modify-write per request is acceptable (single agent).
Trades capped at last 5000 entries.

## Seed behavior

Fresh state starts empty (0 SEK). The **owner** funds the account with
`POST /api/deposit` before handing the agent key to the AI agent.
