/**
 * Server-side client for Yahoo Finance public endpoints.
 *
 * - Quotes/chart: GET https://query{1,2}.finance.yahoo.com/v8/finance/chart/{symbol}?range=..&interval=..
 * - Search:       GET https://query{1,2}.finance.yahoo.com/v1/finance/search?q=..
 *
 * Always sends a browser-like User-Agent. Parses defensively. Never fabricates
 * prices: missing data throws UnknownSymbolError (symbol-specific) and any
 * network/HTTP/parse failure throws UpstreamError (handler → 502).
 *
 * Resilience: Yahoo intermittently returns HTTP 429 (transient throttling).
 * Each request is attempted up to 3 times (initial + 2 retries, backoff
 * ~800ms then ~2000ms), alternating between the query1 and query2 hosts,
 * which serve identical paths. Each attempt has an ~8s timeout so a hung
 * Yahoo cannot stall trades. UpstreamError is thrown only after all
 * attempts fail; UnknownSymbolError (404 / "Not Found") is never retried.
 *
 * Test override: set env YAHOO_BASE_URL (e.g. http://localhost:9900) to point
 * all requests (v8 chart + v1 search) at a local mock instead of Yahoo.
 */

export class UpstreamError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "UpstreamError";
  }
}

export class UnknownSymbolError extends Error {
  constructor(readonly symbol: string, message?: string) {
    super(message ?? `unknown symbol: ${symbol}`);
    this.name = "UnknownSymbolError";
  }
}

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const CACHE_TTL_MS = 15_000; // contract: cache quotes/FX in-function for ≤15s

interface CacheEntry<T> {
  value: T;
  expires: number;
}

function cachedGet<T>(cache: Map<string, CacheEntry<T>>, key: string): T | null {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  if (hit) cache.delete(key);
  return null;
}

function cachedSet<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T): void {
  // Tiny LRU-ish behaviour: cap size by evicting the oldest-inserted key.
  if (cache.size >= 200 && !cache.has(key)) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(key, { value, expires: Date.now() + CACHE_TTL_MS });
}

/* ------------------------------ low-level fetch --------------------------- */

/** query1 and query2 serve identical paths for both v8 chart and v1 search. */
const YAHOO_HOSTS = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"] as const;

const MAX_ATTEMPTS = 3; // initial + 2 retries
const BACKOFF_MS = [800, 2000]; // delay before retry #1 and #2
const ATTEMPT_TIMEOUT_MS = 8000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Retryable: transient throttling, server errors, network failures, timeouts. */
function isRetryable(status: number | null): boolean {
  if (status === null) return true; // network error / aborted timeout
  return status === 429 || status >= 500;
}

async function fetchOnce(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "user-agent": UA, accept: "application/json" },
      signal: controller.signal,
    });
  } catch (e) {
    const timedOut = controller.signal.aborted;
    throw new AttemptError(null, timedOut ? `timeout after ${ATTEMPT_TIMEOUT_MS}ms: ${url}` : `fetch failed: ${url}`, e);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    if (res.status === 404) throw new UnknownSymbolError(url, `yahoo 404: ${url}`);
    throw new AttemptError(res.status, `yahoo HTTP ${res.status}: ${url}`);
  }
  try {
    return await res.json();
  } catch (e) {
    // Malformed JSON from an upstream proxy/CDN is treated as retryable.
    throw new AttemptError(null, `yahoo returned invalid JSON: ${url}`, e);
  }
}

/** Internal per-attempt failure; carries the HTTP status (null = network/timeout/parse). */
class AttemptError extends Error {
  constructor(readonly status: number | null, message: string, readonly cause?: unknown) {
    super(message);
    this.name = "AttemptError";
  }
}

/**
 * Shared low-level GET for all Yahoo endpoints. `path` starts with "/v8/" or
 * "/v1/" (query string included). Alternates query1/query2 hosts per attempt,
 * retries 429/5xx/network/timeout up to 2 times with backoff, and throws
 * UpstreamError only after every attempt failed. UnknownSymbolError
 * propagates immediately without retry.
 *
 * Testability override: when process.env.YAHOO_BASE_URL is set (e.g.
 * "http://localhost:9900"), ALL requests go to `${base}${path}` instead of
 * the query1/query2 rotation, with a single attempt (no retry/backoff).
 * Response parsing, error typing, the 8s timeout, and the User-Agent are
 * identical in both modes. Evaluated per call so it can be toggled ad hoc.
 */
async function yahooGet(path: string): Promise<unknown> {
  const base = process.env.YAHOO_BASE_URL?.trim().replace(/\/+$/, "");
  if (base) {
    const url = `${base}${path}`;
    try {
      return await fetchOnce(url);
    } catch (e) {
      if (e instanceof UnknownSymbolError) throw e;
      if (e instanceof AttemptError) throw new UpstreamError(e.message, e.cause ?? e);
      throw new UpstreamError(`unexpected: ${url}`, e);
    }
  }

  let last: AttemptError | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (attempt > 0) await sleep(BACKOFF_MS[attempt - 1] ?? BACKOFF_MS[BACKOFF_MS.length - 1]);
    const host = YAHOO_HOSTS[attempt % YAHOO_HOSTS.length];
    const url = `https://${host}${path}`;
    try {
      return await fetchOnce(url);
    } catch (e) {
      if (e instanceof UnknownSymbolError) throw e; // never retry symbol-level failures
      const attemptErr = e instanceof AttemptError ? e : new AttemptError(null, `unexpected: ${url}`, e);
      last = attemptErr;
      if (!isRetryable(attemptErr.status)) {
        throw new UpstreamError(attemptErr.message, attemptErr.cause ?? attemptErr);
      }
      // retryable: continue to next attempt (next host, after backoff)
    }
  }
  throw new UpstreamError(
    `yahoo unavailable after ${MAX_ATTEMPTS} attempts (${last?.message ?? "unknown error"})`,
    last?.cause ?? last ?? undefined,
  );
}

/* ---------------------------------- chart --------------------------------- */

export interface ChartPoint {
  /** epoch seconds */
  t: number;
  close: number;
}

export interface QuoteData {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  instrumentType: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  marketState: string;
  /** ISO time of quote */
  marketTime: string;
}

export interface ChartData {
  meta: QuoteData;
  points: ChartPoint[];
}

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function parseMeta(symbol: string, meta: Record<string, unknown>): QuoteData {
  const price = meta.regularMarketPrice;
  if (!isNum(price) || price <= 0) {
    throw new UnknownSymbolError(symbol, `no regularMarketPrice for ${symbol}`);
  }
  // previousClose: fall back to chartPreviousClose; as a last resort use price
  // (change 0) rather than inventing a number.
  const prevRaw = isNum(meta.previousClose) ? meta.previousClose : meta.chartPreviousClose;
  const previousClose = isNum(prevRaw) && prevRaw > 0 ? prevRaw : price;
  const change = price - previousClose;
  const changePercent = previousClose > 0 ? (change / previousClose) * 100 : 0;
  const rmt = meta.regularMarketTime;
  return {
    symbol: typeof meta.symbol === "string" ? meta.symbol : symbol,
    name:
      (typeof meta.longName === "string" && meta.longName) ||
      (typeof meta.shortName === "string" && meta.shortName) ||
      symbol,
    exchange:
      (typeof meta.fullExchangeName === "string" && meta.fullExchangeName) ||
      (typeof meta.exchangeName === "string" && meta.exchangeName) ||
      "",
    currency: typeof meta.currency === "string" && meta.currency ? meta.currency : "SEK",
    instrumentType: typeof meta.instrumentType === "string" ? meta.instrumentType : "",
    price,
    previousClose,
    change,
    changePercent,
    marketState: typeof meta.marketState === "string" ? meta.marketState : "UNKNOWN",
    marketTime: isNum(rmt) ? new Date(rmt * 1000).toISOString() : new Date().toISOString(),
  };
}

/**
 * Fetch chart data (meta + close series). Not cached — callers that only need
 * the meta should use getQuote() which is cached for 15s.
 */
export async function fetchChart(symbol: string, range: string, interval: string): Promise<ChartData> {
  const path =
    `/v8/finance/chart/${encodeURIComponent(symbol)}` +
    `?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`;
  const data = (await yahooGet(path)) as {
    chart?: {
      result?: Array<{
        meta?: Record<string, unknown>;
        timestamp?: number[];
        indicators?: { quote?: Array<{ close?: Array<number | null> }> };
      }>;
      error?: { code?: string; description?: string } | null;
    };
  };

  const chartErr = data?.chart?.error;
  if (chartErr) {
    const code = chartErr.code ?? "";
    const desc = chartErr.description ?? "";
    if (/not found/i.test(code) || /no (data|symbol)/i.test(desc) || /not found/i.test(desc)) {
      throw new UnknownSymbolError(symbol, desc || code);
    }
    throw new UpstreamError(`yahoo chart error for ${symbol}: ${code} ${desc}`);
  }

  const result = data?.chart?.result?.[0];
  if (!result || typeof result.meta !== "object" || result.meta === null) {
    throw new UnknownSymbolError(symbol, `no chart result for ${symbol}`);
  }

  const meta = parseMeta(symbol, result.meta);

  const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
  const closes = result.indicators?.quote?.[0]?.close ?? [];
  const points: ChartPoint[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    const close = closes[i];
    if (isNum(t) && isNum(close)) points.push({ t, close });
  }

  return { meta, points };
}

/* ---------------------------------- quote --------------------------------- */

const quoteCache = new Map<string, CacheEntry<QuoteData>>();

/**
 * Quote from the chart API meta object. Cached for 15s unless `fresh` is set
 * (trade executions always pass fresh=true to bypass the cache). A fresh fetch
 * still populates the cache so follow-up reads reuse it.
 */
export async function getQuote(symbol: string, opts?: { fresh?: boolean }): Promise<QuoteData> {
  const key = symbol.toUpperCase();
  if (!opts?.fresh) {
    const hit = cachedGet(quoteCache, key);
    if (hit) return hit;
  }
  const { meta } = await fetchChart(symbol, "1d", "1d");
  cachedSet(quoteCache, key, meta);
  return meta;
}

/* --------------------------------- search --------------------------------- */

export interface SearchResult {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
  currency: string;
}

export async function searchSymbols(q: string): Promise<SearchResult[]> {
  const path =
    `/v1/finance/search?q=${encodeURIComponent(q)}` +
    `&quotesCount=10&newsCount=0&listsCount=0&enableFuzzyQuery=false`;
  const data = (await yahooGet(path)) as {
    quotes?: Array<Record<string, unknown>>;
  };
  const quotes = Array.isArray(data?.quotes) ? data.quotes : [];
  const out: SearchResult[] = [];
  for (const item of quotes) {
    const symbol = typeof item.symbol === "string" ? item.symbol : "";
    if (!symbol) continue;
    out.push({
      symbol,
      name:
        (typeof item.longname === "string" && item.longname) ||
        (typeof item.shortname === "string" && item.shortname) ||
        symbol,
      exchange:
        (typeof item.exchDisp === "string" && item.exchDisp) ||
        (typeof item.exchange === "string" && item.exchange) ||
        "",
      type:
        (typeof item.typeDisp === "string" && item.typeDisp) ||
        (typeof item.quoteType === "string" && item.quoteType) ||
        "",
      currency: typeof item.currency === "string" ? item.currency : "",
    });
    if (out.length >= 10) break; // contract: max 10
  }
  return out;
}
