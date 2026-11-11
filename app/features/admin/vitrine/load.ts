/**
 * Purpose: what the Vitrine page reads, on the server only and after the guard: brot-vitrine's overview of one
 *          campaign (`?c=` on the page, passed on as `?campaign=`; none, and Vitrine picks the newest not stopped)
 *          and the list of campaigns for the switcher, both through client.ts, as the signed-in partner. The page gets
 *          the data or a named failure to show (unavailable.tsx); the browser never sees the service's address or
 *          token, only the rendered page.
 * Version: 0.2.0 (2026-11-07: by campaign, and the list)
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02); Vitrine by campaign (2026-11-07)
 */
import "server-only";

import { requireAdminSession, roleOf } from "../access/guard";
import { adminSettings } from "../access/settings";
import { actorOf } from "../discord/actor";
import { callVitrine } from "./client";
import { campaignOk } from "./handlers";
import { OverviewSchema } from "./schemas";
import { CampaignsSchema } from "./schemas-campaign";

/** The page's `?c=`: a campaign id, or null (Vitrine's default) for anything else. */
export function campaignOfParam(raw: string | string[] | undefined): string | null {
  const c = typeof raw === "string" ? raw.trim() : "";
  return campaignOk(c) ? c : null;
}

async function who() {
  const session = await requireAdminSession();
  return { wallet: session.wallet, actor: actorOf(session.wallet, roleOf(session.wallet)) };
}

export async function loadOverview(campaign: string | null) {
  const path = campaign ? (`/overview?campaign=${campaign}` as const) : "/overview";
  return callVitrine(adminSettings()?.vitrine ?? null, path, OverviewSchema, await who());
}

export async function loadCampaigns() {
  return callVitrine(adminSettings()?.vitrine ?? null, "/campaigns", CampaignsSchema, await who());
}
