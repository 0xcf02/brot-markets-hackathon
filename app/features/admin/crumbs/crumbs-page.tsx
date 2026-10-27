/**
 * Purpose: the team panel's Crumbs and vouchers page (/admin/crumbs; Sprint 33; V5-PROGRAM-SPEC 1.0.5 §5.8, §9.3): the
 *          weekly fund's closed weeks (the fee base, the cap of at most 10% of it, what the week's redemptions used and
 *          how many placements), the vouchers in totals by state (loaded, spent, reclaimed), the week's batch loaded by
 *          the voucher authority (voucher-batch.tsx), and each expired voucher still loaded, by its address and loader
 *          only, which anyone may reclaim: its lamports go back to its loader while it holds the role, to the fee vault
 *          otherwise. No Crumbs balance and no baker's amount is shown: they are their owner's alone.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
"use client";

import { address } from "@solana/kit";
import type { AdminPanel, LedgerOverview } from "@brot/sdk/schemas";
import { buildVoucherReclaim } from "@brot/sdk/tx";

import { Card } from "@/components/ui/card";
import { DataTable, EmptyRow, NUM, TD } from "../discord/table";
import { ActPanel } from "../ops/act-panel";
import { Short, sol, when } from "../ops/frame";
import { useConfig } from "../ops/use-config";
import { VoucherBatch } from "./voucher-batch";

export function CrumbsPage({ ledger, indexer }: { ledger: LedgerOverview | null; indexer: AdminPanel | null }) {
  const { read } = useConfig();
  const weeks = ledger?.crumbs_weeks ?? [];
  const v = indexer?.vouchers;
  return (
    <div className="space-y-5">
      <DataTable
        id="crumbs-weeks"
        title="The weekly fund"
        hint="at most 10% of the week's fees"
        head={["Week", "Fee base", "Cap", "Used", "Placements", "Closed"]}
        left={1}
      >
        {weeks.length === 0 ? <EmptyRow span={6} text="No week closed yet." /> : null}
        {weeks.map((w) => (
          <tr key={w.week}>
            <td className={TD}>{w.week}</td>
            <td className={NUM}>{sol(w.fee_base)}</td>
            <td className={NUM}>{sol(w.cap)}</td>
            <td className={NUM}>{sol(w.used)}</td>
            <td className={NUM}>{w.placed}</td>
            <td className={NUM}>{when(w.closed_at)}</td>
          </tr>
        ))}
      </DataTable>
      {v ? (
        <DataTable id="vouchers" title="Vouchers" hint="totals only" head={["State", "Vouchers", "SOL"]} left={1}>
          {(["loaded", "spent", "reclaimed"] as const).map((s) => (
            <tr key={s}>
              <td className={TD}>{s}</td>
              <td className={NUM}>{v[s].count}</td>
              <td className={NUM}>{sol(v[s].lamports)}</td>
            </tr>
          ))}
        </DataTable>
      ) : null}
      <Card as="section" aria-labelledby="voucher-batch" className="space-y-3 p-4">
        <h2 id="voucher-batch" className="panel-head">
          This week&apos;s batch <span className="hint">voucher_load, signed by the voucher authority</span>
        </h2>
        {read.state === "ok" ? (
          <VoucherBatch config={read.config} />
        ) : (
          <p className="m-0 text-sm text-muted">Reading the config…</p>
        )}
      </Card>
      <Card as="section" aria-labelledby="expired" className="space-y-3 p-4">
        <h2 id="expired" className="panel-head">
          Expired vouchers <span className="hint">anyone may reclaim; the keeper does it too</span>
        </h2>
        {(v?.expired ?? []).length === 0 ? (
          <p className="m-0 text-sm text-muted">No expired voucher is still loaded.</p>
        ) : null}
        {read.state === "ok"
          ? (v?.expired ?? []).map((e) => (
              <div key={e.voucher} className="space-y-1 border-t border-line pt-2 text-sm">
                <div>
                  <Short value={e.voucher} /> loaded by <Short value={e.loaded_by} />, expired {when(e.expires_at)}
                </div>
                <ActPanel
                  act="reclaim"
                  config={read.config}
                  label="reclaim"
                  build={() => buildVoucherReclaim({ voucher: address(e.voucher), loader: address(e.loaded_by) })}
                />
              </div>
            ))
          : null}
      </Card>
    </div>
  );
}
