/**
 * Purpose: /admin/pretzel-api/proposals/<id>: POST `{ decision: "accept" | "reject" }` decides one of the chef's
 *          proposals to a memory (204): the team's by any partner, a partner's own by him only.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { CHEF_WRITES } from "@/features/admin/pretzel/chef-writes";
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS } from "@/features/admin/pretzel/routes";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handlePretzelWrite(request, CHEF_WRITES.decide((await params).id), ROUTE_DEPS);
}
