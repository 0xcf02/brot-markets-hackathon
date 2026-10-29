/**
 * Purpose: loading the week's voucher batch from the Crumbs page (Sprint 33; V5-PROGRAM-SPEC 1.0.5 §5.8, §9.3; the
 *          pipeline's `vouchers` program, whose plan the panel signs): the voucher authority's wallet signs a request
 *          for the open batch's lines (the ledger answers only that wallet), then each line's `voucher_load` (the baker,
 *          the lamports and the nonce the ledger prepared) is built by the SDK, summarized from its bytes, simulated and
 *          handed to the same wallet, one line at a time; the landing scan (scripts/payouts) then records each by its
 *          `VoucherLoaded`. The page shows the count and the total only, never a baker or a line's amount: a voucher is
 *          a Crumbs redemption, which only its owner sees (§9.3; the wallet shows the signer each line it signs).
 *          Since the fix round a line the indexer saw loaded, or whose voucher exists, is skipped (pending.ts), at the
 *          read and again before each line, so a reload mid-batch never loads a voucher twice.
 * Version: 0.2.0 (the fix round: no voucher loaded twice)
 * Sprint:  33 (the team panel for v5)
 */
"use client";

import { useState } from "react";
import { address, createNoopSigner } from "@solana/kit";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { fetchRaw, voucherAddress, type GlobalConfig } from "@brot/sdk/read";
import { buildVoucherLoad } from "@brot/sdk/tx";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { CLUSTER } from "@/lib/config";
import { rpc } from "@/lib/rpc";
import { prepareAct, walletTransaction } from "../ops/chain-act";
import { sol } from "../ops/frame";
import { clusterOf, refusalOf } from "../ops/roles";
import { useLedger } from "../ops/use-ledger";
import { pendingLines, type VoucherLine } from "./pending";

type Batch = { batch: number | null; lines: VoucherLine[] };

/** Whether `baker`'s voucher at `nonce` exists on-chain now (loaded and not yet spent or reclaimed). */
const accountExists = async (baker: string, nonce: bigint) =>
  (await fetchRaw(rpc, await voucherAddress(address(baker), nonce))) !== null;

export function VoucherBatch({ config }: { config: GlobalConfig }) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const ledger = useLedger();
  const [batch, setBatch] = useState<Batch | null>(null);
  const [pending, setPending] = useState<VoucherLine[]>([]);
  const [note, setNote] = useState<{ tone: "info" | "danger"; text: string } | null>(null);
  const wallet = publicKey?.toBase58() ?? null;
  const refused = refusalOf("voucherLoad", wallet, config, clusterOf(CLUSTER));

  async function read() {
    const ask = { purpose: "vouchers.read", domain: "vouchers", subject: "open", payload: {} };
    const answer = (await ledger.request("vouchers/batch", ask, false)) as Batch | null;
    if (!answer) return;
    setBatch(answer);
    // What the indexer saw loaded, or what exists on-chain, is never loaded again (a reload mid-batch).
    setPending(await pendingLines(answer.lines, accountExists));
  }

  async function loadNext() {
    if (!batch || !wallet || pending.length === 0) return;
    setNote(null);
    try {
      const [line, ...rest] = await pendingLines(pending, accountExists); // checked again, just before
      if (!line) return setPending([]);
      const ix = await buildVoucherLoad({
        loader: createNoopSigner(address(wallet)),
        ...{ baker: address(line.baker), lamports: BigInt(line.lamports), nonce: BigInt(line.nonce) },
      });
      const ready = await prepareAct(rpc, ix, wallet);
      if (!ready.ok)
        return setNote({ tone: "danger", text: `Not ready: ${ready.simulation.error ?? "untrusted bytes"}` });
      await sendTransaction(walletTransaction(ready), connection, { preflightCommitment: "confirmed" });
      setPending(rest);
      setNote({ tone: "info", text: `Sent by the wallet; ${rest.length} line(s) left.` });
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
              Batch {batch.batch}: {batch.lines.length} vouchers, {sol(total)} in all; {pending.length} still to load.
            </p>
            <Button small onClick={loadNext} disabled={pending.length === 0 || refused !== null}>
              {pending.length === 0
                ? "Every line is loaded or was handed to the wallet"
                : "Prepare and sign the next line"}
            </Button>
          </div>
        )
      ) : null}
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
    </div>
  );
}
