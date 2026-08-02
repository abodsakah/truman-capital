import { useEffect, useState } from "react";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, CartesianGrid } from "recharts";
import { X } from "lucide-react";
import { ApiError, fetchChart, fetchQuotes, type ChartRange } from "../lib/api";
import type { ChartPoint, Quote, SearchResult } from "../lib/types";
import { fmtCompact, fmtDay, fmtNative, fmtPct, fmtSek, fmtTime, pnlClass } from "../lib/format";

const RANGES: ChartRange[] = ["1d", "5d", "1mo", "6mo", "1y"];

function ChartTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0].payload;
  return (
    <div className="border border-line2 bg-panel2 px-2 py-1.5 text-xs">
      <div className="tnum text-mut">
        {fmtDay(p.t)} {fmtTime(p.t)}
      </div>
      <div className="tnum font-semibold text-fg">{fmtSek(p.closeSek, 2)}</div>
    </div>
  );
}

export function SymbolDetail({
  result,
  onClose,
}: {
  result: SearchResult;
  onClose: () => void;
}) {
  const [range, setRange] = useState<ChartRange>("1mo");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [points, setPoints] = useState<ChartPoint[]>([]);
  const [loadingChart, setLoadingChart] = useState(true);
  const [chartError, setChartError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchQuotes([result.symbol])
      .then((r) => alive && setQuote(r.quotes[0] ?? null))
      .catch(() => alive && setQuote(null));
    return () => {
      alive = false;
    };
  }, [result.symbol]);

  useEffect(() => {
    let alive = true;
    setLoadingChart(true);
    setChartError(null);
    fetchChart(result.symbol, range)
      .then((r) => {
        if (!alive) return;
        setPoints(r.points);
        setLoadingChart(false);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setPoints([]);
        setChartError(
          e instanceof ApiError && (e.isUpstream || e.isNetwork)
            ? "Market data provider temporarily unavailable — try again shortly."
            : e instanceof Error
              ? e.message
              : "chart_unavailable",
        );
        setLoadingChart(false);
      });
    return () => {
      alive = false;
    };
  }, [result.symbol, range]);

  const intraday = range === "1d" || range === "5d";
  const first = points[0]?.closeSek;
  const last = points[points.length - 1]?.closeSek;
  const lineColor = first != null && last != null && last < first ? "#ef4444" : "#7dd3fc";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-16" onClick={onClose}>
      <div
        className="w-full max-w-2xl border border-line2 bg-panel"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-line px-4 py-3">
          <div>
            <div className="flex items-baseline gap-2">
              <span className="mono text-sm font-bold text-acc">{result.symbol}</span>
              <span className="text-xs text-mut">{quote?.name ?? result.name}</span>
              <span className="text-[10px] text-dim">{result.exchange}</span>
            </div>
            {quote && (
              <div className="tnum mt-1 flex items-baseline gap-3 text-xs">
                <span className="text-base font-semibold text-fg">
                  {fmtNative(quote.price, quote.currency)}
                </span>
                <span className="text-mut">{fmtSek(quote.priceSek, 2)}</span>
                <span className={pnlClass(quote.changePercent)}>{fmtPct(quote.changePercent)} today</span>
                <span className="text-[10px] text-dim">
                  {quote.marketState} · fx {quote.fxRate.toFixed(4)}
                </span>
              </div>
            )}
          </div>
          <button onClick={onClose} className="text-mut hover:text-fg" aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="flex items-center gap-1 border-b border-line px-4 py-2">
          <span className="mr-2 text-[10px] font-semibold tracking-[0.12em] text-dim uppercase">
            SEK price
          </span>
          {RANGES.map((r) => (
            <button
              key={r}
              onClick={() => setRange(r)}
              className={`h-6 border px-2 text-[11px] ${
                range === r
                  ? "border-acc text-acc"
                  : "border-line2 text-mut hover:text-fg"
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <div className="p-3">
          {loadingChart ? (
            <div className="flex h-[240px] items-center justify-center text-xs text-dim">Loading chart…</div>
          ) : chartError ? (
            <div className="flex h-[240px] items-center justify-center text-xs text-dim">
              Chart unavailable ({chartError})
            </div>
          ) : points.length === 0 ? (
            <div className="flex h-[240px] items-center justify-center text-xs text-dim">No data.</div>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 4 }}>
                <CartesianGrid stroke="#141b25" vertical={false} />
                <XAxis
                  dataKey="t"
                  tickFormatter={(v: string) => (intraday ? fmtTime(v).slice(0, 5) : fmtDay(v))}
                  stroke="#525d6b"
                  fontSize={10}
                  tickLine={false}
                  axisLine={{ stroke: "#1c2430" }}
                  minTickGap={48}
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tickFormatter={(v: number) => fmtCompact(v)}
                  stroke="#525d6b"
                  fontSize={10}
                  tickLine={false}
                  axisLine={false}
                  width={52}
                />
                <Tooltip content={<ChartTooltip />} cursor={{ stroke: "#2a3542" }} />
                <Line
                  type="monotone"
                  dataKey="closeSek"
                  stroke={lineColor}
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
}
