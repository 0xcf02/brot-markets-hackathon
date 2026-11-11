/**
 * Purpose: /admin/pretzel-api/connections/<id>/check: POST checks the key again with its provider (listing the models,
 *          which spends nothing) and answers `{ ok, models }` or `{ ok: false, error }`.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS, WRITES } from "@/features/admin/pretzel/routes";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handlePretzelWrite(request, WRITES.check((await params).id), ROUTE_DEPS);
}
