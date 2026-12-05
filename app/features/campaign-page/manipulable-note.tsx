/**
 * Purpose: the question's notes on a campaign's page (QUESTION-FORMATS-SPEC 1.0.2 sections 3.2, 3.4 and 14; FD
 *          2026-11-17, Q-20a and F-09 option 2): the manipulable sentence by rule, who can move the number this campaign
 *          reads, by its source; and on a Clock question (kind 9) section 14's Clock sentence, verbatim from the SDK's
 *          `SITE_WORDS.clock`, since the network's measured pace makes its answer close to predictable. Drawn under
 *          the creator notice in the page's header; nothing for a kind that carries neither (./copy-questions.ts).
 * Version: 0.2.0 (Sprint 46: the Clock sentence on kind 9; 0.1.0, Sprint 44: the manipulable sentence)
 * Sprint:  44 (lane qw); 46
 */
import { Gauge, TriangleAlert } from "lucide-react";
import { ReaderKind, SITE_WORDS } from "@brot/sdk/read";

import { manipulableNotice } from "./copy-questions";

export function ManipulableNote({ kind }: { kind: ReaderKind }) {
  if (kind === ReaderKind.ClockAtLeast)
    return (
      <div role="note" className="cp-creator mt-3" data-testid="clock-pace">
        <Gauge className="size-4" aria-hidden="true" />
        <p>
          <b>{SITE_WORDS.clock.en}</b>
        </p>
      </div>
    );
  const sentence = manipulableNotice(kind);
  if (!sentence) return null;
  return (
    <div role="note" className="cp-creator mt-3" data-testid="manipulable">
      <TriangleAlert className="size-4" aria-hidden="true" />
      <p>
        <b>{sentence}</b>
      </p>
    </div>
  );
}
