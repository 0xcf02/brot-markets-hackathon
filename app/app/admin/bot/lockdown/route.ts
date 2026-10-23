/**
 * Purpose: POST /admin/bot/lockdown `{ "on": boolean }`: the Bot-Discord tab's Lock and Unlock, as `/lockdown on|off`
 *          does on Discord. From the panel's own origin, for a signed-in team wallet (features/admin/discord/handlers.ts).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { handleWrite } from "@/features/admin/discord/handlers";
import { ROUTE_DEPS } from "@/features/admin/discord/routes";
import { WRITES } from "@/features/admin/discord/writes";

export const POST = (request: Request) => handleWrite(request, WRITES.lockdown, ROUTE_DEPS);
