/**
 * Purpose: a pot's creation box in React (QUESTION-FORMATS-SPEC 1.0.5 sections 5.2, 7.1 and 14; A-3; Sprint 50): the config
 *          first (nothing is read while the box is closed: ../pot/gate.ts `potBoxOpen`, ../pot/poll.ts), then the chain's
 *          clock every 15 seconds while the opener edits; "Review and sign" prepares the opening with `preparePotOpening`
 *          (re-read, checked by the program's own rules, summarised from the signed bytes and simulated) and freezes the form:
 *          from then on the chain is not read again and the review is drawn from what was prepared, the very message the
 *          wallet signs (Sprint 48's high). "Sign in wallet" hands those bytes over and watches them. A failure shows the
 *          page's own short line, never the preparation's text, which names the signer, the pot and its accounts (L1).
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { address, createNoopSigner } from "@solana/kit";
import { Currency, isRefusal, readChainTime, type ChainTime, type GlobalConfig } from "@brot/sdk/read";
import { preparePotOpening, type PreparedPotOpening } from "@brot/sdk/tx";

import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { potBoxOpen } from "../pot/gate";
import { loadConfig } from "../pot/load";
import { potReader } from "../pot/poll";
import { lastValidOf, walletTransaction, watchSignature } from "../pot/send";
import { askOf, FIRST_DRAFT, type PotDraft } from "./question";

export type ReadyOpening = Extract<PreparedPotOpening, { ok: true }>;

export type OpenFlow =
  | { step: "idle" }
  | { step: "preparing" }
  | { step: "refused"; why: string }
  | { step: "review"; ready: ReadyOpening; draft: PotDraft }
  | { step: "sending" }
  | { step: "landed"; pot: string }
  | { step: "failed" };

export function usePotOpen() {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const wallet = publicKey?.toBase58() ?? null;
  const [config, setConfig] = useState<GlobalConfig | null | undefined>(undefined);
  const [chain, setChain] = useState<ChainTime | null>(null);
  const [draft, setDraft] = useState<PotDraft>(FIRST_DRAFT);
  const [flow, setFlow] = useState<OpenFlow>({ step: "idle" });

  useEffect(() => {
    let live = true;
    loadConfig(rpc)
      .then((c) => live && setConfig(c))
      .catch(() => live && setConfig(null));
    return () => {
      live = false;
    };
  }, []);

  // The box reads the clock only while it is open and the opener is still editing: a prepared question stands still.
  const open = potBoxOpen(config, wallet);
  const editing = flow.step === "idle";
  useEffect(() => {
    const reader = potReader(() => {
      if (document.visibilityState === "visible")
        readChainTime(rpc)
          .then(setChain)
          .catch(() => undefined);
    });
    reader.set(open && editing);
    return () => reader.stop();
  }, [open, editing]);

  const question = chain ? askOf(draft, chain.unixTimestamp) : null;

  const review = async () => {
    if (!wallet || !question || "gap" in question) return;
    setFlow({ step: "preparing" });
    try {
      const prepared = await preparePotOpening({
        rpc,
        opener: createNoopSigner(address(wallet)),
        ask: question.ask,
        path: "paid",
        tier: draft.tier,
        currency: Currency.Sol,
        deploySlot: BUILT_FOR,
      });
      if (prepared.ok) setFlow({ step: "review", ready: prepared, draft });
      else if (prepared.stage === "check") setFlow({ step: "refused", why: prepared.check.refusal.message });
      else if (prepared.stage === "timing") setFlow({ step: "refused", why: prepared.retry });
      else setFlow({ step: "failed" });
    } catch (error) {
      // The preparation's text names the signer, the pot and its accounts: it is never shown or forwarded (L1).
      setFlow(isRefusal(error) ? { step: "refused", why: error.message } : { step: "failed" });
    }
  };

  const sign = async () => {
    if (flow.step !== "review") return;
    const { ready } = flow;
    setFlow({ step: "sending" });
    try {
      const signature = await sendTransaction(walletTransaction(ready), connection);
      const end = await watchSignature(rpc, signature, lastValidOf(ready));
      setFlow(end === "landed" ? { step: "landed", pot: ready.check.pot } : { step: "failed" });
    } catch {
      setFlow({ step: "failed" });
    }
  };

  return {
    open,
    wallet,
    config,
    chain,
    draft,
    setDraft,
    question,
    flow,
    review,
    sign,
    reset: () => setFlow({ step: "idle" }),
  };
}
