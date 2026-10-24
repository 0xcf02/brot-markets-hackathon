/**
 * Purpose: /admin/discord/tickets?status=open|closed|all, the Bot-Discord tab's Tickets: behind the guard, the list the
 *          bot holds for the filter in the address (open when it names none or something else).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { requireAdminSession } from "@/features/admin/access/guard";
import { BotUnavailable } from "@/features/admin/discord/bot-unavailable";
import { loadTickets } from "@/features/admin/discord/load";
import { TICKET_STATUSES } from "@/features/admin/discord/schemas";
import { TicketsView } from "@/features/admin/discord/tickets";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function Page({ searchParams }: Props) {
  await requireAdminSession();
  const asked = (await searchParams).status;
  const status = TICKET_STATUSES.find((s) => s === asked) ?? "open";
  const read = await loadTickets(status);
  return read.ok ? <TicketsView data={read.data} status={status} /> : <BotUnavailable failure={read} what="Tickets" />;
}
