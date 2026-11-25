/**
 * Purpose: a pot join in React (QUESTION-FORMATS-SPEC 1.0.5 sections 4.3, 7.1 and 14; A-3, A-8, A-9; Sprint 50): "Join
 *          <answer>" prepares the join with `preparePotJoin` (the pot and its Cake re-read, the rules checked, the floor
 *          weighed for a minute later, the bytes summarised and simulated), keeps what it prepared, and the review is drawn
 *          from THAT, never from the form (Sprint 48's high): the summary of the very message the wallet signs. "Sign in
 *          wallet" hands those bytes over and polls them to their end. The retry guard (A-9) keeps the entry total a join was
 *          signed against, so an attempt whose answer was lost, sent again, cannot add a second entry. A failure shows the
 *          page's own short line, never the preparation's text, which names the signer, the pot and its token account
 *          (the privacy review, L1).
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { useCallback, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { address, createNoopSigner } from "@solana/kit";
import { isRefusal } from "@brot/sdk/read";
import { preparePotJoin, type PreparedPotJoin } from "@brot/sdk/tx";

import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";

import { POT_COPY } from "./copy";
import { browserStore, clearTotal, saveTotal, savedTotal } from "./guard";
import { lastValidOf, walletTransaction, watchSignature } from "./send";

export type ReadyPotJoin = Extract<PreparedPotJoin, { ok: true }>;

export type JoinFlow =
  | { step: "idle" }
  | { step: "preparing" }
  /** What the program or the pot says no to, in the SDK's own plain words; nothing was signed. */
  | { step: "refused"; why: string }
  | { step: "review"; answer: number; amount: bigint; turbo: boolean; ready: ReadyPotJoin }
  | { step: "sending" }
  | { step: "landed"; signature: string | null }
  /** The page's own short line (`POT_COPY.failed`); the cause stays out of it. */
  | { step: "failed" };

export function usePotJoin(pot: string, reload: () => void) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [flow, setFlow] = useState<JoinFlow>({ step: "idle" });
  // A-9: the entry total a join was signed against, per answer, kept in the browser until a join lands, so a reload keeps it.
  const guard = useRef(new Map<number, bigint>());
  const wallet = publicKey?.toBase58() ?? null;

  const review = useCallback(
    async (answer: number, amount: bigint, turbo: boolean) => {
      if (!wallet) return;
      setFlow({ step: "preparing" });
      try {
        const prepared = await preparePotJoin({
          rpc,
          baker: createNoopSigner(address(wallet)),
          pot: address(pot),
          answer,
          amount,
          turbo,
          expectedEntryTotal: guard.current.get(answer) ?? savedTotal(browserStore(), wallet, pot, answer),
          deploySlot: BUILT_FOR,
        });
        if (prepared.ok) {
          setFlow({ step: "review", answer, amount, turbo, ready: prepared });
        } else if (prepared.stage === "check") {
          // The saved total no longer matches the entry: the earlier attempt landed (A-9). The record has done its work.
          const moved = prepared.check.refusal.errorName === "EntryTotalMismatch";
          if (moved) {
            guard.current.delete(answer);
            clearTotal(browserStore(), wallet, pot, answer);
          }
          setFlow({ step: "refused", why: moved ? POT_COPY.join_.earlier : prepared.check.refusal.message });
        } else {
          setFlow({ step: "failed" });
        }
      } catch (error) {
        // The preparation's text names the signer, the pot and its accounts: it is never shown or forwarded (L1).
        setFlow(isRefusal(error) ? { step: "refused", why: error.message } : { step: "failed" });
      }
    },
    [wallet, pot],
  );

  const sign = useCallback(async () => {
    if (flow.step !== "review" || !wallet) return;
    const { ready, answer } = flow;
    guard.current.set(answer, ready.expectedEntryTotal);
    saveTotal(browserStore(), wallet, pot, answer, ready.expectedEntryTotal);
    setFlow({ step: "sending" });
    try {
      const signature = await sendTransaction(walletTransaction(ready), connection);
      if ((await watchSignature(rpc, signature, lastValidOf(ready))) === "failed") return setFlow({ step: "failed" });
      guard.current.delete(answer);
      clearTotal(browserStore(), wallet, pot, answer);
      setFlow({ step: "landed", signature });
      reload();
    } catch {
      setFlow({ step: "failed" });
    }
  }, [flow, wallet, sendTransaction, connection, reload]);

  return { flow, wallet, review, sign, reset: () => setFlow({ step: "idle" }), failed: POT_COPY.failed };
}
