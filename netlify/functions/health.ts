import { handle, json } from "./lib/http";

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "GET") return json({ error: "bad_request", detail: "method not allowed" }, 405);
    return json({ ok: true, time: new Date().toISOString() });
  });
