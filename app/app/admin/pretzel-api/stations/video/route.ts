/**
 * Purpose: /admin/pretzel-api/stations/video: PUT `{ monthlyUsd }` changes the team's monthly video ceiling (0 to
 *          2,000; `{ monthlyUsd }` back). Any partner may change it, and Pretzel audits who did.
 * Version: 0.1.0
 * Sprint:  Pretzel F3 (2026-11-03)
 */
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS } from "@/features/admin/pretzel/routes";
import { STATION_WRITES } from "@/features/admin/pretzel/station-writes";

export async function PUT(request: Request) {
  return handlePretzelWrite(request, STATION_WRITES.ceiling, ROUTE_DEPS);
}
