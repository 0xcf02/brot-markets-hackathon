/**
 * Purpose: /admin/pretzel-api/connections: POST `{ provider, label, key, budget?, team? }` adds an API key, which
 *          Pretzel checks with its provider before keeping it sealed (201 with its id). From the panel's own origin,
 *          for a signed-in team wallet (features/admin/pretzel/handlers.ts).
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { handlePretzelWrite } from "@/features/admin/pretzel/handlers";
import { ROUTE_DEPS, WRITES } from "@/features/admin/pretzel/routes";

export async function POST(request: Request) {
  return handlePretzelWrite(request, WRITES.add, ROUTE_DEPS);
}
