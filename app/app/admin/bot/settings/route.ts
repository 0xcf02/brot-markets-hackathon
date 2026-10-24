/**
 * Purpose: PUT /admin/bot/settings, any part of the bot's settings (gate, tickets, points, meet): checked here for known
 *          fields and types, by the bot against its limits, applied at once. From the panel's own origin, for a
 *          signed-in team wallet (features/admin/discord/handlers.ts).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { handleWrite } from "@/features/admin/discord/handlers";
import { ROUTE_DEPS } from "@/features/admin/discord/routes";
import { WRITES } from "@/features/admin/discord/writes";

export const PUT = (request: Request) => handleWrite(request, WRITES.settings, ROUTE_DEPS);
