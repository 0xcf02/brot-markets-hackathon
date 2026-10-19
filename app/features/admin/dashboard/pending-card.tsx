/**
 * Purpose: the dashboard's revenue on the way (asked by Ronaldo on 2026-10-19, after "fees from pots" looked low): the
 *          fees still inside campaigns, which Brot collects only when each one is paid out. The total, the recorded
 *          results apart from the open campaigns (a range: if YES won now, if NO won now), and the ten with the most
 *          at stake, each with its pots and Brot's part on each outcome. The note says what the figure leaves out.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import Link from "next/link";
import type { AdminMetrics } from "@brot/sdk/schemas";

import { Card } from "@/components/ui/card";
import { count, sol, solExact, solRange } from "./format";

const unitless = (lamports: string) => sol(lamports).replace(/ SOL$/, "");
const add = (a: string, b: string) => (BigInt(a) + BigInt(b)).toString();

function Line({ term, hint, value }: { term: string; hint: string; value: string }) {
  return (
    <div className="flex items-baseline gap-3 border-t border-line py-2.5 first:border-t-0">
      <dt className="min-w-0 flex-1 text-muted">
        {term}
        <span className="ml-2 text-xs text-dim">{hint}</span>
      </dt>
      <dd className="m-0 font-semibold text-text tabular-nums">{value}</dd>
    </div>
  );
}

export function PendingCard({ metrics }: { metrics: AdminMetrics }) {
  const p = metrics.pending;
  const [low, high] = [add(p.recorded, p.open_low), add(p.recorded, p.open_high)];
  return (
    <Card as="section" aria-labelledby="admin-pending" className="p-4" data-testid="admin-pending">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="admin-pending" className="m-0 text-[15px] font-semibold">
          Revenue on the way
        </h2>
        <p
          className="m-0 font-display text-[28px] leading-none font-bold text-accent"
          title={`${solExact(low)} to ${solExact(high)}`}
        >
          {solRange(low, high)}
        </p>
      </div>
      <p className="m-0 mt-1 text-xs text-dim">
        Brot&apos;s fees still inside campaigns, collected as each is paid out.
      </p>
      <dl className="m-0 mt-2 text-sm">
        <Line
          term="Result recorded"
          hint={`${count(p.recorded_campaigns)} in review or paying out`}
          value={sol(p.recorded)}
        />
        <Line
          term="Still open"
          hint={`${count(p.open_campaigns)}, if they ended now`}
          value={solRange(p.open_low, p.open_high)}
        />
      </dl>
      {p.campaigns.length > 0 ? (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-xs text-dim">
                <th className="py-1.5 text-left font-medium">Campaign</th>
                <th className="py-1.5 text-right font-medium">Pots YES / NO</th>
                <th className="py-1.5 text-right font-medium">Brot&apos;s part, by result</th>
              </tr>
            </thead>
            <tbody>
              {p.campaigns.map((c) => (
                <tr key={`${c.address}#${c.opening}`} className="border-t border-line">
                  <td className="py-2 pr-3">
                    <Link href={`/c/${c.id}`} className="font-medium underline-offset-2 hover:underline">
                      #{c.id.length > 8 ? `${c.id.slice(0, 8)}…` : c.id}
                    </Link>
                    <span className="block text-xs text-dim">
                      {c.recorded ? `${c.status} · result recorded` : c.status}
                    </span>
                  </td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap text-muted tabular-nums">
                    {unitless(c.pool_yes)} / {sol(c.pool_no)}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap tabular-nums">
                    {c.recorded ? (
                      <b className="font-semibold">{sol(c.if_yes)}</b>
                    ) : (
                      <>
                        <span className="block">
                          <span className="text-xs text-dim" title="if YES won now">
                            YES
                          </span>{" "}
                          <b className="font-semibold">{sol(c.if_yes)}</b>
                        </span>
                        <span className="block">
                          <span className="text-xs text-dim" title="if NO won now">
                            NO
                          </span>{" "}
                          <b className="font-semibold">{sol(c.if_no)}</b>
                        </span>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="m-0 mt-2 text-sm text-dim">No fee is waiting.</p>
      )}
      <p className="m-0 mt-2 text-xs text-dim">
        The opening fees count: Brot keeps them at collection, unless a void was the house&apos;s failure. Open
        campaigns can still take entries, and a void is left out of their range.
      </p>
    </Card>
  );
}
