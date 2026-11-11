/**
 * Purpose: the one door from the site's server to brot-vitrine (services/vitrine): `${ADMIN_VITRINE_URL}
 *          /internal/admin${path}` on loopback, the token as a bearer, the signed-in partner as `X-Brot-Wallet` and
 *          `X-Brot-Actor` (URL-encoded, as the bot's), JSON in and out, never cached, within 6 seconds for a read and
 *          12 for a write (a Croissant waits on n8n and its email). The answer is checked against its schema, and a
 *          failure is named, never thrown: not configured, unreachable, refused, malformed, or rejected (the service's
 *          own sentence and field). Neither the URL nor the token appears in a failure. Server code only.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import type { z } from "zod";

import type { PrivateService } from "../access/settings";
import { ACTOR_HEADER, actorHeader } from "../discord/actor";
import { VitrineErrorSchema } from "./schemas";

export type VitrineFailure = {
  ok: false;
  reason: "not_configured" | "unreachable" | "refused" | "malformed" | "rejected";
  status: number | null;
  /** A status, an error's name or a schema path; never the URL or the token. */
  detail: string;
  message: string | null;
  field: string | null;
};
export type VitrineResult<T> = { ok: true; data: T } | VitrineFailure;
export type VitrineCall = { wallet: string; actor: string; method?: "GET" | "POST"; body?: unknown };

const READ_MS = 6_000;
const WRITE_MS = 12_000;
/** The statuses whose body is the service's `{ error, message, field? }` about the request itself. */
const REJECTIONS = new Set([400, 404, 409, 413, 503]);

const fail = (
  reason: VitrineFailure["reason"],
  detail: string,
  more: Partial<VitrineFailure> = {},
): VitrineFailure => ({
  ok: false,
  reason,
  status: null,
  detail,
  message: null,
  field: null,
  ...more,
});

export async function callVitrine<T>(
  service: PrivateService | null,
  path: `/${string}`,
  schema: z.ZodType<T>,
  call: VitrineCall,
  fetcher: typeof fetch = fetch,
): Promise<VitrineResult<T>> {
  if (!service) return fail("not_configured", "ADMIN_VITRINE_URL is not set");
  const method = call.method ?? "GET";
  const headers: Record<string, string> = {
    authorization: `Bearer ${service.token}`,
    accept: "application/json",
    "x-brot-wallet": call.wallet,
    [ACTOR_HEADER]: actorHeader(call.actor),
  };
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
  const json: unknown = await answer.json().catch(() => undefined);
  if (REJECTIONS.has(status)) {
    const refusal = VitrineErrorSchema.safeParse(json);
    if (refusal.success)
      return fail("rejected", `HTTP ${status}`, {
        status,
        message: refusal.data.message,
        field: refusal.data.field ?? null,
      });
  }
  if (!answer.ok) return fail("refused", `HTTP ${status}`, { status });
  const parsed = schema.safeParse(json);
  if (!parsed.success) return fail("malformed", parsed.error.issues[0]?.path.join(".") || "body", { status });
  return { ok: true, data: parsed.data };
}
