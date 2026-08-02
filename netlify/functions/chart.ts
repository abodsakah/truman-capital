import { err, handle, json } from "./lib/http";
import { getFxRate } from "./lib/fx";
import { fetchChart } from "./lib/providers";

const RANGES = new Set(["1d", "5d", "1mo", "3mo", "6mo", "1y", "5y"]);
const INTERVALS = new Set(["5m", "15m", "1h", "1d", "1wk"]);

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "GET") return err(405, "bad_request", { detail: "method not allowed" });
    const params = new URL(req.url).searchParams;
    const symbol = params.get("symbol")?.trim() ?? "";
    const range = params.get("range") ?? "1mo";
    const interval = params.get("interval") ?? "1d";

    if (!symbol) return err(400, "bad_request", { detail: "query param 'symbol' is required" });
    if (!RANGES.has(range)) {
      return err(400, "bad_request", { detail: `invalid range '${range}' (allowed: ${[...RANGES].join("|")})` });
    }
    if (!INTERVALS.has(interval)) {
      return err(400, "bad_request", { detail: `invalid interval '${interval}' (allowed: ${[...INTERVALS].join("|")})` });
    }

    const { meta, points } = await fetchChart(symbol, range, interval);
    const fx = await getFxRate(meta.currency);

    return json({
      symbol: meta.symbol,
      currency: meta.currency,
      fxRate: fx.rate,
      points: points.map((p) => ({
        t: new Date(p.t * 1000).toISOString(),
        close: p.close,
        closeSek: p.close * fx.rate,
      })),
    });
  });
