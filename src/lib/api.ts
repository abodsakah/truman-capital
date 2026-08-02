import type {
  ApiErrorPayload,
  ChartResponse,
  DepositResponse,
  HealthResponse,
  PerformanceResponse,
  Portfolio,
  QuoteResponse,
  SearchResponse,
  TradeResponse,
  TradesResponse,
} from "./types";

const VIEW_KEY = "sms.viewToken";
const AGENT_KEY = "sms.agentToken";
const OWNER_KEY = "sms.ownerToken";
export const TOKEN_EVENT = "sms:tokens-changed";

export function getViewToken(): string {
  return localStorage.getItem(VIEW_KEY) ?? "";
}
export function getAgentToken(): string {
  return localStorage.getItem(AGENT_KEY) ?? "";
}
export function getOwnerToken(): string {
  return localStorage.getItem(OWNER_KEY) ?? "";
}
export function setViewToken(v: string): void {
  if (v) localStorage.setItem(VIEW_KEY, v);
  else localStorage.removeItem(VIEW_KEY);
  window.dispatchEvent(new Event(TOKEN_EVENT));
}
export function setAgentToken(v: string): void {
  if (v) localStorage.setItem(AGENT_KEY, v);
  else localStorage.removeItem(AGENT_KEY);
  window.dispatchEvent(new Event(TOKEN_EVENT));
}
export function setOwnerToken(v: string): void {
  if (v) localStorage.setItem(OWNER_KEY, v);
  else localStorage.removeItem(OWNER_KEY);
  window.dispatchEvent(new Event(TOKEN_EVENT));
}

export class ApiError extends Error {
  status: number;
  code: string;
  payload: ApiErrorPayload | null;

  constructor(status: number, code: string, payload: ApiErrorPayload | null) {
    super(payload?.detail || code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.payload = payload;
  }

  get isNetwork(): boolean {
    return this.status === 0;
  }
  get isUnauthorized(): boolean {
    return this.status === 401;
  }
  /** 502 from the market-data proxy (Yahoo unreachable / rate-limited). */
  get isUpstream(): boolean {
    return this.status === 502 || this.code === "upstream_unavailable";
  }
}

interface RequestOptions {
  method?: "GET" | "POST";
  body?: unknown;
  /**
   * Privilege hierarchy owner ⊃ agent ⊃ view; a higher key works wherever a
   * lower one is required.
   * - "view":  view → agent → owner
   * - "agent": agent → owner
   * - "owner": owner only (deposits, resets)
   */
  auth?: "none" | "view" | "agent" | "owner";
}

async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.auth === "view") {
    const t = getViewToken() || getAgentToken() || getOwnerToken();
    if (t) headers["Authorization"] = `Bearer ${t}`;
  } else if (opts.auth === "agent") {
    const t = getAgentToken() || getOwnerToken();
    if (t) headers["Authorization"] = `Bearer ${t}`;
  } else if (opts.auth === "owner") {
    const t = getOwnerToken();
    if (t) headers["Authorization"] = `Bearer ${t}`;
  }
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, "network_error", { error: "network_error" });
  }

  if (!res.ok) {
    let payload: ApiErrorPayload | null = null;
    try {
      payload = (await res.json()) as ApiErrorPayload;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, payload?.error ?? `http_${res.status}`, payload);
  }
  return (await res.json()) as T;
}

// ---- Public ----
export const fetchHealth = () => request<HealthResponse>("/api/health");
export const searchSymbols = (q: string) =>
  request<SearchResponse>(`/api/search?q=${encodeURIComponent(q)}`);
export const fetchQuotes = (symbols: string[]) =>
  request<QuoteResponse>(`/api/quote?symbols=${symbols.map(encodeURIComponent).join(",")}`);
export type ChartRange = "1d" | "5d" | "1mo" | "6mo" | "1y";
export const CHART_INTERVALS: Record<ChartRange, string> = {
  "1d": "5m",
  "5d": "15m",
  "1mo": "1d",
  "6mo": "1d",
  "1y": "1wk",
};
export const fetchChart = (symbol: string, range: ChartRange) =>
  request<ChartResponse>(
    `/api/chart?symbol=${encodeURIComponent(symbol)}&range=${range}&interval=${CHART_INTERVALS[range]}`,
  );

// ---- Read-only (view or agent token) ----
export const fetchPortfolio = () => request<Portfolio>("/api/portfolio", { auth: "view" });
export const fetchTrades = (limit = 50) =>
  request<TradesResponse>(`/api/trades?limit=${limit}`, { auth: "view" });
export const fetchPerformance = (points = 200) =>
  request<PerformanceResponse>(`/api/performance?points=${points}`, { auth: "view" });

// ---- Mutations ----
// Deposit/reset require the OWNER key; trades accept agent (or owner).
export const postDeposit = (amountSek: number) =>
  request<DepositResponse>("/api/deposit", {
    method: "POST",
    body: { amountSek },
    auth: "owner",
  });
export const postTrade = (symbol: string, side: "buy" | "sell", quantity: number) =>
  request<TradeResponse>("/api/trade", {
    method: "POST",
    body: { symbol, side, quantity },
    auth: "agent",
  });
export const postReset = () =>
  request<{ ok: boolean }>("/api/reset", {
    method: "POST",
    body: {},
    auth: "owner",
  });
