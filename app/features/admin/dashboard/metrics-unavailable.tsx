/**
 * Purpose: what the dashboard says when it has no numbers to draw (load.ts): the indexer's private route is not
 *          configured on this server, it did not answer, it refused the token, or its answer did not match the schema;
 *          each in words with what to check, and the failure's name only (never the URL or the token).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import type { MetricsRead } from "./load";
import { AutoRefresh } from "./auto-refresh";

const WHY: Record<Exclude<MetricsRead, { ok: true }>["reason"], string> = {
  not_configured:
    "The metrics are not configured on this server: set ADMIN_INDEXER_URL and ADMIN_INDEXER_TOKEN for the site, and INDEXER_ADMIN_TOKEN (the same token) for the indexer.",
  unreachable: "The indexer did not answer. Check that brot-indexer is running on its loopback port.",
  refused:
    "The indexer refused the request. Check that the site's ADMIN_INDEXER_TOKEN equals the indexer's INDEXER_ADMIN_TOKEN.",
  malformed:
    "The indexer answered in a shape this site does not know. Release the site and the indexer from the same commit.",
};

export function MetricsUnavailable({ read }: { read: Exclude<MetricsRead, { ok: true }> }) {
  return (
    <Card as="section" aria-labelledby="admin-no-metrics" className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 id="admin-no-metrics" className="m-0 font-display text-4xl font-bold">
          Dashboard
        </h1>
        <AutoRefresh />
      </div>
      <Notice tone="warn">
        {WHY[read.reason]} <span className="text-xs opacity-80">({read.detail})</span>
      </Notice>
    </Card>
  );
}
