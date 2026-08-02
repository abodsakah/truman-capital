import { handle, json } from "./lib/http";
import { DEFAULT_FX_CURRENCIES, getFxRates } from "./lib/fx";

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "GET") return json({ error: "bad_request", detail: "method not allowed" }, 405);
    const rates = await getFxRates(DEFAULT_FX_CURRENCIES);
    const out: Record<string, number> = {};
    let fetched: number[] = [];
    for (const [ccy, entry] of rates) {
      if (entry) {
        out[ccy] = entry.rate;
        fetched.push(entry.fetchedAt);
      }
    }
    if (Object.keys(out).length === 0) return json({ error: "upstream_unavailable" }, 502);
    return json({ base: "SEK", timestamp: new Date(Math.max(...fetched, 0) || Date.now()).toISOString(), rates: out });
  });
