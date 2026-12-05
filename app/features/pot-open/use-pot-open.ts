/**
 * Purpose: a pot's creation box in React (QUESTION-FORMATS-SPEC 1.0.5 sections 5.2, 7.1 and 14; A-3; Sprint 50): the config
 *          first (nothing is read while the box is closed: ./plan.ts `openPlan`, ../pot/gate.ts, ../pot/poll.ts), then, every
 *          15 seconds while the opener edits, the chain's clock and what the draft's shape reads (a price range question the
 *          feed's live exponent, a Clock question the pace), each only for a shape the wallet is offered; "Review and sign"
 *          prepares the opening with `preparePotOpening` (re-read, checked by the program's own rules, summarised from the
 *          signed bytes and simulated) and freezes the form while it is prepared or reviewed: the review is drawn from what was
 *          prepared, the very message the wallet signs (Sprint 48's high). A refusal or a failure leaves the form editable (the
 *          way back). "Sign in wallet" hands those bytes over and watches them. A failure shows the page's own short line by
 *          what is known of it, never the preparation's text, which names the signer, the pot and its accounts (L1).
 * Version: 0.4.0 (Sprint 51: SOL or USDC, USDC while the config's switch is on; 0.3.0, Sprint 50's fix round: the offered
 *          shapes, the way back, a late read never lands, the refusals' words, the failure after the wallet; 0.2.0, F5's world)
 * Sprint:  50 (lane qw); 51
 */
import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { address, createNoopSigner } from "@solana/kit";
import { Format, readChainTime, SubjectSource, type GlobalConfig } from "@brot/sdk/read";
import { preparePotOpening, readPace, type PreparedPotOpening } from "@brot/sdk/tx";

import { BUILT_FOR } from "@/lib/deploy";
import { rpc } from "@/lib/rpc";
import { saidText, refusalSaid } from "../pot/copy-open";
import { loadConfig } from "../pot/load";
import { potReader } from "../pot/poll";
import { lastValidOf, walletTransaction, watchSignature } from "../pot/send";
import { exponentOf, exponentsOf } from "./exponents";
import { isEditing, openPlan, boundsRead } from "./plan";
import { FIRST_DRAFT, openCurrency, type PotDraft, type PotWorld } from "./question";
import { askOfDraft, targetsRead } from "./question-formats";
import { failureOf } from "../pot/join-flow";

export type ReadyOpening = Extract<PreparedPotOpening, { ok: true }>;

export type OpenFlow =
  | { step: "idle" }
  | { step: "preparing" }
  | { step: "refused"; why: string }
  | { step: "review"; ready: ReadyOpening; draft: PotDraft; bounds: string | null; targets: string | null }
  | { step: "sending" }
  | { step: "landed"; pot: string }
  | { step: "failed" }
  | { step: "declined" }
  | { step: "unsure" };

export function usePotOpen() {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const wallet = publicKey?.toBase58() ?? null;
  const [config, setConfig] = useState<GlobalConfig | null | undefined>(undefined);
  const [world, setWorld] = useState<PotWorld | null>(null);
  const [draft, setDraftState] = useState<PotDraft>(FIRST_DRAFT);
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

  // The box offers, and reads, only what the config opens to this wallet; a prepared question stands still.
  const plan = openPlan(config, wallet, draft.shape, flow.step);
  const open = plan.offered.length > 0;
  const effective: PotDraft = plan.shape ? { ...draft, shape: plan.shape } : draft;
  const [shape, first] = [effective.shape, effective.tickers[0]];
  const { reading, exponent: readsExponent, pace: readsPace } = plan;
  // A "which gets there first" question on prices reads each of its prices' exponents (a target is stored at its own feed's).
  const raceKey = effective.f.race.map((r) => r.ticker).join(",");
  const readsExponents = plan.exponents && effective.f.raceMode === "price";
  const key = readsExponents ? raceKey : (first ?? null);
  useEffect(() => {
    // A read that lands after the draft moved on (another ticker, another shape) is dropped: `live` is this effect's own.
    let live = true;
    const reader = potReader(() => {
      if (document.visibilityState !== "visible") return;
      Promise.all([
        readChainTime(rpc),
        readsExponent ? exponentOf(first) : Promise.resolve(null),
        readsPace ? readPace(rpc) : Promise.resolve(null),
        readsExponents ? exponentsOf(raceKey.split(",")) : Promise.resolve(undefined),
      ])
        .then(([chain, exponent, pace, exponents]) => live && setWorld({ chain, exponent, pace, of: key, exponents }))
        .catch(() => undefined);
    });
    reader.set(reading);
    return () => {
      live = false;
      reader.stop();
    };
  }, [reading, readsExponent, readsExponents, readsPace, shape, first, raceKey, key]);

  // The exponent counts only for the ticker (or the prices) it was read for.
  const fresh: PotWorld | null = world && (readsExponent || readsExponents ? world.of === key : true) ? world : null;
  const question = fresh ? askOfDraft(effective, fresh) : null;

  const setDraft = (next: PotDraft) => {
    setDraftState(next);
    if (flow.step !== "idle" && isEditing(flow.step)) setFlow({ step: "idle" });
  };

  const review = async () => {
    if (!wallet || !question || "gap" in question || !fresh) return;
    setFlow({ step: "preparing" });
    try {
      const prepared = await preparePotOpening({
        rpc,
        opener: createNoopSigner(address(wallet)),
        ask: question.ask,
        path: "paid",
        tier: effective.tier,
        currency: openCurrency(config, effective),
        deploySlot: BUILT_FOR,
      });
      if (prepared.ok) {
        const clock = question.ask.subjects[0]?.source === SubjectSource.Clock;
        const ranges = question.ask.format === Format.Ranges;
        const bounds = ranges ? boundsRead(question.ask.values, fresh.exponent, clock) : null;
        const targets = targetsRead(question.ask, effective, fresh);
        setFlow({ step: "review", ready: prepared, draft: effective, bounds, targets });
      } else if (prepared.stage === "check") {
        setFlow({ step: "refused", why: saidText(refusalSaid(prepared.check.refusal.errorName)) });
      } else if (prepared.stage === "timing") setFlow({ step: "refused", why: prepared.retry });
      else setFlow({ step: "failed" });
    } catch (error) {
      // The preparation's text names the signer, the pot and its accounts: it is never shown or forwarded (L1).
      const failed = failureOf(error);
      setFlow(failed);
    }
  };

  const sign = async () => {
    if (flow.step !== "review") return;
    const { ready } = flow;
    setFlow({ step: "sending" });
    let signature: string;
    try {
      signature = await sendTransaction(walletTransaction(ready), connection);
    } catch {
      return setFlow({ step: "declined" });
    }
    try {
      const end = await watchSignature(rpc, signature, lastValidOf(ready));
      setFlow(end === "landed" ? { step: "landed", pot: ready.check.pot } : { step: "unsure" });
    } catch {
      setFlow({ step: "unsure" });
    }
  };

  return {
    open,
    plan,
    wallet,
    config,
    chain: fresh?.chain ?? world?.chain ?? null,
    world: fresh,
    draft: effective,
    setDraft,
    question,
    flow,
    review,
    sign,
    reset: () => setFlow({ step: "idle" }),
  };
}
