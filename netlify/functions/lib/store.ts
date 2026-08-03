/**
 * Persistence layer backed by Netlify Blobs.
 *
 * Store: "portfolio", key: "state.json". Read-modify-write per request is
 * acceptable (single agent, per contract). getState() seeds an empty state
 * when the blob is missing. Trades are capped at the last 5000 entries and
 * snapshots at the last 2000.
 */

import { getStore } from "@netlify/blobs";

export const TRADES_CAP = 5000;
export const SNAPSHOTS_CAP = 2000;
export const SNAPSHOT_MIN_INTERVAL_MS = 60_000;

export interface LastQuote {
  price: number;
  currency: string;
  fxRate: number;
  priceSek: number;
  /** ISO time the quote was captured */
  asOf: string;
}

export interface HoldingState {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  quantity: number;
  /** Total SEK cost basis of the position (avg-cost method). */
  totalCostSek: number;
  /** Last known live quote, persisted for degraded valuation. */
  lastQuote?: LastQuote;
}

export interface TradeRecord {
  id: string;
  /** ISO time */
  t: string;
  symbol: string;
  name: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  currency: string;
  fxRate: number;
  /** quantity * priceSek, always positive */
  amountSek: number;
  feeSek: number;
  /** set on sells, null on buys */
  realizedPnlSek: number | null;
  cashAfterSek: number;
}

export interface Snapshot {
  t: string;
  valueSek: number;
}

export interface State {
  cashSek: number;
  totalDepositedSek: number;
  realizedGainsSek: number;
  /** negative realized results, stored as a negative number */
  realizedLossesSek: number;
  holdings: HoldingState[];
  trades: TradeRecord[];
  snapshots: Snapshot[];
}

const STORE_NAME = "portfolio";
const STATE_KEY = "state.json";

export function seedState(): State {
  return {
    cashSek: 0,
    totalDepositedSek: 0,
    realizedGainsSek: 0,
    realizedLossesSek: 0,
    holdings: [],
    trades: [],
    snapshots: [],
  };
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function str(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

/** Defensive validation of a persisted lastQuote; undefined when malformed. */
function normalizeLastQuote(v: unknown): LastQuote | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const r = v as Record<string, unknown>;
  const { price, currency, fxRate, priceSek, asOf } = r;
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return undefined;
  if (typeof fxRate !== "number" || !Number.isFinite(fxRate) || fxRate <= 0) return undefined;
  if (typeof priceSek !== "number" || !Number.isFinite(priceSek) || priceSek <= 0) return undefined;
  if (typeof currency !== "string" || !currency) return undefined;
  if (typeof asOf !== "string" || !asOf || !Number.isFinite(Date.parse(asOf))) return undefined;
  return { price, currency, fxRate, priceSek, asOf };
}

/** Defensive normalization of whatever JSON is in the blob. */
function normalize(raw: unknown): State {
  if (typeof raw !== "object" || raw === null) return seedState();
  const r = raw as Record<string, unknown>;
  const base = seedState();

  const holdings: HoldingState[] = [];
  if (Array.isArray(r.holdings)) {
    for (const h of r.holdings) {
      if (typeof h !== "object" || h === null) continue;
      const hr = h as Record<string, unknown>;
      const symbol = str(hr.symbol);
      const quantity = num(hr.quantity);
      if (!symbol || quantity <= 0) continue;
      const lastQuote = normalizeLastQuote(hr.lastQuote);
      holdings.push({
        symbol,
        name: str(hr.name, symbol),
        exchange: str(hr.exchange),
        currency: str(hr.currency, "SEK"),
        quantity,
        totalCostSek: num(hr.totalCostSek),
        ...(lastQuote ? { lastQuote } : {}),
      });
    }
  }

  const trades: TradeRecord[] = [];
  if (Array.isArray(r.trades)) {
    for (const t of r.trades) {
      if (typeof t !== "object" || t === null) continue;
      const tr = t as Record<string, unknown>;
      const side = tr.side === "buy" || tr.side === "sell" ? tr.side : null;
      if (!side || !str(tr.symbol)) continue;
      trades.push({
        id: str(tr.id, crypto.randomUUID()),
        t: str(tr.t, new Date().toISOString()),
        symbol: str(tr.symbol),
        name: str(tr.name, str(tr.symbol)),
        side,
        quantity: num(tr.quantity),
        price: num(tr.price),
        currency: str(tr.currency, "SEK"),
        fxRate: num(tr.fxRate, 1),
        amountSek: num(tr.amountSek),
        feeSek: num(tr.feeSek),
        realizedPnlSek: typeof tr.realizedPnlSek === "number" ? tr.realizedPnlSek : null,
        cashAfterSek: num(tr.cashAfterSek),
      });
    }
  }

  const snapshots: Snapshot[] = [];
  if (Array.isArray(r.snapshots)) {
    for (const s of r.snapshots) {
      if (typeof s !== "object" || s === null) continue;
      const sr = s as Record<string, unknown>;
      const t = str(sr.t);
      if (!t) continue;
      snapshots.push({ t, valueSek: num(sr.valueSek) });
    }
  }

  return {
    ...base,
    cashSek: num(r.cashSek),
    totalDepositedSek: num(r.totalDepositedSek),
    realizedGainsSek: num(r.realizedGainsSek),
    realizedLossesSek: num(r.realizedLossesSek),
    holdings,
    trades: trades.slice(-TRADES_CAP),
    snapshots: snapshots.slice(-SNAPSHOTS_CAP),
  };
}

export async function getState(): Promise<State> {
  // Strong consistency: financial state must never read stale (a deposit in
  // one function instance must be visible to a trade in another immediately).
  const store = getStore({ name: STORE_NAME, consistency: "strong" });
  let raw: unknown = null;
  try {
    raw = await store.get(STATE_KEY, { type: "json" });
  } catch (e) {
    console.error("blobs get failed, seeding empty state", e);
  }
  if (raw === null || raw === undefined) return seedState();
  return normalize(raw);
}

export async function saveState(state: State): Promise<void> {
  // Enforce caps on every write.
  state.trades = state.trades.slice(-TRADES_CAP);
  state.snapshots = state.snapshots.slice(-SNAPSHOTS_CAP);
  const store = getStore({ name: STORE_NAME, consistency: "strong" });
  await store.setJSON(STATE_KEY, state);
}

/* ------------------------------- snapshots -------------------------------- */

/** Append a snapshot (mutating calls). Caps at the last 2000 entries. */
export function appendSnapshot(state: State, valueSek: number): void {
  state.snapshots.push({ t: new Date().toISOString(), valueSek });
  if (state.snapshots.length > SNAPSHOTS_CAP) {
    state.snapshots = state.snapshots.slice(-SNAPSHOTS_CAP);
  }
}

/**
 * Append a snapshot on a portfolio read only when ≥60s since the last one.
 * Returns true when a snapshot was appended (caller must saveState()).
 */
export function maybeSnapshotOnRead(state: State, valueSek: number): boolean {
  const last = state.snapshots[state.snapshots.length - 1];
  if (last) {
    const lastMs = Date.parse(last.t);
    if (Number.isFinite(lastMs) && Date.now() - lastMs < SNAPSHOT_MIN_INTERVAL_MS) {
      return false;
    }
  }
  appendSnapshot(state, valueSek);
  return true;
}
