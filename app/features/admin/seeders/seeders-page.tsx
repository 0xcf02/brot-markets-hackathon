/**
 * Purpose: the team panel's seeders page (/admin/seeders; Sprint 33; V5-PROGRAM-SPEC 1.0.5 §5.6, §9.4): each week's
 *          seeder volume (every join the program flagged SEEDER, by Monday-to-Monday UTC week: lamports, joins and
 *          wallets; the indexer) and what each seeder wallet has earned of the 0.05% weekly rebate so far (the
 *          ledger's statement, paid weekly by the payout pipeline). Reads only.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import type { AdminPanel, LedgerOverview } from "@brot/sdk/schemas";

import { DataTable, EmptyRow, NUM, TD } from "../discord/table";
import { Short, sol, when } from "../ops/frame";

export function SeedersPage({ ledger, indexer }: { ledger: LedgerOverview | null; indexer: AdminPanel | null }) {
  const weeks = indexer?.seeders ?? [];
  const earned = ledger?.statements.state === "ok" ? ledger.statements.earned["seeder-rebate"] : [];
  return (
    <div className="space-y-5">
      <DataTable
        id="seeder-weeks"
        title="Weekly seeder volume"
        hint="joins the program flagged SEEDER"
        head={["Week from", "Volume", "Joins", "Wallets"]}
        left={1}
      >
        {weeks.length === 0 ? <EmptyRow span={4} text="No seeder join yet." /> : null}
        {weeks.map((w) => (
          <tr key={w.week}>
            <td className={TD}>{when(w.week_start).slice(0, 10)}</td>
            <td className={NUM}>{sol(w.seeded)}</td>
            <td className={NUM}>{w.joins}</td>
            <td className={NUM}>{w.wallets}</td>
          </tr>
        ))}
      </DataTable>
      <DataTable
        id="seeder-rebate"
        title="The 0.05% rebate"
        hint="earned so far, per seeder wallet"
        head={["Wallet", "Earned"]}
        left={1}
      >
        {earned.length === 0 ? <EmptyRow span={2} text="No rebate earned yet." /> : null}
        {earned.map((e) => (
          <tr key={e.wallet}>
            <td className={TD}>
              <Short value={e.wallet} />
            </td>
            <td className={NUM}>{sol(e.lamports)}</td>
          </tr>
        ))}
      </DataTable>
    </div>
  );
}
