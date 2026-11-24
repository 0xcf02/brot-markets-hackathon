/**
 * Purpose: kind 19's opening in React (QUESTION-FORMATS-SPEC 1.0.4 sections 4.1 and 5.2; A-3, A-8, A-9; T17), around
 *          ./use-cake-world.ts's draft and question: "Review and sign" prepares it with `prepareCakeOpening` (the Cake
 *          and the campaign in ONE transaction, re-read, checked, summarised and simulated) under this box's own retry
 *          guard, and keeps the question and the draft it prepared, which the review shows (never the live draft); from
 *          then on the form is frozen and the chain is not read again (red team H1). "Sign in wallet" checks that the
 *          question is still the one prepared (else back to the form), checks the deploy and the blockhash again, hands
 *          those very bytes over and watches them, as the main box does (../open-campaign/submit.ts). While an attempt
 *          of this wallet may still land, no new one is prepared, and one found on load is watched to its end.
 * Version: 0.2.0 (Sprint 48's fix round: the review from the prepared question, the frozen form, the check at signing,
 *          the box's own retry guard, the attempt found on load; 0.1.0)
 * Sprint:  48 (lane qw)
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { address, createNoopSigner } from "@solana/kit";
import { assertDeploy, Tier, type CakeQuestion } from "@brot/sdk/read";
import { prepareCakeOpening, randomCampaignId } from "@brot/sdk/tx";

import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { failure as plain, fromError } from "../entry/failures";
import { deployConfirmed } from "../entry/upgrade-pause";
import { CHECKING, FRESH_BLOCKS, movedFunds } from "../open-campaign/flow-state";
import { MARGIN_BPS } from "../open-campaign/quote";
import { idFor, loadOpening, type PendingOpening } from "../open-campaign/retry-guard";
import { failureOf, handToWallet, lastValidOf, settleOpening } from "../open-campaign/submit";
import { openingStore } from "../open-campaign/use-open-box";
import { after, CAKE_STORE_PREFIX, prefixedStore, sameQuestion, type CakeFlow } from "./flow";
import { useCakeWorld } from "./use-cake-world";

export type { CakeFlow } from "./flow";

export function useCakeOpen() {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const wallet = publicKey?.toBase58() ?? null;
  const store = useMemo(() => prefixedStore(openingStore(), CAKE_STORE_PREFIX), []);
  const [flow, setFlow] = useState<CakeFlow>({ step: "idle" });
  const box = useCakeWorld(wallet, flow.step !== "idle");
  const { question, refresh, built } = box;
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

  // A kind 19 attempt left by a closed page or a lost answer: watched to its end (A-9), as the main box does; a new
  // review meets the same record first and waits on it (`review` below).
  useEffect(() => {
    const record = wallet ? loadOpening(store, wallet) : null;
    if (record?.state !== "handed") return;
    const abort = new AbortController();
    const g = ++generation.current;
    const watch = { signal: abort.signal, onSpent: () => redraw(record.creator) };
    settleOpening(rpc, record, store, watch).then((outcome) => {
      if (abort.signal.aborted) return;
      if (movedFunds(outcome)) refresh();
      if (g === generation.current) setFlow(after(outcome));
    });
    return () => abort.abort();
  }, [wallet, store, redraw, refresh]);

  const review = useCallback(async () => {
    if (!wallet || !question) return;
    const saved = loadOpening(store, wallet);
    // Never a new attempt while one of this wallet's may still land (A-9).
    if (saved?.state === "handed")
      return setFlow({ step: "failed", failure: plain("stillChecking"), cost: "unknown", resume: saved });
    const g = ++generation.current;
    const shown = { question, draft: box.draft, epochs: built && "epochs" in built ? built.epochs : undefined };
    setFlow({ step: "preparing" });
    const record = idFor(store, wallet, () => pageId(wallet));
    try {
      const prepared = await prepareCakeOpening({
        rpc,
        creator: createNoopSigner(address(wallet)),
        question,
        tier: box.draft.tier as Tier,
        id: BigInt(record.id),
        marginBps: MARGIN_BPS,
        deploySlot: BUILT_FOR,
      });
      deployConfirmed();
      if (g !== generation.current) return;
      if (prepared.ok) return setFlow({ step: "review", ready: prepared, record, creator: wallet, ...shown });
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
  }, [wallet, question, built, box.draft, store, pageId, redraw]);

  const sign = useCallback(async () => {
    if (flow.step !== "review") return;
    const { ready, record, creator } = flow;
    // What is signed is what the review shows: the prepared question, still the one the form holds (red team H1).
    if (!sameQuestion(question as CakeQuestion | null, flow.question)) return setFlow({ step: "idle" });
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
    // An expired blockhash: back to the form, so the new preparation is reviewed again.
    if (left < FRESH_BLOCKS) return setFlow({ step: "idle" });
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
  }, [flow, wallet, question, store, sendTransaction, connection, redraw, refresh]);

  const reset = useCallback(() => {
    generation.current += 1;
    setFlow({ step: "idle" });
  }, []);
  return { ...box, wallet, flow, review, sign, resume, reset };
}
