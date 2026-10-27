/**
 * Purpose: the site's server's one door to the v5 pages' two private services (Sprint 33): the indexer's
 *          `/internal/v1/admin/panel` and the ledger's `/internal/v1/panel/*` (each http on loopback, its token as a
 *          bearer), JSON in and out, never cached, within 4 seconds for a read and 10 for a write. The answer is
 *          checked against its schema before it is used, and a failure is named, never thrown: not configured,
 *          unreachable, refused (the token), malformed (another contract) or rejected (the ledger's own 400, 401, 403,
 *          404 or 429, with its sentence: why a record was refused). Neither the URL nor the token ever appears in a
 *          failure. Server code only; fetch is an argument so the tests need no network.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import type { z } from "zod";

import type { PrivateService } from "../access/settings";

export type PrivateFailure = {
  ok: false;
  reason: "not_configured" | "unreachable" | "refused" | "malformed" | "rejected";
  status: number | null;
  /** The service's own sentence, for a rejection; never a URL or a token. */
  message: string | null;
};
export type PrivateResult<T> = { ok: true; data: T } | PrivateFailure;

const READ_MS = 4_000;
const WRITE_MS = 10_000;
const REJECTIONS = new Set([400, 401, 403, 404, 409, 413, 429, 503]);

const fail = (reason: PrivateFailure["reason"], status: number | null = null, message: string | null = null) =>
  ({ ok: false, reason, status, message }) satisfies PrivateFailure;

export async function callPrivate<T>(
  service: PrivateService | null,
  path: `/${string}`,
  schema: z.ZodType<T>,
  call: { method?: "GET" | "POST"; body?: unknown } = {},
  fetcher: typeof fetch = fetch,
): Promise<PrivateResult<T>> {
  if (!service) return fail("not_configured");
  const method = call.method ?? "GET";
  let answer: Response;
  try {
    answer = await fetcher(`${service.url}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${service.token}`,
        accept: "application/json",
        ...(call.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(method === "GET" ? READ_MS : WRITE_MS),
    });
  } catch {
    return fail("unreachable");
  }
  const json: unknown = await answer.json().catch(() => undefined);
  const error = (json as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
  // A 401 for the token is the server's setting (refused); a 401 for a signature is the person's (rejected).
  if (REJECTIONS.has(answer.status) && !(answer.status === 401 && error?.code === "unauthorized")) {
    const message = error?.message;
    return fail("rejected", answer.status, typeof message === "string" ? message.slice(0, 300) : null);
  }
  if (!answer.ok) return fail("refused", answer.status);
  const parsed = schema.safeParse(json);
  return parsed.success ? { ok: true, data: parsed.data } : fail("malformed", answer.status);
}
