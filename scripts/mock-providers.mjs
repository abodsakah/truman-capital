// Mock Finnhub + Twelve Data servers for e2e pipeline testing.
// Usage: node scripts/mock-providers.mjs   (finnhub :9901, twelvedata :9902)
// Then run netlify dev with:
//   FINNHUB_API_KEY=test TWELVEDATA_API_KEY=test \
//   FINNHUB_BASE_URL=http://localhost:9901 TWELVEDATA_BASE_URL=http://localhost:9902

import http from "node:http";

const now = Math.floor(Date.now() / 1000);

/* ------------------------------- Finnhub :9901 ---------------------------- */
const FH_QUOTES = {
  AAPL: { c: 232.14, d: 2.64, dp: 1.1503, h: 233.0, l: 229.0, o: 230.0, pc: 229.5, t: now },
  GOOG: { c: 196.8, d: 2.6, dp: 1.3385, h: 197.5, l: 194.0, o: 195.0, pc: 194.2, t: now },
};
const FH_NAMES = { AAPL: "Apple Inc", GOOG: "Alphabet Inc Class C" };

const finnhub = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost:9901");
  const send = (code, body) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const sym = url.searchParams.get("symbol") || "";
  if (url.pathname === "/api/v1/quote") {
    const q = FH_QUOTES[sym];
    return q ? send(200, q) : send(200, { c: 0, d: null, dp: null, h: 0, l: 0, o: 0, pc: 0, t: 0 });
  }
  if (url.pathname === "/api/v1/stock/profile2") {
    return send(200, FH_NAMES[sym] ? { name: FH_NAMES[sym] } : {});
  }
  if (url.pathname === "/api/v1/stock/candle") {
    const q = FH_QUOTES[sym];
    if (!q) return send(200, { s: "no_data" });
    const n = 30, t = [], c = [];
    for (let i = 0; i < n; i++) { t.push(now - (n - i) * 86400); c.push(q.pc + (q.c - q.pc) * (i / n)); }
    return send(200, { c, t, s: "ok" });
  }
  if (url.pathname === "/api/v1/search") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const all = [
      { description: "APPLE INC", displaySymbol: "AAPL", symbol: "AAPL", type: "Common Stock" },
      { description: "ALPHABET INC-CL C", displaySymbol: "GOOG", symbol: "GOOG", type: "Common Stock" },
    ];
    const hits = all.filter((r) => r.symbol.toLowerCase().includes(q) || r.description.toLowerCase().includes(q));
    return send(200, { count: hits.length, result: hits });
  }
  send(404, { error: "unknown finnhub mock path", path: url.pathname });
});

/* ---------------------------- Twelve Data :9902 --------------------------- */
const TD_FX = {
  "USD/SEK": "9.6123", "EUR/SEK": "11.042", "GBP/SEK": "12.881",
  "NOK/SEK": "0.9512", "DKK/SEK": "1.4812", "CHF/SEK": "11.91",
  "JPY/SEK": "0.0648", "CAD/SEK": "7.012", "AUD/SEK": "6.281",
};
const TD_STOCKS = {
  AAPL: { name: "Apple Inc", exchange: "NASDAQ", currency: "USD", close: "232.14", previous_close: "229.5" },
  GOOG: { name: "Alphabet Inc", exchange: "NASDAQ", currency: "USD", close: "196.8", previous_close: "194.2" },
};

const twelvedata = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost:9902");
  const send = (code, body) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const sym = url.searchParams.get("symbol") || "";
  if (url.pathname === "/quote") {
    if (TD_FX[sym]) {
      const [base, counter] = sym.split("/");
      return send(200, { symbol: sym, name: sym, exchange: "FOREX", currency: counter, datetime: new Date().toISOString(), close: TD_FX[sym], previous_close: TD_FX[sym], change: "0.0000", percent_change: "0.00", is_market_open: true });
    }
    const s = TD_STOCKS[sym];
    if (!s) return send(200, { status: "error", code: 404, message: `**symbol** not found: ${sym}` });
    return send(200, { symbol: sym, ...s, datetime: new Date().toISOString(), change: "0.00", percent_change: "0.00", is_market_open: true });
  }
  if (url.pathname === "/time_series") {
    const s = TD_STOCKS[sym];
    if (!s && !TD_FX[sym]) return send(200, { status: "error", code: 404, message: "not found" });
    const price = Number((s && s.close) || TD_FX[sym]);
    const values = [];
    for (let i = 0; i < 30; i++) {
      values.push({ datetime: new Date((now - i * 86400) * 1000).toISOString(), open: String(price), high: String(price), low: String(price), close: String(price - i * 0.1), volume: "1000000" });
    }
    return send(200, { meta: { symbol: sym, interval: "1day", currency: "USD", exchange: "NASDAQ" }, values, status: "ok" });
  }
  if (url.pathname === "/symbol_search") {
    return send(200, { data: [{ symbol: "AAPL", instrument_name: "Apple Inc", exchange: "NASDAQ", instrument_type: "Common Stock", currency: "USD", country: "United States" }], status: "ok" });
  }
  send(404, { error: "unknown td mock path", path: url.pathname });
});

finnhub.listen(9901, () => console.log("mock finnhub on :9901"));
twelvedata.listen(9902, () => console.log("mock twelvedata on :9902"));
