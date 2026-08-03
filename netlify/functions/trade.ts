import { err, handle, json } from "./lib/http";
import { checkAuth } from "./lib/auth";
import { getFxRate } from "./lib/fx";
import { computePortfolio } from "./lib/portfolio";
import { appendSnapshot, getState, saveState, TRADES_CAP, type TradeRecord } from "./lib/store";
import { realizedPnlOnSell } from "./lib/tax";
import { getQuote } from "./lib/providers";

/** Commission in SEK. Constant 0 per contract; change here if fees are added. */
const FEE_SEK = 0;

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "POST") return err(405, "bad_request", { detail: "method not allowed" });
    const authErr = checkAuth(req, "agent");
    if (authErr) return authErr;

    const body = (await req.json().catch(() => null)) as {
      symbol?: unknown;
      side?: unknown;
      quantity?: unknown;
    } | null;

    const symbol = typeof body?.symbol === "string" ? body.symbol.trim() : "";
    const side = body?.side === "buy" || body?.side === "sell" ? body.side : null;
    const quantity = body?.quantity;

    if (!symbol) return err(400, "bad_request", { detail: "'symbol' (string) is required" });
    if (!side) return err(400, "bad_request", { detail: "'side' must be \"buy\" or \"sell\"" });
    if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) {
      return err(400, "bad_request", { detail: "'quantity' must be a positive number" });
    }

    // Live quote at trade time — cache bypassed for the traded symbol.
    // UnknownSymbolError → 404, UpstreamError → 502 (mapped by handle()).
    const quote = await getQuote(symbol, { fresh: true });
    const currency = quote.currency || "SEK";
    const fx = await getFxRate(currency, { fresh: true });
    const priceSek = quote.price * fx.rate;
    const amountSek = quantity * priceSek;

    const state = await getState();
    const holding = state.holdings.find((h) => h.symbol === quote.symbol || h.symbol === symbol);

    let realizedPnlSek: number | null = null;

    if (side === "buy") {
      const neededSek = amountSek + FEE_SEK;
      if (state.cashSek < neededSek) {
        return err(402, "insufficient_cash", { neededSek, cashSek: state.cashSek });
      }
      if (holding) {
        holding.quantity += quantity;
        holding.totalCostSek += neededSek;
      } else {
        state.holdings.push({
          symbol: quote.symbol || symbol,
          name: quote.name,
          exchange: quote.exchange,
          currency,
          quantity,
          totalCostSek: neededSek,
        });
      }
      state.cashSek -= neededSek;
    } else {
      const have = holding?.quantity ?? 0;
      if (!holding || have < quantity) {
        return err(409, "insufficient_shares", { have, want: quantity });
      }
      const avgCostSek = holding.totalCostSek / holding.quantity;
      const costBasisSoldSek = avgCostSek * quantity;
      const proceedsSek = amountSek;
      realizedPnlSek = realizedPnlOnSell(proceedsSek, costBasisSoldSek, FEE_SEK);

      if (realizedPnlSek >= 0) {
        state.realizedGainsSek += realizedPnlSek;
      } else {
        state.realizedLossesSek += realizedPnlSek; // stored as a negative number
      }

      holding.quantity -= quantity;
      holding.totalCostSek -= costBasisSoldSek;
      if (holding.quantity <= 1e-9) {
        state.holdings = state.holdings.filter((h) => h !== holding);
      }
      state.cashSek += proceedsSek - FEE_SEK;
    }

    const trade: TradeRecord = {
      id: crypto.randomUUID(),
      t: new Date().toISOString(),
      symbol: quote.symbol || symbol,
      name: quote.name,
      side,
      quantity,
      price: quote.price,
      currency,
      fxRate: fx.rate,
      amountSek,
      feeSek: FEE_SEK,
      realizedPnlSek,
      cashAfterSek: state.cashSek,
    };
    state.trades.push(trade);
    if (state.trades.length > TRADES_CAP) state.trades = state.trades.slice(-TRADES_CAP);

    // Persist the execution price as the holding's last-known quote (buy and
    // sell) so degraded valuations can use it when providers are down.
    const heldAfter = state.holdings.find((h) => h.symbol === quote.symbol || h.symbol === symbol);
    if (heldAfter) {
      heldAfter.lastQuote = { price: quote.price, currency, fxRate: fx.rate, priceSek, asOf: trade.t };
    }

    const { portfolio } = await computePortfolio(state);
    appendSnapshot(state, portfolio.totalValueSek);
    await saveState(state);

    return json({ trade, cashSek: state.cashSek, totalValueSek: portfolio.totalValueSek });
  });
