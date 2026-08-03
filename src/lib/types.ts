// Types written from docs/API.md (v1). Do not import from netlify/.

export interface HealthResponse {
  ok: boolean;
  time: string;
}

export interface Quote {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  marketState: string;
  marketTime: string;
  fxRate: number;
  priceSek: number;
}

export interface QuoteResponse {
  quotes: Quote[];
  fxTimestamp: string;
}

export interface SearchResult {
  symbol: string;
  name: string;
  exchange: string;
  type: string;
  currency: string;
}

export interface SearchResponse {
  results: SearchResult[];
}

export interface ChartPoint {
  t: string;
  close: number;
  closeSek: number;
}

export interface ChartResponse {
  symbol: string;
  currency: string;
  fxRate: number;
  points: ChartPoint[];
}

export interface Holding {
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
  /** Set when the live quote/FX could not be fetched; price is last known (or avg-cost fallback). */
  stale?: boolean;
  /** ISO time of the last known price, present when stale. */
  priceAsOf?: string;
}

export interface TaxSummary {
  realizedGainsSek: number;
  realizedLossesSek: number;
  netTaxableSek: number;
  taxRatePct: number;
  estimatedTaxSek: number;
  iskEstimateAnnualSek: number;
  netAfterTaxSek: number;
}

export interface Portfolio {
  cashSek: number;
  totalDepositedSek: number;
  holdingsValueSek: number;
  totalValueSek: number;
  totalReturnSek: number;
  totalReturnPct: number;
  unrealizedPnlSek: number;
  realizedPnlSek: number;
  holdings: Holding[];
  tax: TaxSummary;
}

export interface Trade {
  id: string;
  t: string;
  symbol: string;
  name: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  currency: string;
  fxRate: number;
  amountSek: number;
  feeSek: number;
  realizedPnlSek: number | null;
  cashAfterSek: number;
}

export interface TradesResponse {
  trades: Trade[];
}

export interface PerformancePoint {
  t: string;
  valueSek: number;
}

export interface PerformanceResponse {
  points: PerformancePoint[];
}

export interface DepositResponse {
  cashSek: number;
  totalDepositedSek: number;
}

export interface TradeResponse {
  trade: Trade;
  cashSek: number;
  totalValueSek: number;
}

export interface ApiErrorPayload {
  error?: string;
  detail?: string;
  neededSek?: number;
  cashSek?: number;
  have?: number;
  want?: number;
}
