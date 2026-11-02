/**
 * Purpose: /admin/pretzel-api/console-ticket: POST starts the partner's kitchen if needed and answers a one-use ticket
 *          (60 s) and the WebSocket's path for his console. The ticket is held as a hash by Pretzel and tied to him.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { CHEF_WRITES } from "@/features/admin/pretzel/chef-writes";
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS } from "@/features/admin/pretzel/routes";

export async function POST(request: Request) {
  return handlePretzelWrite(request, CHEF_WRITES.ticket, ROUTE_DEPS);
}
