import { err, handle, json } from "./lib/http";
import { checkAuth } from "./lib/auth";
import { computePortfolio } from "./lib/portfolio";
import { appendSnapshot, getState, saveState } from "./lib/store";

const MAX_DEPOSIT_SEK = 100_000_000;

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "POST") return err(405, "bad_request", { detail: "method not allowed" });
    const authErr = checkAuth(req, "owner");
    if (authErr) return authErr;

    const body = (await req.json().catch(() => null)) as { amountSek?: unknown } | null;
    const amount = body?.amountSek;
    if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0 || amount > MAX_DEPOSIT_SEK) {
      return err(400, "bad_request", {
        detail: `amountSek must be a number with 0 < amountSek <= ${MAX_DEPOSIT_SEK}`,
      });
    }

    const state = await getState();
    state.cashSek += amount;
    state.totalDepositedSek += amount;

    const { portfolio } = await computePortfolio(state);
    appendSnapshot(state, portfolio.totalValueSek);
    await saveState(state);

    return json({ cashSek: state.cashSek, totalDepositedSek: state.totalDepositedSek });
  });
