/**
 * Purpose: /admin/pretzel-api/orders/<id>/close: POST closes the partner's own order (204); its thread stays.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { CHEF_WRITES } from "@/features/admin/pretzel/chef-writes";
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS } from "@/features/admin/pretzel/routes";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handlePretzelWrite(request, CHEF_WRITES.close((await params).id), ROUTE_DEPS);
}
