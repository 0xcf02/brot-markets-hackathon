/**
 * Purpose: POST /admin/build-log-api/weeks: save one week of the build log, from the panel's own origin, for a signed-in
 *          team wallet (features/admin/build-log/handlers.ts).
 * Version: 0.1.0
 * Sprint:  the build log (outside the roadmap; asked by Lucas on 2026-11-06)
 */
import { handleSaveWeek } from "@/features/admin/build-log/handlers";
import { ROUTE_DEPS } from "@/features/admin/build-log/routes";

export async function POST(request: Request) {
  return handleSaveWeek(request, ROUTE_DEPS);
}
