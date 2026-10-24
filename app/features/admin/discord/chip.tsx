/**
 * Purpose: the Bot-Discord tab's small marks, text and a dot so colour is never the only signal (as state-chip.tsx):
 *          a generic chip in one of the site's state tones, and a meeting's status in words (recording, queued,
 *          transcribing, summarizing, done, failed).
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { cx } from "@/components/ui/cx";
import type { MeetingStatus } from "./schemas";

export type Tone = "open" | "closed" | "review" | "paid" | "danger";

const TONE: Record<Tone, string> = {
  open: "bg-st-open-bg text-st-open-fg",
  closed: "bg-st-closed-bg text-st-closed-fg",
  review: "bg-st-review-bg text-st-review-fg",
  paid: "bg-st-paid-bg text-st-paid-fg",
  danger: "bg-danger-bg text-error",
};

export function Chip({ tone, children }: { tone: Tone; children: string }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap",
        TONE[tone],
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {children}
    </span>
  );
}

const MEETING: Record<MeetingStatus, { label: string; tone: Tone }> = {
  recording: { label: "Recording", tone: "open" },
  queued: { label: "Queued", tone: "closed" },
  transcribing: { label: "Transcribing", tone: "review" },
  summarizing: { label: "Summarizing", tone: "review" },
  done: { label: "Done", tone: "paid" },
  failed: { label: "Failed", tone: "danger" },
};

export const MeetingBadge = ({ status }: { status: MeetingStatus }) => (
  <Chip tone={MEETING[status].tone}>{MEETING[status].label}</Chip>
);
