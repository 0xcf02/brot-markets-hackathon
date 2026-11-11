/**
 * Purpose: POST /admin/vitrine-api/croissant/<id>: a Croissant request released or denied, through n8n's
 *          brot-croissant flow (so the investor gets the same email as from Discord), from the panel's own origin, for
 *          a signed-in team wallet (features/admin/vitrine/handlers.ts).
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { handleVitrineWrite, WRITES } from "@/features/admin/vitrine/handlers";
import { ROUTE_DEPS } from "@/features/admin/vitrine/routes";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  return handleVitrineWrite(request, WRITES.croissant((await params).id), ROUTE_DEPS);
}
