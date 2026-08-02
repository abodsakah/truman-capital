/**
 * Shared single-attempt JSON GET for the keyed providers (Finnhub, Twelve
 * Data). Browser-like User-Agent, ~8s AbortController timeout, error typing
 * identical to the Yahoo client: HTTP 404 → UnknownSymbolError, everything
 * else (429/5xx/network/timeout/parse) → UpstreamError. No retries — the
 * provider router in providers.ts handles fall-through.
 *
 * URLs may carry API keys in the query string; keys are redacted from all
 * error messages.
 */

import { UnknownSymbolError, UpstreamError } from "./yahoo";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const ATTEMPT_TIMEOUT_MS = 8000;

/** Redact api keys/tokens from URLs before they land in error messages/logs. */
function sanitize(url: string): string {
  return url.replace(/([?&](?:token|apikey|api_key)=)[^&]*/gi, "$1***");
}

export async function getJson(url: string): Promise<unknown> {
  const shown = sanitize(url);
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
    throw new UpstreamError(
      timedOut ? `timeout after ${ATTEMPT_TIMEOUT_MS}ms: ${shown}` : `fetch failed: ${shown}`,
      e,
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    if (res.status === 404) throw new UnknownSymbolError(shown, `HTTP 404: ${shown}`);
    throw new UpstreamError(`HTTP ${res.status}: ${shown}`);
  }
  try {
    return await res.json();
  } catch (e) {
    throw new UpstreamError(`invalid JSON: ${shown}`, e);
  }
}

/** Trim + strip trailing slashes; undefined when unset/empty. */
export function baseOverride(envName: string): string | undefined {
  const v = process.env[envName]?.trim();
  return v ? v.replace(/\/+$/, "") : undefined;
}
