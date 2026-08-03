import { handle, json } from "./lib/http";

/**
 * OpenAPI 3.1 document served publicly at /api/openapi.json.
 *
 * Agent-facing surface only, written in real-brokerage framing: a client-funded
 * brokerage account denominated in SEK. Owner-only operations (funding, account
 * wipe) are deliberately excluded.
 */
const spec = {
  openapi: "3.1.0",
  info: {
    title: "Brokerage Account API",
    version: "1.0.0",
    description:
      "REST API for a brokerage account denominated in SEK. The account is already funded by the client. " +
      "All money values are numbers in SEK unless suffixed otherwise; native-currency prices carry an explicit " +
      "`currency` field (ISO 4217) and are converted to SEK at live exchange rates. All timestamps are ISO-8601 UTC. " +
      "Orders execute at the current live market price fetched at order time. Trading is commission-free. " +
      "Swedish tax rules apply: 30% reavinstskatt (capital gains tax) on net realized gains, with realized losses " +
      "offsetting realized gains. An informational ISK schablonskatt estimate is included for comparison.",
  },
  servers: [{ url: "/api" }],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        description: "Account API key provided by the client. Sent as `Authorization: Bearer <key>`.",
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
          avgCostSek: { type: "number", description: "Average SEK cost per share (FX rate at purchase time)" },
          price: { type: "number" },
          priceSek: { type: "number" },
          fxRate: { type: "number" },
          marketValueSek: { type: "number" },
          costBasisSek: { type: "number" },
          unrealizedPnlSek: { type: "number" },
          unrealizedPnlPct: { type: "number" },
          dayChangePct: { type: "number" },
          stale: { type: "boolean", description: "true when the price could not be refreshed live; the last known price (or average cost) is used instead" },
          priceAsOf: { type: "string", format: "date-time", description: "ISO time of the price actually used (set when stale and a previous live price is known)" },
        },
        required: ["symbol", "name", "exchange", "currency", "quantity", "avgCostSek", "price", "priceSek", "fxRate", "marketValueSek", "costBasisSek", "unrealizedPnlSek", "unrealizedPnlPct", "dayChangePct"],
      },
      TaxSummary: {
        type: "object",
        description: "Swedish tax summary for a standard account (aktie- & fondkonto).",
        properties: {
          realizedGainsSek: { type: "number", description: "Positive realized results" },
          realizedLossesSek: { type: "number", description: "Negative realized results (as a negative number)" },
          netTaxableSek: { type: "number", description: "gains + losses, floored at 0" },
          taxRatePct: { type: "number", enum: [30], description: "Swedish reavinstskatt (capital gains tax) rate" },
          estimatedTaxSek: { type: "number", description: "netTaxableSek * 0.30" },
          iskEstimateAnnualSek: { type: "number", description: "Informational ISK schablonskatt estimate on the current capital base, for comparison" },
          netAfterTaxSek: { type: "number", description: "totalValueSek - estimatedTaxSek" },
        },
        required: ["realizedGainsSek", "realizedLossesSek", "netTaxableSek", "taxRatePct", "estimatedTaxSek", "iskEstimateAnnualSek", "netAfterTaxSek"],
      },
      Portfolio: {
        type: "object",
        properties: {
          cashSek: { type: "number", description: "Available cash balance" },
          totalDepositedSek: { type: "number", description: "Total cash funded into the account by the client" },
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
          t: { type: "string", format: "date-time", description: "Execution time" },
          symbol: { type: "string" },
          name: { type: "string" },
          side: { type: "string", enum: ["buy", "sell"] },
          quantity: { type: "number" },
          price: { type: "number", description: "Native-currency execution price" },
          currency: { type: "string" },
          fxRate: { type: "number" },
          amountSek: { type: "number", description: "quantity * priceSek (always positive)" },
          feeSek: { type: "number", description: "Commission in SEK (0 — commission-free)" },
          realizedPnlSek: { type: ["number", "null"], description: "Set on sells, null on buys" },
          cashAfterSek: { type: "number", description: "Cash balance after execution" },
        },
        required: ["id", "t", "symbol", "name", "side", "quantity", "price", "currency", "fxRate", "amountSek", "feeSek", "realizedPnlSek", "cashAfterSek"],
      },
    },
    responses: {
      Unauthorized: {
        description: "Missing or invalid account API key",
        content: { "application/json": { schema: { example: { error: "unauthorized" } } } },
      },
      UpstreamUnavailable: {
        description: "Market data provider temporarily unavailable",
        content: { "application/json": { schema: { example: { error: "upstream_unavailable" } } } },
      },
    },
  },
  paths: {
    "/health": {
      get: {
        operationId: "health",
        summary: "Service liveness check",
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
        summary: "Search tradable instruments",
        security: [],
        parameters: [{ name: "q", in: "query", required: true, schema: { type: "string" }, example: "apple" }],
        responses: {
          "200": {
            description: "Up to 10 matching instruments",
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
        summary: "Historical price series with SEK conversion",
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
        summary: "Account valuation, positions and tax summary",
        security: [{ bearerAuth: [] }],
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
        summary: "Order execution history, newest first",
        security: [{ bearerAuth: [] }],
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
        summary: "Account total-value history",
        security: [{ bearerAuth: [] }],
        parameters: [{ name: "points", in: "query", schema: { type: "integer", default: 100, maximum: 2000 } }],
        responses: {
          "200": {
            description: "Total-value snapshots, oldest first",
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
    "/trade": {
      post: {
        operationId: "trade",
        summary: "Place a market order",
        description:
          "Executes a market order at the current live price fetched at order time. " +
          "A buy requires sufficient available cash (cashSek >= quantity * priceSek); a sell requires a " +
          "sufficient share position. Commission is 0 SEK. Positions use the average-cost method for cost " +
          "basis; realized P&L is computed on sells and included in the Swedish tax summary (30% reavinstskatt " +
          "on net realized gains).",
        security: [{ bearerAuth: [] }],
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
            description: "Executed order",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    trade: { $ref: "#/components/schemas/Trade" },
                    cashSek: { type: "number", description: "Cash balance after execution" },
                    totalValueSek: { type: "number", description: "Account total value after execution" },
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
  },
} as const;

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "GET") return json({ error: "bad_request", detail: "method not allowed" }, 405);
    return json(spec);
  });
