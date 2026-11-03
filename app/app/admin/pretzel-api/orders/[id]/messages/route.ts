/**
 * Purpose: /admin/pretzel-api/orders/<id>/messages: POST `{ text }` sends the partner's next message to the chef
 *          (`{ accepted: true }`); a 409 while the last one is still being answered. Only his own order.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { CHEF_WRITES } from "@/features/admin/pretzel/chef-writes";
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS } from "@/features/admin/pretzel/routes";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handlePretzelWrite(request, CHEF_WRITES.message((await params).id), ROUTE_DEPS);
}
