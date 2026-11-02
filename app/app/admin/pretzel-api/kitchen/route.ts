/**
 * Purpose: /admin/pretzel-api/kitchen: POST `{ action: "start" | "stop" | "rebuild" }` for the signed-in partner's
 *          own sandbox (204). From the panel's own origin, for a signed-in team wallet (handlers.ts).
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { CHEF_WRITES } from "@/features/admin/pretzel/chef-writes";
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS } from "@/features/admin/pretzel/routes";

export async function POST(request: Request) {
  return handlePretzelWrite(request, CHEF_WRITES.kitchen, ROUTE_DEPS);
}
