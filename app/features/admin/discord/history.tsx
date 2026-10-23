/**
 * Purpose: the Bot-Discord tab's History (GET /audit): every change the bot recorded, newest first, with when, who (a
 *          panel actor such as "CTO · 4Evd…aWHn", or "Discord · <name>" for an act on Discord), the action and its
 *          detail (settings changed with before and after, lockdown, links, awards, texts, meetings).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { LocalTime } from "./local-time";
import type { AuditEntry } from "./schemas";
import { DataTable, EmptyRow, TD } from "./table";

export function HistoryView({ entries }: { entries: readonly AuditEntry[] }) {
  return (
    <DataTable
      id="bot-history"
      title="History"
      hint={`last ${entries.length}`}
      left={4}
      head={["When", "Who", "Action", "Detail"]}
    >
      {entries.length === 0 ? <EmptyRow span={4} text="Nothing recorded yet." /> : null}
      {entries.map((e) => (
        <tr key={e.id}>
          <td className={`${TD} text-muted`}>
            <LocalTime ms={e.at} />
          </td>
          <td className={`${TD} whitespace-nowrap`}>{e.actor}</td>
          <td className={TD}>
            <code className="text-[13px]">{e.action}</code>
          </td>
          <td className={`${TD} min-w-56 break-words text-muted`}>{e.detail}</td>
        </tr>
      ))}
    </DataTable>
  );
}
