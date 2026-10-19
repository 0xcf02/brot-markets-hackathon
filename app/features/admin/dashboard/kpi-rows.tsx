/**
 * Purpose: the dashboard's two rows of financial cards (metric-card.tsx), four across on a wide screen, two on a
 *          tablet, one on a phone. Money: total volume (the page's lead figure, with its last 24 hours and 7 days and
 *          the average per campaign), the reserve the program holds (TVL: live, paying out), Brot's fees (pots,
 *          openings, swept) and the creators' shares. Traction: campaigns created (team, others), active wallets by
 *          day and week, every wallet with its bakers, and the creators outside the team. And the section heading.
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19)
 */
import type { ReactNode } from "react";
import type { AdminMetrics } from "@brot/sdk/schemas";
import { Activity, Coins, Landmark, Megaphone, PiggyBank, Rocket, Users, UserRoundPen } from "lucide-react";

import { count, perItem, share, sol, solExact } from "./format";
import { MetricCard } from "./metric-card";

const GRID = "grid grid-cols-1 gap-4 min-[620px]:grid-cols-2 min-[1180px]:grid-cols-4";

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-3">
      <h2 id={id} className="m-0 text-xs font-semibold tracking-[0.08em] text-dim uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function MoneyCards({ metrics }: { metrics: AdminMetrics }) {
  const { volume, reserve, fees, campaigns: c } = metrics;
  return (
    <div className={GRID}>
      <MetricCard
        lead
        testId="metric-volume"
        label="Total volume"
        icon={<Coins />}
        value={sol(volume.total)}
        title={solExact(volume.total)}
        details={[
          { term: "Last 24 hours", value: sol(volume.last_24h), title: solExact(volume.last_24h) },
          { term: "Last 7 days", value: sol(volume.last_7d), title: solExact(volume.last_7d) },
          { term: "Per campaign, average", value: sol(perItem(volume.total, c.total)) },
        ]}
      />
      <MetricCard
        testId="metric-reserve"
        label="Reserve (TVL)"
        icon={<Landmark />}
        value={sol(reserve.total)}
        title={solExact(reserve.total)}
        details={[
          { term: "Open, in review, contested", value: sol(reserve.live), title: solExact(reserve.live) },
          { term: "Paying out", value: sol(reserve.settling), title: solExact(reserve.settling) },
          { term: "Campaigns not closed", value: count(reserve.campaigns) },
        ]}
      />
      <MetricCard
        testId="metric-brot-fees"
        label="Fees collected: Brot"
        icon={<PiggyBank />}
        value={sol(fees.brot.total)}
        title={solExact(fees.brot.total)}
        details={[
          { term: "From pots", value: sol(fees.brot.from_pots), title: solExact(fees.brot.from_pots) },
          {
            term: "From openings (10%)",
            value: sol(fees.brot.from_openings),
            title: solExact(fees.brot.from_openings),
          },
          { term: "Swept to the fee recipient", value: sol(fees.brot.swept), title: solExact(fees.brot.swept) },
        ]}
      />
      <MetricCard
        testId="metric-creator-fees"
        label="Fees collected: creators"
        icon={<Megaphone />}
        value={sol(fees.creators.total)}
        title={solExact(fees.creators.total)}
        details={[
          { term: "Payouts", value: count(fees.creators.payouts) },
          { term: "Creators paid", value: count(fees.creators.wallets) },
          {
            term: "Share of Brot + creators",
            value: share(fees.creators.total, (BigInt(fees.creators.total) + BigInt(fees.brot.total)).toString()),
          },
        ]}
      />
    </div>
  );
}

export function TractionCards({ metrics }: { metrics: AdminMetrics }) {
  const { volume, campaigns: c, wallets: w } = metrics;
  return (
    <div className={GRID}>
      <MetricCard
        testId="metric-campaigns"
        label="Campaigns created"
        icon={<Rocket />}
        value={count(c.total)}
        details={[
          { term: "By the team", value: count(c.by_team) },
          { term: "By other wallets", value: count(c.by_others) },
        ]}
      />
      <MetricCard
        testId="metric-active"
        label="Active wallets, 24 hours"
        icon={<Activity />}
        value={count(w.active_24h)}
        details={[
          { term: "Last 7 days (WAU)", value: count(w.active_7d) },
          { term: "Counted", value: "entries and openings" },
        ]}
      />
      <MetricCard
        testId="metric-wallets"
        label="Total wallets"
        icon={<Users />}
        value={count(w.total)}
        details={[
          { term: "Bakers", value: count(w.bakers) },
          {
            term: "Entries per baker",
            value: w.bakers === "0" ? "–" : (Number(volume.entries) / Number(w.bakers)).toFixed(1),
          },
        ]}
      />
      <MetricCard
        testId="metric-creators"
        label="Creator wallets"
        icon={<UserRoundPen />}
        value={count(w.creators)}
        details={[{ term: "Outside the team", value: count(w.creators_outside_team) }]}
      />
    </div>
  );
}
