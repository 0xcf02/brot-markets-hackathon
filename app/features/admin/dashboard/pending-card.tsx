/**
 * Purpose: the dashboard's revenue on the way (asked by Ronaldo on 2026-10-19, after "fees from pots" looked low): the
 *          fees still inside campaigns, which Brot collects only when each one is paid out. Across the page's width:
 *          the recorded results, the open campaigns (a range: if YES won now, if NO won now) and the total, then the
 *          ten with the most at stake, each with its pots and Brot's part on each outcome. The note says what the
 *          figure leaves out.
 * Version: 0.2.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import Link from "next/link";
import type { AdminMetrics } from "@brot/sdk/schemas";

import { Card } from "@/components/ui/card";
import { count, sol, solExact, solRange } from "./format";

const TH = "px-3 py-2 text-xs font-medium text-dim";
const NUM = "px-3 py-2.5 text-right whitespace-nowrap tabular-nums";
const add = (a: string, b: string) => (BigInt(a) + BigInt(b)).toString();

function Figure({ term, value, title, total }: { term: string; value: string; title?: string; total?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-dim">{term}</dt>
      <dd title={title} className={`m-0 font-display font-bold ${total ? "text-[28px] text-accent" : "text-2xl"}`}>
        {value}
      </dd>
    </div>
  );
}

export function PendingCard({ metrics }: { metrics: AdminMetrics }) {
  const p = metrics.pending;
  const [low, high] = [add(p.recorded, p.open_low), add(p.recorded, p.open_high)];
  return (
    <Card as="section" aria-labelledby="admin-pending" className="space-y-3 p-4" data-testid="admin-pending">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div>
          <h2 id="admin-pending" className="m-0 text-[15px] font-semibold">
            Revenue on the way
          </h2>
          <p className="m-0 text-xs text-dim">
            Brot&apos;s fees still inside campaigns, collected as each is paid out.
          </p>
        </div>
        <dl className="m-0 flex flex-wrap items-end gap-x-8 gap-y-2">
          <Figure term={`Result recorded · ${count(p.recorded_campaigns)}`} value={sol(p.recorded)} />
          <Figure term={`Still open · ${count(p.open_campaigns)}`} value={solRange(p.open_low, p.open_high)} />
          <Figure total term="Total" value={solRange(low, high)} title={`${solExact(low)} to ${solExact(high)}`} />
        </dl>
      </div>
      {p.campaigns.length > 0 ? (
        <div className="-mx-4 overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className={`${TH} text-left`}>Campaign</th>
                <th className={`${TH} text-left`}>Status</th>
                <th className={`${TH} text-right`}>Pots YES / NO</th>
                <th className={`${TH} text-right`}>Brot if YES</th>
                <th className={`${TH} text-right`}>Brot if NO</th>
              </tr>
            </thead>
            <tbody>
              {p.campaigns.map((c) => (
                <tr key={`${c.address}#${c.opening}`} className="border-b border-line last:border-b-0">
                  <td className="px-3 py-2.5">
                    <Link href={`/c/${c.id}`} className="font-medium underline-offset-2 hover:underline">
                      #{c.id.length > 8 ? `${c.id.slice(0, 8)}…` : c.id}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 text-muted">{c.status}</td>
                  <td className={`${NUM} text-muted`}>
                    {sol(c.pool_yes).replace(/ SOL$/, "")} / {sol(c.pool_no)}
                  </td>
                  {c.recorded ? (
                    <td colSpan={2} className={`${NUM} font-semibold`} title={solExact(c.if_yes)}>
                      {sol(c.if_yes)} <span className="text-xs font-normal text-dim">result recorded</span>
                    </td>
                  ) : (
                    <>
                      <td className={`${NUM} font-semibold`} title={solExact(c.if_yes)}>
                        {sol(c.if_yes)}
                      </td>
                      <td className={`${NUM} font-semibold`} title={solExact(c.if_no)}>
                        {sol(c.if_no)}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-0 text-sm text-dim">No fee is waiting.</p>
      )}
      <p className="m-0 text-xs text-dim">
        The opening fees count: Brot keeps them at collection, unless a void was the house&apos;s failure. Open
        campaigns can still take entries, and a void is left out of their range.
      </p>
    </Card>
  );
}
