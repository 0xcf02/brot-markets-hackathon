/**
 * Purpose: the team panel's payouts page (/admin/payouts; Sprint 33; V5-PROGRAM-SPEC 1.0.5 §9.4; Sprint 31's
 *          pipeline): for each program (the BD commissions, the sponsor's BD, the seeders' rebate, the vouchers), its
 *          latest weekly batches with their lines by status (prepared in the signing file, carried, landed by the
 *          landing scan, cancelled), what landed in SOL and in US$ (the BD's fixed pay), the funding the multisig was asked for and what
 *          arrived under the batch's memo, and the latest batch's public report (the vouchers' in totals only); and
 *          the BD payout wallets changed since the last BD batch, flagged for its signer [PROP]. The transfers are
 *          signed with the CLI on the payer's own machine (scripts/payouts); the voucher batch is loaded on the Crumbs
 *          page by the voucher authority. Reads only.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
import type { AdminPanel, LedgerOverview } from "@brot/sdk/schemas";

import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { DataTable, EmptyRow, NUM, TD } from "../discord/table";
import { Short, sol, when } from "../ops/frame";

const NAMES: Record<string, string> = {
  bd: "BD commissions",
  "sponsor-bd": "The sponsor's BD",
  "seeder-rebate": "The seeders' rebate",
  vouchers: "Vouchers",
};

export function PayoutsPage({ ledger }: { ledger: LedgerOverview | null; indexer: AdminPanel | null }) {
  const changes = ledger?.wallet_changes ?? [];
  return (
    <div className="space-y-5">
      {changes.length > 0 ? (
        <Notice tone="warn">
          Changed BD payout wallets since the last BD batch (check each with its BD before signing the next one):{" "}
          {changes.map((c) => `${c.bd} → ${c.wallet.slice(0, 4)}…${c.wallet.slice(-4)} (${when(c.from)})`).join("; ")}
        </Notice>
      ) : null}
      {Object.entries(ledger?.payouts ?? {}).map(([program, batches]) => (
        <div key={program} className="space-y-3">
          <DataTable
            id={`payouts-${program}`}
            title={NAMES[program] ?? program}
            hint={batches === null ? "no ledger file yet" : `${batches.length} latest batches`}
            head={["Batch", "Payer", "Prepared", "Lines P/C/L/X", "Landed", "Funding asked", "Arrived"]}
            left={3}
          >
            {(batches ?? []).length === 0 ? <EmptyRow span={7} text="No batch prepared yet." /> : null}
            {(batches ?? []).map((b) => (
              <tr key={b.batch}>
                <td className={TD}>{b.batch}</td>
                <td className={TD}>
                  <Short value={b.payer} />
                </td>
                <td className={TD}>{when(b.prepared_at)}</td>
                <td className={NUM}>
                  {["prepared", "carried", "landed", "cancelled"].map((s) => b.lines[s] ?? 0).join(" / ")}
                </td>
                <td className={NUM}>
                  {sol(b.landed_sol)}
                  {b.landed_usdc !== "0" ? ` · US$${Number(b.landed_usdc) / 1e6}` : ""}
                </td>
                <td className={NUM}>{b.funding_requested === null ? "—" : sol(b.funding_requested)}</td>
                <td className={NUM}>{sol(b.funding_arrived)}</td>
              </tr>
            ))}
          </DataTable>
          {batches?.[0]?.report ? (
            <Card as="section" className="p-4">
              <h3 className="m-0 mb-2 text-sm font-semibold">The public report of batch {batches[0].batch}</h3>
              <pre className="m-0 max-h-64 overflow-auto rounded-sm bg-raised p-3 text-xs">{batches[0].report}</pre>
            </Card>
          ) : null}
        </div>
      ))}
    </div>
  );
}
