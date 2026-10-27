/**
 * Purpose: loading the week's voucher batch from the Crumbs page (Sprint 33; V5-PROGRAM-SPEC 1.0.5 §5.8, §9.3; the
 *          pipeline's `vouchers` program, whose plan the panel signs): the voucher authority's wallet signs a request
 *          for the open batch's lines (the ledger answers only that wallet), then each line's `voucher_load` (the baker,
 *          the lamports and the nonce the ledger prepared) is built by the SDK, summarized from its bytes, simulated and
 *          handed to the same wallet, one line at a time; the landing scan (scripts/payouts) then records each by its
 *          `VoucherLoaded`. The page shows the count and the total only, never a baker or a line's amount: a voucher is
 *          a Crumbs redemption, which only its owner sees (§9.3; the wallet shows the signer each line it signs).
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5)
 */
"use client";

import { useState } from "react";
import { address, createNoopSigner } from "@solana/kit";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import type { GlobalConfig } from "@brot/sdk/read";
import { buildVoucherLoad } from "@brot/sdk/tx";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { CLUSTER } from "@/lib/config";
import { rpc } from "@/lib/rpc";
import { prepareAct, walletTransaction } from "../ops/chain-act";
import { sol } from "../ops/frame";
import { clusterOf, refusalOf } from "../ops/roles";
import { useLedger } from "../ops/use-ledger";

type Line = { index: number; baker: string; lamports: string; nonce: string };
type Batch = { batch: number | null; lines: Line[] };

export function VoucherBatch({ config }: { config: GlobalConfig }) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const ledger = useLedger();
  const [batch, setBatch] = useState<Batch | null>(null);
  const [done, setDone] = useState(0);
  const [note, setNote] = useState<{ tone: "info" | "danger"; text: string } | null>(null);
  const wallet = publicKey?.toBase58() ?? null;
  const refused = refusalOf("voucherLoad", wallet, config, clusterOf(CLUSTER));

  async function read() {
    const ask = { purpose: "vouchers.read", domain: "vouchers", subject: "open", payload: {} };
    const answer = (await ledger.request("vouchers/batch", ask, false)) as Batch | null;
    if (answer) {
      setBatch(answer);
      setDone(0);
    }
  }

  async function loadNext() {
    if (!batch || !wallet) return;
    const line = batch.lines[done]!;
    setNote(null);
    try {
      const ix = await buildVoucherLoad({
        loader: createNoopSigner(address(wallet)),
        ...{ baker: address(line.baker), lamports: BigInt(line.lamports), nonce: BigInt(line.nonce) },
      });
      const ready = await prepareAct(rpc, ix, wallet);
      if (!ready.ok)
        return setNote({
          tone: "danger",
          text: `Line ${done + 1} not ready: ${ready.simulation.error ?? "untrusted bytes"}`,
        });
      await sendTransaction(walletTransaction(ready), connection, { preflightCommitment: "confirmed" });
      setDone(done + 1);
      setNote({ tone: "info", text: `Line ${done + 1} of ${batch.lines.length} sent by the wallet.` });
    } catch (error) {
      setNote({ tone: "danger", text: error instanceof Error ? error.message : "The wallet did not send it" });
    }
  }

  const total = (batch?.lines ?? []).reduce((s, l) => s + BigInt(l.lamports), 0n);
  return (
    <div className="space-y-2">
      {refused ? <Notice tone="warn">{refused}</Notice> : null}
      <Button small onClick={read} disabled={refused !== null || ledger.state.step === "busy"}>
        Sign a request for the open batch&apos;s lines
      </Button>
      {ledger.state.step === "failed" ? <Notice tone="danger">{ledger.state.message}</Notice> : null}
      {batch ? (
        batch.batch === null ? (
          <p className="m-0 text-sm text-muted">No voucher batch is prepared.</p>
        ) : (
          <div className="space-y-2">
            <p className="m-0 text-sm">
              Batch {batch.batch}: {batch.lines.length} vouchers, {sol(total)} in all; {done} loaded from this page.
            </p>
            <Button small onClick={loadNext} disabled={done >= batch.lines.length || refused !== null}>
              {done >= batch.lines.length
                ? "Every line was handed to the wallet"
                : `Prepare and sign line ${done + 1} of ${batch.lines.length}`}
            </Button>
          </div>
        )
      ) : null}
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
    </div>
  );
}
