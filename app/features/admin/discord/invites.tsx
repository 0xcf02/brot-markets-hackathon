/**
 * Purpose: the Bot-Discord tab's Invites (GET /invites): the form for a new tracked link (invite-form.tsx), then the
 *          scoreboard of tracked links (label, link, owner, who made it and when, members who joined, stayed, left and
 *          came back), and how many joins no tracked link explains.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { nameOf, whole } from "./format";
import { InviteForm } from "./invite-form";
import { LocalTime } from "./local-time";
import type { Invites } from "./schemas";
import { DataTable, EmptyRow, NUM, TD } from "./table";

export function InvitesView({ data }: { data: Invites }) {
  const links = [...data.links].sort((a, b) => b.stayed - a.stayed || b.joined - a.joined);
  return (
    <div className="space-y-5" data-testid="bot-invites">
      <InviteForm />
      <DataTable
        id="invites-board"
        title="Scoreboard"
        hint={`${whole(data.untracked)} joins through no tracked link`}
        left={3}
        head={["Link", "Owner", "Created", "Joined", "Stayed", "Left", "Rejoins"]}
      >
        {links.length === 0 ? <EmptyRow span={7} text="No tracked links yet." /> : null}
        {links.map((l) => (
          <tr key={l.code}>
            <td className={`${TD} min-w-44`}>
              <span className="block font-medium">{l.label}</span>
              <a href={l.url} target="_blank" rel="noreferrer" className="text-xs text-accent-soft">
                {l.code}
              </a>
            </td>
            <td className={TD}>{l.owner ? nameOf(l.owner) : <span className="text-dim">none</span>}</td>
            <td className={`${TD} text-muted`}>
              <LocalTime ms={l.createdAt} date />
              <span className="block text-xs text-dim">by {nameOf(l.createdBy)}</span>
            </td>
            <td className={NUM}>{whole(l.joined)}</td>
            <td className={`${NUM} font-semibold`}>{whole(l.stayed)}</td>
            <td className={NUM}>{whole(l.left)}</td>
            <td className={NUM}>{whole(l.rejoins)}</td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}
