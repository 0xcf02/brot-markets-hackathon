/**
 * Purpose: the one door from the site's server to Pretzel's private API (services/pretzel): `${ADMIN_PRETZEL_URL}
 *          /internal/admin${path}` on loopback, the token as a bearer, and the signed-in partner on every call (the
 *          wallet, the role and the audit's actor, the last two URL-encoded as the bot's contract asks). JSON in and
 *          out, never cached, within 4 seconds for a read and 20 for a write (adding a key waits on the provider and
 *          the gateway). A failure is named, never thrown, and never carries the URL, the token or a key.
 *          The headers are exported for the one call that is not JSON, an artifact's file (artifact-file.ts).
 * Version: 0.3.0 (the headers, for the stations' files)
 * Sprint:  Pretzel F1 (2026-11-01), F2 (2026-11-02), F3 (2026-11-03)
 */
import type { z } from "zod";

import type { PrivateService } from "../access/settings";
import { ACTOR_HEADER, actorHeader, actorOf } from "../discord/actor";
import { PretzelErrorSchema } from "./schemas";

export type PretzelFailure = {
  ok: false;
  reason: "not_configured" | "unreachable" | "refused" | "malformed" | "rejected";
  status: number | null;
  detail: string;
  message: string | null;
  field: string | null;
};
export type PretzelResult<T> = { ok: true; data: T } | PretzelFailure;
export type Partner = { wallet: string; role: string | null };
export type PretzelCall = { method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown };

const READ_MS = 4_000;
const WRITE_MS = 20_000;
/** The statuses whose body (503: the chef, F2, is not installed) carries Pretzel's `{ error, message, field? }` about the request itself. */
const REJECTIONS = new Set([400, 403, 404, 409, 413, 502, 503]);

const fail = (
  reason: PretzelFailure["reason"],
  detail: string,
  more: Partial<PretzelFailure> = {},
): PretzelFailure => ({
  ok: false,
  reason,
  status: null,
  detail,
  message: null,
  field: null,
  ...more,
});

/** The token and the signed-in partner, as every call to Pretzel carries them (artifact-file.ts too). */
export function pretzelHeaders(service: PrivateService, partner: Partner, accept: string): Record<string, string> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${service.token}`,
    accept,
    "x-brot-wallet": partner.wallet,
    [ACTOR_HEADER]: actorHeader(actorOf(partner.wallet, partner.role)),
  };
  if (partner.role) headers["x-brot-role"] = encodeURIComponent(partner.role);
  return headers;
}

export async function callPretzel<T>(
  service: PrivateService | null,
  partner: Partner,
  path: `/${string}`,
  schema: z.ZodType<T>,
  call: PretzelCall = {},
  fetcher: typeof fetch = fetch,
): Promise<PretzelResult<T>> {
  if (!service) return fail("not_configured", "ADMIN_PRETZEL_URL is not set");
  const method = call.method ?? "GET";
  const headers = pretzelHeaders(service, partner, "application/json");
  if (call.body !== undefined) headers["content-type"] = "application/json";
  let answer: Response;
  try {
    answer = await fetcher(`${service.url}/internal/admin${path}`, {
      method,
      headers,
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(method === "GET" ? READ_MS : WRITE_MS),
    });
  } catch (error) {
    return fail("unreachable", error instanceof Error ? error.name : "Error");
  }
  const status = answer.status;
  const json: unknown = status === 204 ? undefined : await answer.json().catch(() => undefined);
  if (REJECTIONS.has(status)) {
    const refusal = PretzelErrorSchema.safeParse(json);
    return fail("rejected", `HTTP ${status}`, {
      status,
      message: refusal.success ? refusal.data.message : null,
      field: refusal.success ? (refusal.data.field ?? null) : null,
    });
  }
  if (!answer.ok) return fail("refused", `HTTP ${status}`, { status });
  const parsed = schema.safeParse(json);
  if (!parsed.success) return fail("malformed", parsed.error.issues[0]?.path.join(".") || "body", { status });
  return { ok: true, data: parsed.data };
}
