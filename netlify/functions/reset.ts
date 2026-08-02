import { err, handle, json } from "./lib/http";
import { checkAuth } from "./lib/auth";
import { saveState, seedState } from "./lib/store";

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "POST") return err(405, "bad_request", { detail: "method not allowed" });
    const authErr = checkAuth(req, "agent");
    if (authErr) return authErr;

    await saveState(seedState());
    return json({ ok: true });
  });
