import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { searchSymbols } from "../lib/api";
import type { SearchResult } from "../lib/types";
import { Panel } from "./Panel";
import { SymbolDetail } from "./SymbolDetail";

export function Watchlist() {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [offline, setOffline] = useState(false);
  const [selected, setSelected] = useState<SearchResult | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(id);
  }, [query]);

  useEffect(() => {
    if (!debounced) {
      setResults([]);
      setOffline(false);
      return;
    }
    let alive = true;
    setSearching(true);
    searchSymbols(debounced)
      .then((r) => {
        if (!alive) return;
        setResults(r.results);
        setOffline(false);
        setSearching(false);
      })
      .catch(() => {
        if (!alive) return;
        setResults([]);
        setOffline(true);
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
      ) : offline ? (
        <div className="flex h-32 items-center justify-center text-xs text-dim">
          Search unavailable — backend offline.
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
