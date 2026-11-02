/**
 * Purpose: POST /admin/vitrine-api/oven: pause (with a reason), resume, or set today's cap of the outreach's sending,
 *          from the panel's own origin, for a signed-in team wallet (features/admin/vitrine/handlers.ts).
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { handleVitrineWrite, WRITES } from "@/features/admin/vitrine/handlers";
import { ROUTE_DEPS } from "@/features/admin/vitrine/routes";

export async function POST(request: Request) {
  return handleVitrineWrite(request, WRITES.oven(), ROUTE_DEPS);
}
