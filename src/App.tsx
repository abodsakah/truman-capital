import { useCallback, useState } from "react";
import { fetchHealth, fetchPortfolio } from "./lib/api";
import { usePolling, useTokenVersion } from "./lib/usePolling";
import { Header, BackendBanner } from "./components/Header";
import { SettingsDialog } from "./components/SettingsDialog";
import { TokenPrompt } from "./components/TokenPrompt";
import { MetricRow } from "./components/MetricRow";
import { EquityCurve } from "./components/EquityCurve";
import { HoldingsTable } from "./components/HoldingsTable";
import { TradeFeed } from "./components/TradeFeed";
import { TaxPanel } from "./components/TaxPanel";
import { Watchlist } from "./components/Watchlist";
import { Controls } from "./components/Controls";

export default function App() {
  const tokenVer = useTokenVersion();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [marketStates, setMarketStates] = useState<string[] | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const { data: health, error: healthErr, loaded: healthLoaded } = usePolling(
    fetchHealth,
    15000,
    [tokenVer],
  );
  const healthState: "ok" | "down" | "unknown" = !healthLoaded
    ? "unknown"
    : health?.ok === true && !healthErr
      ? "ok"
      : "down";

  const {
    data: portfolio,
    error: portfolioError,
    refresh: refreshPortfolio,
  } = usePolling(fetchPortfolio, 15000, [tokenVer, refreshKey]);

  const onMutated = useCallback(() => {
    setRefreshKey((k) => k + 1);
    refreshPortfolio();
  }, [refreshPortfolio]);

  const needsAuth = portfolioError?.isUnauthorized === true;

  return (
    <div className="min-h-screen bg-bg text-fg">
      <Header
        health={healthState}
        marketStates={marketStates}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      {healthState === "down" && <BackendBanner />}

      {needsAuth ? (
        <main className="px-4">
          <TokenPrompt />
        </main>
      ) : (
        <main className="mx-auto max-w-[1440px] px-4 pb-10">
          <div className="mt-4">
            <MetricRow portfolio={portfolio} />
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <EquityCurve
                deposited={portfolio?.totalDepositedSek ?? null}
                tokenVer={tokenVer}
                refreshKey={refreshKey}
              />
              <HoldingsTable
                portfolio={portfolio}
                tokenVer={tokenVer}
                onQuoteMeta={setMarketStates}
              />
            </div>
            <div className="space-y-4">
              <TradeFeed tokenVer={tokenVer} refreshKey={refreshKey} />
              <TaxPanel portfolio={portfolio} />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="lg:col-span-2">
              <Watchlist />
            </div>
            <Controls tokenVer={tokenVer} onMutated={onMutated} />
          </div>
        </main>
      )}

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}
