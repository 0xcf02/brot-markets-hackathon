/**
 * Purpose: a pot join in React (QUESTION-FORMATS-SPEC 1.0.5 sections 4.3, 7.1 and 14; A-3, A-8, A-9; Sprint 50): "Join
 *          <answer>" prepares the join with `preparePotJoin` (the pot and its Cake re-read, the rules checked, the floor
 *          weighed for a minute later, the bytes summarised and simulated), keeps what it prepared, and the review is drawn
 *          from THAT, never from the form (Sprint 48's high): the summary of the very message the wallet signs. "Sign in
 *          wallet" hands those bytes over and polls them to their end. The panel is keyed by answer, wallet and opening
 *          (./join-flow.ts), so a review is never drawn or signed under another; the message is refused for any wallet but
 *          its own. The retry guard (A-9, ./guard.ts) keeps the entry total a join was signed against, per wallet, pot,
 *          opening and answer, so an attempt whose answer was lost, sent again, cannot add a second entry. A failure shows
 *          the page's own short line by what is known of it, never the preparation's text, which names the signer, the pot
 *          and its token account (the privacy review, L1).
 * Version: 0.2.0 (Sprint 50's fix round: the flow's steps, the guard's key, the wallet check; 0.1.0)
 * Sprint:  50 (lane qw)
 */
import { useCallback, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { address, createNoopSigner } from "@solana/kit";
import { preparePotJoin } from "@brot/sdk/tx";

import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";

import { POT_JOIN, refusalSaid, saidText } from "./copy-open";
import { browserStore, clearTotal, joinKey, saveTotal, savedTotal, type JoinKey } from "./guard";
import { failureOf, reviewOf, type JoinFlow } from "./join-flow";
import { lastValidOf, signerOf, walletTransaction, watchSignature } from "./send";

export type { JoinFlow, ReadyPotJoin } from "./join-flow";

export function usePotJoin(pot: string, opening: string, answer: number, reload: () => void) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [flow, setFlow] = useState<JoinFlow>({ step: "idle" });
  // A-9: the entry total a join was signed against, kept in the browser until it is settled, so a reload keeps it. The map is
  // keyed by wallet, pot, opening and answer, so one wallet's total is never another's.
  const guard = useRef(new Map<string, bigint>());
  const wallet = publicKey?.toBase58() ?? null;
  const keyOf = useCallback((w: string): JoinKey => ({ wallet: w, pot, opening, answer }), [pot, opening, answer]);

  // A wallet change drops the review prepared for the old one: the page keys the panel by wallet (./join-flow.ts `panelKey`),
  // so this hook is new for another wallet, and `reviewOf` refuses a review prepared for any wallet but the connected one.

  const review = useCallback(
    async (amount: bigint, turbo: boolean, guess?: bigint) => {
      if (!wallet) return;
      const key = keyOf(wallet);
      setFlow({ step: "preparing" });
      try {
        const prepared = await preparePotJoin({
          rpc,
          baker: createNoopSigner(address(wallet)),
          pot: address(pot),
          answer,
          amount,
          turbo,
          guess,
          expectedEntryTotal: guard.current.get(joinKey(key)) ?? savedTotal(browserStore(), key),
          deploySlot: BUILT_FOR,
        });
        if (prepared.ok) {
          setFlow({ step: "review", answer, wallet, amount, turbo, ready: prepared });
        } else if (prepared.stage === "check") {
          // The saved total no longer matches the entry: the earlier attempt landed (A-9). The record has done its work.
          const name = prepared.check.refusal.errorName;
          if (name === "EntryTotalMismatch") {
            guard.current.delete(joinKey(key));
            clearTotal(browserStore(), key);
          }
          setFlow({
            step: "refused",
            why: name === "EntryTotalMismatch" ? POT_JOIN.earlier : saidText(refusalSaid(name)),
          });
        } else {
          setFlow({ step: "failed" });
        }
      } catch (error) {
        // The preparation's text names the signer, the pot and its accounts: it is never shown or forwarded (L1).
        setFlow(failureOf(error));
      }
    },
    [wallet, pot, answer, keyOf],
  );

  const sign = useCallback(async () => {
    const shown = wallet ? reviewOf(flow, { wallet, opening, answer }) : null;
    if (!shown || !wallet) return;
    const { ready } = shown;
    if (signerOf(ready) !== wallet) return setFlow({ step: "signer" });
    const key = keyOf(wallet);
    guard.current.set(joinKey(key), ready.expectedEntryTotal);
    saveTotal(browserStore(), key, ready.expectedEntryTotal);
    setFlow({ step: "sending" });
    let signature: string;
    try {
      signature = await sendTransaction(walletTransaction(ready), connection);
    } catch {
      // No signature came back: nothing of it is in flight, so the record goes at once.
      guard.current.delete(joinKey(key));
      clearTotal(browserStore(), key);
      return setFlow({ step: "declined" });
    }
    let end: "landed" | "failed" | "unseen" = "unseen";
    try {
      end = await watchSignature(rpc, signature, lastValidOf(ready));
    } catch {
      end = "unseen";
    }
    if (end !== "landed") {
      // It may still have landed: the record stays (a day) so a retry passes its total and meets the mismatch.
      saveTotal(browserStore(), key, ready.expectedEntryTotal, "expired");
      return setFlow({ step: "unsure" });
    }
    guard.current.delete(joinKey(key));
    clearTotal(browserStore(), key);
    setFlow({ step: "landed", signature });
    reload();
  }, [flow, wallet, opening, answer, keyOf, sendTransaction, connection, reload]);

  return { flow, wallet, review, sign, reset: () => setFlow({ step: "idle" }) };
}
