/**
 * Finnhub client (free tier: 60 calls/min, real-time US stocks).
 *
 * - Quote:   GET /api/v1/quote?symbol=AAPL&token=KEY
 *            → {c, d, dp, h, l, o, pc, t} (c=current, pc=prev close, t=epoch)
 * - Candle:  GET /api/v1/stock/candle?symbol=..&resolution=D&from=..&to=..&token=KEY
 *            → {c:[], t:[], s:"ok"|"no_data"}; resolutions 1,5,15,30,60,D,W,M
 * - Search:  GET /api/v1/search?q=..&token=KEY
 *            → {count, result:[{description, displaySymbol, symbol, type}]}
 * - Profile: GET /api/v1/stock/profile2?symbol=..&token=KEY → {name}
 *
 * The quote endpoint lacks name/exchange/currency: US-routed symbols get
 * currency "USD", exchange "US", and the name from profile2 (cached 24h,
 * best-effort — a profile2 failure never blocks a quote, it falls back to
 * the symbol itself).
 *
 * A quote with c<=0 (Finnhub's all-zeros response for unknown symbols) maps
 * to UnknownSymbolError. Candle s:"no_data" → UnknownSymbolError.
 *
 * Test override: FINNHUB_BASE_URL sends all requests to `${base}<path>`
 * (single attempt, same parsing/error typing).
 */

import { baseOverride, getJson } from "./providerhttp";
import { UnknownSymbolError, UpstreamError } from "./yahoo";
import type { ChartData, ChartPoint, QuoteData, SearchResult } from "./yahoo";

const DEFAULT_BASE = "https://finnhub.io";
const PROFILE_TTL_MS = 24 * 3600 * 1000;

export function finnhubEnabled(): boolean {
  return Boolean(process.env.FINNHUB_API_KEY?.trim() || baseOverride("FINNHUB_BASE_URL"));
}

async function fhGet(path: string): Promise<unknown> {
  const base = baseOverride("FINNHUB_BASE_URL") ?? DEFAULT_BASE;
  const sep = path.includes("?") ? "&" : "?";
  const token = process.env.FINNHUB_API_KEY?.trim() ?? "";
  return getJson(`${base}${path}${sep}token=${encodeURIComponent(token)}`);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/* ------------------------------ profile (name) ---------------------------- */

const profileCache = new Map<string, { name: string; expires: number }>();

async function getProfileName(symbol: string): Promise<string> {
  const hit = profileCache.get(symbol);
  if (hit && hit.expires > Date.now()) return hit.name;
  try {
    const data = (await fhGet(`/api/v1/stock/profile2?symbol=${encodeURIComponent(symbol)}`)) as {
      name?: unknown;
    };
    const name = typeof data?.name === "string" && data.name ? data.name : symbol;
    profileCache.set(symbol, { name, expires: Date.now() + PROFILE_TTL_MS });
    return name;
  } catch {
    return symbol; // never block a quote on profile2 failure
  }
}

/* ---------------------------------- quote --------------------------------- */

export async function fhQuote(symbol: string, displaySymbol?: string): Promise<QuoteData> {
  const dsym = displaySymbol ?? symbol;
  const data = (await fhGet(`/api/v1/quote?symbol=${encodeURIComponent(symbol)}`)) as Record<string, unknown>;
  const c = num(data.c);
  if (!c || c <= 0) {
    throw new UnknownSymbolError(dsym, `finnhub: no price for ${symbol}`);
  }
  const pc = num(data.pc);
  const previousClose = pc && pc > 0 ? pc : c;
  const d = num(data.d);
  const dp = num(data.dp);
  const change = d ?? c - previousClose;
  const changePercent = dp ?? (previousClose > 0 ? (change / previousClose) * 100 : 0);
  const t = num(data.t);
  const name = await getProfileName(symbol);
  return {
    symbol: dsym,
    name,
    exchange: "US",
    currency: "USD",
    instrumentType: "EQUITY",
    price: c,
    previousClose,
    change,
    changePercent,
    marketState: "UNKNOWN",
    marketTime: t ? new Date(t * 1000).toISOString() : new Date().toISOString(),
  };
}

/* ---------------------------------- chart --------------------------------- */

const FH_RESOLUTION: Record<string, string> = { "5m": "5", "15m": "15", "1h": "60", "1d": "D", "1wk": "W" };
const RANGE_DAYS: Record<string, number> = { "1d": 1, "5d": 5, "1mo": 30, "3mo": 90, "6mo": 180, "1y": 365, "5y": 1825 };

export async function fhChart(symbol: string, range: string, interval: string, displaySymbol?: string): Promise<ChartData> {
  const dsym = displaySymbol ?? symbol;
  const resolution = FH_RESOLUTION[interval] ?? "D";
  const days = RANGE_DAYS[range] ?? 30;
  const to = Math.floor(Date.now() / 1000);
  const from = to - days * 86400;
  const data = (await fhGet(
    `/api/v1/stock/candle?symbol=${encodeURIComponent(symbol)}&resolution=${resolution}&from=${from}&to=${to}`,
  )) as { s?: unknown; c?: unknown; t?: unknown };

  if (data?.s === "no_data") {
    throw new UnknownSymbolError(dsym, `finnhub: no candle data for ${symbol}`);
  }
  if (data?.s !== "ok") {
    throw new UpstreamError(`finnhub candle status: ${String(data?.s)}`);
  }
  const closes = Array.isArray(data.c) ? data.c : [];
  const ts = Array.isArray(data.t) ? data.t : [];
  const points: ChartPoint[] = [];
  for (let i = 0; i < ts.length; i++) {
    const t = num(ts[i]);
    const close = num(closes[i]);
    if (t !== null && close !== null) points.push({ t, close });
  }
  if (points.length === 0) {
    throw new UnknownSymbolError(dsym, `finnhub: empty candle series for ${symbol}`);
  }
  const meta = await fhQuote(symbol, dsym);
  return { meta, points };
}

/* --------------------------------- search --------------------------------- */

export async function fhSearch(q: string): Promise<SearchResult[]> {
  const data = (await fhGet(`/api/v1/search?q=${encodeURIComponent(q)}`)) as {
    result?: Array<Record<string, unknown>>;
  };
  const arr = Array.isArray(data?.result) ? data.result : [];
  const out: SearchResult[] = [];
  for (const item of arr) {
    const symbol =
      (typeof item.displaySymbol === "string" && item.displaySymbol) ||
      (typeof item.symbol === "string" && item.symbol) ||
      "";
    if (!symbol) continue;
    out.push({
      symbol,
      name: typeof item.description === "string" && item.description ? item.description : symbol,
      exchange: "",
      type: typeof item.type === "string" ? item.type : "",
      currency: "",
    });
    if (out.length >= 10) break;
  }
  return out;
}
