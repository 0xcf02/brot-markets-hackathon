/**
 * Purpose: the team panel's page of Brot's balances (/admin/balances; Sprint 33), which replaces the old 25% treasury
 *          logic (BR-15, BR-43 and P-7 leave the roadmap; V5-PROGRAM-SPEC 1.0.5 §9.6): the fee vault's balance read
 *          from the chain now, and its sweeps to the fee recipient; Brot's money apart by source: what `collect_fee`
 *          moved to the fee vault with the house share inside it (`FeeCollected`), and Brot's part of the added prizes
 *          (`SponsorPrizeAdded`), held in campaigns not closed, kept by the closed ones and returned on a void or a
 *          house cancel; and the week's outflows per payout program (the BDs, the sponsor's BD, the seeders, the
 *          vouchers), with the Crumbs fund's last closed week. No cap is computed: the 40% rule on what leaves Brot's
 *          fee is documented, never coded (§9.4).
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
"use client";

import { useEffect, useState } from "react";
import { feeVaultAddress } from "@brot/sdk/read";
import type { AdminPanel, LedgerOverview } from "@brot/sdk/schemas";

import { rpc } from "@/lib/rpc";
import { DataTable, EmptyRow, NUM, TD } from "../discord/table";
import { Short, sol, when } from "../ops/frame";

function useFeeVault() {
  const [vault, setVault] = useState<{ address: string; lamports: bigint | null } | "reading" | "failed">("reading");
  useEffect(() => {
    let live = true;
    (async () => {
      const at = await feeVaultAddress();
      const { value } = await rpc.getBalance(at, { commitment: "confirmed" }).send();
      if (live) setVault({ address: at, lamports: BigInt(value) });
    })().catch(() => live && setVault("failed"));
    return () => {
      live = false;
    };
  }, []);
  return vault;
}

const Row = ({ label, value, note }: { label: string; value: string; note?: string }) => (
  <tr>
    <td className={TD}>
      {label}
      {note ? <div className="text-xs text-dim">{note}</div> : null}
    </td>
    <td className={NUM}>{value}</td>
  </tr>
);

export function BalancesPage({ ledger, indexer }: { ledger: LedgerOverview | null; indexer: AdminPanel | null }) {
  const vault = useFeeVault();
  const f = indexer?.fees;
  const names: Record<string, string> = {
    bd: "BDs",
    "sponsor-bd": "Sponsors' BDs",
    "seeder-rebate": "Seeders",
    vouchers: "Vouchers",
  };
  return (
    <div className="space-y-5">
      <DataTable id="fee-vault" title="The fee vault" hint="Brot's fees until swept" head={["", "SOL"]} left={1}>
        <Row
          label="Balance now (the chain)"
          value={vault === "reading" ? "…" : vault === "failed" || vault.lamports === null ? "—" : sol(vault.lamports)}
          note={typeof vault === "object" ? vault.address : undefined}
        />
        {f ? <Row label="Swept to the fee recipient, all time" value={sol(f.swept)} /> : null}
      </DataTable>
      {f ? (
        <DataTable
          id="by-source"
          title="Brot's money by source"
          hint="each source apart"
          head={["Source", "SOL"]}
          left={1}
        >
          <Row
            label="Fees collected into the fee vault"
            value={sol(f.fee_collected)}
            note="FeeCollected, the house share inside it"
          />
          <Row label="The house share (house campaigns' creator share)" value={sol(f.house_share)} />
          <Row label="Brot's part of added prizes: added" value={sol(f.sponsor_brot_added)} note="SponsorPrizeAdded" />
          <Row label="… held in campaigns not closed" value={sol(f.sponsor_brot_held)} />
          <Row label="… kept (moved to the fee vault at close)" value={sol(f.sponsor_brot_kept)} />
          <Row label="… returned to sponsors (a void or a house cancel)" value={sol(f.sponsor_brot_returned)} />
        </DataTable>
      ) : null}
      <DataTable
        id="outflows"
        title="The week's outflows"
        hint="landed, of the batches prepared in the last 7 days"
        head={["Program", "SOL", "Fixed pay, US$", "Batches"]}
        left={1}
      >
        {Object.keys(ledger?.outflows ?? {}).length === 0 ? <EmptyRow span={4} text="No payout ledger yet." /> : null}
        {Object.entries(ledger?.outflows ?? {}).map(([p, o]) => (
          <tr key={p}>
            <td className={TD}>{names[p] ?? p}</td>
            <td className={NUM}>{sol(o.landed_sol)}</td>
            <td className={NUM}>{Number(o.landed_usdc) / 1e6}</td>
            <td className={NUM}>{o.batches}</td>
          </tr>
        ))}
        {ledger?.crumbs_weeks[0] ? (
          <Row
            label={`Crumbs fund, week ${ledger.crumbs_weeks[0].week}`}
            value={`${sol(ledger.crumbs_weeks[0].used)} of ${sol(ledger.crumbs_weeks[0].cap)}`}
          />
        ) : null}
      </DataTable>
      {f && f.sweeps.length > 0 ? (
        <DataTable id="sweeps" title="Sweeps" hint="FeesSwept" head={["When", "To", "SOL"]} left={2}>
          {f.sweeps.map((s) => (
            <tr key={s.signature}>
              <td className={TD}>{when(s.block_time)}</td>
              <td className={TD}>
                <Short value={s.fee_recipient} />
              </td>
              <td className={NUM}>{sol(s.amount)}</td>
            </tr>
          ))}
        </DataTable>
      ) : null}
    </div>
  );
}
