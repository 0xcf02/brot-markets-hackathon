/**
 * Purpose: the co-creator's page (path B; Sprint 37b): the half-signed opening taken once from the link's fragment
 *          (never sent to a server, and stripped from the address bar and the history at once), reviewed for the
 *          connected wallet by the SDK (`reviewCoSign`: path B's one shape for this wallet, the project's signature,
 *          the nonce still current, the schedule still open, the simulation) before the wallet signs; the program's
 *          deploy checked again and the wallet's bytes compared with the reviewed ones; then sent and watched a
 *          bounded while. Nothing is read, reviewed or simulated while the CO_CREATORS switch is off: the page renders
 *          nothing then. The KOL signs or leaves it: a different split is a new link from the project
 *          [FD 2026-10-31, Ronaldo]. Nothing about either wallet is kept; the page is `rr-block`.
 * Version: 0.1.1 (Sprint 45's fix round: a gold or stock opening outside Brot's hours or on a closed day is not
 *          signed, ./cosign-hours.ts; 0.1.0, Sprint 37b's fix round)
 * Sprint:  37b (the co-creator opening, switched off); 45
 */
"use client";

import { useEffect, useState } from "react";
import { address, getBase64Decoder, getTransactionEncoder, type Transaction } from "@solana/kit";
import { useWallet } from "@solana/wallet-adapter-react";
import { VersionedTransaction } from "@solana/web3.js";
import { assertDeploy, type GlobalConfig } from "@brot/sdk/read";
import { reviewCoSign, type CoSignReview } from "@brot/sdk/tx";

import { Button } from "@/components/ui/button";
import { SITE_CLUSTER } from "@/lib/config";
import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { coCreatorsOn } from "@/features/usdc/switches";
import { useConfig } from "@/features/usdc/use-config";
import { splitText } from "./co-draft";
import { CO_PAGE } from "./copy-co-creator";
import { coSignHours } from "./cosign-hours";
import { fragmentOnce, fromFragment, sameBytes } from "./cosign-link";

type Sent = { kind: "none" } | { kind: "sending" } | { kind: "done" } | { kind: "failed"; why: string };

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

/** The words for a review: the first check that failed, or that everything holds. */
export function verdictOf(review: CoSignReview | null, wallet: string | null): string {
  if (!wallet) return CO_PAGE.connect;
  if (!review) return CO_PAGE.checking;
  if (!review.opening) return CO_PAGE.notYou;
  if (!review.nonceCurrent) return CO_PAGE.replaced;
  if (!review.creatorSigned) return CO_PAGE.unsigned;
  if (!review.timely) return CO_PAGE.tooLate;
  const hours = coSignHours(review); // Sprint 45: Brot's hours and the site's calendar, for gold and stocks
  if (hours) return hours;
  if (!review.summary.trusted) return CO_PAGE.notYou;
  if (review.simulation && !review.simulation.ok)
    return CO_PAGE.refused(review.simulation.errorMessage ?? review.simulation.errorName ?? "");
  return CO_PAGE.ok;
}

/** The page's gate: nothing at all, nothing read, while the CO_CREATORS switch is off (red team 7). */
export function CosignView({ config }: { config: GlobalConfig | null }) {
  if (!coCreatorsOn(config)) return null;
  return <CosignSign />;
}

export function CosignPage() {
  return <CosignView config={useConfig()} />;
}

function CosignSign() {
  const { publicKey, signTransaction } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  // Mounted only in the browser, once the config is read there: the fragment is taken once, then stripped.
  const [tx] = useState<Transaction | null>(() => fromFragment(fragmentOnce(window)));
  const [read, setRead] = useState<{ wallet: string; review: CoSignReview } | null>(null);
  const [sent, setSent] = useState<Sent>({ kind: "none" });
  const review = read && read.wallet === wallet ? read.review : null;
  useEffect(() => {
    if (!tx || !wallet) return;
    let live = true;
    reviewCoSign({ rpc, transaction: tx, cosigner: address(wallet), cluster: SITE_CLUSTER }).then(
      (r) => live && setRead({ wallet, review: r }),
      () => live && setRead(null),
    );
    return () => {
      live = false;
    };
  }, [tx, wallet]);
  if (tx === null) return <p className="rr-block text-sm">{CO_PAGE.badLink}</p>;
  const sign = async () => {
    if (!signTransaction || !review?.ok || coSignHours(review) !== null) return;
    setSent({ kind: "sending" });
    try {
      if (BUILT_FOR === null) return setSent({ kind: "failed", why: CO_PAGE.noDeploy });
      await assertDeploy(rpc, BUILT_FOR); // A-8 again, right before the wallet (DA-04)
      const signed = await signTransaction(
        VersionedTransaction.deserialize(new Uint8Array(getTransactionEncoder().encode(tx))),
      );
      if (!sameBytes(signed.message.serialize(), new Uint8Array(tx.messageBytes)))
        return setSent({ kind: "failed", why: CO_PAGE.walletChanged });
      const base64 = getBase64Decoder().decode(signed.serialize());
      const signature = await rpc
        .sendTransaction(base64 as never, { encoding: "base64", preflightCommitment: "confirmed" })
        .send();
      setSent((await landed(signature)) ? { kind: "done" } : { kind: "failed", why: CO_PAGE.failed });
    } catch {
      setSent({ kind: "failed", why: CO_PAGE.failed });
    }
  };
  const split = review?.opening ? splitText(review.opening.coCreatorShareBps) : null;
  return (
    <section className="rr-block space-y-3" data-testid="cosign-page">
      <h1 className="font-display text-3xl font-bold">{CO_PAGE.title}</h1>
      <p className="text-sm text-dim">{CO_PAGE.lead}</p>
      {split ? <p className="text-sm">{CO_PAGE.split(split.kol, split.project)}</p> : null}
      <p className="text-xs text-muted">{CO_PAGE.live}</p>
      {review ? (
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap text-[11px]">{review.summary.lines.join("\n")}</pre>
      ) : null}
      <p className="text-sm" role="status">
        {sent.kind === "done" ? CO_PAGE.done : sent.kind === "failed" ? sent.why : verdictOf(review, wallet)}
      </p>
      <Button
        wide
        disabled={!review?.ok || coSignHours(review) !== null || sent.kind !== "none"}
        onClick={() => void sign()}
      >
        {CO_PAGE.sign}
      </Button>
    </section>
  );
}
