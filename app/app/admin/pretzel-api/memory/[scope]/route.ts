/**
 * Purpose: /admin/pretzel-api/memory/<project|team|mine>: PUT `{ body }` replaces that memory (204), within its
 *          size; Pretzel keeps the previous version. Any other scope is a 404.
 * Version: 0.1.0
 * Sprint:  Pretzel F2 (2026-11-02)
 */
import { CHEF_WRITES } from "@/features/admin/pretzel/chef-writes";
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS } from "@/features/admin/pretzel/routes";

type Context = { params: Promise<{ scope: string }> };

export async function PUT(request: Request, { params }: Context) {
  return handlePretzelWrite(request, CHEF_WRITES.memory((await params).scope), ROUTE_DEPS);
}
