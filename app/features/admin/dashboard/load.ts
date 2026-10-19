/**
 * Purpose: the dashboard's numbers, read on the server only, after the guard: the indexer's private route
 *          (`/internal/v1/admin/metrics` at ADMIN_INDEXER_URL, on loopback, with ADMIN_INDEXER_TOKEN as a bearer),
 *          never cached, within 4 seconds, and checked against the SDK's `AdminMetricsSchema` before anything is
 *          drawn. A failure is named (not configured, unreachable, refused, malformed), never a stack or the URL.
 *          The browser never sees the token, the route or the indexer's address: it receives the rendered page.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import "server-only";

import { AdminMetricsSchema, type AdminMetrics } from "@brot/sdk/schemas";

import { requireAdminSession } from "../access/guard";
import { adminSettings } from "../access/settings";

export type MetricsRead =
  | { ok: true; metrics: AdminMetrics }
  | { ok: false; reason: "not_configured" | "unreachable" | "refused" | "malformed"; detail: string };

const TIMEOUT_MS = 4_000;

export async function loadAdminMetrics(): Promise<MetricsRead> {
  await requireAdminSession();
  const indexer = adminSettings()?.indexer;
  if (!indexer) return { ok: false, reason: "not_configured", detail: "ADMIN_INDEXER_URL is not set" };
  let answer: Response;
  try {
    answer = await fetch(`${indexer.url}/internal/v1/admin/metrics`, {
      headers: { authorization: `Bearer ${indexer.token}`, accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    return { ok: false, reason: "unreachable", detail: error instanceof Error ? error.name : "Error" };
  }
  if (!answer.ok) return { ok: false, reason: "refused", detail: `HTTP ${answer.status}` };
  const parsed = AdminMetricsSchema.safeParse(await answer.json().catch(() => null));
  if (!parsed.success) return { ok: false, reason: "malformed", detail: parsed.error.issues[0]?.path.join(".") ?? "" };
  return { ok: true, metrics: parsed.data };
}
