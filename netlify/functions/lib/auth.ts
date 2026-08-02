/**
 * Bearer-token auth against OWNER_API_KEY / AGENT_API_KEY / VIEW_API_KEY env
 * vars, forming the privilege hierarchy owner ⊃ agent ⊃ view:
 *
 * - "owner" level: only OWNER_API_KEY is accepted.
 * - "agent" level: AGENT_API_KEY or OWNER_API_KEY are accepted.
 * - "view"  level: VIEW_API_KEY, AGENT_API_KEY or OWNER_API_KEY are accepted.
 * - An unset env var never matches (that level is denied, 401) — no
 *   localhost/dev exceptions.
 * Comparison is timing-safe.
 */

import { timingSafeEqual } from "node:crypto";
import { err } from "./http";

export type AuthLevel = "owner" | "agent" | "view";

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, "utf8");
  const bb = Buffer.from(b, "utf8");
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function matches(token: string, key: string | undefined): boolean {
  return typeof key === "string" && key.length > 0 && safeEqual(token, key);
}

/** Returns null when authorized, or a 401 Response. */
export function checkAuth(req: Request, level: AuthLevel): Response | null {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim() ?? "";
  if (!token) return err(401, "unauthorized");

  const okOwner = matches(token, process.env.OWNER_API_KEY);
  const okAgent = matches(token, process.env.AGENT_API_KEY);
  const okView = matches(token, process.env.VIEW_API_KEY);

  const authorized =
    level === "owner" ? okOwner :
    level === "agent" ? okAgent || okOwner :
    okView || okAgent || okOwner;

  return authorized ? null : err(401, "unauthorized");
}
