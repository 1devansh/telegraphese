// Shared access code for the live tools on the public MCP endpoint.

import { createHash, timingSafeEqual } from "node:crypto";

/** The code a request carries: `?code=` on the URL, or `Authorization: Bearer <code>`. */
export function codeFrom(req: Request): string | null {
  const fromUrl = new URL(req.url).searchParams.get("code")?.trim();
  if (fromUrl) return fromUrl;
  const auth = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  return auth || null;
}

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Constant-time comparison. No code configured means the endpoint is open. */
export function codeMatches(expected: string | null, given: string | null): boolean {
  if (!expected) return true;
  if (!given) return false;
  return timingSafeEqual(digest(expected), digest(given));
}
