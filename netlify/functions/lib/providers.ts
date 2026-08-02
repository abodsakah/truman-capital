/**
 * Multi-provider market data router. This is the PUBLIC interface used by
 * handlers and lib/fx.ts — same signatures and shapes as the old Yahoo-only
 * layer: getQuote(symbol, {fresh}), fetchChart(symbol, range, interval),
 * searchSymbols(q), plus the shared UnknownSymbolError/UpstreamError types.
 *
 * Routing per request:
 * - FX pairs (/^[A-Z]{6}=X$/, e.g. USDSEK=X): Twelve Data (if configured,
 *   mapped to "USD/SEK") → Yahoo.
 * - US symbols (no "." and no "=", e.g. AAPL, BRK-B): Finnhub (if configured)
 *   → Twelve Data (if configured) → Yahoo.
 * - International symbols (contain ".", e.g. ERIC-B.ST): Yahoo → Twelve Data
 *   (if configured, exchange suffix stripped, e.g. "ERIC-B").
 * - Search: Yahoo → Twelve Data → Finnhub (first success wins, no merging).
 *
 * Fallback semantics: providers are tried in order, first success wins. An
 * UnknownSymbolError does NOT stop the chain (another provider may know the
 * symbol) — it is remembered. If every provider failed: UpstreamError when at
 * least one failure was upstream (rate limit, network, 5xx, bad key...);
 * UnknownSymbolError only when all failures were "unknown".
 *
 * Quotes are cached provider-agnostic for 15s (cache stores the final
 * QuoteData; {fresh:true} bypasses, used by trade executions). Returned
 * QuoteData/ChartData meta symbols are normalized to the requested symbol so
 * holdings lookups stay consistent regardless of which provider answered.
 */

import { fhChart, fhQuote, fhSearch, finnhubEnabled } from "./finnhub";
import { tdChart, tdQuote, tdSearch, twelvedataEnabled } from "./twelvedata";
import { fetchChart as yahooChart, searchSymbols as yahooSearch } from "./yahoo";
import { UnknownSymbolError, UpstreamError } from "./yahoo";
import type { ChartData, ChartPoint, QuoteData, SearchResult } from "./yahoo";

export { UnknownSymbolError, UpstreamError };
export type { ChartData, ChartPoint, QuoteData, SearchResult } from "./yahoo";

export type ProviderName = "yahoo" | "finnhub" | "twelvedata";

/** ChartData plus the provider that actually served it (used by lib/fx.ts
 *  for provider-aware cache TTLs; handlers ignore it). */
export interface RoutedChartData extends ChartData {
  provider: ProviderName;
}

/* ------------------------------ classification ---------------------------- */

export function isFxPair(symbol: string): boolean {
  return /^[A-Z]{6}=X$/i.test(symbol);
}

export function isUsSymbol(symbol: string): boolean {
  return !symbol.includes(".") && !symbol.includes("=");
}

/** Map our symbol to the Twelve Data symbol: USDSEK=X → USD/SEK, ERIC-B.ST → ERIC-B. */
function tdSymbolFor(symbol: string): string {
  if (isFxPair(symbol)) {
    const base = symbol.slice(0, 3).toUpperCase();
    const quote = symbol.slice(3, 6).toUpperCase();
    return `${base}/${quote}`;
  }
  return symbol.split(".")[0];
}

/** Raw Yahoo quote without touching Yahoo's internal cache (we cache here). */
async function yahooQuoteRaw(symbol: string): Promise<QuoteData> {
  const { meta } = await yahooChart(symbol, "1d", "1d");
  return meta;
}

/* --------------------------------- chaining ------------------------------- */

interface ProviderCall<T> {
  name: ProviderName;
  run: () => Promise<T>;
}

async function chain<T>(calls: ProviderCall<T>[]): Promise<{ value: T; provider: ProviderName }> {
  const unknowns: UnknownSymbolError[] = [];
  const upstreams: UpstreamError[] = [];
  for (const call of calls) {
    try {
      return { value: await call.run(), provider: call.name };
    } catch (e) {
      if (e instanceof UnknownSymbolError) {
        unknowns.push(e); // remembered — does not stop the chain
      } else if (e instanceof UpstreamError) {
        upstreams.push(e);
      } else {
        upstreams.push(new UpstreamError(`provider ${call.name} failed`, e));
      }
    }
  }
  // Any upstream failure means we cannot be sure the symbol is unknown.
  if (upstreams.length > 0) throw upstreams[0];
  if (unknowns.length > 0) throw unknowns[0];
  throw new UpstreamError("all market data providers failed");
}

function quoteChain(symbol: string): ProviderCall<QuoteData>[] {
  const calls: ProviderCall<QuoteData>[] = [];
  if (isFxPair(symbol)) {
    if (twelvedataEnabled()) calls.push({ name: "twelvedata", run: () => tdQuote(tdSymbolFor(symbol), symbol) });
    calls.push({ name: "yahoo", run: () => yahooQuoteRaw(symbol) });
  } else if (isUsSymbol(symbol)) {
    if (finnhubEnabled()) calls.push({ name: "finnhub", run: () => fhQuote(symbol, symbol) });
    if (twelvedataEnabled()) calls.push({ name: "twelvedata", run: () => tdQuote(symbol, symbol) });
    calls.push({ name: "yahoo", run: () => yahooQuoteRaw(symbol) });
  } else {
    // International: Yahoo first, Twelve Data with suffix stripped as fallback.
    calls.push({ name: "yahoo", run: () => yahooQuoteRaw(symbol) });
    if (twelvedataEnabled()) calls.push({ name: "twelvedata", run: () => tdQuote(tdSymbolFor(symbol), symbol) });
  }
  return calls;
}

function chartChain(symbol: string, range: string, interval: string): ProviderCall<ChartData>[] {
  const calls: ProviderCall<ChartData>[] = [];
  if (isFxPair(symbol)) {
    if (twelvedataEnabled()) {
      calls.push({ name: "twelvedata", run: () => tdChart(tdSymbolFor(symbol), range, interval, symbol) });
    }
    calls.push({ name: "yahoo", run: () => yahooChart(symbol, range, interval) });
  } else if (isUsSymbol(symbol)) {
    if (finnhubEnabled()) calls.push({ name: "finnhub", run: () => fhChart(symbol, range, interval, symbol) });
    if (twelvedataEnabled()) calls.push({ name: "twelvedata", run: () => tdChart(symbol, range, interval, symbol) });
    calls.push({ name: "yahoo", run: () => yahooChart(symbol, range, interval) });
  } else {
    calls.push({ name: "yahoo", run: () => yahooChart(symbol, range, interval) });
    if (twelvedataEnabled()) {
      calls.push({ name: "twelvedata", run: () => tdChart(tdSymbolFor(symbol), range, interval, symbol) });
    }
  }
  return calls;
}

/* ------------------------------ public interface -------------------------- */

const QUOTE_CACHE_TTL_MS = 15_000;
const quoteCache = new Map<string, { value: QuoteData; expires: number }>();

/**
 * Live quote, routed across providers. Cached 15s provider-agnostically;
 * {fresh:true} bypasses the cache (trade executions) and repopulates it.
 */
export async function getQuote(symbol: string, opts?: { fresh?: boolean }): Promise<QuoteData> {
  const key = symbol.toUpperCase();
  if (!opts?.fresh) {
    const hit = quoteCache.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;
    if (hit) quoteCache.delete(key);
  }
  const { value } = await chain(quoteChain(symbol));
  const quote: QuoteData = { ...value, symbol }; // normalize to requested symbol
  quoteCache.set(key, { value: quote, expires: Date.now() + QUOTE_CACHE_TTL_MS });
  return quote;
}

/** Historical chart, routed across providers with the same fallback chain. */
export async function fetchChart(symbol: string, range: string, interval: string): Promise<RoutedChartData> {
  const { value, provider } = await chain(chartChain(symbol, range, interval));
  return { ...value, meta: { ...value.meta, symbol }, provider };
}

/** Symbol search: Yahoo first (keyless, best coverage), then TD, then Finnhub. */
export async function searchSymbols(q: string): Promise<SearchResult[]> {
  const calls: ProviderCall<SearchResult[]>[] = [{ name: "yahoo", run: () => yahooSearch(q) }];
  if (twelvedataEnabled()) calls.push({ name: "twelvedata", run: () => tdSearch(q) });
  if (finnhubEnabled()) calls.push({ name: "finnhub", run: () => fhSearch(q) });
  const { value } = await chain(calls);
  return value;
}
