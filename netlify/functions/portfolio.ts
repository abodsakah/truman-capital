import { handle, json } from "./lib/http";
import { checkAuth } from "./lib/auth";
import { computePortfolio } from "./lib/portfolio";
import { getState, maybeSnapshotOnRead, saveState } from "./lib/store";

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "GET") return json({ error: "bad_request", detail: "method not allowed" }, 405);
    const authErr = checkAuth(req, "view");
    if (authErr) return authErr;

    const state = await getState();
    const { portfolio, lastQuotesUpdated } = await computePortfolio(state);
    const snapshotChanged = maybeSnapshotOnRead(state, portfolio.totalValueSek);
    if (snapshotChanged || lastQuotesUpdated) {
      await saveState(state);
    }
    return json(portfolio);
  });
