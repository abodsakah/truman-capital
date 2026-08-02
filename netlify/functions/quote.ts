import { err, handle, json } from "./lib/http";
import { fxTimestamp, getFxRate, type FxEntry } from "./lib/fx";
import { getQuote } from "./lib/providers";

const MAX_SYMBOLS = 50;

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "GET") return err(405, "bad_request", { detail: "method not allowed" });
    const raw = new URL(req.url).searchParams.get("symbols") ?? "";
    const symbols = raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (symbols.length === 0) {
      return err(400, "bad_request", { detail: "query param 'symbols' is required (comma-separated)" });
    }
    if (symbols.length > MAX_SYMBOLS) {
      return err(400, "bad_request", { detail: `too many symbols (max ${MAX_SYMBOLS})` });
    }

    const fxEntries: FxEntry[] = [];
    const quotes = await Promise.all(
      symbols.map(async (symbol) => {
        const q = await getQuote(symbol);
        const fx = await getFxRate(q.currency);
        fxEntries.push(fx);
        return {
          symbol: q.symbol,
          name: q.name,
          exchange: q.exchange,
          currency: q.currency,
          price: q.price,
          previousClose: q.previousClose,
          change: q.change,
          changePercent: q.changePercent,
          marketState: q.marketState,
          marketTime: q.marketTime,
          fxRate: fx.rate,
          priceSek: q.price * fx.rate,
        };
      }),
    );

    return json({ quotes, fxTimestamp: fxTimestamp(fxEntries) });
  });
