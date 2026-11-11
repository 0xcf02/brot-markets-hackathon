/**
 * Purpose: one site act from its check to the wallet (Sprint 34): "Prepare" runs the caller's preparation (its check
 *          in the program's words, then site-act.ts or an SDK preparation of its own: A-8, the SDK's builder, the
 *          summary of the very bytes, the simulation); only a trusted summary and a passing simulation enable "Sign
 *          with the wallet". At sign the deploy and the blockhash are checked again (sign-check.ts): a stale act is
 *          prepared again and shown again, never sent. The bytes then go to the connected wallet (`sendTransaction`),
 *          after the caller's `onHandOff`. The sheet shows what the wallet will sign and the most it can take, says
 *          "nothing was sent" only when that is proven, and otherwise that it may have been. A caller passes a `key`
 *          of the act's inputs (`actKey`), so a sheet prepared for other inputs starts over. Used by the cancel, the
 *          credit opening, the added prize and the voucher entry.
 *          A USDC act (a USDC prize, 2026-11-11) says its units at most first, above the SOL line.
 * Version: 0.2.1 (the USDC line; 0.2.0, the review round: checked again at sign, maybe sent, the hand-off and the rents)
 * Sprint:  34 (the site for v5); USDC on devnet
 */
"use client";

import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { rpc } from "@/lib/rpc";
import { usdcText } from "@/features/usdc/money";
import { ACT } from "./copy";
import { afterSendError, checkBeforeSign, whyOf } from "./sign-check";
import { walletTransactionOf, type PreparedAct } from "./site-act";

export { whyOf } from "./sign-check";

type State =
  | { step: "idle" }
  | { step: "busy"; what: "preparing" | "signing" }
  | { step: "ready"; ready: PreparedAct; refreshed: boolean }
  | { step: "sent"; signature: string }
  | { step: "failed"; why: string; maybe: boolean };

/** A preparation: the act ready for the sheet, or why nothing was built, in words. */
export type Preparation = (wallet: string) => Promise<PreparedAct | string>;

export function ActSheet(props: {
  /** The button that starts it, e.g. "Cancel this campaign". */
  label: string;
  prepare: Preparation;
  /** Just before the wallet gets the bytes (a credit opening saves its retry guard's record here); `false`: not sent,
   * the act is prepared again. */
  onHandOff?: (ready: PreparedAct) => boolean;
  /** Called once the wallet sent it: the page reads the chain again. */
  onSent?: (signature: string) => void;
  /** The wallet refused it, or a preflight did: nothing reached the chain. */
  onNotSent?: () => void;
  /** The wallet's error does not prove nothing was sent: the page reads the chain again. */
  onMaybeSent?: () => void;
  tone?: "primary" | "secondary";
  disabled?: boolean;
}) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [state, setState] = useState<State>({ step: "idle" });
  const wallet = publicKey?.toBase58() ?? null;

  async function prepare(refreshed = false) {
    if (!wallet) return setState({ step: "failed", why: ACT.noWallet, maybe: false });
    setState({ step: "busy", what: "preparing" });
    try {
      const ready = await props.prepare(wallet);
      setState(
        typeof ready === "string" ? { step: "failed", why: ready, maybe: false } : { step: "ready", ready, refreshed },
      );
    } catch (error) {
      setState({ step: "failed", why: whyOf(error), maybe: false });
    }
  }

  async function sign(ready: PreparedAct) {
    if (!ready.ok) return;
    setState({ step: "busy", what: "signing" });
    try {
      if ((await checkBeforeSign(rpc, ready)) === "stale") return prepare(true);
    } catch (error) {
      return setState({ step: "failed", why: whyOf(error), maybe: false });
    }
    if (props.onHandOff?.(ready) === false) return prepare(true);
    try {
      const signature = await sendTransaction(walletTransactionOf(ready), connection, {
        preflightCommitment: "confirmed",
      });
      setState({ step: "sent", signature });
      props.onSent?.(signature);
    } catch (error) {
      const after = afterSendError(error);
      setState({ step: "failed", why: after.why, maybe: after.sent === "maybe" });
      if (after.sent === "maybe") props.onMaybeSent?.();
      else props.onNotSent?.();
    }
  }

  return (
    <div className="space-y-2" aria-live="polite">
      {state.step === "ready" ? (
        <div className="space-y-2" data-testid="act-ready">
          {state.refreshed ? <Notice tone="info">{ACT.refreshed}</Notice> : null}
          <p className="m-0 text-xs text-muted">{ACT.summary}</p>
          <ul className="m-0 list-disc pl-5 text-xs">
            {state.ready.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {state.ready.usdcAtMost !== undefined ? (
            <p className="m-0 text-sm font-semibold tabular-nums" data-testid="act-usdc">
              {ACT.atMostUsdc(usdcText(state.ready.usdcAtMost))}
            </p>
          ) : null}
          <p className="m-0 text-xs text-muted">{ACT.atMost(state.ready.lamportsAtMost, state.ready.rents)}</p>
          <Notice tone={state.ready.ok ? "info" : "danger"}>
            {state.ready.ok
              ? ACT.accepted
              : state.ready.trusted
                ? ACT.refused(state.ready.simulation.error ?? "")
                : ACT.untrusted}
          </Notice>
          <div className="flex flex-wrap gap-2">
            <Button small onClick={() => sign(state.ready)} disabled={!state.ready.ok}>
              {ACT.sign}
            </Button>
            <Button small variant="secondary" onClick={() => setState({ step: "idle" })}>
              {ACT.close}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          small
          variant={props.tone === "secondary" ? "secondary" : "primary"}
          onClick={() => prepare()}
          disabled={state.step === "busy" || props.disabled}
        >
          {state.step === "busy" ? (state.what === "preparing" ? ACT.preparing : ACT.signing) : props.label}
        </Button>
      )}
      {state.step === "failed" ? (
        <Notice tone="danger">{state.maybe ? ACT.maybeSent(state.why) : ACT.failed(state.why)}</Notice>
      ) : null}
      {state.step === "sent" ? <Notice tone="info">{ACT.sent(state.signature)}</Notice> : null}
    </div>
  );
}
