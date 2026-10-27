/**
 * Purpose: what every v5 page of the team panel reads on the server, after the guard (Sprint 33): the indexer's panel
 *          facts and the ledger's overview, in parallel, each checked against its SDK schema, each failure named
 *          (ops/private.ts) so a page draws what it has and says what it lacks. The browser receives the rendered
 *          page, never a token, a route or a service's address. Chain reads (the config, a credits record, the fee
 *          vault) are the browser's own, through the site's RPC, since an act is prepared from the chain as it is now.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import "server-only";

import { AdminPanelSchema, LedgerOverviewSchema, type AdminPanel, type LedgerOverview } from "@brot/sdk/schemas";

import { requireAdminSession } from "../access/guard";
import { adminSettings } from "../access/settings";
import { callPrivate, type PrivateResult } from "./private";

export type PanelData = { indexer: PrivateResult<AdminPanel>; ledger: PrivateResult<LedgerOverview> };

export async function loadPanelData(): Promise<PanelData> {
  await requireAdminSession();
  const settings = adminSettings();
  const [indexer, ledger] = await Promise.all([
    callPrivate(settings?.indexer ?? null, "/internal/v1/admin/panel", AdminPanelSchema),
    callPrivate(settings?.ledger ?? null, "/internal/v1/panel/overview", LedgerOverviewSchema),
  ]);
  return { indexer, ledger };
}
