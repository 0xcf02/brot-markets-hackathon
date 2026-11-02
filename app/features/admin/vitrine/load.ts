/**
 * Purpose: what the Vitrine page reads, on the server only and after the guard: one call to brot-vitrine's overview
 *          through client.ts, as the signed-in partner. The page gets the data or a named failure to show
 *          (unavailable.tsx); the browser never sees the service's address or token, only the rendered page.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import "server-only";

import { requireAdminSession, roleOf } from "../access/guard";
import { adminSettings } from "../access/settings";
import { actorOf } from "../discord/actor";
import { callVitrine } from "./client";
import { OverviewSchema } from "./schemas";

export async function loadOverview() {
  const session = await requireAdminSession();
  const actor = actorOf(session.wallet, roleOf(session.wallet));
  return callVitrine(adminSettings()?.vitrine ?? null, "/overview", OverviewSchema, { wallet: session.wallet, actor });
}
