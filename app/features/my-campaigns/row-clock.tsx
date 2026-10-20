/**
 * Purpose: the countdown under a live campaign's state in "My campaigns": "Entries close in …", "Deadline in …" or
 *          "Review ends in …" (my-entries/clock.ts), counted down each second from the chain's time at the last read
 *          (use-countdown.ts, A-7), in the campaign page's format. Gone at zero: the next read shows what comes next.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
"use client";

import { countdownText } from "@/features/campaign-page/format";
import { useCountdown } from "@/features/campaign-page/use-countdown";
import type { Clock } from "@/features/my-entries/clock";
import { MC } from "./copy";

export function RowClock({ clock }: { clock: Clock }) {
  const left = useCountdown(clock.left);
  if (left === 0n) return null;
  return (
    <span className="mc-clock num" role="timer" data-testid="row-clock">
      {MC.clock[clock.kind](countdownText(left))}
    </span>
  );
}
