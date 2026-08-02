/**
 * Swedish tax computations per the API contract (aktie- & fondkonto model):
 *
 * - 30% tax on net realized gains. Losses offset gains; the taxable base is
 *   floored at 0. (Simplification of the 70%-kvottering rule — documented in
 *   README per the contract.)
 * - ISK schablonskatt estimate (informational only): capital base ≈ current
 *   total value; schablonintäkt = base × max(statslåneränta + 1%, 1.25%),
 *   taxed at 30%. With statslåneränta 2.96% (2025): max(3.96%, 1.25%) × 30%
 *   = 1.188% of the base per year.
 */

export const TAX_RATE = 0.3;
export const TAX_RATE_PCT = 30;
export const STATSLANERANTA = 0.0296; // 2.96% (2025), constant per contract
export const ISK_SCHABLON_FLOOR = 0.0125; // 1.25%
export const ISK_SCHABLON_RATE = Math.max(STATSLANERANTA + 0.01, ISK_SCHABLON_FLOOR); // 3.96%
export const ISK_EFFECTIVE_RATE = ISK_SCHABLON_RATE * TAX_RATE; // 1.188%

export interface TaxSummary {
  realizedGainsSek: number;
  realizedLossesSek: number;
  netTaxableSek: number;
  taxRatePct: number;
  estimatedTaxSek: number;
  iskEstimateAnnualSek: number;
  netAfterTaxSek: number;
}

/**
 * @param realizedGainsSek positive realized results
 * @param realizedLossesSek negative realized results (negative number)
 * @param totalValueSek current total portfolio value (cash + holdings)
 */
export function computeTaxSummary(
  realizedGainsSek: number,
  realizedLossesSek: number,
  totalValueSek: number,
): TaxSummary {
  const netTaxableSek = Math.max(0, realizedGainsSek + realizedLossesSek);
  const estimatedTaxSek = netTaxableSek * TAX_RATE;
  return {
    realizedGainsSek,
    realizedLossesSek,
    netTaxableSek,
    taxRatePct: TAX_RATE_PCT,
    estimatedTaxSek,
    iskEstimateAnnualSek: totalValueSek * ISK_EFFECTIVE_RATE,
    netAfterTaxSek: totalValueSek - estimatedTaxSek,
  };
}

/**
 * Realized result of a sell: proceeds minus the avg-cost basis of the shares
 * sold. Positive → gain, negative → loss.
 */
export function realizedPnlOnSell(proceedsSek: number, costBasisSoldSek: number, feeSek = 0): number {
  return proceedsSek - feeSek - costBasisSoldSek;
}
