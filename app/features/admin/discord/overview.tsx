/**
 * Purpose: the Bot-Discord tab's Overview (GET /overview): the bot's connection to Discord, its release and since when
 *          it runs, which modules are on, the lockdown state with its switch (lockdown-button.tsx), the counts of each
 *          module in the dashboard's tiles, and the meeting being recorded now, if any. Read again every 30 seconds
 *          while the tab is open (the dashboard's AutoRefresh).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import Link from "next/link";

import { Card } from "@/components/ui/card";
import { AutoRefresh } from "../dashboard/auto-refresh";
import { StatTile } from "../dashboard/stat-tile";
import { Chip, MeetingBadge, type Tone } from "./chip";
import { DISCORD } from "./copy";
import { duration, nameOf, whole } from "./format";
import { LocalTime } from "./local-time";
import { LockdownButton } from "./lockdown-button";
import type { Overview } from "./schemas";

const GATEWAY: Record<Overview["gateway"], { label: string; tone: Tone }> = {
  ready: { label: "Connected", tone: "paid" },
  connecting: { label: "Connecting", tone: "review" },
  stopped: { label: "Stopped", tone: "danger" },
  off: { label: "Off", tone: "closed" },
};

const MODULES: readonly [keyof Overview["modules"], string][] = [
  ["tickets", "Tickets"],
  ["invites", "Invite tracking"],
  ["gate", "Gate"],
  ["points", "Points"],
  ["meet", "Meeting recorder"],
  ["summary", "Meeting summaries"],
];

const LOCKDOWN = (on: boolean | null) =>
  on === null
    ? { label: "Unknown", tone: "closed" as const, note: "The bot has not read Discord yet." }
    : on
      ? { label: "Locked", tone: "danger" as const, note: "The server is in lockdown." }
      : { label: "Open", tone: "paid" as const, note: "The server is not in lockdown." };

export function BotOverview({ overview: o }: { overview: Overview }) {
  const gateway = GATEWAY[o.gateway];
  const lock = LOCKDOWN(o.lockdown);
  const c = o.counts;
  return (
    <div className="space-y-5" data-testid="bot-overview">
      <Card as="section" aria-labelledby="bot-status" className="min-w-0 space-y-4 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="bot-status" className="panel-head m-0">
            Status
          </h2>
          <AutoRefresh />
        </div>
        <dl className="m-0 grid grid-cols-1 gap-3 min-[620px]:grid-cols-3">
          <div>
            <dt className="text-xs text-dim">Discord gateway</dt>
            <dd className="m-0 mt-1">
              <Chip tone={gateway.tone}>{gateway.label}</Chip>
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs text-dim">Release</dt>
            <dd className="m-0 mt-1 truncate font-mono text-[13px]">{o.release ?? DISCORD.unknown}</dd>
          </div>
          <div>
            <dt className="text-xs text-dim">Running since</dt>
            <dd className="m-0 mt-1 text-sm">
              <LocalTime ms={o.startedAt} />
            </dd>
          </div>
        </dl>
        <div>
          <h3 className="m-0 mb-2 text-xs font-medium text-dim">Modules</h3>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {MODULES.map(([key, label]) => (
              <li key={key}>
                <Chip tone={o.modules[key] ? "paid" : "closed"}>{`${label}: ${o.modules[key] ? "on" : "off"}`}</Chip>
              </li>
            ))}
          </ul>
        </div>
      </Card>

      <Card as="section" aria-labelledby="bot-lockdown" className="min-w-0 space-y-3 p-4">
        <h2 id="bot-lockdown" className="panel-head">
          Lockdown
          <span className="hint">
            <Chip tone={lock.tone}>{lock.label}</Chip>
          </span>
        </h2>
        <p className="m-0 text-sm text-muted">{lock.note}</p>
        <LockdownButton lockdown={o.lockdown} />
      </Card>

      <div className="grid grid-cols-1 gap-4 min-[620px]:grid-cols-2 min-[1180px]:grid-cols-4">
        <StatTile
          testId="bot-tickets"
          label="Open tickets"
          value={whole(c.ticketsOpen)}
          note={`${whole(c.ticketsClosed)} closed`}
        />
        <StatTile
          testId="bot-links"
          label="Tracked links"
          value={whole(c.trackedLinks)}
          note={`${whole(c.trackedJoins)} joins through them`}
        />
        <StatTile testId="bot-points" label="Point holders" value={whole(c.pointHolders)} note="members with points" />
        <StatTile testId="bot-meetings" label="Meetings" value={whole(c.meetings)} note="recorded so far" />
      </div>

      <Card as="section" aria-labelledby="bot-active-meeting" className="min-w-0 space-y-2 p-4">
        <h2 id="bot-active-meeting" className="panel-head">
          Meeting now
        </h2>
        {o.activeMeeting ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <Link
              href={`/admin/discord/meetings/${o.activeMeeting.id}`}
              className="font-semibold underline-offset-2 hover:underline"
            >
              {o.activeMeeting.title}
            </Link>
            <MeetingBadge status={o.activeMeeting.status} />
            <span className="text-muted">
              #{o.activeMeeting.channelName} · started by {nameOf(o.activeMeeting.startedBy)} ·{" "}
              {duration(o.activeMeeting.durationS)}
            </span>
          </div>
        ) : (
          <p className="m-0 text-sm text-muted">No meeting is being recorded.</p>
        )}
      </Card>
    </div>
  );
}
