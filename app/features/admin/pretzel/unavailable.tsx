/**
 * Purpose: what a Pretzel page shows when it could not read Pretzel (load.ts): the section's name and, in words, what
 *          happened and what to check, with the failure's short name only, never the URL or the token.
 * Version: 0.1.0
 * Sprint:  Pretzel F1 (2026-11-01)
 */
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import type { PretzelFailure } from "./client";
import { UNAVAILABLE } from "./copy";

export function PretzelUnavailable({ failure, what }: { failure: PretzelFailure; what: string }) {
  const why = failure.reason === "rejected" ? (failure.message ?? UNAVAILABLE.rejected) : UNAVAILABLE[failure.reason];
  return (
    <Card
      as="section"
      aria-labelledby="pretzel-unavailable"
      className="space-y-3 p-5"
      data-testid="pretzel-unavailable"
    >
      <h2 id="pretzel-unavailable" className="panel-head">
        {what}
      </h2>
      <Notice tone="warn">
        {why} <span className="text-xs opacity-80">({failure.detail})</span>
      </Notice>
    </Card>
  );
}
