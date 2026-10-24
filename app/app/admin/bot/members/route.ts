/**
 * Purpose: GET /admin/bot/members?q=: up to 25 members of the Discord server whose name contains `q` (two characters at
 *          least), for the "who" pickers of the Invites and Points pages. A read: the session only, never cached
 *          (features/admin/discord/handlers.ts).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { handleMembers } from "@/features/admin/discord/handlers";
import { ROUTE_DEPS } from "@/features/admin/discord/routes";

export const GET = (request: Request) => handleMembers(request, ROUTE_DEPS);
