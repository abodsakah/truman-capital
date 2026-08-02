import { fetchTrades } from "../lib/api";
import { usePolling } from "../lib/usePolling";
import { fmtNative, fmtNum, fmtSek, fmtSekSigned, fmtTradeTime, pnlClass } from "../lib/format";
import { Panel } from "./Panel";

export function TradeFeed({
  tokenVer,
  refreshKey,
}: {
  tokenVer: number;
  refreshKey: number;
}) {
  const { data, error, loaded } = usePolling(() => fetchTrades(50), 15000, [tokenVer, refreshKey]);
  const trades = data?.trades ?? [];

  return (
    <Panel
      title="Trade feed — what the AI is doing"
      right={<span className="tnum text-[11px] text-mut">{trades.length} shown</span>}
    >
      {trades.length === 0 ? (
        <div className="flex h-40 items-center justify-center text-xs text-dim">
          {!loaded
            ? "Loading…"
            : error?.isNetwork
              ? "Offline — backend unreachable"
              : "No trades yet."}
        </div>
      ) : (
        <ul className="scroll-slim max-h-[380px] overflow-y-auto">
          {trades.map((t) => (
            <li key={t.id} className="border-b border-line/60 px-3 py-2 last:border-b-0 hover:bg-panel2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-block w-11 border px-1 py-px text-center text-[10px] font-bold tracking-wider ${
                      t.side === "buy"
                        ? "border-up/40 text-up"
                        : "border-down/40 text-down"
                    }`}
                  >
                    {t.side.toUpperCase()}
                  </span>
                  <span className="mono text-xs font-medium text-acc">{t.symbol}</span>
                  <span className="tnum text-xs text-fg">
                    {fmtNum(t.quantity, t.quantity % 1 ? 2 : 0)} @ {fmtNative(t.price, t.currency)}
                  </span>
                </div>
                <span className="tnum shrink-0 text-[11px] text-dim">{fmtTradeTime(t.t)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 text-[11px]">
                <span className="tnum text-mut">{fmtSek(t.amountSek, 2)}</span>
                <span className="flex items-center gap-3">
                  {t.realizedPnlSek != null && (
                    <span className={`tnum ${pnlClass(t.realizedPnlSek)}`}>
                      realized {fmtSekSigned(t.realizedPnlSek)}
                    </span>
                  )}
                  <span className="tnum text-dim">cash {fmtSek(t.cashAfterSek)}</span>
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
