import { err, handle, json } from "./lib/http";
import { checkAuth } from "./lib/auth";
import { getState } from "./lib/store";

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "GET") return err(405, "bad_request", { detail: "method not allowed" });
    const authErr = checkAuth(req, "view");
    if (authErr) return authErr;

    const params = new URL(req.url).searchParams;
    const limitRaw = Number(params.get("limit") ?? "50");
    if (!Number.isFinite(limitRaw) || limitRaw <= 0) {
      return err(400, "bad_request", { detail: "invalid 'limit' (positive integer, default 50)" });
    }
    const limit = Math.min(Math.floor(limitRaw), 5000);

    const state = await getState();
    const trades = state.trades.slice().reverse().slice(0, limit); // newest first
    return json({ trades });
  });
