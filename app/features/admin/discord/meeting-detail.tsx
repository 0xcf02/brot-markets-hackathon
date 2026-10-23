/**
 * Purpose: one recorded meeting's page (GET /meetings/:id): its title and status, channel, start, length, who started
 *          it and who spoke, the failure when there is one; what the team can do to it (meeting-actions.tsx); the
 *          summary, drawn from its Markdown without HTML (summary-view.tsx); and the transcript as lines of
 *          "[mm:ss] Speaker: text" counted from the meeting's start.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import Link from "next/link";
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { MeetingBadge } from "./chip";
import { duration, nameOf, offset } from "./format";
import { LocalTime } from "./local-time";
import { MeetingActions } from "./meeting-actions";
import type { MeetingDetail } from "./schemas";
import { SummaryView } from "./summary-view";

export function MeetingPage({ detail }: { detail: MeetingDetail }) {
  const { meeting: m, summary, lines } = detail;
  const facts: [string, ReactNode][] = [
    ["Channel", `#${m.channelName}`],
    ["Started", <LocalTime key="start" ms={m.startedAt} />],
    ["Length", duration(m.durationS)],
    ["Started by", nameOf(m.startedBy)],
    ["Speakers", m.speakers.length ? m.speakers.map(nameOf).join(", ") : "none heard"],
  ];
  return (
    <div className="space-y-5" data-testid="bot-meeting">
      <Link href="/admin/discord/meetings" className="text-sm text-accent-soft">
        ← All meetings
      </Link>
      <Card as="section" aria-labelledby="meeting-title" className="min-w-0 space-y-4 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="meeting-title" className="m-0 font-display text-2xl font-bold break-words">
            {m.title}
          </h2>
          <MeetingBadge status={m.status} />
        </div>
        <dl className="m-0 grid grid-cols-1 gap-3 text-sm min-[620px]:grid-cols-2 min-[1180px]:grid-cols-3">
          {facts.map(([term, value]) => (
            <div key={term} className="min-w-0">
              <dt className="text-xs text-dim">{term}</dt>
              <dd className="m-0 mt-0.5 break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {m.error ? <Notice tone="danger">{m.error}</Notice> : null}
      </Card>

      <MeetingActions meeting={m} />

      <Card as="section" aria-labelledby="meeting-summary" className="min-w-0 space-y-3 p-4">
        <h2 id="meeting-summary" className="panel-head">
          Summary
        </h2>
        {summary ? (
          <SummaryView markdown={summary} />
        ) : (
          <p className="m-0 text-sm text-muted">
            {m.status === "done" ? "This meeting has no summary." : "The summary comes after the transcript."}
          </p>
        )}
      </Card>

      <Card as="section" aria-labelledby="meeting-transcript" className="min-w-0 space-y-3 p-4">
        <h2 id="meeting-transcript" className="panel-head">
          Transcript
          <span className="hint">{lines.length} lines</span>
        </h2>
        {lines.length === 0 ? (
          <p className="m-0 text-sm text-muted">No transcript yet.</p>
        ) : (
          <ol className="m-0 max-h-[70vh] list-none space-y-1.5 overflow-y-auto p-0 text-sm" data-testid="transcript">
            {lines.map((line, i) => (
              <li key={i} className="break-words">
                <span className="font-mono text-xs text-dim">[{offset(line.atMs)}]</span>{" "}
                <strong className="font-semibold">{nameOf(line.speaker)}:</strong> {line.text}
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
