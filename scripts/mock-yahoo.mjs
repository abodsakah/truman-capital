// Mock Yahoo Finance server for offline development / pipeline testing.
// Usage: node scripts/mock-yahoo.mjs [port]   (default 9900)
// Then:  YAHOO_BASE_URL=http://localhost:9900 npx netlify dev
// Payload shapes mirror the real v8 chart / v1 search APIs.

import http from "node:http";

const PORT = Number(process.argv[2]) || 9900;
const now = Math.floor(Date.now() / 1000);

const SYMBOLS = {
  AAPL: { currency: "USD", price: 232.14, prev: 229.5, exchange: "NMS", name: "Apple Inc.", tz: "America/New_York" },
  "ERIC-B.ST": { currency: "SEK", price: 74.2, prev: 73.1, exchange: "STO", name: "Telefonaktiebolaget LM Ericsson (publ)", tz: "Europe/Stockholm" },
  "VOLV-B.ST": { currency: "SEK", price: 268.4, prev: 265.9, exchange: "STO", name: "AB Volvo (publ)", tz: "Europe/Stockholm" },
  MSFT: { currency: "USD", price: 505.2, prev: 501.0, exchange: "NMS", name: "Microsoft Corporation", tz: "America/New_York" },
  GOOG: { currency: "USD", price: 196.8, prev: 194.2, exchange: "NMS", name: "Alphabet Inc.", tz: "America/New_York" },
  "USDSEK=X": { currency: "SEK", price: 9.6123, prev: 9.598, exchange: "CCY", name: "USD/SEK", tz: "Europe/Stockholm" },
  "EURSEK=X": { currency: "SEK", price: 11.042, prev: 11.03, exchange: "CCY", name: "EUR/SEK", tz: "Europe/Stockholm" },
  "GBPSEK=X": { currency: "SEK", price: 12.881, prev: 12.87, exchange: "CCY", name: "GBP/SEK", tz: "Europe/Stockholm" },
  "NOKSEK=X": { currency: "SEK", price: 0.9512, prev: 0.9501, exchange: "CCY", name: "NOK/SEK", tz: "Europe/Stockholm" },
  "DKKSEK=X": { currency: "SEK", price: 1.4812, prev: 1.4801, exchange: "CCY", name: "DKK/SEK", tz: "Europe/Stockholm" },
};

function chartResponse(symbol, s) {
  const points = 30;
  const ts = [];
  const closes = [];
  for (let i = 0; i < points; i++) {
    ts.push(now - (points - i) * 300);
    const wobble = Math.sin(i / 4) * 0.004 * s.price;
    closes.push(Number((i === points - 1 ? s.price : s.prev + wobble).toFixed(4)));
  }
  return {
    chart: {
      result: [
        {
          meta: {
            currency: s.currency,
            symbol,
            exchangeName: s.exchange,
            instrumentType: "EQUITY",
            regularMarketPrice: s.price,
            chartPreviousClose: s.prev,
            previousClose: s.prev,
            regularMarketTime: now,
            gmtoffset: 7200,
            timezone: s.tz,
            exchangeTimezoneName: s.tz,
            longName: s.name,
            shortName: s.name.split(" ")[0],
            marketState: "REGULAR",
            dataGranularity: "5m",
            range: "1d",
            validRanges: ["1d", "5d", "1mo", "3mo", "6mo", "1y", "5y"],
          },
          timestamp: ts,
          indicators: {
            quote: [{ open: closes, high: closes, low: closes, close: closes, volume: closes.map(() => 1000000) }],
            adjclose: [{ adjclose: closes }],
          },
        },
      ],
      error: null,
    },
  };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const send = (code, body) => {
    res.writeHead(code, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };

  const chartMatch = url.pathname.match(/^\/v8\/finance\/chart\/(.+)$/);
  if (chartMatch) {
    const symbol = decodeURIComponent(chartMatch[1]);
    const s = SYMBOLS[symbol];
    if (!s) return send(404, { chart: { result: null, error: { code: "Not Found", description: `No data found, symbol may be delisted` } } });
    return send(200, chartResponse(symbol, s));
  }

  if (url.pathname === "/v1/finance/search") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    const all = [
      { symbol: "AAPL", shortname: "Apple Inc.", longname: "Apple Inc.", exchange: "NMS", exchDisp: "NASDAQ", quoteType: "EQUITY", typeDisp: "Equity" },
      { symbol: "ERIC-B.ST", shortname: "Ericsson B", longname: "Telefonaktiebolaget LM Ericsson (publ)", exchange: "STO", exchDisp: "Stockholm", quoteType: "EQUITY", typeDisp: "Equity" },
      { symbol: "VOLV-B.ST", shortname: "Volvo B", longname: "AB Volvo (publ)", exchange: "STO", exchDisp: "Stockholm", quoteType: "EQUITY", typeDisp: "Equity" },
      { symbol: "MSFT", shortname: "Microsoft", longname: "Microsoft Corporation", exchange: "NMS", exchDisp: "NASDAQ", quoteType: "EQUITY", typeDisp: "Equity" },
      { symbol: "GOOG", shortname: "Alphabet", longname: "Alphabet Inc.", exchange: "NMS", exchDisp: "NASDAQ", quoteType: "EQUITY", typeDisp: "Equity" },
    ];
    const hits = all.filter((r) => r.symbol.toLowerCase().includes(q) || r.longname.toLowerCase().includes(q));
    return send(200, { explains: [], count: hits.length, quotes: hits, news: [], nav: [], lists: [], researchReports: [], totalTime: 12, timeTakenForAlgowatchlist: 1 });
  }

  send(404, { error: "unknown mock path", path: url.pathname });
});

server.listen(PORT, () => console.log(`mock yahoo on :${PORT}`));
