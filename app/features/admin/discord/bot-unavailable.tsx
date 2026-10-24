/**
 * Purpose: what a Bot-Discord page shows when it could not read the bot (load.ts): the section's name and, in words,
 *          what happened and what to check (not configured, not answering, refusing the token, another contract, or the
 *          bot's own sentence for a refusal), with the failure's short name only, never the URL or the token. The page
 *          renders; nothing throws.
 * Version: 0.1.0
 * Sprint:  the admin panel's Bot-Discord tab (2026-10-22)
 */
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import type { BotFailure } from "./client";
import { UNAVAILABLE } from "./copy";

export function BotUnavailable({ failure, what }: { failure: BotFailure; what: string }) {
  const why = failure.reason === "rejected" ? (failure.message ?? UNAVAILABLE.rejected) : UNAVAILABLE[failure.reason];
  return (
    <Card as="section" aria-labelledby="bot-unavailable" className="space-y-3 p-5" data-testid="bot-unavailable">
      <h2 id="bot-unavailable" className="panel-head">
        {what}
      </h2>
      <Notice tone="warn">
        {why} <span className="text-xs opacity-80">({failure.detail})</span>
      </Notice>
    </Card>
  );
}
