import { handle, json } from "./lib/http";

/**
 * OpenAPI 3.1 document describing all agent-facing endpoints per docs/API.md.
 * Served publicly at /api/openapi.json (mapped to this function by the
 * /api/* splat redirect).
 */
const spec = {
  openapi: "3.1.0",
  info: {
    title: "Stock Market Simulator — Paper Trading API",
    version: "1.0.0",
    description:
      "Paper-trading simulator backend. All money values are numbers in SEK unless suffixed otherwise; " +
      "native-currency prices carry an explicit `currency` field (ISO 4217). All timestamps are ISO-8601 UTC. " +
      "Trades execute at the current live quote fetched server-side at trade time (never client-supplied prices). " +
      "Fees are 0. Swedish tax model: 30% on net realized gains (losses offset, floored at 0); ISK schablonskatt " +
      "estimate is informational only (statslåneränta 2.96% + 1%, floored at 1.25%, taxed at 30% ≈ 1.188% of " +
      "current total value per year).",
  },
  servers: [{ url: "/api" }],
  components: {
    securitySchemes: {
      agentKey: {
        type: "http",
        scheme: "bearer",
        description: "AGENT_API_KEY — full access (trades, deposits, resets, reads). Also accepted wherever the view key is.",
      },
      viewKey: {
        type: "http",
        scheme: "bearer",
        description: "VIEW_API_KEY — read-only access (portfolio, trades, performance).",
      },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          error: { type: "string" },
          detail: { type: "string" },
        },
        required: ["error"],
      },
      Quote: {
        type: "object",
        properties: {
          symbol: { type: "string" },
          name: { type: "string" },
          exchange: { type: "string" },
          currency: { type: "string", description: "Native currency, ISO 4217 (e.g. USD, SEK)" },
          price: { type: "number", description: "Native price (regularMarketPrice)" },
          previousClose: { type: "number" },
          change: { type: "number" },
          changePercent: { type: "number" },
          marketState: { type: "string", description: "REGULAR | PRE | POST | CLOSED ..." },
          marketTime: { type: "string", format: "date-time" },
          fxRate: { type: "number", description: "SEK per 1 unit of native currency" },
          priceSek: { type: "number", description: "price * fxRate" },
        },
        required: ["symbol", "name", "exchange", "currency", "price", "previousClose", "change", "changePercent", "marketState", "marketTime", "fxRate", "priceSek"],
      },
      Holding: {
        type: "object",
        properties: {
          symbol: { type: "string" },
          name: { type: "string" },
          exchange: { type: "string" },
          currency: { type: "string" },
          quantity: { type: "number" },
          avgCostSek: { type: "number", description: "SEK cost per share (FX at purchase time)" },
          price: { type: "number" },
          priceSek: { type: "number" },
          fxRate: { type: "number" },
          marketValueSek: { type: "number" },
          costBasisSek: { type: "number" },
          unrealizedPnlSek: { type: "number" },
          unrealizedPnlPct: { type: "number" },
          dayChangePct: { type: "number" },
        },
        required: ["symbol", "name", "exchange", "currency", "quantity", "avgCostSek", "price", "priceSek", "fxRate", "marketValueSek", "costBasisSek", "unrealizedPnlSek", "unrealizedPnlPct", "dayChangePct"],
      },
      TaxSummary: {
        type: "object",
        properties: {
          realizedGainsSek: { type: "number", description: "Positive realized results" },
          realizedLossesSek: { type: "number", description: "Negative realized results (as a negative number)" },
          netTaxableSek: { type: "number", description: "gains + losses, floored at 0" },
          taxRatePct: { type: "number", enum: [30] },
          estimatedTaxSek: { type: "number", description: "netTaxableSek * 0.30" },
          iskEstimateAnnualSek: { type: "number", description: "Informational ISK schablonskatt estimate on current capital base" },
          netAfterTaxSek: { type: "number", description: "totalValueSek - estimatedTaxSek" },
        },
        required: ["realizedGainsSek", "realizedLossesSek", "netTaxableSek", "taxRatePct", "estimatedTaxSek", "iskEstimateAnnualSek", "netAfterTaxSek"],
      },
      Portfolio: {
        type: "object",
        properties: {
          cashSek: { type: "number" },
          totalDepositedSek: { type: "number" },
          holdingsValueSek: { type: "number" },
          totalValueSek: { type: "number", description: "cashSek + holdingsValueSek" },
          totalReturnSek: { type: "number", description: "totalValueSek - totalDepositedSek" },
          totalReturnPct: { type: "number" },
          unrealizedPnlSek: { type: "number" },
          realizedPnlSek: { type: "number", description: "Sum of realized P&L before tax" },
          holdings: { type: "array", items: { $ref: "#/components/schemas/Holding" } },
          tax: { $ref: "#/components/schemas/TaxSummary" },
        },
        required: ["cashSek", "totalDepositedSek", "holdingsValueSek", "totalValueSek", "totalReturnSek", "totalReturnPct", "unrealizedPnlSek", "realizedPnlSek", "holdings", "tax"],
      },
      Trade: {
        type: "object",
        properties: {
          id: { type: "string" },
          t: { type: "string", format: "date-time" },
          symbol: { type: "string" },
          name: { type: "string" },
          side: { type: "string", enum: ["buy", "sell"] },
          quantity: { type: "number" },
          price: { type: "number", description: "Native-currency execution price" },
          currency: { type: "string" },
          fxRate: { type: "number" },
          amountSek: { type: "number", description: "quantity * priceSek (always positive)" },
          feeSek: { type: "number", description: "Commission (0 by default)" },
          realizedPnlSek: { type: ["number", "null"], description: "Set on sells, null on buys" },
          cashAfterSek: { type: "number" },
        },
        required: ["id", "t", "symbol", "name", "side", "quantity", "price", "currency", "fxRate", "amountSek", "feeSek", "realizedPnlSek", "cashAfterSek"],
      },
    },
    responses: {
      Unauthorized: {
        description: "Missing or invalid Bearer token",
        content: { "application/json": { schema: { example: { error: "unauthorized" } } } },
      },
      UpstreamUnavailable: {
        description: "Yahoo Finance unreachable — prices are never fabricated",
        content: { "application/json": { schema: { example: { error: "upstream_unavailable" } } } },
      },
    },
  },
  paths: {
    "/health": {
      get: {
        operationId: "health",
        summary: "Liveness check",
        security: [],
        responses: {
          "200": {
            description: "OK",
            content: { "application/json": { schema: { type: "object", properties: { ok: { type: "boolean" }, time: { type: "string", format: "date-time" } }, required: ["ok", "time"] } } },
          },
        },
      },
    },
    "/search": {
      get: {
        operationId: "search",
        summary: "Search symbols (Yahoo Finance)",
        security: [],
        parameters: [{ name: "q", in: "query", required: true, schema: { type: "string" }, example: "apple" }],
        responses: {
          "200": {
            description: "Up to 10 results",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    results: {
                      type: "array",
                      maxItems: 10,
                      items: {
                        type: "object",
                        properties: {
                          symbol: { type: "string" },
                          name: { type: "string" },
                          exchange: { type: "string" },
                          type: { type: "string" },
                          currency: { type: "string" },
                        },
                        required: ["symbol", "name", "exchange", "type", "currency"],
                      },
                    },
                  },
                  required: ["results"],
                },
              },
            },
          },
          "400": { description: "bad_request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          "502": { $ref: "#/components/responses/UpstreamUnavailable" },
        },
      },
    },
    "/quote": {
      get: {
        operationId: "quote",
        summary: "Live quotes with SEK conversion",
        security: [],
        parameters: [{ name: "symbols", in: "query", required: true, schema: { type: "string" }, example: "AAPL,ERIC-B.ST", description: "Comma-separated symbols. Swedish stocks use the .ST suffix." }],
        responses: {
          "200": {
            description: "Quotes",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    quotes: { type: "array", items: { $ref: "#/components/schemas/Quote" } },
                    fxTimestamp: { type: "string", format: "date-time" },
                  },
                  required: ["quotes", "fxTimestamp"],
                },
              },
            },
          },
          "400": { description: "bad_request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          "404": { description: "unknown_symbol", content: { "application/json": { schema: { example: { error: "unknown_symbol" } } } } },
          "502": { $ref: "#/components/responses/UpstreamUnavailable" },
        },
      },
    },
    "/chart": {
      get: {
        operationId: "chart",
        summary: "Historical close series with SEK conversion",
        security: [],
        parameters: [
          { name: "symbol", in: "query", required: true, schema: { type: "string" }, example: "AAPL" },
          { name: "range", in: "query", schema: { type: "string", enum: ["1d", "5d", "1mo", "3mo", "6mo", "1y", "5y"], default: "1mo" } },
          { name: "interval", in: "query", schema: { type: "string", enum: ["5m", "15m", "1h", "1d", "1wk"], default: "1d" } },
        ],
        responses: {
          "200": {
            description: "Close series",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    symbol: { type: "string" },
                    currency: { type: "string" },
                    fxRate: { type: "number" },
                    points: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          t: { type: "string", format: "date-time" },
                          close: { type: "number" },
                          closeSek: { type: "number" },
                        },
                        required: ["t", "close", "closeSek"],
                      },
                    },
                  },
                  required: ["symbol", "currency", "fxRate", "points"],
                },
              },
            },
          },
          "400": { description: "bad_request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          "404": { description: "unknown_symbol", content: { "application/json": { schema: { example: { error: "unknown_symbol" } } } } },
          "502": { $ref: "#/components/responses/UpstreamUnavailable" },
        },
      },
    },
    "/fx": {
      get: {
        operationId: "fx",
        summary: "SEK exchange rates",
        security: [],
        responses: {
          "200": {
            description: "rates[c] = SEK per 1 unit of currency c",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    base: { type: "string", enum: ["SEK"] },
                    timestamp: { type: "string", format: "date-time" },
                    rates: { type: "object", additionalProperties: { type: "number" }, example: { USD: 9.85, EUR: 10.72 } },
                  },
                  required: ["base", "timestamp", "rates"],
                },
              },
            },
          },
          "502": { $ref: "#/components/responses/UpstreamUnavailable" },
        },
      },
    },
    "/portfolio": {
      get: {
        operationId: "portfolio",
        summary: "Current portfolio valuation and tax summary",
        security: [{ viewKey: [] }, { agentKey: [] }],
        responses: {
          "200": { description: "Portfolio", content: { "application/json": { schema: { $ref: "#/components/schemas/Portfolio" } } } },
          "401": { $ref: "#/components/responses/Unauthorized" },
          "502": { $ref: "#/components/responses/UpstreamUnavailable" },
        },
      },
    },
    "/trades": {
      get: {
        operationId: "trades",
        summary: "Trade history, newest first",
        security: [{ viewKey: [] }, { agentKey: [] }],
        parameters: [{ name: "limit", in: "query", schema: { type: "integer", default: 50, maximum: 5000 } }],
        responses: {
          "200": {
            description: "Trades",
            content: { "application/json": { schema: { type: "object", properties: { trades: { type: "array", items: { $ref: "#/components/schemas/Trade" } } }, required: ["trades"] } } },
          },
          "401": { $ref: "#/components/responses/Unauthorized" },
        },
      },
    },
    "/performance": {
      get: {
        operationId: "performance",
        summary: "Portfolio total-value snapshots",
        security: [{ viewKey: [] }, { agentKey: [] }],
        parameters: [{ name: "points", in: "query", schema: { type: "integer", default: 100, maximum: 2000 } }],
        responses: {
          "200": {
            description: "Snapshots (appended on every mutating call and on portfolio reads when ≥60s since last; last 2000 kept)",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    points: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: { t: { type: "string", format: "date-time" }, valueSek: { type: "number" } },
                        required: ["t", "valueSek"],
                      },
                    },
                  },
                  required: ["points"],
                },
              },
            },
          },
          "401": { $ref: "#/components/responses/Unauthorized" },
        },
      },
    },
    "/deposit": {
      post: {
        operationId: "deposit",
        summary: "Deposit SEK into the account",
        security: [{ agentKey: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: { amountSek: { type: "number", exclusiveMinimum: 0, maximum: 100000000 } },
                required: ["amountSek"],
              },
            },
          },
        },
        responses: {
          "200": {
            description: "New balances",
            content: { "application/json": { schema: { type: "object", properties: { cashSek: { type: "number" }, totalDepositedSek: { type: "number" } }, required: ["cashSek", "totalDepositedSek"] } } },
          },
          "400": { description: "bad_request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          "401": { $ref: "#/components/responses/Unauthorized" },
        },
      },
    },
    "/trade": {
      post: {
        operationId: "trade",
        summary: "Execute a paper trade at the current live quote",
        description:
          "Executes at the live quote fetched server-side at trade time (never client-supplied). " +
          "Buy requires cashSek >= quantity * priceSek; sell requires enough shares. Fees are 0. " +
          "Average-cost method for cost basis; realized P&L is computed on sells.",
        security: [{ agentKey: [] }],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  symbol: { type: "string", example: "ERIC-B.ST" },
                  side: { type: "string", enum: ["buy", "sell"] },
                  quantity: { type: "number", exclusiveMinimum: 0 },
                },
                required: ["symbol", "side", "quantity"],
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Executed trade",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    trade: { $ref: "#/components/schemas/Trade" },
                    cashSek: { type: "number" },
                    totalValueSek: { type: "number" },
                  },
                  required: ["trade", "cashSek", "totalValueSek"],
                },
              },
            },
          },
          "400": { description: "bad_request", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
          "401": { $ref: "#/components/responses/Unauthorized" },
          "402": {
            description: "insufficient_cash",
            content: { "application/json": { schema: { type: "object", properties: { error: { type: "string", enum: ["insufficient_cash"] }, neededSek: { type: "number" }, cashSek: { type: "number" } }, required: ["error", "neededSek", "cashSek"] } } },
          },
          "404": { description: "unknown_symbol", content: { "application/json": { schema: { example: { error: "unknown_symbol" } } } } },
          "409": {
            description: "insufficient_shares",
            content: { "application/json": { schema: { type: "object", properties: { error: { type: "string", enum: ["insufficient_shares"] }, have: { type: "number" }, want: { type: "number" } }, required: ["error", "have", "want"] } } },
          },
          "502": { $ref: "#/components/responses/UpstreamUnavailable" },
        },
      },
    },
    "/reset": {
      post: {
        operationId: "reset",
        summary: "Wipe cash, holdings, trades and snapshots",
        security: [{ agentKey: [] }],
        requestBody: { content: { "application/json": { schema: { type: "object" } } } },
        responses: {
          "200": { description: "Reset done", content: { "application/json": { schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] } } } },
          "401": { $ref: "#/components/responses/Unauthorized" },
        },
      },
    },
  },
} as const;

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "GET") return json({ error: "bad_request", detail: "method not allowed" }, 405);
    return json(spec);
  });
