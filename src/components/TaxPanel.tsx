import type { Portfolio } from "../lib/types";
import { fmtSek, fmtSekSigned, pnlClass } from "../lib/format";
import { Panel } from "./Panel";

function Row({
  label,
  sub,
  value,
  valueClass = "text-fg",
  strong = false,
}: {
  label: string;
  sub?: string;
  value: string;
  valueClass?: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-baseline justify-between border-b border-line/60 px-3 py-2 last:border-b-0">
      <div>
        <span className={`text-xs ${strong ? "font-semibold text-fg" : "text-mut"}`}>{label}</span>
        {sub && <span className="ml-2 text-[10px] text-dim">{sub}</span>}
      </div>
      <span className={`tnum text-xs ${strong ? "font-semibold" : ""} ${valueClass}`}>{value}</span>
    </div>
  );
}

export function TaxPanel({ portfolio }: { portfolio: Portfolio | null }) {
  const t = portfolio?.tax ?? null;
  return (
    <Panel title="Tax — Sweden" right={<span className="text-[11px] text-dim">aktie- &amp; fondkonto</span>}>
      <Row
        label="Realized gains"
        sub="Reavinst"
        value={t ? fmtSekSigned(t.realizedGainsSek) : "—"}
        valueClass={pnlClass(t?.realizedGainsSek ?? null)}
      />
      <Row
        label="Realized losses"
        sub="Reaförlust"
        value={t ? fmtSekSigned(t.realizedLossesSek) : "—"}
        valueClass={pnlClass(t?.realizedLossesSek ?? null)}
      />
      <Row label="Net taxable" sub="Netto (floor 0)" value={t ? fmtSek(t.netTaxableSek) : "—"} />
      <Row
        label="Estimated tax"
        sub="Reavinstskatt 30%"
        value={t ? fmtSek(t.estimatedTaxSek) : "—"}
        strong
      />
      <Row
        label="ISK schablonskatt"
        sub="(uppskattning) per year"
        value={t ? fmtSek(t.iskEstimateAnnualSek) : "—"}
        valueClass="text-mut"
      />
      <Row
        label="Net after tax"
        sub="Netto efter skatt"
        value={t ? fmtSek(t.netAfterTaxSek) : "—"}
        strong
      />
      <p className="px-3 py-2 text-[10px] leading-relaxed text-dim">
        Informational estimate only. Losses offset gains and the net is taxed at 30% on a standard
        account (simplified 70%-kvottering). The ISK line shows the schablonskatt you would pay
        instead if the same capital sat in an ISK.
      </p>
    </Panel>
  );
}
