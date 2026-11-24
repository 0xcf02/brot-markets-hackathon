/**
 * Purpose: kind 19's opening in React (QUESTION-FORMATS-SPEC 1.0.4 sections 4.1 and 5.2; A-3, A-8, A-9; T17), around
 *          ./use-cake-world.ts's draft and question: "Review and sign" prepares it with `prepareCakeOpening` (the Cake
 *          and the campaign in ONE transaction, re-read, checked, summarised and simulated) under the retry guard's id,
 *          and "Sign in wallet" checks the deploy and the blockhash again, hands those very bytes over and watches them,
 *          as the main box does (../open-campaign/submit.ts). While an attempt of this wallet may still land, no new
 *          one is prepared; an id another campaign took is drawn again.
 * Version: 0.1.0
 * Sprint:  48 (lane qw)
 */
import { useCallback, useMemo, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { address, createNoopSigner } from "@solana/kit";
import { assertDeploy, Tier } from "@brot/sdk/read";
import { prepareCakeOpening, randomCampaignId } from "@brot/sdk/tx";

import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { failure as plain, fromError, type Failure } from "../entry/failures";
import { deployConfirmed } from "../entry/upgrade-pause";
import { CHECKING, FRESH_BLOCKS, movedFunds, stepAfter, type OpenFlow } from "../open-campaign/flow-state";
import { MARGIN_BPS } from "../open-campaign/quote";
import { idFor, loadOpening, type PendingOpening } from "../open-campaign/retry-guard";
import {
  failureOf,
  handToWallet,
  lastValidOf,
  settleOpening,
  type OpenOutcome,
  type ReadyOpening,
} from "../open-campaign/submit";
import { openingStore } from "../open-campaign/use-open-box";
import { useCakeWorld } from "./use-cake-world";

export type CakeFlow =
  | Exclude<OpenFlow, { step: "review" | "recent" | "failed" }>
  | { step: "failed"; failure: Failure; cost: "nothing" | "fee" | "unknown"; resume?: PendingOpening }
  | { step: "review"; ready: ReadyOpening; record: PendingOpening; creator: string }
  | { step: "timing" };

/** The step an outcome leads to (the main box's rule): only "done" or "failed" ever comes back. */
function after(outcome: OpenOutcome): CakeFlow {
  const next = stepAfter(outcome, null);
  return next.step === "done" || next.step === "failed" ? next : { step: "idle" };
}

export function useCakeOpen() {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const wallet = publicKey?.toBase58() ?? null;
  const store = useMemo(() => openingStore(), []);
  const box = useCakeWorld();
  const { question, refresh } = box;
  const tier = box.draft.tier;
  const [flow, setFlow] = useState<CakeFlow>({ step: "idle" });
  const pageIds = useRef(new Map<string, bigint>());
  const generation = useRef(0);

  /** This page's id for a wallet, drawn once until a campaign sits at it. */
  const pageId = useCallback((who: string) => {
    const known = pageIds.current.get(who);
    if (known !== undefined) return known;
    const drawn = randomCampaignId();
    pageIds.current.set(who, drawn);
    return drawn;
  }, []);
  const redraw = useCallback((who: string) => pageIds.current.set(who, randomCampaignId()), []);

  const resume = useCallback(
    async (record: PendingOpening) => {
      const g = ++generation.current;
      setFlow(CHECKING);
      const outcome = await settleOpening(rpc, record, store, { onSpent: () => redraw(record.creator) });
      if (movedFunds(outcome)) refresh();
      if (g === generation.current) setFlow(after(outcome));
    },
    [store, redraw, refresh],
  );

  const review = useCallback(async () => {
    if (!wallet || !question) return;
    const saved = loadOpening(store, wallet);
    // Never a new attempt while one of this wallet's may still land (A-9).
    if (saved?.state === "handed")
      return setFlow({ step: "failed", failure: plain("stillChecking"), cost: "unknown", resume: saved });
    const g = ++generation.current;
    setFlow({ step: "preparing" });
    const record = idFor(store, wallet, () => pageId(wallet));
    try {
      const prepared = await prepareCakeOpening({
        rpc,
        creator: createNoopSigner(address(wallet)),
        question,
        tier: tier as Tier,
        id: BigInt(record.id),
        marginBps: MARGIN_BPS,
        deploySlot: BUILT_FOR,
      });
      deployConfirmed();
      if (g !== generation.current) return;
      if (prepared.ok) return setFlow({ step: "review", ready: prepared, record, creator: wallet });
      if (prepared.stage === "timing") return setFlow({ step: "timing" });
      const failure = failureOf(prepared);
      if (failure.name === "AlreadyInitialized") {
        // A campaign sits at this id: this wallet's earlier attempt, or another wallet's (T17). Nothing is sent.
        const found = await settleOpening(rpc, { ...record, state: "handed", deadline: "0", signature: null }, null);
        if (found.kind === "opened") return setFlow(after({ kind: "already", id: found.id }));
        redraw(wallet);
        if (found.kind === "taken") return setFlow(after(found));
      }
      setFlow({ step: "failed", failure, cost: "nothing" });
    } catch (error) {
      if (g === generation.current) setFlow({ step: "failed", failure: fromError(error), cost: "nothing" });
    }
  }, [wallet, question, store, tier, pageId, redraw]);

  const sign = useCallback(async () => {
    if (flow.step !== "review") return;
    const { ready, record, creator } = flow;
    const g = ++generation.current;
    if (wallet !== creator) return setFlow({ step: "failed", failure: plain("walletChanged"), cost: "nothing" });
    setFlow({ ...CHECKING, stage: "wallet", total: ready.debit.total, most: ready.debit.maxTotal });
    let left: bigint;
    try {
      // A-8 again: an upgrade may have landed while the review was on screen.
      const [height] = await Promise.all([
        rpc.getBlockHeight({ commitment: "confirmed" }).send(),
        assertDeploy(rpc, BUILT_FOR),
      ]);
      left = lastValidOf(ready) - height;
    } catch (error) {
      if (g === generation.current) setFlow({ step: "failed", failure: fromError(error), cost: "nothing" });
      return;
    }
    if (left < FRESH_BLOCKS) return review();
    const outcome = await handToWallet({
      rpc,
      ready,
      record,
      store,
      send: (transaction) => sendTransaction(transaction, connection, { preflightCommitment: "confirmed" }),
      onStage: (stage) => g === generation.current && setFlow((f) => (f.step === "signing" ? { ...f, stage } : f)),
      watch: { onSpent: () => redraw(creator) },
    });
    if (movedFunds(outcome)) refresh();
    if (g === generation.current) setFlow(after(outcome));
  }, [flow, wallet, store, review, sendTransaction, connection, redraw, refresh]);

  const reset = useCallback(() => {
    generation.current += 1;
    setFlow({ step: "idle" });
  }, []);
  return { ...box, wallet, flow, review, sign, resume, reset };
}
