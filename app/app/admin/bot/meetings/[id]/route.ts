/**
 * Purpose: /admin/bot/meetings/<id>: PUT `{ title }` renames a recorded meeting; DELETE removes its transcript, summary
 *          and any audio left (204; refused by the bot while it records). From the panel's own origin, for a signed-in
 *          team wallet (features/admin/discord/handlers.ts); an id that is not a plain positive number is a 404.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { handleWrite } from "@/features/admin/discord/handlers";
import { ROUTE_DEPS } from "@/features/admin/discord/routes";
import { WRITES } from "@/features/admin/discord/writes";

type Context = { params: Promise<{ id: string }> };

export async function PUT(request: Request, { params }: Context) {
  return handleWrite(request, WRITES.rename((await params).id), ROUTE_DEPS);
}

export async function DELETE(request: Request, { params }: Context) {
  return handleWrite(request, WRITES.remove((await params).id), ROUTE_DEPS);
}
