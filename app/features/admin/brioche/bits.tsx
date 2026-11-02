/**
 * Purpose: the board's small pieces: a person's mark (the role's letters in a round chip, never a name; "AI" when
 *          Pretzel acted), a row of them, a label as a thin bar of its colour (its name for screen readers and on
 *          hover) or opened into a chip, a card's due date with its state in words, and the mascot for empty states.
 * Version: 0.1.0
 * Sprint:  Brioche Q1, 2026-11-01
 */
import { CalendarClock, CheckCircle2 } from "lucide-react";

import { cx } from "@/components/ui/cx";
import { asset } from "@/lib/base-path";
import { BRIOCHE } from "./copy";
import { type DueState, markOf } from "./logic";
import { PALETTE } from "./palette";
import type { Label, Member } from "./types";

export const roleOf = (members: readonly Member[], wallet: string) =>
  members.find((m) => m.wallet === wallet)?.role ?? `${wallet.slice(0, 4)}…`;

/** Who acted, as the history records it: a partner's role, or "Pretzel for CTO" when the agent acted for one. */
export const actorName = (members: readonly Member[], actor: string) =>
  actor.startsWith("pretzel:") ? `Pretzel for ${roleOf(members, actor.slice(8))}` : roleOf(members, actor);

export const when = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function Mark({ label, size = "sm" }: { label: string; size?: "sm" | "md" }) {
  return (
    <span
      title={label}
      className={cx(
        "inline-grid shrink-0 place-items-center rounded-full border border-line-strong bg-raised font-display font-bold text-text",
        size === "sm" ? "size-6 text-[11px]" : "size-8 text-[13px]",
      )}
    >
      {markOf(label)}
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function People({ wallets, members }: { wallets: string[]; members: readonly Member[] }) {
  if (wallets.length === 0) return null;
  return (
    <span className="flex -space-x-1.5">
      {wallets.map((w) => (
        <Mark key={w} label={roleOf(members, w)} />
      ))}
    </span>
  );
}

export function LabelBar({ label }: { label: Label }) {
  return (
    <span
      title={label.name || PALETTE[label.color].name}
      className="block h-1.5 w-9 rounded-full"
      style={{ background: PALETTE[label.color].bar }}
    >
      <span className="sr-only">{label.name || PALETTE[label.color].name}</span>
    </span>
  );
}

export function LabelChip({ label, className }: { label: Label; className?: string }) {
  const swatch = PALETTE[label.color];
  return (
    <span
      className={cx("inline-flex min-h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold", className)}
      style={{ background: swatch.bg, color: swatch.fg }}
    >
      <span className="size-2 rounded-full" style={{ background: swatch.bar }} aria-hidden="true" />
      {label.name || swatch.name}
    </span>
  );
}

const DUE_TONE: Record<DueState, string> = {
  late: "bg-no-bg text-no-fg",
  today: "bg-st-review-bg text-st-review-fg",
  soon: "bg-st-open-bg text-st-open-fg",
  later: "text-dim",
  done: "bg-yes-bg text-yes-fg",
};

export const shortDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export function Due({ dueAt, state }: { dueAt: number; state: DueState }) {
  const Icon = state === "done" ? CheckCircle2 : CalendarClock;
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] font-semibold", DUE_TONE[state])}>
      <Icon className="size-3.5" aria-hidden="true" />
      <span className="sr-only">{BRIOCHE.card.due_state[state]}: </span>
      <span suppressHydrationWarning>{shortDate(dueAt)}</span>
    </span>
  );
}

export type Pose = "tapping" | "point" | "approve" | "deadpan" | "skeptical" | "tired" | "sulking" | "impatient";

export function Baked({ pose, width = 132 }: { pose: Pose; width?: number }) {
  // The official poses (public/mascot), 440 x 280 each; decorative, so the text beside them carries the meaning.
  // eslint-disable-next-line @next/next/no-img-element -- Baked's sprite, already sized
  return <img src={asset(`/mascot/${pose}.png`)} alt="" width={width} height={Math.round((width * 280) / 440)} />;
}
