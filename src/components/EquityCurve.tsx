import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchPerformance } from "../lib/api";
import { usePolling } from "../lib/usePolling";
import { fmtCompact, fmtDateTime, fmtDay, fmtSek, fmtTime } from "../lib/format";
import { Panel } from "./Panel";

function EquityTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: { t: string; valueSek: number } }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const p = payload[0].payload;
  return (
    <div className="border border-line2 bg-panel2 px-2 py-1.5 text-xs">
      <div className="tnum text-mut">{fmtDateTime(p.t)}</div>
      <div className="tnum font-semibold text-fg">{fmtSek(p.valueSek, 2)}</div>
    </div>
  );
}

export function EquityCurve({
  deposited,
  tokenVer,
  refreshKey,
}: {
  deposited: number | null;
  tokenVer: number;
  refreshKey: number;
}) {
  const { data, error, loaded } = usePolling(
    () => fetchPerformance(200),
    15000,
    [tokenVer, refreshKey],
  );
  const points = data?.points ?? [];

  return (
    <Panel
      title="Equity curve"
      right={
        <span className="tnum text-[11px] text-mut">
          {deposited != null ? `deposited ${fmtSek(deposited)}` : ""}
        </span>
      }
      bodyClassName="p-2"
    >
      {points.length === 0 ? (
        <div className="flex h-[260px] items-center justify-center text-xs text-dim">
          {!loaded
            ? "Loading…"
            : error?.isNetwork
              ? "Offline — backend unreachable"
              : "No snapshots yet. Make a deposit to start the curve."}
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={260}>
          <AreaChart data={points} margin={{ top: 10, right: 12, bottom: 0, left: 4 }}>
            <CartesianGrid stroke="#141b25" vertical={false} />
            <XAxis
              dataKey="t"
              tickFormatter={(v: string) => {
                const spanMs =
                  points.length > 1
                    ? new Date(points[points.length - 1].t).getTime() -
                      new Date(points[0].t).getTime()
                    : 0;
                return spanMs <= 1000 * 60 * 60 * 30 ? fmtTime(v) : fmtDay(v);
              }}
              stroke="#525d6b"
              fontSize={10}
              tickLine={false}
              axisLine={{ stroke: "#1c2430" }}
              minTickGap={56}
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
            <Tooltip content={<EquityTooltip />} cursor={{ stroke: "#2a3542" }} />
            {deposited != null && deposited > 0 && (
              <ReferenceLine
                y={deposited}
                stroke="#7d8a99"
                strokeDasharray="4 4"
                label={{
                  value: "deposited",
                  position: "insideTopRight",
                  fill: "#7d8a99",
                  fontSize: 10,
                }}
              />
            )}
            <Area
              type="monotone"
              dataKey="valueSek"
              stroke="#7dd3fc"
              strokeWidth={1.5}
              fill="#7dd3fc"
              fillOpacity={0.08}
              dot={false}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </Panel>
  );
}
