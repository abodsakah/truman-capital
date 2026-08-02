/**
 * Shared JSON response helpers for all function handlers.
 */

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export function err(status: number, code: string, extra?: Record<string, unknown>): Response {
  return json({ error: code, ...(extra ?? {}) }, status);
}

/** Uniform wrapper: map typed lib errors to contract error responses. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    // Lazy import avoidance: check by name to keep http.ts dependency-free.
    if (e instanceof Error && e.name === "UpstreamError") {
      return err(502, "upstream_unavailable");
    }
    if (e instanceof Error && e.name === "UnknownSymbolError") {
      return err(404, "unknown_symbol");
    }
    console.error("unhandled handler error", e);
    return err(500, "internal_error");
  }
}
