/**
 * Twelve Data client (free tier: 800 credits/day, 8 credits/min; real-time
 * US + forex + crypto; international coverage limited).
 *
 * - Quote:       GET /quote?symbol=AAPL&apikey=KEY
 *                → {name, symbol, exchange, currency, datetime, close,
 *                   previous_close, change, percent_change, is_market_open}
 *                Forex pairs: symbol=USD/SEK
 * - Time series: GET /time_series?symbol=..&interval=1day&outputsize=..&apikey=KEY
 *                → {values:[{datetime, open, high, low, close, volume}]}
 *                NEWEST FIRST — reversed here to oldest-first (Yahoo shape).
 *                Intervals: 1min,5min,15min,30min,45min,1h,2h,4h,1day,1week,1month
 * - Search:      GET /symbol_search?symbol=..&outputsize=10&apikey=KEY
 *                → {data:[{symbol, instrument_name, exchange, currency, instrument_type}]}
 *
 * IMPORTANT: TD errors come back HTTP 200 with
 * {"status":"error","code":N,"message":"..."}:
 * - 429 = credits exhausted → UpstreamError (router falls through
 *   immediately — no sleep/retry; credits reset each minute but trades
 *   shouldn't wait)
 * - 404 / "symbol not found" → UnknownSymbolError
 * - 401/403 = bad key → UpstreamError (NOT unknown)
 *
 * Test override: TWELVEDATA_BASE_URL sends all requests to `${base}<path>`
 * (single attempt, same parsing/error typing).
 */

import { baseOverride, getJson } from "./providerhttp";
import { UnknownSymbolError, UpstreamError } from "./yahoo";
import type { ChartData, ChartPoint, QuoteData, SearchResult } from "./yahoo";

const DEFAULT_BASE = "https://api.twelvedata.com";

export function twelvedataEnabled(): boolean {
  return Boolean(process.env.TWELVEDATA_API_KEY?.trim() || baseOverride("TWELVEDATA_BASE_URL"));
}

async function tdGetRaw(path: string): Promise<unknown> {
  const base = baseOverride("TWELVEDATA_BASE_URL") ?? DEFAULT_BASE;
  const sep = path.includes("?") ? "&" : "?";
  const key = process.env.TWELVEDATA_API_KEY?.trim() ?? "";
  return getJson(`${base}${path}${sep}apikey=${encodeURIComponent(key)}`);
}

function checkTdError(obj: Record<string, unknown>, symbolForError: string): void {
  if (obj.status !== "error") return;
  const code = typeof obj.code === "number" ? obj.code : Number(obj.code);
  const message = typeof obj.message === "string" ? obj.message : "";
  if (code === 429) {
    throw new UpstreamError(`twelvedata credits exhausted: ${message}`);
  }
  if (code === 404 || /not found/i.test(message)) {
    throw new UnknownSymbolError(symbolForError, `twelvedata: ${message || "symbol not found"}`);
  }
  if (code === 401 || code === 403) {
    throw new UpstreamError(`twelvedata auth error (${code}): ${message}`);
  }
  throw new UpstreamError(`twelvedata error (${code}): ${message}`);
}

async function tdGet(path: string, symbolForError: string): Promise<Record<string, unknown>> {
  const raw = await tdGetRaw(path);
  if (typeof raw !== "object" || raw === null) {
    throw new UpstreamError("twelvedata: unexpected non-object response");
  }
  const obj = raw as Record<string, unknown>;
  checkTdError(obj, symbolForError);
  return obj;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number.parseFloat(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * TD datetimes are documented as "2024-01-02" or "2024-01-02 14:30:00"
 * (treated as UTC here). Be liberal: also accept full ISO-8601 strings with a
 * "T" separator and optional Z/offset (some feeds/mocks emit those).
 */
function parseDatetime(s: string): number | null {
  if (!s) return null;
  let candidate: string;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    candidate = `${s}T00:00:00Z`; // date only
  } else if (/^\d{4}-\d{2}-\d{2} \d/.test(s)) {
    candidate = `${s.replace(" ", "T")}Z`; // TD "YYYY-MM-DD HH:MM:SS" → UTC
  } else {
    candidate = s; // already ISO-8601 (T separator, maybe Z/offset)
  }
  const ms = Date.parse(candidate);
  return Number.isFinite(ms) ? ms : null;
}

/* ---------------------------------- quote --------------------------------- */

export async function tdQuote(symbol: string, displaySymbol?: string): Promise<QuoteData> {
  const dsym = displaySymbol ?? symbol;
  const data = await tdGet(`/quote?symbol=${encodeURIComponent(symbol)}`, dsym);
  const price = num(data.close);
  if (price === null || price <= 0) {
    throw new UnknownSymbolError(dsym, `twelvedata: no close for ${symbol}`);
  }
  const prev = num(data.previous_close);
  const previousClose = prev !== null && prev > 0 ? prev : price;
  const chg = num(data.change);
  const pct = num(data.percent_change);
  const change = chg ?? price - previousClose;
  const changePercent = pct ?? (previousClose > 0 ? (change / previousClose) * 100 : 0);
  const ms = parseDatetime(str(data.datetime));
  const isOpen = data.is_market_open;
  // Forex quotes may omit currency; derive the counter currency from the pair.
  const counter = symbol.includes("/") ? symbol.split("/")[1] : "";
  return {
    symbol: dsym,
    name: str(data.name) || dsym,
    exchange: str(data.exchange),
    currency: str(data.currency) || counter || "USD",
    instrumentType: str(data.instrument_type),
    price,
    previousClose,
    change,
    changePercent,
    marketState: isOpen === true ? "REGULAR" : isOpen === false ? "CLOSED" : "UNKNOWN",
    marketTime: ms !== null ? new Date(ms).toISOString() : new Date().toISOString(),
  };
}

/* ---------------------------------- chart --------------------------------- */

const TD_INTERVAL: Record<string, string> = { "5m": "5min", "15m": "15min", "1h": "1h", "1d": "1day", "1wk": "1week" };
const RANGE_DAYS: Record<string, number> = { "1d": 1, "5d": 5, "1mo": 30, "3mo": 90, "6mo": 180, "1y": 365, "5y": 1825 };
const TD_POINTS_PER_DAY: Record<string, number> = { "5m": 78, "15m": 26, "1h": 7, "1d": 1, "1wk": 0.2 };

export async function tdChart(symbol: string, range: string, interval: string, displaySymbol?: string): Promise<ChartData> {
  const dsym = displaySymbol ?? symbol;
  const tdInterval = TD_INTERVAL[interval] ?? "1day";
  const days = RANGE_DAYS[range] ?? 30;
  const perDay = TD_POINTS_PER_DAY[interval] ?? 1;
  const outputsize = Math.max(1, Math.min(500, Math.ceil(days * perDay)));
  const data = await tdGet(
    `/time_series?symbol=${encodeURIComponent(symbol)}&interval=${tdInterval}&outputsize=${outputsize}`,
    dsym,
  );
  const values = Array.isArray(data.values) ? (data.values as Array<Record<string, unknown>>) : [];
  const points: ChartPoint[] = [];
  for (const v of values) {
    const ms = parseDatetime(str(v.datetime));
    const close = num(v.close);
    if (ms !== null && close !== null) points.push({ t: Math.floor(ms / 1000), close });
  }
  if (points.length === 0) {
    throw new UnknownSymbolError(dsym, `twelvedata: no time series for ${symbol}`);
  }
  points.reverse(); // TD returns NEWEST FIRST → normalize to oldest-first
  const meta = await tdQuote(symbol, dsym);
  return { meta, points };
}

/* --------------------------------- search --------------------------------- */

export async function tdSearch(q: string): Promise<SearchResult[]> {
  const data = await tdGet(`/symbol_search?symbol=${encodeURIComponent(q)}&outputsize=10`, q);
  const arr = Array.isArray(data.data) ? (data.data as Array<Record<string, unknown>>) : [];
  const out: SearchResult[] = [];
  for (const item of arr) {
    const symbol = str(item.symbol);
    if (!symbol) continue;
    out.push({
      symbol,
      name: str(item.instrument_name) || symbol,
      exchange: str(item.exchange),
      type: str(item.instrument_type),
      currency: str(item.currency),
    });
    if (out.length >= 10) break;
  }
  return out;
}
