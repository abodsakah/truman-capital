import { useEffect, useState } from "react";
import { Search, TriangleAlert } from "lucide-react";
import { ApiError, searchSymbols } from "../lib/api";
import type { SearchResult } from "../lib/types";
import { Panel } from "./Panel";
import { SymbolDetail } from "./SymbolDetail";

export function Watchlist() {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<ApiError | null>(null);
  const [selected, setSelected] = useState<SearchResult | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(id);
  }, [query]);

  useEffect(() => {
    if (!debounced) {
      setResults([]);
      setSearchError(null);
      return;
    }
    let alive = true;
    setSearching(true);
    searchSymbols(debounced)
      .then((r) => {
        if (!alive) return;
        setResults(r.results);
        setSearchError(null);
        setSearching(false);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setResults([]);
        setSearchError(e instanceof ApiError ? e : new ApiError(0, "unknown", null));
        setSearching(false);
      });
    return () => {
      alive = false;
    };
  }, [debounced]);

  return (
    <Panel
      title="Watchlist / explorer"
      right={<span className="text-[11px] text-dim">public — no token needed</span>}
    >
      <div className="border-b border-line px-3 py-2">
        <div className="flex items-center gap-2 border border-line2 bg-bg px-2">
          <Search size={16} className="shrink-0 text-dim" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search symbols — try AAPL, ERIC-B.ST, Volvo…"
            className="h-8 w-full bg-transparent text-xs text-fg outline-none placeholder:text-dim"
          />
        </div>
      </div>
      {debounced === "" ? (
        <div className="flex h-32 items-center justify-center text-xs text-dim">
          Search any symbol to see a live quote and SEK chart.
        </div>
      ) : searching ? (
        <div className="flex h-32 items-center justify-center text-xs text-dim">Searching…</div>
      ) : searchError ? (
        <div className="flex h-32 flex-col items-center justify-center gap-1.5 px-4 text-center">
          {searchError.isUpstream || searchError.isNetwork ? (
            <>
              <TriangleAlert size={16} className="text-acc" />
              <span className="text-xs text-fg">
                Market data provider temporarily unavailable — try again in a moment.
              </span>
              <span className="text-[10px] text-dim">
                This is a provider/rate-limit issue, not a missing symbol.
              </span>
            </>
          ) : searchError.isUnauthorized ? (
            <span className="text-xs text-fg">
              Search unauthorized — check your access tokens in settings (gear icon).
            </span>
          ) : (
            <span className="text-xs text-fg">Search failed ({searchError.code}).</span>
          )}
        </div>
      ) : results.length === 0 ? (
        <div className="flex h-32 items-center justify-center text-xs text-dim">
          No results for “{debounced}”.
        </div>
      ) : (
        <ul className="scroll-slim max-h-[300px] overflow-y-auto">
          {results.map((r) => (
            <li key={`${r.symbol}-${r.exchange}`}>
              <button
                onClick={() => setSelected(r)}
                className="flex w-full items-center justify-between gap-3 border-b border-line/60 px-3 py-2 text-left last:border-b-0 hover:bg-panel2"
              >
                <span className="flex min-w-0 items-baseline gap-2">
                  <span className="mono shrink-0 text-xs font-medium text-acc">{r.symbol}</span>
                  <span className="truncate text-xs text-fg">{r.name}</span>
                </span>
                <span className="shrink-0 text-[10px] text-dim">
                  {r.exchange} · {r.currency} · {r.type}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {selected && <SymbolDetail result={selected} onClose={() => setSelected(null)} />}
    </Panel>
  );
}
