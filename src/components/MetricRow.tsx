import type { Portfolio } from "../lib/types";
import { fmtSek, fmtSekSigned, fmtPct, pnlClass } from "../lib/format";

function Metric({
  label,
  value,
  sub,
  valueClass = "text-fg",
  big = false,
}: {
  label: string;
  value: string;
  sub?: string;
  valueClass?: string;
  big?: boolean;
}) {
  return (
    <div className="border-r border-line px-4 py-3 last:border-r-0">
      <div className="text-[10px] font-semibold tracking-[0.14em] text-dim uppercase">{label}</div>
      <div
        className={`tnum mt-0.5 leading-none ${big ? "text-[26px] font-semibold" : "text-lg font-medium"} ${valueClass}`}
      >
        {value}
      </div>
      {sub && <div className="tnum mt-1 text-[11px] text-mut">{sub}</div>}
    </div>
  );
}

export function MetricRow({ portfolio }: { portfolio: Portfolio | null }) {
  const p = portfolio;
  return (
    <div className="grid grid-cols-2 border border-line bg-panel sm:grid-cols-3 xl:grid-cols-5">
      <Metric
        label="Total value"
        value={fmtSek(p?.totalValueSek ?? null)}
        sub={p ? `deposited ${fmtSek(p.totalDepositedSek)}` : "—"}
        big
      />
      <Metric label="Cash" value={fmtSek(p?.cashSek ?? null)} sub={p ? `holdings ${fmtSek(p.holdingsValueSek)}` : undefined} />
      <Metric
        label="Total return"
        value={fmtSekSigned(p?.totalReturnSek ?? null)}
        sub={p ? fmtPct(p.totalReturnPct) : undefined}
        valueClass={pnlClass(p?.totalReturnSek ?? null)}
      />
      <Metric
        label="Estimated tax"
        value={fmtSek(p?.tax.estimatedTaxSek ?? null)}
        sub="Reavinstskatt 30%"
        valueClass="text-mut"
      />
      <Metric
        label="Net after tax"
        value={fmtSek(p?.tax.netAfterTaxSek ?? null)}
        sub={p ? fmtPct(((p.tax.netAfterTaxSek - p.totalDepositedSek) / (p.totalDepositedSek || 1)) * 100) + " vs deposits" : undefined}
      />
    </div>
  );
}
