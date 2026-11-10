/**
 * Purpose: what the Vitrine page shows when it could not read brot-vitrine (load.ts): in words, what happened and what
 *          to check, with the failure's short name only, never the URL or the token. The page renders; nothing throws.
 * Version: 0.1.0
 * Sprint:  Vitrine, the outreach dashboard (2026-11-02)
 */
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import type { VitrineFailure } from "./client";
import { UNAVAILABLE } from "./copy";

export function VitrineUnavailable({ failure }: { failure: VitrineFailure }) {
  const why = failure.reason === "rejected" ? (failure.message ?? UNAVAILABLE.rejected) : UNAVAILABLE[failure.reason];
  return (
    <Card
      as="section"
      aria-labelledby="vitrine-unavailable"
      className="space-y-3 p-5"
      data-testid="vitrine-unavailable"
    >
      <h2 id="vitrine-unavailable" className="panel-head">
        The outreach
      </h2>
      <Notice tone="warn">
        {why} <span className="text-xs opacity-80">({failure.detail})</span>
      </Notice>
    </Card>
  );
}
