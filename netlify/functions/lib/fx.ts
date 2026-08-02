/**
 * FX conversion into SEK via the provider router on `{CCY}SEK=X` pairs.
 * SEK itself is always 1. Rates are cached in module scope: 15s when served
 * by Yahoo, 120s when served by Twelve Data (per-minute credit budget —
 * DEFAULT_FX_CURRENCIES has 9 pairs > 8 credits/min, so the tolerant /api/fx
 * endpoint may return a partial set on first call and fill in on later
 * calls; getFxRates is already failure-tolerant per pair).
 */

import { fetchChart, UpstreamError } from "./providers";

// Default FX set for /api/fx. Kept at 5 so a cold function instance stays
// under Twelve Data's free-tier 8 credits/minute burst limit; any other
// currency is still resolved dynamically (and cached) when a quote/holding
// actually needs it.
export const DEFAULT_FX_CURRENCIES = ["USD", "EUR", "GBP", "NOK", "DKK"];

const FX_TTL_MS = 15_000;
const FX_TTL_TWELVEDATA_MS = 120_000;

export interface FxEntry {
  rate: number;
  /** epoch ms when the rate was fetched from upstream */
  fetchedAt: number;
  expires: number;
}

const fxCache = new Map<string, FxEntry>();

/**
 * SEK per 1 unit of `currency`. Unknown currencies are resolved dynamically
 * via `{CCY}SEK=X`. Throws UpstreamError when no provider has a usable rate.
 */
export async function getFxRate(currency: string, opts?: { fresh?: boolean }): Promise<FxEntry> {
  const ccy = (currency || "SEK").toUpperCase();
  if (ccy === "SEK") {
    return { rate: 1, fetchedAt: Date.now(), expires: Date.now() + FX_TTL_MS };
  }
  const now = Date.now();
  if (!opts?.fresh) {
    const hit = fxCache.get(ccy);
    if (hit && hit.expires > now) return hit;
  }
  const { meta, points, provider } = await fetchChart(`${ccy}SEK=X`, "5d", "1d");
  let rate = meta.price;
  if (!Number.isFinite(rate) || rate <= 0) {
    // Defensive fallback: last available close in the series.
    const last = points.length ? points[points.length - 1].close : NaN;
    rate = last;
  }
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new UpstreamError(`no FX rate available for ${ccy}SEK=X`);
  }
  const ttl = provider === "twelvedata" ? FX_TTL_TWELVEDATA_MS : FX_TTL_MS;
  const entry: FxEntry = { rate, fetchedAt: now, expires: now + ttl };
  fxCache.set(ccy, entry);
  return entry;
}

/** Fetch rates for many currencies in parallel; tolerant of per-pair failures
 *  (missing/failed currencies are simply absent from the result map). */
export async function getFxRates(currencies: string[]): Promise<Map<string, FxEntry>> {
  const unique = [...new Set(currencies.map((c) => (c || "SEK").toUpperCase()))];
  const settled = await Promise.allSettled(unique.map(async (c) => [c, await getFxRate(c)] as const));
  const out = new Map<string, FxEntry>();
  for (const r of settled) if (r.status === "fulfilled") out.set(r.value[0], r.value[1]);
  return out;
}

/** Latest fetch time across entries, as ISO string (defaults to now). */
export function fxTimestamp(entries: Iterable<FxEntry>): string {
  let max = 0;
  for (const e of entries) if (e.fetchedAt > max) max = e.fetchedAt;
  return new Date(max || Date.now()).toISOString();
}
