import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, TOKEN_EVENT } from "./api";

/**
 * Polls an async fetcher immediately and every `intervalMs`.
 * Re-runs when any entry in `deps` changes. Returns refresh() to force a refetch.
 */
export function usePolling<T>(
  fetcher: () => Promise<T>,
  intervalMs: number,
  deps: readonly unknown[] = [],
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [tick, setTick] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    let alive = true;
    let inFlight = false;
    const run = () => {
      if (inFlight) return;
      inFlight = true;
      fetcherRef
        .current()
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError(null);
          setLoaded(true);
        })
        .catch((e: unknown) => {
          if (!alive) return;
          setError(e instanceof ApiError ? e : new ApiError(0, "unknown", null));
          setLoaded(true);
        })
        .finally(() => {
          inFlight = false;
        });
    };
    run();
    const id = setInterval(run, intervalMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, tick, ...deps]);

  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, loaded, refresh };
}

/** Increments whenever tokens change in localStorage (settings dialog / inline prompt). */
export function useTokenVersion(): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    const bump = () => setV((x) => x + 1);
    window.addEventListener(TOKEN_EVENT, bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener(TOKEN_EVENT, bump);
      window.removeEventListener("storage", bump);
    };
  }, []);
  return v;
}
