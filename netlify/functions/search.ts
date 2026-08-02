import { err, handle, json } from "./lib/http";
import { searchSymbols } from "./lib/providers";

export default async (req: Request): Promise<Response> =>
  handle(async () => {
    if (req.method !== "GET") return err(405, "bad_request", { detail: "method not allowed" });
    const q = new URL(req.url).searchParams.get("q")?.trim() ?? "";
    if (!q) return err(400, "bad_request", { detail: "query param 'q' is required" });
    const results = await searchSymbols(q);
    return json({ results });
  });
