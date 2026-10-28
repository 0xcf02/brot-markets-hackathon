/**
 * Purpose: what the ledger's panel and BD routes share (Sprint 33): JSON answers never cached, errors as
 *          `{ error: { code, message } }` without a stack, the body read as JSON under 4 KB and parsed by its schema
 *          (a field too many refused), and the rate limits [PROP]: the team's routes per signer or route and in total,
 *          the BD's route per client, per wallet and in total, each a sliding window (crumbs/challenges.ts's limiter).
 *          Since the fix round: a global limit on signature checks, and a cap on the keys a limiter keeps.
 * Version: 0.2.0 (the fix round)
 * Sprint:  33 (the team panel for v5)
 */
import type { z } from "zod";

import type { Limit } from "../crumbs/rules";

export const MAX_BODY = 4_096;

export const PANEL_LIMITS = {
  /** The team's reads (the overview), per route. */
  read: { count: 60, seconds: 60 },
  /** The team's writes and signed reads, per signer, and all of them together. */
  perSigner: { count: 30, seconds: 60 },
  writes: { count: 240, seconds: 60 },
  /** A BD's own statement: per client, per BD wallet, and in total. */
  bdClient: { count: 30, seconds: 60 },
  bdWallet: { count: 20, seconds: 3_600 },
  bdTotal: { count: 300, seconds: 60 },
  /** Every signature check, whatever the client or the wallet named: no header rotates it (the fix round). */
  verifyAll: { count: 600, seconds: 60 },
} as const satisfies Record<string, Limit>;

/** The keys a limiter keeps apart at most; past it, new keys share one bucket (the fix round) [PROP]. */
export const LIMITER_KEYS = { maxKeys: 10_000, overflow: () => "overflow" };

export const json = (body: unknown, status = 200) =>
  new Response(
    JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
    { status, headers: { "content-type": "application/json", "cache-control": "no-store" } },
  );
export const fail = (status: number, code: string, message: string) => json({ error: { code, message } }, status);
export const BUSY = () => fail(429, "rate_limited", "Too many requests: try again later");
export const TOO_LARGE = () => fail(413, "too_large", "At most 4 KB");

/** The body as JSON under its size limit, parsed by `schema`; "large" past the limit, null for anything else. */
export async function bodyOf<T>(request: Request, schema: z.ZodType<T>): Promise<T | null | "large"> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return "large";
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY) return "large";
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
