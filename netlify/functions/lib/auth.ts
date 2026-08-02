/**
 * Bearer-token auth against AGENT_API_KEY / VIEW_API_KEY env vars.
 *
 * - "agent" level: only AGENT_API_KEY is accepted.
 * - "view" level: VIEW_API_KEY or AGENT_API_KEY are accepted.
 * - If the required env var is unset, that level is denied (401) — no
 *   localhost/dev exceptions.
 * Comparison is timing-safe.
 */

import { timingSafeEqual } from "node:crypto";
import { err } from "./http";

export type AuthLevel = "agent" | "view";

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

/** Returns null when authorized, or a 401 Response. */
export function checkAuth(req: Request, level: AuthLevel): Response | null {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim() ?? "";
  if (!token) return err(401, "unauthorized");

  const agentKey = process.env.AGENT_API_KEY;
  const viewKey = process.env.VIEW_API_KEY;

  const okAgent = typeof agentKey === "string" && agentKey.length > 0 && safeEqual(token, agentKey);
  const okView = typeof viewKey === "string" && viewKey.length > 0 && safeEqual(token, viewKey);

  const authorized = level === "agent" ? okAgent : okAgent || okView;
  return authorized ? null : err(401, "unauthorized");
}
