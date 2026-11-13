/**
 * Purpose: the deadline slot of the creation box (TP §3.4.10 row 5; P1 §3.6): since Sprint 34 quick durations from 15
 *          minutes (the program's minimum, V5-PROGRAM-SPEC 1.0.5 §5.4) to 30 days from the chain's clock (A-7), a date and a time in the visitor's own zone, the same moment in UTC, and when entries
 *          close, from the SDK's mirror of `math/schedule.rs` over the config's schedule. The program checks the duration
 *          again when it opens the campaign. The local fields are
 *          written in the browser only, and a half-typed date or time is kept until both are set.
 * Version: 0.3.1 (the founder's redesign, 2026-11-12: the moment and the close in one line, the rest in its "i";
 *          0.3.0, Sprint 34: durations from 15 minutes; 0.2.1, the UI overhaul: the chosen chip shows; 0.2.0, the Sprint 19 reviews: no server time zone, a date
 *          typed before its time)
 * Sprint:  19 (site: open a campaign); 34
 */
"use client";

import { useId, useState } from "react";
import { formatUtc } from "@brot/sdk/read";

import { Button } from "@/components/ui/button";
import { InfoTip } from "@/components/ui/info-tip";
import { SHORT } from "./copy-short";
import type { Issue } from "./check";
import { SLOTS } from "./copy";
import { DURATION } from "./copy-v5";
import { secondsFrom, type Draft } from "./draft";
import { IssueList } from "./issue-list";
import { useIsClient } from "@/lib/use-is-client";

const pad = (n: number) => String(n).padStart(2, "0");

/** The local date and time fields of a Unix moment (rendered in the browser only). */
function localParts(at: bigint): [string, string] {
  const d = new Date(Number(at) * 1_000);
  return [
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  ];
}

/** The visitor's local date and time as Unix seconds, or `null` while either is empty or invalid. */
function fromLocal(day: string, time: string): bigint | null {
  if (!day || !time) return null;
  const ms = new Date(`${day}T${time}`).getTime();
  return Number.isFinite(ms) ? BigInt(Math.floor(ms / 1_000)) : null;
}

export function DeadlineSlot({
  deadline,
  chainNow,
  entriesClose,
  issues,
  onChange,
}: {
  deadline: Draft["deadline"];
  chainNow: bigint | null;
  entriesClose: bigint | null;
  issues: readonly Issue[];
  onChange: (deadline: Draft["deadline"]) => void;
}) {
  const id = useId();
  const client = useIsClient();
  // A date typed before its time (or the reverse) is kept here until both make a moment.
  const [pending, setPending] = useState<[string, string]>(["", ""]);
  const at = deadline && "at" in deadline ? deadline.at : null;
  const [day, time] = at === null || !client ? pending : localParts(at);
  const setLocal = (d: string, t: string) => {
    const next = fromLocal(d, t);
    if (next === null) setPending([d, t]);
    onChange(next === null ? null : { at: next });
  };
  const pressed = (secs: number) =>
    deadline !== null &&
    ("secs" in deadline
      ? deadline.secs === secs
      : "days" in deadline
        ? deadline.days * 86_400 === secs
        : chainNow !== null &&
          (at as bigint) - chainNow - BigInt(secs) <= 120n &&
          (at as bigint) - chainNow >= BigInt(secs));
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 text-xs font-medium text-muted">{SHORT.duration}</legend>
      <div className="flex flex-wrap gap-1.5">
        {DURATION.chips.map(({ label, secs }) => (
          <Button
            key={secs}
            variant="secondary"
            small
            // The prototype's chosen chip (open.css, `.op-days .btn[aria-pressed=true]`), as utilities over the Button's.
            className="aria-pressed:border-accent aria-pressed:bg-[var(--spot)]"
            aria-pressed={pressed(secs)}
            onClick={() => onChange(chainNow === null ? { secs } : { at: secondsFrom(chainNow, secs) })}
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-2 min-[413px]:grid-cols-2">
        {/* The redesign (2026-11-12): the fields' labels for screen readers; "your time zone" is in the "i". */}
        <label htmlFor={`${id}-day`} className="sr-only">
          {SLOTS.date}
        </label>
        <input
          id={`${id}-day`}
          type="date"
          value={day}
          onChange={(e) => setLocal(e.target.value, time)}
          className="min-h-11 w-full rounded-sm border border-field-line bg-bg px-3 text-base text-text"
        />
        <label htmlFor={`${id}-time`} className="sr-only">
          {SLOTS.time}
        </label>
        <input
          id={`${id}-time`}
          type="time"
          value={time}
          onChange={(e) => setLocal(day, e.target.value)}
          className="min-h-11 w-full rounded-sm border border-field-line bg-bg px-3 text-base text-text"
        />
      </div>
      <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
        {at !== null ? (
          <b className="font-medium text-text">{SHORT.deadline(formatUtc(at).replace(/ UTC$/, ""))}</b>
        ) : null}
        {entriesClose !== null ? <span>· {SHORT.closes(formatUtc(entriesClose).replace(/ UTC$/, ""))}</span> : null}
        <InfoTip label={SHORT.about(SHORT.duration)}>
          {SHORT.deadlineTip} {entriesClose !== null ? SLOTS.closes(formatUtc(entriesClose)) : null}
        </InfoTip>
      </p>
      <IssueList issues={issues} />
    </fieldset>
  );
}
