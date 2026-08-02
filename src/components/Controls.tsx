import { useState, type FormEvent } from "react";
import { ApiError, getAgentToken, getOwnerToken, postDeposit, postReset, postTrade } from "../lib/api";
import { fmtSek, fmtSekSigned } from "../lib/format";
import { Panel } from "./Panel";

type Status = { kind: "ok" | "err"; text: string } | null;

function errText(e: unknown): string {
  if (e instanceof ApiError) {
    const p = e.payload;
    if (e.status === 401) return "Unauthorized — set a valid agent or owner key in settings.";
    if (e.isNetwork) return "Backend unreachable — order NOT placed.";
    if (e.isUpstream)
      return "Market data unavailable right now — order NOT placed, try again shortly.";
    if (p?.error === "insufficient_cash")
      return `Insufficient cash — need ${fmtSek(p.neededSek ?? null)}, have ${fmtSek(p.cashSek ?? null)}.`;
    if (p?.error === "insufficient_shares")
      return `Insufficient shares — have ${p.have ?? "?"}, want ${p.want ?? "?"}.`;
    if (p?.error === "unknown_symbol") return "Unknown symbol.";
    return p?.detail || p?.error || `Error ${e.status}`;
  }
  return "Request failed.";
}

export function Controls({
  tokenVer,
  onMutated,
}: {
  tokenVer: number;
  onMutated: () => void;
}) {
  const hasAgentToken = getAgentToken() !== "" || getOwnerToken() !== "";
  const hasOwnerToken = getOwnerToken() !== "";
  void tokenVer; // re-render when tokens change

  const [amount, setAmount] = useState("");
  const [depBusy, setDepBusy] = useState(false);
  const [depStatus, setDepStatus] = useState<Status>(null);

  const [resetArmed, setResetArmed] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetStatus, setResetStatus] = useState<Status>(null);

  const [symbol, setSymbol] = useState("");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [qty, setQty] = useState("");
  const [tradeBusy, setTradeBusy] = useState(false);
  const [tradeStatus, setTradeStatus] = useState<Status>(null);

  const tradeDisabledReason = hasAgentToken
    ? undefined
    : "Set an agent key (or owner key) in settings to enable";
  const ownerDisabledReason = hasOwnerToken ? undefined : "Owner key required";

  async function submitDeposit(e: FormEvent) {
    e.preventDefault();
    const v = Number(amount);
    if (!Number.isFinite(v) || v <= 0 || v > 100_000_000) {
      setDepStatus({ kind: "err", text: "Amount must be between 0 and 100 000 000 SEK." });
      return;
    }
    setDepBusy(true);
    setDepStatus(null);
    try {
      const r = await postDeposit(v);
      setDepStatus({ kind: "ok", text: `Deposited. Cash is now ${fmtSek(r.cashSek)}.` });
      setAmount("");
      onMutated();
    } catch (err) {
      setDepStatus({ kind: "err", text: errText(err) });
    } finally {
      setDepBusy(false);
    }
  }

  async function confirmReset() {
    setResetBusy(true);
    setResetStatus(null);
    try {
      await postReset();
      setResetStatus({ kind: "ok", text: "Account wiped — cash, holdings, trades and snapshots cleared." });
      setResetArmed(false);
      onMutated();
    } catch (err) {
      setResetStatus({ kind: "err", text: errText(err) });
    } finally {
      setResetBusy(false);
    }
  }

  async function submitTrade(e: FormEvent) {
    e.preventDefault();
    const q = Number(qty);
    const sym = symbol.trim().toUpperCase();
    if (!sym) {
      setTradeStatus({ kind: "err", text: "Enter a symbol (e.g. AAPL, ERIC-B.ST)." });
      return;
    }
    if (!Number.isFinite(q) || q <= 0) {
      setTradeStatus({ kind: "err", text: "Quantity must be a positive number." });
      return;
    }
    setTradeBusy(true);
    setTradeStatus(null);
    try {
      const r = await postTrade(sym, side, q);
      const realized =
        r.trade.realizedPnlSek != null ? ` · realized ${fmtSekSigned(r.trade.realizedPnlSek)}` : "";
      setTradeStatus({
        kind: "ok",
        text: `${side.toUpperCase()} ${q} ${sym} filled — ${fmtSek(r.trade.amountSek, 2)}${realized} · cash ${fmtSek(r.cashSek)}.`,
      });
      setQty("");
      onMutated();
    } catch (err) {
      setTradeStatus({ kind: "err", text: errText(err) });
    } finally {
      setTradeBusy(false);
    }
  }

  const inputCls =
    "h-8 border border-line2 bg-bg px-2 text-xs text-fg outline-none placeholder:text-dim focus:border-acc disabled:opacity-40";
  const btnCls =
    "h-8 border border-line2 bg-panel2 px-3 text-xs font-medium text-fg hover:border-acc hover:text-acc disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-line2 disabled:hover:text-fg";

  return (
    <Panel
      title="Manual controls"
      right={
        <span className="text-[11px] text-dim">
          {hasOwnerToken ? "owner key set" : hasAgentToken ? "agent key set" : "no keys set"}
        </span>
      }
    >
      <form onSubmit={submitDeposit} className="border-b border-line px-3 py-3">
        <div className="flex items-center justify-between">
          <div className="text-[10px] font-semibold tracking-[0.12em] text-dim uppercase">
            Deposit SEK
          </div>
          <button
            type="button"
            onClick={() => {
              setResetArmed((a) => !a);
              setResetStatus(null);
            }}
            disabled={!hasOwnerToken || resetBusy}
            title={ownerDisabledReason ?? "Wipe cash, holdings, trades and snapshots"}
            className="text-[11px] text-dim hover:text-down disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-dim"
          >
            Reset account
          </button>
        </div>
        <div className="mt-2 flex gap-2">
          <input
            type="number"
            min="1"
            step="any"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="100 000"
            disabled={!hasOwnerToken || depBusy}
            title={ownerDisabledReason}
            className={`tnum flex-1 ${inputCls}`}
          />
          <button
            type="submit"
            disabled={!hasOwnerToken || depBusy}
            title={ownerDisabledReason}
            className={btnCls}
          >
            {depBusy ? "…" : "Deposit"}
          </button>
        </div>
        {depStatus && (
          <p className={`mt-2 text-[11px] ${depStatus.kind === "ok" ? "text-up" : "text-down"}`}>
            {depStatus.text}
          </p>
        )}
        {resetArmed && (
          <div className="mt-3 border border-down/40 bg-bg px-2 py-2">
            <p className="text-[11px] leading-relaxed text-fg">
              Reset the whole account? This permanently wipes cash, holdings, trade history and
              performance snapshots.
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={confirmReset}
                disabled={resetBusy}
                className="h-7 border border-down/60 px-3 text-[11px] font-medium text-down hover:bg-down/10 disabled:opacity-40"
              >
                {resetBusy ? "…" : "Yes, wipe everything"}
              </button>
              <button
                type="button"
                onClick={() => setResetArmed(false)}
                disabled={resetBusy}
                className="h-7 border border-line2 px-3 text-[11px] text-mut hover:text-fg disabled:opacity-40"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {resetStatus && (
          <p className={`mt-2 text-[11px] ${resetStatus.kind === "ok" ? "text-up" : "text-down"}`}>
            {resetStatus.text}
          </p>
        )}
      </form>

      <form onSubmit={submitTrade} className="px-3 py-3">
        <div className="text-[10px] font-semibold tracking-[0.12em] text-dim uppercase">
          Manual trade ticket
        </div>
        <div className="mt-2 grid grid-cols-[1fr_84px_88px_auto] gap-2">
          <input
            value={symbol}
            onChange={(e) => setSymbol(e.target.value.toUpperCase())}
            placeholder="SYMBOL"
            disabled={!hasAgentToken || tradeBusy}
            title={tradeDisabledReason}
            className={`mono ${inputCls}`}
          />
          <select
            value={side}
            onChange={(e) => setSide(e.target.value as "buy" | "sell")}
            disabled={!hasAgentToken || tradeBusy}
            title={tradeDisabledReason}
            className={inputCls}
          >
            <option value="buy">BUY</option>
            <option value="sell">SELL</option>
          </select>
          <input
            type="number"
            min="0"
            step="any"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            placeholder="Qty"
            disabled={!hasAgentToken || tradeBusy}
            title={tradeDisabledReason}
            className={`tnum ${inputCls}`}
          />
          <button
            type="submit"
            disabled={!hasAgentToken || tradeBusy}
            title={tradeDisabledReason}
            className={btnCls}
          >
            {tradeBusy ? "…" : "Execute"}
          </button>
        </div>
        <p className="mt-1 text-[10px] text-dim">
          Fills at the live server-side quote. Swedish stocks use the .ST suffix.
        </p>
        {tradeStatus && (
          <p className={`mt-2 text-[11px] ${tradeStatus.kind === "ok" ? "text-up" : "text-down"}`}>
            {tradeStatus.text}
          </p>
        )}
      </form>
    </Panel>
  );
}
