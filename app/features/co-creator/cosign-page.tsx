/**
 * Purpose: the co-creator's page (path B; Sprint 37b): the half-signed opening read from the link's fragment (never
 *          sent to a server), then reviewed for the connected wallet by the SDK (`reviewCoSign`: the summary of the very
 *          bytes read for a read-only co-signer that pays nothing, the project's signature, the nonce still current,
 *          the simulation) before the wallet signs; then sent and watched a bounded while. Shown only while the
 *          CO_CREATORS switch is on. Nothing about either wallet is kept: the page holds the link in its memory alone.
 * Version: 0.0.1
 * Sprint:  37b (the co-creator opening, switched off)
 */
"use client";

import { useEffect, useMemo, useState } from "react";
import { address, getBase64Decoder, getTransactionEncoder, type Transaction } from "@solana/kit";
import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { reviewCoSign, type CoSignReview } from "@brot/sdk/tx";

import { Button } from "@/components/ui/button";
import { rpc } from "@/lib/rpc";
import { useIsClient } from "@/lib/use-is-client";
import { coCreatorsOn } from "@/features/usdc/switches";
import { useConfig } from "@/features/usdc/use-config";
import { CO_PAGE } from "./copy-co-creator";
import { fromFragment } from "./cosign-link";

type Sent = { kind: "none" } | { kind: "sending" } | { kind: "done" } | { kind: "failed" };

/** Polls a signature's status a bounded number of times (2 s apart, about a minute in all). */
async function landed(signature: string): Promise<boolean> {
  for (let i = 0; i < 30; i++) {
    const { value } = await rpc.getSignatureStatuses([signature as never]).send();
    const status = value[0];
    if (status?.err) return false;
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return true;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  return false;
}

export function CosignPage() {
  const { publicKey, signTransaction } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  // The fragment is read in the browser only (the server renders the shell), once the page runs there.
  const client = useIsClient();
  const tx = useMemo<Transaction | null | undefined>(
    () => (client ? fromFragment(window.location.hash) : undefined),
    [client],
  );
  const config = useConfig();
  const [read, setRead] = useState<{ wallet: string; review: CoSignReview } | null>(null);
  const review = read && read.wallet === wallet ? read.review : null;
  const [sent, setSent] = useState<Sent>({ kind: "none" });
  useEffect(() => {
    if (!tx || !wallet) return;
    let live = true;
    reviewCoSign({ rpc, transaction: tx, cosigner: address(wallet) }).then(
      (r) => live && setRead({ wallet, review: r }),
      () => live && setRead(null),
    );
    return () => {
      live = false;
    };
  }, [tx, wallet]);
  if (!coCreatorsOn(config)) return null;
  if (tx === undefined) return <p className="text-sm text-muted">{CO_PAGE.checking}</p>;
  if (tx === null) return <p className="text-sm">{window.location.hash ? CO_PAGE.badLink : CO_PAGE.noLink}</p>;
  const sign = async () => {
    if (!signTransaction || !review?.ok) return;
    setSent({ kind: "sending" });
    try {
      const wire = new Uint8Array(getTransactionEncoder().encode(tx));
      const signed = await signTransaction(VersionedTransaction.deserialize(wire));
      const base64 = getBase64Decoder().decode(signed.serialize());
      const signature = await rpc.sendTransaction(base64 as never, { encoding: "base64", preflightCommitment: "confirmed" }).send();
      setSent({ kind: (await landed(signature)) ? "done" : "failed" });
    } catch {
      setSent({ kind: "failed" });
    }
  };
  const verdict = !wallet
    ? CO_PAGE.connect
    : !review
      ? CO_PAGE.checking
      : !review.nonceCurrent
        ? CO_PAGE.replaced
        : !review.creatorSigned
          ? CO_PAGE.unsigned
          : !review.summary.trusted
            ? CO_PAGE.notYou
            : review.simulation && !review.simulation.ok
              ? CO_PAGE.refused(review.simulation.errorMessage ?? review.simulation.errorName ?? "")
              : CO_PAGE.ok;
  return (
    <section className="space-y-3" data-testid="cosign-page">
      <h1 className="font-display text-3xl font-bold">{CO_PAGE.title}</h1>
      <p className="text-sm text-dim">{CO_PAGE.lead}</p>
      {review ? <pre className="rr-block max-h-80 overflow-auto whitespace-pre-wrap text-[11px]">{review.summary.lines.join("\n")}</pre> : null}
      <p className="text-sm" role="status">
        {sent.kind === "done" ? CO_PAGE.done : sent.kind === "failed" ? CO_PAGE.failed : verdict}
      </p>
      <Button wide disabled={!review?.ok || sent.kind !== "none"} onClick={() => void sign()}>
        {CO_PAGE.sign}
      </Button>
    </section>
  );
}
