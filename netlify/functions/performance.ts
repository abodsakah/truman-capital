import { err, handle, json } from "./lib/http";
import { checkAuth } from "./lib/auth";
import { getState, SNAPSHOTS_CAP } from "./lib/store";

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "GET") return err(405, "bad_request", { detail: "method not allowed" });
    const authErr = checkAuth(req, "view");
    if (authErr) return authErr;

    const params = new URL(req.url).searchParams;
    const pointsRaw = Number(params.get("points") ?? "100");
    if (!Number.isFinite(pointsRaw) || pointsRaw <= 0) {
      return err(400, "bad_request", { detail: "invalid 'points' (positive integer, default 100)" });
    }
    const n = Math.min(Math.floor(pointsRaw), SNAPSHOTS_CAP);

    const state = await getState();
    const points = state.snapshots.slice(-n);
    return json({ points });
  });
