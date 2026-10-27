/**
 * Purpose: the team panel's BDs page (/admin/bds; Sprint 33; V5-PROGRAM-SPEC 1.0.5 §9.4): the BD registry from the
 *          ledger's team-signed log (each BD's name, payout wallet with every change, who entered it and when, its
 *          referrer, links and end), a payout wallet changed since the BD program's last batch flagged for the next
 *          batch's signer [PROP], each BD's months with their counted volume and band (bands of 10, 13.33, 16.67 and
 *          20% from US$100k, 300k and 500k [FD]) and the fixed pay, what each payout wallet has earned so far, and
 *          the writes (bd-forms.tsx). The team sees every BD; a BD sees only its own statement, through the ledger's
 *          signed route.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
"use client";

import { useState } from "react";
import type { AdminPanel, LedgerOverview } from "@brot/sdk/schemas";

import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { DataTable, EmptyRow, NUM, TD } from "../discord/table";
import { Short, sol, when } from "../ops/frame";
import { BdActs, RegisterBd } from "./bd-forms";

const usd = (micros: string) => `US$${(Number(BigInt(micros) / 10_000n) / 100).toLocaleString("en-US")}`;

export function BdsPage({ ledger }: { ledger: LedgerOverview | null; indexer: AdminPanel | null }) {
  const [open, setOpen] = useState<string | null>(null);
  const bds = ledger?.bds ?? [];
  const changed = new Set((ledger?.wallet_changes ?? []).map((c) => `${c.bd} ${c.wallet}`));
  const s = ledger?.statements.state === "ok" ? ledger.statements : null;
  return (
    <div className="space-y-5">
      {(ledger?.wallet_changes.length ?? 0) > 0 ? (
        <Notice tone="warn">
          {ledger!.wallet_changes.length} payout wallet change(s) since the last BD batch: the next batch pays the new
          address, so its signer checks each one with the BD first.
        </Notice>
      ) : null}
      <DataTable
        id="bd-registry"
        title="The BD registry"
        hint="signed records, with who entered each"
        head={["BD", "Payout wallet", "Entered", "Referrer", "Links", "State"]}
        left={4}
      >
        {bds.length === 0 ? <EmptyRow span={6} text="No BD registered yet." /> : null}
        {bds.map((b) => {
          const w = b.wallets.at(-1)!;
          return (
            <tr key={b.id} className="cursor-pointer" onClick={() => setOpen(open === b.id ? null : b.id)}>
              <td className={TD}>
                {b.private?.name ?? b.id} <span className="text-xs text-dim">{b.id}</span>
              </td>
              <td className={TD}>
                <Short value={w.wallet} />{" "}
                {changed.has(`${b.id} ${w.wallet}`) ? <span className="text-xs text-warn">changed</span> : null}
              </td>
              <td className={TD}>
                {when(w.from)}
                <div className="text-xs text-dim">
                  by <Short value={w.signer} />
                </div>
              </td>
              <td className={TD}>{b.referred_by ?? "—"}</td>
              <td className={NUM}>{b.links.filter((l) => l.ended_at === null).length}</td>
              <td className={NUM}>{b.ended_at === null ? "active" : `ended ${when(b.ended_at)}`}</td>
            </tr>
          );
        })}
      </DataTable>
      {open !== null
        ? (() => {
            const b = bds.find((x) => x.id === open)!;
            const live = b.links.filter((l) => l.ended_at === null).map((l) => l.creator);
            return (
              <Card as="section" className="space-y-2 p-4">
                <h2 className="panel-head">
                  {b.private?.name ?? b.id}{" "}
                  <span className="hint">
                    {b.wallets.length} wallet(s), {live.length} live link(s)
                  </span>
                </h2>
                <ul className="m-0 list-none p-0 text-xs text-muted">
                  {b.wallets.map((w) => (
                    <li key={`${w.wallet}${w.from}`}>
                      <Short value={w.wallet} /> from {when(w.from)}, entered by <Short value={w.signer} />
                    </li>
                  ))}
                </ul>
                {b.ended_at === null ? (
                  <BdActs id={b.id} current={b.wallets.at(-1)!.wallet} liveCreators={live} />
                ) : null}
              </Card>
            );
          })()
        : null}
      <DataTable
        id="bd-months"
        title="Months and bands"
        hint="the band of each BD's month"
        head={["BD", "Month", "Volume", "Band", "Fixed pay", "State"]}
        left={2}
      >
        {(s?.bd_months ?? []).length === 0 ? <EmptyRow span={6} text="No month counted yet." /> : null}
        {(s?.bd_months ?? []).map((m) => (
          <tr key={`${m.bd}${m.month}`}>
            <td className={TD}>{m.bd}</td>
            <td className={TD}>{m.month}</td>
            <td className={NUM}>{usd(m.volume_usd_micros)}</td>
            <td className={NUM}>{m.band}</td>
            <td className={NUM}>{m.fixed_pay_usdc === "0" ? "—" : `US$${Number(m.fixed_pay_usdc) / 1e6}`}</td>
            <td className={NUM}>{m.held ?? (m.closed ? "closed" : "running")}</td>
          </tr>
        ))}
      </DataTable>
      <DataTable
        id="bd-earned"
        title="Earned so far"
        hint="the BD program's statement, per payout wallet"
        head={["Wallet", "SOL", "Fixed pay, US$"]}
        left={1}
      >
        {(s?.earned.bd ?? []).length === 0 ? <EmptyRow span={3} text="Nothing earned yet." /> : null}
        {(s?.earned.bd ?? []).map((e) => (
          <tr key={e.wallet}>
            <td className={TD}>
              <Short value={e.wallet} />
            </td>
            <td className={NUM}>{sol(e.lamports)}</td>
            <td className={NUM}>{Number(e.usdc) / 1e6}</td>
          </tr>
        ))}
      </DataTable>
      <RegisterBd bdIds={bds.filter((b) => b.ended_at === null).map((b) => b.id)} />
    </div>
  );
}
