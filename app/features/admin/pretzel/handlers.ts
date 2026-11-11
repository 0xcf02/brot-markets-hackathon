/**
 * Purpose: how the panel's routes under /admin/pretzel-api/ answer the browser. A write is refused, in this order, when
 *          the panel is off (503), the request comes from another origin (403), no team wallet is signed in (401),
 *          Pretzel is not configured (503), the path names nothing (404) or the body does not match its schema (400,
 *          with the field); only then is it sent to Pretzel as the signed-in partner. Pretzel's refusals keep their
 *          status and sentence (a key the provider refused, a connection that is not yours); an unreachable, refusing
 *          or malformed Pretzel is a 502 in words. Pure of Next's request scope (routes.ts passes the dependencies).
 * Version: 0.2.0 (PUT, for the chef's memory)
 * Sprint:  Pretzel F1 (2026-11-01), F2 (2026-11-02)
 */
import { NextResponse } from "next/server";
import type { z } from "zod";

import { jsonBody, reply } from "../access/respond";
import { fromOwnOrigin } from "../access/session";
import type { RouteDeps } from "../discord/handlers";
import { callPretzel, type PretzelFailure } from "./client";
import { REFUSALS } from "./copy";

export type { RouteDeps };

export type WriteSpec<T> = {
  method: "POST" | "PUT" | "PATCH" | "DELETE";
  path: `/${string}` | null;
  body: z.ZodType | null;
  answer: z.ZodType<T>;
  creates?: boolean;
};

type Code = keyof typeof REFUSALS | "pretzel_rejected";

const refuse = (status: number, code: Code, message: string, field?: string | null) =>
  reply({ error: { code, message, ...(field ? { field } : {}) } }, status);

export function fromPretzel(failure: PretzelFailure): NextResponse {
  if (failure.reason === "rejected" && failure.status !== null)
    return refuse(failure.status, "pretzel_rejected", failure.message ?? REFUSALS.invalid, failure.field);
  if (failure.reason === "not_configured") return refuse(503, "pretzel_off", REFUSALS.pretzel_off);
  const code = `pretzel_${failure.reason}` as "pretzel_unreachable" | "pretzel_refused" | "pretzel_malformed";
  console.warn(`admin: Pretzel's admin API failed (${failure.reason}, ${failure.detail})`);
  return refuse(502, code, REFUSALS[code]);
}

/** `/connections/<id><tail>` for a plain positive id; null otherwise (the route answers 404). */
export const connectionPath = (raw: string, tail: "" | "/check" = ""): `/${string}` | null =>
  /^[1-9]\d{0,8}$/.test(raw) ? `/connections/${raw}${tail}` : null;

export async function handlePretzelWrite<T>(request: Request, spec: WriteSpec<T>, deps: RouteDeps) {
  const settings = deps.settings();
  if (!settings) return refuse(503, "admin_off", REFUSALS.admin_off);
  if (!fromOwnOrigin(request, settings)) return refuse(403, "cross_origin", REFUSALS.cross_origin);
  const session = await deps.session();
  if (!session) return refuse(401, "signed_out", REFUSALS.signed_out);
  if (!settings.pretzel) return refuse(503, "pretzel_off", REFUSALS.pretzel_off);
  if (!spec.path) return refuse(404, "not_found", REFUSALS.not_found);
  let body: unknown;
  if (spec.body) {
    const parsed = spec.body.safeParse(await jsonBody(request));
    if (!parsed.success) return refuse(400, "invalid", REFUSALS.invalid, parsed.error.issues[0]?.path.join("."));
    body = parsed.data;
  }
  const partner = { wallet: session.wallet, role: deps.roleOf(session.wallet) };
  const call = { method: spec.method, body };
  const result = await callPretzel(settings.pretzel, partner, spec.path, spec.answer, call, deps.fetcher);
  if (!result.ok) return fromPretzel(result);
  if (result.data === undefined)
    return new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });
  return reply(result.data, spec.creates ? 201 : 200);
}
