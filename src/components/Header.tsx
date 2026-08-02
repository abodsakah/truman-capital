import { useEffect, useState } from "react";
import { Settings, Activity } from "lucide-react";

function StockholmClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Stockholm",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  return (
    <span className="tnum text-xs text-mut" title="Stockholm time">
      {fmt.format(now)} <span className="text-dim">CET</span>
    </span>
  );
}

export function marketStatusLabel(states: string[] | null): { label: string; tone: "up" | "mut" | "acc" } {
  if (!states || states.length === 0) return { label: "MARKET —", tone: "mut" };
  if (states.includes("REGULAR")) return { label: "MARKET OPEN", tone: "up" };
  if (states.includes("PRE") || states.includes("PREPRE")) return { label: "PRE-MARKET", tone: "acc" };
  if (states.includes("POST") || states.includes("POSTPOST")) return { label: "AFTER HOURS", tone: "acc" };
  return { label: "MARKET CLOSED", tone: "mut" };
}

export function Header({
  health,
  marketStates,
  onOpenSettings,
}: {
  health: "ok" | "down" | "unknown";
  marketStates: string[] | null;
  onOpenSettings: () => void;
}) {
  const status = marketStatusLabel(marketStates);
  const statusColor =
    status.tone === "up" ? "text-up" : status.tone === "acc" ? "text-acc" : "text-mut";
  return (
    <header className="flex h-12 items-center justify-between border-b border-line bg-panel px-4">
      <div className="flex items-baseline gap-3">
        <h1 className="text-sm font-bold tracking-[0.18em] text-fg">TRUMAN CAPITAL</h1>
        <span className="hidden text-[11px] text-dim sm:inline">
          paper trading · AI agent · SEK
        </span>
      </div>
      <div className="flex items-center gap-4">
        <span className={`text-[11px] font-semibold tracking-[0.1em] ${statusColor}`}>
          {status.label}
        </span>
        <StockholmClock />
        <span className="flex items-center gap-1.5 text-[11px] text-mut" title="Backend /api health">
          <span
            className={`inline-block h-1.5 w-1.5 rounded-full ${
              health === "ok" ? "bg-up" : health === "down" ? "bg-down" : "bg-dim"
            }`}
          />
          {health === "ok" ? "Connected" : health === "down" ? "Offline" : "…"}
        </span>
        <button
          onClick={onOpenSettings}
          className="flex h-7 w-7 items-center justify-center border border-line2 text-mut hover:border-acc hover:text-acc"
          title="Settings — access tokens"
          aria-label="Settings"
        >
          <Settings size={16} />
        </button>
      </div>
    </header>
  );
}

export function BackendBanner() {
  return (
    <div className="flex items-center gap-2 border-b border-line bg-panel2 px-4 py-2 text-xs text-acc">
      <Activity size={16} className="shrink-0" />
      <span>
        Backend functions not reachable — run{" "}
        <code className="mono border border-line2 bg-bg px-1 py-0.5 text-[11px]">
          npm run dev:netlify
        </code>{" "}
        to serve the API. The shell will keep rendering with placeholders.
      </span>
    </div>
  );
}
