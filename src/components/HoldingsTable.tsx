import { useEffect, useMemo, useRef, useState } from "react";
import { fetchQuotes } from "../lib/api";
import { usePolling } from "../lib/usePolling";
import type { Holding, Portfolio, Quote } from "../lib/types";
import { fmtDateTime, fmtNative, fmtNum, fmtPct, fmtSek, fmtSekSigned, pnlClass } from "../lib/format";
import { Panel } from "./Panel";

type FlashMap = Record<string, "up" | "down">;

export function HoldingsTable({
  portfolio,
  tokenVer,
  onQuoteMeta,
}: {
  portfolio: Portfolio | null;
  tokenVer: number;
  onQuoteMeta?: (marketStates: string[]) => void;
}) {
  const holdings = useMemo(() => portfolio?.holdings ?? [], [portfolio]);
  const symbolsKey = holdings.map((h) => h.symbol).join(",");
  const symbolsKeyRef = useRef(symbolsKey);
  symbolsKeyRef.current = symbolsKey;

  const [flash, setFlash] = useState<FlashMap>({});
  const [stale, setStale] = useState(false);
  const prevPriceRef = useRef<Record<string, number>>({});
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const failCountRef = useRef(0);

  const { data: quoteData, error: quoteError } = usePolling(
    () => {
      const key = symbolsKeyRef.current;
      if (!key) return Promise.resolve(null);
      return fetchQuotes(key.split(","));
    },
    15000,
    [symbolsKey, tokenVer],
  );

  // Track consecutive quote failures → subtle "stale" badge; last known prices stay.
  useEffect(() => {
    if (quoteError) {
      failCountRef.current += 1;
      if (failCountRef.current >= 2) setStale(true);
    }
  }, [quoteError]);
  useEffect(() => {
    if (quoteData) {
      failCountRef.current = 0;
      setStale(false);
    }
  }, [quoteData]);

  // Detect price changes → flash cells; report market states up to the header.
  useEffect(() => {
    const quotes: Quote[] = quoteData?.quotes ?? [];
    if (quotes.length === 0) return;
    const next: FlashMap = {};
    for (const q of quotes) {
      const prev = prevPriceRef.current[q.symbol];
      if (prev !== undefined && prev !== q.priceSek) {
        next[q.symbol] = q.priceSek > prev ? "up" : "down";
      }
      prevPriceRef.current[q.symbol] = q.priceSek;
    }
    if (Object.keys(next).length > 0) {
      setFlash(next);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlash({}), 900);
    }
    onQuoteMeta?.(quotes.map((q) => q.marketState));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteData]);

  // Merge live quotes over the portfolio snapshot.
  const quoteBySymbol = useMemo(() => {
    const m = new Map<string, Quote>();
    for (const q of quoteData?.quotes ?? []) m.set(q.symbol, q);
    return m;
  }, [quoteData]);

  const rows = holdings.map((h: Holding) => {
    const q = quoteBySymbol.get(h.symbol);
    const price = q?.price ?? h.price;
    const priceSek = q?.priceSek ?? h.priceSek;
    const dayChangePct = q?.changePercent ?? h.dayChangePct;
    const marketValueSek = priceSek * h.quantity;
    const unrealizedSek = marketValueSek - h.costBasisSek;
    const unrealizedPct = h.costBasisSek > 0 ? (unrealizedSek / h.costBasisSek) * 100 : 0;
    // Server-flagged degraded valuation; cleared once a live quote merges in.
    const stale = h.stale === true && !q;
    const staleAsOf = h.priceAsOf;
    return { h, price, priceSek, dayChangePct, marketValueSek, unrealizedSek, unrealizedPct, ccy: q?.currency ?? h.currency, stale, staleAsOf };
  });

  const totals = rows.reduce(
    (acc, r) => {
      acc.mv += r.marketValueSek;
      acc.pnl += r.unrealizedSek;
      return acc;
    },
    { mv: 0, pnl: 0 },
  );

  return (
    <Panel
      title="Holdings"
      right={
        <span className="tnum flex items-center gap-2 text-[11px] text-mut">
          {stale && (
            <span className="text-[10px] font-semibold tracking-[0.1em] text-acc uppercase">
              prices stale
            </span>
          )}
          {rows.length} positions
        </span>
      }
    >
      {rows.length === 0 ? (
        <div className="flex h-28 items-center justify-center text-xs text-dim">
          {portfolio ? "No positions — the agent has not bought anything yet." : "—"}
        </div>
      ) : (
        <div className="scroll-slim overflow-x-auto">
          <table className="w-full min-w-[880px] border-collapse text-xs">
            <thead>
              <tr className="border-b border-line text-left text-[10px] tracking-[0.12em] text-dim uppercase">
                <th className="px-3 py-2 font-semibold">Symbol</th>
                <th className="px-3 py-2 font-semibold">Name</th>
                <th className="px-3 py-2 text-right font-semibold">Qty</th>
                <th className="px-3 py-2 text-right font-semibold">Avg cost</th>
                <th className="px-3 py-2 text-right font-semibold">Price</th>
                <th className="px-3 py-2 text-right font-semibold">Price SEK</th>
                <th className="px-3 py-2 text-right font-semibold">Day</th>
                <th className="px-3 py-2 text-right font-semibold">Mkt value</th>
                <th className="px-3 py-2 text-right font-semibold">Unreal. P&amp;L</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.h.symbol}
                  className="border-b border-line/60 last:border-b-0 hover:bg-panel2"
                >
                  <td className="mono px-3 py-1.5 font-medium text-acc">{r.h.symbol}</td>
                  <td className="max-w-[180px] truncate px-3 py-1.5 text-mut" title={r.h.name}>
                    {r.h.name}
                  </td>
                  <td className="tnum px-3 py-1.5 text-right">{fmtNum(r.h.quantity, r.h.quantity % 1 ? 2 : 0)}</td>
                  <td className="tnum px-3 py-1.5 text-right text-mut">{fmtSek(r.h.avgCostSek, 2)}</td>
                  <td
                    className={`tnum px-3 py-1.5 text-right ${
                      flash[r.h.symbol] === "up"
                        ? "flash-up"
                        : flash[r.h.symbol] === "down"
                          ? "flash-down"
                          : ""
                    }`}
                  >
                    {fmtNative(r.price, r.ccy)}
                    {r.stale && (
                      <span
                        className="ml-1.5 align-middle text-[10px] font-semibold tracking-[0.08em] text-[#d9a13b]"
                        title={
                          r.staleAsOf
                            ? `Last known price from ${fmtDateTime(r.staleAsOf)} — live feed unavailable`
                            : "Average-cost fallback — live feed unavailable"
                        }
                      >
                        STALE
                      </span>
                    )}
                  </td>
                  <td className="tnum px-3 py-1.5 text-right">{fmtSek(r.priceSek, 2)}</td>
                  <td className={`tnum px-3 py-1.5 text-right ${pnlClass(r.dayChangePct)}`}>
                    {fmtPct(r.dayChangePct)}
                  </td>
                  <td className="tnum px-3 py-1.5 text-right">{fmtSek(r.marketValueSek)}</td>
                  <td className={`tnum px-3 py-1.5 text-right ${pnlClass(r.unrealizedSek)}`}>
                    {fmtSekSigned(r.unrealizedSek)}
                    <span className="ml-1 text-[10px] opacity-80">({fmtPct(r.unrealizedPct)})</span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-line text-[11px] font-semibold">
                <td className="px-3 py-1.5 text-mut" colSpan={7}>
                  Total
                </td>
                <td className="tnum px-3 py-1.5 text-right">{fmtSek(totals.mv)}</td>
                <td className={`tnum px-3 py-1.5 text-right ${pnlClass(totals.pnl)}`}>
                  {fmtSekSigned(totals.pnl)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </Panel>
  );
}
