/**
 * Purpose: the Bot-Discord tab's Meetings list (GET /meetings, newest first): each meeting's title linked to its page,
 *          its channel, when it started, how long it ran, who spoke and its status (recording, queued, transcribing,
 *          summarizing, done or failed). The recorder's settings are drawn by the page under it.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import Link from "next/link";

import { MeetingBadge } from "./chip";
import { duration, nameOf } from "./format";
import { LocalTime } from "./local-time";
import type { Meeting } from "./schemas";
import { DataTable, EmptyRow, NUM, TD } from "./table";

export function MeetingsList({ meetings }: { meetings: readonly Meeting[] }) {
  return (
    <DataTable
      id="bot-meetings"
      title="Meetings"
      hint={`last ${meetings.length}`}
      left={2}
      head={["Meeting", "Started", "Length", "Speakers", "Status"]}
    >
      {meetings.length === 0 ? <EmptyRow span={5} text="No meeting recorded yet." /> : null}
      {meetings.map((m) => (
        <tr key={m.id}>
          <td className={`${TD} min-w-48`}>
            <Link href={`/admin/discord/meetings/${m.id}`} className="font-medium underline-offset-2 hover:underline">
              {m.title}
            </Link>
            <span className="block text-xs text-dim">#{m.channelName}</span>
          </td>
          <td className={`${TD} text-muted`}>
            <LocalTime ms={m.startedAt} />
          </td>
          <td className={NUM}>{duration(m.durationS)}</td>
          <td className={`${NUM} max-w-56`} title={m.speakers.map(nameOf).join(", ")}>
            {m.speakers.length}
          </td>
          <td className={`${TD} text-right`}>
            <MeetingBadge status={m.status} />
          </td>
        </tr>
      ))}
    </DataTable>
  );
}
