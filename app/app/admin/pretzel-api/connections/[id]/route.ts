/**
 * Purpose: /admin/pretzel-api/connections/<id>: PATCH `{ label?, budget?, status? }` changes a key (pause and resume
 *          block and unblock it at the gateway); DELETE revokes it (204). Only its owner, or anyone for a team key
 *          (Pretzel decides); an id that is not a plain positive number is a 404.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS, WRITES } from "@/features/admin/pretzel/routes";

type Context = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  return handlePretzelWrite(request, WRITES.change((await params).id), ROUTE_DEPS);
}

export async function DELETE(request: Request, { params }: Context) {
  return handlePretzelWrite(request, WRITES.revoke((await params).id), ROUTE_DEPS);
}
