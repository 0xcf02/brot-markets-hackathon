/**
 * Purpose: POST /admin/vitrine-api/campaigns/<id>/action: start a draft campaign, pause one (with a reason), resume
 *          it, or set its cap for today, from the panel's own origin, for a signed-in team wallet
 *          (features/admin/vitrine/handlers.ts); Vitrine refuses a stopped campaign.
 * Version: 0.1.0 (2026-11-07)
 * Sprint:  Vitrine by campaign (2026-11-07)
 */
import { handleVitrineWrite, WRITES } from "@/features/admin/vitrine/handlers";
import { ROUTE_DEPS } from "@/features/admin/vitrine/routes";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handleVitrineWrite(request, WRITES.campaign((await params).id), ROUTE_DEPS);
}
