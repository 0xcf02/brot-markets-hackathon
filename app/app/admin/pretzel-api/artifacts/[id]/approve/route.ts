/**
 * Purpose: /admin/pretzel-api/artifacts/<id>/approve: POST marks an artifact of the partner's own order approved (204),
 *          which the artifacts folder's cap then keeps. Pretzel audits it with the partner as the actor.
 * Version: 0.1.0
 * Sprint:  Pretzel F3 (2026-11-03)
 */
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS } from "@/features/admin/pretzel/routes";
import { STATION_WRITES } from "@/features/admin/pretzel/station-writes";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handlePretzelWrite(request, STATION_WRITES.approve((await params).id), ROUTE_DEPS);
}
