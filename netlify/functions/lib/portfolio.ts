/**
 * Shared portfolio valuation: quotes every holding live (15s quote/FX cache
 * applies) and computes the full portfolio response object per the contract.
 *
 * Degraded valuation (contract): a read MUST NOT fail because one holding's
 * provider is down. Each holding's quote AND FX fetch is individually
 * guarded:
 * - success → valued live and the holding's persisted lastQuote is refreshed
 *   (dirty flag returned so callers can save state);
 * - failure → valued from the persisted lastQuote (stale:true, priceAsOf =
 *   lastQuote.asOf), or — when no lastQuote exists — from the average cost
 *   (priceSek = avgCostSek, fxRate 1, stale:true, no priceAsOf).
 * dayChangePct is 0 for stale holdings. Totals use whatever prices applied.
 */

import { getFxRate } from "./fx";
import type { State } from "./store";
import { computeTaxSummary, type TaxSummary } from "./tax";
import { getQuote } from "./providers";

export interface HoldingOut {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  quantity: number;
  avgCostSek: number;
  price: number;
  priceSek: number;
  fxRate: number;
  marketValueSek: number;
  costBasisSek: number;
  unrealizedPnlSek: number;
  unrealizedPnlPct: number;
  dayChangePct: number;
  /** true when the price could not be refreshed live */
  stale?: boolean;
  /** ISO time of the price actually used (set when stale and known) */
  priceAsOf?: string;
}

export interface PortfolioOut {
  cashSek: number;
  totalDepositedSek: number;
  holdingsValueSek: number;
  totalValueSek: number;
  totalReturnSek: number;
  totalReturnPct: number;
  unrealizedPnlSek: number;
  realizedPnlSek: number;
  holdings: HoldingOut[];
  tax: TaxSummary;
}

export interface ComputeResult {
  portfolio: PortfolioOut;
  /** true when at least one holding's persisted lastQuote was refreshed. */
  lastQuotesUpdated: boolean;
}

export async function computePortfolio(state: State): Promise<ComputeResult> {
  const holdings: HoldingOut[] = [];
  let holdingsValueSek = 0;
  let totalCostBasisSek = 0;
  let lastQuotesUpdated = false;

  for (const h of state.holdings) {
    const avgCostSek = h.quantity > 0 ? h.totalCostSek / h.quantity : 0;
    const costBasisSek = h.totalCostSek;

    let name = h.name;
    let exchange = h.exchange;
    let currency = h.currency || "SEK";
    let price = avgCostSek;
    let fxRate = 1;
    let priceSek = avgCostSek;
    let stale: boolean | undefined;
    let priceAsOf: string | undefined;
    let dayChangePct = 0;

    try {
      const q = await getQuote(h.symbol);
      currency = q.currency || h.currency || "SEK";
      const fx = await getFxRate(currency);
      name = q.name || h.name;
      exchange = q.exchange || h.exchange;
      price = q.price;
      fxRate = fx.rate;
      priceSek = q.price * fx.rate;
      dayChangePct = q.changePercent;

      // Refresh persisted last-known quote (only when values changed).
      const lq = h.lastQuote;
      if (!lq || lq.price !== q.price || lq.fxRate !== fx.rate || lq.currency !== currency) {
        h.lastQuote = {
          price: q.price,
          currency,
          fxRate: fx.rate,
          priceSek,
          asOf: new Date().toISOString(),
        };
        lastQuotesUpdated = true;
      }
    } catch {
      // Degraded valuation: last known price, else average cost.
      const lq = h.lastQuote;
      stale = true;
      dayChangePct = 0;
      if (lq) {
        price = lq.price;
        currency = lq.currency;
        fxRate = lq.fxRate;
        priceSek = lq.priceSek;
        priceAsOf = lq.asOf;
      } else {
        price = avgCostSek;
        fxRate = 1;
        priceSek = avgCostSek;
        currency = h.currency || "SEK";
      }
    }
    const marketValueSek = priceSek * h.quantity;
    const unrealizedPnlSek = marketValueSek - costBasisSek;
    const unrealizedPnlPct = costBasisSek > 0 ? (unrealizedPnlSek / costBasisSek) * 100 : 0;

    holdings.push({
      symbol: h.symbol,
      name,
      exchange,
      currency,
      quantity: h.quantity,
      avgCostSek,
      price,
      priceSek,
      fxRate,
      marketValueSek,
      costBasisSek,
      unrealizedPnlSek,
      unrealizedPnlPct,
      dayChangePct,
      ...(stale ? { stale } : {}),
      ...(priceAsOf ? { priceAsOf } : {}),
    });
    holdingsValueSek += marketValueSek;
    totalCostBasisSek += costBasisSek;
  }

  const cashSek = state.cashSek;
  const totalValueSek = cashSek + holdingsValueSek;
  const totalReturnSek = totalValueSek - state.totalDepositedSek;
  const totalReturnPct = state.totalDepositedSek > 0 ? (totalReturnSek / state.totalDepositedSek) * 100 : 0;

  return {
    portfolio: {
      cashSek,
      totalDepositedSek: state.totalDepositedSek,
      holdingsValueSek,
      totalValueSek,
      totalReturnSek,
      totalReturnPct,
      unrealizedPnlSek: holdingsValueSek - totalCostBasisSek,
      realizedPnlSek: state.realizedGainsSek + state.realizedLossesSek,
      holdings,
      tax: computeTaxSummary(state.realizedGainsSek, state.realizedLossesSek, totalValueSek),
    },
    lastQuotesUpdated,
  };
}
