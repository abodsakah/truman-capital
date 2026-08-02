/**
 * Shared portfolio valuation: quotes every holding live (15s quote/FX cache
 * applies) and computes the full portfolio response object per the contract.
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

export async function computePortfolio(state: State): Promise<PortfolioOut> {
  const holdings: HoldingOut[] = [];
  let holdingsValueSek = 0;
  let totalCostBasisSek = 0;

  for (const h of state.holdings) {
    const q = await getQuote(h.symbol);
    const currency = q.currency || h.currency || "SEK";
    const fx = await getFxRate(currency);
    const priceSek = q.price * fx.rate;
    const marketValueSek = priceSek * h.quantity;
    const costBasisSek = h.totalCostSek;
    const unrealizedPnlSek = marketValueSek - costBasisSek;
    const unrealizedPnlPct = costBasisSek > 0 ? (unrealizedPnlSek / costBasisSek) * 100 : 0;

    holdings.push({
      symbol: h.symbol,
      name: q.name || h.name,
      exchange: q.exchange || h.exchange,
      currency,
      quantity: h.quantity,
      avgCostSek: h.quantity > 0 ? h.totalCostSek / h.quantity : 0,
      price: q.price,
      priceSek,
      fxRate: fx.rate,
      marketValueSek,
      costBasisSek,
      unrealizedPnlSek,
      unrealizedPnlPct,
      dayChangePct: q.changePercent,
    });
    holdingsValueSek += marketValueSek;
    totalCostBasisSek += costBasisSek;
  }

  const cashSek = state.cashSek;
  const totalValueSek = cashSek + holdingsValueSek;
  const totalReturnSek = totalValueSek - state.totalDepositedSek;
  const totalReturnPct = state.totalDepositedSek > 0 ? (totalReturnSek / state.totalDepositedSek) * 100 : 0;

  return {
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
  };
}
