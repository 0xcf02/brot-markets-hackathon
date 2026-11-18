/**
 * Purpose: the manipulable sentence by rule on a campaign's page (QUESTION-FORMATS-SPEC 1.0.2 sections 3.2 and 14; FD
 *          2026-11-17, Q-20a and F-09 option 2): who can move the number this campaign reads, by its source, drawn under
 *          the creator notice in the page's header; nothing for a kind whose source is not moved cheaply or whose
 *          sentence waits for the founders (./copy-questions.ts).
 * Version: 0.1.0
 * Sprint:  44 (lane qw)
 */
import { TriangleAlert } from "lucide-react";
import type { ReaderKind } from "@brot/sdk/read";

import { manipulableNotice } from "./copy-questions";

export function ManipulableNote({ kind }: { kind: ReaderKind }) {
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
