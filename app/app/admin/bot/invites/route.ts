/**
 * Purpose: POST /admin/bot/invites `{ label, ownerId? }`: a tracked, never-expiring invite link, as `/invite` makes on
 *          Discord (201 with the link). From the panel's own origin, for a signed-in team wallet
 *          (features/admin/discord/handlers.ts).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { handleWrite } from "@/features/admin/discord/handlers";
import { ROUTE_DEPS } from "@/features/admin/discord/routes";
import { WRITES } from "@/features/admin/discord/writes";

export const POST = (request: Request) => handleWrite(request, WRITES.invite, ROUTE_DEPS);
