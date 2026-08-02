# Truman Capital 🎬

*A brokerage that is 100% real — except the money.*

**Truman Capital** is a paper-trading platform with **real live market data**
and **fake SEK money**, named after *The Truman Show*: the AI trading agent
that operates it sees a fully real world — live prices, real exchanges, real
Swedish taxes — and has no way of knowing the capital isn't real. The agent
API is deliberately framed as a genuine pre-funded brokerage account (see
[docs/AGENT.md](docs/AGENT.md)), so the agent trades with the seriousness of
real money while you watch from the dashboard.

Built to be operated by an AI trading agent over a token-secured HTTP API, with a
live web dashboard for the human owner.

## Features

- **Real live global stock data** — quotes, charts, search and FX proxied
  server-side from Yahoo Finance. Never fabricated: if upstream is down, the API
  returns `502`, not a made-up price.
- **Paper money in SEK** — deposit fake SEK, trade any global symbol; foreign
  prices are converted to SEK at live FX rates.
- **Swedish tax modeling** — 30% reavinstskatt on realized gains with loss
  offset (standard account), plus an informational ISK schablonskatt estimate.
  See [Tax model](#tax-model).
- **Token-secured agent API** — three-tier keys: `OWNER_API_KEY` (deposits,
  resets, everything), `AGENT_API_KEY` (trades + reads) for the AI trader, and
  a read-only `VIEW_API_KEY` for the dashboard. Machine-readable agent-facing
  spec at `/api/openapi.json` (mirrored in `docs/openapi.yaml`).
- **Live dashboard** — React SPA showing portfolio, holdings, trades,
  performance and tax summary in real time.

## Architecture

```
                        ┌────────────────────── Netlify ──────────────────────┐
                        │                                                     │
 Browser ── HTTPS ────► │  React/Vite static site (dist/)   ── dashboard UI   │
 (dashboard)            │        │                                            │
                        │        ▼ fetch /api/*                               │
 AI agent ── HTTPS ───► │  Netlify Functions (netlify/functions/)             │
 (Bearer token)         │        │           │                                │
                        │        ▼           ▼                                │
                        │  Netlify Blobs   Yahoo Finance                      │
                        │  store           (query1.finance.yahoo.com:         │
                        │  "portfolio"      quotes, charts, search, FX)       │
                        │  state.json                                       │
                        └─────────────────────────────────────────────────────┘
```

- **Frontend:** React 19 + Vite + Tailwind, static build in `dist/`.
- **Backend:** Netlify Functions; `/api/*` is redirected to
  `/.netlify/functions/:splat` (see `netlify.toml`).
- **State:** Netlify Blobs store `portfolio`, key `state.json` — cash,
  deposits, holdings (average-cost basis), trades (last 5000), performance
  snapshots (last 2000).
- **Upstream:** Yahoo Finance public endpoints, cached ≤ 15 s in-function.

### A note on Yahoo rate limits

Yahoo's public endpoints aggressively throttle by IP and TLS fingerprint
(HTTP 429). The backend retries each request up to 3 times across
`query1`/`query2` hosts with backoff, which rides out short bursts. During
sustained throttling the API returns `502 upstream_unavailable` — trades are
simply rejected, never filled on stale or fabricated prices. Throttling is
usually much lighter from Netlify's egress IPs than from a residential
connection, but if you need guaranteed uptime, swap `netlify/functions/lib/yahoo.ts`
for a keyed provider (e.g. Twelve Data or Finnhub) behind the same
`getQuote`/`fetchChart` interface — the rest of the system does not care.

The full API contract (single source of truth) is in
[docs/API.md](docs/API.md).

## Local development

```bash
npm install
```

Full stack (functions + frontend, functions on `:8888` with API proxying):

```bash
npm run dev:netlify   # netlify dev
```

Frontend only (no API):

```bash
npm run dev
```

Other scripts: `npm run build`, `npm run typecheck`, `npm run preview`.

## Environment variables

Three server-side secrets, checked on every authenticated request, forming a
privilege hierarchy **owner ⊃ agent ⊃ view** (a higher key is accepted wherever
a lower level is required; if a variable is unset, that level is always denied):

| Variable | Purpose |
|---|---|
| `OWNER_API_KEY` | Full-access Bearer token: deposits, resets, trades, reads. **Keep to yourself** — never hand it to the agent or the dashboard. |
| `AGENT_API_KEY` | Trade + read Bearer token given to your AI trading agent. It can trade any global symbol and read everything, but **cannot** deposit or reset. |
| `VIEW_API_KEY` | Read-only Bearer token used by the dashboard UI (portfolio, trades, performance). |

**Netlify:** Site configuration → Environment variables → add all three.

**Local dev:** create a gitignored `.env` from the template:

```bash
cp .env.example .env   # then edit in long random strings
```

Use long random values, e.g. `openssl rand -hex 32`.

**Never commit keys.** `.env` is gitignored — keep it that way. If a key leaks,
rotate it immediately (generate a new value, update Netlify env vars, redeploy).
Treat `OWNER_API_KEY` like a master password: anything holding it can fund,
trade, and wipe the account. `AGENT_API_KEY` grants full trading power over the
account balance — share it only with the agent you intend to trade.

## Deploy to Netlify

`netlify.toml` is already configured; the steps are:

1. Connect the repo in the Netlify UI.
2. Build command: `npm run build` — publish directory: `dist` (both already in
   `netlify.toml`; functions directory `netlify/functions` likewise).
3. Set the three environment variables (`OWNER_API_KEY`, `AGENT_API_KEY`,
   `VIEW_API_KEY`).
4. Deploy. Your API lives at `https://<site>.netlify.app/api` — verify with:

```bash
curl https://<site>.netlify.app/api/health
```

## Giving an AI agent access

**First, fund the account yourself.** A fresh deployment starts at 0 SEK, and
the agent cannot deposit — only the owner key can:

```bash
curl -X POST https://<site>.netlify.app/api/deposit \
  -H "Authorization: Bearer $OWNER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"amountSek": 1000000}'
```

Then hand the agent three things:

1. **`docs/AGENT.md`** — a self-contained skill file: auth, trading loop, curl
   examples, error handling, tax notes. A model can act after reading it once.
2. **`AGENT_API_KEY`** — via a secure channel, never in a repo or chat log you
   don't control. Never give the agent `OWNER_API_KEY`.
3. **The site URL** — e.g. `https://<site>.netlify.app` (the agent appends
   `/api`).

Two deliberate design choices to be aware of:

- **`AGENT.md` presents the API as a real, pre-funded brokerage account.** The
  agent sees live market data, real fills, and a real tax model — nothing
  indicates the money is not real, so it treats the account with real-money
  discipline. Deposits and resets simply do not exist on its surface.
- **`/api/openapi.json` omits owner-only operations.** The machine-readable
  spec (source: `docs/openapi.yaml`) documents exactly the agent-facing
  surface — trading and reads — so an agent consuming it cannot discover
  `POST /api/deposit` or `POST /api/reset`.

## Tax model

The simulator models a Swedish standard account (aktie- & fondkonto):

- **30% reavinstskatt on realized gains.** Each sell realizes
  `proceedsSek − costBasisSek` (average-cost method). Unrealized gains are
  not taxed.
- **Loss offset.** Realized losses offset realized gains in the same account:
  `estimatedTax = max(0, gains + losses) × 30%`. This is a **simplification**
  of the real rule: actual Swedish law only lets you deduct 70% of a net
  capital loss (kvottering) against other income. Here, losses offset gains
  1:1 and any excess loss is ignored.
- **ISK schablonskatt (informational only).** For comparison, the API reports
  what the same capital would cost under an ISK: capital base ≈ current total
  value; schablonintäkt = base × (statslåneränta + 1 percentage point, floored
  at 1.25%); taxed at 30%. With the 2025 statslåneränta constant of 2.96%,
  that is (2.96% + 1%) × 30% ≈ **1.186% of the capital base per year**. This
  figure is shown for comparison only — no ISK tax is ever deducted.

The net-of-tax view lives in the `tax` object of `GET /api/portfolio`
(`estimatedTaxSek`, `netAfterTaxSek`).

**Disclaimer:** this is a simulation for learning and experimentation. It is
not tax advice, and the tax rules implemented here are simplified. Consult
Skatteverket or a qualified advisor for real tax questions.

## Repo layout

```
docs/API.md          API contract — single source of truth
docs/AGENT.md        Skill file to hand to an AI trading agent
docs/openapi.yaml    OpenAPI 3.1 spec (mirrors /api/openapi.json)
netlify/functions/   Netlify Functions (the API)
netlify.toml         Build, functions, and /api/* redirect config
.env.example         Template for local secrets (copy to .env)
```

## Contributing

Issues and pull requests are welcome. If you change the API, update
[docs/API.md](docs/API.md) first — it is the contract everything else follows.

## License

[MIT](LICENSE) © 2026 Abdulrahman Sakah. Do whatever you want; attribution
appreciated. Market data is provided by third-party sources (Yahoo Finance)
and remains subject to their respective terms.
