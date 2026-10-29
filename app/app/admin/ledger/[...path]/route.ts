/**
 * Purpose: POST /admin/ledger/<path>: the team panel's writes to the ledger's registries and its signed reads (records,
 *          private fields, the voucher batch's lines), from the panel's own origin, for a signed-in team wallet, each
 *          signed by that wallet (features/admin/ops/ledger-route.ts). Every other method is a 405.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import { getAdminSession } from "@/features/admin/access/guard";
import { adminSettings } from "@/features/admin/access/settings";
import { handleLedger } from "@/features/admin/ops/ledger-route";

type Context = { params: Promise<{ path: string[] }> };

export async function POST(request: Request, { params }: Context) {
  return handleLedger(request, (await params).path.join("/"), { settings: adminSettings, session: getAdminSession });
}
