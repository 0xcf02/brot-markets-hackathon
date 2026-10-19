/**
 * Purpose: the dashboard's YES and NO: the volume on each side as the site's own split bar (the YES and NO tokens, a
 *          legend in words beside it, so the sides never rest on colour), the entries counted per side, the campaigns
 *          by their pools now (both sides, one side, none) and by the result recorded (YES, NO, Void, none yet).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { AdminMetrics } from "@brot/sdk/schemas";

import { Card } from "@/components/ui/card";
import { SplitBar } from "@/components/ui/split-bar";
import { count, share, sol, solExact } from "./format";

function Line({ term, value, of }: { term: string; value: string; of: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-dim">{term}</dt>
      <dd className="m-0 tabular-nums">
        {count(value)} <span className="text-xs text-dim">{share(value, of)}</span>
      </dd>
    </div>
  );
}

export function SidesPanel({ metrics }: { metrics: AdminMetrics }) {
  const { volume, campaigns: c } = metrics;
  const entries = (BigInt(c.entries_by_side.yes) + BigInt(c.entries_by_side.no)).toString();
  return (
    <Card as="section" aria-labelledby="admin-sides" className="space-y-4 p-4">
      <h2 id="admin-sides" className="panel-head">
        Campaigns by entries
      </h2>
      <SplitBar yes={Number(BigInt(volume.yes) / 1_000n)} no={Number(BigInt(volume.no) / 1_000n)} prize={0} />
      <div className="grid grid-cols-2 gap-3 text-sm">
        <p className="m-0" title={solExact(volume.yes)}>
          <span className="font-semibold text-yes-fg">YES</span> {sol(volume.yes)}
          <span className="block text-xs text-dim">
            {count(c.entries_by_side.yes)} entries · {share(volume.yes, volume.total)}
          </span>
        </p>
        <p className="m-0 text-right" title={solExact(volume.no)}>
          <span className="font-semibold text-no-fg">NO</span> {sol(volume.no)}
          <span className="block text-xs text-dim">
            {count(c.entries_by_side.no)} entries · {share(volume.no, volume.total)}
          </span>
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 border-t border-line pt-4 text-sm min-[520px]:grid-cols-2">
        <dl className="m-0 grid gap-1.5">
          <Line term="Both sides" value={c.by_sides.two_sided} of={c.total} />
          <Line term="One side only" value={c.by_sides.one_sided} of={c.total} />
          <Line term="No entry" value={c.by_sides.empty} of={c.total} />
        </dl>
        <dl className="m-0 grid gap-1.5">
          <Line term="Answered YES" value={c.by_outcome.yes} of={c.total} />
          <Line term="Answered NO" value={c.by_outcome.no} of={c.total} />
          <Line term="Void" value={c.by_outcome.void} of={c.total} />
          <Line term="No result yet" value={c.by_outcome.unresolved} of={c.total} />
        </dl>
      </div>
      <p className="m-0 text-xs text-dim">{count(entries)} entries in all.</p>
    </Card>
  );
}
