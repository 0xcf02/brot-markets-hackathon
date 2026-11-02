/**
 * Purpose: /admin/pretzel-api/orders: POST `{ title, text }` opens an order with the chef in the partner's own
 *          kitchen and sends its first message (201 with its id).
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { CHEF_WRITES } from "@/features/admin/pretzel/chef-writes";
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS } from "@/features/admin/pretzel/routes";

export async function POST(request: Request) {
  return handlePretzelWrite(request, CHEF_WRITES.order, ROUTE_DEPS);
}
