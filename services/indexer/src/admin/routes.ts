/**
 * Purpose: the team's private route (the admin panel): `GET /internal/v1/admin/metrics`, every metric of the /admin
 *          dashboard (money.ts, pending.ts, campaigns.ts, wallets.ts, series.ts) in one answer shaped by
 *          `AdminMetricsSchema`, judged at the server's clock. Off (404) unless `INDEXER_ADMIN_TOKEN` is set; then only a request carrying
 *          `authorization: Bearer <that token>` gets an answer, compared in constant time. Never cached, no CORS
 *          header (no browser reads it: the site's server does, for a signed-in team wallet), errors as
 *          `{ error: { code, message } }` and never a stack trace.
 * Version: 0.3.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 *
 * The read API forwards only the five public routes it names (services/api/src/indexer-proxy.ts), and none starts
 * with `/internal/`; the token stands for the rest, since every user of a shared server can reach a loopback port.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { AdminMetrics } from "@brot/sdk/schemas";

import { freshness } from "../api/queries";
import type { Store } from "../db/store";
import { campaigns } from "./campaigns";
import { fees, reserve, volume } from "./money";
import { pending } from "./pending";
import { series } from "./series";
import { wallets } from "./wallets";

export const ADMIN_PREFIX = "/internal/";
export const ADMIN_METRICS_PATH = "/internal/v1/admin/metrics";

const answer = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
const refusal = (status: number, code: string, message: string) => answer({ error: { code, message } }, status);

/** Every metric at `now` (Unix seconds), read in one synchronous pass: no refresh lands halfway through it. */
export function computeAdminMetrics(store: Store, now: number): AdminMetrics {
  return {
    ...freshness(store),
    judged_at: String(now),
    volume: volume(store, now),
    reserve: reserve(store),
    fees: fees(store, now),
    pending: pending(store),
    campaigns: campaigns(store),
    wallets: wallets(store, now),
    series: series(store, now),
  };
}

const digest = (text: string) => createHash("sha256").update(text).digest();

/** The bearer token matches, compared over digests of equal length so the time says nothing about the token. */
export function bearerMatches(header: string | null, token: string): boolean {
  const given = /^Bearer (\S+)$/.exec(header ?? "")?.[1];
  return given !== undefined && timingSafeEqual(digest(given), digest(token));
}

/** One request under ADMIN_PREFIX in, one JSON answer out; never throws. */
export function handleAdmin(
  store: Store,
  request: Request,
  token: string | null,
  now: () => number = () => Math.floor(Date.now() / 1_000),
): Response {
  if (token === null) return refusal(404, "not_found", "No such route");
  if (!bearerMatches(request.headers.get("authorization"), token))
    return refusal(401, "unauthorized", "A team token is required");
  if (request.method !== "GET" && request.method !== "HEAD")
    return refusal(405, "method_not_allowed", "Read-only: GET or HEAD");
  const url = new URL(request.url);
  if (url.pathname !== ADMIN_METRICS_PATH) return refusal(404, "not_found", "No such route");
  if ([...url.searchParams.keys()].length > 0) return refusal(400, "unknown_parameter", "This route takes no query");
  try {
    return answer(computeAdminMetrics(store, now()), 200);
  } catch {
    return refusal(500, "internal", "The indexer could not answer");
  }
}
