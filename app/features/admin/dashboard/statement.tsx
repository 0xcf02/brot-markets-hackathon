/**
 * Purpose: the dashboard's revenue statement (the founders' reference, 2026-10-19: "Profit statement"), from the
 *          indexer's books: Brot's fees from pots plus the openings' kept 10% make its revenue; less what was swept to
 *          the fee recipient, what is still in the fee vault. The creators' shares are named apart (theirs, not
 *          Brot's), and the note says the costs are not in it yet, so the last line is never read as profit.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { AdminMetrics } from "@brot/sdk/schemas";

import { Card } from "@/components/ui/card";
import { count, sol, solExact } from "./format";

type Line = { sign: "+" | "−" | "="; term: string; hint?: string; lamports: string };

export function RevenueStatement({ metrics }: { metrics: AdminMetrics }) {
  const { brot, creators } = metrics.fees;
  const left = BigInt(brot.total) - BigInt(brot.swept);
  const lines: Line[] = [
    { sign: "+", term: "Fees from pots", hint: "net of the creators' part", lamports: brot.from_pots },
    { sign: "+", term: "Opening fees kept", hint: "10% of paid openings", lamports: brot.from_openings },
    { sign: "=", term: "Brot revenue", lamports: brot.total },
    { sign: "−", term: "Swept to the fee recipient", lamports: brot.swept },
    { sign: "=", term: "Still in the fee vault", hint: "by the books", lamports: (left > 0n ? left : 0n).toString() },
  ];
  return (
    <Card as="section" aria-labelledby="admin-statement" className="p-4" data-testid="admin-statement">
      <h2 id="admin-statement" className="m-0 text-[15px] font-semibold">
        Revenue statement
      </h2>
      <dl className="m-0 mt-2 text-sm">
        {lines.map((l) => (
          <div
            key={l.term}
            className={`flex items-baseline gap-3 py-2.5 ${l.sign === "=" ? "border-t border-line-strong" : "border-t border-line first:border-t-0"}`}
          >
            <span aria-hidden="true" className="w-3 shrink-0 text-dim">
              {l.sign}
            </span>
            <dt className={`min-w-0 flex-1 ${l.sign === "=" ? "font-semibold text-text" : "text-muted"}`}>
              {l.term}
              {l.hint ? <span className="ml-2 text-xs font-normal text-dim">{l.hint}</span> : null}
            </dt>
            <dd title={solExact(l.lamports)} className="m-0 font-semibold text-text tabular-nums">
              {l.sign === "−" && l.lamports !== "0" ? "−" : ""}
              {sol(l.lamports)}
            </dd>
          </div>
        ))}
      </dl>
      <p className="m-0 mt-2 text-xs text-dim">
        Creators were paid {sol(creators.total)} in {count(creators.payouts)}{" "}
        {creators.payouts === "1" ? "payout" : "payouts"}, theirs and not Brot&apos;s. Costs (the keeper&apos;s
        transactions, the servers, the RPC) are not counted yet.
      </p>
    </Card>
  );
}
