# Stock Market Simulation

A paper-trading simulator with **real live market data** and **fake SEK money**.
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
- **Token-secured agent API** — a full-access `AGENT_API_KEY` for the AI trader
  and a read-only `VIEW_API_KEY` for the dashboard. Machine-readable spec at
  `/api/openapi.json` (mirrored in `docs/openapi.yaml`).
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

Two server-side secrets, checked on every authenticated request:

| Variable | Purpose |
|---|---|
| `AGENT_API_KEY` | Full-access Bearer token handed to your AI trading agent. Grants **full trading power** over the paper account: trades, deposits, resets. |
| `VIEW_API_KEY` | Read-only Bearer token used by the dashboard UI (portfolio, trades, performance). |

**Netlify:** Site configuration → Environment variables → add both.

**Local dev:** create a gitignored `.env` from the template:

```bash
cp .env.example .env   # then edit in long random strings
```

Use long random values, e.g. `openssl rand -hex 32`.

**Never commit keys.** `.env` is gitignored — keep it that way. If a key leaks,
rotate it immediately (generate a new value, update Netlify env vars, redeploy).
Treat `AGENT_API_KEY` like a password: anything holding it can trade, deposit,
and wipe the account.

## Deploy to Netlify

`netlify.toml` is already configured; the steps are:

1. Connect the repo in the Netlify UI.
2. Build command: `npm run build` — publish directory: `dist` (both already in
   `netlify.toml`; functions directory `netlify/functions` likewise).
3. Set the two environment variables (`AGENT_API_KEY`, `VIEW_API_KEY`).
4. Deploy. Your API lives at `https://<site>.netlify.app/api` — verify with:

```bash
curl https://<site>.netlify.app/api/health
```

## Giving an AI agent access

Hand the agent three things:

1. **`docs/AGENT.md`** — a self-contained skill file: auth, trading loop, curl
   examples, error handling, tax notes. A model can act after reading it once.
2. **`AGENT_API_KEY`** — via a secure channel, never in a repo or chat log you
   don't control.
3. **The site URL** — e.g. `https://<site>.netlify.app` (the agent appends
   `/api`).

Optionally also point it at the machine-readable spec:
`https://<site>.netlify.app/api/openapi.json` (source: `docs/openapi.yaml`).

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
