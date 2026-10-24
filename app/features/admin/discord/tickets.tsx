/**
 * Purpose: the Bot-Discord tab's Tickets (GET /tickets): a filter of links (open, closed, all; the page reads it from
 *          the address, so it can be shared and survives a reload), the counts by status, and the list: each ticket's
 *          number, title linked to its post or thread on Discord, kind, status in the bot's words (its code as the
 *          title), author and last change. The answers to
 *          the ticket's form stay on Discord.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import Link from "next/link";

import { Card } from "@/components/ui/card";
import { cx } from "@/components/ui/cx";
import { Chip, type Tone } from "./chip";
import { nameOf, whole } from "./format";
import { LocalTime } from "./local-time";
import { TICKET_STATUSES, type Tickets, type TicketStatus } from "./schemas";
import { DataTable, EmptyRow, TD } from "./table";

const KIND: Record<Tickets["tickets"][number]["kind"], { label: string; tone: Tone }> = {
  bug: { label: "Bug", tone: "review" },
  idea: { label: "Idea", tone: "open" },
  security: { label: "Security", tone: "danger" },
};

const FILTER_LABEL: Record<TicketStatus, string> = { open: "Open", closed: "Closed", all: "All" };

export function TicketsView({ data, status }: { data: Tickets; status: TicketStatus }) {
  const byStatus = Object.entries(data.counts.byStatus);
  return (
    <div className="space-y-5" data-testid="bot-tickets">
      <Card as="section" aria-labelledby="tickets-filter" className="min-w-0 space-y-3 p-4">
        <h2 id="tickets-filter" className="panel-head">
          Tickets
          <span className="hint">
            {whole(data.counts.open)} open · {whole(data.counts.closed)} closed
          </span>
        </h2>
        <nav aria-label="Ticket filter" className="flex flex-wrap gap-1.5">
          {TICKET_STATUSES.map((s) => (
            <Link
              key={s}
              href={`/admin/discord/tickets?status=${s}`}
              aria-current={s === status ? "page" : undefined}
              className={cx(
                "inline-flex min-h-8 items-center rounded-sm border px-2.5 text-[12.5px]",
                s === status ? "border-accent bg-pressed-bg text-pressed-fg" : "border-line text-muted hover:text-text",
              )}
            >
              {FILTER_LABEL[s]}
            </Link>
          ))}
        </nav>
        {byStatus.length > 0 ? (
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0 text-xs text-muted">
            {byStatus.map(([name, n]) => (
              <li key={name} className="rounded-full border border-line px-2 py-0.5">
                {name}: <span className="tabular-nums text-text">{whole(n)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
      <DataTable
        id="tickets-list"
        title={`${FILTER_LABEL[status]} tickets`}
        hint={`${whole(data.tickets.length)} shown`}
        left={6}
        head={["#", "Ticket", "Kind", "Status", "Author", "Updated"]}
      >
        {data.tickets.length === 0 ? <EmptyRow span={6} text="No tickets here." /> : null}
        {data.tickets.map((t) => (
          <tr key={t.id}>
            <td className={`${TD} tabular-nums text-dim`}>{t.id}</td>
            <td className={`${TD} min-w-48`}>
              {t.url ? (
                <a
                  href={t.url}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium underline-offset-2 hover:underline"
                >
                  {t.title}
                </a>
              ) : (
                <span className="font-medium">{t.title}</span>
              )}
            </td>
            <td className={TD}>
              <Chip tone={KIND[t.kind].tone}>{KIND[t.kind].label}</Chip>
            </td>
            <td className={`${TD} whitespace-nowrap`} title={t.status}>
              {t.statusLabel}
            </td>
            <td className={TD}>{nameOf(t.author)}</td>
            <td className={`${TD} text-muted`}>
              <LocalTime ms={t.updatedAt} />
            </td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}
