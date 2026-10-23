/**
 * Purpose: /admin/discord/invites, the Bot-Discord tab's Invites: behind the guard, the form for a new tracked link and
 *          the scoreboard of the links the bot tracks.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { BotUnavailable } from "@/features/admin/discord/bot-unavailable";
import { InvitesView } from "@/features/admin/discord/invites";
import { loadInvites } from "@/features/admin/discord/load";

export default async function Page() {
  await requireAdminSession();
  const read = await loadInvites();
  return read.ok ? <InvitesView data={read.data} /> : <BotUnavailable failure={read} what="Invites" />;
}
